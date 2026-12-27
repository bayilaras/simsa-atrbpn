import { sql } from 'drizzle-orm';
import type { RingkasanBerkasArsip } from './rangkaian/arsip-rangkaian.service.js';
import { db } from '../config/database';
import {
    readRefKey,
    recordAccessService,
    requiresExplicitAccessGrant,
    type ReadAccessResult,
    type ReadExecutor,
    type ReadVia,
    type RecordUser,
} from './record-access.service';
import {
    barisDari,
    dalamCakupanPengawas,
    isAjukanAksesEnabled,
    jangkauanSql,
    resolveKonteksBaca,
    type JenisRekamanRangkaian,
    type KonteksBaca,
} from './access/visibility-spec';

export const BATAS_NODE_DETAIL = 300;
export const BATAS_RANGKAIAN_TERKAIT = 5;
/**
 * Batas hop saat mengikuti rantai digabung_ke_id (A→B→C→...). Baris yang
 * sudah digabung tidak dapat diubah lagi (trigger rangkaian_guard_status di
 * migrasi 0046), sehingga rantai nyata bersifat asiklik dan pendek; batas
 * ini murni jaga-jaga defensif terhadap data yang rusak, bukan skenario yang
 * diharapkan terjadi.
 */
export const BATAS_HOP_GABUNG = 16;
export const LABEL_DIKECUALIKAN = 'Dikecualikan' as const;

export type AksesRangkaian = 'owner' | 'pengawas' | 'peserta';

export interface AnggotaTerlihat {
    anggotaId: string;
    jenis: JenisRekamanRangkaian;
    suratId: string;
    peran: 'induk' | 'anggota';
    unitKerjaId: string;
    unitNama: string;
    nomorSurat: string | null;
    perihal: string | null;
    tanggalSurat: string | null;
    dari: string | null;
    kepada: string | null;
    naskahDinas: string | null;
    approvalStatus: string | null;
    ditambahkanAt: string;
    masked: false;
    aksesMelalui: ReadVia;
}

export interface AnggotaTersamar {
    anggotaId: string;
    jenis: JenisRekamanRangkaian;
    unitNama: string;
    label: typeof LABEL_DIKECUALIKAN;
    masked: true;
    dapatAjukanAkses: boolean;
}

export interface RelasiRangkaian {
    id: string;
    dariAnggotaId: string;
    keAnggotaId: string;
    jenisRelasi: 'balasan' | 'tindak_lanjut' | 'menjelaskan' | 'merujuk';
    keterangan: string | null;
    createdAt: string;
    /** Diisi rute GET rangkaian — true bila pengguna dapat membatalkan relasi ini (pembuat atau pengawas). */
    bolehBatal?: boolean;
}

export interface DisposisiRangkaian {
    id: string;
    suratMasukAnggotaId: string | null;
    targetUnit: { id: string; nama: string };
    status: 'sent' | 'received' | 'processed' | 'rejected';
    sentAt: string;
    receivedAt: string | null;
    processedAt: string | null;
    batasWaktu: string | null;
    penanggungJawab: boolean;
    ditutupPengawas: boolean;
    instruction: string | null;
    catatanPenyelesaian: string | null;
    rejectionReason: string | null;
    penyelesaianAnggotaId: string | null;
    masked: boolean;
    /** F-I3 (P3): diisi rute GET rangkaian — true bila pengguna dapat Tutup Disposisi baris ini. */
    dapatDitutup?: boolean;
}

export interface PesertaRangkaian {
    unitKerjaId: string;
    nama: string;
    sumber: 'pencatat' | 'pengolah' | 'penulis' | 'disposisi' | 'disposisi_lama';
}

export interface RangkaianTerkait {
    id: string;
    kode: string;
    status: string;
    hubungan: 'lanjutan_dari' | 'dilanjutkan_oleh';
}

