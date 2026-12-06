import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { BoundedTtlCache } from '../utils/memory-cache.js';
import { FileFixityService } from '../services/file-fixity.service.js';
import { buildDatabasePoolConfig } from '../config/database.js';

describe('performance remediation regressions (PERF-01..PERF-12)', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe('PERF-08: BoundedTtlCache bounds, TTL, single-flight, and test safety', () => {
        it('evicts least-recently-used entries when maxEntries is exceeded and expires entries after TTL', () => {
            vi.useFakeTimers({ now: 1_700_000_000_000 });
            const cache = new BoundedTtlCache<string>({
                ttlMs: 5_000,
                maxEntries: 2,
                allowInTest: true,
            });

            cache.set('a', '1');
            cache.set('b', '2');
            // Touch 'a' so 'b' becomes least-recently-used.
            expect(cache.get('a')).toBe('1');
            cache.set('c', '3');

            expect(cache.size).toBe(2);
            expect(cache.get('b')).toBeUndefined();
            expect(cache.get('a')).toBe('1');
            expect(cache.get('c')).toBe('3');

            vi.advanceTimersByTime(5_001);
            expect(cache.get('a')).toBeUndefined();
            expect(cache.get('c')).toBeUndefined();
        });

        it('deduplicates concurrent cold-cache loads and honors prefix invalidation', async () => {
            const cache = new BoundedTtlCache<number>({
                ttlMs: 60_000,
                maxEntries: 50,
                allowInTest: true,
            });
            const loader = vi.fn(async () => {
                await Promise.resolve();
                return 42;
            });

            const results = await Promise.all([
                cache.getOrLoad('user-1:stats', loader),
                cache.getOrLoad('user-1:stats', loader),
                cache.getOrLoad('user-1:stats', loader),
            ]);
            expect(results).toEqual([42, 42, 42]);
            expect(loader).toHaveBeenCalledTimes(1);

            cache.set('user-1:other', 99);
            cache.set('user-2:stats', 7);
            cache.invalidatePrefix('user-1:');
            expect(cache.get('user-1:stats')).toBeUndefined();
            expect(cache.get('user-1:other')).toBeUndefined();
            expect(cache.get('user-2:stats')).toBe(7);
        });

        it('bypasses cross-request caching by default in NODE_ENV=test so raw SQL fixtures never read stale values', async () => {
            const cache = new BoundedTtlCache<number>({ ttlMs: 60_000, maxEntries: 10 });
            let counter = 0;
            const first = await cache.getOrLoad('k', async () => ++counter);
            const second = await cache.getOrLoad('k', async () => ++counter);
            expect(first).toBe(1);
            expect(second).toBe(2);
            expect(cache.size).toBe(0);
        });
    });

    describe('PERF-11: FileFixityService connection cleanup and pool lifecycle config', () => {
        it('destroys a broken PoolClient when ROLLBACK fails instead of returning it to the pool', async () => {
            const payload = Buffer.from('%PDF-fixity');
            const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
            const rollbackError = new Error('connection terminated unexpectedly');
            const release = vi.fn();
            const query = vi.fn(async (sqlText: string) => {
                if (sqlText.startsWith('BEGIN')) return { rows: [] };
                if (sqlText.startsWith('SELECT attachment_id')) return { rows: [{ attachment_id: 'att-1' }] };
                if (sqlText.startsWith('UPDATE file_attachments')) throw new Error('write failed');
                if (sqlText === 'ROLLBACK') throw rollbackError;
                return { rows: [] };
            });

            let queryCall = 0;
            const mockPool = {
                query: vi.fn(async () => {
                    queryCall += 1;
                    if (queryCall === 1) return { rows: [{ count: 0 }] };
                    return {
                        rows: [{
                            id: 'att-1',
                            fileUrl: 'https://test.private.blob.vercel-storage.com/arsip/file.pdf',
                            driveFileId: null,
                            objectGeneration: null,
                            storageAccess: 'private',
                            sha256,
                            sizeBytes: payload.length,
                            claimToken: 'claim-1',
                        }],
                    };
                }),
                connect: vi.fn(async () => ({ query, release })),
            };

            const fixity = new FileFixityService(
                mockPool as any,
                async () => ({ stream: Readable.from([payload]), mimeType: 'application/pdf', size: payload.length }),
            );

            await expect(fixity.run({
                batchSize: 1,
                intervalSeconds: 3600,
                retrySeconds: 60,
                maximumBytes: 1024 * 1024,
                timeoutMs: 5000,
            })).rejects.toThrow('write failed');

            expect(release).toHaveBeenCalledExactlyOnceWith(rollbackError);
        });

        it('parses optional DB_POOL_MAX_USES and DB_POOL_MAX_LIFETIME_SECONDS with bounds', () => {
            const configured = buildDatabasePoolConfig({
                DATABASE_URL: 'postgresql://user:pass@db.example.test/simsa',
                DB_POOL_MAX_USES: '7500',
                DB_POOL_MAX_LIFETIME_SECONDS: '1800',
            });
            expect(configured.maxUses).toBe(7500);
            expect(configured.maxLifetimeSeconds).toBe(1800);

            expect(() => buildDatabasePoolConfig({
                DATABASE_URL: 'postgresql://user:pass@db.example.test/simsa',
                DB_POOL_MAX_USES: '10',
            })).toThrow(/DB_POOL_MAX_USES must be an integer between/);
        });
    });

    describe('PERF-05: migration 0059 index catalog invariants', () => {
        it('registers 0059_optimasi_indeks_performa with hot indexes and valid columns', () => {
            const journalPath = path.resolve(process.cwd(), 'src/db/migrations/meta/_journal.json');
            const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
                entries: Array<{ idx: number; tag: string }>;
            };
            const entry = journal.entries.find((item) => item.tag === '0059_optimasi_indeks_performa');
            expect(entry).toBeDefined();
            expect(entry?.idx).toBe(59);

            const migrationSql = fs.readFileSync(
                path.resolve(process.cwd(), 'src/db/migrations/0059_optimasi_indeks_performa.sql'),
                'utf8',
            );
            expect(migrationSql).toContain('ALTER TABLE "public"."shared_rate_limits" SET (fillfactor = 70)');
            expect(migrationSql).toContain('idx_sessions_user_id');
            expect(migrationSql).toContain('idx_approval_steps_approver_pending');
            expect(migrationSql).toContain('idx_file_attachments_scan_work_queue');
            expect(migrationSql).toContain('idx_record_access_grants_approved_expires');
            expect(migrationSql).toContain('arsip_fulltext_fts_gin_idx');
            expect(migrationSql).not.toContain('surat_keluar_keterangan_trgm_idx');
        });
    });
});
