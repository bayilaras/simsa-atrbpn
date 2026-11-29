import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { ConflictError } from '../utils/errors';
import { USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji ini'); } },
}));

// Satu arsip hanya punya satu penetapan vital dan satu penetapan terjaga:
// klik ganda atau dua admin sekaligus tidak boleh menggandakan daftar,
// statistik, dan cetakannya.
const ARSIP = '6b000000-0000-4000-8000-000000000001';
const audit = { userId: USER_ID.tu, userEmail: 'tu@example.test' };
let database: PGlite;

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database, { schema });
}, 90_000);
afterAll(async () => { await database?.close(); });
beforeEach(async () => {
    await seedRangkaianFixture(database);
    await database.exec(`TRUNCATE arsip_vital, arsip_terjaga CASCADE;
        INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, klasifikasi_keamanan) VALUES ('${ARSIP}','sesditjen','masuk',2026,'biasa');`);
});

async function jumlah(tabel: 'arsip_vital' | 'arsip_terjaga') {
    const { rows } = await database.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${tabel} WHERE arsip_id = $1`, [ARSIP]);
    return rows[0].n;
}

describe('penetapan arsip vital', () => {
    const penetapan = () => ({ arsipId: ARSIP, unitKerjaId: 'sesditjen', kategoriVital: 'hukum', tingkatKekritisan: 'kritis', createdBy: USER_ID.tu });

    it('penetapan kedua untuk arsip yang sama ditolak 409 dan tidak tercatat', async () => {
        const { arsipVitalService } = await import('../services/arsip-vital.service');
        await arsipVitalService.create(penetapan() as any, audit);
        const kedua = arsipVitalService.create(penetapan() as any, audit);
        await expect(kedua).rejects.toBeInstanceOf(ConflictError);
        await expect(kedua).rejects.toMatchObject({ statusCode: 409 });
        expect(await jumlah('arsip_vital')).toBe(1);
    });

    it('dua permintaan bersamaan menghasilkan satu penetapan dan satu 409', async () => {
        const { arsipVitalService } = await import('../services/arsip-vital.service');
        const hasil = await Promise.allSettled([arsipVitalService.create(penetapan() as any, audit), arsipVitalService.create(penetapan() as any, audit)]);
        expect(hasil.filter(r => r.status === 'fulfilled')).toHaveLength(1);
        expect(hasil.find(r => r.status === 'rejected')).toMatchObject({ reason: expect.any(ConflictError) });
        expect(await jumlah('arsip_vital')).toBe(1);
    });

    it('basis data menolak baris kedua meski tanpa pemeriksaan layanan', async () => {
        const isi = `('${ARSIP}','sesditjen','hukum','kritis')`;
        await database.exec(`INSERT INTO arsip_vital (arsip_id, unit_kerja_id, kategori_vital, tingkat_kekritisan) VALUES ${isi}`);
        await expect(database.exec(`INSERT INTO arsip_vital (arsip_id, unit_kerja_id, kategori_vital, tingkat_kekritisan) VALUES ${isi}`))
            .rejects.toThrow(/arsip_vital_arsip_uidx/);
    });
});

describe('penetapan arsip terjaga', () => {
    it('basis data menolak penetapan terjaga kedua untuk arsip yang sama', async () => {
        const isi = `('${ARSIP}','sesditjen','pertanahan')`;
        await database.exec(`INSERT INTO arsip_terjaga (arsip_id, unit_kerja_id, kategori_terjaga) VALUES ${isi}`);
        await expect(database.exec(`INSERT INTO arsip_terjaga (arsip_id, unit_kerja_id, kategori_terjaga) VALUES ${isi}`))
            .rejects.toThrow(/arsip_terjaga_arsip_uidx/);
        expect(await jumlah('arsip_terjaga')).toBe(1);
    });

    it('layanan menjawab 409 untuk arsip yang sudah ditetapkan terjaga', { timeout: 30_000 }, async () => {
        await database.exec(`INSERT INTO arsip_terjaga (arsip_id, unit_kerja_id, kategori_terjaga) VALUES ('${ARSIP}','sesditjen','pertanahan')`);
        const { arsipTerjagaService } = await import('../services/arsip-terjaga.service');
        const kedua = arsipTerjagaService.create({ arsipId: ARSIP, unitKerjaId: 'sesditjen', kategoriTerjaga: 'masalah_strategis' } as any,
            { userId: USER_ID.superAdmin, userEmail: 'super@example.test' });
        await expect(kedua).rejects.toBeInstanceOf(ConflictError);
        expect(await jumlah('arsip_terjaga')).toBe(1);
    });
});