export interface RangkaianDetail {
    rangkaian: {
        id: string;
        kode: string;
        status: 'aktif' | 'selesai' | 'diberkaskan' | 'digabung';
        asal: string;
        judul: string;
        tahun: number;
        unitPencatat: { id: string; nama: string };
        unitPengolah: { id: string; nama: string } | null;
        klasifikasiItemId: number | null;
        lanjutanDariId: string | null;
        selesaiAt: string | null;
        selesaiManual: boolean;
        diberkaskanAt: string | null;
        createdAt: string;
    };
    dialihkanDari: { id: string; kode: string } | null;
    /** Diisi rute GET rangkaian: berkas arsip rangkaian ini; rinciannya hanya bila arsipnya boleh dibuka. */
    berkasArsip?: RingkasanBerkasArsip | null;
    /** Diisi rute GET rangkaian, hanya untuk yang berwenang mengarsipkan berkas. */
    kesiapanArsip?: { disposisiTerbuka: number; suratKeluarTertahan: number } | null;
    aksesMelalui: AksesRangkaian;
    peserta: PesertaRangkaian[];
    anggota: Array<AnggotaTerlihat | AnggotaTersamar>;
    relasi: RelasiRangkaian[];
    disposisi: DisposisiRangkaian[];
    rangkaianTerkait: RangkaianTerkait[];
    aksiDiizinkan: string[];
    truncated: boolean;
}

/**
 * Hasil getDetail. `grantIds` (T16-8) adalah properti internal NON-enumerable:
 * grant yang membuka node lintas unit, untuk audit `view_via_rangkaian` dan
 * `markGrantUsed`. Handler wajib memisahkannya; JSON.stringify melewatinya.
 */
export type RangkaianDetailBaca = RangkaianDetail & {
    readonly grantIds?: string[];
    readonly readContext?: KonteksBaca;
};

interface BarisRangkaian {
    id: string; kode: string; asal: string; status: RangkaianDetail['rangkaian']['status'];
    judul: string; tahun: number;
    unitPencatatId: string; unitPencatatNama: string;
    unitPengolahId: string | null; unitPengolahNama: string | null;
    klasifikasiItemId: number | null; lanjutanDariId: string | null; digabungKeId: string | null;
    selesaiAt: unknown; selesaiManual: boolean; diberkaskanAt: unknown; createdAt: unknown;
}

interface BarisAnggota {
    anggotaId: string; peran: 'induk' | 'anggota'; unitKerjaId: string; unitNama: string;
    ditambahkanAt: unknown; jenis: JenisRekamanRangkaian; suratId: string;
    nomorSurat: string | null; perihal: string | null; tanggalSurat: string | null;
    dari: string | null; kepada: string | null; naskahDinas: string | null; approvalStatus: string | null;
}

interface BarisRelasi {
    id: string; dariAnggotaId: string; keAnggotaId: string;
    jenisRelasi: RelasiRangkaian['jenisRelasi']; keterangan: string | null; createdAt: unknown;
}

interface BarisDisposisi {
    id: string; suratMasukId: string; targetUnitId: string; targetUnitNama: string;
    status: DisposisiRangkaian['status']; instruction: string | null; rejectionReason: string | null;
    catatanPenyelesaian: string | null; batasWaktu: string | null; penanggungJawab: boolean;
    ditutupPengawas: boolean; penyelesaianSuratKeluarId: string | null;
    sentAt: unknown; receivedAt: unknown; processedAt: unknown;
}

function iso(value: unknown): string | null {
    if (value == null) return null;
    if (value instanceof Date) return value.toISOString();
    return String(value);
}

export function samarkanAnggota(
    row: { anggotaId: string; jenis: JenisRekamanRangkaian; unitNama: string },
    dapatAjukanAkses: boolean,
): AnggotaTersamar {
    return {
        anggotaId: row.anggotaId,
        jenis: row.jenis,
        unitNama: row.unitNama,
        label: LABEL_DIKECUALIKAN,
        masked: true,
        dapatAjukanAkses,
    };
}

