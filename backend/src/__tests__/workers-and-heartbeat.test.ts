import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { operationalHeartbeats } from '../db/schema/operational-heartbeats';
import { bootRangkaianDatabase } from './helpers/rangkaian-pglite';

const dbHolder = vi.hoisted(() => ({
    db: null as any,
    poolEnd: vi.fn(async () => undefined),
}));

vi.mock('../config/database.js', () => ({
    get db() { return dbHolder.db; },
    pool: { end: (...args: any[]) => dbHolder.poolEnd(...args), query: vi.fn() },
    buildDatabasePoolConfig: vi.fn(() => ({ connectionString: 'postgres://test' })),
}));

const fixityMocks = vi.hoisted(() => ({
    run: vi.fn(),
    loadFixityConfig: vi.fn(() => ({
        batchSize: 10,
        intervalDays: 30,
        retrySeconds: 300,
        maximumBytes: 10_485_760,
        timeoutMs: 30_000,
    })),
    assertObjectStorageAvailable: vi.fn(),
    assertValidBlobStorageEnvironment: vi.fn(),
}));

vi.mock('../config/blob-storage.js', () => ({
    assertObjectStorageAvailable: (...args: any[]) => fixityMocks.assertObjectStorageAvailable(...args),
    assertValidBlobStorageEnvironment: (...args: any[]) => fixityMocks.assertValidBlobStorageEnvironment(...args),
}));

vi.mock('../services/blob-storage.service.js', () => ({
    blobStorageService: { downloadFile: vi.fn() },
}));

vi.mock('../services/file-fixity.service.js', () => ({
    FileFixityService: class {
        run(...args: any[]) {
            return fixityMocks.run(...args);
        }
    },
    loadFixityConfig: () => fixityMocks.loadFixityConfig(),
}));

const { OperationalHeartbeatService } = await import('../services/operational-heartbeat.service.js');
const { main: runFixityMain } = await import('../workers/file-fixity.js');

describe('OperationalHeartbeatService (PGlite migrasi penuh)', () => {
    let database: PGlite;

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        dbHolder.db = drizzle(database, { schema });
    }, 60_000);

    afterAll(async () => {
        await database?.close();
    });

    beforeEach(async () => {
        await database.exec('DELETE FROM operational_heartbeats');
    });

    it('melakukan upsert status running -> degraded pada (worker, instanceId) dan mengisolasi stopped antar replika', async () => {
        const replicaA = new OperationalHeartbeatService('malware-scan');
        const replicaB = new OperationalHeartbeatService('malware-scan');

        await replicaA.record('running', { scanner: 'reachable', queue: 'idle' });
        await replicaB.record('running', { scanner: 'reachable', queue: 'idle' });

        // Update same replicaA row to degraded via onConflictDoUpdate
        await replicaA.record('degraded', { scanner: 'unreachable', queue: 'idle' });

        // Stopping replicaA must NEVER mark replicaB as stopped (rolling deployment safety)
        await replicaA.record('stopped', { signal: 'SIGTERM' });

        const rows = await dbHolder.db
            .select()
            .from(operationalHeartbeats)
            .where(eq(operationalHeartbeats.worker, 'malware-scan'));

        expect(rows).toHaveLength(2);
        const rowA = rows.find((r: any) => r.instanceId === replicaA.instanceId);
        const rowB = rows.find((r: any) => r.instanceId === replicaB.instanceId);

        expect(rowA?.status).toBe('stopped');
        expect(rowA?.details).toEqual({ signal: 'SIGTERM' });
        expect(rowB?.status).toBe('running');
        expect(rowB?.details).toEqual({ scanner: 'reachable', queue: 'idle' });
    });

    it('membersihkan baris heartbeat basi (>7 hari) untuk worker yang sama saat registrasi awal tanpa menyentuh worker lain', async () => {
        const staleMalwareId = '88000000-0000-4000-8000-000000000001';
        const staleSrikandiId = '88000000-0000-4000-8000-000000000002';

        await database.query(
            `INSERT INTO operational_heartbeats (worker, instance_id, status, details, started_at, last_seen_at)
             VALUES
                ('malware-scan', $1, 'stopped', '{}'::jsonb, now() - interval '10 days', now() - interval '10 days'),
                ('srikandi', $2, 'stopped', '{}'::jsonb, now() - interval '10 days', now() - interval '10 days')`,
            [staleMalwareId, staleSrikandiId],
        );

        const freshMalware = new OperationalHeartbeatService('malware-scan');
        await freshMalware.record('running', { scanner: 'reachable' });

        const allRows = await dbHolder.db.select().from(operationalHeartbeats);
        const ids = allRows.map((r: any) => r.instanceId);

        expect(ids).not.toContain(staleMalwareId);
        expect(ids).toContain(freshMalware.instanceId);
        expect(ids).toContain(staleSrikandiId);
    });
});

