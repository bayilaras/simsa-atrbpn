import { describe, expect, it, vi } from 'vitest';
import { validateRuntimeEnv } from '../config/env.js';
import { buildDatabasePoolConfig } from '../config/database.js';
import { buildEmailConfig } from '../config/email.js';
import { testerSeedRefusal } from '../db/seed-tester-guard.js';
import { createBoundedGoogleOAuthFetch } from '../utils/bounded-oauth-fetch.js';
import { contentDisposition } from '../utils/content-disposition.js';
import {
    boundedMulterLimits,
    hasUnsafeFileNameChars,
    sanitizeUploadFileName,
} from '../utils/upload-security.js';
import {
    drainBackgroundTasks,
    isShuttingDown,
    markShuttingDown,
    registerShutdownHook,
    resetShuttingDownForTests,
    runShutdownHooks,
    trackBackgroundTask,
} from '../utils/shutdown-hooks.js';
import { createSuratMasukSchema } from '../validators/schemas.js';
import { cloneActiveRuleSetSchema } from '../validators/regulatory-rule-set.schemas.js';
import { ClamAvScanner } from '../services/malware-scanner.service.js';

const validDeployedApi: NodeJS.ProcessEnv = {
    DATABASE_URL: 'postgresql://db.example.test/simsa',
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'production',
    APP_PROFILE: 'internal',
    BETTER_AUTH_SECRET: 'a'.repeat(32),
    BETTER_AUTH_URL: 'https://simsa.example.go.id',
    FRONTEND_URL: 'https://simsa.example.go.id',
    GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'oauth-test-secret',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_store123_secretvalue',
    MALWARE_SCANNER_MODE: 'clamav',
    MALWARE_SCAN_WORKER_ENABLED: 'true',
    MALWARE_SCAN_WORKER_RUNTIME: 'external',
    SRIKANDI_ENABLED: 'false',
};

