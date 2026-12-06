import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    navigate: vi.fn(),
    toast: vi.fn(),
    upload: vi.fn(),
    confirmBatch: vi.fn(),
    hookState: {
        batch: null,
        isResuming: false,
        isUploading: false,
        isProcessing: false,
        progress: null,
        error: null,
    },
}));

vi.mock('react-router-dom', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, useNavigate: () => mocks.navigate };
});
vi.mock('@/context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 'admin-1', role: 'admin_unit', unitKerjaId: 'sesditjen' } }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/hooks/useOCRUpload', () => ({
    useOCRUpload: () => {
        const [files, setFiles] = useState([]);
        return {
            ...mocks.hookState,
            files,
            addFiles: (incoming) => setFiles((prev) => [...prev, ...Array.from(incoming)]),
            removeFile: (idx) => setFiles((prev) => prev.filter((_, i) => i !== idx)),
            clearFiles: () => setFiles([]),
            upload: () => mocks.upload(files),
            confirmBatch: mocks.confirmBatch,
        };
    },
}));
vi.mock('@/hooks/use-required-unit-kerja-scope', () => ({
    useRequiredUnitKerjaScope: () => ({ unitKerjaId: 'sesditjen', needsSelection: false, unitList: [] }),
}));
vi.mock('@/components/RequiredUnitKerjaScope', () => ({ RequiredUnitKerjaScope: () => null }));

import BulkUpload from './BulkUpload';

describe('BulkUpload: pemilihan berkas, edit hasil OCR, dan konfirmasi batch', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.upload.mockResolvedValue(undefined);
        mocks.confirmBatch.mockResolvedValue({ createdCount: 1 });
        mocks.hookState = {
            batch: null,
            isResuming: false,
            isUploading: false,
            isProcessing: false,
            progress: null,
            error: null,
        };
    });

    afterEach(cleanup);

    it('memungkinkan memilih berkas PDF, menghapus satu berkas, dan memicu upload', async () => {
        const { container } = render(<MemoryRouter><BulkUpload /></MemoryRouter>);
        const input = container.querySelector('input[type="file"]');
        const pdfA = new File(['%PDF-1.7 A'], 'dokumen-a.pdf', { type: 'application/pdf' });
        const pdfB = new File(['%PDF-1.7 B'], 'dokumen-b.pdf', { type: 'application/pdf' });

        fireEvent.change(input, { target: { files: [pdfA, pdfB] } });
        expect(screen.getByText('File Terpilih (2)')).toBeVisible();
        expect(screen.getByText('dokumen-a.pdf')).toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: 'Hapus berkas dokumen-a.pdf' }));
        expect(screen.getByText('File Terpilih (1)')).toBeVisible();
        expect(screen.queryByText('dokumen-a.pdf')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Mulai unggah/i }));
        await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
        expect(mocks.upload.mock.calls[0][0]).toHaveLength(1);
        expect(mocks.upload.mock.calls[0][0][0].name).toBe('dokumen-b.pdf');
    });

    it('menyunting hasil ekstraksi OCR inline dan mengirimkan editedData saat Simpan Arsip', async () => {
        mocks.hookState.batch = {
            batchId: 'batch-1',
            items: [
                {
                    id: 'item-1',
                    fileName: 'sk-pertanahan.pdf',
                    status: 'completed',
                    metadata: { nomorSurat: 'SK-LAMA/2026', perihal: 'Perihal awal', tahun: 2026, jenisArsip: 'masuk' },
                },
            ],
        };
        mocks.hookState.progress = { total: 1, processed: 1, completed: 1, failed: 0 };

        render(<MemoryRouter><BulkUpload /></MemoryRouter>);
        expect(screen.getByText('Hasil Ekstraksi Data')).toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: /Edit Data/i }));
        fireEvent.change(screen.getByLabelText('Nomor Surat'), { target: { value: 'SK-REVISI/2026' } });
        fireEvent.change(screen.getByLabelText('Perihal / Uraian'), { target: { value: 'Perihal hasil koreksi petugas' } });
        fireEvent.click(screen.getByRole('button', { name: /Selesai Edit/i }));

        expect(screen.getByText('SK-REVISI/2026')).toBeVisible();
        expect(screen.getByText('Perihal hasil koreksi petugas')).toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: /Simpan 1 Arsip/i }));
        await waitFor(() => expect(mocks.confirmBatch).toHaveBeenCalledTimes(1));
        const confirmedItems = mocks.confirmBatch.mock.calls[0][0];
        expect(confirmedItems[0]).toMatchObject({
            itemId: 'item-1',
            nomorBerkas: 'SK-REVISI/2026',
            uraianBerkas: 'Perihal hasil koreksi petugas',
        });
    });
});
