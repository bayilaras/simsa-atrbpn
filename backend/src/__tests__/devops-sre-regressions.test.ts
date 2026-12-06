import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildBlobStorageConfig, parseReconcileBatchSize } from '../config/blob-storage.js';
import { buildGoogleOAuthConfig } from '../config/google-oauth.js';
import { buildDatabasePoolConfig } from '../config/database.js';
import { isValidAutomationSecret } from '../config/env.js';
import { DATABASE_SCHEMA_READINESS_SQL } from '../services/readiness.service.js';
import { createInternalMalwareScanHandler } from '../../lib/internal-malware-scan-runtime.mjs';
import app from '../app.js';

describe('DevOps & SRE remediation regressions', () => {
    it('rejects example placeholder credentials in Blob and Google OAuth configs', () => {
        const blob = buildBlobStorageConfig({
            NODE_ENV: 'production',
            BLOB_READ_WRITE_TOKEN: 'your-private-vercel-blob-read-write-token',
            VERCEL_BLOB_CALLBACK_URL: 'https://simsa.example.go.id',
        });
        expect(blob.validationErrors.some((e) => /BLOB_READ_WRITE_TOKEN/.test(e))).toBe(true);

        const oauth = buildGoogleOAuthConfig({
            NODE_ENV: 'production',
            GOOGLE_OAUTH_ENABLED: 'true',
            GOOGLE_CLIENT_ID: 'your-google-client-id.apps.googleusercontent.com',
            GOOGLE_CLIENT_SECRET: 'your-google-client-secret',
        });
        expect(oauth.validationErrors.some((e) => /placeholder/i.test(e))).toBe(true);
    });

    it('rejects DB_SSL=false for non-loopback DB_HOST in deployed runtimes', () => {
        expect(() => buildDatabasePoolConfig({
            NODE_ENV: 'production',
            DB_HOST: '10.20.30.40',
            DB_USER: 'simsa_api',
            DB_PASSWORD: 'synthetic-password',
            DB_NAME: 'simsa',
            DB_SSL: 'false',
        })).toThrow(/DB_SSL=true is required/);
    });

    it('rejects placeholder/whitespace automation secrets and validates reconcile batch size', () => {
        expect(isValidAutomationSecret('your-secret-key-min-32-chars-here')).toBe(false);
        expect(isValidAutomationSecret('  valid-secret-that-is-over-32-characters-long  ')).toBe(false);
        expect(isValidAutomationSecret('x'.repeat(32))).toBe(true);

        expect(parseReconcileBatchSize({})).toBe(100);
        expect(parseReconcileBatchSize({ CLIENT_BLOB_RECONCILE_BATCH_SIZE: '50' })).toBe(50);
        expect(() => parseReconcileBatchSize({ CLIENT_BLOB_RECONCILE_BATCH_SIZE: '500' })).toThrow();
    });

    it('checks migrations 0051, 0058, and 0059 schema objects in DATABASE_SCHEMA_READINESS_SQL', () => {
        expect(DATABASE_SCHEMA_READINESS_SQL).toContain("('surat_keluar', 'sifat_surat')");
        expect(DATABASE_SCHEMA_READINESS_SQL).toContain("('penyusutan_items', 'penyusutan_items_executed_immutable')");
        expect(DATABASE_SCHEMA_READINESS_SQL).toContain("('autentikasi', 'autentikasi_finalized_immutable')");
        expect(DATABASE_SCHEMA_READINESS_SQL).toContain('idx_audit_log_created_id');
        expect(DATABASE_SCHEMA_READINESS_SQL).toContain('idx_file_attachments_scan_work_queue');
    });

    it('rejects mismatched Host and returns 401 before 503 on internal malware scan endpoint', async () => {
        const baseEnv = {
            VERCEL: '1',
            VERCEL_ENV: 'production',
            VERCEL_URL: 'simsa-backend-abc123-team.vercel.app',
            APP_PROFILE: 'internal',
            OBJECT_STORAGE_PROVIDER: 'vercel-blob',
            MALWARE_SCANNER_MODE: 'clamav',
            CLAMAV_TRANSPORT: 'native',
            MALWARE_SCAN_WORKER_RUNTIME: 'on-demand',
            MALWARE_SCAN_WORKER_ENABLED: 'true',
            MALWARE_SCAN_DISPATCH_TOKEN: '',
        };
        const handler = createInternalMalwareScanHandler({ environment: baseEnv, loadWorker: async () => ({}) });
        const invoke = async (headers: Record<string, string>) => {
            const outHeaders = new Map<string, string>();
            let body = '';
            const res = {
                statusCode: 0,
                setHeader: (k: string, v: string) => outHeaders.set(k.toLowerCase(), v),
                end: (v = '') => { body = v; },
            };
            await handler({ method: 'POST', url: '/api/internal-malware-scan', headers }, res);
            return { status: res.statusCode, headers: outHeaders, body: JSON.parse(body) };
        };

        const wrongHost = await invoke({ host: 'simsa-backend.vercel.app', authorization: 'Bearer ' + 'a'.repeat(48) });
        expect(wrongHost.status).toBe(403);
        expect(wrongHost.headers.get('x-frame-options')).toBe('DENY');
        expect(wrongHost.headers.get('referrer-policy')).toBe('no-referrer');

        // Unauthenticated caller must get 401, not 503 config-oracle even when secret is empty.
        const unauth = await invoke({ host: 'simsa-backend-abc123-team.vercel.app' });
        expect(unauth.status).toBe(401);
    });

    it('sends Permissions-Policy and strict CSP without wildcard img-src https: on Express responses', async () => {
        const res = await request(app).get('/api/capabilities');
        expect(res.status).toBe(200);
        expect(res.headers['permissions-policy']).toContain('camera=()');
        const csp = String(res.headers['content-security-policy'] || '');
        expect(csp).toContain("base-uri 'none'");
        expect(csp).not.toMatch(/img-src[^;]*https:/);
    });
});