describe('production readiness regressions', () => {
    describe('fail-fast environment and TLS validation', () => {
        it('rejects unrecognized NODE_ENV values to prevent silent dev-mode fallback', () => {
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, NODE_ENV: 'staging' }))
                .toThrow(/NODE_ENV must be one of/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, NODE_ENV: 'Production' }))
                .toThrow(/NODE_ENV must be one of/);
        });

        it('validates BETTER_AUTH_URL at startup for deployed APIs', () => {
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, BETTER_AUTH_URL: '' }))
                .toThrow(/BETTER_AUTH_URL is required/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, BETTER_AUTH_URL: 'http://simsa.example.go.id' }))
                .toThrow(/BETTER_AUTH_URL must use HTTPS/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, BETTER_AUTH_URL: 'https://other.example.go.id' }))
                .toThrow(/BETTER_AUTH_URL origin must match FRONTEND_URL/);
        });

        it('rejects TLS bypass flags in deployed runtimes', () => {
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, NODE_TLS_REJECT_UNAUTHORIZED: '0' }))
                .toThrow(/NODE_TLS_REJECT_UNAUTHORIZED=0/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, DB_SSL_REJECT_UNAUTHORIZED: 'false' }))
                .toThrow(/DB_SSL_REJECT_UNAUTHORIZED=false/);
            expect(() => buildDatabasePoolConfig({
                NODE_ENV: 'production',
                DB_HOST: 'db.internal',
                DB_USER: 'simsa',
                DB_PASSWORD: 'secret',
                DB_NAME: 'simsa',
                DB_SSL: 'true',
                DB_SSL_REJECT_UNAUTHORIZED: 'false',
            })).toThrow(/DB_SSL_REJECT_UNAUTHORIZED=false/);
        });

        it('validates optional runtime env vars and rejects remote OCR_TESSDATA_PATH in production', () => {
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, PORT: '99999' })).toThrow(/PORT/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, COOKIE_DOMAIN: 'https://bad.example' })).toThrow(/COOKIE_DOMAIN/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, CLIENT_BLOB_UPLOAD_TTL_HOURS: '999' })).toThrow(/CLIENT_BLOB_UPLOAD_TTL_HOURS/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, RANGKAIAN_DATA_LAMA_SEBELUM: 'not-a-date' })).toThrow(/RANGKAIAN_DATA_LAMA_SEBELUM/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, OCR_TESSDATA_PATH: 'http://cdn.example/tessdata' })).toThrow(/OCR_TESSDATA_PATH/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, OCR_TESSDATA_PATH: 'https://cdn.example/tessdata' })).toThrow(/OCR_TESSDATA_PATH/);
            expect(() => validateRuntimeEnv('api', { ...validDeployedApi, OCR_TESSDATA_PATH: '/var/lib/simsa/tessdata' })).not.toThrow();
        });

        it('validates SMTP_SECURE strictly as boolean', () => {
            const cfg = buildEmailConfig({
                SMTP_HOST: 'smtp.example.test',
                SMTP_USER: 'mailer',
                SMTP_PASS: 'secret',
                SMTP_FROM: 'simsa@example.test',
                SMTP_SECURE: 'yes',
            });
            expect(cfg.ready).toBe(false);
            expect(cfg.validationErrors).toContain('SMTP_SECURE must be true or false');
        });

        it('refuses duplicate host query parameters in testerSeedRefusal', () => {
            expect(testerSeedRefusal({
                DATABASE_URL: 'postgresql://simsa:pw@localhost:5432/simsa?host=localhost&host=db.remote.example',
                NODE_ENV: 'development',
            })).toEqual(expect.any(String));
        });
    });

    describe('external API timeouts and response caps', () => {
        it('bounds Google OAuth responses to 256 KiB and aborts oversized streams', async () => {
            const hugeChunk = new Uint8Array(300 * 1024);
            const fakeFetch = vi.fn(async () => new Response(
                new ReadableStream({
                    start(controller) {
                        controller.enqueue(hugeChunk);
                        controller.close();
                    },
                }),
                { status: 200 },
            ));
            const bounded = createBoundedGoogleOAuthFetch(fakeFetch as unknown as typeof fetch);
            await expect(bounded('https://oauth2.googleapis.com/token', { method: 'POST' }))
                .rejects.toThrow(/exceeded size limit/i);
        });

        it('honors caller AbortSignal immediately on ClamAvScanner.healthCheck', async () => {
            const scanner = new ClamAvScanner({
                host: '127.0.0.1',
                port: 3310,
                connectTimeoutMs: 5_000,
                scanTimeoutMs: 5_000,
                maxStreamBytes: 1024,
            });
            const controller = new AbortController();
            controller.abort();
            await expect(scanner.healthCheck(controller.signal)).rejects.toThrow(/aborted/i);
        });
    });

    describe('graceful shutdown helpers', () => {
        it('tracks shutdown state, drains background tasks, and bounds shutdown hooks', async () => {
            resetShuttingDownForTests();
            expect(isShuttingDown()).toBe(false);
            markShuttingDown();
            expect(isShuttingDown()).toBe(true);
            resetShuttingDownForTests();

            let completed = false;
            trackBackgroundTask(new Promise<void>((resolve) => {
                setTimeout(() => {
                    completed = true;
                    resolve();
                }, 10);
            }));
            await drainBackgroundTasks(1_000);
            expect(completed).toBe(true);

            let hookRan = false;
            const unregister = registerShutdownHook(() => { hookRan = true; });
            try {
                await runShutdownHooks(1_000);
                expect(hookRan).toBe(true);
            } finally {
                unregister();
            }
        });
    });

    describe('upload sanitization, BiDi stripping, and payload bounds', () => {
        it('strips NUL, BiDi overrides, traversal, and caps length preserving extension', () => {
            const malicious = `../../evil\u0000name\u202Efdp.exe..pdf`;
            const sanitized = sanitizeUploadFileName(malicious);
            expect(sanitized).not.toContain('..');
            expect(sanitized).not.toContain('\u0000');
            expect(sanitized).not.toContain('\u202E');
            expect(sanitized).not.toContain('/');
            expect(hasUnsafeFileNameChars(malicious)).toBe(true);
            expect(hasUnsafeFileNameChars(sanitized)).toBe(false);

            const overlong = `${'a'.repeat(300)}.pdf`;
            const capped = sanitizeUploadFileName(overlong);
            expect(capped.length).toBeLessThanOrEqual(200);
            expect(capped.endsWith('.pdf')).toBe(true);
        });

        it('strips BiDi/RTL override and C1 control characters from Content-Disposition', () => {
            const header = contentDisposition('inline', 'surat\u202Efdp\u0085.pdf', 'dokumen.pdf');
            expect(header).not.toContain('%E2%80%AE');
            expect(header).not.toContain('%C2%85');
            expect(header).toContain('suratfdp.pdf');
        });

        it('sets fieldArrayIndexLimit, fieldSize, fields, and parts on bounded multer limits', () => {
            const limits = boundedMulterLimits({ fileSize: 10 * 1024 * 1024 }) as Record<string, unknown>;
            expect(limits.fieldArrayIndexLimit).toBe(50);
            expect(limits.fieldSize).toBe(32 * 1024);
            expect(limits.files).toBe(1);
            expect(limits.fields).toBe(32);
            expect(limits.parts).toBe(33);
        });

        it('bounds legacyDisposisiLabels and cloneActiveRuleSetSchema.metadata', () => {
            const tooManyLabels = createSuratMasukSchema.safeParse({
                unitKerjaId: 'ditjen',
                tanggalSurat: '2026-09-10',
                perihal: 'Perihal uji',
                dari: 'Unit A',
                disposisi: Array.from({ length: 25 }, (_, i) => `Label ${i}`),
            });
            expect(tooManyLabels.success).toBe(false);

            const tooManyMetadataKeys = cloneActiveRuleSetSchema.safeParse({
                version: '2026.1',
                effectiveFrom: '2026-01-01',
                metadata: Object.fromEntries(Array.from({ length: 55 }, (_, i) => [`k${i}`, 'v'])),
            });
            expect(tooManyMetadataKeys.success).toBe(false);
        });
    });
});
