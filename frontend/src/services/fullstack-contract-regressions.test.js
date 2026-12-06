import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from './api';
import { pesanGalat } from '../lib/pesan-galat';
import { namaBerkasUnduhan } from '../lib/unduh-ekspor';
import { executionEvidenceUploadError, archiveUploadError } from '../lib/archive-upload';
import { getOCRRetryDelayMs } from '../hooks/useOCRUpload';
import { runResumableImport } from '../lib/resumable-import';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('Full-stack frontend contract regressions', () => {
    it('propagates body.code and retryAfterSeconds in ApiClient and preserves domain 429 message', async () => {
        const client = new ApiClient('https://example.test');
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 429,
            headers: new Headers(),
            json: async () => ({
                success: false,
                code: 'RATE_LIMITED',
                message: 'Terlalu banyak permintaan export. Coba lagi setelah 42 detik.',
                retryAfterSeconds: 42,
            }),
        }));

        await expect(client.get('/api/export/arsip/pdf')).rejects.toMatchObject({
            status: 429,
            code: 'RATE_LIMITED',
            retryAfterSeconds: 42,
            message: 'Terlalu banyak permintaan export. Coba lagi setelah 42 detik.',
        });
    });

    it('localizes generic English express-rate-limit 429 messages using Retry-After', async () => {
        const client = new ApiClient('https://example.test');
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 429,
            headers: new Headers({ 'Retry-After': '60' }),
            json: async () => ({
                error: 'Too Many Requests',
                message: 'Too many requests from this IP, please try again after 15 minutes',
            }),
        }));

        await expect(client.get('/api/export/arsip/pdf')).rejects.toMatchObject({
            status: 429,
            retryAfterSeconds: 60,
            message: 'Terlalu banyak permintaan. Coba lagi setelah 60 detik.',
        });
    });

    it('extracts message from { errors: [...] } payloads in ApiClient and pesanGalat', async () => {
        const client = new ApiClient('https://example.test');
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 400,
            headers: new Headers(),
            json: async () => ({
                success: false,
                errors: ['File A rusak', 'File B melebihi 10 MiB'],
            }),
        }));

        await expect(client.get('/api/test')).rejects.toMatchObject({
            status: 400,
            message: 'File A rusak; File B melebihi 10 MiB',
        });

        expect(pesanGalat({ data: { errors: ['Baris 1 gagal', { message: 'Baris 2 gagal' }] } }, 'Cadangan'))
            .toBe('Baris 1 gagal; Baris 2 gagal');
    });

    it('decodes RFC 8187 filename*=UTF-8 in namaBerkasUnduhan before falling back to filename', () => {
        expect(namaBerkasUnduhan(
            'attachment; filename="fallback.pdf"; filename*=UTF-8\'\'Laporan%20Kearsipan%202026.pdf',
            'default.pdf',
        )).toBe('Laporan Kearsipan 2026.pdf');

        expect(namaBerkasUnduhan('attachment; filename="surat-masuk.xlsx"', 'default.xlsx'))
            .toBe('surat-masuk.xlsx');
    });

    it('validates execution evidence PDF/JPEG/PNG and rejects >200 char or BiDi filenames', () => {
        expect(executionEvidenceUploadError({ name: 'bukti.jpg', type: 'image/jpeg', size: 1024 })).toBeNull();
        expect(executionEvidenceUploadError({ name: 'bukti.png', type: 'image/png', size: 2048 })).toBeNull();
        expect(executionEvidenceUploadError({ name: 'bukti.pdf', type: 'application/pdf', size: 4096 })).toBeNull();
        expect(executionEvidenceUploadError({ name: 'bukti.exe', type: 'application/octet-stream', size: 512 })).toBeTruthy();
        expect(archiveUploadError({ name: `${'a'.repeat(197)}.pdf`, type: 'application/pdf', size: 1024 })).toBeTruthy();
        expect(archiveUploadError({ name: 'surat\u202e.pdf', type: 'application/pdf', size: 1024 })).toBeTruthy();
    });

    it('falls back to retryAfterSeconds in getOCRRetryDelayMs when Retry-After header is absent', () => {
        expect(getOCRRetryDelayMs({ retryAfterSeconds: 7 })).toBe(7000);
        expect(getOCRRetryDelayMs({ data: { retryAfterSeconds: 12 } })).toBe(12000);
    });

    it('aborts 429 wait promptly in runResumableImport when stop is requested', async () => {
        vi.useFakeTimers();
        let stopped = false;
        const sendPart = vi.fn()
            .mockResolvedValueOnce({ nextRow: 10, prefixHash: 'abc' })
            .mockRejectedValueOnce({ status: 429, data: { retryAfterSeconds: 60 } });

        const promise = runResumableImport({
            sendPart,
            onPart: vi.fn(),
            shouldStop: () => stopped,
            isCurrent: () => true,
        });

        await vi.advanceTimersByTimeAsync(100);
        stopped = true;
        await vi.advanceTimersByTimeAsync(300);

        await expect(promise).resolves.toEqual({ stoppedAt: 10 });
    });
});
