
import { Router } from 'express';
import { layananArsipService } from '../services/layanan-arsip.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware, roleMiddleware, type Role } from '../middlewares/role.middleware';
import { validateBody, validateQuery, uuidParamValidator } from '../middlewares/validate.middleware';
import { createLayananArsipSchema, updateLayananStatusSchema } from '../validators/schemas';
import { resolveRecordUnitScope } from '../utils/record-unit-scope';
import { allowedSecurityClassifications } from '../services/record-access.service';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';

const router = Router();

// Roles allowed to see archive-service requests other than their own
const LAYANAN_REVIEWER_ROLES = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen', 'auditor'];
const LAYANAN_STATUS_MUTATOR_ROLES: Role[] = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'];

// Allowed status transitions — a closed request (selesai/ditolak) cannot be reopened
const LAYANAN_STATUS_TRANSITIONS: Record<string, string[]> = {
    diajukan: ['diproses', 'ditolak'],
    diproses: ['selesai', 'ditolak'],
    selesai: [],
    ditolak: [],
};

function resolveLayananAccess(req: AuthRequest) {
    return {
        unitScope: resolveRecordUnitScope(req),
        requesterId: req.user?.id,
        canReviewUnit: LAYANAN_REVIEWER_ROLES.includes(req.user?.role || ''),
        securityClassifications: allowedSecurityClassifications(req.user),
    };
}

router.use(authMiddleware);

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

// GET /api/layanan-arsip
router.get('/', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const { page, limit, status, jenisLayanan, myRequests } = req.query;

        const filters: any = {
            page: page ? Number(page) : 1,
            limit: limit ? Number(limit) : 20,
            status: status as string,
            jenisLayanan: jenisLayanan as string,
            callerUserId: req.user?.id,
        };

        // If 'myRequests' is true or user is not admin/archivist, only show their own requests
        if (myRequests === 'true' || !LAYANAN_REVIEWER_ROLES.includes(req.user?.role || '')) {
            filters.userId = req.user?.id;
        }

        const result = await layananArsipService.findAll(
            filters,
            resolveRecordUnitScope(req),
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// GET /api/layanan-arsip/:id
router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const result = await layananArsipService.findById(
            id as string,
            resolveLayananAccess(req),
        );
        if (!result) return res.status(404).json({ error: 'Data tidak ditemukan.' });
        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// POST /api/layanan-arsip
router.post('/', roleMiddleware(['staff']), validateBody(createLayananArsipSchema), async (req: AuthRequest, res, next) => {
    try {
        if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

        const result = await layananArsipService.create({
            ...req.body,
            diajukanOleh: req.user.id,
            status: 'diajukan'
        }, resolveRecordUnitScope(req), allowedSecurityClassifications(req.user), {
            userId: req.user.id,
            userEmail: req.user.email,
            ipAddress: req.ip,
        });

        res.status(201).json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// POST /api/layanan-arsip/:id/status
// Update status (Approve/Reject/Complete)
router.post(
    '/:id/status',
    canWriteMiddleware(),
    roleMiddleware(LAYANAN_STATUS_MUTATOR_ROLES),
    validateBody(updateLayananStatusSchema),
    async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const { status, notes } = req.body;

        if (!['diproses', 'selesai', 'ditolak'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status', message: 'Status tidak dikenali.' });
        }

        const unitScope = resolveRecordUnitScope(req);
        const existing = await layananArsipService.findById(
            id as string,
            resolveLayananAccess(req),
        );
        if (!existing) return res.status(404).json({ error: 'Data tidak ditemukan.' });
        if (existing.diajukanOleh && existing.diajukanOleh === req.user?.id) {
            return res.status(403).json({
                error: 'Forbidden',
                message: 'Pemohon tidak boleh menyetujui atau memproses permohonan layanannya sendiri.',
            });
        }

        if (!LAYANAN_STATUS_TRANSITIONS[existing.status]?.includes(status)) {
            return res.status(400).json({
                error: `Status tidak dapat diubah dari '${existing.status}' ke '${status}'`,
            });
        }

        const result = await layananArsipService.updateStatus(
            id as string,
            status,
            req.user?.id,
            notes,
            unitScope,
            existing.status,
            allowedSecurityClassifications(req.user),
            {
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
            },
        );

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
    },
);

export default router;