describe('workers/file-fixity entrypoint (main)', () => {
    let originalExitCode: string | number | null | undefined;

    beforeEach(() => {
        originalExitCode = process.exitCode;
        process.exitCode = undefined;
        vi.clearAllMocks();
    });

    afterEach(() => {
        process.exitCode = originalExitCode;
    });

    it('menutup pool dan mempertahankan exitCode bersih bila seluruh pemeriksaan fixity lolos', async () => {
        fixityMocks.run.mockResolvedValue({ checked: 5, verified: 5, failed: 0, mismatched: 0, stale: 0 });

        await runFixityMain();

        expect(process.exitCode).toBeUndefined();
        expect(dbHolder.poolEnd).toHaveBeenCalledTimes(1);
    });

    it('menetapkan process.exitCode = 1 saat terdapat berkas mismatched, failed, atau stale', async () => {
        fixityMocks.run.mockResolvedValue({ checked: 3, verified: 2, failed: 0, mismatched: 1, stale: 0 });

        await runFixityMain();

        expect(process.exitCode).toBe(1);
        expect(dbHolder.poolEnd).toHaveBeenCalledTimes(1);
    });

    it('menetapkan process.exitCode = 1 dan tetap menutup pool bila terjadi error runtime', async () => {
        fixityMocks.run.mockRejectedValue(new Error('Storage unreachable'));

        await runFixityMain();

        expect(process.exitCode).toBe(1);
        expect(dbHolder.poolEnd).toHaveBeenCalledTimes(1);
    });
});

