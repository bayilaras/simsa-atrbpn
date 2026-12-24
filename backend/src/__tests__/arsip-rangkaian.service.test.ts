// backend/src/__tests__/arsip-rangkaian.service.test.ts
// Arsipkan Berkas: menutup alur surat dan membuat berkas arsipnya dalam satu
// transaksi, di atas rantai migrasi penuh (termasuk 0060 dan 0061).
import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { createRangkaianP5Database, P5_IDS, seedBerkasDiberkaskan, seedRangkaianBase } from './helpers/rangkaian-p5-pglite.js';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database.js', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));

const superA = { id: P5_IDS.superA, email: 'super-a@example.test', role: 'super_admin', unitKerjaId: null };
const tu = { id: P5_IDS.tu, email: 'tu@example.test', role: 'admin_unit', unitKerjaId: 'sesditjen' };
const bppt = { id: P5_IDS.bppt, email: 'bppt@example.test', role: 'admin_unit', unitKerjaId: 'dir_bppt' };
const audit = (user: { id: string; email: string }) => ({ userId: user.id, userEmail: user.email, ipAddress: '127.0.0.1' });

const RULE_KLAS = '73000000-0000-4000-8000-000000000001';
const RULE_JRA = '73000000-0000-4000-8000-000000000002';
const LOKASI_BPPT = '73000000-0000-4000-8000-0000000000a1';
const LOKASI_SES = '73000000-0000-4000-8000-0000000000a2';

let database: PGlite;
let klasAktif: number;
let jraAktif: number;
let klasDraf: number;
let service: typeof import('../services/rangkaian/arsip-rangkaian.service.js').arsipRangkaianService;
let urut = 0;

const id = (awalan: string, n: number) => `${awalan}-0000-4000-8000-${String(n).padStart(12, '0')}`;

/**
 * Alur surat TU → BPPT: surat masuk milik sesditjen, disposisi ke dir_bppt,
 * dan nota dinas balasan milik dir_bppt.
 */
async function buatAlur(opsi: {
    status?: 'aktif' | 'selesai';
    disposisi?: 'processed' | 'received';
    persetujuanSk?: string;
    sifatSm?: string;
    asal?: string;
} = {}) {
    urut += 1;
    const n = urut;
    const ids = {
        rangkaian: id('74000000', n), sm: id('74100000', n), sk: id('74200000', n),
        anggotaSm: id('74300000', n), anggotaSk: id('74400000', n),
        kode: `RS-2026-8${String(n).padStart(5, '0')}`,
    };
    const status = opsi.status ?? 'selesai';
    await database.exec(`
        INSERT INTO surat_masuk (id, unit_kerja_id, no_urut, tahun, nomor_surat, perihal, sifat_surat, tanggal_surat, dari)
        VALUES ('${ids.sm}', 'sesditjen', ${8000 + n}, 2026, 'SM-UJI/${n}/2026', 'Permohonan data ${n}', '${opsi.sifatSm ?? 'Biasa'}', '2026-03-0${(n % 8) + 1}', 'Kanwil Uji');
        INSERT INTO surat_keluar (id, unit_kerja_id, no_urut, tahun, nomor_surat, perihal, kepada, naskah_dinas, tanggal_surat, klasifikasi_keamanan, approval_status)
        VALUES ('${ids.sk}', 'dir_bppt', ${8000 + n}, 2026, 'ND-UJI/${n}/2026', 'Jawaban permohonan ${n}', 'Sesditjen', 'Nota Dinas', '2026-03-1${n % 9}', 'biasa', '${opsi.persetujuanSk ?? 'approved'}');
        INSERT INTO rangkaian_surat (id, kode, asal, status, unit_pencatat_id, unit_pengolah_id, judul, tahun${status === 'selesai' ? ', selesai_at' : ''})
        VALUES ('${ids.rangkaian}', '${ids.kode}', '${opsi.asal ?? 'surat_masuk'}', '${status}', 'sesditjen', 'dir_bppt', 'Permohonan data ${n}', 2026${status === 'selesai' ? ', now()' : ''});
        INSERT INTO rangkaian_anggota (id, rangkaian_id, surat_masuk_id, surat_keluar_id, unit_kerja_id, peran) VALUES
          ('${ids.anggotaSm}', '${ids.rangkaian}', '${ids.sm}', NULL, 'sesditjen', 'induk'),
          ('${ids.anggotaSk}', '${ids.rangkaian}', NULL, '${ids.sk}', 'dir_bppt', 'anggota');
        INSERT INTO rangkaian_relasi (rangkaian_id, dari_anggota_id, ke_anggota_id, jenis_relasi)
        VALUES ('${ids.rangkaian}', '${ids.anggotaSk}', '${ids.anggotaSm}', 'balasan');
        INSERT INTO surat_distributions (surat_masuk_id, source_unit_id, target_unit_id, status, rangkaian_id, penanggung_jawab)
        VALUES ('${ids.sm}', 'sesditjen', 'dir_bppt', '${opsi.disposisi ?? 'processed'}', '${ids.rangkaian}', true);
    `);
    return ids;
}

