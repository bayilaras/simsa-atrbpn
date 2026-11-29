import dotenv from 'dotenv';
import { loadAppProfile, validateAppProfileEnvironment } from './app-profile.js';
import { assertValidSrikandiEnvironment, buildSrikandiConfig } from './srikandi.js';
import { loadMalwareScanConfig, validateMalwareScanConfig } from './malware-scanner.js';
import { assertValidBlobStorageEnvironment } from './blob-storage.js';
import {
    assertValidCloudPlatformEnvironment,
    buildCloudPlatformConfig,
} from './cloud-platform.js';
import { assertValidGoogleOAuthEnvironment } from './google-oauth.js';

dotenv.config({ quiet: true, override: false });

export const malwareScanConfig = loadMalwareScanConfig();
const appProfile = loadAppProfile();
export const cloudPlatformConfig = buildCloudPlatformConfig();

export const env = {
    NODE_ENV: process.env.NODE_ENV || 'development',
    APP_PROFILE: appProfile,
    PORT: parseInt(process.env.PORT || '3001', 10),

    // Database
    DATABASE_URL: process.env.DATABASE_URL || '',

    // Better Auth is only an API dependency. Keep module construction side-effect
    // free so dedicated workers can import shared code without API credentials;
    // validateRuntimeEnv('api') still rejects this fallback before serving traffic.
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || 'dev-only-insecure-secret-do-not-use-in-production',
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL || 'http://localhost:3001',

    // Google OAuth
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',

    // Frontend
    FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000',

    // Extra browser origins allowed to call this API, comma separated.
    // Use for a second custom domain or a staging frontend.
    ADDITIONAL_TRUSTED_ORIGINS: process.env.ADDITIONAL_TRUSTED_ORIGINS || '',

    // Set by Vercel: 'production' | 'preview' | 'development'.
    VERCEL_ENV: process.env.VERCEL_ENV || '',

    // Cookie domain (set to .yourdomain.com when using custom domain)
    COOKIE_DOMAIN: process.env.COOKIE_DOMAIN || '',
};

export type SimsaRuntime = 'api' | 'malware-worker' | 'malware-on-demand' | 'srikandi-worker';

function validateFrontendUrl(source: NodeJS.ProcessEnv): void {
    const raw = source.FRONTEND_URL?.trim() || 'http://localhost:3000';
    let parsed: URL;
    try {
        parsed = new URL(raw);
    } catch {
        throw new Error('FRONTEND_URL must be a valid absolute URL');
    }
    if (
        !['http:', 'https:'].includes(parsed.protocol)
        || parsed.username
        || parsed.password
        || parsed.search
        || parsed.hash
        || (parsed.pathname !== '/' && parsed.pathname !== '')
    ) {
        throw new Error('FRONTEND_URL must be an HTTP(S) origin without credentials, path, query, or fragment');
    }
    if (
        (source.NODE_ENV === 'production' || source.VERCEL)
        && parsed.protocol !== 'https:'
    ) {
        throw new Error('FRONTEND_URL must use HTTPS in a deployed runtime');
    }

    const additionalRaw = source.ADDITIONAL_TRUSTED_ORIGINS?.trim();
    if (!additionalRaw) return;

    const entries = additionalRaw.split(',').map(value => value.trim());
    if (entries.length > 20 || entries.some(value => !value)) {
        throw new Error(
            'ADDITIONAL_TRUSTED_ORIGINS must contain between 1 and 20 non-empty comma-separated origins',
        );
    }
    const secureRuntime = source.NODE_ENV === 'production'
        || Boolean(source.VERCEL);
    const canonical = new Set<string>();
    for (const entry of entries) {
        let origin: URL;
        try {
            origin = new URL(entry);
        } catch {
            throw new Error('ADDITIONAL_TRUSTED_ORIGINS contains an invalid absolute origin');
        }
        if (
            !['http:', 'https:'].includes(origin.protocol)
            || (secureRuntime && origin.protocol !== 'https:')
            || origin.username
            || origin.password
            || origin.pathname !== '/'
            || origin.search
            || origin.hash
            || entry !== origin.origin
        ) {
            throw new Error(
                'ADDITIONAL_TRUSTED_ORIGINS must contain canonical HTTP(S) origins only; deployed origins must use HTTPS',
            );
        }
        if (canonical.has(origin.origin)) {
            throw new Error('ADDITIONAL_TRUSTED_ORIGINS must not contain duplicate origins');
        }
        canonical.add(origin.origin);
    }
}

