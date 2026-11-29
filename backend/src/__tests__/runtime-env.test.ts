import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateRuntimeEnv } from '../config/env.js';

const database = { DATABASE_URL: 'postgresql://db.example.test/simsa' };
const deployedApi = {
    ...database,
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'production',
    APP_PROFILE: 'internal',
    BETTER_AUTH_SECRET: 'x'.repeat(32),
    BETTER_AUTH_URL: 'https://simsa.example.go.id',
    FRONTEND_URL: 'https://simsa.example.go.id',
    GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'oauth-test-secret',
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_api_test_value',
    MALWARE_SCANNER_MODE: 'clamav',
    MALWARE_SCAN_WORKER_ENABLED: 'true',
    MALWARE_SCAN_WORKER_RUNTIME: 'external',
    SRIKANDI_ENABLED: 'false',
};

describe('runtime-specific environment validation', () => {
    const nativeWorker = { ...database, NODE_ENV: 'production', VERCEL: '1', APP_PROFILE: 'internal',
        OBJECT_STORAGE_PROVIDER: 'vercel-blob', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_worker_test_value',
        MALWARE_SCANNER_MODE: 'clamav', CLAMAV_TRANSPORT: 'native', MALWARE_SCAN_WORKER_RUNTIME: 'on-demand' };
    it('validates the distinct native on-demand worker without API secrets', () => {
        expect(() => validateRuntimeEnv('malware-on-demand', nativeWorker)).not.toThrow();
    });
    it('does not allow the persistent timer entrypoint to start an on-demand deployment', () => {
        expect(() => validateRuntimeEnv('malware-worker', nativeWorker)).toThrow();
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.resetModules();
    });

    it('can import shared config in production without an API auth secret', async () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('BETTER_AUTH_SECRET', '');
        vi.resetModules();

        const sharedConfig = await import('../config/env.js');

        expect(sharedConfig.env.BETTER_AUTH_SECRET).toBe(
            'dev-only-insecure-secret-do-not-use-in-production',
        );
    });

    it('validates a malware worker without API OAuth or auth secrets', () => {
        expect(() => validateRuntimeEnv('malware-worker', {
            ...database,
            NODE_ENV: 'production',
            APP_PROFILE: 'internal',
            MALWARE_SCANNER_MODE: 'clamav',
            MALWARE_SCAN_WORKER_ENABLED: 'true',
            MALWARE_SCAN_WORKER_RUNTIME: 'external',
            CLAMAV_HOST: 'clamav',
            CLAMAV_TRUSTED_NETWORK: 'true',
            BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_worker_test_value',
        })).not.toThrow();
    });

    it('validates an API that monitors an external malware worker without direct clamd credentials', () => {
        expect(() => validateRuntimeEnv('api', deployedApi)).not.toThrow();
    });

    it('validates a SRIKANDI worker without Blob, malware, OAuth, or API auth settings', () => {
        expect(() => validateRuntimeEnv('srikandi-worker', {
            ...database,
            NODE_ENV: 'production',
            APP_PROFILE: 'integrated',
            SRIKANDI_ENABLED: 'true',
            SRIKANDI_BASE_URL: 'https://srikandi.example.go.id',
            SRIKANDI_SYNC_PATH: '/official/v1/events',
            SRIKANDI_API_TOKEN: 'official-test-token',
            SRIKANDI_CONTRACT_VERSION: 'official-v1',
            SRIKANDI_ACK_FIELD: 'meta.ack',
            SRIKANDI_ACK_VALUE: 'ACCEPTED',
            SRIKANDI_REMOTE_ID_FIELD: 'data.id',
        })).not.toThrow();
    });

    it('keeps each worker fail-closed for its own dependencies', () => {
        expect(() => validateRuntimeEnv('malware-worker', {
            ...database,
            NODE_ENV: 'production',
            MALWARE_SCANNER_MODE: 'clamav',
            MALWARE_SCAN_WORKER_ENABLED: 'true',
            MALWARE_SCAN_WORKER_RUNTIME: 'external',
            CLAMAV_HOST: 'clamav',
            CLAMAV_TRUSTED_NETWORK: 'true',
        })).toThrow(/BLOB_READ_WRITE_TOKEN/);

        expect(() => validateRuntimeEnv('srikandi-worker', {
            ...database,
            APP_PROFILE: 'integrated',
            SRIKANDI_ENABLED: 'false',
        })).toThrow(/SRIKANDI worker requires/);
    });

    it('retains the full production API requirements', () => {
        expect(() => validateRuntimeEnv('api', {
            ...database,
            NODE_ENV: 'production',
            APP_PROFILE: 'internal',
            BETTER_AUTH_SECRET: 'x'.repeat(32),
            BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_api_test_value',
        })).toThrow(/Google OAuth/);
    });

    it('rejects an unsafe frontend origin used by approval links', () => {
        expect(() => validateRuntimeEnv('api', {
            ...database,
            BETTER_AUTH_SECRET: 'x'.repeat(32),
            FRONTEND_URL: 'javascript:alert(1)',
        })).toThrow(/FRONTEND_URL/);
    });

    it('rejects non-canonical or insecure additional browser trust origins', () => {
        // A Vercel runtime keeps deployed-origin rules even with a stale NODE_ENV.
        const staleNodeEnvApi = { ...deployedApi, NODE_ENV: 'development' };

        expect(() => validateRuntimeEnv('api', {
            ...staleNodeEnvApi,
            ADDITIONAL_TRUSTED_ORIGINS: 'http://preview.example.test',
        })).toThrow(/deployed origins must use HTTPS/);
        expect(() => validateRuntimeEnv('api', {
            ...staleNodeEnvApi,
            ADDITIONAL_TRUSTED_ORIGINS: 'https://preview.example.test/path',
        })).toThrow(/canonical HTTP\(S\) origins only/);
        expect(() => validateRuntimeEnv('api', {
            ...staleNodeEnvApi,
            ADDITIONAL_TRUSTED_ORIGINS: 'https://preview.example.test,https://preview.example.test',
        })).toThrow(/must not contain duplicate origins/);
        expect(() => validateRuntimeEnv('api', {
            ...staleNodeEnvApi,
            ADDITIONAL_TRUSTED_ORIGINS: 'https://preview.example.test,https://preview-alt.example.test',
        })).not.toThrow();
    });

    it('applies production malware posture on Vercel even with a stale NODE_ENV', () => {
        expect(() => validateRuntimeEnv('api', {
            ...deployedApi,
            NODE_ENV: 'development',
            APP_PROFILE: 'integrated',
            MALWARE_SCANNER_MODE: 'disabled',
            MALWARE_SCAN_WORKER_ENABLED: 'false',
        })).toThrow(/required outside the internal quarantine-only profile/);
    });

    it('requires a reachable Blob callback origin outside Vercel and on Preview', () => {
        const productionApi = {
            ...database,
            NODE_ENV: 'production',
            APP_PROFILE: 'internal',
            BETTER_AUTH_SECRET: 'x'.repeat(32),
            BETTER_AUTH_URL: 'https://simsa.example.go.id',
            FRONTEND_URL: 'https://simsa.example.go.id',
            GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com',
            GOOGLE_CLIENT_SECRET: 'oauth-test-secret',
            BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_api_test_value',
            MALWARE_SCANNER_MODE: 'disabled',
            SRIKANDI_ENABLED: 'false',
        };

        expect(() => validateRuntimeEnv('api', productionApi))
            .toThrow(/VERCEL_BLOB_CALLBACK_URL/);
        expect(() => validateRuntimeEnv('api', {
            ...productionApi,
            VERCEL_BLOB_CALLBACK_URL: 'https://api.example.go.id',
        })).not.toThrow();
        expect(() => validateRuntimeEnv('api', {
            ...productionApi,
            VERCEL: '1',
            VERCEL_ENV: 'production',
        })).not.toThrow();
        expect(() => validateRuntimeEnv('api', {
            ...productionApi,
            VERCEL: '1',
            VERCEL_ENV: 'preview',
        })).toThrow(/Deployment Protection/);
        expect(() => validateRuntimeEnv('api', {
            ...productionApi,
            VERCEL: '1',
            VERCEL_ENV: 'preview',
            VERCEL_BLOB_CALLBACK_URL: 'https://simsa-backend-git-feature-bayilaras-projects.vercel.app',
        })).toThrow(/unprotected custom HTTPS origin/);
        expect(() => validateRuntimeEnv('api', {
            ...productionApi,
            VERCEL: '1',
            VERCEL_ENV: 'preview',
            VERCEL_BLOB_CALLBACK_URL: 'https://callback-preview.example.go.id',
        })).not.toThrow();
    });
});

