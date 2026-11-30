import api from './api';
import { unduhEkspor } from '@/lib/unduh-ekspor';

function requireUnitKerjaId(unitKerjaId) {
    if (!unitKerjaId) throw new Error('Pilih unit kerja terlebih dahulu');
    return unitKerjaId;
}

function withUnit(endpoint, unitKerjaId) {
    return `${endpoint}?unitKerjaId=${encodeURIComponent(requireUnitKerjaId(unitKerjaId))}`;
}

export const distributionService = {
    /**
     * Get units that can receive distributions
     */
    async getDistributableUnits(excludeUnitId) {
        const params = excludeUnitId ? { excludeUnitId } : {};
        const response = await api.get('/api/distributions/units', params);
        return response.data;
    },

    /**
     * Get one page of the inbox (incoming distributions): `{ data, pagination }`
     */
    async getInbox(unitKerjaId, filters = {}) {
        requireUnitKerjaId(unitKerjaId);
        return api.get('/api/distributions/inbox', { unitKerjaId, ...filters });
    },

    /**
     * Get one page of the outbox (sent distributions): `{ data, pagination }`
     */
    async getOutbox(unitKerjaId, filters = {}) {
        requireUnitKerjaId(unitKerjaId);
        return api.get('/api/distributions/outbox', { unitKerjaId, ...filters });
    },

    /**
     * Unduh rekap disposisi satu kotak ('inbox' atau 'outbox') sebagai Excel
     * atau PDF. `filters` sama dengan penyaring daftarnya, tanpa page/limit:
     * berkas memuat seluruh hasil penyaring, bukan satu halaman.
     */
    async exportKotak(kotak, format, unitKerjaId, filters = {}) {
        requireUnitKerjaId(unitKerjaId);
        const nama = kotak === 'inbox' ? 'kotak-masuk' : 'kotak-keluar';
        return unduhEkspor(
            `/api/distributions/export/${encodeURIComponent(kotak)}/${encodeURIComponent(format)}`,
            { unitKerjaId, ...filters },
            `rekap-disposisi-${nama}.${format === 'excel' ? 'xlsx' : 'pdf'}`,
        );
    },

    /**
     * Get distribution statistics
     */
    async getStats(unitKerjaId) {
        requireUnitKerjaId(unitKerjaId);
        const response = await api.get('/api/distributions/stats', { unitKerjaId });
        return response.data;
    },

    /**
     * Get distribution by ID
     */
    async getById(id) {
        const response = await api.get(`/api/distributions/${encodeURIComponent(id)}`);
        return response.data;
    },

    /**
     * Get distribution history for a surat
     */
    async getHistoryBySurat(suratMasukId) {
        const response = await api.get(`/api/distributions/surat/${encodeURIComponent(suratMasukId)}`);
        return response.data;
    },

    /**
     * Create new distribution (send surat to target unit)
     */
    async distribute(data) {
        const response = await api.post('/api/distributions', data);
        return response.data;
    },

    /** Chip instruksi statis dan status jalur akses disposisi surat terkendali. */
    async getOpsi() {
        const response = await api.get('/api/distributions/opsi');
        return response.data;
    },

    /** Disposisi multi-direktorat dalam satu transaksi. */
    async distributeMany({ suratMasukId, sourceUnitId, targets, instruksi }) {
        const response = await api.post('/api/distributions', { suratMasukId, sourceUnitId, targets, instruction: instruksi || null });
        return response.data;
    },

    /**
     * Mark distribution as received
     */
    async receive(id, unitKerjaId) {
        const response = await api.put(withUnit(`/api/distributions/${encodeURIComponent(id)}/receive`, unitKerjaId));
        return response.data;
    },

    /**
     * Mark distribution as processed
     * Penyelesaian: { penyelesaianSuratKeluarId } atau { catatanPenyelesaian ≥10 }.
     */
    async process(id, unitKerjaId, penyelesaian) {
        const response = await api.put(withUnit(`/api/distributions/${encodeURIComponent(id)}/process`, unitKerjaId), penyelesaian);
        return response.data;
    },

    /**
     * Reject distribution (return to sender)
     */
    async reject(id, reason, unitKerjaId) {
        const response = await api.put(withUnit(`/api/distributions/${encodeURIComponent(id)}/reject`, unitKerjaId), { reason });
        return response.data;
    },

    async getKandidatPenyelesaian(id, unitKerjaId) {
        const response = await api.get(`/api/distributions/${encodeURIComponent(id)}/kandidat-penyelesaian`, { unitKerjaId });
        return response.data || [];
    },
};

export default distributionService;

