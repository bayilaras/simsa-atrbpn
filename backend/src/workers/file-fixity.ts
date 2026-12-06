import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pool, buildDatabasePoolConfig } from '../config/database.js';
import { assertObjectStorageAvailable, assertValidBlobStorageEnvironment } from '../config/blob-storage.js';
import { blobStorageService } from '../services/blob-storage.service.js';
import { FileFixityService, loadFixityConfig } from '../services/file-fixity.service.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('FileFixityWorker');

async function closePoolBounded(timeoutMs = 5_000): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            pool.end(),
            new Promise<void>((resolveTimer) => {
                timer = setTimeout(resolveTimer, timeoutMs);
                timer.unref?.();
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export async function runFileFixity(signal?: AbortSignal) {
    assertObjectStorageAvailable?.(process.env);
    buildDatabasePoolConfig(process.env);
    const config = loadFixityConfig();
    assertValidBlobStorageEnvironment({ ...process.env, NODE_ENV: 'production' }, { requireCallbackUrl: false });
    const service = new FileFixityService(pool, (locator, options) => blobStorageService.downloadFile(locator, options));
    return service.run(config, signal);
}

export async function main(signal?: AbortSignal) {
    try {
        const result = await runFileFixity(signal);
        log.info(result, 'Scheduled file integrity inspection completed');
        if (result.failed || result.mismatched || result.stale) {
            log.error(result, 'File integrity inspection requires operator review');
            process.exitCode = 1;
        }
    } catch (error) {
        log.error({ err: error }, 'File integrity job failed');
        process.exitCode = 1;
    } finally {
        await closePoolBounded(5_000);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const controller = new AbortController();
    const requestStop = (reason: string, exitCode: number) => {
        if (exitCode !== 0) process.exitCode = exitCode;
        controller.abort(new Error(reason));
    };
    process.on('SIGTERM', () => requestStop('SIGTERM', 0));
    process.on('SIGINT', () => requestStop('SIGINT', 0));
    process.on('unhandledRejection', (reason) => {
        log.fatal({ err: reason }, 'Unhandled rejection in file fixity worker');
        requestStop('unhandledRejection', 1);
    });
    process.on('uncaughtException', (error) => {
        log.fatal({ err: error }, 'Uncaught exception in file fixity worker');
        requestStop('uncaughtException', 1);
    });
    void main(controller.signal);
}