export function judulTersamar(kode: string): string {
    return `Rangkaian ${kode} (${LABEL_DIKECUALIKAN})`;
}

async function muatRangkaian(executor: ReadExecutor, id: string): Promise<BarisRangkaian | null> {
    const [row] = barisDari<BarisRangkaian>(await executor.execute(sql`
        SELECT rs.id::text AS "id", rs.kode AS "kode", rs.asal AS "asal", rs.status AS "status",
               rs.judul AS "judul", rs.tahun AS "tahun",
               rs.unit_pencatat_id AS "unitPencatatId", up.name AS "unitPencatatNama",
               rs.unit_pengolah_id AS "unitPengolahId", uo.name AS "unitPengolahNama",
               rs.klasifikasi_item_id AS "klasifikasiItemId",
               rs.lanjutan_dari_id::text AS "lanjutanDariId", rs.digabung_ke_id::text AS "digabungKeId",
               rs.selesai_at AS "selesaiAt", rs.selesai_manual AS "selesaiManual",
               rs.diberkaskan_at AS "diberkaskanAt", rs.created_at AS "createdAt"
        FROM rangkaian_surat rs
        JOIN unit_kerja up ON up.id = rs.unit_pencatat_id
        LEFT JOIN unit_kerja uo ON uo.id = rs.unit_pengolah_id
        WHERE rs.id = ${id}::uuid
        LIMIT 1
    `));
    return row ?? null;
}

async function muatAnggota(executor: ReadExecutor, rangkaianId: string): Promise<BarisAnggota[]> {
    return barisDari<BarisAnggota>(await executor.execute(sql`
        SELECT a.id::text AS "anggotaId", a.peran AS "peran", a.unit_kerja_id AS "unitKerjaId", u.name AS "unitNama",
               a.ditambahkan_at AS "ditambahkanAt",
               CASE WHEN a.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END AS "jenis",
               coalesce(a.surat_masuk_id, a.surat_keluar_id)::text AS "suratId",
               coalesce(sm.nomor_surat, sk.nomor_surat) AS "nomorSurat",
               coalesce(sm.perihal, sk.perihal) AS "perihal",
               to_char(coalesce(sm.tanggal_surat, sk.tanggal_surat), 'YYYY-MM-DD') AS "tanggalSurat",
               sm.dari AS "dari", sk.kepada AS "kepada",
               sk.naskah_dinas AS "naskahDinas", sk.approval_status AS "approvalStatus"
        FROM rangkaian_anggota a
        JOIN unit_kerja u ON u.id = a.unit_kerja_id
        LEFT JOIN surat_masuk sm ON sm.id = a.surat_masuk_id
        LEFT JOIN surat_keluar sk ON sk.id = a.surat_keluar_id
        WHERE a.rangkaian_id = ${rangkaianId}::uuid
          AND coalesce(sm.is_deleted, sk.is_deleted) IS NOT TRUE
        ORDER BY (a.peran = 'induk') DESC, a.ditambahkan_at, a.id
        LIMIT ${BATAS_NODE_DETAIL + 1}
    `));
}

async function muatRelasi(executor: ReadExecutor, rangkaianId: string): Promise<BarisRelasi[]> {
    return barisDari<BarisRelasi>(await executor.execute(sql`
        SELECT r.id::text AS "id", r.dari_anggota_id::text AS "dariAnggotaId", r.ke_anggota_id::text AS "keAnggotaId",
               r.jenis_relasi AS "jenisRelasi", r.keterangan AS "keterangan", r.created_at AS "createdAt"
        FROM rangkaian_relasi r
        WHERE r.rangkaian_id = ${rangkaianId}::uuid AND r.cancelled_at IS NULL
        ORDER BY r.created_at, r.id
        LIMIT 1000
    `));
}

// Kolom waktu surat_distributions bertipe timestamp tanpa zona dan berisi UTC.
// Dikirim sebagai ISO-8601 berakhiran Z, sama seperti Kotak Masuk dan Kotak
// Keluar; tanpa penanda zona, peramban membacanya sebagai jam setempat.
const POLA_WAKTU_UTC = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

