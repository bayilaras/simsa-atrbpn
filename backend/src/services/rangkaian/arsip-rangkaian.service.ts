import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../../config/database.js';
import { auditLog, retentionTriggerEvents } from '../../db/schema/index.js';
import { PESAN_KELAS_MELEBIHI_KEWENANGAN, PESAN_LOKASI_SIMPAN_TIDAK_SESUAI } from '../../constants/pesan-akses.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { jakartaDate } from '../../utils/jakarta-date.js';
import { arsipService } from '../arsip.service.js';
import auditLogService, { type CriticalAuditContext } from '../audit-log.service.js';
import { isAllowedForClassification } from '../record-access.service.js';
import { kelasSumberSurat, rankKelas } from '../access/visibility-spec.js';
import {
    denganRetryDeadlock, isAllowedForRecordUnit, readRefKey, recordAccessService, requiresExplicitAccessGrant,
    type RecordUser, type SuratJenis, type Tx,
} from './deps.js';
import { assertPeran, berkasService, kunci } from './berkas.service.js';
import { kesiapanArsipRangkaian } from './kesiapan-arsip.js';
import { isFullAdmin, unitEfektif } from './roles.js';
import { rowsOf } from './sql-rows.js';

export interface ArsipkanRangkaianInput {
    /** Wajib untuk rangkaian aktif/selesai; untuk rangkaian yang sudah diberkaskan mengikuti rangkaiannya. */
    unitPengolahId?: string;
    klasifikasiItemId?: number;
    jraItemId: number;
    nomorBerkas: string;
    uraianBerkas: string;
    klasifikasiKeamanan?: string;
    storageLocationId?: string;
    lokasiFc?: string;
    lokasiLaci?: string;
    lokasiFolder?: string;
    keterangan?: string;
    catatan?: string;
    /** Catat draf tanggal mulai hitung retensi (berkas ditutup). Bawaan: ya. */
    catatPemicuRetensi?: boolean;
    konfirmasi: true;
}

/** Mengapa draf pemicu retensi tidak dicatat otomatis. */
export type AlasanTanpaPemicu = 'tidak_diminta' | 'bukan_unit_pengolah' | 'arsip_terkendali';

export interface HasilArsipkanRangkaian {
    rangkaian: { id: string; kode: string; status: 'diberkaskan'; unitPengolahId: string };
    arsip: {
        id: string; nomorBerkas: string | null; unitKerjaId: string; klasifikasiKeamanan: string | null;
        jumlahButir: number; storageLocationId: string | null;
        /** Arsip berada di unit pengolah; pencatat dari unit lain belum tentu boleh membukanya. */
        dapatDibuka: boolean;
    };
    pemicuRetensi: { dicatat: true; eventId: string; tanggal: string } | { dicatat: false; alasan: AlasanTanpaPemicu };
}

interface OpsiAnggota {
    anggotaId: string;
    jenis: SuratJenis;
    unitNama: string;
    masked: boolean;
    suratId: string | null;
    nomorSurat: string | null;
    perihal: string | null;
    tanggalSurat: string | null;
    /** null bila surat tidak boleh dibaca pengguna ini. */
    adaBerkas: boolean | null;
    sudahDiarsipkanTersendiri: boolean | null;
}

const sha256 = (nilai: unknown) => createHash('sha256').update(JSON.stringify(nilai)).digest('hex');

/** Pengguna yang boleh memakai lokasi simpan unit ini: super_admin atau admin unit itu sendiri. */
function bolehMemakaiLokasi(user: RecordUser, unitKerjaId: string): boolean {
    return user.role === 'super_admin' || unitEfektif(user) === unitKerjaId;
}

async function rangkaianUntukArsip(tx: Tx, id: string) {
    const [row] = rowsOf<{ klasifikasiItemId: number | null; diberkaskanAt: Date | string | null }>(await tx.execute(sql`
        SELECT klasifikasi_item_id AS "klasifikasiItemId", diberkaskan_at AS "diberkaskanAt"
          FROM rangkaian_surat WHERE id = ${id}`));
    return row ?? { klasifikasiItemId: null, diberkaskanAt: null };
}

