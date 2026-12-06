import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { arsipElektronikService } from '../services/arsip-elektronik.service.js';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware.js';
import { permissionMiddleware } from '../middlewares/role.middleware.js';
import { uuidParamValidator } from '../middlewares/validate.middleware.js';
import { badanGalatValidasi } from '../utils/galat-validasi.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import {
    allowedSecurityClassifications,
    recordAccessService,
} from '../services/record-access.service.js';
import { preservationActivitySchema } from '../validators/preservation-activity.schemas.js';
import { preservationAttachmentOptions } from '../services/preservation-activity.service.js';
import { sensitiveLimiter } from '../middlewares/rate-limiter.middleware.js';

const router = Router();

// Validate all :id params as UUID
router.param('id', uuidParamValidator);
router.param('arsipId', uuidParamValidator);

// All routes require authentication
router.use(authMiddleware);

const optionalText = z.string().trim().max(1000).nullable().optional();
const electronicInputSchema = z.object({
    arsipId: z.string().uuid(),
    fileAttachmentId: z.string().uuid(),
    sourceType: z.enum(['digitized', 'born_digital', 'received']).default('digitized'),
    scanCategory: z.enum(['paper', 'cartographic', 'photo', 'born_digital']).optional(),
    resolusiDPI: z.coerce.number().int().positive().max(2400).nullable().optional(),
    colorDepth: z.coerce.number().int().positive().max(64).nullable().optional(),
    jumlahHalaman: z.coerce.number().int().positive().max(100000).nullable().optional(),
    mediaAsal: z.string().trim().max(30).nullable().optional(),
    mediaTujuan: z.string().trim().max(30).nullable().optional(),
    tanggalDigitalisasi: z.string().date().nullable().optional(),
    alatDigitalisasi: z.string().trim().max(100).nullable().optional(),
    softwareDigitalisasi: z.string().trim().max(100).nullable().optional(),
    catatanKonversi: optionalText,
}).strict();

const verifySchema = z.object({
    status: z.enum(['verified', 'rejected'], 'Hasil verifikasi harus disetujui atau ditolak.'),
    catatan: z.string('Catatan verifikasi harus berupa teks.').max(2000, 'Catatan verifikasi maksimal 2000 karakter.').nullable().optional(),
});

const electronicUpdateSchema = electronicInputSchema.omit({
    arsipId: true,
    fileAttachmentId: true,
}).partial().strict();

const electronicListQuerySchema = z.object({
    formatFile: z.string().trim().max(20).optional(),
    statusVerifikasi: z.enum(['pending', 'verified', 'rejected']).optional(),
    mediaAsal: z.string().trim().max(30).optional(),
    unitKerjaId: z.string().trim().min(1).max(50).optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    eligibleForAutentikasi: z.enum(['true', 'false']).optional()
        .transform(value => value === 'true'),
}).strict();

async function canReadArsip(req: AuthRequest, arsipId: string): Promise<boolean> {
    const access = await recordAccessService.check(req.user, 'arsip', arsipId);
    return access.exists && access.allowed;
}

async function canMutateArsip(req: AuthRequest, arsipId: string): Promise<boolean> {
    const access = await recordAccessService.check(req.user, 'arsip', arsipId);
    return access.exists && access.mutable;
}

async function getAuthorizedRecord(
    req: AuthRequest,
    id: string,
    intent: 'read' | 'mutate' = 'read',
) {
    const record = await arsipElektronikService.findById(id);
    if (!record) return null;
    const authorized = intent === 'mutate'
        ? await canMutateArsip(req, record.arsipId)
        : await canReadArsip(req, record.arsipId);
    if (!authorized) return null;
    return record;
}

function validationError(res: Response, error: z.ZodError) {
    return res.status(400).json(badanGalatValidasi(error.issues));
}

