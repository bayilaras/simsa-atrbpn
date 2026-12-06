import { validateRuntimeEnv } from '../config/env.js';
import { srikandiConfig } from '../config/srikandi.js';
import { pool } from '../config/database.js';
import { srikandiWorker } from '../services/srikandi.worker.js';
import { OperationalHeartbeatService } from '../services/operational-heartbeat.service.js';
import { createLogger, logger } from '../utils/logger.js';

const log = createLogger('SrikandiWorkerEntrypoint');
let shutdownRequested = false;
let workerStarted = false;
let heartbeatTimer: NodeJS.Timeout | null = null;
let heartbeatInFlight: Promise<void> | null = null;
const heartbeat = new OperationalHeartbeatService('srikandi');

async function closePoolBounded(timeoutMs = 5_000): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            pool.end(),
            new Promise<void>((resolve) => {
                timer = setTimeout(() => {
                    log.error('SRIKANDI worker database pool did not close in time');
                    resolve();
                }, timeoutMs);
                timer.unref?.();
            }),
        ]);
    } catch (error) {
        log.error({ err: error }, 'SRIKANDI worker database pool close failed');
    } finally {
        clearTimeout(timer);
    }
}

async function requestShutdown(signal: string, exitCode = 0): Promise<void> {
    if (shutdownRequested) return;
    shutdownRequested = true;
    if (exitCode !== 0) process.exitCode = exitCode;
    log.info({ signal }, 'Stopping persistent SRIKANDI worker');
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;

    const forceExit = setTimeout(() => {
        log.error('SRIKANDI worker did not stop before the shutdown deadline');
        logger.flush?.();
        process.exit(1);
    }, 30_000);
    forceExit.unref();

    try {
        await srikandiWorker.stop();
    } finally {
        clearTimeout(forceExit);
    }
}

process.on('SIGTERM', () => { void requestShutdown('SIGTERM', 0); });
process.on('SIGINT', () => { void requestShutdown('SIGINT', 0); });
process.on('unhandledRejection', (reason) => {
    log.fatal({ err: reason }, 'Unhandled rejection in persistent SRIKANDI worker');
    void requestShutdown('unhandledRejection', 1);
});
process.on('uncaughtException', (error) => {
    log.fatal({ err: error }, 'Uncaught exception in persistent SRIKANDI worker');
    void requestShutdown('uncaughtException', 1);
});

async function main(): Promise<void> {
    try {
        validateRuntimeEnv('srikandi-worker');
        if (shutdownRequested) return;
        workerStarted = true;
        await heartbeat.record('running', srikandiWorker.healthSnapshot());
        if (shutdownRequested) return;
        const pollMs = Math.max(10_000, Math.min(30_000, srikandiConfig.workerPollMs));
        heartbeatTimer = setInterval(() => {
            if (shutdownRequested || heartbeatInFlight) return;
            const snapshot = srikandiWorker.healthSnapshot();
            heartbeatInFlight = heartbeat.record(
                snapshot.cycleHealthy ? 'running' : 'degraded',
                snapshot,
            )
                .catch((error) => {
                    log.fatal({ err: error }, 'SRIKANDI worker heartbeat could not be persisted');
                    void requestShutdown('heartbeat_failure', 1);
                })
                .finally(() => {
                    heartbeatInFlight = null;
                });
        }, pollMs);
        heartbeatTimer.unref();
        await srikandiWorker.start();
    } finally {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = null;
        await heartbeatInFlight?.catch(() => undefined);
        if (workerStarted) {
            await heartbeat.record('stopped', srikandiWorker.healthSnapshot()).catch((error) => {
                log.error({ err: error }, 'Could not persist stopped SRIKANDI heartbeat');
            });
        }
        await closePoolBounded(5_000);
        logger.flush?.();
    }
}

void main().catch((error) => {
    log.fatal({ err: error }, 'Persistent SRIKANDI worker terminated');
    logger.flush?.();
    process.exitCode = 1;
});
