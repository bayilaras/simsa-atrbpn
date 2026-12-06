import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { hashCredentialPassword } from '../config/password-hashing.js';
import { bootRangkaianDatabase } from './helpers/rangkaian-pglite.js';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) },
}));
vi.mock('../config/rate-limits.js', async importOriginal => ({
    ...await importOriginal<typeof import('../config/rate-limits.js')>(),
    createRateLimiterStore: () => undefined,
}));

const ORIGIN = 'https://simsa.example.test';
const EVIL_ORIGIN = 'https://evil.example.test';
const PASSWORD = {
    unit: 'SyntheticUnitPass#2026!',
    updated: 'SyntheticNewPass#2026!Ok',
    toDeactivate: 'SyntheticDeactPass#2026!',
};
const USER = {
    unit: '10000000-0000-4000-8000-0000000008b1',
    toDeactivate: '10000000-0000-4000-8000-0000000008b2',
};

function extractCookies(setCookieHeader: string[] | string | undefined): string {
    const list = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
    return list.map((cookie) => cookie.split(';')[0]).join('; ');
}

function cookieValue(cookieHeader: string, name: string): string | null {
    const match = cookieHeader
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
    return match ? match.slice(name.length + 1) : null;
}

describe('Full-stack app.ts + Better Auth + CSRF + authMiddleware (PGlite nyata)', () => {
    let database: PGlite;
    let app: import('express').Express;
    let ipCounter = 30;

    async function signIn(email: string, password: string) {
        ipCounter += 1;
        return request(app)
            .post('/api/auth/sign-in/email')
            .set('Origin', ORIGIN)
            .set('x-simsa-client-ip', `203.0.113.${ipCounter}`)
            .send({ email, password });
    }

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        const unitHash = await hashCredentialPassword(PASSWORD.unit);
        const deactHash = await hashCredentialPassword(PASSWORD.toDeactivate);

        await database.query(`
            INSERT INTO unit_kerja (id, name)
            VALUES ('ditjen', 'Direktorat Jenderal')
            ON CONFLICT (id) DO NOTHING
        `);
        await database.query(
            `INSERT INTO users (id, email, name, role, unit_kerja_id, is_active, email_verified)
             VALUES
                ($1, 'unit-fullstack@example.test', 'Admin Fullstack', 'admin_unit', 'ditjen', true, true),
                ($2, 'deact-fullstack@example.test', 'Akun Akan Nonaktif', 'admin_unit', 'ditjen', true, true)`,
            [USER.unit, USER.toDeactivate],
        );
        await database.query(
            `INSERT INTO accounts (user_id, issuer, account_id, provider_id, password)
             VALUES
                ($1::uuid, 'local:credential', $1::text, 'credential', $3),
                ($2::uuid, 'local:credential', $2::text, 'credential', $4)`,
            [USER.unit, USER.toDeactivate, unitHash, deactHash],
        );

        holder.db = drizzle(database, { schema });

        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('APP_PROFILE', 'internal');
        vi.stubEnv('AUTH_PROVIDER', 'better-auth');
        vi.stubEnv('SIMSA_CLOUD_PLATFORM', 'local');
        vi.stubEnv('STORAGE_PROVIDER', 'vercel-blob');
        vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_synthetic_test_token_1234567890');
        vi.stubEnv('VERCEL_BLOB_CALLBACK_URL', ORIGIN);
        vi.stubEnv('BETTER_AUTH_URL', ORIGIN);
        vi.stubEnv('FRONTEND_URL', ORIGIN);
        vi.stubEnv('BETTER_AUTH_SECRET', 'synthetic-fullstack-secret-for-test-configuration');
        vi.stubEnv('GOOGLE_OAUTH_ENABLED', 'false');
        vi.resetModules();

        app = (await import('../app.js')).default;
    }, 90_000);

    afterAll(async () => {
        vi.unstubAllEnvs();
        holder.db = null;
        await database?.close();
    });

    it('memblokir permintaan auth POST dari Origin tidak tepercaya (guardOrigin)', async () => {
        const res = await request(app)
            .post('/api/auth/sign-in/email')
            .set('Origin', EVIL_ORIGIN)
            .send({ email: 'unit-fullstack@example.test', password: PASSWORD.unit });

        expect(res.status).toBe(403);
        expect(JSON.stringify(res.body)).toMatch(/Invalid origin|origin/i);
    });

    it('menolak parameter OAuth tambahan (scopes/additionalParams) pada /api/auth/sign-in/social (guardSocialRequestParams)', async () => {
        const withScopes = await request(app)
            .post('/api/auth/sign-in/social')
            .set('Origin', ORIGIN)
            .send({ provider: 'google', scopes: ['https://www.googleapis.com/auth/drive'] });
        expect(withScopes.status).toBe(400);
        expect(withScopes.body.message).toContain('Parameter OAuth tambahan tidak diizinkan');

        const withAdditional = await request(app)
            .post('/api/auth/sign-in/social')
            .set('Origin', ORIGIN)
            .send({ provider: 'google', additionalParams: { hd: 'evil.example' } });
        expect(withAdditional.status).toBe(400);
        expect(withAdditional.body.message).toContain('Parameter OAuth tambahan tidak diizinkan');
    });

    it('memblokir pengguna yang dinonaktifkan (isActive = false) dengan 403 meski masih memegang cookie sesi lama', async () => {
        const loginRes = await signIn('deact-fullstack@example.test', PASSWORD.toDeactivate);
        expect(loginRes.status).toBe(200);
        const sessionCookie = extractCookies(loginRes.headers['set-cookie']);
        expect(sessionCookie).not.toBe('');

        // Sebelum dinonaktifkan, endpoint terautentikasi berhasil.
        const okRes = await request(app)
            .get('/api/unit-kerja')
            .set('Cookie', sessionCookie);
        expect(okRes.status).toBe(200);

        // Nonaktifkan akun di DB tanpa menghapus baris sessions (simulasi soft-deactivate).
        await database.query(`UPDATE users SET is_active = false WHERE id = $1`, [USER.toDeactivate]);

        const blockedRes = await request(app)
            .get('/api/unit-kerja')
            .set('Cookie', sessionCookie);
        expect(blockedRes.status).toBe(403);
        expect(blockedRes.body).toMatchObject({
            error: 'Forbidden',
            message: expect.stringContaining('dinonaktifkan'),
        });
    });

    it('mencabut sesi perangkat lain saat /change-password dipanggil meski revokeOtherSessions=false (forceRevokeOtherSessionsOnPasswordChange)', async () => {
        const deviceA = await signIn('unit-fullstack@example.test', PASSWORD.unit);
        const deviceB = await signIn('unit-fullstack@example.test', PASSWORD.unit);
        expect(deviceA.status).toBe(200);
        expect(deviceB.status).toBe(200);

        const cookieA = extractCookies(deviceA.headers['set-cookie']);
        const cookieB = extractCookies(deviceB.headers['set-cookie']);

        // Pastikan perangkat B aktif sebelum ganti kata sandi.
        await request(app).get('/api/unit-kerja').set('Cookie', cookieB).expect(200);

        const changeRes = await request(app)
            .post('/api/auth/change-password')
            .set('Origin', ORIGIN)
            .set('Cookie', cookieA)
            .send({
                currentPassword: PASSWORD.unit,
                newPassword: PASSWORD.updated,
                revokeOtherSessions: false,
            });
        expect(changeRes.status).toBe(200);

        // Sesi perangkat B WAJIB sudah dicabut oleh hook server-side.
        const deviceBAfter = await request(app)
            .get('/api/unit-kerja')
            .set('Cookie', cookieB);
        expect(deviceBAfter.status).toBe(401);
    });

    it('menegakkan aturan pengecualian CSRF pada /api/client-upload (415 non-JSON, 403 cross-site/origin, x-vercel-signature bypass, dan CSRF penuh untuk sub-path admin)', async () => {
        // Dapatkan csrf-token asli melalui /api/capabilities
        const capRes = await request(app).get('/api/capabilities').expect(200);
        const csrfCookie = extractCookies(capRes.headers['set-cookie']);
        const csrfToken = cookieValue(csrfCookie, 'csrf-token');
        expect(csrfToken).toMatch(/^[0-9a-f]{64}$/);

        // 1. Tanpa X-CSRF-Token & bukan application/json -> 415
        const nonJson = await request(app)
            .post('/api/client-upload')
            .set('Origin', ORIGIN)
            .set('Content-Type', 'text/plain')
            .send('plain-body');
        expect(nonJson.status).toBe(415);
        expect(nonJson.body).toMatchObject({ error: 'Unsupported Media Type' });

        // 2a. Origin tidak tepercaya diblokir di lapisan CORS sebelum mencapai CSRF
        const corsBlocked = await request(app)
            .post('/api/client-upload')
            .set('Origin', EVIL_ORIGIN)
            .set('Sec-Fetch-Site', 'cross-site')
            .set('Content-Type', 'application/json')
            .send({ type: 'blob.generate-client-token' });
        expect(corsBlocked.status).toBe(403);
        expect(corsBlocked.body).toMatchObject({
            error: 'ForbiddenError',
            message: expect.stringContaining('CORS'),
        });

        // 2b. Tanpa header Origin (melewati CORS) tetapi membawa Sec-Fetch-Site: cross-site
        // atau Referer tidak tepercaya -> diblokir oleh lapisan CSRF /client-upload!
        const crossSiteCsrf = await request(app)
            .post('/api/client-upload')
            .set('Referer', `${EVIL_ORIGIN}/attack`)
            .set('Sec-Fetch-Site', 'cross-site')
            .set('Content-Type', 'application/json')
            .send({ type: 'blob.generate-client-token' });
        expect(crossSiteCsrf.status).toBe(403);
        expect(crossSiteCsrf.body).toMatchObject({
            error: 'CSRF token missing',
            message: expect.stringContaining('Asal permintaan unggah tidak diizinkan'),
        });

        // 3. Dengan header x-vercel-signature -> melewati CSRF guard dan masuk ke handler route
        // (bukan 403 CSRF; handler akan memverifikasi signature @vercel/blob / autentikasi)
        const withSig = await request(app)
            .post('/api/client-upload')
            .set('x-vercel-signature', 'synthetic-signature')
            .set('Content-Type', 'application/json')
            .send({ type: 'blob.upload-completed', payload: {} });
        expect(withSig.status).not.toBe(415);
        expect(withSig.body?.error).not.toBe('CSRF Validation Failed');
        expect(withSig.body?.error).not.toBe('CSRF token missing');

        // 4. Sub-path administratif (/api/client-upload/reconcile) WAJIB tetap terkena CSRF normal!
        const reconcileNoCsrf = await request(app)
            .post('/api/client-upload/reconcile')
            .set('Origin', ORIGIN)
            .set('Content-Type', 'application/json')
            .send({});
        expect(reconcileNoCsrf.status).toBe(403);
        expect(reconcileNoCsrf.body).toMatchObject({ error: 'CSRF Validation Failed' });
    });
});
