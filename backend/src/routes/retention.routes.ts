import { Router, Response } from 'express';
import { arsipService } from '../services/arsip.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware, permissionMiddleware } from '../middlewares/role.middleware';
import { canAccessUnit, Role } from '../config/permissions';
import { validateBody, validateIdParam, validateQuery } from '../middlewares/validate.middleware';
import { legalHoldActionSchema } from '../validators/schemas';
import { exportLimiter, sensitiveLimiter } from '../middlewares/rate-limiter.middleware';
import { auditExport } from '../services/export-audit';
import { createLogger } from '../utils/logger';
import {
    allowedSecurityClassifications,
    canManageRegardlessOfState,
    recordAccessService,
} from '../services/record-access.service.js';
import { resolveEffectiveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { daftarQuerySchema, disposalReportBodySchema } from '../validators/daftar-query.schemas.js';

const log = createLogger('RetentionRoutes');

const router = Router();

router.use(authMiddleware);

function resolveScopedUnit(
    req: AuthRequest,
    res: Response,
    source: 'query' | 'body' = 'query',
): string | null {
    const requestedUnit = source === 'body'
        ? req.body?.unitKerjaId
        : req.query.unitKerjaId;
    const callerRole = (req.user?.role || 'user') as Role;
    const unitKerjaId = resolveEffectiveUnitKerjaId(
        callerRole,
        req.user?.unitKerjaId,
        typeof requestedUnit === 'string' ? requestedUnit : null,
    );

    if (!unitKerjaId) {
        res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        return null;
    }

    if (!canAccessUnit(callerRole, req.user?.unitKerjaId || null, unitKerjaId)) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke unit kerja tersebut' });
        return null;
    }

    return unitKerjaId;
}

router.get('/summary', async (req: AuthRequest, res: Response, next) => {
    try {
        const unitKerjaId = resolveScopedUnit(req, res);
        if (!unitKerjaId) return;

        const summary = await arsipService.getRetentionSummary(
            unitKerjaId as string,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: summary });
    } catch (error) {
        log.error({ err: error }, 'Error fetching retention summary:');
        next(error);
    }
});

router.get('/candidates', validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const unitKerjaId = resolveScopedUnit(req, res);
        if (!unitKerjaId) return;
        const { hasilAkhir, status, page, limit } = req.query;

        const result = await arsipService.getDisposalCandidates(
            unitKerjaId as string,
            {
                hasilAkhir: hasilAkhir as 'Musnah' | 'Permanen' | 'Dinilai Kembali' | undefined,
                status: status as 'kadaluarsa' | 'akan_kadaluarsa' | 'inaktif' | undefined,
                page: page ? parseInt(page as string) : 1,
                limit: limit ? parseInt(limit as string) : 20,
                securityClassifications: allowedSecurityClassifications(req.user),
            }
        );

        res.json({ success: true, ...result });
    } catch (error) {
        log.error({ err: error }, 'Error fetching disposal candidates:');
        next(error);
    }
});

router.post('/disposal-report', permissionMiddleware('arsip', 'export'), validateBody(disposalReportBodySchema), exportLimiter, async (req: AuthRequest, res: Response, next) => {
    try {
        const unitKerjaId = resolveScopedUnit(req, res, 'body');
        if (!unitKerjaId) return;
        const { archiveIds } = req.body;

        const reportData = await arsipService.generateDisposalReportData(
            unitKerjaId,
            archiveIds,
            allowedSecurityClassifications(req.user),
        );
        await auditExport(req, {
            source: 'retensi',
            type: 'arsip',
            format: 'json',
            filters: { unitKerjaId, archiveCount: Array.isArray(archiveIds) ? archiveIds.length : 0 },
        });

        res.json({ success: true, data: reportData });
    } catch (error) {
        log.error({ err: error }, 'Error generating disposal report:');
        next(error);
    }
});

router.get('/lifecycle', async (req: AuthRequest, res: Response, next) => {
    try {
        const unitKerjaId = resolveScopedUnit(req, res);
        if (!unitKerjaId) return;

        const lifecycle = await arsipService.getLifecycleNotifications(
            unitKerjaId as string,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: lifecycle });
    } catch (error) {
        log.error({ err: error }, 'Error fetching lifecycle notifications:');
        next(error);
    }
});

// GET /api/retention/holds - Active legal holds for a scoped unit.
router.get('/holds', async (req: AuthRequest, res: Response, next) => {
    try {
        const unitKerjaId = resolveScopedUnit(req, res);
        if (!unitKerjaId) return;

        const holds = await arsipService.getLegalHolds(
            unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: holds });
    } catch (error) {
        next(error);
    }
});

// PUT /api/retention/:id/hold - Suspend retention/disposal with a mandatory reason.
router.put(
    '/:id/hold',
    validateIdParam(),
    canWriteMiddleware(),
    sensitiveLimiter,
    validateBody(legalHoldActionSchema),
    async (req: AuthRequest, res: Response, next) => {
        try {
            const unitKerjaId = resolveScopedUnit(req, res, 'body');
            if (!unitKerjaId) return;

            // Bukan `mutable`: arsip dalam proses penyusutan justru yang perlu
            // ditahan. Layanan menolak arsip yang sudah ditahan atau dieksekusi.
            const access = await recordAccessService.check(req.user, 'arsip', String(req.params.id));
            if (!canManageRegardlessOfState(req.user, access) || access.unitKerjaId !== unitKerjaId) {
                return res.status(404).json({ error: 'Arsip tidak ditemukan' });
            }

            const result = await arsipService.placeLegalHold(
                String(req.params.id),
                unitKerjaId,
                req.body.reason,
                req.user?.id,
                { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            );

            res.json({ success: true, data: result.after });
        } catch (error) {
            next(error);
        }
    },
);

// PUT /api/retention/:id/release - Resume retention after a documented release.
router.put(
    '/:id/release',
    validateIdParam(),
    canWriteMiddleware(),
    sensitiveLimiter,
    validateBody(legalHoldActionSchema),
    async (req: AuthRequest, res: Response, next) => {
        try {
            const unitKerjaId = resolveScopedUnit(req, res, 'body');
            if (!unitKerjaId) return;

            // Bukan `mutable`: arsip yang ditahan selalu tidak `mutable`, sehingga
            // dengan syarat itu legal hold tidak pernah bisa dilepas.
            const access = await recordAccessService.check(req.user, 'arsip', String(req.params.id));
            if (!canManageRegardlessOfState(req.user, access) || access.unitKerjaId !== unitKerjaId) {
                return res.status(404).json({ error: 'Arsip tidak ditemukan' });
            }

            const result = await arsipService.releaseLegalHold(
                String(req.params.id),
                unitKerjaId,
                req.body.reason,
                req.user?.id,
                { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            );

            res.json({ success: true, data: result.after });
        } catch (error) {
            next(error);
        }
    },
);

export const retentionRoutes = router;
