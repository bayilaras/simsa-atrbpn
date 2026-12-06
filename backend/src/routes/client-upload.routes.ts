import { NextFunction, Router, Response } from 'express';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware.js';
import { sensitiveLimiter, uploadLimiter } from '../middlewares/rate-limiter.middleware.js';
import { isTrustedOrigin } from '../config/trusted-origins.js';
import { createLogger } from '../utils/logger.js';
import { canWriteMiddleware, roleMiddleware } from '../middlewares/role.middleware.js';
import { ARCHIVE_UPLOAD_MAX_BYTES } from '../config/archive-upload.js';
import regulatoryRuleSetService, {
    REGULATORY_SOURCE_MAX_BYTES,
} from '../services/regulatory-rule-set.service.js';
import {
    clientBlobUploadService,
    parseArsipUploadPath,
    parsePenyusutanEvidencePath,
    type ClientBlobPurpose,
} from '../services/client-blob-upload.service.js';
import { arsipAttachmentUploadService } from '../services/arsip-attachment-upload.service.js';
import { penyusutanService } from '../services/penyusutan.service.js';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { assertValidBlobCallbackOrigin } from '../config/blob-storage.js';
import { ServiceUnavailableError, ValidationError } from '../utils/errors.js';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';

const log = createLogger('ClientUploadRoutes');

const router = Router();
const REGULATORY_SOURCE_PATH = /^regulatory-sources\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([^/\\]+\.pdf)$/i;
const LETTER_UPLOAD_PATH = /^surat-(masuk|keluar)\/([^/\\\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]{1,196}\.pdf)$/i;
const MAX_UPLOAD_FILENAME_LENGTH = 200;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function resolveExplicitCallbackUrl(requestPathname: string): string | undefined {
    const safePath = requestPathname.startsWith('/') ? requestPathname : '/api/client-upload';
    const configuredOrigin = process.env.VERCEL_BLOB_CALLBACK_URL?.trim();
    if (configuredOrigin) {
        assertValidBlobCallbackOrigin(configuredOrigin);
        return `${configuredOrigin}${safePath}`;
    }
    if (process.env.VERCEL !== '1' && process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableError('Konfigurasi callback penyimpanan berkas belum siap.');
    }
    if (
        process.env.VERCEL === '1'
        && process.env.VERCEL_ENV === 'production'
        && !process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
        && process.env.BETTER_AUTH_URL?.trim()
    ) {
        try {
            const fallback = new URL(process.env.BETTER_AUTH_URL.trim());
            if (fallback.protocol === 'https:') {
                return `${fallback.origin}${safePath}`;
            }
        } catch {
            // Fall through to @vercel/blob default resolution.
        }
    }
    return undefined;
}

function regulatoryClientPayload(value: string | null): { ruleSetId: string } | null {
    if (!value) return null;
    try {
        const parsed = JSON.parse(value);
        if (
            parsed
            && typeof parsed === 'object'
            && parsed.purpose === 'regulatory-source'
            && typeof parsed.ruleSetId === 'string'
        ) {
            return { ruleSetId: parsed.ruleSetId };
        }
    } catch {
        // A malformed payload is rejected below without reflecting its value.
    }
    return null;
}

function penyusutanEvidenceClientPayload(value: string | null): { penyusutanId: string; arsipId: string } | null {
    if (!value) return null;
    try {
        const parsed = JSON.parse(value);
        if (
            parsed
            && typeof parsed === 'object'
            && parsed.purpose === 'penyusutan-evidence'
            && typeof parsed.penyusutanId === 'string'
            && typeof parsed.arsipId === 'string'
            && UUID_PATTERN.test(parsed.penyusutanId)
            && UUID_PATTERN.test(parsed.arsipId)
        ) {
            return {
                penyusutanId: parsed.penyusutanId.toLowerCase(),
                arsipId: parsed.arsipId.toLowerCase(),
            };
        }
    } catch {
        // Malformed payload is ignored and falls through to strict rejection.
    }
    return null;
}

