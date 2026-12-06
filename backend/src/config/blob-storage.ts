export interface BlobStorageConfig {
    required: boolean;
    configured: boolean;
    callbackRequired: boolean;
    callbackConfigured: boolean;
    ready: boolean;
    validationErrors: string[];
}

export interface BlobStorageConfigOptions {
    /** Dedicated workers use Blob but do not receive client-upload callbacks. */
    requireCallbackUrl?: boolean;
}

export function isObjectStorageDisabled(source: NodeJS.ProcessEnv = process.env): boolean {
    return source.OBJECT_STORAGE_PROVIDER?.trim().toLowerCase() === 'disabled';
}

export function assertObjectStorageAvailable(source: NodeJS.ProcessEnv = process.env): void {
    if (isObjectStorageDisabled(source)) {
        throw new ServiceUnavailableError('Penyimpanan berkas digital dinonaktifkan pada layanan ini. Metadata arsip tetap tersedia.');
    }
}

function isVercelRuntime(source: NodeJS.ProcessEnv): boolean {
    return source.VERCEL?.trim() === '1';
}

function isVercelPreview(source: NodeJS.ProcessEnv): boolean {
    return isVercelRuntime(source) && source.VERCEL_ENV?.trim() === 'preview';
}

export function assertValidBlobCallbackOrigin(value: string): void {
    const normalized = value.trim();
    let parsed: URL;
    try {
        parsed = new URL(normalized);
    } catch {
        throw new Error('VERCEL_BLOB_CALLBACK_URL must be a valid absolute HTTPS origin');
    }

    // @vercel/blob appends the incoming request pathname to this base. A path
    // (including a trailing slash), query, or fragment would produce the wrong
    // signed completion callback URL.
    if (
        value !== normalized
        || parsed.protocol !== 'https:'
        || parsed.username
        || parsed.password
        || parsed.pathname !== '/'
        || normalized.endsWith('/')
        || parsed.search
        || parsed.hash
        || /[?#]/.test(normalized)
    ) {
        throw new Error(
            'VERCEL_BLOB_CALLBACK_URL must be an HTTPS origin without credentials, path, trailing slash, query, or fragment',
        );
    }
}

const DISALLOWED_BLOB_TOKEN_PLACEHOLDERS = new Set([
    'your-private-vercel-blob-read-write-token',
    'your-vercel-blob-read-write-token',
    'replace-with-vercel-blob-token',
]);

export function parseReconcileBatchSize(source: NodeJS.ProcessEnv = process.env): number {
    const raw = source.CLIENT_BLOB_RECONCILE_BATCH_SIZE?.trim();
    if (!raw) return 100;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
        throw new Error('CLIENT_BLOB_RECONCILE_BATCH_SIZE must be an integer between 1 and 200');
    }
    return parsed;
}

export function buildBlobStorageConfig(
    source: NodeJS.ProcessEnv = process.env,
    options: BlobStorageConfigOptions = {},
): BlobStorageConfig {
    const required = source.NODE_ENV === 'production' || isVercelRuntime(source);
    const previewRuntime = isVercelPreview(source);
    const callbackRequired = options.requireCallbackUrl
        ?? (
            (source.NODE_ENV === 'production' && !isVercelRuntime(source))
            || previewRuntime
        );
    const token = source.BLOB_READ_WRITE_TOKEN?.trim() || '';
    const callbackUrl = source.VERCEL_BLOB_CALLBACK_URL || '';
    const callbackConfigured = Boolean(callbackUrl.trim());
    const errors: string[] = [];

    if (required && !token) {
        errors.push('BLOB_READ_WRITE_TOKEN is required for production record storage');
    }
    if (
        token
        && (
            /\s/.test(token)
            || token.length < 16
            || DISALLOWED_BLOB_TOKEN_PLACEHOLDERS.has(token.toLowerCase())
            || /^your-/i.test(token)
            || (token.startsWith('vercel_blob_rw_') && (token.split('_').length < 4 || !token.split('_')[3]))
        )
    ) {
        errors.push('BLOB_READ_WRITE_TOKEN has an invalid format');
    }
    if (callbackRequired && !callbackConfigured) {
        errors.push(previewRuntime
            ? 'VERCEL_BLOB_CALLBACK_URL is required for Vercel Preview so signed Blob callbacks do not target a Deployment Protection URL'
            : 'VERCEL_BLOB_CALLBACK_URL is required for a production API outside Vercel');
    }
    if (callbackConfigured) {
        try {
            assertValidBlobCallbackOrigin(callbackUrl);
            const callbackHostname = new URL(callbackUrl).hostname
                .replace(/\.+$/, '')
                .toLowerCase();
            if (previewRuntime && callbackHostname.endsWith('.vercel.app')) {
                errors.push(
                    'VERCEL_BLOB_CALLBACK_URL for Preview must use an unprotected custom HTTPS origin, not a *.vercel.app deployment URL',
                );
            }
        } catch (error) {
            errors.push(error instanceof Error ? error.message : 'VERCEL_BLOB_CALLBACK_URL is invalid');
        }
    }

    return {
        required,
        configured: Boolean(token),
        callbackRequired,
        callbackConfigured,
        ready: Boolean(token) && errors.length === 0,
        validationErrors: errors,
    };
}

export function assertValidBlobStorageEnvironment(
    source: NodeJS.ProcessEnv = process.env,
    options: BlobStorageConfigOptions = {},
): void {
    const config = buildBlobStorageConfig(source, options);
    if (config.validationErrors.length > 0) {
        throw new Error(`Invalid Blob storage configuration: ${config.validationErrors.join('; ')}`);
    }
}

export function getBlobStorageConfigurationStatus(
    config: BlobStorageConfig = buildBlobStorageConfig(),
) {
    return {
        provider: 'vercel-blob-private' as const,
        required: config.required,
        configured: config.configured,
        callbackRequired: config.callbackRequired,
        callbackConfigured: config.callbackConfigured,
        ready: config.ready,
        validationErrors: [...config.validationErrors],
    };
}

export function getObjectStorageConfigurationStatus(source: NodeJS.ProcessEnv = process.env) {
    const cloud = buildCloudPlatformConfig(source);
    if (cloud.storageProvider === 'disabled') {
        return {
            provider: 'disabled' as const,
            required: false,
            configured: false,
            callbackRequired: false,
            callbackConfigured: false,
            ready: false,
            validationErrors: cloud.validationErrors,
        };
    }
    return getBlobStorageConfigurationStatus(buildBlobStorageConfig(source));
}
import { buildCloudPlatformConfig } from './cloud-platform.js';
import { ServiceUnavailableError } from '../utils/errors.js';