// GET /api/arsip-elektronik — List all with filters
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const parsed = electronicListQuerySchema.safeParse(req.query);
        if (!parsed.success) return validationError(res, parsed.error);
        const query = parsed.data;
        const filters = {
            formatFile: query.formatFile,
            statusVerifikasi: query.statusVerifikasi,
            mediaAsal: query.mediaAsal,
            unitKerjaId: req.user?.role === 'super_admin'
                ? query.unitKerjaId
                : resolveUnitKerjaId(req) || undefined,
            page: query.page,
            limit: query.limit,
            eligibleForAutentikasi: query.eligibleForAutentikasi,
            securityClassifications: allowedSecurityClassifications(req.user),
        };
        const result = await arsipElektronikService.findAll(filters);
        res.json(result);
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-elektronik/stats — Statistics
router.get('/stats', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const stats = await arsipElektronikService.getStats(
            resolveUnitKerjaId(req) || undefined,
            allowedSecurityClassifications(req.user),
        );
        res.json(stats);
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-elektronik/pending — Pending verification queue
router.get('/pending', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
        const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
        if (!Number.isInteger(rawPage) || rawPage < 1 || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
            return res.status(400).json({ error: 'Validation Error', code: 'VALIDATION_ERROR', message: 'Parameter paginasi tidak valid.' });
        }
        const page = rawPage;
        const limit = rawLimit;
        const result = await arsipElektronikService.findPendingVerification(
            page,
            limit,
            resolveUnitKerjaId(req) || undefined,
            allowedSecurityClassifications(req.user),
        );
        res.json(result);
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-elektronik/arsip/:arsipId — Get e-metadata by arsip ID
router.get('/arsip/:arsipId', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const arsipId = String(req.params.arsipId);
        if (!(await canReadArsip(req, arsipId))) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const data = await arsipElektronikService.findByArsipId(arsipId);
        res.json({ data });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-elektronik/:id — Get single record
router.get('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        const record = await getAuthorizedRecord(req, id);
        if (!record) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        res.json(record);
    } catch (error) {
        next(error);
    }
});

// POST /api/arsip-elektronik — Create e-metadata
router.post('/', permissionMiddleware('arsip', 'create'), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const parsed = electronicInputSchema.safeParse(req.body);
        if (!parsed.success) return validationError(res, parsed.error);
        if (!(await canMutateArsip(req, parsed.data.arsipId))) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const result = await arsipElektronikService.create(parsed.data, req.user!.id, {
            userId: req.user?.id,
            userEmail: req.user?.email,
            ipAddress: req.ip,
        });
        res.status(201).json(result);
    } catch (error) {
        if (hasPostgresErrorCode(error, '23505', 'arsip_elektronik_attachment_unique')) {
            return res.status(409).json({ error: 'Electronic metadata already exists', message: 'Berkas ini sudah memiliki metadata elektronik.' });
        }
        next(error);
    }
});

// PUT /api/arsip-elektronik/:id — Update metadata
router.put('/:id', permissionMiddleware('arsip', 'update'), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        const record = await getAuthorizedRecord(req, id, 'mutate');
        if (!record) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const parsed = electronicUpdateSchema.safeParse(req.body);
        if (!parsed.success) return validationError(res, parsed.error);
        const result = await arsipElektronikService.update(id, parsed.data, {
            userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip,
        });
        res.json(result);
    } catch (error) { next(error); }
});

// POST /api/arsip-elektronik/:id/verify — Verify/reject document
router.post('/:id/verify', permissionMiddleware('arsip', 'update'), sensitiveLimiter, async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        if (!(await getAuthorizedRecord(req, id, 'mutate'))) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const parsed = verifySchema.safeParse(req.body);
        if (!parsed.success) return validationError(res, parsed.error);
        const { status, catatan } = parsed.data;
        const userId = req.user?.id || 'system';
        const result = await arsipElektronikService.verify(id, userId, status, catatan ?? undefined, {
            userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip,
        });
        if (!result) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        res.json(result);
    } catch (error) { next(error); }
});

// POST /api/arsip-elektronik/:id/preservasi — Add preservation action tracking
router.get('/:id/preservasi/options', permissionMiddleware('arsip', 'update'), async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        if (!(await getAuthorizedRecord(req, id, 'mutate'))) return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        res.json(await preservationAttachmentOptions(id));
    } catch (error) { next(error); }
});

router.post('/:id/preservasi', permissionMiddleware('arsip', 'update'), sensitiveLimiter, async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        if (!(await getAuthorizedRecord(req, id, 'mutate'))) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const parsed = preservationActivitySchema.safeParse(req.body);
        if (!parsed.success) return validationError(res, parsed.error);
        const userId = req.user!.id;

        const result = await arsipElektronikService.addPreservationAction({
            arsipElektronikId: id,
            ...parsed.data,
            performedBy: userId,
        }, {
            userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip,
        });

        res.status(201).json(result);
    } catch (error) { next(error); }
});

// GET /api/arsip-elektronik/:id/preservasi — Get preservation history
router.get('/:id/preservasi', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        if (!(await getAuthorizedRecord(req, id))) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const history = await arsipElektronikService.getPreservationHistory(id);
        res.json(history);
    } catch (error) {
        next(error);
    }
});

// DELETE /api/arsip-elektronik/:id
router.delete('/:id', permissionMiddleware('arsip', 'delete'), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        if (req.user?.role !== 'super_admin') {
            return res.status(403).json({ error: 'Only super_admin may remove unverified metadata', message: 'Hanya Super Admin yang dapat menghapus metadata yang belum diverifikasi.' });
        }
        if (!(await getAuthorizedRecord(req, id, 'mutate'))) {
            return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        }
        const deleted = await arsipElektronikService.delete(id, {
            userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip,
        });
        if (!deleted) return res.status(404).json({ error: 'Record not found', message: 'Data tidak ditemukan.' });
        res.json({ success: true });
    } catch (error) { next(error); }
});

export default router;
