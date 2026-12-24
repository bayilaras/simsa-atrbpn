// backend/src/__tests__/perlu-dilengkapi.integration.test.ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../db/schema';
import type { KategoriPerluDilengkapi } from '../services/perlu-dilengkapi.constants';
import {
    createMigratedPglite, insertDisposisi, insertRangkaian, insertRelasi, insertSuratKeluar, insertSuratMasuk, insertUser,
    resetRangkaianFixture, seedUnits, uid, type PenggunaUji,
} from './helpers/lacak-pglite';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({ db: holder.db }));

let database: PGlite;
let svc: typeof import('../services/perlu-dilengkapi.service');
let access: typeof import('../services/record-access.service').recordAccessService;

const pengguna = {
    bppt: { id: uid(901), email: 'bppt@example.test', name: 'Admin BPPT', role: 'admin_unit', unitKerjaId: 'dir_bppt' },
    ptep: { id: uid(902), email: 'ptep@example.test', name: 'Admin PTEP', role: 'admin_unit', unitKerjaId: 'dir_ptep' },
    tu: { id: uid(903), email: 'tu@example.test', name: 'Admin TU', role: 'admin_unit', unitKerjaId: 'sesditjen' },
    staffTu: { id: uid(904), email: 'staff@example.test', name: 'Staff TU', role: 'staff', unitKerjaId: 'sesditjen' },
    superAdmin: { id: uid(906), email: 'super@example.test', name: 'Super Admin', role: 'super_admin', unitKerjaId: null },
} satisfies Record<string, PenggunaUji>;
type NamaPengguna = keyof typeof pengguna;

const BATAS = '2026-01-01T00:00:00+07:00';
const BATAS_UTC = '2025-12-31T17:00:00.000Z';
const LAMA = '2025-06-01 00:00:00';
const KOSONG: Record<KategoriPerluDilengkapi, number> = {
    sm_belum_ditindaklanjuti: 0, disposisi_terbuka: 0, sk_tanpa_nd_penjelas: 0,
    tindak_lanjut_tertahan: 0, siap_diberkaskan: 0, sk_tanpa_asal: 0,
    berkas_tanpa_arsip: 0, arsip_tanpa_lokasi: 0,
};
const id: Record<string, string> = {};

beforeAll(async () => {
    database = await createMigratedPglite();
    holder.db = drizzle(database, { schema });
    svc = await import('../services/perlu-dilengkapi.service');
    ({ recordAccessService: access } = await import('../services/record-access.service'));
}, 180_000);
afterAll(async () => { await database?.close(); });
afterEach(() => { vi.unstubAllEnvs(); });

