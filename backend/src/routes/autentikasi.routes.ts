import { NextFunction, Response, Router } from 'express';
import multer from 'multer';
import { autentikasiService } from '../services/autentikasi.service.js';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware.js';
import { HashVerificationService } from '../services/hash-verification.service.js';
import { canWriteMiddleware, roleMiddleware } from '../middlewares/role.middleware.js';
import { validateBody, validateQuery, uuidParamValidator } from '../middlewares/validate.middleware.js';
import { createAutentikasiSchema, queryAutentikasiSchema } from '../validators/schemas.js';
import { recordAccessService, readRefKey, requiresExplicitAccessGrant } from '../services/record-access.service.js';
import auditLogService from '../services/audit-log.service.js';
import { contentDisposition } from '../utils/content-disposition.js';
import { exportLimiter, sensitiveLimiter, uploadLimiter } from '../middlewares/rate-limiter.middleware.js';
import { createLogger } from '../utils/logger.js';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';
import { boundedMulterLimits } from '../utils/upload-security.js';

const log = createLogger('AutentikasiRoutes');
const router = Router();
const VERIFY_PDF_LIMIT_BYTES = 10 * 1024 * 1024;
const PDF_MAGIC = Buffer.from('%PDF-');
const verificationUpload = multer({
    storage: multer.memoryStorage(),
    limits: boundedMulterLimits({ fileSize: VERIFY_PDF_LIMIT_BYTES, files: 1, fields: 2, fieldSize: 4 * 1024 }),
    fileFilter: (_req, file, callback) => {
        if (file.mimetype !== 'application/pdf' || !file.originalname.toLowerCase().endsWith('.pdf')) {
            callback(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname));
            return;
        }
        callback(null, true);
    },
});

function receiveVerificationPdf(req: AuthRequest, res: Response, next: NextFunction) {
    verificationUpload.single('file')(req, res, (error: unknown) => {
        if (error) {
            const isTooLarge = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE';
            const message = isTooLarge
                ? 'Ukuran PDF melebihi batas 10 MB'
                : 'Hanya satu file PDF yang diperbolehkan';
            res.status(isTooLarge ? 413 : 400).json({ message });
            return;
        }
        next();
    });
}

router.use(authMiddleware);
// Autentikasi currently has no mandatory unit dimension. Restrict the module
// until its records and generated PDFs can be scoped without cross-unit leaks.
router.use(roleMiddleware(['super_admin']));

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

// GET /api/autentikasi
router.get('/', validateQuery(queryAutentikasiSchema), async (req: AuthRequest, res, next) => {
    try {
        const query = res.locals.validatedQuery || {};
        const result = await autentikasiService.findAll(query);
        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// GET /api/autentikasi/:id
router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const result = await autentikasiService.findById(id as string, req.user);
        if (!result) {
            return res.status(404).json({ error: 'Autentikasi not found', message: 'Data autentikasi tidak ditemukan.' });
        }
        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// POST /api/autentikasi
router.post('/',
    canWriteMiddleware(),
    sensitiveLimiter,
    validateBody(createAutentikasiSchema),
    async (req: AuthRequest, res, next) => {
        try {
            // Authenticating an item writes to its parent archive, so a
            // controlled parent needs a manage grant like other archive
            // mutations. Disposal or hold state does not block authentication.
            const parentIds = await autentikasiService.findParentArsipIds(req.body.itemArsipIds);
            const hasBatchCheck = typeof (recordAccessService as { checkOwnerBatch?: unknown }).checkOwnerBatch === 'function';
            if (hasBatchCheck && parentIds.length > 0) {
                const batchMap = await recordAccessService.checkOwnerBatch(
                    req.user,
                    parentIds.map((arsipId) => ({ entityType: 'arsip' as const, entityId: arsipId })),
                );
                for (const arsipId of parentIds) {
                    const access = batchMap.get(`arsip:${arsipId.toLowerCase()}`);
                    const canManage = Boolean(access?.allowed) && (
                        !requiresExplicitAccessGrant(access?.classification)
                        || access?.grantAccessMode === 'manage'
                    );
                    if (!canManage) {
                        return res.status(404).json({ error: 'Sebagian item arsip tidak ditemukan atau tidak dapat diakses' });
                    }
                }
            } else {
                for (const arsipId of parentIds) {
                    const access = await recordAccessService.check(req.user, 'arsip', arsipId);
                    const canManage = access.allowed && (
                        !requiresExplicitAccessGrant(access.classification)
                        || access.grantAccessMode === 'manage'
                    );
                    if (!canManage) {
                        return res.status(404).json({ error: 'Sebagian item arsip tidak ditemukan atau tidak dapat diakses' });
                    }
                }
            }

            const result = await autentikasiService.create({
                ...req.body,
                userId: req.user!.id,
            }, {
                userId: req.user!.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
            });

            res.status(201).json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// GET /api/autentikasi/:id/pdf
router.get('/:id/pdf', exportLimiter, async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const result = await autentikasiService.getPdfStream(id as string, {
            userId: req.user!.id,
            userEmail: req.user?.email,
            ipAddress: req.ip,
        }, req.user);

        if (!result) {
            return res.status(404).json({ error: 'PDF not found', message: 'Berkas PDF berita acara tidak ditemukan.' });
        }

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition('attachment', result.fileName, 'berita-acara-autentikasi.pdf'));
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const onClose = () => {
            if (!res.writableFinished && !(result.stream as any).destroyed) {
                result.stream.destroy();
            }
        };
        res.once('close', onClose);
        result.stream.on('error', (error) => {
            log.error({ err: error }, 'Autentikasi PDF stream failed');
            if (res.headersSent) res.destroy();
            else next(error);
        });
        result.stream.pipe(res);
    } catch (error) {
        next(error);
    }
});

router.post(
    '/verify',
    uploadLimiter,
    receiveVerificationPdf,
    async (req: AuthRequest, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({ message: 'File wajib diupload' });
            }
            if (!req.file.buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
                return res.status(400).json({ message: 'Signature PDF tidak valid' });
            }
            const result = await HashVerificationService.verifyUploadedBuffer(req.file.buffer);
            if (result?.status === 'AUTHENTIC' && result.data?.arsipId) {
                const access = await recordAccessService.check(req.user, 'arsip', result.data.arsipId);
                if (typeof auditLogService?.logActionOrThrow === 'function') {
                    await auditLogService.logActionOrThrow({
                        userId: req.user?.id,
                        userEmail: req.user?.email,
                        ipAddress: req.ip,
                        action: 'view',
                        entityType: 'autentikasi',
                        entityId: result.data.arsipId,
                        changes: { operation: 'verify_pdf_hash', status: result.status, allowed: Boolean(access?.allowed) },
                    }).catch(() => undefined);
                }
                if (!access?.allowed) {
                    return res.json({
                        status: 'RESTRICTED',
                        message: 'Arsip terverifikasi ditemukan, tetapi memerlukan izin akses aktif untuk melihat rincian.',
                    });
                }
            }
            res.json(result);
        } catch (error) {
            log.error({ err: error }, 'Failed to verify autentikasi PDF');
            if (publicErrorStatus(error) === 503) {
                return res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
            }
            res.status(500).json({ message: 'Gagal memverifikasi arsip' });
        }
    }
);

export default router;
