import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { labelStatusSuratMasuk } from '../services/export-label';
import { bootRangkaianDatabase } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji ini'); } },
}));

// Penanda "sedang diproses" surat masuk: belum selesai, tetapi sudah ada
// disposisi hidup atau tindak lanjut. Daftar, filter, statistik, dan laporan
// harus memakai fakta yang sama.
const UNIT = 'unit-kuning';
const UNIT_TUJUAN = 'unit-kuning-tujuan';
const PEMBATAL = '79000000-0000-4000-8000-000000000001';
const TAHUN = 2026;
const KELAS = ['biasa'];
const sm = (n: number) => `77000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sk = (n: number) => `78000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sorted = (ids: Iterable<string>) => [...ids].sort();

/** Nomor surat masuk dan keadaan tindak lanjut yang diharapkan. */
const DIHARAPKAN: Array<[number, 'belum' | 'proses' | 'sudah', string]> = [
    [1, 'belum', 'tanpa disposisi maupun tindak lanjut'],
    [2, 'proses', 'disposisi terkirim'],
    [3, 'belum', 'hanya disposisi yang ditolak'],
    [4, 'proses', 'relasi tindak_lanjut dari surat keluar hidup'],
    [5, 'belum', 'relasi balasan dari surat keluar terhapus'],
    [6, 'belum', 'relasi merujuk bukan tindak lanjut'],
    [7, 'proses', 'balasan_untuk lama dari surat keluar hidup'],
    [8, 'sudah', 'sudah dibalas walau ada disposisi'],
    [9, 'proses', 'status kosong dengan disposisi diterima'],
    [10, 'belum', 'relasi tindak_lanjut yang dibatalkan'],
];
const idDengan = (keadaan: string) => sorted(DIHARAPKAN.filter(([, k]) => k === keadaan).map(([n]) => sm(n)));

let database: PGlite;
let suratMasukService: typeof import('../services/surat-masuk.service').suratMasukService;
let reportService: typeof import('../services/report.service').reportService;

const rangkaianSm = new Map<number, { rs: string; anggotaSm: string }>();

/** Rangkaian dengan surat masuk `n` sebagai induk; dibuat sekali per surat. */
async function rangkaianUntuk(n: number) {
    const ada = rangkaianSm.get(n);
    if (ada) return ada;
    const rs = (await database.query<{ id: string }>(
        `INSERT INTO rangkaian_surat (kode, asal, unit_pencatat_id, judul, tahun)
         VALUES ($1, 'surat_masuk', $2, $3, $4) RETURNING id`,
        [`RS-KNG-${n}`, UNIT, `Uji ${n}`, TAHUN],
    )).rows[0].id;
    const anggotaSm = (await database.query<{ id: string }>(
        `INSERT INTO rangkaian_anggota (rangkaian_id, surat_masuk_id, unit_kerja_id, peran, sumber)
         VALUES ($1, $2, $3, 'induk', 'aplikasi') RETURNING id`,
        [rs, sm(n), UNIT],
    )).rows[0].id;
    const hasil = { rs, anggotaSm };
    rangkaianSm.set(n, hasil);
    return hasil;
}