function completedTokenPayload(value: string | null | undefined): {
    purpose: ClientBlobPurpose;
    userId: string;
    ruleSetId?: string;
    arsipId?: string;
    evidenceImages?: boolean;
} {
    try {
        const parsed = JSON.parse(value || 'null');
        if (
            parsed
            && typeof parsed === 'object'
            && ['surat_masuk', 'surat_keluar', 'regulatory_source', 'arsip'].includes(parsed.purpose)
            && typeof parsed.userId === 'string'
        ) {
            return {
                purpose: parsed.purpose,
                userId: parsed.userId,
                ruleSetId: typeof parsed.ruleSetId === 'string' ? parsed.ruleSetId : undefined,
                arsipId: typeof parsed.arsipId === 'string' ? parsed.arsipId : undefined,
                evidenceImages: parsed.evidenceImages === true,
            };
        }
    } catch {
        // The signed callback is still rejected when its application payload
        // is malformed; never create an unowned cleanup lease.
    }
    throw new Error('Upload completion payload is invalid');
}

const writeGuard = canWriteMiddleware();

function authorizeTokenGeneration(
    req: AuthRequest,
    res: Response,
    next: NextFunction,
) {
    if ((req.body as HandleUploadBody)?.type === 'blob.upload-completed') {
        // handleUpload verifies the Blob callback signature. Vercel cannot
        // carry an end-user session cookie when it posts this completion.
        return next();
    }
    if (req.headers['x-vercel-signature'] !== undefined) {
        return res.status(403).json({
            error: 'Forbidden',
            message: 'Header tanda tangan callback tidak diizinkan pada permintaan token unggah.',
        });
    }
    const originOrReferer = req.headers.origin || req.headers.referer;
    if (typeof originOrReferer === 'string' && originOrReferer.length > 0 && !isTrustedOrigin(originOrReferer)) {
        return res.status(403).json({
            error: 'Forbidden',
            message: 'Origin tidak diizinkan.',
        });
    }
    void authMiddleware(req, res, (error?: unknown) => {
        if (error) return next(error);
        return writeGuard(req, res, next);
    });
}

function limitTokenGeneration(req: AuthRequest, res: Response, next: NextFunction) {
    if ((req.body as HandleUploadBody)?.type === 'blob.upload-completed') return next();
    return uploadLimiter(req, res, next);
}

// Read-only receipt check: uploading bytes does not imply the signed callback
// has committed its owner-bound lease yet. Never claim or fetch the object here.
router.get('/status', authMiddleware as any, writeGuard, async (req: AuthRequest, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
        const { blobUrl, purpose } = req.query;
        if (typeof blobUrl !== 'string' || !blobUrl || blobUrl.length > 2048
            || typeof purpose !== 'string'
            || !['surat_masuk', 'surat_keluar', 'regulatory_source', 'arsip'].includes(purpose)) {
            throw new ValidationError('Locator dan tujuan unggahan diperlukan.');
        }
        if (purpose === 'regulatory_source' && req.user?.role !== 'super_admin') {
            return res.status(403).json({ error: 'Regulatory source upload requires super_admin.', message: 'Unggah sumber regulasi hanya dapat dilakukan Super Admin.' });
        }
        const status = await clientBlobUploadService.getReadiness({
            blobUrl, purpose: purpose as ClientBlobPurpose, uploadedBy: req.user!.id,
        });
        return res.json(status);
    } catch (error) {
        return next(error);
    }
});

// A scheduler can call this authenticated endpoint. Deletion is limited to
// expired callback-proven leases atomically reserved by the reconciler.
router.post(
    '/reconcile',
    authMiddleware as any,
    roleMiddleware(['super_admin']),
    sensitiveLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
        try {
            const rawLimit = req.body?.limit;
            if (rawLimit !== undefined && (typeof rawLimit !== 'number' || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 200)) {
                throw new ValidationError('Batas rekonsiliasi harus berupa bilangan bulat antara 1 dan 200.');
            }
            const result = await clientBlobUploadService.cleanupExpired(rawLimit ?? 50);
            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    },
);

/**
 * POST /api/client-upload
 * Handles Vercel Blob client-side upload token generation.
 * The @vercel/blob/client `upload()` function on the frontend calls this endpoint
 * to get a secure token, then uploads the file directly to Blob storage,
 * bypassing the 4.5MB serverless function body limit.
 */
