import { afterEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
    get: vi.fn(),
    list: vi.fn(),
    del: vi.fn(),
}));

vi.mock('@vercel/blob', () => ({
    put: vi.fn(),
    del: sdk.del,
    get: sdk.get,
    head: vi.fn(),
    copy: vi.fn(),
    list: sdk.list,
}));

const { BlobStorageService } = await import('../services/blob-storage.service.js');

describe('BlobStorageService data-plane configuration', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.clearAllMocks();
    });

    it('allows a production worker to use Blob without the API callback origin', async () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_worker_test_value');
        vi.stubEnv('VERCEL_BLOB_CALLBACK_URL', '');
        sdk.list.mockResolvedValue({ blobs: [] });

        await expect(new BlobStorageService().listFiles('worker-probe/')).resolves.toEqual([]);
        expect(sdk.list).toHaveBeenCalledWith({
            prefix: 'worker-probe/',
            limit: 100,
            abortSignal: expect.any(AbortSignal),
        });
    });

    it('still fails closed when the data-plane token is absent', async () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
        vi.stubEnv('VERCEL_BLOB_CALLBACK_URL', '');

        await expect(new BlobStorageService().listFiles('worker-probe/'))
            .rejects.toThrow('BLOB_READ_WRITE_TOKEN');
        expect(sdk.list).not.toHaveBeenCalled();
    });

    it('bounds an object delete, which callers make inside an open transaction', async () => {
        vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_worker_test_value');
        const service = new BlobStorageService();
        const locator = 'https://store.private.blob.vercel-storage.com/surat-masuk/lama.pdf';

        sdk.del.mockResolvedValueOnce(undefined);
        await expect(service.deleteFile(locator)).resolves.toBe(true);
        expect(sdk.del).toHaveBeenCalledWith(locator, { abortSignal: expect.any(AbortSignal) });

        // A provider that never answers is cut off, and the delete counts as unconfirmed.
        vi.useFakeTimers();
        try {
            sdk.del.mockImplementationOnce((_url: string, options: { abortSignal: AbortSignal }) => new Promise((_resolve, reject) => {
                options.abortSignal.addEventListener('abort', () => reject(options.abortSignal.reason));
            }));
            const pending = service.deleteFileGeneration(locator, null);
            await vi.advanceTimersByTimeAsync(15_000);
            await expect(pending).resolves.toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps a missing object distinct from transient provider failures', async () => {
        vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_worker_test_value');
        const service = new BlobStorageService();
        const locator = 'https://store.private.blob.vercel-storage.com/surat-masuk/missing.pdf';

        sdk.get.mockResolvedValueOnce(null);
        await expect(service.downloadFile(locator, { throwOnError: true })).resolves.toBeNull();

        sdk.get.mockRejectedValueOnce(new Error('provider unavailable'));
        await expect(service.downloadFile(locator, { throwOnError: true }))
            .rejects.toThrow('provider unavailable');
    });
});
