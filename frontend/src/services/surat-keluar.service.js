import api from './api';
import { uploadFileToBlob } from './blob-upload.service';

export const suratKeluarService = {
    // List surat keluar with pagination and filters
    async getAll({ unitKerjaId, tahun, naskahDinas, search, persetujuan, tanggalDari, tanggalSampai, urutan, page = 1, limit = 20 } = {}) {
        const response = await api.get('/api/surat-keluar', {
            unitKerjaId,
            tahun,
            naskahDinas,
            search,
            persetujuan,
            tanggalDari,
            tanggalSampai,
            urutan,
            page,
            limit,
        });
        return response;
    },

    // Get single surat keluar by ID
    async getById(id) {
        const response = await api.get(`/api/surat-keluar/${encodeURIComponent(id)}`);
        return response.data;
    },

    // Get next number for new surat; noUrut is a No. Urut typed on the form, used by the preview
    async getNextNumber({ unitKerjaId, tahun, tanggalSurat, naskahDinas, noUrut } = {}) {
        const response = await api.get('/api/surat-keluar/next-number', {
            unitKerjaId,
            tahun,
            tanggalSurat,
            naskahDinas,
            noUrut,
        });
        return response.data;
    },

    // Get statistics
    async getStats({ unitKerjaId, tahun } = {}) {
        const response = await api.get('/api/surat-keluar/stats', { unitKerjaId, tahun });
        return response.data;
    },

    // Create new surat keluar (supports file upload via Vercel Blob)
    async create(data, file = null, { onProgress, signal, onUnggahSelesai } = {}) {
        // Upload file to Vercel Blob first if present
        let fileUrl = null;
        let fileOriginalName = null;

        if (file) {
            try {
                const blob = await uploadFileToBlob(file, { folder: 'surat-keluar', onProgress, signal });
                fileUrl = blob.url;
                fileOriginalName = file.name;
                // Dibatalkan tepat saat unggahan selesai: surat tidak disimpan.
                signal?.throwIfAborted();
                onUnggahSelesai?.();
            } catch (uploadError) {
                console.error('Blob upload failed:', uploadError);
                throw uploadError instanceof Error ? uploadError : new Error('Gagal mengunggah file. Silakan coba lagi.', { cause: uploadError });
            }
        }

        // Send as JSON (no file in request body)
        const payload = {
            ...data,
            ...(fileUrl && { filePath: fileUrl }),
            ...(fileOriginalName && { fileOriginalName }),
        };

        // Registering a file includes server-side streaming and hash checks.
        const response = await api.post('/api/surat-keluar', payload, ...(payload.filePath ? [{ timeoutMs: 60_000 }] : []));
        return response;
    },

    // Update surat keluar (supports file upload via Vercel Blob)
    async update(id, data, file = null, { onProgress, signal, onUnggahSelesai } = {}) {
        let fileUrl = null;
        let fileOriginalName = null;

        if (file) {
            try {
                const blob = await uploadFileToBlob(file, { folder: 'surat-keluar', onProgress, signal });
                fileUrl = blob.url;
                fileOriginalName = file.name;
                // Dibatalkan tepat saat unggahan selesai: surat tidak disimpan.
                signal?.throwIfAborted();
                onUnggahSelesai?.();
            } catch (uploadError) {
                console.error('Blob upload failed:', uploadError);
                throw uploadError instanceof Error ? uploadError : new Error('Gagal mengunggah file. Silakan coba lagi.', { cause: uploadError });
            }
        }

        const payload = {
            ...data,
            ...(fileUrl && { filePath: fileUrl }),
            ...(fileOriginalName && { fileOriginalName }),
        };

        const response = await api.put(`/api/surat-keluar/${encodeURIComponent(id)}`, payload, ...(payload.filePath ? [{ timeoutMs: 60_000 }] : []));
        return response.data;
    },

    // Delete surat keluar; alasan dicatat di audit dan tampil di daftar Surat Terhapus
    async delete(id, { alasan } = {}) {
        await api.delete(`/api/surat-keluar/${encodeURIComponent(id)}`, alasan ? { alasan } : undefined);
    },

    // Archive surat keluar (creates arsip record with full metadata)
    async archive(id, metadata = {}) {
        const response = await api.post(`/api/surat-keluar/${encodeURIComponent(id)}/archive-full`, metadata);
        return response.data;
    },
};

export default suratKeluarService;
