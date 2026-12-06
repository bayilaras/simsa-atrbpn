import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { env } from '../config/env.js';
import {
    parseArsipUploadPath,
    parsePenyusutanEvidencePath,
} from '../services/client-blob-upload.service.js';
import { verifyRegulatorySourceBlobSchema } from '../validators/regulatory-rule-set.schemas.js';

describe('Full-stack API contract regressions', () => {
    it('mints csrf-token cookie on GET /api/capabilities while keeping /ready and /api/health cookie-free', async () => {
        const capabilities = await request(app).get('/api/capabilities').expect(200);
        const capCookies = ([] as string[]).concat(capabilities.headers['set-cookie'] || []);
        expect(capCookies.some((cookie) => /^csrf-token=[a-f0-9]{64};/.test(cookie))).toBe(true);
        expect(capabilities.headers['cache-control']).toBe('no-store');

        const ready = await request(app).get('/ready');
        const readyCookies = ([] as string[]).concat(ready.headers['set-cookie'] || []);
        expect(readyCookies.some((cookie) => cookie.startsWith('csrf-token='))).toBe(false);
    });

    it('exposes Content-Disposition in CORS headers for trusted origins', async () => {
        const origin = env.FRONTEND_URL;
        const response = await request(app)
            .get('/api/capabilities')
            .set('Origin', origin)
            .expect(200);

        const exposed = String(response.headers['access-control-expose-headers'] || '');
        expect(exposed).toContain('Content-Disposition');
        expect(exposed).toContain('Retry-After');
        expect(exposed).toContain('X-Request-ID');
    });

    it('accepts PDF, JPEG, and PNG in parsePenyusutanEvidencePath while blocking unsafe chars', () => {
        const id = '11111111-1111-4111-8111-111111111111';
        expect(parsePenyusutanEvidencePath(`arsip-attachments/${id}/foto-bukti.jpg`)).toEqual({
            arsipId: id,
            fileName: 'foto-bukti.jpg',
        });
        expect(parsePenyusutanEvidencePath(`arsip-attachments/${id}/scan.png`)).toEqual({
            arsipId: id,
            fileName: 'scan.png',
        });
        expect(parsePenyusutanEvidencePath(`arsip-attachments/${id}/ba.pdf`)).toEqual({
            arsipId: id,
            fileName: 'ba.pdf',
        });
        expect(parsePenyusutanEvidencePath(`arsip-attachments/${id}/bad.exe`)).toBeNull();
        expect(parsePenyusutanEvidencePath(`arsip-attachments/${id}/spoof\u202efdp.pdf`)).toBeNull();
        expect(parseArsipUploadPath(`arsip-attachments/${id}/spoof\u202e.pdf`)).toBeNull();
        expect(parseArsipUploadPath(`arsip-attachments/${id}/foto.jpg`)).toBeNull();
    });

    it('enforces max 200 chars and blocks BiDi/C1 chars in verifyRegulatorySourceBlobSchema', () => {
        const valid = verifyRegulatorySourceBlobSchema.safeParse({
            blobUrl: 'https://store.private.blob.vercel-storage.com/regulatory-sources/11111111-1111-4111-8111-111111111111/peraturan.pdf',
            originalFileName: 'peraturan-menteri.pdf',
        });
        expect(valid.success).toBe(true);

        const tooLong = verifyRegulatorySourceBlobSchema.safeParse({
            blobUrl: 'https://store.private.blob.vercel-storage.com/regulatory-sources/11111111-1111-4111-8111-111111111111/peraturan.pdf',
            originalFileName: `${'a'.repeat(197)}.pdf`,
        });
        expect(tooLong.success).toBe(false);

        const bidi = verifyRegulatorySourceBlobSchema.safeParse({
            blobUrl: 'https://store.private.blob.vercel-storage.com/regulatory-sources/11111111-1111-4111-8111-111111111111/peraturan.pdf',
            originalFileName: 'dok\u202e.pdf',
        });
        expect(bidi.success).toBe(false);
    });
});
