import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const managedEvents = ['SIGTERM', 'SIGINT', 'unhandledRejection', 'uncaughtException'] as const;
let priorListeners: Map<string, Function[]>;

beforeEach(() => {
    priorListeners = new Map(managedEvents.map(event => [event, process.listeners(event)]));
});

afterEach(() => {
    for (const event of managedEvents) {
        for (const listener of process.listeners(event)) {
            if (!priorListeners.get(event)?.includes(listener)) process.removeListener(event, listener);
        }
    }
    for (const module of ['../app.js', '../config/env.js', '../utils/logger.js', '../services/malware-scan.worker.js', '../config/database.js']) {
        vi.doUnmock(module);
    }
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
});

describe('validated API runtime lifecycle', () => {
    function setup(runtime: 'embedded' | 'external') {
        vi.stubEnv('NODE_ENV', 'test');
        vi.stubEnv('AUTH_PROVIDER', 'better-auth');
        vi.stubEnv('VERCEL', '');
        const server = { close: vi.fn() };
        const listen = vi.fn((_options, callback) => { callback(); return server; });
        const worker = { start: vi.fn(), stop: vi.fn() };
        const logger = { info: vi.fn(), error: vi.fn(), fatal: vi.fn() };
        vi.doMock('../app.js', () => ({ default: { listen } }));
        vi.doMock('../config/env.js', () => ({
            env: { PORT: 3015, NODE_ENV: 'test', FRONTEND_URL: 'http://localhost:3015' },
            malwareScanConfig: { worker: { runtime } },
        }));
        vi.doMock('../utils/logger.js', () => ({ logger }));
        vi.doMock('../services/malware-scan.worker.js', () => ({ malwareScanWorker: worker }));
        const pool = { end: vi.fn(async () => undefined) };
        vi.doMock('../config/database.js', () => ({ pool }));
        return { listen, server, worker, logger, pool };
    }

    function listenerFor(event: (typeof managedEvents)[number]) {
        const added = process.listeners(event).filter(listener => !priorListeners.get(event)?.includes(listener));
        expect(added).toHaveLength(1);
        return added[0] as (...args: unknown[]) => void;
    }

    function stubExit() {
        let resolveExit!: (code: number | undefined) => void;
        const exited = new Promise<number | undefined>(resolve => { resolveExit = resolve; });
        vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { resolveExit(code); }) as never);
        return exited;
    }

    it('drains the database pool on SIGTERM and exits 0', async () => {
        const state = setup('external');
        state.server.close.mockImplementation((callback: () => void) => callback());
        await import('../api-runtime.js');
        const exited = stubExit();
        listenerFor('SIGTERM')();
        expect(await exited).toBe(0);
        expect(state.pool.end).toHaveBeenCalledOnce();
    });

    it('logs an uncaught exception, drains the pool, and exits non-zero', async () => {
        const state = setup('external');
        state.server.close.mockImplementation((callback: () => void) => callback());
        await import('../api-runtime.js');
        const exited = stubExit();
        const error = new Error('boom');
        listenerFor('uncaughtException')(error);
        expect(await exited).toBe(1);
        expect(state.logger.fatal).toHaveBeenCalledWith({ err: error }, 'Uncaught Exception');
        expect(state.pool.end).toHaveBeenCalledOnce();
    });

    it('does not wait forever for a pool that never closes', async () => {
        vi.useFakeTimers();
        try {
            const state = setup('external');
            state.pool.end.mockImplementation(() => new Promise(() => undefined));
            state.server.close.mockImplementation((callback: () => void) => callback());
            await import('../api-runtime.js');
            const exited = stubExit();
            listenerFor('SIGTERM')();
            await vi.advanceTimersByTimeAsync(5_000);
            expect(await exited).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('preserves the full API listener and embedded worker startup', async () => {
        const state = setup('embedded');
        await import('../api-runtime.js');
        expect(state.listen).toHaveBeenCalledExactlyOnceWith({ port: 3015 }, expect.any(Function));
        expect(state.worker.start).toHaveBeenCalledOnce();
        for (const event of managedEvents) {
            expect(process.listeners(event)).toHaveLength(priorListeners.get(event)!.length + 1);
        }
    });

    it('starts full internal metadata without a background worker or keepalive poll', async () => {
        const state = setup('embedded');
        vi.stubEnv('OBJECT_STORAGE_PROVIDER', 'disabled');
        await import('../api-runtime.js');
        expect(state.listen).toHaveBeenCalledExactlyOnceWith({ port: 3015 }, expect.any(Function));
        expect(state.worker.start).not.toHaveBeenCalled();
    });

    it('preserves full mode external worker assignment', async () => {
        const state = setup('external');
        await import('../api-runtime.js');
        expect(state.listen).toHaveBeenCalledOnce();
        expect(state.worker.start).not.toHaveBeenCalled();
        expect(state.logger.info).toHaveBeenCalledWith('Malware scanning is assigned to the external persistent worker');
    });
});