// Cron, monitor, and scanner-dispatch callers authenticate with these secrets.
// Each consumer fails closed (401/503), so a bad value only surfaces as silent
// automation failures. Warn at startup instead of failing: these secrets guard
// background jobs, and refusing to start would take every user request down.
function warnInvalidAutomationSecrets(source: NodeJS.ProcessEnv, scannerOnDemand: boolean): void {
    if (source.VERCEL !== '1' || source.VERCEL_ENV !== 'production') return;
    const atLeast32 = (value: string | undefined) => typeof value === 'string' && value.length >= 32;
    const checks: Array<[string, boolean]> = [
        ['CRON_SECRET', atLeast32(source.CRON_SECRET)],
        ['OPERATIONS_MONITOR_TOKEN', atLeast32(source.OPERATIONS_MONITOR_TOKEN)],
    ];
    if (scannerOnDemand) {
        // Same shape the dispatcher and the internal scan function accept.
        checks.push(['MALWARE_SCAN_DISPATCH_TOKEN',
            /^[A-Za-z0-9_-]{43,128}$/.test(source.MALWARE_SCAN_DISPATCH_TOKEN || '')]);
    }
    for (const [variable, valid] of checks) {
        if (valid) continue;
        process.stderr.write(`${JSON.stringify({
            level: 'warn',
            event: 'automation_secret_invalid',
            variable,
            msg: `${variable} is missing or too short; requests using it will be rejected`,
        })}\n`);
    }
}