describe('automation secret startup warnings', () => {
    const onDemandApi = {
        ...deployedApi,
        OBJECT_STORAGE_PROVIDER: 'vercel-blob',
        CLAMAV_TRANSPORT: 'native',
        MALWARE_SCAN_WORKER_RUNTIME: 'on-demand',
    };
    const automation = {
        CRON_SECRET: 'c'.repeat(32),
        OPERATIONS_MONITOR_TOKEN: 'm'.repeat(32),
        MALWARE_SCAN_DISPATCH_TOKEN: 'd'.repeat(43),
    };
    const warnings = (source: NodeJS.ProcessEnv) => {
        const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        try {
            expect(() => validateRuntimeEnv('api', source)).not.toThrow();
            return write.mock.calls.map(([line]) => String(line))
                .filter(line => line.includes('automation_secret_invalid'))
                .map(line => JSON.parse(line) as { event: string; variable: string });
        } finally {
            write.mockRestore();
        }
    };

    it('names each missing or short automation secret without failing startup', () => {
        const logged = warnings({ ...onDemandApi, CRON_SECRET: 'short-cron-value' });
        expect(logged.map(entry => entry.variable)).toEqual([
            'CRON_SECRET', 'OPERATIONS_MONITOR_TOKEN', 'MALWARE_SCAN_DISPATCH_TOKEN',
        ]);
        expect(JSON.stringify(logged)).not.toContain('short-cron-value');
    });

    it('rejects a dispatch token the scan dispatcher would refuse', () => {
        const logged = warnings({ ...onDemandApi, ...automation, MALWARE_SCAN_DISPATCH_TOKEN: 'd'.repeat(32) });
        expect(logged.map(entry => entry.variable)).toEqual(['MALWARE_SCAN_DISPATCH_TOKEN']);
    });

    it('stays quiet when every automation secret is configured', () => {
        expect(warnings({ ...onDemandApi, ...automation })).toEqual([]);
    });

    it('does not require the dispatch token without the on-demand scanner', () => {
        const { MALWARE_SCAN_DISPATCH_TOKEN: _unused, ...cronOnly } = automation;
        expect(warnings({ ...deployedApi, ...cronOnly })).toEqual([]);
    });

    it('does not warn outside the Vercel production deployment', () => {
        expect(warnings({ ...onDemandApi, VERCEL_ENV: 'preview',
            VERCEL_BLOB_CALLBACK_URL: 'https://callback-preview.example.go.id' })).toEqual([]);
        expect(warnings({ ...onDemandApi, VERCEL: '', VERCEL_ENV: '',
            VERCEL_BLOB_CALLBACK_URL: 'https://api.example.go.id' })).toEqual([]);
    });
});