router.post('/', authorizeTokenGeneration, limitTokenGeneration, async (req: AuthRequest, res: Response) => {
    try {
        const body = req.body as HandleUploadBody;
        if (
            body?.type === 'blob.generate-client-token'
            && body.payload.pathname.startsWith('regulatory-sources/')
            && req.user?.role !== 'super_admin'
        ) {
            return res.status(403).json({ error: 'Regulatory source upload requires super_admin.', message: 'Unggah sumber regulasi hanya dapat dilakukan Super Admin.' });
        }

        // Reconstruct a Web API Request object for handleUpload without trusting
        // raw multi-hop X-Forwarded-* values that can contain commas and break URL parsing.
        const safeUrl = new URL(req.originalUrl || '/api/client-upload', 'https://simsa.internal');
        const explicitCallbackUrl = body?.type === 'blob.generate-client-token'
            ? resolveExplicitCallbackUrl(safeUrl.pathname)
            : undefined;
        const rawBody = (req as AuthRequest & { rawBody?: string }).rawBody;

        const webRequest = new globalThis.Request(safeUrl.toString(), {
            method: 'POST',
            headers: Object.fromEntries(
                Object.entries(req.headers)
                    .filter(([, v]) => typeof v === 'string')
                    .map(([k, v]) => [k, v as string])
            ),
            body: typeof rawBody === 'string' ? rawBody : JSON.stringify(body),
        });

        const jsonResponse = await handleUpload({
            body,
            request: webRequest,
            onBeforeGenerateToken: async (pathname: string, clientPayload: string | null) => {
                const callbackOption = explicitCallbackUrl ? { callbackUrl: explicitCallbackUrl } : {};
                const evidencePayload = penyusutanEvidenceClientPayload(clientPayload);
                if (evidencePayload) {
                    const evidencePath = parsePenyusutanEvidencePath(pathname);
                    if (
                        req.user?.role !== 'super_admin'
                        || !evidencePath
                        || evidencePath.arsipId !== evidencePayload.arsipId
                        || evidencePath.fileName.length > MAX_UPLOAD_FILENAME_LENGTH
                    ) {
                        throw new Error('Penyusutan evidence upload is not permitted');
                    }
                    await penyusutanService.assertExecutionEvidenceUploadAllowed(
                        evidencePayload.penyusutanId,
                        evidencePayload.arsipId,
                        {
                            ...req.user,
                            unitKerjaId: req.user.unitKerjaId || '',
                            ipAddress: req.ip,
                        },
                        null,
                        allowedSecurityClassifications(req.user),
                    );
                    return {
                        allowedContentTypes: ['application/pdf', 'image/jpeg', 'image/png'],
                        maximumSizeInBytes: ARCHIVE_UPLOAD_MAX_BYTES,
                        addRandomSuffix: true,
                        allowOverwrite: false,
                        validUntil: Date.now() + 10 * 60 * 1000,
                        tokenPayload: JSON.stringify({
                            purpose: 'arsip',
                            arsipId: evidencePath.arsipId,
                            evidenceImages: true,
                            userId: req.user.id,
                        }),
                        ...callbackOption,
                    };
                }
                const archivePath = parseArsipUploadPath(pathname);
                if (archivePath) {
                    if (archivePath.fileName.length > MAX_UPLOAD_FILENAME_LENGTH) throw new Error('Archive upload filename is too long');
                    await arsipAttachmentUploadService.assertUploadAllowed(archivePath.arsipId, { userId: req.user?.id });
                    return {
                        allowedContentTypes: ['application/pdf'], maximumSizeInBytes: ARCHIVE_UPLOAD_MAX_BYTES,
                        addRandomSuffix: true, allowOverwrite: false, validUntil: Date.now() + 10 * 60 * 1000,
                        tokenPayload: JSON.stringify({ purpose: 'arsip', arsipId: archivePath.arsipId, userId: req.user?.id }),
                        ...callbackOption,
                    };
                }
                const regulatoryMatch = pathname.match(REGULATORY_SOURCE_PATH);
                if (regulatoryMatch) {
                    const [, ruleSetId, fileName] = regulatoryMatch;
                    const payload = regulatoryClientPayload(clientPayload);
                    if (
                        req.user?.role !== 'super_admin'
                        || !payload
                        || ruleSetId !== ruleSetId.toLowerCase()
                        || payload.ruleSetId.toLowerCase() !== ruleSetId.toLowerCase()
                        || pathname.includes('..')
                        || fileName.length > MAX_UPLOAD_FILENAME_LENGTH
                        || /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(fileName)
                    ) {
                        throw new Error('Regulatory source upload is not permitted');
                    }
                    await regulatoryRuleSetService.assertSourceDocumentUploadAllowed(ruleSetId);
                    log.info(
                        { userId: req.user.id, ruleSetId, folder: 'regulatory-sources' },
                        'Generating rule-set-bound regulatory source upload token',
                    );
                    return {
                        allowedContentTypes: ['application/pdf'],
                        maximumSizeInBytes: REGULATORY_SOURCE_MAX_BYTES,
                        addRandomSuffix: true,
                        allowOverwrite: false,
                        validUntil: Date.now() + 10 * 60 * 1000,
                        tokenPayload: JSON.stringify({
                            purpose: 'regulatory_source',
                            ruleSetId,
                            userId: req.user.id,
                            userEmail: req.user.email,
                        }),
                        ...callbackOption,
                    };
                }

                if (
                    !LETTER_UPLOAD_PATH.test(pathname) ||
                    pathname.includes('..')
                ) {
                    throw new Error('Upload pathname is not permitted');
                }
                // User is already authenticated via authMiddleware. The pathname
                // starts with the user's file name, so only its folder is logged.
                log.info(
                    { userId: req.user?.id, folder: pathname.split('/')[0] },
                    'Generating client upload token'
                );

                return {
                    allowedContentTypes: ['application/pdf'],
                    maximumSizeInBytes: ARCHIVE_UPLOAD_MAX_BYTES,
                    addRandomSuffix: true,
                    allowOverwrite: false,
                    validUntil: Date.now() + 10 * 60 * 1000,
                    tokenPayload: JSON.stringify({
                        purpose: pathname.toLowerCase().startsWith('surat-masuk/')
                            ? 'surat_masuk'
                            : 'surat_keluar',
                        userId: req.user?.id,
                        userEmail: req.user?.email,
                    }),
                    ...callbackOption,
                };
            },
            onUploadCompleted: async ({ blob, tokenPayload }) => {
                const payload = completedTokenPayload(tokenPayload);
                if (payload.purpose === 'arsip') {
                    const archivePath = payload.evidenceImages
                        ? parsePenyusutanEvidencePath(blob.pathname)
                        : parseArsipUploadPath(blob.pathname);
                    if (!archivePath || !payload.arsipId || archivePath.arsipId !== payload.arsipId) {
                        throw new Error('Archive upload completion is not bound to its archive');
                    }
                }
                if (payload.purpose === 'regulatory_source') {
                    const match = blob.pathname.match(REGULATORY_SOURCE_PATH);
                    if (!match || payload.ruleSetId?.toLowerCase() !== match[1].toLowerCase()) {
                        throw new Error('Regulatory upload completion is not bound to its rule set');
                    }
                }
                await clientBlobUploadService.recordCompletedUpload({
                    blobUrl: blob.url,
                    pathname: blob.pathname,
                    purpose: payload.purpose,
                    uploadedBy: payload.userId,
                });
            },
        });

        res.json(jsonResponse);
    } catch (error: any) {
        log.error({ err: error }, 'Client upload handler error');
        if (error instanceof ServiceUnavailableError || publicErrorStatus(error) === 503) {
            res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
            return;
        }
        res.status(400).json({
            error: 'Upload request rejected',
            message: 'Berkas tidak dapat diunggah. Pastikan berkas berformat PDF dan namanya tidak memuat dua titik berurutan (".."), lalu coba lagi.',
            code: 'CLIENT_UPLOAD_REJECTED',
        });
    }
});

export default router;
