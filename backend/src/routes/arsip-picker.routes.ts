import { Router, Request, Response, NextFunction } from 'express';
import { klasifikasiService } from '../services/klasifikasi.service';
import { arsipService } from '../services/arsip.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { createLogger } from '../utils/logger';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';

const log = createLogger('ArsipPickerRoutes');

const router = Router();

router.get('/klasifikasi/tree', authMiddleware, async (req: Request, res: Response, next: NextFunction) => {
    try {
        const tipe = typeof req.query.tipe === 'string' ? req.query.tipe : undefined;
        const tree = await klasifikasiService.getTree(tipe);
        res.setHeader('Cache-Control', 'private, max-age=60');
        res.json({ success: true, data: tree });
    } catch (error) {
        log.error({ err: error }, 'Error fetching klasifikasi tree:');
        next(error);
    }
});

router.get('/jra/:kode', authMiddleware, async (req: Request, res: Response) => {
    void req.params.kode;
    res.setHeader('Deprecation', 'true');
    res.setHeader('Link', '</api/jra>; rel="successor-version"');
    res.status(410).json({
        success: false,
        error: 'Legacy JRA code lookup is deprecated',
        message: 'Gunakan picker JRA aktif dan simpan jraItemId serta ruleSetId canonical. Pencocokan kode/prefix tidak boleh digunakan sebagai keputusan retensi.',
    });
});

router.post('/calculate-dates', authMiddleware, async (_req: Request, res: Response) => {
    res.setHeader('Deprecation', 'true');
    res.setHeader('Link', '</api/retention-governance>; rel="successor-version"');
    res.status(410).json({
        success: false,
        error: 'Free-text retention calculation is deprecated',
        message: 'Tanggal retensi dihitung server-side dari jraItemId/ruleSetId dan snapshot aturan terverifikasi pada arsip. Teks retensi tidak diterima sebagai sumber keputusan.',
    });
});

router.get('/lifecycle', authMiddleware, async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req);
        if (!unitKerjaId) {
            res.status(400).json({ success: false, error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const notifications = await arsipService.getLifecycleNotifications(
            unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: notifications });
    } catch (error) {
        log.error({ err: error }, 'Error fetching lifecycle notifications:');
        next(error);
    }
});

export default router;
