import express from 'express';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import router from '../routes/operations.routes.js';

const io = vi.hoisted(() => ({ kirim: vi.fn() }));
vi.mock('../services/readiness.service.js', () => ({ getReadiness: vi.fn() }));
vi.mock('../services/malware-scan-dispatch.service.js', () => ({ scheduleMalwareScanWake: vi.fn() }));
vi.mock('../services/operations-status.service.js', () => ({ getOperationsStatus: vi.fn() }));
vi.mock('../config/database.js', () => ({ pool: { totalCount: 0, idleCount: 0, waitingCount: 0 } }));
vi.mock('../services/client-blob-upload.service.js', () => ({ clientBlobUploadService: { cleanupExpired: vi.fn() } }));
vi.mock('../services/pengingat-tenggat.service.js', () => ({ kirimPengingatTenggat: io.kirim }));
// Session-authenticated routes after the bearer endpoints: reject without a session lookup.
vi.mock('../middlewares/auth.middleware.js', () => ({ authMiddleware: (_req: unknown, res: { status(code: number): { json(body: unknown): void } }) => res.status(401).json({}) }));
vi.mock('../middlewares/role.middleware.js', () => ({ roleMiddleware: () => (_req: unknown, _res: unknown, next: () => void) => next() }));

const secret = 'c'.repeat(48);
const app = express();
app.use('/api/operations', router);
const cron = () => request(app).get('/api/operations/deadline-digest').set('Authorization', `Bearer ${secret}`);
const terkirim = { status: 'sent', tanggal: '2026-12-23', penerima: 3, terkirim: 2, gagal: 0, tanpaTenggat: 1, belumDikirim: 0 };

describe('GET /api/operations/deadline-digest (Vercel Cron)', () => {
    beforeEach(() => {
        vi.stubEnv('CRON_SECRET', secret);
        vi.stubEnv('OPERATIONS_MONITOR_TOKEN', 'x'.repeat(64));
        io.kirim.mockReset().mockResolvedValue(terkirim);
    });
    afterEach(() => vi.unstubAllEnvs());

    it('accepts only the cron secret, never the monitor token, a missing secret or a POST', async () => {
        await request(app).get('/api/operations/deadline-digest').expect(401);
        await request(app).get('/api/operations/deadline-digest').set('Authorization', `Bearer ${'x'.repeat(64)}`).expect(401);
        // POST falls through to the session-authenticated routes.
        await request(app).post('/api/operations/deadline-digest').set('Authorization', `Bearer ${secret}`).expect(401);
        vi.stubEnv('CRON_SECRET', '');
        await request(app).get('/api/operations/deadline-digest').set('Authorization', 'Bearer ').expect(401);
        expect(io.kirim).not.toHaveBeenCalled();
    });

    it('reports counts only, without caching', async () => {
        const response = await cron().expect(200);
        expect(response.body).toEqual(terkirim);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(io.kirim).toHaveBeenCalledWith();
    });

    it.each(['disabled', 'not_configured', 'weekend', 'no_recipients', 'already_sent'])('answers 200 when nothing is sent (%s)', async (status) => {
        io.kirim.mockResolvedValue({ status });
        expect((await cron().expect(200)).body).toEqual({ status });
    });

    it('marks the run incomplete when a message was not delivered', async () => {
        const hasil = { ...terkirim, status: 'incomplete', terkirim: 1, gagal: 1 };
        io.kirim.mockResolvedValue(hasil);
        expect((await cron().expect(503)).body).toEqual(hasil);
    });

    it('hides a database or mail failure behind a fixed status', async () => {
        io.kirim.mockRejectedValue(new Error('private connection string'));
        expect((await cron().expect(503)).body).toEqual({ status: 'failed' });
    });

    it('is scheduled once a day, in the morning WIB, in the Vercel configuration', () => {
        const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
        const jadwal = (config.crons as Array<{ path: string; schedule: string }>)
            .filter(entri => entri.path === '/api/operations/deadline-digest')
            .map(entri => entri.schedule);
        // 00.30 UTC = 07.30 WIB. One fixed minute and hour: at most one run a day.
        expect(jadwal).toEqual(['30 0 * * *']);
    });
});