async function rangkaianDenganRelasi(n: number, jenisRelasi: string, opsi: { terhapus?: boolean; dibatalkan?: boolean } = {}) {
    const { rs, anggotaSm } = await rangkaianUntuk(n);
    await database.query(
        `INSERT INTO surat_keluar (id, unit_kerja_id, no_urut, tahun, nomor_surat, perihal, approval_status, is_deleted)
         VALUES ($1, $2, $3, $4, $5, 'Tindak lanjut uji', 'draft', $6)`,
        [sk(n), UNIT, n, TAHUN, `SK-KNG-${n}/${TAHUN}`, opsi.terhapus === true],
    );
    const anggotaSk = (await database.query<{ id: string }>(
        `INSERT INTO rangkaian_anggota (rangkaian_id, surat_keluar_id, unit_kerja_id)
         VALUES ($1, $2, $3) RETURNING id`,
        [rs, sk(n), UNIT],
    )).rows[0].id;
    await database.query(
        `INSERT INTO rangkaian_relasi (rangkaian_id, dari_anggota_id, ke_anggota_id, jenis_relasi,
            cancelled_at, cancelled_by, cancellation_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        opsi.dibatalkan
            ? [rs, anggotaSk, anggotaSm, jenisRelasi, '2026-09-02T00:00:00Z', PEMBATAL, 'Relasi dibatalkan untuk uji']
            : [rs, anggotaSk, anggotaSm, jenisRelasi, null, null, null],
    );
}

async function disposisi(n: number, status: string) {
    const { rs } = await rangkaianUntuk(n);
    await database.query(
        `INSERT INTO surat_distributions (surat_masuk_id, source_unit_id, target_unit_id, status, rangkaian_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [sm(n), UNIT, UNIT_TUJUAN, status, rs],
    );
}

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database, { schema });
    ({ suratMasukService } = await import('../services/surat-masuk.service'));
    ({ reportService } = await import('../services/report.service'));
    await database.exec(`INSERT INTO unit_kerja (id, name) VALUES ('${UNIT}', 'Unit Kuning'), ('${UNIT_TUJUAN}', 'Unit Tujuan');
        INSERT INTO users (id, email, role, unit_kerja_id) VALUES ('${PEMBATAL}', 'kuning@example.test', 'admin_unit', '${UNIT}')`);
    for (const [n, keadaan] of DIHARAPKAN) {
        const status = keadaan === 'sudah' ? 'sudah_dibalas' : n === 9 ? null : 'belum_dibalas';
        // Tanggal surat makin lama untuk nomor makin besar; surat 1 baru diterima sebulan kemudian.
        await database.query(
            `INSERT INTO surat_masuk (id, unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari,
                tanggal_surat, tanggal_diterima, status, is_archived, is_deleted)
             VALUES ($1, $2, $3, $4, 'biasa', $5, $6, 'Instansi Uji', $7, $8, $9, false, false)`,
            [sm(n), UNIT, n, TAHUN, `SM-KNG-${n}/${TAHUN}`, `Perihal ${n}`,
                `2026-09-${String(30 - n).padStart(2, '0')}`, n === 1 ? '2026-10-05' : null, status],
        );
    }
    await disposisi(2, 'sent');
    await disposisi(3, 'rejected');
    await rangkaianDenganRelasi(4, 'tindak_lanjut');
    await rangkaianDenganRelasi(5, 'balasan', { terhapus: true });
    await rangkaianDenganRelasi(6, 'merujuk');
    await database.query(
        `INSERT INTO surat_keluar (id, unit_kerja_id, no_urut, tahun, nomor_surat, perihal, approval_status, balasan_untuk)
         VALUES ($1, $2, 7, $3, $4, 'Balasan lama', 'draft', $5)`,
        [sk(7), UNIT, TAHUN, `SK-KNG-7/${TAHUN}`, sm(7)],
    );
    await disposisi(8, 'processed');
    await disposisi(9, 'received');
    await rangkaianDenganRelasi(10, 'tindak_lanjut', { dibatalkan: true });
}, 180_000);

afterAll(async () => { await database?.close(); });

