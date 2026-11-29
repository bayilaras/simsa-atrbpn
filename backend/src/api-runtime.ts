import app from './app';
import { env, malwareScanConfig } from './config/env';
import { logger } from './utils/logger';
import { malwareScanWorker } from './services/malware-scan.worker.js';
import { isObjectStorageDisabled } from './config/blob-storage.js';
import { pool } from './config/database';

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

// Graceful shutdown handler
function gracefulShutdown(signal: string, exitCode = 0) {
    logger.info({ signal }, 'Graceful shutdown initiated');

    const workerStopped = malwareScanWorker.stop();

    // Force shutdown after 10 seconds if connections aren't closed
    const forceExit = setTimeout(() => {
        logger.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
    }, 10000);

    server.close(async () => {
        await workerStopped;
        await closeDatabasePool();
        logger.info('HTTP server closed');
        clearTimeout(forceExit);
        process.exit(exitCode);
    });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle unhandled rejections and uncaught exceptions
process.on('unhandledRejection', (reason: Error) => {
    logger.error({ err: reason }, 'Unhandled Rejection');
    // Don't exit — let the error handler deal with it
});

process.on('uncaughtException', (error: Error) => {
    logger.fatal({ err: error }, 'Uncaught Exception');
    // The process state is unknown after an uncaught exception: drain, then exit non-zero.
    gracefulShutdown('uncaughtException', 1);
});
