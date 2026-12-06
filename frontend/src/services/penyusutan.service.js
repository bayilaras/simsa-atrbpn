import api from './api';
import { STORAGE_PROVIDER } from '../lib/cloud-provider-config';
import { uploadFileToBlob } from './blob-upload.service';

const BASE_URL = '/api/penyusutan';
const MULTIPART_FALLBACK_MAX_BYTES = 4 * 1024 * 1024;
const DIRECT_UPLOAD_FALLBACK_CODES = new Set(['UPLOAD_CONNECTION_FAILED', 'UPLOAD_BLOCKED_BY_POLICY', 'UPLOAD_SERVER_UNAVAILABLE']);

function requireUnitKerjaId(unitKerjaId) {
    const unit = typeof unitKerjaId === 'string' ? unitKerjaId.trim() : '';
    if (!unit) throw new Error('unitKerjaId wajib dipilih untuk mengelola penyusutan');
    return unit;
}

function scopedPath(path, unitKerjaId) {
    return `${path}?unitKerjaId=${encodeURIComponent(requireUnitKerjaId(unitKerjaId))}`;
}

export const penyusutanService = {
    // One page of penyusutan batches: `{ data, pagination }`
    async findAll(params = {}) {
        return api.get(BASE_URL, { ...params, unitKerjaId: requireUnitKerjaId(params.unitKerjaId) });
    },

    // Get batch detail with items
    async findById(id, unitKerjaId) {
        const response = await api.get(`${BASE_URL}/${encodeURIComponent(id)}`, { unitKerjaId: requireUnitKerjaId(unitKerjaId) });
        return response.data;
    },

    // Get disposal candidates
    async getCandidates(unitKerjaId, type) {
        const response = await api.get(`${BASE_URL}/candidates`, { unitKerjaId: requireUnitKerjaId(unitKerjaId), type });
        return response.data || [];
    },

    // Create new batch
    async create(batchData) {
        const response = await api.post(BASE_URL, {
            ...batchData,
            unitKerjaId: requireUnitKerjaId(batchData?.unitKerjaId),
        });
        return response.data;
    },

    // Advance workflow status
    async updateStatus(id, unitKerjaId, metadata = {}) {
        const response = await api.put(scopedPath(`${BASE_URL}/${encodeURIComponent(id)}/status`, unitKerjaId), metadata);
        return response.data;
    },

    async getExecutionOptions(id, unitKerjaId) {
        const response = await api.get(`${BASE_URL}/${encodeURIComponent(id)}/execution-options`, { unitKerjaId: requireUnitKerjaId(unitKerjaId) });
        return response.data;
    },

    async uploadExecutionEvidenceFromBlob(id, unitKerjaId, arsipId, blobUrl, fileName) {
        return api.post(
            scopedPath(`${BASE_URL}/${encodeURIComponent(id)}/evidence-blob`, unitKerjaId),
            { arsipId, blobUrl, fileName },
            { timeoutMs: 120_000 },
        );
    },

    async uploadExecutionEvidence(id, unitKerjaId, arsipId, file) {
        if (STORAGE_PROVIDER === 'vercel-blob') {
            try {
                const blob = await uploadFileToBlob(file, {
                    purpose: 'penyusutan-evidence',
                    penyusutanId: id,
                    arsipId,
                });
                return await this.uploadExecutionEvidenceFromBlob(id, unitKerjaId, arsipId, blob.url, file.name);
            } catch (directError) {
                const canFallback = file?.size <= MULTIPART_FALLBACK_MAX_BYTES
                    && DIRECT_UPLOAD_FALLBACK_CODES.has(directError?.code);
                if (!canFallback) throw directError;
            }
        }
        const body = new FormData();
        body.append('arsipId', arsipId);
        body.append('file', file);
        return api.post(scopedPath(`${BASE_URL}/${encodeURIComponent(id)}/evidence`, unitKerjaId), body);
    },

    async recoverInactiveTransfer(id, unitKerjaId, reason) {
        const response = await api.post(scopedPath(`${BASE_URL}/${encodeURIComponent(id)}/recover-transfer`, unitKerjaId), { reason });
        return response.data;
    },

    // Add items to batch
    async addItems(id, unitKerjaId, arsipIds) {
        return api.post(scopedPath(`${BASE_URL}/${encodeURIComponent(id)}/items`, unitKerjaId), { arsipIds });
    },

    // Remove items from batch
    async removeItems(id, unitKerjaId, arsipIds) {
        return api.delete(scopedPath(`${BASE_URL}/${encodeURIComponent(id)}/items`, unitKerjaId), { arsipIds });
    },

    // Delete draft batch
    async deleteBatch(id, unitKerjaId) {
        return api.delete(scopedPath(`${BASE_URL}/${encodeURIComponent(id)}`, unitKerjaId));
    },

    // Fetch through the authenticated transport so these private endpoints get
    // the same session, timeout, and error handling as other API calls.
    getPrintDocument(type, params = {}) {
        const scopedParams = {
            ...params,
            unitKerjaId: requireUnitKerjaId(params.unitKerjaId),
        };
        const searchParams = new URLSearchParams();
        Object.entries(scopedParams).forEach(([key, value]) => {
            if (value != null) searchParams.set(key, String(value));
        });
        switch (type) {
            case 'daftar-arsip-aktif':
            case 'daftar-arsip-inaktif':
                return api.get(`${BASE_URL}/print/${encodeURIComponent(type)}`, Object.fromEntries(searchParams), { responseType: 'blob' });
            default:
                throw new Error('Jenis cetakan penyusutan tidak didukung.');
        }
    },

    getBatchPrintDocument(batchId, type, unitKerjaId) {
        const unit = requireUnitKerjaId(unitKerjaId);
        switch (type) {
            case 'usul-musnah':
            case 'usul-pindah':
            case 'usul-serah':
            case 'berita-acara':
            case 'berita-acara-pemindahan':
            case 'berita-acara-pemusnahan':
            case 'berita-acara-alih-media':
            case 'berita-acara-penyerahan':
                return api.get(`${BASE_URL}/${encodeURIComponent(batchId)}/print/${encodeURIComponent(type)}`, { unitKerjaId: unit }, { responseType: 'blob' });
            default:
                throw new Error('Jenis cetakan penyusutan tidak didukung.');
        }
    },
};