async function muatDisposisi(executor: ReadExecutor, rangkaianId: string): Promise<BarisDisposisi[]> {
    return barisDari<BarisDisposisi>(await executor.execute(sql`
        SELECT d.id::text AS "id", d.surat_masuk_id::text AS "suratMasukId",
               d.target_unit_id AS "targetUnitId", u.name AS "targetUnitNama",
               d.status AS "status", d.instruction AS "instruction", d.rejection_reason AS "rejectionReason",
               d.catatan_penyelesaian AS "catatanPenyelesaian", to_char(d.batas_waktu, 'YYYY-MM-DD') AS "batasWaktu",
               d.penanggung_jawab AS "penanggungJawab", d.ditutup_pengawas AS "ditutupPengawas",
               d.penyelesaian_surat_keluar_id::text AS "penyelesaianSuratKeluarId",
               to_char(d.sent_at, ${POLA_WAKTU_UTC}) AS "sentAt",
               to_char(d.received_at, ${POLA_WAKTU_UTC}) AS "receivedAt",
               to_char(d.processed_at, ${POLA_WAKTU_UTC}) AS "processedAt"
        FROM surat_distributions d
        JOIN unit_kerja u ON u.id = d.target_unit_id
        WHERE d.rangkaian_id = ${rangkaianId}::uuid
        ORDER BY d.sent_at, d.id
        LIMIT 500
    `));
}

async function muatPeserta(executor: ReadExecutor, rangkaianId: string, disposisiLamaRead: boolean): Promise<PesertaRangkaian[]> {
    const lama = disposisiLamaRead
        ? sql`UNION ALL SELECT p.unit_kerja_id, 'disposisi_lama', 5 FROM rangkaian_peserta p WHERE p.rangkaian_id = ${rangkaianId}::uuid AND p.berakhir_at IS NULL`
        : sql.empty();
    return barisDari<PesertaRangkaian>(await executor.execute(sql`
        SELECT DISTINCT ON (j.unit_kerja_id) j.unit_kerja_id AS "unitKerjaId", u.name AS "nama", j.sumber AS "sumber"
        FROM (
            SELECT rs.unit_pencatat_id AS unit_kerja_id, 'pencatat' AS sumber, 1 AS urutan FROM rangkaian_surat rs WHERE rs.id = ${rangkaianId}::uuid
            UNION ALL SELECT rs.unit_pengolah_id, 'pengolah', 2 FROM rangkaian_surat rs WHERE rs.id = ${rangkaianId}::uuid AND rs.unit_pengolah_id IS NOT NULL
            UNION ALL SELECT a.unit_kerja_id, 'penulis', 3 FROM rangkaian_anggota a WHERE a.rangkaian_id = ${rangkaianId}::uuid
            UNION ALL SELECT d.target_unit_id, 'disposisi', 4 FROM surat_distributions d WHERE d.rangkaian_id = ${rangkaianId}::uuid AND d.status <> 'rejected'
            ${lama}
        ) j
        JOIN unit_kerja u ON u.id = j.unit_kerja_id
        ORDER BY j.unit_kerja_id, j.urutan
        LIMIT 200
    `));
}

async function muatTerkait(executor: ReadExecutor, rangkaianId: string): Promise<RangkaianTerkait[]> {
    return barisDari<RangkaianTerkait>(await executor.execute(sql`
        SELECT t.id::text AS "id", t.kode AS "kode", t.status AS "status", t.hubungan AS "hubungan"
        FROM (
            SELECT r.id, r.kode, r.status, 'lanjutan_dari' AS hubungan, r.created_at
            FROM rangkaian_surat r
            WHERE r.id = (SELECT lanjutan_dari_id FROM rangkaian_surat WHERE id = ${rangkaianId}::uuid)
            UNION ALL
            SELECT r.id, r.kode, r.status, 'dilanjutkan_oleh', r.created_at
            FROM rangkaian_surat r
            WHERE r.lanjutan_dari_id = ${rangkaianId}::uuid
        ) t
        ORDER BY t.created_at, t.id
        LIMIT ${BATAS_RANGKAIAN_TERKAIT}
    `));
}