beforeEach(async () => {
    vi.stubEnv('RANGKAIAN_DATA_LAMA_SEBELUM', BATAS);
    await resetRangkaianFixture(database);
    await seedUnits(database, [
        { id: 'ditjen', name: 'Ditjen PTPP', pengawas: true },
        { id: 'sesditjen', name: 'Sesditjen', pengawas: true },
        { id: 'dir_bppt', name: 'Dit. BPPT' },
        { id: 'dir_ptep', name: 'Dit. PTEP' },
    ]);
    for (const user of Object.values(pengguna)) await insertUser(database, user);

    // SM1: surat masuk TU tanpa disposisi dan tanpa balasan → sm_belum_ditindaklanjuti.
    id.SM1 = await insertSuratMasuk(database, { n: 1, unit: 'sesditjen', nomor: 'SM-1/2026', tanggal: '2026-09-01', perihal: 'Undangan rapat satu' });

    // SM2: disposisi `sent` ke BPPT (batas lewat) + ND9 draft BPPT → disposisi_terbuka + tindak_lanjut_tertahan.
    id.SM2 = await insertSuratMasuk(database, { n: 2, unit: 'sesditjen', nomor: 'SM-2/2026', tanggal: '2026-09-02', perihal: 'Permohonan data dua' });
    id.ND9 = await insertSuratKeluar(database, { n: 9, unit: 'dir_bppt', nomor: 'ND-9/2026', tanggal: '2026-09-09', perihal: 'Tindak lanjut permohonan data' });
    const r2 = await insertRangkaian(database, {
        n: 2, kode: 'RS-2026-000002', tahun: 2026, pencatat: 'sesditjen', pengolah: 'dir_bppt', judul: 'Permohonan data dua',
        anggota: [{ jenis: 'surat_masuk', id: id.SM2, peran: 'induk', unit: 'sesditjen' }, { jenis: 'surat_keluar', id: id.ND9, unit: 'dir_bppt' }],
    });
    id.R2 = r2.id;
    await insertRelasi(database, { rangkaianId: r2.id, dari: r2.anggota[1], ke: r2.anggota[0], jenis: 'tindak_lanjut' });
    await insertDisposisi(database, { suratMasukId: id.SM2, sumber: 'sesditjen', target: 'dir_bppt', status: 'sent', rangkaianId: r2.id });

    // SM3: surat Rahasia yang didisposisikan ke BPPT → disposisi_terbuka tersamar.
    id.SM3 = await insertSuratMasuk(database, { n: 3, unit: 'sesditjen', nomor: 'R-3/2026', tanggal: '2026-09-03', perihal: 'PERIHAL-RAHASIA-SM3', sifat: 'Rahasia' });
    const r3 = await insertRangkaian(database, {
        n: 3, kode: 'RS-2026-000003', tahun: 2026, pencatat: 'sesditjen', judul: 'PERIHAL-RAHASIA-SM3',
        anggota: [{ jenis: 'surat_masuk', id: id.SM3, peran: 'induk', unit: 'sesditjen' }],
    });
    id.R3 = r3.id;
    await insertDisposisi(database, { suratMasukId: id.SM3, sumber: 'sesditjen', target: 'dir_bppt', status: 'received', rangkaianId: r3.id });

    // SM4: surat lama tanpa rangkaian, dibuat sebelum batas → data lama.
    id.SM4 = await insertSuratMasuk(database, { n: 4, unit: 'sesditjen', nomor: 'SM-4/2025', tanggal: '2025-05-20', perihal: 'Surat lama empat' });

    // SM5: satu-satunya disposisinya ditolak PTEP → belum ditindaklanjuti; PTEP kehilangan jangkauan.
    id.SM5 = await insertSuratMasuk(database, { n: 5, unit: 'sesditjen', nomor: 'SM-5/2026', tanggal: '2026-09-05', perihal: 'Permohonan lima' });
    const r5 = await insertRangkaian(database, {
        n: 5, kode: 'RS-2026-000005', tahun: 2026, pencatat: 'sesditjen', judul: 'Permohonan lima',
        anggota: [{ jenis: 'surat_masuk', id: id.SM5, peran: 'induk', unit: 'sesditjen' }],
    });
    await insertDisposisi(database, { suratMasukId: id.SM5, sumber: 'sesditjen', target: 'dir_ptep', status: 'rejected', rangkaianId: r5.id });

    // SM6 + SK6: dibalas, disposisi processed, rangkaian selesai → siap_diberkaskan saja.
    id.SM6 = await insertSuratMasuk(database, { n: 6, unit: 'sesditjen', nomor: 'SM-6/2026', tanggal: '2026-09-06', perihal: 'Permohonan data enam' });
    id.SK6 = await insertSuratKeluar(database, { n: 61, unit: 'dir_bppt', nomor: 'ND-6/2026', tanggal: '2026-09-16', perihal: 'Jawaban permohonan enam' });
    const r6 = await insertRangkaian(database, {
        n: 6, kode: 'RS-2026-000006', tahun: 2026, pencatat: 'sesditjen', pengolah: 'dir_bppt', status: 'selesai', judul: 'Permohonan data enam',
        anggota: [{ jenis: 'surat_masuk', id: id.SM6, peran: 'induk', unit: 'sesditjen' }, { jenis: 'surat_keluar', id: id.SK6, unit: 'dir_bppt' }],
    });
    id.R6 = r6.id;
    await insertRelasi(database, { rangkaianId: r6.id, dari: r6.anggota[1], ke: r6.anggota[0], jenis: 'balasan' });
    await insertDisposisi(database, { suratMasukId: id.SM6, sumber: 'sesditjen', target: 'dir_bppt', status: 'received', rangkaianId: r6.id });

    // SK7: Keputusan approved tanpa ND penjelas → sk_tanpa_nd_penjelas. SK8 sudah dijelaskan ND8.
    id.SK7 = await insertSuratKeluar(database, { n: 7, unit: 'dir_bppt', nomor: 'KEP-7/2026', tanggal: '2026-09-07', naskah: 'Keputusan', perihal: 'Penetapan tim tujuh' });
    id.SK8 = await insertSuratKeluar(database, { n: 8, unit: 'dir_bppt', nomor: 'KEP-8/2026', tanggal: '2026-09-08', naskah: 'Keputusan', perihal: 'Penetapan tim delapan' });
    id.ND8 = await insertSuratKeluar(database, { n: 81, unit: 'dir_bppt', nomor: 'ND-8/2026', tanggal: '2026-09-18', perihal: 'Penjelasan Keputusan delapan' });
    const r8 = await insertRangkaian(database, {
        n: 8, kode: 'RS-2026-000008', tahun: 2026, asal: 'inisiatif', pencatat: 'dir_bppt', judul: 'Penetapan tim delapan',
        anggota: [{ jenis: 'surat_keluar', id: id.SK8, peran: 'induk', unit: 'dir_bppt' }, { jenis: 'surat_keluar', id: id.ND8, unit: 'dir_bppt' }],
    });
    await insertRelasi(database, { rangkaianId: r8.id, dari: r8.anggota[1], ke: r8.anggota[0], jenis: 'menjelaskan' });

    // SK10: surat keluar baru tanpa asal dan tanpa rangkaian → sk_tanpa_asal.
    id.SK10 = await insertSuratKeluar(database, { n: 10, unit: 'dir_bppt', nomor: 'ND-10/2026', tanggal: '2026-09-10', perihal: 'Undangan koordinasi sepuluh' });
    // SK11: surat keluar lama (klasifikasi NULL = Terbatas) tanpa asal → data lama.
    id.SK11 = await insertSuratKeluar(database, { n: 11, unit: 'dir_bppt', nomor: 'ND-11/2025', tanggal: '2025-05-11', perihal: 'Nota lama sebelas' });
    // SM12/R12: rangkaian data_lama berstatus selesai → siap_diberkaskan, tetapi data lama.
    id.SM12 = await insertSuratMasuk(database, { n: 12, unit: 'sesditjen', nomor: 'SM-12/2019', tanggal: '2019-03-01', perihal: 'Surat lama dua belas' });
    const r12 = await insertRangkaian(database, {
        n: 12, kode: 'RS-2019-000012', tahun: 2019, asal: 'data_lama', status: 'selesai', pencatat: 'sesditjen', judul: 'Surat lama dua belas',
        anggota: [{ jenis: 'surat_masuk', id: id.SM12, peran: 'induk', unit: 'sesditjen' }],
    });
    id.R12 = r12.id;
    // SK13: draf Keputusan → tidak masuk sk_tanpa_nd_penjelas.
    id.SK13 = await insertSuratKeluar(database, { n: 13, unit: 'dir_bppt', nomor: 'KEP-13/2026', tanggal: '2026-09-13', naskah: 'Keputusan', perihal: 'Draf penetapan' });

    await database.exec(`
        UPDATE surat_distributions SET batas_waktu = '2026-01-10' WHERE surat_masuk_id = '${id.SM2}';
        UPDATE surat_distributions SET status = 'processed', processed_at = now() WHERE surat_masuk_id = '${id.SM6}';
        UPDATE surat_keluar SET approval_status = 'draft' WHERE id IN ('${id.ND9}', '${id.SK13}');
        UPDATE surat_keluar SET asal_naskah = 'tindak_lanjut' WHERE id IN ('${id.ND9}', '${id.SK6}', '${id.ND8}');
        UPDATE surat_keluar SET asal_naskah = 'inisiatif' WHERE id IN ('${id.SK7}', '${id.SK8}', '${id.SK13}');
        UPDATE surat_keluar SET klasifikasi_keamanan = NULL, created_at = '${LAMA}' WHERE id = '${id.SK11}';
        UPDATE surat_masuk SET created_at = '${LAMA}' WHERE id IN ('${id.SM4}', '${id.SM12}');
    `);
});