const masukan = (nomorBerkas: string, lain: Record<string, unknown> = {}) => ({
    unitPengolahId: 'dir_bppt', klasifikasiItemId: klasAktif, jraItemId: jraAktif,
    nomorBerkas, uraianBerkas: `Berkas ${nomorBerkas}`, konfirmasi: true as const, ...lain,
});
const satu = async <T = any>(query: string) => (await database.query<T>(query)).rows[0];
const semua = async <T = any>(query: string) => (await database.query<T>(query)).rows;

beforeAll(async () => {
    database = await createRangkaianP5Database();
    ({ klasA: klasDraf } = await seedRangkaianBase(database));
    const sumber = '1'.repeat(64);
    // Rule set aktif disiapkan tanpa trigger tata kelola (bukan yang diuji di sini),
    // lalu peran dikembalikan supaya seluruh trigger berjalan selama pengujian.
    await database.exec('RESET ROLE; SET session_replication_role = replica;');
    await database.query(
        `INSERT INTO regulatory_rule_sets (
            id, instrument_type, version, name, legal_basis, regulation_number, status, effective_from,
            source_document_name, source_document_sha256, created_by
        ) VALUES
            ($1, 'klasifikasi', '2026-uji', 'Klasifikasi Uji', 'Peraturan Uji', '1/2026', 'active', '2026-01-01', 'klas.pdf', $3, $4),
            ($2, 'jra', '2026-uji', 'JRA Uji', 'Peraturan Uji', '2/2026', 'active', '2026-01-01', 'jra.pdf', $3, $4)`,
        [RULE_KLAS, RULE_JRA, sumber, P5_IDS.superA],
    );
    jraAktif = (await database.query<{ id: number }>(
        `INSERT INTO jadwal_retensi_arsip (
            rule_set_id, kode, uraian, retensi_aktif, retensi_inaktif, keterangan,
            tipe, active_months, inactive_months, calculation_mode, disposition_code, content_hash
        ) VALUES ($1, 'PT.01.01', 'Penataan Uji', '2 tahun', '3 tahun', 'Musnah',
            'substantif', 24, 36, 'duration', 'musnah', $2) RETURNING id`,
        [RULE_JRA, '2'.repeat(64)],
    )).rows[0].id;
    klasAktif = (await database.query<{ id: number }>(
        `INSERT INTO klasifikasi_arsip (rule_set_id, kode, jenis, tipe, source_record_key, content_hash)
         VALUES ($1, 'PT.01', 'Pertanahan Uji', 'substantif', 'uji:PT.01', $2) RETURNING id`,
        [RULE_KLAS, '3'.repeat(64)],
    )).rows[0].id;
    await database.exec(`
        INSERT INTO storage_locations (id, unit_kerja_id, code, name, level) VALUES
          ('${LOKASI_BPPT}', 'dir_bppt', 'B-01', 'Boks 1 BPPT', 'box'),
          ('${LOKASI_SES}', 'sesditjen', 'S-01', 'Boks 1 TU', 'box');
        SET session_replication_role = origin;
        SET ROLE simsa_migrator;`);
    holder.db = drizzle(database, { schema });
    ({ arsipRangkaianService: service } = await import('../services/rangkaian/arsip-rangkaian.service.js'));
}, 240_000);
afterAll(async () => { await database?.close(); });

