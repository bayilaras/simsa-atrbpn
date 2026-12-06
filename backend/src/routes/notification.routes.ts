import { NextFunction, Router, Response } from 'express';
import { notificationService } from '../services/notification.service.js';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware.js';
import { validateBody, validateQuery } from '../middlewares/validate.middleware.js';
import {
    markAllReadSchema,
    notificationIdSchema,
    notificationUnitScopeQuerySchema,
} from '../validators/schemas.js';
import { createLogger } from '../utils/logger.js';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';

const log = createLogger('NotificationRoutes');

const router = Router();

function resolveValidatedNotificationUnit(req: AuthRequest, res: Response): string | null {
    if (req.user?.role === 'super_admin') {
        return res.locals.validatedQuery?.unitKerjaId || null;
    }
    return resolveUnitKerjaId(req) || req.user?.unitKerjaId || null;
}

// All routes require authentication
router.use(authMiddleware);

router.get('/', async (req: AuthRequest, res: Response) => {
    try {
        const { limit } = req.query;
        // Use user's unitKerjaId if not provided in query (or override if strict)
        // For now, allow query param but default to user's
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const userId = req.user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const rawLimit = typeof limit === 'string' && /^\d+$/.test(limit) ? Number(limit) : 10;
        const boundedLimit = Math.min(100, Math.max(1, rawLimit));

        const result = await notificationService.getAllNotifications(
            unitKerjaId,
            userId,
            boundedLimit,
            allowedSecurityClassifications(req.user),
            req.user?.role || 'user',
            req.user,
        );

        res.json(result);
    } catch (error) {
        log.error({ err: error }, 'Error fetching notifications:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/count', async (req: AuthRequest, res: Response) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const userId = req.user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const counts = await notificationService.getNotificationCount(
            unitKerjaId,
            userId,
            allowedSecurityClassifications(req.user),
            req.user?.role || 'user',
            req.user,
        );
        res.json(counts);
    } catch (error) {
        log.error({ err: error }, 'Error fetching notification count:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/surat-masuk', async (req: AuthRequest, res: Response) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const userId = req.user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const notifications = await notificationService.getPendingSuratMasuk(
            unitKerjaId,
            userId,
            allowedSecurityClassifications(req.user),
        );
        res.json({ notifications });
    } catch (error) {
        log.error({ err: error }, 'Error fetching surat masuk notifications:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/arsip', validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response) => {
    try {
        const { daysAhead } = req.query;
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const userId = req.user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const notifications = await notificationService.getExpiringArchives(
            unitKerjaId,
            userId,
            daysAhead ? parseInt(daysAhead as string) : 30,
            allowedSecurityClassifications(req.user),
        );
        res.json({ notifications });
    } catch (error) {
        log.error({ err: error }, 'Error fetching arsip notifications:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.patch(
    '/:id/read',
    validateQuery(notificationUnitScopeQuerySchema),
    async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const { id } = req.params;
        const userId = req.user?.id;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const parsedId = notificationIdSchema.safeParse(id);
        if (!parsedId.success) {
            res.status(400).json({ error: 'Format ID notifikasi tidak valid' });
            return;
        }
        const unitKerjaId = resolveValidatedNotificationUnit(req, res);
        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        await notificationService.markCurrentAsRead({
            unitKerjaId,
            userId,
            securityClassifications: allowedSecurityClassifications(req.user),
            userRole: req.user?.role || 'user',
            user: req.user,
        }, [parsedId.data]);
        res.json({ success: true, message: 'Notifikasi ditandai sudah dibaca.' });
    } catch (error) {
        next(error);
    }
    },
);

router.patch(
    '/read-all',
    validateQuery(notificationUnitScopeQuerySchema),
    validateBody(markAllReadSchema),
    async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const userId = req.user?.id;
        const { notificationIds } = req.body;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const unitKerjaId = resolveValidatedNotificationUnit(req, res);
        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        await notificationService.markCurrentAsRead({
            unitKerjaId,
            userId,
            securityClassifications: allowedSecurityClassifications(req.user),
            userRole: req.user?.role || 'user',
            user: req.user,
        }, notificationIds);
        res.json({ success: true, message: 'Semua notifikasi ditandai sudah dibaca.' });
    } catch (error) {
        next(error);
    }
    },
);

export const notificationRoutes = router;