const daftar = (nama: NamaPengguna, filter: Partial<{ kategori: KategoriPerluDilengkapi; tampilkanDataLama: boolean; page: number; limit: number }> = {}) =>
    svc.perluDilengkapiService.list(pengguna[nama], { tampilkanDataLama: false, page: 1, limit: 50, ...filter });

describe('Perlu Dilengkapi (D7) — cakupan §4', () => {
    it.each([
        ['bppt', { disposisi_terbuka: 2, sk_tanpa_nd_penjelas: 1, tindak_lanjut_tertahan: 1, siap_diberkaskan: 1, sk_tanpa_asal: 1 }, 6],
        ['tu', { sm_belum_ditindaklanjuti: 2, disposisi_terbuka: 2, sk_tanpa_nd_penjelas: 1, tindak_lanjut_tertahan: 1, siap_diberkaskan: 1, sk_tanpa_asal: 1 }, 8],
        ['ptep', {}, 0],
        ['staffTu', { sm_belum_ditindaklanjuti: 2, disposisi_terbuka: 2, siap_diberkaskan: 1 }, 5],
        ['superAdmin', { sm_belum_ditindaklanjuti: 2, disposisi_terbuka: 2, sk_tanpa_nd_penjelas: 1, tindak_lanjut_tertahan: 1, siap_diberkaskan: 1, sk_tanpa_asal: 1 }, 8],
    ] as const)('ringkasan %s: pengawas melihat semua direktorat, direktorat hanya milik/peserta, disposisi ditolak mencabut jangkauan', async (nama, per, total) => {
        const hasil = await svc.perluDilengkapiService.ringkasan(pengguna[nama], { tampilkanDataLama: false });
        expect(hasil.perKategori).toEqual({ ...KOSONG, ...per });
        expect(hasil.total).toBe(total);
        expect(hasil.lewatBatas).toBe(total === 0 ? 0 : 1);
        expect(hasil.batasDataLama).toBe(BATAS_UTC);
    });

    it('baris tersamar memakai placeholder standar: tanpa id, nomor, perihal, maupun rangkaian', async () => {
        const hasil = await daftar('bppt', { kategori: 'disposisi_terbuka' });
        const tersamar = hasil.data.filter(item => item.masked);
        expect(tersamar).toHaveLength(1);
        expect(Object.keys(tersamar[0]).sort()).toEqual(['aksiDiizinkan', 'dataLama', 'disposisi', 'jenis', 'kategori', 'kunci', 'label', 'masked', 'rangkaian', 'surat', 'unitNama']);
        expect(tersamar[0]).toMatchObject({
            kategori: 'disposisi_terbuka', label: 'Dikecualikan', jenis: 'surat_masuk', unitNama: 'Sesditjen', surat: null, rangkaian: null,
            disposisi: { status: 'received', targetUnitNama: 'Dit. BPPT', batasWaktu: null, lewatBatas: false },
            dataLama: false, aksiDiizinkan: ['buka_kotak_disposisi'],
        });
        const json = JSON.stringify(hasil);
        for (const bocoran of ['PERIHAL-RAHASIA-SM3', 'R-3/2026', id.SM3, id.R3, 'RS-2026-000003']) expect(json).not.toContain(bocoran);
    });

    it('data lama tersembunyi secara default, tampil dengan tampilkanDataLama, dan tetap tersamar bila kelas terkendali', async () => {
        expect((await daftar('tu')).data.some(item => item.dataLama)).toBe(false);
        const semua = await daftar('tu', { tampilkanDataLama: true });
        expect(semua.pagination.total).toBe(11);
        expect(semua.data.filter(item => item.dataLama).map(item => item.kategori).sort()).toEqual(['siap_diberkaskan', 'sk_tanpa_asal', 'sm_belum_ditindaklanjuti']);
        const skLama = semua.data.find(item => item.kategori === 'sk_tanpa_asal' && item.dataLama)!;
        expect(skLama).toMatchObject({ masked: true, label: 'Dikecualikan', surat: null, rangkaian: null, aksiDiizinkan: [] });
        expect(skLama.kunci).toMatch(/^sk_tanpa_asal:tersamar-\d+$/);
        const json = JSON.stringify(semua);
        expect(json).not.toContain('ND-11/2025');
        expect(json).not.toContain(id.SK11);
        expect(semua.data.find(item => item.kunci === `siap_diberkaskan:${id.R12}`)).toMatchObject({ dataLama: true, rangkaian: { kode: 'RS-2019-000012' } });
        expect((await svc.perluDilengkapiService.ringkasan(pengguna.tu, { tampilkanDataLama: true })).total).toBe(11);
    });

    it('aksiDiizinkan dihitung server dengan aturan P3 (computeSuratAksi/computeRangkaianAksi)', async () => {
        const aksi = async (nama: NamaPengguna, kunci: string, tampilkanDataLama = false) =>
            (await daftar(nama, { tampilkanDataLama })).data.find(item => item.kunci === kunci)?.aksiDiizinkan;
        expect(await aksi('tu', `sm_belum_ditindaklanjuti:${id.SM1}`)).toEqual(['buka_surat', 'disposisi', 'tandai_selesai', 'tindak_lanjut']);
        expect(await aksi('staffTu', `sm_belum_ditindaklanjuti:${id.SM1}`)).toEqual(['buka_surat']);
        expect(await aksi('bppt', `sk_tanpa_nd_penjelas:${id.SK7}`)).toEqual(['buat_nd_penjelas', 'buka_surat']);
        expect(await aksi('bppt', `sk_tanpa_asal:${id.SK10}`)).toEqual(['buka_surat', 'tandai_inisiatif', 'tautkan']);
        expect(await aksi('tu', `sk_tanpa_asal:${id.SK10}`)).toEqual(['buka_surat']);
        expect(await aksi('bppt', `sk_tanpa_asal:${id.SK11}`, true)).toEqual(['tandai_inisiatif']);
        expect(await aksi('bppt', `siap_diberkaskan:${id.R6}`)).toEqual(['berkaskan']);
        expect(await aksi('staffTu', `siap_diberkaskan:${id.R6}`)).toEqual([]);
        expect(await aksi('bppt', `tindak_lanjut_tertahan:${id.ND9}`)).toEqual(['buka_surat']);
        const disposisiSm2 = (await daftar('bppt', { kategori: 'disposisi_terbuka' })).data.find(item => item.surat?.id === id.SM2)!;
        expect(disposisiSm2.aksiDiizinkan).toEqual(['buka_kotak_disposisi', 'buka_surat']);
        expect(disposisiSm2.disposisi).toMatchObject({ lewatBatas: true, batasWaktu: '2026-01-10', targetUnitNama: 'Dit. BPPT' });
        expect(disposisiSm2.rangkaian).toMatchObject({ id: id.R2, kode: 'RS-2026-000002' });
    });

    it('aksi buka_surat hanya ditawarkan bila checkRead mengizinkan (paritas visibleSql read ↔ checkRead)', async () => {
        for (const [nama, user] of Object.entries(pengguna)) {
            const hasil = await svc.perluDilengkapiService.list(user, { tampilkanDataLama: true, page: 1, limit: 100 });
            for (const item of hasil.data) {
                if (!item.surat) continue;
                const akses = await access.checkRead(user, item.surat.jenis, item.surat.id, holder.db);
                expect(item.aksiDiizinkan.includes('buka_surat'), `${nama} × ${item.kunci}`).toBe(Boolean(akses.allowed) && !akses.masked);
            }
        }
    });

    it('urutan: lewat batas dahulu dan deterministik; filter kategori dan paginasi', async () => {
        const pertama = await daftar('bppt');
        expect(pertama.data[0]).toMatchObject({ kategori: 'disposisi_terbuka', disposisi: { lewatBatas: true } });
        expect((await daftar('bppt')).data.map(item => item.kunci)).toEqual(pertama.data.map(item => item.kunci));
        const halaman = await daftar('tu', { kategori: 'sm_belum_ditindaklanjuti', page: 2, limit: 1 });
        expect(halaman.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
        expect(halaman.data).toHaveLength(1);
        expect(halaman.meta).toEqual({ batasDataLama: BATAS_UTC, tampilkanDataLama: false });
    });

    it('batas data lama: env diutamakan, tanpa env diturunkan dari rangkaian non-data-lama tertua, konfigurasi rusak ditolak', async () => {
        await database.exec(`
            UPDATE rangkaian_surat SET created_at = '2026-03-04T05:06:07Z' WHERE id = '${id.R2}';
            UPDATE rangkaian_surat SET created_at = '2020-01-01T00:00:00Z' WHERE asal = 'data_lama';
        `);
        expect(await svc.resolveBatasDataLama(holder.db)).toBe(BATAS_UTC);
        vi.stubEnv('RANGKAIAN_DATA_LAMA_SEBELUM', '');
        expect(await svc.resolveBatasDataLama(holder.db)).toBe('2026-03-04T05:06:07.000Z');
        // Tidak bergantung pada TimeZone sesi (maupun TZ proses Node): nilai tetap instan UTC yang sama.
        await database.exec(`SET TIME ZONE 'Asia/Jakarta'`);
        try {
            expect(await svc.resolveBatasDataLama(holder.db)).toBe('2026-03-04T05:06:07.000Z');
        } finally {
            await database.exec(`SET TIME ZONE 'UTC'`);
        }
        vi.stubEnv('RANGKAIAN_DATA_LAMA_SEBELUM', '2026-01-01');
        await expect(svc.resolveBatasDataLama(holder.db)).rejects.toThrow(/zona waktu/);
        vi.stubEnv('RANGKAIAN_DATA_LAMA_SEBELUM', '');
        await resetRangkaianFixture(database);
        const sebelum = Date.now();
        expect(Date.parse(await svc.resolveBatasDataLama(holder.db))).toBeGreaterThanOrEqual(sebelum - 1_000);
    });
});

describe('amandemen pra-eksekusi P4 T16', () => {
    it('tindak_lanjut_tertahan mengikuti himpunan penghalang P1/P3: relasi keluar yang semuanya dibatalkan tidak memblokir', async () => {
        const kunci = `tindak_lanjut_tertahan:${id.ND9}`;
        expect((await daftar('tu')).data.some(item => item.kunci === kunci)).toBe(true);
        await database.exec(`UPDATE rangkaian_relasi SET cancelled_at = now(), cancelled_by = '${pengguna.tu.id}', cancellation_reason = 'Relasi salah pilih saat uji' WHERE rangkaian_id = '${id.R2}'`);
        expect((await daftar('tu')).data.some(item => item.kunci === kunci)).toBe(false);
        const { anggotaMemblokirSql } = await import('../services/rangkaian.service');
        const { sql } = await import('drizzle-orm');
        const rows = (await holder.db.execute(sql`SELECT ${anggotaMemblokirSql(sql`${id.R2}::uuid`)} AS n`)).rows as Array<{ n: number }>;
        expect(rows[0].n).toBe(0);
    });

    it('siap_diberkaskan tetap tampil tetapi tanpa berkaskan bila ada penghalang', async () => {
        const sk = await insertSuratKeluar(database, { n: 62, unit: 'dir_bppt', nomor: 'ND-62/2026', tanggal: '2026-09-17', perihal: 'Draf lanjutan' });
        await database.exec(`UPDATE surat_keluar SET approval_status = 'draft', asal_naskah = 'tindak_lanjut' WHERE id = '${sk}';
            INSERT INTO rangkaian_anggota (rangkaian_id, surat_keluar_id, unit_kerja_id, peran) VALUES ('${id.R6}', '${sk}', 'dir_bppt', 'anggota');`);
        const item = (await daftar('bppt')).data.find(row => row.kunci === `siap_diberkaskan:${id.R6}`);
        expect(item).toBeDefined();
        expect(item!.aksiDiizinkan).toEqual([]);
    });

    it('pengawas di luar cakupan pencatat tidak ditawari berkaskan', async () => {
        await seedUnits(database, [{ id: 'bagian_umum', name: 'Bagian Umum' }]);
        const smB = await insertSuratMasuk(database, { n: 70, unit: 'bagian_umum', nomor: 'SM-70/2026', tanggal: '2026-09-20', perihal: 'Surat bagian' });
        const rB = await insertRangkaian(database, { n: 70, kode: 'RS-2026-000070', tahun: 2026, pencatat: 'bagian_umum', status: 'selesai', judul: 'Surat bagian',
            anggota: [{ jenis: 'surat_masuk', id: smB, peran: 'induk', unit: 'bagian_umum' }] });
        await insertDisposisi(database, { suratMasukId: smB, sumber: 'bagian_umum', target: 'sesditjen', status: 'received', rangkaianId: rB.id });
        await database.exec(`UPDATE surat_distributions SET status = 'processed', processed_at = now() WHERE surat_masuk_id = '${smB}'`);
        const item = (await daftar('tu')).data.find(row => row.kunci === `siap_diberkaskan:${rB.id}`);
        expect(item).toBeDefined();
        expect(item!.aksiDiizinkan).toEqual([]);
        expect((await daftar('superAdmin')).data.find(row => row.kunci === `siap_diberkaskan:${rB.id}`)!.aksiDiizinkan).toEqual(['berkaskan']);
    });

    it('tandai_inisiatif tidak ditawarkan untuk surat keluar ber-balasan_untuk; super_admin tidak mendapat buka_kotak_disposisi', async () => {
        await database.exec(`UPDATE surat_keluar SET balasan_untuk = '${id.SM1}' WHERE id = '${id.SK10}'`);
        expect((await daftar('bppt')).data.find(item => item.kunci === `sk_tanpa_asal:${id.SK10}`)!.aksiDiizinkan).toEqual(['buka_surat', 'tautkan']);
        const disposisi = (await daftar('superAdmin', { kategori: 'disposisi_terbuka' })).data;
        expect(disposisi.every(item => !item.aksiDiizinkan.includes('buka_kotak_disposisi'))).toBe(true);
    });
});

describe('amandemen pra-eksekusi P4 T16 item 13 — satu definisi "sudah ditindaklanjuti"', () => {
    it('surat masuk yang hanya dibalas lewat balasan_untuk lama berstatus ditindaklanjuti dan tidak masuk sm_belum_ditindaklanjuti', async () => {
        const kunci = `sm_belum_ditindaklanjuti:${id.SM1}`;
        const { suratAksiPayload } = await import('../services/rangkaian/aksi');
        const statusAlur = async () => {
            const akses = await access.checkRead(pengguna.tu, 'surat_masuk', id.SM1, holder.db);
            return (await suratAksiPayload(pengguna.tu, 'surat_masuk', id.SM1, akses)).statusAlur;
        };
        expect((await daftar('tu')).data.some(item => item.kunci === kunci)).toBe(true);
        expect(await statusAlur()).toBe('terdaftar');

        await database.exec(`UPDATE surat_keluar SET balasan_untuk = '${id.SM1}' WHERE id = '${id.SK10}'`);
        expect((await daftar('tu')).data.some(item => item.kunci === kunci)).toBe(false);
        expect(await statusAlur()).toBe('ditindaklanjuti');

        // SK balasan yang dihapus (soft delete) tidak lagi dihitung sebagai tindak lanjut di kedua tempat.
        await database.exec(`UPDATE surat_keluar SET is_deleted = true WHERE id = '${id.SK10}'`);
        expect((await daftar('tu')).data.some(item => item.kunci === kunci)).toBe(true);
        expect(await statusAlur()).toBe('terdaftar');
    });
});

describe('FE-I1: rangkaian per baris mengikuti mode baca (dapatDibuka, FR:35)', () => {
    it('rangkaian dikirim hanya bila GET /api/rangkaian/:id akan 200 — paritas getDetail untuk semua pengguna × baris', async () => {
        const { rangkaianReadService } = await import('../services/rangkaian-read.service');
        let diperiksa = 0;
        for (const [nama, user] of Object.entries(pengguna)) {
            const hasil = await svc.perluDilengkapiService.list(user, { tampilkanDataLama: true, page: 1, limit: 100 });
            for (const item of hasil.data) {
                if (!item.rangkaian) continue;
                diperiksa += 1;
                expect(item.rangkaian.dapatDibuka, `${nama} × ${item.kunci}`).toBe(true);
                expect(await rangkaianReadService.getDetail(user, item.rangkaian.id, holder.db), `${nama} × ${item.kunci}`).not.toBeNull();
            }
        }
        expect(diperiksa).toBeGreaterThan(0);
    });

    it('surat terlihat tetapi rangkaian barisnya tak dapat dibuka: kode/id rangkaian tidak dikirim (fail closed, setara Lacak)', async () => {
        // Disposisi SM1 (biasa, terbaca staff TU) tercatat pada rangkaian lain yang hanya beranggotakan
        // surat Rahasia: staff TU (tanpa tier level rangkaian) mendapat 404 pada GET /:id rangkaian itu.
        const smR = await insertSuratMasuk(database, { n: 40, unit: 'sesditjen', nomor: 'R-40/2026', tanggal: '2026-09-21', perihal: 'PERIHAL-RAHASIA-40', sifat: 'Rahasia' });
        const rR = await insertRangkaian(database, { n: 40, kode: 'RS-2026-000040', tahun: 2026, pencatat: 'sesditjen', judul: 'PERIHAL-RAHASIA-40',
            anggota: [{ jenis: 'surat_masuk', id: smR, peran: 'induk', unit: 'sesditjen' }] });
        await insertDisposisi(database, { suratMasukId: id.SM1, sumber: 'sesditjen', target: 'dir_ptep', status: 'sent', rangkaianId: rR.id });
        const { rangkaianReadService } = await import('../services/rangkaian-read.service');
        expect(await rangkaianReadService.getDetail(pengguna.staffTu, rR.id, holder.db)).toBeNull();

        const hasil = await daftar('staffTu', { kategori: 'disposisi_terbuka' });
        const baris = hasil.data.filter(item => !item.masked && item.surat?.id === id.SM1);
        expect(baris).toHaveLength(1);
        expect(baris[0].rangkaian).toBeNull();
        const json = JSON.stringify(hasil);
        expect(json).not.toContain('RS-2026-000040');
        expect(json).not.toContain(rR.id);
        // Kontrol non-vakum: super_admin (tier owner) tetap menerima rangkaian yang dapat dibuka.
        const sa = (await daftar('superAdmin', { kategori: 'disposisi_terbuka' })).data.find(item => item.surat?.id === id.SM1);
        expect(sa?.rangkaian).toMatchObject({ id: rR.id, kode: 'RS-2026-000040', dapatDibuka: true });
    });

    it('siap_diberkaskan yang tak dapat dibuka menjadi placeholder tanpa kode/id rangkaian dan tanpa aksi', async () => {
        const smR = await insertSuratMasuk(database, { n: 41, unit: 'sesditjen', nomor: 'R-41/2026', tanggal: '2026-09-22', perihal: 'PERIHAL-RAHASIA-41', sifat: 'Rahasia' });
        const rR = await insertRangkaian(database, { n: 41, kode: 'RS-2026-000041', tahun: 2026, pencatat: 'sesditjen', status: 'selesai', judul: 'PERIHAL-RAHASIA-41',
            anggota: [{ jenis: 'surat_masuk', id: smR, peran: 'induk', unit: 'sesditjen' }] });
        const { rangkaianReadService } = await import('../services/rangkaian-read.service');
        expect(await rangkaianReadService.getDetail(pengguna.staffTu, rR.id, holder.db)).toBeNull();

        const hasil = await daftar('staffTu', { kategori: 'siap_diberkaskan' });
        const ringkasan = await svc.perluDilengkapiService.ringkasan(pengguna.staffTu, { tampilkanDataLama: false });
        expect(hasil.pagination.total).toBe(ringkasan.perKategori.siap_diberkaskan);
        const tersamar = hasil.data.filter(item => item.masked);
        expect(tersamar).toHaveLength(1);
        expect(tersamar[0]).toMatchObject({ kategori: 'siap_diberkaskan', jenis: 'rangkaian', label: 'Dikecualikan', rangkaian: null, surat: null, aksiDiizinkan: [] });
        expect(tersamar[0].kunci).toMatch(/^siap_diberkaskan:tersamar-\d+$/);
        const json = JSON.stringify(hasil);
        for (const bocoran of ['RS-2026-000041', rR.id, 'PERIHAL-RAHASIA-41']) expect(json).not.toContain(bocoran);
        // Kontrol: R6 (anggota terbaca bagi staff) tetap tampil dengan dapatDibuka.
        expect(hasil.data.find(item => item.kunci === `siap_diberkaskan:${id.R6}`)?.rangkaian).toMatchObject({ id: id.R6, dapatDibuka: true });
    });
});

describe('Tandai Selesai untuk surat masuk tanpa rangkaian (aksi tandai_selesai)', () => {
    const aksi = async (nama: NamaPengguna, kunci: string, tampilkanDataLama = false) =>
        (await daftar(nama, { tampilkanDataLama })).data.find(item => item.kunci === kunci)?.aksiDiizinkan;

    it('hanya pemilik FULL_ADMIN atas surat terbaca yang belum ber-rangkaian', async () => {
        const kunci = `sm_belum_ditindaklanjuti:${id.SM1}`;
        expect(await aksi('tu', kunci)).toContain('tandai_selesai');
        expect(await aksi('superAdmin', kunci)).toContain('tandai_selesai');
        // Staf unit pemilik membaca, tetapi tidak menulis.
        expect(await aksi('staffTu', kunci)).toEqual(['buka_surat']);
        // SM5 sudah punya rangkaian (disposisinya ditolak): penutupan lewat Tandai Selesai rangkaian itu.
        expect(await aksi('tu', `sm_belum_ditindaklanjuti:${id.SM5}`)).toEqual(['buka_surat', 'disposisi', 'tindak_lanjut']);
    });

    it('pengawas atas surat direktorat tidak ditawari; pemilik direktoratnya ditawari', async () => {
        const smDir = await insertSuratMasuk(database, { n: 50, unit: 'dir_bppt', nomor: 'ED-50/2026', tanggal: '2026-09-25', perihal: 'Surat edaran lima puluh' });
        const kunci = `sm_belum_ditindaklanjuti:${smDir}`;
        expect(await aksi('bppt', kunci)).toContain('tandai_selesai');
        const pengawas = await aksi('tu', kunci);
        expect(pengawas).toContain('buka_surat');
        expect(pengawas).not.toContain('tandai_selesai');
        // Paritas dengan gerbang endpoint: check() pemilik menolak pengawas (404), menerima pemilik.
        expect((await access.check(pengguna.tu, 'surat_masuk', smDir, holder.db)).allowed).toBe(false);
        expect((await access.check(pengguna.bppt, 'surat_masuk', smDir, holder.db)).allowed).toBe(true);
    });

    it('surat kelas terkendali tampil tersamar tanpa aksi apa pun', async () => {
        const smRahasia = await insertSuratMasuk(database, { n: 51, unit: 'sesditjen', nomor: 'R-51/2026', tanggal: '2026-09-26', perihal: 'PERIHAL-RAHASIA-51', sifat: 'Rahasia' });
        const hasil = await daftar('tu', { kategori: 'sm_belum_ditindaklanjuti' });
        const tersamar = hasil.data.filter(item => item.masked);
        expect(tersamar).toHaveLength(1);
        expect(tersamar[0]).toMatchObject({ label: 'Dikecualikan', surat: null, aksiDiizinkan: [] });
        expect(JSON.stringify(hasil)).not.toContain(smRahasia);
    });

    it('surat terarsip tetap di daftar dan tetap dapat ditandai selesai (arsip tidak menutup tindak lanjut)', async () => {
        await database.exec(`UPDATE surat_masuk SET is_archived = true WHERE id = '${id.SM1}'`);
        const terarsip = await aksi('tu', `sm_belum_ditindaklanjuti:${id.SM1}`);
        expect(terarsip).toBeDefined();
        expect(terarsip).toContain('tandai_selesai');
    });
});

describe('surat hasil impor (diimpor_at, migrasi 0055) diperlakukan sebagai data lama', () => {
    const kunciData = async (nama: NamaPengguna, tampilkanDataLama: boolean) =>
        new Map((await daftar(nama, { tampilkanDataLama })).data.map(item => [item.kunci, item.dataLama]));

    it('surat impor tanpa rangkaian tersembunyi secara bawaan dan tampil berlabel data lama saat diminta', async () => {
        // Dibuat SETELAH batas (created_at = waktu impor): hanya penanda yang membedakannya dari surat baru.
        const smImpor = await insertSuratMasuk(database, { n: 60, unit: 'sesditjen', nomor: 'SM-60/2024', tanggal: '2024-03-01', perihal: 'Register lama enam puluh' });
        const skImpor = await insertSuratKeluar(database, { n: 65, unit: 'dir_bppt', nomor: 'ND-65/2024', tanggal: '2024-03-02', perihal: 'Register keluar enam lima' });
        const kunciSm = `sm_belum_ditindaklanjuti:${smImpor}`;
        const kunciSk = `sk_tanpa_asal:${skImpor}`;
        const sebelum = await svc.perluDilengkapiService.ringkasan(pengguna.tu, { tampilkanDataLama: false });
        expect([...(await kunciData('tu', false)).keys()]).toEqual(expect.arrayContaining([kunciSm, kunciSk]));

        await database.exec(`
            UPDATE surat_masuk SET diimpor_at = created_at WHERE id = '${smImpor}';
            UPDATE surat_keluar SET diimpor_at = created_at WHERE id = '${skImpor}';
        `);
        const bawaan = await kunciData('tu', false);
        expect(bawaan.has(kunciSm)).toBe(false);
        expect(bawaan.has(kunciSk)).toBe(false);
        const sesudah = await svc.perluDilengkapiService.ringkasan(pengguna.tu, { tampilkanDataLama: false });
        expect(sesudah.perKategori.sm_belum_ditindaklanjuti).toBe(sebelum.perKategori.sm_belum_ditindaklanjuti - 1);
        expect(sesudah.perKategori.sk_tanpa_asal).toBe(sebelum.perKategori.sk_tanpa_asal - 1);
        expect(sesudah.total).toBe(sebelum.total - 2);

        const semua = await kunciData('tu', true);
        expect(semua.get(kunciSm)).toBe(true);
        expect(semua.get(kunciSk)).toBe(true);
        // Surat formulir (penanda NULL) yang dibuat setelah batas tidak ikut menjadi data lama.
        expect(semua.get(`sm_belum_ditindaklanjuti:${id.SM1}`)).toBe(false);
        expect(semua.get(`sk_tanpa_asal:${id.SK10}`)).toBe(false);
        // Pemilik tetap dapat menindaklanjuti atau menutup surat impor dari tampilan data lama.
        const barisSm = (await daftar('tu', { tampilkanDataLama: true })).data.find(item => item.kunci === kunciSm)!;
        expect(barisSm.aksiDiizinkan).toEqual(['buka_surat', 'disposisi', 'tandai_selesai', 'tindak_lanjut']);
    });

    it('surat impor yang sudah menjadi anggota rangkaian mengikuti rangkaiannya, bukan penanda impor', async () => {
        const smImpor = await insertSuratMasuk(database, { n: 62, unit: 'sesditjen', nomor: 'SM-62/2024', tanggal: '2024-03-03', perihal: 'Register lama enam dua' });
        const skKep = await insertSuratKeluar(database, { n: 63, unit: 'dir_bppt', nomor: 'KEP-63/2024', tanggal: '2024-03-04', naskah: 'Keputusan', perihal: 'Keputusan impor enam tiga' });
        await database.exec(`
            UPDATE surat_masuk SET diimpor_at = created_at WHERE id = '${smImpor}';
            UPDATE surat_keluar SET diimpor_at = created_at, asal_naskah = 'inisiatif' WHERE id = '${skKep}';
        `);
        const kunciSm = `sm_belum_ditindaklanjuti:${smImpor}`;
        const kunciKep = `sk_tanpa_nd_penjelas:${skKep}`;
        expect((await kunciData('tu', false)).has(kunciSm)).toBe(false);
        expect((await kunciData('bppt', false)).has(kunciKep)).toBe(false);

        // Disposisi (di sini ditolak) dan tindak lanjut membuat rangkaian biasa (asal bukan data_lama).
        const rSm = await insertRangkaian(database, {
            n: 62, kode: 'RS-2026-000062', tahun: 2026, pencatat: 'sesditjen', judul: 'Register lama enam dua',
            anggota: [{ jenis: 'surat_masuk', id: smImpor, peran: 'induk', unit: 'sesditjen' }],
        });
        await insertDisposisi(database, { suratMasukId: smImpor, sumber: 'sesditjen', target: 'dir_ptep', status: 'rejected', rangkaianId: rSm.id });
        await insertRangkaian(database, {
            n: 63, kode: 'RS-2026-000063', tahun: 2026, asal: 'inisiatif', pencatat: 'dir_bppt', judul: 'Keputusan impor enam tiga',
            anggota: [{ jenis: 'surat_keluar', id: skKep, peran: 'induk', unit: 'dir_bppt' }],
        });
        expect((await kunciData('tu', false)).get(kunciSm)).toBe(false);
        expect((await kunciData('bppt', false)).get(kunciKep)).toBe(false);
    });

    it('surat impor Rahasia tetap tersamar saat data lama ditampilkan', async () => {
        const smImpor = await insertSuratMasuk(database, { n: 64, unit: 'sesditjen', nomor: 'R-64/2024', tanggal: '2024-03-05', perihal: 'PERIHAL-RAHASIA-IMPOR-64', sifat: 'Rahasia' });
        await database.exec(`UPDATE surat_masuk SET diimpor_at = created_at WHERE id = '${smImpor}'`);
        const bawaan = await daftar('tu', { kategori: 'sm_belum_ditindaklanjuti' });
        expect(bawaan.data.some(item => item.masked)).toBe(false);
        const semua = await daftar('tu', { kategori: 'sm_belum_ditindaklanjuti', tampilkanDataLama: true });
        const tersamar = semua.data.filter(item => item.masked);
        expect(tersamar).toHaveLength(1);
        expect(tersamar[0]).toMatchObject({ dataLama: true, surat: null, aksiDiizinkan: [] });
        const json = JSON.stringify(semua);
        for (const bocoran of ['PERIHAL-RAHASIA-IMPOR-64', 'R-64/2024', smImpor]) expect(json).not.toContain(bocoran);
    });
});

describe('berkas arsip dari alur surat (berkas_tanpa_arsip dan arsip_tanpa_lokasi)', () => {
    const ringkas = (nama: NamaPengguna, tampilkanDataLama = false) =>
        svc.perluDilengkapiService.ringkasan(pengguna[nama], { tampilkanDataLama });
    // Data uji ini tidak memuat tabel klasifikasi; pemeriksaan rujukannya dilewati hanya untuk baris ini.
    const tutupR6 = async () => {
        const { rows: [{ peran }] } = await database.query<{ peran: string }>('SELECT current_user AS peran');
        await database.exec(`
            RESET ROLE;
            SET session_replication_role = replica;
            UPDATE rangkaian_surat SET status = 'diberkaskan', diberkaskan_at = now(), diberkaskan_by = '${pengguna.tu.id}', klasifikasi_item_id = 1
                WHERE id = '${id.R6}';
            SET session_replication_role = origin;
            SET ROLE "${peran}";`);
    };
    const buatArsipR6 = async (kolom = '', nilai = '') => {
        const hasil = await database.query<{ id: string }>(
            `INSERT INTO arsip (unit_kerja_id, jenis_arsip, tahun, klasifikasi_keamanan, nomor_berkas, rangkaian_id${kolom})
             VALUES ('dir_bppt', 'masuk', 2026, 'biasa', 'RS-2026-000006', '${id.R6}'${nilai}) RETURNING id`);
        return hasil.rows[0].id;
    };

    it('alur yang ditutup tanpa berkas arsip hanya tampil sebagai data lama dan menawarkan buat_berkas_arsip', async () => {
        await tutupR6();
        expect((await ringkas('tu')).perKategori.berkas_tanpa_arsip).toBe(0);
        expect((await ringkas('tu', true)).perKategori.berkas_tanpa_arsip).toBe(1);

        const bawaan = await daftar('tu', { kategori: 'berkas_tanpa_arsip' });
        expect(bawaan.data).toEqual([]);
        const lama = await daftar('tu', { kategori: 'berkas_tanpa_arsip', tampilkanDataLama: true });
        expect(lama.data).toHaveLength(1);
        expect(lama.data[0]).toMatchObject({
            kunci: `berkas_tanpa_arsip:${id.R6}`, kategori: 'berkas_tanpa_arsip', jenis: 'rangkaian', masked: false, dataLama: true,
            rangkaian: { id: id.R6, kode: 'RS-2026-000006', status: 'diberkaskan' },
            aksiDiizinkan: ['buat_berkas_arsip'],
        });
        // Peran baca-saja melihat barisnya tanpa tombol.
        const staf = await daftar('staffTu', { kategori: 'berkas_tanpa_arsip', tampilkanDataLama: true });
        expect(staf.data.map(item => item.aksiDiizinkan)).toEqual([[]]);
    });

    it('setelah berkas arsipnya ada, alur itu keluar dari berkas_tanpa_arsip dan berkasnya masuk arsip_tanpa_lokasi milik unit pengolah', async () => {
        await tutupR6();
        const arsipId = await buatArsipR6();
        expect((await ringkas('tu', true)).perKategori.berkas_tanpa_arsip).toBe(0);

        // Berkas milik dir_bppt: hanya unit itu yang ditawari melengkapi lokasi.
        expect((await ringkas('bppt')).perKategori.arsip_tanpa_lokasi).toBe(1);
        expect((await ringkas('tu')).perKategori.arsip_tanpa_lokasi).toBe(0);
        expect((await ringkas('ptep')).perKategori.arsip_tanpa_lokasi).toBe(0);
        const hasil = await daftar('bppt', { kategori: 'arsip_tanpa_lokasi' });
        expect(hasil.data).toHaveLength(1);
        expect(hasil.data[0]).toMatchObject({
            kunci: `arsip_tanpa_lokasi:${arsipId}`, kategori: 'arsip_tanpa_lokasi', masked: false, dataLama: false,
            arsip: { id: arsipId, nomorBerkas: 'RS-2026-000006' },
            aksiDiizinkan: ['lengkapi_lokasi'],
        });
    });

    it('berkas yang sudah berlokasi (lokasi lama maupun baru) tidak lagi perlu dilengkapi', async () => {
        await tutupR6();
        await buatArsipR6(', lokasi_fc', `, '2'`);
        expect((await ringkas('bppt')).perKategori.arsip_tanpa_lokasi).toBe(0);
        expect((await daftar('bppt', { kategori: 'arsip_tanpa_lokasi' })).data).toEqual([]);
    });

    it('berkas berkelas terkendali tidak muncul tanpa izin akses, juga bagi unit pemiliknya', async () => {
        await tutupR6();
        await buatArsipR6();
        await database.exec(`UPDATE arsip SET klasifikasi_keamanan = 'rahasia' WHERE rangkaian_id = '${id.R6}'`);
        expect((await ringkas('bppt')).perKategori.arsip_tanpa_lokasi).toBe(0);
        const json = JSON.stringify(await daftar('bppt', { kategori: 'arsip_tanpa_lokasi' }));
        expect(json).not.toContain('RS-2026-000006');
    });
});