describe('Arsipkan Berkas', () => {
    it('unit pengolah menutup alur dan mendapat berkas arsip, butir, dan draf pemicu retensi', async () => {
        const alur = await buatAlur();
        const hasil = await service.arsipkan(bppt, alur.rangkaian, masukan('B-001', { storageLocationId: LOKASI_BPPT }), audit(bppt));

        expect(hasil.rangkaian).toMatchObject({ id: alur.rangkaian, status: 'diberkaskan', unitPengolahId: 'dir_bppt' });
        expect(hasil.arsip).toMatchObject({ unitKerjaId: 'dir_bppt', klasifikasiKeamanan: 'biasa', jumlahButir: 2, dapatDibuka: true });
        expect(hasil.pemicuRetensi).toMatchObject({ dicatat: true });

        const rangkaian = await satu(`SELECT status, unit_pengolah_id, klasifikasi_item_id FROM rangkaian_surat WHERE id = '${alur.rangkaian}'`);
        expect(rangkaian).toEqual({ status: 'diberkaskan', unit_pengolah_id: 'dir_bppt', klasifikasi_item_id: klasAktif });

        const arsip = await satu(`SELECT * FROM arsip WHERE rangkaian_id = '${alur.rangkaian}'`);
        expect(arsip).toMatchObject({
            id: hasil.arsip.id, unit_kerja_id: 'dir_bppt', jenis_arsip: 'masuk', source_surat_id: null,
            nomor_berkas: 'B-001', jumlah: 2, storage_location_id: LOKASI_BPPT, nomor_surat_original: alur.kode,
            rule_provenance_status: 'verified', retensi_aktif: '2 tahun', retensi_inaktif: '3 tahun',
            current_retention_trigger_event_id: null, retention_trigger_date: null,
        });

        const butir = await semua(`SELECT nomor_item, uraian_item, source_surat_masuk_id, source_surat_keluar_id
                                     FROM arsip_items WHERE arsip_id = '${hasil.arsip.id}' ORDER BY nomor_item`);
        expect(butir).toEqual([
            // Surat masuk milik unit pencatat: tercatat tanpa nomor dan perihal di berkas unit pengolah.
            { nomor_item: '1', uraian_item: `Surat masuk dari Sekretariat Direktorat Jenderal (rincian pada alur surat ${alur.kode})`, source_surat_masuk_id: alur.sm, source_surat_keluar_id: null },
            { nomor_item: '2', uraian_item: expect.stringContaining(`ND-UJI/${urut}/2026`), source_surat_masuk_id: null, source_surat_keluar_id: alur.sk },
        ]);

        // Keputusan lintas unit: surat anggota tidak ditandai terarsip satu per satu.
        expect(await satu(`SELECT is_archived FROM surat_masuk WHERE id = '${alur.sm}'`)).toEqual({ is_archived: false });
        expect(await satu(`SELECT is_archived FROM surat_keluar WHERE id = '${alur.sk}'`)).toEqual({ is_archived: false });

        const pemicu = await satu(`SELECT event_type, label, evidence_uri, actor_id, revision FROM retention_trigger_events WHERE arsip_id = '${hasil.arsip.id}'`);
        expect(pemicu).toEqual({
            event_type: 'berkas_ditutup', label: `Berkas ditutup: Alur surat ${alur.kode}`,
            evidence_uri: `urn:simsa:rangkaian:${alur.kode}`, actor_id: P5_IDS.bppt, revision: 1,
        });
        // Draf belum menjadi pemicu yang berlaku: verifikasi tetap oleh petugas lain.
        expect(await satu(`SELECT count(*)::int AS n FROM retention_trigger_verifications`)).toEqual({ n: 0 });

        const catatan = await semua(`SELECT action, entity_type FROM audit_log WHERE entity_id IN ('${alur.rangkaian}', '${hasil.arsip.id}') ORDER BY action, entity_type`);
        expect(catatan).toEqual(expect.arrayContaining([
            { action: 'archive', entity_type: 'rangkaian_surat' },
            { action: 'create', entity_type: 'arsip' },
            { action: 'status_change', entity_type: 'rangkaian_surat' },
        ]));
    });

    it('pencatat dari unit lain boleh mengarsipkan, tetapi tidak memakai lokasi, tidak mencatat pemicu, dan tidak membuka arsip unit pengolah', async () => {
        const alur = await buatAlur();
        await expect(service.arsipkan(tu, alur.rangkaian, masukan('B-002', { storageLocationId: LOKASI_BPPT }), audit(tu)))
            .rejects.toMatchObject({ statusCode: 400 });
        expect(await satu(`SELECT status FROM rangkaian_surat WHERE id = '${alur.rangkaian}'`)).toEqual({ status: 'selesai' });

        const hasil = await service.arsipkan(tu, alur.rangkaian, masukan('B-002'), audit(tu));
        expect(hasil.arsip).toMatchObject({ unitKerjaId: 'dir_bppt', storageLocationId: null, dapatDibuka: false });
        expect(hasil.pemicuRetensi).toEqual({ dicatat: false, alasan: 'bukan_unit_pengolah' });
        expect(await satu(`SELECT count(*)::int AS n FROM retention_trigger_events WHERE arsip_id = '${hasil.arsip.id}'`)).toEqual({ n: 0 });

        expect(await service.ringkasanBerkasArsip(tu, alur.rangkaian)).toEqual({ dapatDibuka: false, diarsipkanAt: expect.any(String) });
        expect(await service.ringkasanBerkasArsip(bppt, alur.rangkaian)).toMatchObject({
            dapatDibuka: true, arsipId: hasil.arsip.id, nomorBerkas: 'B-002', adaLokasi: false, statusPemicuRetensi: 'belum',
        });
    });

    it('lokasi simpan unit lain ditolak dan tidak ada yang tersimpan', async () => {
        const alur = await buatAlur();
        await expect(service.arsipkan(bppt, alur.rangkaian, masukan('B-003', { storageLocationId: LOKASI_SES }), audit(bppt)))
            .rejects.toMatchObject({ statusCode: 400 });
        expect(await satu(`SELECT status FROM rangkaian_surat WHERE id = '${alur.rangkaian}'`)).toEqual({ status: 'selesai' });
        expect(await satu(`SELECT count(*)::int AS n FROM arsip WHERE rangkaian_id = '${alur.rangkaian}'`)).toEqual({ n: 0 });
    });

    it('alur yang masih punya disposisi terbuka atau surat keluar belum disetujui ditolak 409', async () => {
        const terbuka = await buatAlur({ status: 'aktif', disposisi: 'received' });
        await expect(service.arsipkan(bppt, terbuka.rangkaian, masukan('B-004'), audit(bppt))).rejects.toMatchObject({ statusCode: 409 });
        const draf = await buatAlur({ status: 'aktif', persetujuanSk: 'draft' });
        await expect(service.arsipkan(bppt, draf.rangkaian, masukan('B-005'), audit(bppt))).rejects.toMatchObject({ statusCode: 409 });
        expect(await satu(`SELECT count(*)::int AS n FROM arsip WHERE rangkaian_id IN ('${terbuka.rangkaian}', '${draf.rangkaian}')`)).toEqual({ n: 0 });
        expect(await satu(`SELECT status FROM rangkaian_surat WHERE id = '${terbuka.rangkaian}'`)).toEqual({ status: 'aktif' });
    });

    it('nomor berkas ganda di unit dan tahun yang sama ditolak dan alur tetap terbuka', async () => {
        const pertama = await buatAlur();
        await service.arsipkan(bppt, pertama.rangkaian, masukan('B-GANDA'), audit(bppt));
        const kedua = await buatAlur();
        await expect(service.arsipkan(bppt, kedua.rangkaian, masukan('B-GANDA'), audit(bppt))).rejects.toMatchObject({ statusCode: 409 });
        expect(await satu(`SELECT status FROM rangkaian_surat WHERE id = '${kedua.rangkaian}'`)).toEqual({ status: 'selesai' });
    });

    it('kelas berkas mengikuti anggota tertinggi dan butir tidak memuat isi surat terkendali', async () => {
        const alur = await buatAlur({ sifatSm: 'Rahasia' });
        await expect(service.arsipkan(superA, alur.rangkaian, masukan('B-006', { klasifikasiKeamanan: 'biasa' }), audit(superA)))
            .rejects.toMatchObject({ statusCode: 422 });

        const hasil = await service.arsipkan(bppt, alur.rangkaian, masukan('B-006'), audit(bppt));
        expect(hasil.arsip).toMatchObject({ klasifikasiKeamanan: 'rahasia', dapatDibuka: false });
        expect(hasil.pemicuRetensi).toEqual({ dicatat: false, alasan: 'arsip_terkendali' });

        const butir = await semua<{ uraian_item: string }>(`SELECT uraian_item FROM arsip_items WHERE arsip_id = '${hasil.arsip.id}' ORDER BY nomor_item`);
        expect(butir[0].uraian_item).not.toContain('SM-UJI');
        expect(butir[0].uraian_item).not.toContain('Permohonan data');
        expect(butir[0].uraian_item).toContain(alur.kode);
        expect(butir[1].uraian_item).toContain('ND-UJI');
    });

    it('rangkaian yang sudah diberkaskan hanya dibuatkan berkas arsip, sekali saja', async () => {
        const { rangkaianId } = await seedBerkasDiberkaskan(database, klasAktif);
        await expect(service.arsipkan(superA, rangkaianId, masukan('B-LAMA', { unitPengolahId: 'dir_ptep' }), audit(superA)))
            .rejects.toMatchObject({ statusCode: 409 });

        const hasil = await service.arsipkan(superA, rangkaianId, { jraItemId: jraAktif, nomorBerkas: 'B-LAMA', uraianBerkas: 'Berkas lama', konfirmasi: true }, audit(superA));
        expect(hasil.rangkaian).toMatchObject({ status: 'diberkaskan', unitPengolahId: 'dir_bppt' });
        expect(hasil.arsip).toMatchObject({ unitKerjaId: 'dir_bppt', jumlahButir: 1, dapatDibuka: true });
        expect(await satu(`SELECT unit_pengolah_id, klasifikasi_item_id FROM rangkaian_surat WHERE id = '${rangkaianId}'`))
            .toEqual({ unit_pengolah_id: 'dir_bppt', klasifikasi_item_id: klasAktif });

        await expect(service.arsipkan(superA, rangkaianId, { jraItemId: jraAktif, nomorBerkas: 'B-LAMA-2', uraianBerkas: 'Berkas lama', konfirmasi: true }, audit(superA)))
            .rejects.toMatchObject({ statusCode: 409 });

        // Unit pengolah dan klasifikasi rangkaian tidak lagi dikoreksi setelah berkas arsipnya ada.
        const koreksi = (await import('../services/rangkaian-koreksi.service.js')).default;
        await expect(koreksi.ajukan(superA, rangkaianId, { unitPengolahBaru: 'dir_ptep', klasifikasiBaru: klasAktif, alasan: 'Unit pengolah salah pilih saat pemberkasan' }))
            .rejects.toMatchObject({ statusCode: 409 });
        expect((await koreksi.daftar(superA, rangkaianId)).dapatMengajukan).toBe(false);
    });

    it('pengguna tanpa peran atas alur ditolak', async () => {
        const alur = await buatAlur();
        const ptep = { id: P5_IDS.bppt, email: 'ptep@example.test', role: 'admin_unit', unitKerjaId: 'dir_ptep' };
        await expect(service.arsipkan(ptep, alur.rangkaian, masukan('B-007'), audit(ptep))).rejects.toMatchObject({ statusCode: expect.any(Number) });
        expect(await satu(`SELECT count(*)::int AS n FROM arsip WHERE rangkaian_id = '${alur.rangkaian}'`)).toEqual({ n: 0 });
    });
});

