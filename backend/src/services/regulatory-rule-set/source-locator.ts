import { createHash } from 'node:crypto';
import { ValidationError } from '../../utils/errors';

export function sourceLocatorFingerprint(
    blobUrl: string | null | undefined,
    generation?: string | null,
): string | null {
    if (!blobUrl) return null;
    const immutableIdentity = generation ? `${blobUrl}#generation=${generation}` : blobUrl;
    return createHash('sha256').update(immutableIdentity, 'utf8').digest('hex');
}

/**
 * Validate that a private object locator is bound specifically to this rule
 * set. This rejects public/signed URLs, encoded separators, and cross-rule-set
 * substitution.
 */
export function assertRegulatorySourceBlobLocator(ruleSetId: string, candidate: string): string {
    let url: URL;
    try {
        url = new URL(candidate);
    } catch {
        throw new ValidationError('Locator Blob PDF sumber tidak valid.');
    }
    if (
        url.protocol !== 'https:'
        || !url.hostname.endsWith('.private.blob.vercel-storage.com')
        || url.username
        || url.password
        || url.port
        || url.search
        || url.hash
    ) {
        throw new ValidationError('PDF sumber harus berada pada penyimpanan privat tanpa URL akses sementara.');
    }
    if (/%2f|%5c|%2e/i.test(url.pathname)) {
        throw new ValidationError('Path Blob PDF sumber mengandung encoding yang tidak diizinkan.');
    }
    const rawSegments = url.pathname.split('/');
    if (rawSegments.length !== 4 || rawSegments[0] !== '') {
        throw new ValidationError('Path Blob PDF sumber tidak sesuai namespace regulasi.');
    }
    let folder: string;
    let boundRuleSetId: string;
    let objectName: string;
    try {
        [, folder, boundRuleSetId, objectName] = rawSegments.map(decodeURIComponent);
    } catch {
        throw new ValidationError('Path Blob PDF sumber tidak dapat dibaca.');
    }
    if (
        folder !== 'regulatory-sources'
        || boundRuleSetId !== ruleSetId.toLowerCase()
        || !objectName
        || objectName === '.'
        || objectName === '..'
        || /[\\/\u0000-\u001f\u007f]/.test(objectName)
    ) {
        throw new ValidationError('Blob PDF sumber tidak terikat pada versi aturan ini.');
    }
    return url.href;
}

export function assertRegulatorySourceObjectGeneration(
    blobUrl: string,
    generation: string | null | undefined,
): string | undefined {
    if (blobUrl.startsWith('gs://')) {
        throw new ValidationError('Locator Cloud Storage PDF sumber tidak didukung.');
    }
    if (generation) {
        throw new ValidationError('Generasi objek tidak boleh dipasang pada sumber Vercel Blob.');
    }
    return undefined;
}

export function safeRegulatorySourceFileName(originalName: string): string {
    const normalized = originalName
        .normalize('NFKC')
        .replace(/[\\/\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_')
        .replace(/\.{2,}/g, '.')
        .trim();
    const withExtension = normalized.toLowerCase().endsWith('.pdf')
        ? normalized
        : `${normalized || 'source-document'}.pdf`;
    return withExtension.slice(-240);
}