describe('workers/malware-scan & workers/srikandi entrypoints (startup, degraded heartbeat, graceful shutdown)', () => {
    const flushAsync = async () => {
        for (let i = 0; i < 6; i += 1) {
            await new Promise((resolve) => setImmediate(resolve));
        }
    };

    let originalExitCode: string | number | null | undefined;

    beforeEach(() => {
        originalExitCode = process.exitCode;
        process.exitCode = undefined;
    });

    afterEach(() => {
        process.exitCode = originalExitCode;
        vi.restoreAllMocks();
        vi.resetModules();
    });

    it('workers/malware-scan melaporkan degraded saat ClamAV gagal dan menutup rapi pada SIGTERM', async () => {
        const recorded: Array<{ status: string; details: Record<string, unknown> }> = [];
        const validateRuntimeEnv = vi.fn();
        const malwareScanWorker = {
            runOnce: vi.fn(async () => undefined),
            start: vi.fn(),
            stop: vi.fn(async () => undefined),
            healthCheck: vi.fn(async () => { throw new Error('ECONNREFUSED clamd'); }),
            healthSnapshot: vi.fn(() => ({
                state: 'idle',
                tickHealthy: true,
                tickInProgress: false,
                tickStartedAt: null,
                lastTickProgressAt: null,
                lastTickCompletedAt: null,
                lastSuccessfulTickAt: null,
                lastTickAt: null,
            })),
        };
        const poolEnd = vi.fn(async () => undefined);
        const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as any);
        const onSpy = vi.spyOn(process, 'on');
        const sigtermHandlers: Array<() => void> = [];
        onSpy.mockImplementation(((event: string, listener: (...args: any[]) => void) => {
            if (event === 'SIGTERM') sigtermHandlers.push(listener as () => void);
            return process;
        }) as any);

        vi.resetModules();
        vi.doMock('../config/env.js', () => ({
            env: { NODE_ENV: 'test', LOG_LEVEL: 'silent' },
            malwareScanConfig: { mode: 'clamd', worker: { intervalMs: 15_000, batchSize: 5 } },
            validateRuntimeEnv,
        }));
        vi.doMock('../config/database.js', () => ({
            pool: { end: poolEnd },
        }));
        vi.doMock('../services/malware-scan.worker.js', () => ({ malwareScanWorker }));
        vi.doMock('../services/operational-heartbeat.service.js', () => ({
            OperationalHeartbeatService: class {
                async record(status: string, details: Record<string, unknown> = {}) {
                    recorded.push({ status, details });
                }
            },
        }));

        await import('../workers/malware-scan.js');
        await flushAsync();

        expect(validateRuntimeEnv).toHaveBeenCalledWith('malware-worker');
        expect(malwareScanWorker.runOnce).toHaveBeenCalledTimes(1);
        expect(malwareScanWorker.start).toHaveBeenCalledTimes(1);
        expect(recorded[0]).toMatchObject({
            status: 'degraded',
            details: expect.objectContaining({ scanner: 'unreachable' }),
        });

        expect(sigtermHandlers.length).toBeGreaterThanOrEqual(1);
        sigtermHandlers[sigtermHandlers.length - 1]();
        await flushAsync();

        expect(malwareScanWorker.stop).toHaveBeenCalledTimes(1);
        expect(recorded[recorded.length - 1]).toEqual({
            status: 'stopped',
            details: { signal: 'SIGTERM' },
        });
        expect(poolEnd).toHaveBeenCalledTimes(1);
        expect(exitSpy).toHaveBeenCalledWith(0);
    });

    it('workers/srikandi mencatat running -> stopped saat selesai dan menetapkan exitCode = 1 bila env tidak valid', async () => {
        const recorded: Array<{ status: string; details: Record<string, unknown> }> = [];
        const poolEnd = vi.fn(async () => undefined);
        const srikandiWorker = {
            start: vi.fn(async () => undefined),
            stop: vi.fn(async () => undefined),
            healthSnapshot: vi.fn(() => ({ cycleHealthy: true, state: 'idle' })),
        };
        vi.spyOn(process, 'on').mockImplementation((() => process) as any);

        // 1. Healthy run & clean completion
        vi.resetModules();
        vi.doMock('../config/env.js', () => ({
            env: { NODE_ENV: 'test', LOG_LEVEL: 'silent' },
            validateRuntimeEnv: vi.fn(),
        }));
        vi.doMock('../config/srikandi.js', () => ({ srikandiConfig: { workerPollMs: 15_000 } }));
        vi.doMock('../config/database.js', () => ({ pool: { end: poolEnd } }));
        vi.doMock('../services/srikandi.worker.js', () => ({ srikandiWorker }));
        vi.doMock('../services/operational-heartbeat.service.js', () => ({
            OperationalHeartbeatService: class {
                async record(status: string, details: Record<string, unknown> = {}) {
                    recorded.push({ status, details });
                }
            },
        }));

        await import('../workers/srikandi.js');
        await flushAsync();

        expect(recorded.map((r) => r.status)).toEqual(['running', 'stopped']);
        expect(srikandiWorker.start).toHaveBeenCalledTimes(1);
        expect(poolEnd).toHaveBeenCalledTimes(1);
        expect(process.exitCode).toBeUndefined();

        // 2. Startup env validation failure sets exitCode = 1 without emitting stopped heartbeat
        recorded.length = 0;
        poolEnd.mockClear();
        vi.resetModules();
        vi.doMock('../config/env.js', () => ({
            env: { NODE_ENV: 'test', LOG_LEVEL: 'silent' },
            validateRuntimeEnv: vi.fn(() => { throw new Error('SRIKANDI_BASE_URL missing'); }),
        }));
        vi.doMock('../config/srikandi.js', () => ({ srikandiConfig: { workerPollMs: 15_000 } }));
        vi.doMock('../config/database.js', () => ({ pool: { end: poolEnd } }));
        vi.doMock('../services/srikandi.worker.js', () => ({ srikandiWorker }));
        vi.doMock('../services/operational-heartbeat.service.js', () => ({
            OperationalHeartbeatService: class {
                async record(status: string, details: Record<string, unknown> = {}) {
                    recorded.push({ status, details });
                }
            },
        }));

        await import('../workers/srikandi.js');
        await flushAsync();

        expect(recorded).toHaveLength(0);
        expect(poolEnd).toHaveBeenCalledTimes(1);
        expect(process.exitCode).toBe(1);
    });
});
