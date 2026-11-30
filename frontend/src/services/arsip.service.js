import api from './api';

export const arsipService = {
    // List arsip with pagination and filters
    async getAll({ unitKerjaId, jenisArsip, tahun, search, storageLocationId, page = 1, limit = 20 } = {}) {
        const response = await api.get('/api/arsip', {
            unitKerjaId,
            jenisSurat: jenisArsip,
            tahun,
            search,
            storageLocationId,
            page,
            limit,
        });
        return response;
    },

    // Search arsip (used by the arsip picker dialogs in Arsip Vital / Terjaga forms).
    // Returns the raw list response ({ success, data, pagination }).
    async search({ q, limit = 5, unitKerjaId } = {}) {
        const response = await api.get('/api/arsip', {
            search: q,
            limit,
            unitKerjaId,
        });
        return response;
    },

    // Get single arsip by ID
    async getById(id) {
        const response = await api.get(`/api/arsip/${encodeURIComponent(id)}`);
        return response.data;
    },

    // Get the append-only evidence trail for classification/JRA assignments.
    async getRuleHistory(id) {
        const response = await api.get(`/api/arsip/${encodeURIComponent(id)}/rule-history`);
        return response.data || [];
    },

    // Correct a legacy/pending rule assignment by appending a verified revision.
    // The backend resolves both IDs against the currently active rule sets.
    async reconcileRules(id, { klasifikasiItemId, jraItemId, reason }) {
        const response = await api.post(`/api/arsip/${encodeURIComponent(id)}/reconcile-rules`, {
            klasifikasiItemId,
            jraItemId,
            reason,
        });
        return {
            archive: response.data,
            snapshot: response.snapshot,
        };
    },

    // Get expiring archives
    async getExpiring({ unitKerjaId, daysAhead = 30 } = {}) {
        const response = await api.get('/api/arsip/expiring', { unitKerjaId, daysAhead });
        return response.data;
    },

    // Get statistics
    async getStats({ unitKerjaId, tahun } = {}) {
        const response = await api.get('/api/arsip/stats', { unitKerjaId, tahun });
        return response.data;
    },

    // Tambah Arsip tanpa surat sumber (POST /api/arsip/manual)
    async createManual(data) {
        const response = await api.post('/api/arsip/manual', data);
        return response.data;
    },

    // Koreksi metadata arsip: kirim hanya field yang berubah. Klasifikasi/JRA
    // dan field retensi ditolak server; gunakan reconcileRules.
    async update(id, data) {
        const response = await api.put(`/api/arsip/${encodeURIComponent(id)}`, data);
        return response.data;
    },

    // Delete arsip
    async delete(id) {
        await api.delete(`/api/arsip/${encodeURIComponent(id)}`);
    },
};

export default arsipService;