async function tingkatRangkaian(
    executor: ReadExecutor,
    ctx: KonteksBaca,
    rs: Pick<BarisRangkaian, 'id' | 'unitPencatatId'>,
): Promise<AksesRangkaian | null> {
    if (ctx.user?.role === 'super_admin') return 'owner';
    if (ctx.pengawas && dalamCakupanPengawas(rs.unitPencatatId)) return 'pengawas';
    if (ctx.unitJangkauan) {
        const [row] = barisDari<{ peserta: boolean }>(await executor.execute(
            sql`SELECT ${jangkauanSql(sql`${rs.id}::uuid`, ctx.unitJangkauan, ctx.disposisiLamaRead)} AS "peserta"`,
        ));
        if (row?.peserta === true) return 'peserta';
    }
    return null;
}

/**
 * Tier baca rangkaian (sama dengan getDetail): null → 404; 'anggota' = hanya
 * ≥1 anggota terbaca tanpa jangkauan level rangkaian. Mengikuti rantai digabung
 * dengan penjaga yang identik dengan getDetail (batas hop/siklus → null, C-8),
 * agar GET dan aksi tulis tidak pernah berbeda 404/403 pada id yang sama.
 */
/** Ikuti rantai digabung_ke_id dengan penjaga getDetail (batas hop/siklus → null, C-8). */
async function ujungRantaiGabung(executor: ReadExecutor, rangkaianId: string): Promise<BarisRangkaian | null> {
    const dikunjungi = new Set<string>();
    let rs = await muatRangkaian(executor, rangkaianId);
    for (let hop = 0; rs && rs.status === 'digabung' && rs.digabungKeId; hop += 1) {
        if (hop >= BATAS_HOP_GABUNG || dikunjungi.has(rs.digabungKeId)) return null;
        dikunjungi.add(rs.id);
        rs = await muatRangkaian(executor, rs.digabungKeId);
    }
    return rs;
}

/**
 * Tier baca LEVEL RANGKAIAN saja (tanpa jatuhan 'anggota'): super_admin →
 * 'owner', pengawas unit pencatat → 'pengawas', peserta jangkauan → 'peserta',
 * selain itu null. Inilah predikat `penuh` getDetail: hanya pembaca penuh yang
 * boleh melihat placeholder anggota yang tidak terbaca (A-I3, Lacak).
 */
export async function tingkatRangkaianPenuh(
    user: RecordUser | undefined,
    rangkaianId: string,
    executor: ReadExecutor = db,
    konteks?: KonteksBaca,
): Promise<AksesRangkaian | null> {
    const rs = await ujungRantaiGabung(executor, rangkaianId);
    if (!rs) return null;
    return tingkatRangkaian(executor, konteks ?? await resolveKonteksBaca(user, executor), rs);
}

/** Baris rangkaian_surat yang sudah dimuat pemanggil daftar. */
export interface RangkaianTermuat {
    id: string;
    status: string;
    unitPencatatId: string;
}

/**
 * `konteks` dan `termuat` hanya penghemat kueri untuk pemanggil daftar yang
 * sudah memilikinya; keputusan tidak berubah. `konteks` dipakai hanya bila
 * dibuat untuk `user` yang sama. Baris `termuat` yang bukan 'digabung' adalah
 * ujung rantainya sendiri; baris digabung tetap mengikuti rantai seperti getDetail.
 */