describe('Bahan dialog dan penahan arsip satuan', () => {
    it('opsiArsip menyamarkan anggota yang tidak boleh dibaca dan melaporkan kelas tertinggi', async () => {
        const alur = await buatAlur({ sifatSm: 'Rahasia' });
        const opsi = await service.opsiArsip(bppt, alur.rangkaian);
        expect(opsi).toMatchObject({ kode: alur.kode, tahun: 2026, kelasTertinggi: 'rahasia', sudahAdaBerkasArsip: false });
        expect(opsi.penghalang).toEqual({ disposisiTerbuka: 0, suratKeluarTertahan: 0 });
        const sm = opsi.anggota.find((item) => item.jenis === 'surat_masuk')!;
        const sk = opsi.anggota.find((item) => item.jenis === 'surat_keluar')!;
        expect(sm).toMatchObject({ masked: true, suratId: null, nomorSurat: null, perihal: null, adaBerkas: null });
        expect(sk).toMatchObject({ masked: false, suratId: alur.sk, nomorSurat: expect.stringContaining('ND-UJI'), adaBerkas: false });
    });

    it('surat anggota alur yang masih berjalan tidak diarsipkan satu per satu', async () => {
        const { alasanArsipSatuanDitahan, arsipMelaluiRangkaian, kesiapanArsipSurat } = await import('../services/rangkaian/kesiapan-arsip.js');
        const { computeSuratAksi, computeRangkaianAksi } = await import('../services/rangkaian/aksi.js');

        const berjalan = await buatAlur({ status: 'aktif', disposisi: 'received', persetujuanSk: 'pending' });
        const k1 = await kesiapanArsipSurat('surat_masuk', berjalan.sm);
        expect(k1).toMatchObject({ kode: berjalan.kode, status: 'aktif', disposisiTerbuka: 1, suratKeluarTertahan: 1, berkasArsipId: null });
        expect(arsipMelaluiRangkaian(k1)).toBe(true);
        // Alasan tidak memuat jumlah disposisi atau surat keluar yang tertahan (mencakup surat yang tersamar bagi pembaca lain).
        expect(alasanArsipSatuanDitahan(k1)).toContain(`masih ditangani dalam alur surat ${berjalan.kode}`);
        expect(alasanArsipSatuanDitahan(k1)).not.toMatch(/\d+ (disposisi|surat keluar)/);

        const lama = await buatAlur({ asal: 'data_lama' });
        expect(alasanArsipSatuanDitahan(await kesiapanArsipSurat('surat_keluar', lama.sk))).toBeNull();
        expect(await kesiapanArsipSurat('surat_masuk', '75000000-0000-4000-8000-000000000001')).toBeNull();

        const selesai = await buatAlur();
        const hasil = await service.arsipkan(bppt, selesai.rangkaian, masukan('B-008'), audit(bppt));
        const k3 = await kesiapanArsipSurat('surat_keluar', selesai.sk);
        expect(k3).toMatchObject({ status: 'diberkaskan', berkasArsipId: hasil.arsip.id });
        expect(alasanArsipSatuanDitahan(k3)).toContain('sudah menjadi bagian dari berkas arsip');

        const dasar = {
            jenis: 'surat_masuk' as const, via: 'owner' as const, mutable: true, isArchived: false, naskahDinas: null,
            rangkaian: null, distribusiUnitSaya: null, pengawasDalamCakupan: false,
        };
        expect(computeSuratAksi('admin_unit', dasar)).toContain('arsipkan');
        const ditahan = computeSuratAksi('admin_unit', { ...dasar, arsipMelaluiRangkaian: true });
        expect(ditahan).not.toContain('arsipkan');
        expect(ditahan).toContain('edit');

        const rangkaianLama = {
            role: 'admin_unit', unitEfektif: 'dir_bppt', pengawas: false, pengawasTutup: false,
            rangkaian: { status: 'diberkaskan' as const, unitPencatatId: 'sesditjen', unitPengolahId: 'dir_bppt' },
            selesaiManual: false, adaPenghalang: false, adaDisposisiTerbukaDalamCakupan: false,
        };
        expect(computeRangkaianAksi(rangkaianLama)).toEqual([]);
        expect(computeRangkaianAksi({ ...rangkaianLama, diberkaskanTanpaArsip: true })).toEqual(['buat_berkas_arsip']);
        expect(computeRangkaianAksi({ ...rangkaianLama, unitEfektif: 'dir_ptep', diberkaskanTanpaArsip: true })).toEqual([]);
    });
});

