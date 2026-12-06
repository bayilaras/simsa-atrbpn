import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

function jsonResponse(status, body = {}, headersInit = {}) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers(headersInit),
        json: vi.fn().mockResolvedValue(body),
        text: vi.fn().mockResolvedValue(typeof body === 'string' ? body : JSON.stringify(body)),
    };
}

describe('ApiClient error matrix, 204, text response & query filtering', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('menerjemahkan 429 Too Many Requests dengan header Retry-After ke pesan Indonesia', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
            jsonResponse(429, { message: 'Too many requests, please try again later.' }, { 'Retry-After': '45' }),
        ));

        await expect(api.get('/api/surat-masuk')).rejects.toMatchObject({
            status: 429,
            message: 'Terlalu banyak permintaan. Coba lagi setelah 45 detik.',
        });
    });

    it('menggunakan body.retryAfterSeconds pada 429 dan mempertahankan pesan Indonesia khusus server', async () => {
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(jsonResponse(429, { message: 'Too many requests', retryAfterSeconds: 30 }))
            .mockResolvedValueOnce(jsonResponse(429, { message: 'Batas ekspor tercapai, coba 2 menit lagi.' })));

        await expect(api.get('/api/surat-masuk')).rejects.toMatchObject({
            status: 429,
            message: 'Terlalu banyak permintaan. Coba lagi setelah 30 detik.',
        });

        await expect(api.get('/api/export/surat-masuk/excel')).rejects.toMatchObject({
            status: 429,
            message: 'Batas ekspor tercapai, coba 2 menit lagi.',
        });
    });

    it('mengembalikan pesan fallback Indonesia untuk 500+, 409, dan 413 saat body kosong', async () => {
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(jsonResponse(500, {}))
            .mockResolvedValueOnce(jsonResponse(502, { message: 'Layanan sementara sibuk.' }))
            .mockResolvedValueOnce(jsonResponse(409, {}))
            .mockResolvedValueOnce(jsonResponse(413, {})));

        await expect(api.get('/api/test-500')).rejects.toMatchObject({
            status: 500,
            message: 'Terjadi kesalahan pada server. Silakan coba lagi nanti.',
        });
        await expect(api.get('/api/test-502')).rejects.toMatchObject({
            status: 502,
            message: 'Layanan sementara sibuk.',
        });
        await expect(api.get('/api/test-409')).rejects.toMatchObject({
            status: 409,
            message: expect.stringMatching(/konflik|sudah|berubah/i),
        });
        await expect(api.get('/api/test-413')).rejects.toMatchObject({
            status: 413,
            message: expect.stringMatching(/besar|ukuran|batas/i),
        });
    });

    it('mengembalikan null pada 204 No Content tanpa memanggil response.json()', async () => {
        const res = jsonResponse(204);
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res));

        await expect(api.get('/api/empty')).resolves.toBeNull();
        expect(res.json).not.toHaveBeenCalled();
    });

    it('mendukung responseType text dan membuang parameter query kosong/null/undefined', async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, 'hasil-teks-polos'));
        vi.stubGlobal('fetch', fetchMock);

        const result = await api.get(
            '/api/search',
            { q: 'tanah', empty: '', nil: null, undef: undefined, page: 2 },
            { responseType: 'text' },
        );

        expect(result).toBe('hasil-teks-polos');
        const requestedUrl = String(fetchMock.mock.calls[0][0]);
        expect(requestedUrl).toContain('q=tanah');
        expect(requestedUrl).toContain('page=2');
        expect(requestedUrl).not.toContain('empty=');
        expect(requestedUrl).not.toContain('nil=');
        expect(requestedUrl).not.toContain('undef=');
    });
});