export const arsipRangkaianService = {
    /**
     * Bahan dialog Arsipkan Berkas. Wewenang baca sama dengan `opsiBerkas`
     * (404 tanpa akses, 403 untuk pembaca tanpa tier). Surat anggota yang tidak
     * boleh dibaca pengguna ini tampil tanpa nomor, perihal, dan keterangan
     * berkasnya.
     */
    async opsiArsip(user: RecordUser, rangkaianId: string, audit?: CriticalAuditContext) {
        const dasar = await berkasService.opsiBerkas(user, rangkaianId);
        const kesiapan = await kesiapanArsipRangkaian(rangkaianId);
        if (!kesiapan) throw new NotFoundError('Rangkaian');
        const [rs] = rowsOf<{
            tahun: number; klasifikasiItemId: number | null; klasifikasiKode: string | null; klasifikasiJenis: string | null;
            unitPencatatId: string; unitPengolahId: string | null;
        }>(
            await db.execute(sql`
                SELECT rs.tahun, rs.klasifikasi_item_id AS "klasifikasiItemId", k.kode AS "klasifikasiKode", k.jenis AS "klasifikasiJenis",
                       rs.unit_pencatat_id AS "unitPencatatId", rs.unit_pengolah_id AS "unitPengolahId"
                  FROM rangkaian_surat rs LEFT JOIN klasifikasi_arsip k ON k.id = rs.klasifikasi_item_id
                 WHERE rs.id = ${rangkaianId}`));
        if (!rs) throw new NotFoundError('Rangkaian');
        // Bahan dialog memuat hitungan penghalang dan kelas tertinggi anggota, jadi hanya untuk
        // yang berwenang mengarsipkan berkas ini (aturan yang sama dengan `arsipkan`).
        await assertPeran(
            db as never, user,
            { id: rangkaianId, unitPencatatId: rs.unitPencatatId, unitPengolahId: rs.unitPengolahId } as Parameters<typeof assertPeran>[2],
            ['pengolah', 'pencatat', 'pengawas'],
        );
        const baris = rowsOf<{
            anggota_id: string; jenis: SuratJenis; surat_id: string; peran: string; unit_nama: string | null;
            nomor_surat: string | null; perihal: string | null; tanggal_surat: string | null;
            sifat_surat: string | null; klasifikasi_keamanan: string | null;
            diarsipkan: boolean; ada_berkas: boolean; jra_item_id: number | null;
        }>(await db.execute(sql`
            SELECT ag.id::text AS anggota_id,
                   CASE WHEN ag.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END AS jenis,
                   coalesce(ag.surat_masuk_id, ag.surat_keluar_id)::text AS surat_id,
                   ag.peran, u.name AS unit_nama,
                   coalesce(sm.nomor_surat, sk.nomor_surat) AS nomor_surat,
                   coalesce(sm.perihal, sk.perihal) AS perihal,
                   coalesce(sm.tanggal_surat, sk.tanggal_surat)::text AS tanggal_surat,
                   sm.sifat_surat, sk.klasifikasi_keamanan,
                   coalesce(sm.is_archived, sk.is_archived, false) AS diarsipkan,
                   EXISTS (
                       SELECT 1 FROM file_attachments f
                        WHERE f.entity_id = coalesce(ag.surat_masuk_id, ag.surat_keluar_id)
                          AND f.entity_type = CASE WHEN ag.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END
                   ) AS ada_berkas,
                   coalesce(sm.jra_item_id, sk.jra_item_id) AS jra_item_id
              FROM rangkaian_anggota ag
              LEFT JOIN surat_masuk sm ON sm.id = ag.surat_masuk_id
              LEFT JOIN surat_keluar sk ON sk.id = ag.surat_keluar_id
              LEFT JOIN unit_kerja u ON u.id = ag.unit_kerja_id
             WHERE ag.rangkaian_id = ${rangkaianId}
               AND coalesce(sm.is_deleted, sk.is_deleted) IS NOT TRUE
             ORDER BY coalesce(sm.tanggal_surat, sk.tanggal_surat) NULLS LAST, ag.ditambahkan_at, ag.id`));

        const refs = baris.map((row) => ({ type: row.jenis, id: row.surat_id }));
        const akses = refs.length > 0 ? await recordAccessService.checkMany(user, refs, db) : new Map();
        const terbaca = (row: { jenis: SuratJenis; surat_id: string }) => {
            const a = akses.get(readRefKey({ type: row.jenis, id: row.surat_id }));
            return a?.allowed === true && a.masked !== true;
        };

        // Sama dengan detail alur surat: membaca surat unit lain atau lewat izin akses dicatat di audit.
        const unitSaya = unitEfektif(user);
        const dibaca = baris.filter(terbaca).map((row) => akses.get(readRefKey({ type: row.jenis, id: row.surat_id })));
        const grantIds = [...new Set(dibaca.map((a) => a?.grantId).filter((v): v is string => typeof v === 'string' && v.length > 0))];
        if (grantIds.length > 0 || dibaca.some((a) => (a?.unitKerjaId ?? null) !== unitSaya)) {
            await auditLogService.logActionOrThrow({
                userId: user.id ?? undefined, userEmail: audit?.userEmail, action: 'view_via_rangkaian',
                entityType: 'rangkaian_surat', entityId: rangkaianId,
                changes: { via: 'opsi_arsip', rangkaianId, grantIds }, ipAddress: audit?.ipAddress,
            });
            if (grantIds.length > 0) await recordAccessService.markGrantsUsed(grantIds);
        }

        let rankTertinggi: number | null = 0;
        let kelasTertinggi: string | null = 'biasa';
        for (const row of baris) {
            const kelas = kelasSumberSurat(row.jenis, { sifatSurat: row.sifat_surat, klasifikasiKeamanan: row.klasifikasi_keamanan });
            const rank = rankKelas(kelas);
            if (rank === null) {
                // Kelas tak dikenal: pengarsipan akan ditolak server, dialog menampilkannya lebih awal.
                rankTertinggi = null;
                kelasTertinggi = null;
                break;
            }
            if (rankTertinggi !== null && rank > rankTertinggi) {
                rankTertinggi = rank;
                kelasTertinggi = kelas;
            }
        }

        const anggota: OpsiAnggota[] = baris.map((row) => {
            const boleh = terbaca(row);
            return {
                anggotaId: row.anggota_id,
                jenis: row.jenis,
                unitNama: row.unit_nama ?? '',
                masked: !boleh,
                suratId: boleh ? row.surat_id : null,
                nomorSurat: boleh ? row.nomor_surat : null,
                perihal: boleh ? row.perihal : null,
                tanggalSurat: boleh ? row.tanggal_surat : null,
                adaBerkas: boleh ? row.ada_berkas === true : null,
                sudahDiarsipkanTersendiri: boleh ? row.diarsipkan === true : null,
            };
        });

        // JRA surat induk hanya untuk pembaca induknya, sama dengan klasifikasi induk.
        const induk = baris.find((row) => row.peran === 'induk');
        let jraInduk: { id: number; kode: string; uraian: string; retensiAktif: string | null; retensiInaktif: string | null; hasilAkhir: string } | null = null;
        if (induk?.jra_item_id && terbaca(induk)) {
            const [jra] = rowsOf<{ id: number; kode: string; uraian: string; retensiAktif: string | null; retensiInaktif: string | null; dispositionCode: string }>(
                await db.execute(sql`
                    SELECT id, kode, uraian, retensi_aktif AS "retensiAktif", retensi_inaktif AS "retensiInaktif",
                           disposition_code AS "dispositionCode"
                      FROM jadwal_retensi_arsip
                     WHERE id = ${induk.jra_item_id} AND is_active IS TRUE AND is_selectable IS TRUE`));
            if (jra) {
                jraInduk = {
                    id: Number(jra.id), kode: jra.kode, uraian: jra.uraian,
                    retensiAktif: jra.retensiAktif, retensiInaktif: jra.retensiInaktif,
                    hasilAkhir: jra.dispositionCode === 'musnah' ? 'Musnah' : jra.dispositionCode === 'permanen' ? 'Permanen' : 'Dinilai Kembali',
                };
            }
        }

        return {
            ...dasar,
            kode: kesiapan.kode,
            tahun: Number(rs?.tahun ?? 0),
            // Rangkaian yang sudah diberkaskan memakai klasifikasi berkasnya, bukan klasifikasi surat induk.
            klasifikasiBerkas: kesiapan.status === 'diberkaskan' && rs?.klasifikasiItemId && rs.klasifikasiKode
                ? { id: Number(rs.klasifikasiItemId), kode: rs.klasifikasiKode, jenis: rs.klasifikasiJenis ?? '' }
                : null,
            jraInduk,
            kelasTertinggi,
            anggota,
            penghalang: { disposisiTerbuka: kesiapan.disposisiTerbuka, suratKeluarTertahan: kesiapan.suratKeluarTertahan },
            sudahAdaBerkasArsip: kesiapan.berkasArsipId !== null,
        };
    },

    /**
     * Arsipkan Berkas: menutup rangkaian (aktif/selesai → diberkaskan) dan
     * membuat satu berkas arsip milik unit pengolah beserta butirnya, dalam
     * satu transaksi. Rangkaian yang sudah diberkaskan tanpa berkas arsip
     * hanya dibuatkan berkasnya; unit pengolah dan klasifikasinya tidak
     * berubah.
     *
     * Urutan kunci: surat masuk anggota → rangkaian (G-LOCK, `kunci`) → lokasi
     * simpan. Draf pemicu retensi dicatat atas nama pengguna ini dan tetap
     * menunggu verifikasi petugas lain; hanya dicatat bila pengguna memang
     * berwenang mencatatnya untuk unit pengolah.
     */
    async arsipkan(user: RecordUser, rangkaianId: string, input: ArsipkanRangkaianInput, audit?: CriticalAuditContext): Promise<HasilArsipkanRangkaian> {
        const actorId = user.id;
        if (!actorId) throw new ForbiddenError('Pengguna tidak dikenali.');
        const hasil = await denganRetryDeadlock(() => db.transaction(async (tx) => {
            const r = await kunci(tx, rangkaianId);
            await assertPeran(tx, user, r, ['pengolah', 'pencatat', 'pengawas']);

            let unitPengolahId: string;
            let klasifikasiItemId: number;
            let tanggalTutup = jakartaDate();
            if (r.status === 'aktif' || r.status === 'selesai') {
                if (!input.unitPengolahId || !input.klasifikasiItemId) {
                    throw new AppError('Unit pengolah dan klasifikasi berkas wajib diisi.', 422);
                }
                unitPengolahId = input.unitPengolahId;
                klasifikasiItemId = input.klasifikasiItemId;
                await berkasService.berkaskanTerkunci(tx, user, r, {
                    unitPengolahId, klasifikasiItemId, konfirmasi: true, catatan: input.catatan,
                }, audit);
            } else if (r.status === 'diberkaskan') {
                const lama = await rangkaianUntukArsip(tx, rangkaianId);
                if (!r.unitPengolahId || !lama.klasifikasiItemId) {
                    throw new ConflictError('Rangkaian ini belum memiliki unit pengolah atau klasifikasi berkas.');
                }
                if ((input.unitPengolahId && input.unitPengolahId !== r.unitPengolahId)
                    || (input.klasifikasiItemId && input.klasifikasiItemId !== lama.klasifikasiItemId)) {
                    throw new ConflictError('Unit pengolah dan klasifikasi rangkaian yang sudah diberkaskan hanya dapat diubah lewat Koreksi Berkas.');
                }
                const [koreksiTerbuka] = rowsOf<{ id: string }>(await tx.execute(sql`
                    SELECT id FROM rangkaian_koreksi_berkas WHERE rangkaian_id = ${rangkaianId} AND status = 'pending' LIMIT 1`));
                if (koreksiTerbuka) {
                    throw new ConflictError('Masih ada Koreksi Berkas yang menunggu keputusan untuk rangkaian ini. Selesaikan dulu koreksi itu.');
                }
                unitPengolahId = r.unitPengolahId;
                klasifikasiItemId = lama.klasifikasiItemId;
                if (lama.diberkaskanAt) tanggalTutup = jakartaDate(new Date(lama.diberkaskanAt));
            } else {
                throw new ConflictError('Rangkaian tidak dapat diarsipkan dari status ini.');
            }

            if (input.storageLocationId && !bolehMemakaiLokasi(user, unitPengolahId)) {
                throw new ValidationError(PESAN_LOKASI_SIMPAN_TIDAK_SESUAI);
            }

            const daftar = await arsipService.registerFromRangkaian(tx, {
                rangkaian: { id: r.id, kode: r.kode, tahun: Number(r.tahun), unitPengolahId },
                klasifikasiItemId,
                jraItemId: input.jraItemId,
                nomorBerkas: input.nomorBerkas,
                uraianBerkas: input.uraianBerkas,
                klasifikasiKeamanan: input.klasifikasiKeamanan,
                storageLocationId: input.storageLocationId,
                lokasiFc: input.lokasiFc,
                lokasiLaci: input.lokasiLaci,
                lokasiFolder: input.lokasiFolder,
                keterangan: input.keterangan,
                createdBy: actorId,
            });
            const kelasArsip = daftar.arsip.klasifikasiKeamanan;
            // Plafon peran tidak berlaku bagi kelas yang sama dengan kelas tertinggi anggota:
            // berkas tidak boleh diturunkan hanya karena penutupnya berplafon lebih rendah.
            if (!isAllowedForClassification(user, kelasArsip) && kelasArsip !== daftar.kelasTertinggiAnggota) {
                throw new ForbiddenError(PESAN_KELAS_MELEBIHI_KEWENANGAN);
            }

            let pemicuRetensi: HasilArsipkanRangkaian['pemicuRetensi'] = { dicatat: false, alasan: 'tidak_diminta' };
            if (input.catatPemicuRetensi !== false) {
                // Sama dengan syarat mencatat peristiwa retensi lewat Tata Kelola Retensi: penulis di
                // unit arsip yang boleh membuka arsipnya. Arsip terkendali tetap melalui alur itu
                // (butuh izin kelola per rekaman).
                const aksesArsip = await recordAccessService.check(user, 'arsip', daftar.arsip.id, tx);
                const terkendali = requiresExplicitAccessGrant(kelasArsip);
                const berwenang = !terkendali && isFullAdmin(user) && isAllowedForRecordUnit(user, unitPengolahId)
                    && aksesArsip.exists && aksesArsip.allowed && !aksesArsip.grantId;
                if (!berwenang) {
                    pemicuRetensi = { dicatat: false, alasan: terkendali ? 'arsip_terkendali' : 'bukan_unit_pengolah' };
                } else {
                    const bukti = {
                        rangkaianId: r.id, kode: r.kode, tanggalTutup,
                        anggota: daftar.anggota.map((item) => `${item.jenis}:${item.suratId}`),
                    };
                    const evidenceSha256 = sha256(bukti);
                    const [event] = await tx.insert(retentionTriggerEvents).values({
                        arsipId: daftar.arsip.id,
                        revision: 1,
                        eventType: 'berkas_ditutup',
                        eventDate: tanggalTutup,
                        label: `Berkas ditutup: Alur surat ${r.kode}`,
                        evidenceUri: `urn:simsa:rangkaian:${r.kode}`,
                        evidenceSha256,
                        correctsEventId: null,
                        correctionReason: null,
                        actorId,
                    }).returning({ id: retentionTriggerEvents.id });
                    // Bentuk catatan sama dengan pencatatan peristiwa retensi lewat Tata Kelola Retensi,
                    // di dalam transaksi yang sama: gagal mencatat berarti seluruh pengarsipan batal.
                    await tx.insert(auditLog).values({
                        userId: actorId,
                        userEmail: audit?.userEmail ?? null,
                        action: 'retention_event_create',
                        entityType: 'retention_event',
                        entityId: event.id,
                        changes: {
                            arsipId: daftar.arsip.id, revision: 1, eventType: 'berkas_ditutup', eventDate: tanggalTutup,
                            evidenceSha256, bukti: 'dinyatakan', correctsEventId: null, otomatis: true, rangkaianId: r.id,
                        },
                        ipAddress: audit?.ipAddress ?? null,
                    });
                    pemicuRetensi = { dicatat: true, eventId: event.id, tanggal: tanggalTutup };
                }
            }

            if (audit) {
                await auditLogService.logActionOrThrow({
                    ...audit, action: 'create', entityType: 'arsip', entityId: daftar.arsip.id,
                    changes: { after: {
                        rangkaianId: r.id, rangkaianKode: r.kode, unitKerjaId: daftar.arsip.unitKerjaId,
                        jenisArsip: daftar.arsip.jenisArsip, nomorBerkas: daftar.arsip.nomorBerkas,
                        klasifikasiKeamanan: kelasArsip, jumlahButir: daftar.jumlahButir,
                        storageLocationId: daftar.arsip.storageLocationId ?? null,
                    } },
                }, tx);
                await auditLogService.logActionOrThrow({
                    ...audit, action: 'archive', entityType: 'rangkaian_surat', entityId: r.id,
                    changes: { after: { arsipId: daftar.arsip.id, jumlahButir: daftar.jumlahButir, statusSebelum: r.status } },
                }, tx);
            }

            return {
                rangkaian: { id: r.id, kode: r.kode, status: 'diberkaskan' as const, unitPengolahId },
                arsip: {
                    id: daftar.arsip.id, nomorBerkas: daftar.arsip.nomorBerkas, unitKerjaId: daftar.arsip.unitKerjaId,
                    klasifikasiKeamanan: kelasArsip, jumlahButir: daftar.jumlahButir,
                    storageLocationId: daftar.arsip.storageLocationId ?? null,
                },
                pemicuRetensi,
            };
        }));
        const akses = await recordAccessService.check(user, 'arsip', hasil.arsip.id);
        return { ...hasil, arsip: { ...hasil.arsip, dapatDibuka: akses.exists === true && akses.allowed === true } };
    },

    /**
     * Ringkasan berkas arsip sebuah rangkaian untuk panel Alur Surat. Rincian
     * (nomor berkas, lokasi, retensi) hanya untuk pembaca yang boleh membuka
     * arsipnya; pembaca lain hanya tahu bahwa berkasnya sudah diarsipkan.
     */
    async ringkasanBerkasArsip(user: RecordUser, rangkaianId: string) {
        const [row] = rowsOf<{ id: string; created_at: Date | string }>(await db.execute(sql`
            SELECT id::text AS id, created_at FROM arsip WHERE rangkaian_id = ${rangkaianId} LIMIT 1`));
        if (!row) return null;
        const diarsipkanAt = new Date(row.created_at).toISOString();
        const akses = await recordAccessService.check(user, 'arsip', row.id);
        if (!akses.exists || !akses.allowed) return { dapatDibuka: false as const, diarsipkanAt };
        const arsip = await arsipService.findById(row.id);
        if (!arsip) return { dapatDibuka: false as const, diarsipkanAt };
        const [pemicu] = rowsOf<{ jumlah: number }>(await db.execute(sql`
            SELECT count(*)::int AS jumlah FROM retention_trigger_events WHERE arsip_id = ${row.id}`));
        const adaLokasi = Boolean(arsip.storageLocationId || arsip.lokasiFc || arsip.lokasiLaci || arsip.lokasiFolder);
        return {
            dapatDibuka: true as const,
            diarsipkanAt,
            arsipId: arsip.id,
            nomorBerkas: arsip.nomorBerkas ?? null,
            unitKerjaId: arsip.unitKerjaId,
            adaLokasi,
            lokasiSimpan: arsip.lokasiSimpan
                ? { id: arsip.lokasiSimpan.id, jalur: arsip.lokasiSimpan.jalur.map((item) => item.name) }
                : null,
            lokasiLama: [arsip.lokasiFc, arsip.lokasiLaci, arsip.lokasiFolder].some(Boolean)
                ? { fc: arsip.lokasiFc ?? null, laci: arsip.lokasiLaci ?? null, folder: arsip.lokasiFolder ?? null }
                : null,
            // terverifikasi: pemicu berlaku; menunggu: sudah dicatat, belum diverifikasi; belum: belum dicatat.
            statusPemicuRetensi: arsip.currentRetentionTriggerEventId
                ? 'terverifikasi' as const
                : Number(pemicu?.jumlah ?? 0) > 0 ? 'menunggu' as const : 'belum' as const,
            masaSimpanAktif: arsip.retensiAktif ?? arsip.masaSimpanAktif ?? null,
            masaSimpanInaktif: arsip.retensiInaktif ?? arsip.masaSimpanInaktif ?? null,
            hasilAkhir: arsip.hasilAkhir ?? null,
        };
    },
};

export type RingkasanBerkasArsip = NonNullable<Awaited<ReturnType<typeof arsipRangkaianService.ringkasanBerkasArsip>>>;

export default arsipRangkaianService;
