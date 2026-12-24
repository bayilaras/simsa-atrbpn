import api from './api';

const BASE_URL = '/api/dosir';

const dosirService = {
    /**
     * Get all dosir with filters
     */
    async getAll(params = {}) {
        const response = await api.get(BASE_URL, params);
        return response.data;
    },

    /**
     * Get dosir statistics
     */
    async getStats(unitKerjaId) {
        const response = await api.get(`${BASE_URL}/stats`, { unitKerjaId });
        return response.data;
    },

    /**
     * Generate next kode
     */
    async generateKode(unitKerjaId) {
        const response = await api.get(`${BASE_URL}/generate-kode`, { unitKerjaId });
        return response.data;
    },

    /**
     * Get single dosir with linked surat
     */
    async getById(id) {
        const response = await api.get(`${BASE_URL}/${encodeURIComponent(id)}`);
        return response.data;
    },

    /**
     * Get chronological timeline
     */
    async getTimeline(id) {
        const response = await api.get(`${BASE_URL}/${encodeURIComponent(id)}/timeline`);
        return response.data;
    },

    /**
     * Create new dosir
     */
    async create(data, unitKerjaId) {
        const unitQuery = unitKerjaId
            ? `?unitKerjaId=${encodeURIComponent(unitKerjaId)}`
            : '';
        const payload = { ...data };
        if (payload.tanggalMulai === '') delete payload.tanggalMulai;
        const response = await api.post(`${BASE_URL}${unitQuery}`, payload);
        return response.data;
    },

    /**
     * Update dosir
     */
    async update(id, data) {
        const payload = { ...data };
        for (const field of ['tanggalMulai', 'tanggalSelesai']) {
            if (payload[field] === '') payload[field] = null;
        }
        const response = await api.put(`${BASE_URL}/${encodeURIComponent(id)}`, payload);
        return response.data;
    },

    /**
     * Delete dosir
     */
    async delete(id) {
        const response = await api.delete(`${BASE_URL}/${encodeURIComponent(id)}`);
        return response.data;
    },

    /**
     * Add surat to dosir
     */
    async addSurat(dosirId, type, suratId, notes = '') {
        const response = await api.post(`${BASE_URL}/${encodeURIComponent(dosirId)}/surat`, {
            type,
            suratId,
            notes,
        });
        return response.data;
    },

    /**
     * Remove surat from dosir
     */
    async removeSurat(dosirId, type, suratId) {
        const response = await api.delete(`${BASE_URL}/${encodeURIComponent(dosirId)}/surat/${encodeURIComponent(type)}/${encodeURIComponent(suratId)}`);
        return response.data;
    },

    /**
     * Alur surat yang tertaut ke dosir. Baris yang tidak boleh dibaca
     * datang tersamar: { masked: true, label, addedAt }.
     */
    async listRangkaian(dosirId) {
        const response = await api.get(`${BASE_URL}/${encodeURIComponent(dosirId)}/rangkaian`);
        return response.data;
    },

    async addRangkaian(dosirId, rangkaianId, notes = '') {
        const response = await api.post(`${BASE_URL}/${encodeURIComponent(dosirId)}/rangkaian`, { rangkaianId, notes });
        return response.data;
    },

    async removeRangkaian(dosirId, rangkaianId) {
        const response = await api.delete(`${BASE_URL}/${encodeURIComponent(dosirId)}/rangkaian/${encodeURIComponent(rangkaianId)}`);
        return response.data;
    },

    /**
     * Berkas arsip yang tertaut ke dosir. Baris yang tidak boleh dibaca
     * datang tersamar: { masked: true, label, addedAt }.
     */
    async listArsip(dosirId) {
        const response = await api.get(`${BASE_URL}/${encodeURIComponent(dosirId)}/arsip`);
        return response.data;
    },

    async addArsip(dosirId, arsipId, notes = '') {
        const response = await api.post(`${BASE_URL}/${encodeURIComponent(dosirId)}/arsip`, { arsipId, notes });
        return response.data;
    },

    async removeArsip(dosirId, arsipId) {
        const response = await api.delete(`${BASE_URL}/${encodeURIComponent(dosirId)}/arsip/${encodeURIComponent(arsipId)}`);
        return response.data;
    },
};

export default dosirService;
