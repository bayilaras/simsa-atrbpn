import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { ARSIP_TERBATAS, SURAT, USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

// Search text is matched literally: '%' and '_' typed by a user are plain
// characters, not LIKE wildcards that widen the result to unrelated rows.
const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({ get db() { return holder.db; } }));

const LOKASI = '70000000-0000-4000-8000-000000000001';
const VITAL = '70000000-0000-4000-8000-000000000002';
const AUTENTIKASI = '70000000-0000-4000-8000-000000000003';

let database: PGlite;

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database, { schema });
}, 90_000);
afterAll(async () => { await database?.close(); });
beforeEach(async () => {
    await seedRangkaianFixture(database);
    await database.query(`INSERT INTO storage_locations (id, unit_kerja_id, code, name, level)
        VALUES ($1, 'sesditjen', 'G1', 'Gedung Satu', 'gedung') ON CONFLICT (id) DO NOTHING`, [LOKASI]);
    await database.query(`INSERT INTO arsip_vital (id, arsip_id, unit_kerja_id, kategori_vital, tingkat_kekritisan, alasan_penetapan, penanggung_jawab)
        VALUES ($1, $2, 'sesditjen', 'hukum', 'penting', 'Bukti hak atas tanah', 'Kepala Bagian') ON CONFLICT (id) DO NOTHING`, [VITAL, ARSIP_TERBATAS]);
    await database.query(`INSERT INTO autentikasi (id, nomor_berita_acara, tanggal_autentikasi, kegiatan, jumlah_arsip)
        VALUES ($1, 'BA-001', '2026-01-05', 'Alih media', 1) ON CONFLICT (id) DO NOTHING`, [AUTENTIKASI]);
});

const ids = (result: any) => (result.data ?? result).map((row: any) => row.id);

describe('LIKE wildcards in search text are literal', { timeout: 30_000 }, () => {
    it('storage location search', async () => {
        const { storageLocationService } = await import('../services/storage-location.service');
        const cari = async (search: string) => ids(await storageLocationService.findAll({ unitKerjaId: 'sesditjen', search, securityClassifications: null } as any));
        expect(await cari('Gedung')).toContain(LOKASI);
        expect(await cari('%')).not.toContain(LOKASI);
        expect(await cari('G_')).not.toContain(LOKASI);
    });

    it('arsip vital search', async () => {
        const { arsipVitalService } = await import('../services/arsip-vital.service');
        const cari = async (search: string) => ids(await arsipVitalService.findAll({ unitKerjaId: 'sesditjen', search, securityClassifications: null } as any));
        expect(await cari('hak atas')).toContain(VITAL);
        expect(await cari('%')).not.toContain(VITAL);
    });

    it('autentikasi search', async () => {
        const { autentikasiService } = await import('../services/autentikasi.service');
        const cari = async (search: string) => ids(await autentikasiService.findAll({ search } as any));
        expect(await cari('BA-0')).toContain(AUTENTIKASI);
        expect(await cari('%')).not.toContain(AUTENTIKASI);
        expect(await cari('BA_0')).not.toContain(AUTENTIKASI);
    });

    it('surat keluar classification filters', async () => {
        await database.query(`UPDATE surat_keluar SET klasifikasi_fasilitatif = 'PR.01', klasifikasi_substantif = 'HP.02' WHERE id = $1`, [SURAT.skBpptBiasa]);
        const { suratKeluarService } = await import('../services/surat-keluar.service');
        const cari = async (filter: Record<string, string>) =>
            ids(await suratKeluarService.findAll({ unitKerjaId: 'dir_bppt', securityClassifications: null, ...filter } as any));
        expect(await cari({ klasifikasiFasilitatif: 'R.0' })).toContain(SURAT.skBpptBiasa);
        expect(await cari({ klasifikasiFasilitatif: '_R' })).not.toContain(SURAT.skBpptBiasa);
        expect(await cari({ klasifikasiSubstantif: 'HP.02' })).toContain(SURAT.skBpptBiasa);
        expect(await cari({ klasifikasiSubstantif: '%' })).not.toContain(SURAT.skBpptBiasa);
    });

    it('deleted letters search', async () => {
        await database.query(`UPDATE surat_masuk SET is_deleted = true, deleted_at = now() WHERE id = $1`, [SURAT.smBiasa]);
        const { suratTerhapusService } = await import('../services/surat-terhapus.service');
        const cari = async (search: string) =>
            ids(await suratTerhapusService.daftar('surat_masuk', { unitKerjaId: 'sesditjen', search, securityClassifications: null }));
        expect(await cari('')).toContain(SURAT.smBiasa);
        expect(await cari('%')).not.toContain(SURAT.smBiasa);
    });
});

describe('duplicate email check on user creation', { timeout: 30_000 }, () => {
    const audit = { userId: USER_ID.superAdmin, userEmail: 'super@example.test', ipAddress: '127.0.0.1' };

    it('compares the whole address, so _ does not match another character', async () => {
        await database.query(`INSERT INTO users (id, email, role, unit_kerja_id)
            VALUES ('70000000-0000-4000-8000-0000000000a1', 'budi.santoso@example.test', 'staff', 'sesditjen') ON CONFLICT (id) DO NOTHING`);
        const { userManagementService } = await import('../services/user-management.service');
        const created = await userManagementService.createUser(
            { email: 'budi_santoso@example.test', name: 'Budi', role: 'admin_unit', unitKerjaId: 'sesditjen' }, audit);
        expect(created.email).toBe('budi_santoso@example.test');
        await expect(userManagementService.createUser(
            { email: ' BUDI.Santoso@example.test ', name: 'Budi', role: 'admin_unit', unitKerjaId: 'sesditjen' }, audit,
        )).rejects.toThrow('Email sudah terdaftar');
    });
});