export async function tingkatAksesRangkaian(
    user: RecordUser | undefined,
    rangkaianId: string,
    executor: ReadExecutor = db,
    konteks?: KonteksBaca,
    termuat?: RangkaianTermuat,
): Promise<AksesRangkaian | 'anggota' | null> {
    const rs = termuat && termuat.status !== 'digabung'
        ? termuat
        : await ujungRantaiGabung(executor, rangkaianId);
    if (!rs) return null;
    const ctx = konteks && konteks.user === user ? konteks : await resolveKonteksBaca(user, executor);
    const tingkat = await tingkatRangkaian(executor, ctx, rs);
    if (tingkat) return tingkat;
    const anggota = await muatAnggota(executor, rs.id);
    const akses = await recordAccessService.checkMany(
        user,
        anggota.slice(0, BATAS_NODE_DETAIL).map(row => ({ type: row.jenis, id: row.suratId })),
        executor,
        ctx,
    );
    return [...akses.values()].some(a => a.allowed) ? 'anggota' : null;
}

export const rangkaianReadService = {
    async findRangkaianIdBySurat(
        jenis: JenisRekamanRangkaian,
        suratId: string,
        executor: ReadExecutor = db,
    ): Promise<string | null> {
        const kolom = sql.raw(jenis === 'surat_masuk' ? 'surat_masuk_id' : 'surat_keluar_id');
        const [row] = barisDari<{ rangkaianId: string }>(await executor.execute(
            sql`SELECT rangkaian_id::text AS "rangkaianId" FROM rangkaian_anggota WHERE ${kolom} = ${suratId}::uuid LIMIT 1`,
        ));
        return row?.rangkaianId ?? null;
    },

    /**
     * Rangkaian tersamar untuk pembaca. null → 404 (tidak ada jalur baca).
     * Pembaca "penuh" (super_admin, pengawas, peserta) mendapat placeholder
     * untuk node yang tidak boleh dibaca; pembaca tanpa jangkauan hanya
     * menerima node yang dapat dibacanya.
     */
    async getDetail(
        user: RecordUser | undefined,
        rangkaianId: string,
        executor: ReadExecutor = db,
    ): Promise<RangkaianDetailBaca | null> {
        let rs = await muatRangkaian(executor, rangkaianId);
        if (!rs) return null;
        let dialihkanDari: RangkaianDetail['dialihkanDari'] = null;
        if (rs.status === 'digabung' && rs.digabungKeId) {
            // Rantai gabung (A→B→C) terjadi bila B masih aktif ketika A
            // digabung ke B, dan B baru digabung ke C setelahnya -- baris
            // yang sudah digabung tidak pernah diperbarui lagi. dialihkanDari
            // selalu menunjuk rangkaian yang ASLINYA diminta (A), bukan hop
            // antara, walau resolusi mengikuti seluruh rantai ke target akhir.
            const asal: RangkaianDetail['dialihkanDari'] = { id: rs.id, kode: rs.kode };
            const dikunjungi = new Set<string>([rs.id]);
            let hop = 0;
            while (rs.status === 'digabung' && rs.digabungKeId) {
                if (hop >= BATAS_HOP_GABUNG || dikunjungi.has(rs.digabungKeId)) return null;
                const target = await muatRangkaian(executor, rs.digabungKeId);
                if (!target) return null;
                dikunjungi.add(target.id);
                rs = target;
                hop += 1;
            }
            dialihkanDari = asal;
        }

        const [ctx, barisAnggota] = await Promise.all([
            resolveKonteksBaca(user, executor),
            muatAnggota(executor, rs.id),
        ]);
        const truncated = barisAnggota.length > BATAS_NODE_DETAIL;
        const dipakai = barisAnggota.slice(0, BATAS_NODE_DETAIL);
        const [akses, tingkat] = await Promise.all([
            recordAccessService.checkMany(
                user,
                dipakai.map(row => ({ type: row.jenis, id: row.suratId })),
                executor,
                ctx,
            ),
            tingkatRangkaian(executor, ctx, rs),
        ]);
        const aksesAnggota = (row: BarisAnggota): ReadAccessResult | undefined =>
            akses.get(readRefKey({ type: row.jenis, id: row.suratId }));
        const penuh = tingkat !== null;
        if (!penuh && !dipakai.some(row => aksesAnggota(row)?.allowed === true)) return null;

        const dapatAjukan = isAjukanAksesEnabled();
        const terlihat = new Set<string>();
        const tersamar = new Set<string>();
        const anggota: Array<AnggotaTerlihat | AnggotaTersamar> = [];
        // Jalur lintas unit terbaik di antara anggota yang benar-benar
        // terlihat (checkMany per surat), dipakai sebagai jatuhan aksesMelalui
        // saat tier rangkaian (tingkat) null -- lihat komentar di aksesMelalui.
        let viaLintas: 'pengawas' | 'peserta' | null = null;
        const grantIds = new Set<string>();
        for (const row of dipakai) {
            const a = aksesAnggota(row);
            if (a?.allowed && a.via) {
                terlihat.add(row.anggotaId);
                if (a.via !== 'owner' && a.grantId) grantIds.add(a.grantId);
                if (a.via === 'pengawas') viaLintas = 'pengawas';
                else if (a.via === 'peserta' && viaLintas !== 'pengawas') viaLintas = 'peserta';
                anggota.push({
                    anggotaId: row.anggotaId,
                    jenis: row.jenis,
                    suratId: row.suratId,
                    peran: row.peran,
                    unitKerjaId: row.unitKerjaId,
                    unitNama: row.unitNama,
                    nomorSurat: row.nomorSurat,
                    perihal: row.perihal,
                    tanggalSurat: row.tanggalSurat,
                    dari: row.jenis === 'surat_masuk' ? row.dari : null,
                    kepada: row.jenis === 'surat_keluar' ? row.kepada : null,
                    naskahDinas: row.naskahDinas,
                    approvalStatus: row.approvalStatus,
                    ditambahkanAt: iso(row.ditambahkanAt)!,
                    masked: false,
                    aksesMelalui: a.via,
                });
            } else if (penuh) {
                tersamar.add(row.anggotaId);
                // C-2: kelas tak dikenal juga tersamar, tetapi requestViaRangkaian menolaknya (409).
                anggota.push(samarkanAnggota(row, dapatAjukan && a?.masked === true && requiresExplicitAccessGrant(a?.classification)));
            }
        }
        const tampil = (id: string) => terlihat.has(id) || tersamar.has(id);
        const induk = dipakai.find(row => row.peran === 'induk');
        const judul = induk && terlihat.has(induk.anggotaId) ? rs.judul : judulTersamar(rs.kode);

        const [rawRelasi, rawDisposisi, peserta, rangkaianTerkait] = await Promise.all([
            muatRelasi(executor, rs.id),
            muatDisposisi(executor, rs.id),
            penuh ? muatPeserta(executor, rs.id, ctx.disposisiLamaRead) : Promise.resolve([]),
            penuh ? muatTerkait(executor, rs.id) : Promise.resolve([]),
        ]);

        const relasi: RelasiRangkaian[] = rawRelasi
            .filter(row => tampil(row.dariAnggotaId) && tampil(row.keAnggotaId))
            .map(row => ({
                id: row.id,
                dariAnggotaId: row.dariAnggotaId,
                keAnggotaId: row.keAnggotaId,
                jenisRelasi: row.jenisRelasi,
                keterangan: terlihat.has(row.dariAnggotaId) && terlihat.has(row.keAnggotaId) ? row.keterangan : null,
                createdAt: iso(row.createdAt)!,
            }));

        const anggotaSm = new Map(dipakai.filter(row => row.jenis === 'surat_masuk').map(row => [row.suratId, row]));
        const anggotaSk = new Map(dipakai.filter(row => row.jenis === 'surat_keluar').map(row => [row.suratId, row]));
        const disposisi: DisposisiRangkaian[] = [];
        for (const row of rawDisposisi) {
            const sm = anggotaSm.get(row.suratMasukId);
            const smTerlihat = Boolean(sm && terlihat.has(sm.anggotaId));
            if (!penuh && !smTerlihat) continue;
            const sk = row.penyelesaianSuratKeluarId ? anggotaSk.get(row.penyelesaianSuratKeluarId) : undefined;
            disposisi.push({
                id: row.id,
                suratMasukAnggotaId: sm && tampil(sm.anggotaId) ? sm.anggotaId : null,
                targetUnit: { id: row.targetUnitId, nama: row.targetUnitNama },
                status: row.status,
                sentAt: iso(row.sentAt)!,
                receivedAt: iso(row.receivedAt),
                processedAt: iso(row.processedAt),
                batasWaktu: row.batasWaktu,
                penanggungJawab: row.penanggungJawab === true,
                ditutupPengawas: row.ditutupPengawas === true,
                instruction: smTerlihat ? row.instruction : null,
                catatanPenyelesaian: smTerlihat ? row.catatanPenyelesaian : null,
                rejectionReason: smTerlihat ? row.rejectionReason : null,
                penyelesaianAnggotaId: sk && terlihat.has(sk.anggotaId) ? sk.anggotaId : null,
                masked: !smTerlihat,
            });
        }

        const detail: RangkaianDetail = {
            rangkaian: {
                id: rs.id,
                kode: rs.kode,
                status: rs.status,
                asal: rs.asal,
                judul,
                tahun: Number(rs.tahun),
                unitPencatat: { id: rs.unitPencatatId, nama: rs.unitPencatatNama },
                unitPengolah: rs.unitPengolahId ? { id: rs.unitPengolahId, nama: rs.unitPengolahNama ?? rs.unitPengolahId } : null,
                klasifikasiItemId: rs.klasifikasiItemId,
                // Sama seperti rangkaianTerkait: seorang pembaca tanpa jangkauan
                // pada level RANGKAIAN ini (penuh===false) yang hanya melihat
                // payloadnya karena satu anggota kebetulan terbaca (viaLintas)
                // tidak berhak mengetahui rangkaian lanjutan lain -- itu adalah
                // fakta pada level rangkaian, bukan pada level surat anggota.
                lanjutanDariId: penuh ? rs.lanjutanDariId : null,
                selesaiAt: iso(rs.selesaiAt),
                selesaiManual: rs.selesaiManual === true,
                diberkaskanAt: iso(rs.diberkaskanAt),
                createdAt: iso(rs.createdAt)!,
            },
            dialihkanDari,
            // Tier rangkaian (tingkat) menilai jangkauan atas RANGKAIAN itu
            // sendiri (unit_pencatat_id / jangkauanSql atas rangkaian ini).
            // Bila null, pembaca tidak "penuh" pada level rangkaian -- tetapi
            // checkMany menilai jangkauan PER SURAT, dan bisa saja meloloskan
            // satu atau lebih anggota lewat jalur lintas unit (pengawas atas
            // unit anggota tertentu, atau peserta atas rangkaian anggota lain
            // yang kebetulan surat itu juga menjadi anggotanya) walau
            // rangkaian ini sendiri di luar jangkauan pembaca. Melabeli
            // pembacaan itu 'owner' menyembunyikan pembacaan lintas unit dari
            // gerbang audit hilir yang melewatkan via==='owner' (spec §4.10).
            // Jatuhkan ke jalur lintas unit terbaik di antara anggota yang
            // terlihat sebelum menjatuhkan ke 'owner' yang sesungguhnya murni
            // milik sendiri (tidak ada anggota yang terlihat lewat jalur
            // lintas unit sama sekali).
            aksesMelalui: tingkat ?? viaLintas ?? 'owner',
            peserta,
            anggota,
            relasi,
            disposisi,
            rangkaianTerkait,
            aksiDiizinkan: [],
            truncated,
        };
        Object.defineProperty(detail, 'grantIds', { value: [...grantIds], enumerable: false });
        Object.defineProperty(detail, 'readContext', { value: ctx, enumerable: false });
        return detail;
    },
};

export default rangkaianReadService;