describe('Pengaman basis data (migrasi 0060)', () => {
    it('berkas arsip rangkaian tidak dapat dihapus, dipindah, atau dibuat untuk rangkaian yang belum diberkaskan', async () => {
        const alur = await buatAlur();
        const hasil = await service.arsipkan(bppt, alur.rangkaian, masukan('B-009'), audit(bppt));
        await expect(database.exec(`DELETE FROM arsip WHERE id = '${hasil.arsip.id}'`)).rejects.toThrow();
        await expect(database.exec(`UPDATE arsip SET rangkaian_id = NULL WHERE id = '${hasil.arsip.id}'`)).rejects.toThrow();

        const terbuka = await buatAlur({ status: 'aktif' });
        await expect(database.exec(`INSERT INTO arsip (unit_kerja_id, jenis_arsip, tahun, rangkaian_id)
            VALUES ('dir_bppt', 'masuk', 2026, '${terbuka.rangkaian}')`)).rejects.toThrow();
        await expect(database.exec(`INSERT INTO arsip (unit_kerja_id, jenis_arsip, tahun, rangkaian_id)
            VALUES ('dir_bppt', 'masuk', 2026, '${alur.rangkaian}')`)).rejects.toThrow();
        await expect(database.exec(`INSERT INTO arsip_items (arsip_id, nomor_item, source_surat_masuk_id, source_surat_keluar_id)
            VALUES ('${hasil.arsip.id}', '9', '${terbuka.sm}', '${terbuka.sk}')`)).rejects.toThrow();
        await expect(database.exec(`INSERT INTO arsip_items (arsip_id, nomor_item, source_surat_masuk_id)
            VALUES ('${hasil.arsip.id}', '9', '${alur.sm}')`)).rejects.toThrow();
    });
});

