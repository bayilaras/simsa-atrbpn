import { assertObjectStorageAvailable, assertValidBlobStorageEnvironment, parseReconcileBatchSize } from '../config/blob-storage.js';
import { buildDatabasePoolConfig, pool } from '../config/database.js';
import { clientBlobClaimTtlMs, clientBlobUploadService } from '../services/client-blob-upload.service.js';
import { bulkUploadService } from '../services/bulk-upload.service.js';
import { createLogger } from '../utils/logger.js';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const log = createLogger('ClientBlobReconciliationWorker');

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

export async function runBlobReconciliation(signal?: AbortSignal) {
    assertObjectStorageAvailable?.(process.env);
    buildDatabasePoolConfig(process.env);
    assertValidBlobStorageEnvironment({
        ...process.env,
        // This one-shot worker always needs storage even outside an API
        // production profile, so require the dependency explicitly.
        NODE_ENV: 'production',
    }, { requireCallbackUrl: false });
    clientBlobClaimTtlMs(process.env);

    const batchSize = parseReconcileBatchSize(process.env);
    if (signal?.aborted) {
        return {
            clientUploads: { examined: 0, deleted: 0, failed: 0 },
            bulkUploads: { batchesExpired: 0, blobsDeleted: 0, blobsFailed: 0, blobsProtected: 0 },
        };
    }
    const clientUploads = await clientBlobUploadService.cleanupExpired(batchSize);
    if (signal?.aborted) {
        return {
            clientUploads,
            bulkUploads: { batchesExpired: 0, blobsDeleted: 0, blobsFailed: 0, blobsProtected: 0 },
        };
    }
    const bulkUploads = await bulkUploadService.cleanupOldBatches();
    return { clientUploads, bulkUploads };
}

export function hasBlobReconciliationFailures(
    result: Awaited<ReturnType<typeof runBlobReconciliation>>,
): boolean {
    return result.clientUploads.failed > 0 || result.bulkUploads.blobsFailed > 0;
}

export async function main(signal?: AbortSignal): Promise<void> {
    try {
        const result = await runBlobReconciliation(signal);
        log.info(result, 'Blob reconciliation run completed');
        if (hasBlobReconciliationFailures(result)) process.exitCode = 1;
    } catch (error) {
        log.fatal({ err: error }, 'Client Blob reconciliation failed');
        process.exitCode = 1;
    } finally {
        await closePoolBounded(5_000);
    }
}

const invokedAsScript = Boolean(
    process.argv[1]
    && import.meta.url === pathToFileURL(resolve(process.argv[1])).href,
);
if (invokedAsScript) {
    const controller = new AbortController();
    const requestStop = (reason: string, exitCode: number) => {
        if (exitCode !== 0) process.exitCode = exitCode;
        controller.abort(new Error(reason));
    };
    process.on('SIGTERM', () => requestStop('SIGTERM', 0));
    process.on('SIGINT', () => requestStop('SIGINT', 0));
    process.on('unhandledRejection', (reason) => {
        log.fatal({ err: reason }, 'Unhandled rejection in Blob reconciliation worker');
        requestStop('unhandledRejection', 1);
    });
    process.on('uncaughtException', (error) => {
        log.fatal({ err: error }, 'Uncaught exception in Blob reconciliation worker');
        requestStop('uncaughtException', 1);
    });
    void main(controller.signal);
}
