import api from './api';
import { STORAGE_PROVIDER } from '../lib/cloud-provider-config';

const BULK_UPLOAD_URL = '/api/bulk-upload';
const OPTIONAL_CONFIRMATION_FIELDS = ['nomorBerkas', 'uraianBerkas', 'kodeKlasifikasi'];
const DIRECT_UPLOAD_MULTIPART_THRESHOLD_BYTES = 3.5 * 1024 * 1024;
const DIRECT_UPLOAD_CONCURRENCY = 3;

function normalizeConfirmationItem(item) {
    const normalized = {
        itemId: item.itemId,
        tahun: item.tahun,
        jenisArsip: item.jenisArsip,
    };
    OPTIONAL_CONFIRMATION_FIELDS.forEach((field) => {
        const value = typeof item[field] === 'string' ? item[field].trim() : '';
        if (value) normalized[field] = value;
    });
    return normalized;
}

export const bulkUploadService = {
    async uploadFilesDirect(files, unitKerjaId) {
        const initResponse = await api.post(`${BULK_UPLOAD_URL}/init`, {
            ...(unitKerjaId ? { unitKerjaId } : {}),
            files: files.map((file) => ({
                fileName: file.name,
                mimeType: file.type || 'application/pdf',
                sizeBytes: file.size,
            })),
        });
        const { batchId, uploads } = initResponse?.data || {};
        if (!batchId || !Array.isArray(uploads) || uploads.length === 0) {
            throw new Error('Server tidak mengembalikan sesi unggah langsung yang valid.');
        }
        try {
            const { put } = await import('@vercel/blob/client');
            for (let start = 0; start < uploads.length; start += DIRECT_UPLOAD_CONCURRENCY) {
                const slice = uploads.slice(start, start + DIRECT_UPLOAD_CONCURRENCY);
                await Promise.all(slice.map(async ({ index, pathname, clientToken }) => {
                    const file = files[index];
                    await put(pathname, file, {
                        access: 'private',
                        token: clientToken,
                        contentType: 'application/pdf',
                        multipart: file.size > DIRECT_UPLOAD_MULTIPART_THRESHOLD_BYTES,
                    });
                }));
            }
            const finalizeResponse = await api.post(
                `${BULK_UPLOAD_URL}/${encodeURIComponent(batchId)}/finalize`,
                {
                    items: uploads.map(({ index }) => ({
                        index,
                        fileName: files[index].name,
                        mimeType: 'application/pdf',
                    })),
                },
                { timeoutMs: 120_000 },
            );
            return finalizeResponse.data;
        } catch (error) {
            await this.cancelBatch(batchId).catch(() => {});
            throw error;
        }
    },

    // Upload multiple files: small batches (<= 3.5 MiB) stay single-round-trip multipart;
    // larger batches on Vercel Blob bypass the 4.5 MB serverless body limit via Direct-to-Private-Blob.
    async uploadFiles(files, unitKerjaId) {
        const totalBytes = files.reduce((sum, file) => sum + (file?.size || 0), 0);
        if (STORAGE_PROVIDER === 'vercel-blob' && totalBytes > DIRECT_UPLOAD_MULTIPART_THRESHOLD_BYTES) {
            return this.uploadFilesDirect(files, unitKerjaId);
        }
        const formData = new FormData();

        files.forEach((file) => {
            formData.append('files', file);
        });

        if (unitKerjaId) {
            formData.append('unitKerjaId', unitKerjaId);
        }
        // Do not set Content-Type manually: fetch must add the multipart boundary.
        const response = await api.post(BULK_UPLOAD_URL, formData);

        return response.data;
    },

    // Get batch status
    async getBatchStatus(batchId, options) {
        const endpoint = `${BULK_UPLOAD_URL}/${encodeURIComponent(batchId)}`;
        const response = options ? await api.get(endpoint, {}, options) : await api.get(endpoint);
        return response.data;
    },

    async getLatestActiveBatch(unitKerjaId, options) {
        const response = options
            ? await api.get(`${BULK_UPLOAD_URL}/active`, { unitKerjaId }, options)
            : await api.get(`${BULK_UPLOAD_URL}/active`, { unitKerjaId });
        return response.data;
    },

    async processBatch(batchId, options = {}) {
        // Server OCR child process has a 225s budget plus Blob download; never abort at default 30s.
        const response = await api.post(
            `${BULK_UPLOAD_URL}/${encodeURIComponent(batchId)}/process`,
            {},
            { ...options, timeoutMs: options.timeoutMs ?? 260_000 },
        );
        return response.data;
    },

    async cancelBatch(batchId) {
        const response = await api.delete(`${BULK_UPLOAD_URL}/${encodeURIComponent(batchId)}`);
        return response.data;
    },

    // Confirm batch
    async confirmBatch(batchId, items, options = {}) {
        const response = await api.post(
            `${BULK_UPLOAD_URL}/${encodeURIComponent(batchId)}/confirm`,
            { items: items.map(normalizeConfirmationItem) },
            { ...options, timeoutMs: options.timeoutMs ?? 120_000 },
        );
        return response.data;
    },

    // Full-text search (preserves `{ data, pagination }`)
    async searchFullText(query, unitKerjaId, options = {}) {
        const params = {
            q: query,
            unitKerjaId,
            ...options,
        };
        return api.get('/api/arsip/search/fulltext', params);
    },

    // Get search suggestions
    async getSuggestions(query, unitKerjaId, limit = 10) {
        const params = { q: query, unitKerjaId, limit };
        const response = await api.get('/api/arsip/search/suggestions', params);
        return response.data;
    },
};

export default bulkUploadService;