export function validateRuntimeEnv(
    runtime: SimsaRuntime,
    source: NodeJS.ProcessEnv = process.env,
) {
    const cloudConfig = buildCloudPlatformConfig(source);
    const deployedRuntime = source.NODE_ENV === 'production'
        || Boolean(source.VERCEL);
    // Enforce deployment-wide invariants (currently the Auth Emulator guard)
    // even for workers that deliberately do not require auth or object storage.
    assertValidCloudPlatformEnvironment(source, {
        requireAuth: false,
        requireStorage: false,
    });
    const databaseConfigured = Boolean(
        source.DATABASE_URL?.trim()
        || (
            source.DB_HOST?.trim()
            && source.DB_USER?.trim()
            && source.DB_NAME?.trim()
            && source.DB_PASSWORD !== undefined
        )
    );
    if (!databaseConfigured) {
        throw new Error(
            'Missing database configuration: DATABASE_URL or DB host variables are required',
        );
    }
    const required = runtime === 'api' && cloudConfig.authProvider === 'better-auth'
        ? ['BETTER_AUTH_SECRET']
        : [];
    const missing = required.filter(key => !source[key]?.trim());

    if (missing.length > 0) {
        throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }

    // Enforce minimum length for auth secret (cryptographic requirement)
    const secret = source.BETTER_AUTH_SECRET || '';
    if (runtime === 'api' && cloudConfig.authProvider === 'better-auth' && secret.length < 32) {
        throw new Error(
            `BETTER_AUTH_SECRET must be at least 32 characters long (current: ${secret.length}). ` +
            `Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
        );
    }

    // Google remains mandatory by default in deployed Better Auth APIs. Only
    // an explicit internal password-only configuration may omit the provider.
    if (runtime === 'api') assertValidGoogleOAuthEnvironment(source);

    // Production safety checks
    if (runtime === 'api' && deployedRuntime) {
        // Warn if DATABASE_URL points to localhost in production
        const dbUrl = source.DATABASE_URL || '';
        if (dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1')) {
            process.stderr.write('WARNING: DATABASE_URL points to localhost in production environment!\n');
        }

        // Warn if BETTER_AUTH_URL is still default while that provider is active.
        const authUrl = source.BETTER_AUTH_URL || '';
        if (cloudConfig.authProvider === 'better-auth' && authUrl.includes('localhost')) {
            process.stderr.write('WARNING: BETTER_AUTH_URL points to localhost in production environment!\n');
        }
    }

    if (runtime === 'api') {
        validateFrontendUrl(source);
        assertValidCloudPlatformEnvironment(source);
    }

    const runtimeProfile = loadAppProfile(source);
    if (runtime !== 'malware-worker' && runtime !== 'malware-on-demand') {
        validateAppProfileEnvironment(runtimeProfile, source);
    }

    if (runtime === 'srikandi-worker') {
        assertValidSrikandiEnvironment(source);
        const integration = buildSrikandiConfig(source);
        if (!integration.enabled || !integration.ready) {
            throw new Error(
                'SRIKANDI worker requires SRIKANDI_ENABLED=true and a complete official delivery contract',
            );
        }
        return;
    }

    const runtimeMalwareConfig = loadMalwareScanConfig(source);

    // Production bitstreams require a real scanner; disabled or ambiguous
    // scanner configuration never constitutes a successful scan.
    validateMalwareScanConfig(
        runtimeMalwareConfig,
        deployedRuntime ? 'production' : (source.NODE_ENV || 'development'),
        source,
        {
            // An API configured for an external worker only evaluates the
            // durable heartbeat. It never opens a plaintext clamd connection;
            // the dedicated worker must still validate that connection.
            requireScannerConnection: runtime === 'malware-worker'
                || runtimeMalwareConfig.worker.runtime === 'embedded',
        },
    );

    if (runtime === 'malware-worker' || runtime === 'malware-on-demand') {
        if (runtime === 'malware-worker' && source.VERCEL) {
            throw new Error('The malware scan worker requires a persistent runtime and cannot run as a Vercel function');
        }
        if (runtime === 'malware-worker' && runtimeMalwareConfig.worker.runtime !== 'external') {
            throw new Error('Set MALWARE_SCAN_WORKER_RUNTIME=external for the dedicated worker process');
        }
        if (runtime === 'malware-on-demand' && (runtimeMalwareConfig.worker.runtime !== 'on-demand' || runtimeMalwareConfig.transport !== 'native')) {
            throw new Error('The on-demand entrypoint requires native ClamAV and MALWARE_SCAN_WORKER_RUNTIME=on-demand');
        }
        if (runtimeMalwareConfig.mode !== 'clamav' || !runtimeMalwareConfig.workerEnabled) {
            throw new Error(
                'The dedicated worker requires MALWARE_SCANNER_MODE=clamav and MALWARE_SCAN_WORKER_ENABLED=true',
            );
        }
        assertValidBlobStorageEnvironment(source, { requireCallbackUrl: false });
        return;
    }

    warnInvalidAutomationSecrets(source, runtimeMalwareConfig.worker.runtime === 'on-demand');

    if (
        runtimeProfile === 'internal'
        && cloudConfig.storageProvider !== 'disabled'
        && runtimeMalwareConfig.mode === 'disabled'
        && deployedRuntime
    ) {
        process.stderr.write(
            'WARNING: Malware scanner is disabled; every uploaded bitstream remains quarantined and unavailable until a clean scan is recorded.\n',
        );
    }

    // Outbound SRIKANDI traffic is disabled by default. If an operator opts in,
    // fail startup unless endpoint, credential, and official response contract
    // validation are all complete.
    assertValidSrikandiEnvironment(source);

    // Private Blob is the canonical bitstream store. Production must fail at
    // startup rather than accepting records whose evidence cannot be stored.
    if (cloudConfig.storageProvider === 'disabled') {
        return;
    }
    assertValidBlobStorageEnvironment(source);
}

// Backwards-compatible API/server validation entry point.
export function validateEnv() {
    validateRuntimeEnv('api', process.env);
}

