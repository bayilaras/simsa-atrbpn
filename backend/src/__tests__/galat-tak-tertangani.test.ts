import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { globalErrorHandler } from '../app.js';
import { logger, loggerPrivacyOptions } from '../utils/logger.js';

// A 500 reported by its requestId must lead to a cause: the safe error code,
// the route pattern and the source line, never the message, SQL or values.
const ID_REKAMAN = '30000000-0000-4000-8000-0000000000aa';
const galatBasisData = () => Object.assign(
    new Error('duplicate key value violates unique constraint; Key (nomor)=(rahasia-canary)'),
    { code: '23505', detail: 'detail-canary', query: 'SELECT secret_canary' },
);

function aplikasi(lempar: () => unknown) {
    const app = express();
    app.use((_req, res, next) => { res.locals.requestId = 'request-uji-1'; next(); });
    const router = express.Router();
    router.get('/:id', () => { throw lempar(); });
    app.use('/api/uji', router);
    app.use(globalErrorHandler);
    return app;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('global error handler log entry', () => {
    it('records the error code, route pattern and source line of an unexpected error', async () => {
        const catat = vi.spyOn(logger, 'error').mockImplementation(() => undefined as any);
        const galat = galatBasisData();
        const res = await request(aplikasi(() => galat)).get(`/api/uji/${ID_REKAMAN}?q=pencarian-canary`).expect(500);
        expect(res.body).toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'request-uji-1' });
        expect(JSON.stringify(res.body)).not.toContain('canary');

        const [isi, pesan] = catat.mock.calls[0] as [Record<string, unknown>, string];
        expect(pesan).toBe('Unhandled error');
        expect(isi).toMatchObject({
            event: 'http_unhandled_error',
            requestId: 'request-uji-1',
            err: galat,
            route: 'GET /api/uji/:id',
            source: expect.stringMatching(/^__tests__\/galat-tak-tertangani\.test\.ts:\d+$/),
        });
        const { err: _err, ...selainGalat } = isi;
        expect(JSON.stringify(selainGalat)).not.toMatch(/canary|30000000/);
    });

    it('writes only the safe classification of that error to the log output', () => {
        let keluaran = '';
        const tujuan = new Writable({ write(chunk, _encoding, done) { keluaran += chunk.toString(); done(); } });
        const log = pino(loggerPrivacyOptions, tujuan);
        const galat = Object.assign(new Error('Failed query: rahasia-canary'), { cause: galatBasisData() });
        log.error({ event: 'http_unhandled_error', err: galat, route: 'GET /api/uji/:id', source: 'services/uji.ts:12' }, 'Unhandled error');
        expect(keluaran).not.toContain('canary');
        expect(JSON.parse(keluaran)).toMatchObject({
            event: 'http_unhandled_error', err: { type: 'Error', code: '23505' }, route: 'GET /api/uji/:id', source: 'services/uji.ts:12',
        });
    });

    it.each([['57014'], ['55P03'], ['25P03']])('keeps the wait-limit code %s in the log', code => {
        let keluaran = '';
        const tujuan = new Writable({ write(chunk, _encoding, done) { keluaran += chunk.toString(); done(); } });
        pino(loggerPrivacyOptions, tujuan).error({ err: Object.assign(new Error('x'), { code }) }, 'Unhandled error');
        expect(JSON.parse(keluaran).err).toEqual({ type: 'Error', code });
    });

    it.each([
        ['/api/uji', 'GET /api/uji'],
        ['/api/uji/', 'GET /api/uji'],
        [`/api/uji/${ID_REKAMAN}/riwayat/`, 'GET /api/uji/:id/riwayat'],
    ])('names %s by its declared pattern %s', async (url, expected) => {
        const catat = vi.spyOn(logger, 'error').mockImplementation(() => undefined as any);
        const app = express();
        const router = express.Router();
        router.get('/', () => { throw new Error('x'); });
        router.get('/:id/riwayat', () => { throw new Error('x'); });
        app.use('/api/uji', router);
        app.use(globalErrorHandler);
        await request(app).get(url).expect(500);
        expect((catat.mock.calls[0] as [Record<string, unknown>])[0].route).toBe(expected);
    });

    it('omits the source of a thrown value that is not an error, and a route that never matched', async () => {
        const catat = vi.spyOn(logger, 'error').mockImplementation(() => undefined as any);
        const app = express();
        app.use((_req, _res, next) => next('teks-canary'));
        app.use(globalErrorHandler as any);
        await request(app).get('/api/tidak-ada').expect(500);
        const [isi] = catat.mock.calls[0] as [Record<string, unknown>];
        expect(isi).toMatchObject({ event: 'http_unhandled_error', route: 'GET' });
        expect(isi).not.toHaveProperty('source');
        expect(JSON.stringify(isi)).not.toContain('canary');
    });
});