describe('penanda sedang diproses surat masuk', () => {
    it.each(DIHARAPKAN)('surat %i: %s (%s)', async (n, keadaan) => {
        const list = await suratMasukService.findAll({ unitKerjaId: UNIT, securityClassifications: KELAS, limit: 100 });
        const baris = list.data.find(row => row.id === sm(n));
        expect(baris?.sedangDiproses).toBe(keadaan === 'proses');
    });

    it('filter status memecah yang belum selesai menjadi belum diproses dan sedang diproses', async () => {
        const dengan = async (status: string) => {
            const list = await suratMasukService.findAll({ unitKerjaId: UNIT, securityClassifications: KELAS, status, limit: 100 });
            expect(list.pagination.total).toBe(list.data.length);
            return sorted(list.data.map(row => row.id));
        };
        expect(await dengan('sedang_diproses')).toEqual(idDengan('proses'));
        expect(await dengan('belum_diproses')).toEqual(idDengan('belum'));
        expect(await dengan('sudah_dibalas')).toEqual(idDengan('sudah'));
        // Nilai lama tetap membandingkan kolom status: merah dan kuning, tanpa status kosong.
        expect(await dengan('belum_dibalas')).toEqual(sorted(DIHARAPKAN.filter(([n, k]) => k !== 'sudah' && n !== 9).map(([n]) => sm(n))));
    });

    it('urutan paling lama belum diproses: merah, lalu kuning, lalu selesai; tiap kelompok dari yang paling lama menunggu', async () => {
        const urut = async (limit: number, page = 1) => (await suratMasukService.findAll({
            unitKerjaId: UNIT, securityClassifications: KELAS, urutan: 'belum_diproses_terlama', limit, page,
        })).data.map(row => row.id);
        // Umur dihitung dari tanggal diterima bila ada (surat 1), selain itu dari tanggal surat.
        const diharapkan = [10, 6, 5, 3, 1, 9, 7, 4, 2, 8].map(sm);
        expect(await urut(100)).toEqual(diharapkan);
        expect([...await urut(4, 1), ...await urut(4, 2), ...await urut(4, 3)]).toEqual(diharapkan);
    });

    it('statistik menghitung yang sedang diproses sebagai bagian dari belumDibalas', async () => {
        // Surat 9 (status kosong) tidak dihitung belumDibalas, jadi tidak dihitung di rinciannya juga.
        expect(await suratMasukService.getStats(UNIT, TAHUN, KELAS)).toEqual({
            total: 10, belumDibalas: 8, sudahDibalas: 1, sedangDiproses: 3, diarsipkan: 0,
        });
    });

    it('laporan surat masuk membawa penanda dan hitungan yang sama', async () => {
        const laporan = await reportService.getSuratMasukReport({ unitKerjaId: UNIT, year: TAHUN, securityClassifications: KELAS, limit: 100 });
        expect(sorted(laporan.data.filter(row => row.sedangDiproses).map(row => row.id))).toEqual(idDengan('proses'));
        expect(laporan.stats.summary).toMatchObject({ total: 10, belumDibalas: 8, sudahDibalas: 1, sedangDiproses: 3 });
    });
});

describe('halaman detail memakai penanda yang sama dengan daftar', () => {
    it.each(DIHARAPKAN)('surat %i: %s (%s)', async (n, keadaan) => {
        const { suratAksiPayload } = await import('../services/rangkaian/aksi');
        const pengguna = { id: PEMBATAL, role: 'admin_unit', unitKerjaId: UNIT };
        const akses = { via: 'owner', unitKerjaId: UNIT, mutable: true } as any;
        const payload = await suratAksiPayload(pengguna, 'surat_masuk', sm(n), akses);
        expect(payload.sedangDiproses).toBe(keadaan === 'proses');
    });

    it('surat keluar tidak membawa penanda itu', async () => {
        const { suratAksiPayload } = await import('../services/rangkaian/aksi');
        const pengguna = { id: PEMBATAL, role: 'admin_unit', unitKerjaId: UNIT };
        const akses = { via: 'owner', unitKerjaId: UNIT, mutable: true } as any;
        expect(await suratAksiPayload(pengguna, 'surat_keluar', sk(4), akses)).not.toHaveProperty('sedangDiproses');
    });
});

describe('label status surat masuk di ekspor', () => {
    it('membedakan sedang diproses dari belum diproses, dan sudah dibalas selalu menang', () => {
        expect(labelStatusSuratMasuk('belum_dibalas')).toBe('Belum Diproses');
        expect(labelStatusSuratMasuk('belum_dibalas', false)).toBe('Belum Diproses');
        expect(labelStatusSuratMasuk(null, true)).toBe('Sedang Diproses');
        expect(labelStatusSuratMasuk('belum_dibalas', true)).toBe('Sedang Diproses');
        expect(labelStatusSuratMasuk('sudah_dibalas', true)).toBe('Sudah Dibalas');
    });
});