describe('Wewenang bahan dialog dan pengaman berkas', () => {
    it('bahan dialog hanya untuk yang berwenang mengarsipkan; peserta lain ditolak dan tidak ada yang dibaca', async () => {
        const alur = await buatAlur();
        await database.exec(`INSERT INTO surat_distributions (surat_masuk_id, source_unit_id, target_unit_id, status, rangkaian_id, penanggung_jawab)
            VALUES ('${alur.sm}', 'sesditjen', 'dir_ptep', 'processed', '${alur.rangkaian}', false)`);
        const ptep = { id: P5_IDS.bppt, email: 'ptep@example.test', role: 'admin_unit', unitKerjaId: 'dir_ptep' };
        await expect(service.opsiArsip(ptep, alur.rangkaian, audit(ptep))).rejects.toMatchObject({ statusCode: 403 });
        expect(await semua(`SELECT id FROM audit_log WHERE action = 'view_via_rangkaian' AND entity_id = '${alur.rangkaian}'`)).toEqual([]);
    });

    it('membaca surat unit lain lewat bahan dialog dicatat di audit', async () => {
        const alur = await buatAlur();
        const opsi = await service.opsiArsip(bppt, alur.rangkaian, audit(bppt));
        expect(opsi.anggota.find((item) => item.jenis === 'surat_masuk')).toMatchObject({ masked: false });
        const catatan = await semua<{ user_id: string; changes: any }>(
            `SELECT user_id, changes FROM audit_log WHERE action = 'view_via_rangkaian' AND entity_id = '${alur.rangkaian}'`);
        expect(catatan).toHaveLength(1);
        expect(catatan[0].user_id).toBe(P5_IDS.bppt);
        expect(catatan[0].changes).toMatchObject({ via: 'opsi_arsip', rangkaianId: alur.rangkaian, grantIds: [] });
    });

    it('pengiriman ulang mendapat pesan berkas sudah ada; aturan retensi diperiksa sebelum nomor berkas', async () => {
        const alur = await buatAlur();
        await service.arsipkan(bppt, alur.rangkaian, masukan('B-021'), audit(bppt));
        const ulang = await service.arsipkan(bppt, alur.rangkaian, masukan('B-021'), audit(bppt)).catch((galat) => galat);
        expect(ulang).toMatchObject({ statusCode: 409 });
        expect(String(ulang.message)).not.toContain('Nomor berkas');

        // Nomor yang sudah dipakai bersama JRA yang tidak dikenal: yang dilaporkan bukan nomornya.
        const lain = await buatAlur();
        const ditolak = await service.arsipkan(bppt, lain.rangkaian, masukan('B-021', { jraItemId: 999_999 }), audit(bppt)).catch((galat) => galat);
        expect(ditolak).toBeInstanceOf(Error);
        expect(String(ditolak.message)).not.toContain('Nomor berkas');
        expect(await satu(`SELECT status FROM rangkaian_surat WHERE id = '${lain.rangkaian}'`)).toEqual({ status: 'selesai' });
    });

    it('kelas berkas arsip dari alur tidak dapat diturunkan di bawah kelas tertinggi suratnya', async () => {
        const alur = await buatAlur({ sifatSm: 'Rahasia' });
        const hasil = await service.arsipkan(bppt, alur.rangkaian, masukan('B-022'), audit(bppt));
        await database.exec(`RESET ROLE; SET session_replication_role = replica;
            INSERT INTO record_access_grants(requester_id,target_user_id,entity_type,entity_id,unit_kerja_id,required_classification,purpose,access_mode,status,decided_by,decided_at,decision_reason,expires_at)
            VALUES ('${P5_IDS.bppt}','${P5_IDS.bppt}','arsip','${hasil.arsip.id}','dir_bppt','rahasia','Koreksi metadata berkas untuk pekerjaan resmi','manage','approved','${P5_IDS.superA}',now(),'Kebutuhan pekerjaan terverifikasi','2099-01-01T00:00:00Z');
            SET session_replication_role = origin; SET ROLE simsa_migrator;`);
        const { arsipService } = await import('../services/arsip.service.js');
        const pelaku = { userId: P5_IDS.bppt, userEmail: bppt.email };
        await expect(arsipService.update(hasil.arsip.id, { klasifikasiKeamanan: 'biasa' }, pelaku)).rejects.toMatchObject({ statusCode: 422 });
        expect(await satu(`SELECT klasifikasi_keamanan FROM arsip WHERE id = '${hasil.arsip.id}'`)).toEqual({ klasifikasi_keamanan: 'rahasia' });
        // Metadata lain tetap dapat diubah pemegang izin kelola.
        await arsipService.update(hasil.arsip.id, { keterangan: 'Sudah diperiksa' }, pelaku);
        expect(await satu(`SELECT keterangan FROM arsip WHERE id = '${hasil.arsip.id}'`)).toEqual({ keterangan: 'Sudah diperiksa' });
    });

    it('berkas berisi sepuluh surat atau lebih tetap berurutan menurut tanggal', async () => {
        const alur = await buatAlur();
        const n = urut;
        for (let i = 1; i <= 9; i += 1) {
            const sk = id('74500000', n * 100 + i);
            await database.exec(`
                INSERT INTO surat_keluar (id, unit_kerja_id, no_urut, tahun, nomor_surat, perihal, kepada, naskah_dinas, tanggal_surat, klasifikasi_keamanan, approval_status)
                VALUES ('${sk}', 'dir_bppt', ${9000 + n * 100 + i}, 2026, 'ND-TAMBAH/${n}-${i}/2026', 'Tambahan ${i}', 'Sesditjen', 'Nota Dinas', '2026-04-${String(i).padStart(2, '0')}', 'biasa', 'approved');
                INSERT INTO rangkaian_anggota (id, rangkaian_id, surat_masuk_id, surat_keluar_id, unit_kerja_id, peran)
                VALUES ('${id('74600000', n * 100 + i)}', '${alur.rangkaian}', NULL, '${sk}', 'dir_bppt', 'anggota');`);
        }
        const hasil = await service.arsipkan(bppt, alur.rangkaian, masukan('B-023'), audit(bppt));
        const butir = await semua<{ nomor_item: string; tanggal_item: string }>(
            `SELECT nomor_item, tanggal_item::text AS tanggal_item FROM arsip_items WHERE arsip_id = '${hasil.arsip.id}' ORDER BY nomor_item`);
        expect(butir.map((row) => row.nomor_item)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11']);
        const tanggal = butir.map((row) => row.tanggal_item);
        expect(tanggal).toEqual([...tanggal].sort());
    });
});
