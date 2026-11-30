import api from './api';
import { uploadArsipAttachment } from './arsip-attachment-upload.service';

const BASE_URL = '/api/arsip-terjaga';

export const arsipTerjagaService = {
    // List all arsip terjaga
    async findAll(params = {}) {
        return api.get(BASE_URL, params);
    },

    // Get single arsip terjaga
    async findById(id) {
        return api.get(`${BASE_URL}/${encodeURIComponent(id)}`);
    },

    // Get statistics
    async getStats(unitKerjaId) {
        return api.get(`${BASE_URL}/stats`, { unitKerjaId });
    },

    // Get items due for reporting
    async getDueForReporting(unitKerjaId, daysAhead = 30) {
        return api.get(`${BASE_URL}/due-reporting`, { unitKerjaId, daysAhead });
    },

    async printDaftar(unitKerjaId) {
        return api.get('/api/arsip-terjaga/print/daftar', { unitKerjaId }, { responseType: 'blob' })
    },

    // Generate ANRI report data
    async getLaporanANRI(unitKerjaId, tahun) {
        return api.get(`${BASE_URL}/laporan-anri`, { unitKerjaId, tahun });
    },

    // Create / designate
    async create(data) {
        return api.post(BASE_URL, data);
    },

    // Update
    async update(id, data) {
        return api.put(`${BASE_URL}/${encodeURIComponent(id)}`, data);
    },

    // Report to ANRI
    async markAsReported(id, nomorLaporan, tanggalPelaporan) {
        return api.put(`${BASE_URL}/${encodeURIComponent(id)}/report`, { nomorLaporan, tanggalPelaporan });
    },

    getReports(id) { return api.get(`${BASE_URL}/${encodeURIComponent(id)}/reports`); },
    createReport(id, data) { return api.post(`${BASE_URL}/${encodeURIComponent(id)}/reports`, data); },
    transitionReport(id, reportId, data) { return api.post(`${BASE_URL}/${encodeURIComponent(id)}/reports/${encodeURIComponent(reportId)}/transitions`, data); },
    uploadEvidence(arsipId, file) {
        return uploadArsipAttachment(arsipId, file);
    },
    downloadEvidence(attachmentId) {
        return api.get(`/api/files/attachment/${encodeURIComponent(attachmentId)}`, { download: 1 }, { responseType: 'blob' });
    },

    // Delete
    async delete(id) {
        return api.delete(`${BASE_URL}/${encodeURIComponent(id)}`);
    },
};
