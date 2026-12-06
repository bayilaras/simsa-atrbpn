import request from 'supertest';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import app, { globalErrorHandler } from '../app.js';
import {
    getPublicAppMetadata,
    loadAppProfile,
    validateAppProfileEnvironment,
} from '../config/app-profile.js';
import { env } from '../config/env.js';
import {
    assertValidSrikandiEnvironment,
    buildSrikandiConfig,
    srikandiConfig,
} from '../config/srikandi.js';
import {
    GoneError,
    PayloadTooLargeError,
    ServiceUnavailableError,
} from '../utils/errors.js';

describe('backend application profile', () => {
    it('defaults to the lightweight internal profile', () => {
        expect(loadAppProfile({})).toBe('internal');
    });

    it('rejects unknown profiles instead of silently changing deployment behavior', () => {
        expect(() => loadAppProfile({ APP_PROFILE: 'public' })).toThrow(
            /APP_PROFILE must be one of: internal, integrated/,
        );
    });

    it('keeps SRIKANDI disabled and non-blocking for the internal profile', () => {
        const source = {
            APP_PROFILE: 'internal',
            SRIKANDI_ENABLED: 'false',
            // These unused settings must not turn a disabled integration into
            // an internal-profile startup dependency.
            SRIKANDI_TIMEOUT_MS: 'not-a-number',
            SRIKANDI_BASE_URL: 'not-a-url',
        };

        expect(buildSrikandiConfig(source).enabled).toBe(false);
        expect(() => validateAppProfileEnvironment('internal', source)).not.toThrow();
        expect(() => assertValidSrikandiEnvironment(source)).not.toThrow();
    });

    it('forbids accidental external delivery from the internal profile', () => {
        expect(() => validateAppProfileEnvironment('internal', {
            APP_PROFILE: 'internal',
            SRIKANDI_ENABLED: 'true',
        })).toThrow(/requires APP_PROFILE=integrated/);
    });

    it('keeps external integration optional in the integrated profile', () => {
        const source = {
            APP_PROFILE: 'integrated',
            SRIKANDI_ENABLED: 'false',
        };

        expect(() => validateAppProfileEnvironment('integrated', source)).not.toThrow();
        expect(() => assertValidSrikandiEnvironment(source)).not.toThrow();
    });

    it('permits enabled SRIKANDI only in the integrated profile with a complete contract', () => {
        const source = {
            APP_PROFILE: 'integrated',
            SRIKANDI_ENABLED: 'true',
            SRIKANDI_BASE_URL: 'https://srikandi.example.go.id',
            SRIKANDI_SYNC_PATH: '/official/v1/archive-events',
            SRIKANDI_API_TOKEN: 'unit-test-token',
            SRIKANDI_CONTRACT_VERSION: 'official-v1',
            SRIKANDI_ACK_FIELD: 'meta.ack',
            SRIKANDI_ACK_VALUE: 'ACCEPTED',
            SRIKANDI_REMOTE_ID_FIELD: 'data.id',
        };

        expect(() => validateAppProfileEnvironment('integrated', source)).not.toThrow();
        expect(() => assertValidSrikandiEnvironment(source)).not.toThrow();
    });

    it('publishes only bounded, non-secret profile metadata', () => {
        const metadata = getPublicAppMetadata('integrated', true);

        expect(metadata).toEqual({
            profile: 'integrated',
            externalIntegrations: { srikandi: { enabled: true } },
        });
        const serialized = JSON.stringify(metadata).toLowerCase();
        for (const forbidden of [
            'token',
            'credential',
            'baseurl',
            'endpoint',
            'validationerror',
            'database',
            'scanner',
        ]) {
            expect(serialized).not.toContain(forbidden);
        }
    });

    it('returns sanitized metadata from the dependency-independent liveness endpoint', async () => {
        const response = await request(app).get('/health').expect(200);

        expect(response.body.application).toEqual(
            getPublicAppMetadata(env.APP_PROFILE, srikandiConfig.enabled),
        );
        expect(Object.keys(response.body.application).sort()).toEqual([
            'externalIntegrations',
            'profile',
        ]);
    });

    it('lets Express authorize an alternate configured origin and expose retry and request references', async () => {
        const previousAdditionalOrigins = env.ADDITIONAL_TRUSTED_ORIGINS;
        const alternateOrigin = 'https://staging.simsa.example.go.id';
        env.ADDITIONAL_TRUSTED_ORIGINS = alternateOrigin;
        try {
            const response = await request(app)
                .get('/health')
                .set('Origin', alternateOrigin)
                .expect(200);

            expect(response.headers['access-control-allow-origin']).toBe(alternateOrigin);
            expect(response.headers['access-control-allow-credentials']).toBe('true');
            expect(response.headers['access-control-expose-headers'].split(',')).toEqual(['Retry-After', 'X-Request-ID', 'Content-Disposition']);
        } finally {
            env.ADDITIONAL_TRUSTED_ORIGINS = previousAdditionalOrigins;
        }
    });

    it('rejects an untrusted CORS preflight as forbidden without an allow-origin header', async () => {
        const response = await request(app)
            .options('/api/health')
            .set('Origin', 'https://untrusted.example')
            .set('Access-Control-Request-Method', 'GET')
            .expect(403);

        expect(response.headers['access-control-allow-origin']).toBeUndefined();
        expect(response.body).toEqual(expect.objectContaining({
            success: false,
            error: 'ForbiddenError',
        }));
    });

    it('allows the CSRF header but not the retired App Check header in a trusted CORS preflight', async () => {
        const previousAdditionalOrigins = env.ADDITIONAL_TRUSTED_ORIGINS;
        const alternateOrigin = 'https://alternate.simsa.example.go.id';
        env.ADDITIONAL_TRUSTED_ORIGINS = alternateOrigin;
        try {
            const response = await request(app)
                .options('/api/health')
                .set('Origin', alternateOrigin)
                .set('Access-Control-Request-Method', 'GET')
                .set('Access-Control-Request-Headers', 'X-CSRF-Token')
                .expect(204);

            expect(response.headers['access-control-allow-headers'])
                .toContain('X-CSRF-Token');
            expect(response.headers['access-control-allow-headers'])
                .not.toContain('X-Firebase-AppCheck');
        } finally {
            env.ADDITIONAL_TRUSTED_ORIGINS = previousAdditionalOrigins;
        }
    });

    it('keeps Vercel routing free of a second static CORS authority', () => {
        const vercelConfig = JSON.parse(readFileSync(
            new URL('../../vercel.json', import.meta.url),
            'utf8',
        ));

        // Static headers exist only for the landing page served from public/
        // before the rewrite (Helmet never sees it); API routes get theirs
        // from Express, and no static rule may carry CORS headers.
        const rules = vercelConfig.headers as Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
        expect(rules.map(rule => rule.source)).toEqual(['/', '/index.html']);
        for (const rule of rules) {
            const headers = Object.fromEntries(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]));
            expect(Object.keys(headers).some(key => key.startsWith('access-control-'))).toBe(false);
            expect(headers['content-security-policy']).toMatch(/^default-src 'none';/);
            expect(headers['x-frame-options']).toBe('DENY');
            expect(headers['x-content-type-options']).toBe('nosniff');
            expect(headers['referrer-policy']).toBe('no-referrer');
        }
    });

    it('keeps every API response out of the browser HTTP cache', async () => {
        const responses = await Promise.all([
            request(app).get('/api/surat-masuk'),
            request(app).get('/api/arsip/00000000-0000-4000-8000-000000000001'),
        ]);
        for (const response of responses) {
            expect(response.headers['cache-control']).toBe('private, no-store, max-age=0');
            expect(response.headers.pragma).toBe('no-cache');
        }
        // A route with its own header keeps it; every policy in use is no-store.
        const capabilities = await request(app).get('/api/capabilities').expect(200);
        expect(capabilities.headers['cache-control']).toBe('no-store');
    });

    it('asks the browser to drop cached responses on sign-out', async () => {
        const response = await request(app).post('/api/auth/sign-out');
        expect(response.headers['clear-site-data']).toBe('"cache"');
        expect(response.headers['cache-control']).toMatch(/no-store/);
    });

    // A double-submit pair a non-browser client can always send; it passes CSRF, not authentication.
    const TOKEN_CSRF = 'a'.repeat(64);
    const denganCsrf = (req: request.Test) => req.set('Cookie', `csrf-token=${TOKEN_CSRF}`).set('X-CSRF-Token', TOKEN_CSRF);

    it('preserves malformed JSON as a client error and returns a traceable request ID', async () => {
        const response = await denganCsrf(request(app).post('/api/surat-masuk'))
            .set('Content-Type', 'application/json').send('{"password":"secret-input",').expect(400);
        expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
        expect(response.body.requestId).toBe(response.headers['x-request-id']);
        expect(JSON.stringify(response.body)).not.toContain('secret-input');
    });

    it('refuses a state-changing request without CSRF before reading its body', async () => {
        // Malformed JSON would answer 400 if the body were parsed first.
        const response = await request(app).post('/api/surat-masuk')
            .set('Content-Type', 'application/json').send('{"password":"secret-input",').expect(403);
        expect(response.body.error).toBe('CSRF Validation Failed');
    });

    it('counts a request against the general rate limit before its body is parsed', async () => {
        const response = await denganCsrf(request(app).post('/api/surat-masuk'))
            .set('Content-Type', 'application/json').send('{"rusak":').expect(400);
        expect(response.headers['ratelimit-limit']).toBeDefined();
    });

    it('answers deeply nested JSON with 400 instead of overflowing the sanitizer', async () => {
        const dalam = `${'['.repeat(5_000)}"x"${']'.repeat(5_000)}`;
        const response = await denganCsrf(request(app).post('/api/surat-masuk'))
            .set('Content-Type', 'application/json').send(`{"isi":${dalam}}`).expect(400);
        expect(response.body).toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
    });

    it('answers a sign-in body in an unsupported charset with 415', async () => {
        const response = await request(app).post('/api/auth/sign-in/email')
            .set('Content-Type', 'application/json; charset=x-tidak-dikenal').send('{"email":"a@x.test"}').expect(415);
        expect(response.body).toMatchObject({ success: false, code: 'UNSUPPORTED_MEDIA_TYPE' });
    });

    it('returns 413 for the body parser size limit without echoing its input', () => {
        const response = { locals: { requestId: 'server-id' }, status: vi.fn().mockReturnThis(), json: vi.fn() };
        globalErrorHandler(Object.assign(new Error('secret-input'), { type: 'entity.too.large', status: 413 }),
            { path: '/api/surat-masuk', method: 'POST' } as any, response as any, vi.fn());
        expect(response.status).toHaveBeenCalledWith(413);
        expect(JSON.stringify(response.json.mock.calls)).not.toContain('secret-input');
    });

    it.each([
        ['charset.unsupported', 415],
        ['encoding.unsupported', 415],
        ['request.aborted', 400],
        ['request.size.invalid', 400],
    ])('returns the body parser error %s as a client error without echoing its input', (type, status) => {
        const response = { locals: { requestId: 'server-id' }, status: vi.fn().mockReturnThis(), json: vi.fn() };
        globalErrorHandler(Object.assign(new Error('secret-input'), { type, status }),
            { path: '/api/auth/sign-in/email', method: 'POST' } as any, response as any, vi.fn());
        expect(response.status).toHaveBeenCalledWith(status);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, requestId: 'server-id' }));
        expect(JSON.stringify(response.json.mock.calls)).not.toContain('secret-input');
    });

    it('keeps unexpected exception details private even in development', () => {
        const previous = env.NODE_ENV;
        env.NODE_ENV = 'development';
        try {
            const response = { locals: { requestId: 'reference-id' }, status: vi.fn().mockReturnThis(), json: vi.fn() };
            globalErrorHandler(new Error('postgresql://user:secret@host/db'),
                { path: '/api/arsip/private-record', method: 'GET' } as any, response as any, vi.fn());
            expect(response.status).toHaveBeenCalledWith(500);
            expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'reference-id' }));
            expect(JSON.stringify(response.json.mock.calls)).not.toMatch(/secret|postgresql|stack/);
        } finally { env.NODE_ENV = previous; }
    });

    it('delegates errors after streaming starts without attempting a second response', () => {
        const error = new Error('stream failed');
        const response = { headersSent: true, status: vi.fn(), json: vi.fn() };
        const next = vi.fn();
        globalErrorHandler(error, {} as any, response as any, next);
        expect(next).toHaveBeenCalledWith(error);
        expect(response.status).not.toHaveBeenCalled();
        expect(response.json).not.toHaveBeenCalled();
    });

    it.each([
        [new GoneError('gone'), 410, 'gone'],
        [new PayloadTooLargeError('large'), 413, 'large'],
        [new ServiceUnavailableError('SYNTHETIC_PROVIDER_SECRET'), 503, 'Layanan sementara tidak tersedia. Silakan coba lagi.'],
    ])('preserves attachment preflight status %s without exposing provider failures', (error, statusCode, publicMessage) => {
        const response = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn(),
        };

        globalErrorHandler(
            error,
            { path: '/api/surat-masuk', method: 'POST' } as any,
            response as any,
            vi.fn(),
        );

        expect(response.status).toHaveBeenCalledWith(statusCode);
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
            success: false,
            message: publicMessage,
        }));
        expect(JSON.stringify(response.json.mock.calls)).not.toContain('SYNTHETIC_PROVIDER_SECRET');
    });
});
