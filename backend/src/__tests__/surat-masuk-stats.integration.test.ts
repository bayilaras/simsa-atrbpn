import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ db: null as any, queries: 0 }));
vi.mock('../config/database', () => ({ db: {
    select: (fields: any) => { holder.queries++; return holder.db.select(fields); },
} }));
vi.mock('../services/audit-log.service', () => ({ default: {} }));
vi.mock('../services/srikandi-producer.service', () => ({ srikandiBusinessProducer: {} }));
vi.mock('../services/client-blob-upload.service', () => ({ clientBlobUploadService: {}, normalizeBlobLocator: (value: unknown) => value }));
vi.mock('../services/file-attachment.service', () => ({ default: {} }));
vi.mock('../services/settings.service', () => ({ settingsService: {} }));
vi.mock('../services/archive-rule-assignment.service', () => ({ archiveRuleAssignmentService: {} }));

let database: PGlite;
let service: InstanceType<typeof import('../services/surat-masuk.service').SuratMasukService>;
beforeAll(async () => {
    database = new PGlite();
    // Tabel tindak lanjut sengaja kosong: hitungan sedang diproses dibaca di kueri yang sama,
    // isinya diuji di surat-masuk-sedang-diproses.integration.test.ts.
    await database.exec(`CREATE TABLE surat_masuk (
        unit_kerja_id text, tahun integer, sifat_surat text, status text,
        is_archived boolean, is_deleted boolean, id uuid DEFAULT gen_random_uuid()
    );
    CREATE TABLE surat_distributions (surat_masuk_id uuid, status text);
    CREATE TABLE surat_keluar (id uuid, balasan_untuk uuid, is_deleted boolean);
    CREATE TABLE rangkaian_anggota (id uuid, surat_masuk_id uuid, surat_keluar_id uuid);
    CREATE TABLE rangkaian_relasi (dari_anggota_id uuid, ke_anggota_id uuid, jenis_relasi text, cancelled_at timestamptz);
    INSERT INTO surat_masuk (unit_kerja_id, tahun, sifat_surat, status, is_archived, is_deleted) VALUES
        ('unit-a', 2026, 'biasa', 'belum_dibalas', false, false),
        ('unit-a', 2026, 'segera', 'sudah_dibalas', true, false),
        ('unit-a', 2026, NULL, NULL, NULL, false),
        ('unit-a', 2026, 'rahasia', 'belum_dibalas', true, false),
        ('unit-a', 2026, 'biasa', 'belum_dibalas', true, true),
        ('unit-a', 2025, 'biasa', 'sudah_dibalas', true, false),
        ('unit-b', 2026, 'biasa', 'belum_dibalas', false, false),
        ('unit-a', 2026, 'sangat_segera', 'sudah_dibalas', false, NULL),
        ('unit-deleted', 2026, 'biasa', 'belum_dibalas', true, true),
        ('unit-impor', 2027, 'Sangat Segera', 'belum_dibalas', false, false),
        ('unit-impor', 2027, '', 'sudah_dibalas', false, false),
        ('unit-impor', 2027, ' Biasa', 'belum_dibalas', true, false),
        ('unit-impor', 2027, 'Konfidensial', 'belum_dibalas', true, false);`);
    holder.db = drizzle(database);
    const { SuratMasukService } = await import('../services/surat-masuk.service');
    service = new SuratMasukService();
}, 60_000);
afterAll(async () => { await database?.close(); });
beforeEach(() => { holder.queries = 0; });

describe('incoming statistics SQL and query budget', () => {
    it.each([
        ['unit-a', 2026, ['biasa'], { total: 4, belumDibalas: 1, sudahDibalas: 2, diarsipkan: 1 }],
        [null, 2026, ['biasa'], { total: 5, belumDibalas: 2, sudahDibalas: 2, diarsipkan: 1 }],
        ['unit-a', undefined, ['biasa'], { total: 5, belumDibalas: 1, sudahDibalas: 3, diarsipkan: 2 }],
        ['unit-a', 2026, null, { total: 5, belumDibalas: 2, sudahDibalas: 2, diarsipkan: 2 }],
        ['unit-a', 2026, ['rahasia'], { total: 1, belumDibalas: 1, sudahDibalas: 0, diarsipkan: 1 }],
        ['unit-a', 2026, [], { total: 0, belumDibalas: 0, sudahDibalas: 0, diarsipkan: 0 }],
        ['unit-empty', 2026, ['biasa'], { total: 0, belumDibalas: 0, sudahDibalas: 0, diarsipkan: 0 }],
        ['unit-deleted', 2026, ['biasa'], { total: 0, belumDibalas: 0, sudahDibalas: 0, diarsipkan: 0 }],
        // Sifat hasil impor tersimpan seperti di sumber; yang tidak menyebut kelas tidak pernah dihitung.
        ['unit-impor', 2027, ['biasa'], { total: 3, belumDibalas: 2, sudahDibalas: 1, diarsipkan: 1 }],
        ['unit-impor', 2027, ['biasa', 'terbatas', 'rahasia', 'sangat_rahasia'], { total: 3, belumDibalas: 2, sudahDibalas: 1, diarsipkan: 1 }],
        ['unit-impor', 2027, ['terbatas'], { total: 0, belumDibalas: 0, sudahDibalas: 0, diarsipkan: 0 }],
    ] as const)('counts unit %s / year %s / security %j without changing visibility', async (unit, year, security, expected) => {
        expect(await service.getStats(unit, year, security === null ? null : [...security])).toEqual({ ...expected, sedangDiproses: 0 });
        expect(holder.queries).toBe(1);
    });
});
