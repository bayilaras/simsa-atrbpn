import app from './app';
import { env, malwareScanConfig } from './config/env';
import { logger } from './utils/logger';
import { malwareScanWorker } from './services/malware-scan.worker.js';
import { isObjectStorageDisabled } from './config/blob-storage.js';
import { pool } from './config/database';
import {
    drainBackgroundTasks,
    markShuttingDown,
    runShutdownHooks,
} from './utils/shutdown-hooks.js';

// index.ts validates configuration before dynamically importing this module.
// Keep the listener, worker startup, and shutdown hooks behind that boundary.

// Start server
const PORT = env.PORT;

const server = app.listen({ port: PORT }, () => {
    logger.info({
        port: PORT,
        env: env.NODE_ENV,
        frontendUrl: env.FRONTEND_URL,
    }, `SIMSA Backend running at http://localhost:${PORT}`);
});

// Explicit HTTP server timeouts prevent reverse-proxy 502 races (keepAlive > 60s LB idle)
// and bound slowloris/header stalls on persistent Node runtimes.
if (server && typeof server === 'object') {
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
    server.requestTimeout = 300_000;
    server.maxHeadersCount = 100;
    server.on?.('error', (error: Error) => {
        logger.fatal({ err: error }, 'HTTP server listener error');
        logger.flush?.();
        process.exit(1);
    });
}

// The worker uses atomic database claims, so multiple persistent application
// instances may run it safely. Disabled/test environments keep every file in
// quarantine because only an actual clean verdict changes release state.
if (isObjectStorageDisabled()) {
    logger.info('Digital storage is disabled; the full internal API starts no file background workers');
} else if (malwareScanConfig.worker.runtime === 'embedded') {
    malwareScanWorker.start();
} else {
    logger.info('Malware scanning is assigned to the external persistent worker');
}

// Upper bound for draining idle PostgreSQL clients during shutdown.
const POOL_CLOSE_TIMEOUT_MS = 3000;

async function closeDatabasePool() {
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            pool.end(),
            new Promise<void>(resolve => {
                timer = setTimeout(() => {
                    logger.error('Database pool did not close in time');
                    resolve();
                }, POOL_CLOSE_TIMEOUT_MS);
            }),
        ]);
    } catch (error) {
        logger.error({ err: error }, 'Database pool did not close cleanly');
    } finally {
        clearTimeout(timer);
    }
}

let shuttingDown = false;

// Graceful shutdown handler
function gracefulShutdown(signal: string, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    markShuttingDown();
    logger.info({ signal }, 'Graceful shutdown initiated');

    const workerStopped = Promise.resolve().then(() => malwareScanWorker.stop());

    // Force shutdown after 25 seconds if connections aren't closed
    const forceExit = setTimeout(() => {
        logger.error('Could not close connections in time, forcefully shutting down');
        server.closeAllConnections?.();
        logger.flush?.();
        process.exit(1);
    }, 25_000);
    forceExit.unref();

    const httpClosed = new Promise<void>((resolve) => {
        server.close(() => resolve());
    });
    server.closeIdleConnections?.();

    void Promise.all([httpClosed, workerStopped])
        .then(async () => {
            await drainBackgroundTasks(5_000);
            await Promise.all([closeDatabasePool(), runShutdownHooks(5_000)]);
            logger.info('HTTP server closed');
            logger.flush?.();
            clearTimeout(forceExit);
            process.exit(exitCode);
        })
        .catch((error) => {
            logger.fatal({ err: error }, 'Graceful shutdown encountered an error');
            logger.flush?.();
            clearTimeout(forceExit);
            process.exit(1);
        });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Express 5 already forwards all route async rejections to globalErrorHandler;
// a process-level unhandledRejection indicates corrupted non-request state.
process.on('unhandledRejection', (reason: Error) => {
    logger.fatal({ err: reason }, 'Unhandled Rejection');
    gracefulShutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error: Error) => {
    logger.fatal({ err: error }, 'Uncaught Exception');
    // The process state is unknown after an uncaught exception: drain, then exit non-zero.
    gracefulShutdown('uncaughtException', 1);
});
