import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { bootRangkaianDatabase } from './helpers/rangkaian-pglite';

// Pencarian global berhalaman: "Tampilkan lebih banyak" meminta halaman
// berikutnya dengan batas unit dan kelas yang sama, tanpa hasil berulang.
const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({ get db() { return holder.db; } }));

let database: PGlite;
let globalSearchService: typeof import('../services/global-search.service').globalSearchService;

const KELAS_ADMIN = ['biasa', 'terbatas'];
const WAKTU = '2026-10-01 02:00:00';

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database, { schema });
    ({ globalSearchService } = await import('../services/global-search.service'));
    const seri = (n: number) => `generate_series(1, ${n}) n`;
    // Semua baris berwaktu input sama, jadi urutan hanya ditentukan pengikatnya.
    await database.exec(`
        INSERT INTO unit_kerja (id, name) VALUES ('unit_cari','Unit Cari'), ('unit_lain','Unit Lain'), ('unit_besar','Unit Besar')
            ON CONFLICT (id) DO NOTHING;
        INSERT INTO surat_masuk (unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari, tanggal_surat, created_at)
            SELECT 'unit_cari', n, 2026, 'biasa', 'SM-' || n, 'Undangan rapat ' || n, 'Pengirim', '2026-10-01', '${WAKTU}' FROM ${seri(13)};
        INSERT INTO surat_masuk (unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari, tanggal_surat, created_at)
            SELECT 'unit_cari', 100 + n, 2026, 'rahasia', 'SM-RAHASIA-' || n, 'Undangan rahasia ' || n, 'Pengirim', '2026-10-01', '${WAKTU}' FROM ${seri(2)};
        INSERT INTO surat_masuk (unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari, tanggal_surat, created_at)
            SELECT 'unit_lain', n, 2026, 'biasa', 'SM-LAIN-' || n, 'Undangan unit lain ' || n, 'Pengirim', '2026-10-01', '${WAKTU}' FROM ${seri(2)};
        INSERT INTO surat_keluar (unit_kerja_id, no_urut, tahun, klasifikasi_keamanan, nomor_surat, perihal, kepada, naskah_dinas, tanggal_surat, created_at)
            SELECT 'unit_cari', n, 2026, 'biasa', 'SK-' || n, 'Undangan balasan ' || n, 'Tujuan', 'Nota Dinas', '2026-10-01', '${WAKTU}' FROM ${seri(12)};
        INSERT INTO arsip (unit_kerja_id, jenis_arsip, tahun, klasifikasi_keamanan, uraian_berkas, created_at)
            SELECT 'unit_cari', 'masuk', 2026, 'biasa', 'Berkas undangan ' || n, '${WAKTU}' FROM ${seri(5)};
        INSERT INTO surat_masuk (unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari, tanggal_surat, created_at)
            SELECT 'unit_besar', n, 2026, 'biasa', 'SM-BESAR-' || n, 'Undangan besar ' || n, 'Pengirim', '2026-10-01', '${WAKTU}' FROM ${seri(1001)};
    `);
}, 120_000);
afterAll(async () => { await database?.close(); });

const cari = (page: number, limit: number, unitKerjaId = 'unit_cari') => globalSearchService.search({
    query: 'undangan', unitKerjaId, page, limit, securityClassifications: KELAS_ADMIN,
});

describe('pencarian global berhalaman', () => {
    it('halaman berikutnya melanjutkan tanpa hasil berulang sampai habis', async () => {
        const kunci: string[] = [];
        const lagi: boolean[] = [];
        for (let page = 1; page <= 3; page++) {
            const hasil = await cari(page, 10);
            expect(hasil.counts).toMatchObject({ surat_masuk: 13, surat_keluar: 12, arsip: 5, dosir: 0, total: 30 });
            kunci.push(...hasil.results.map(item => `${item.type}:${item.id}`));
            lagi.push(hasil.pagination.hasMore);
        }
        expect(kunci).toHaveLength(30);
        expect(new Set(kunci).size).toBe(30);
        expect(lagi).toEqual([true, true, false]);
        // Halaman yang sama selalu berisi hasil yang sama.
        const ulang = await cari(2, 10);
        expect(ulang.results.map(item => `${item.type}:${item.id}`)).toEqual(kunci.slice(10, 20));
    });

    it('halaman berikutnya tetap dibatasi unit dan kelas keamanan', async () => {
        const semua = [await cari(1, 10), await cari(2, 10), await cari(3, 10)].flatMap(hasil => hasil.results);
        expect(semua.some(item => /RAHASIA|LAIN/.test(item.title))).toBe(false);
    });

    it('halaman di luar 1.000 hasil teratas tidak dikirim', async () => {
        const kesepuluh = await cari(10, 100, 'unit_besar');
        expect(kesepuluh.counts.total).toBe(1001);
        expect(kesepuluh.results).toHaveLength(100);
        expect(kesepuluh.pagination.hasMore).toBe(false);
        const kesebelas = await cari(11, 100, 'unit_besar');
        expect(kesebelas.results).toEqual([]);
        expect(kesebelas.pagination.hasMore).toBe(false);
    });

    it('dua hasil pada milidetik yang sama tetap muncul sekali masing-masing', async () => {
        // Mikrodetik berlawanan dengan urutan id: basis data dan penggabungan
        // harus memakai urutan yang sama agar batas halaman tidak bergeser.
        const idBesar = '78000000-0000-4000-8000-0000000000ff';
        const idKecil = '78000000-0000-4000-8000-000000000001';
        await database.exec(`
            INSERT INTO unit_kerja (id, name) VALUES ('unit_milidetik','Unit Milidetik') ON CONFLICT (id) DO NOTHING;
            INSERT INTO surat_masuk (id, unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari, tanggal_surat, created_at) VALUES
                ('${idBesar}', 'unit_milidetik', 1, 2026, 'biasa', 'SM-MD-1', 'Undangan milidetik', 'Pengirim', '2026-10-02', '2026-10-02 03:00:00.123100'),
                ('${idKecil}', 'unit_milidetik', 2, 2026, 'biasa', 'SM-MD-2', 'Undangan milidetik', 'Pengirim', '2026-10-02', '2026-10-02 03:00:00.123900');
        `);
        const halaman = [await cari(1, 1, 'unit_milidetik'), await cari(2, 1, 'unit_milidetik')];
        expect(halaman.map(hasil => hasil.results.map(item => item.id))).toEqual([[idBesar], [idKecil]]);
        expect(halaman.map(hasil => hasil.pagination.hasMore)).toEqual([true, false]);
    });

    it('tanpa hitungan (saran pencarian) tidak menjalankan kueri count dan memberi baris teratas yang sama', async () => {
        const lengkap = await cari(1, 5);
        const pilihan: Array<Record<string, unknown>> = [];
        const asli = holder.db.select.bind(holder.db);
        const spy = vi.spyOn(holder.db, 'select').mockImplementation((fields?: any) => {
            pilihan.push(fields ?? {});
            return asli(fields);
        });
        try {
            const saran = await globalSearchService.search({
                query: 'undangan', unitKerjaId: 'unit_cari', limit: 5, securityClassifications: KELAS_ADMIN, withCounts: false,
            });
            expect(saran.results.map(item => item.id)).toEqual(lengkap.results.map(item => item.id));
        } finally {
            spy.mockRestore();
        }
        expect(pilihan).toHaveLength(4);
        expect(pilihan.some(fields => 'count' in fields)).toBe(false);
    });
});
