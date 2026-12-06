import { Router, Request, Response } from 'express';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { permissionMiddleware } from '../middlewares/role.middleware';
import { klasifikasiService } from '../services/klasifikasi.service';
import { createLogger } from '../utils/logger';
import { randomUUID } from 'node:crypto';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { katalogQuerySchema, klasifikasiBodySchema } from '../validators/katalog-aturan.schemas';

const log = createLogger('KlasifikasiRoutes');

const router = Router();

// Rule catalogs are reference data, not records. Unlike the global /api
// no-store policy, the browser may keep a copy but must revalidate it on every
// request (Express ETag -> 304), so a newly published edition is never stale.
const CATALOG_CACHE_CONTROL = 'private, no-cache';

// Editions other than the active one are opened only in the super_admin editor.
const readsInactiveRuleSets = (req: AuthRequest) => req.user?.role === 'super_admin';

// Apply auth middleware to all routes
router.use(authMiddleware);

router.get('/', validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const { tipe, search, format, ruleSetId, scope } = req.query;
        const organizationalScope = (scope === 'kanwil' || scope === 'kantah')
            ? scope
            : 'kementerian';

        if (format === 'tree') {
            const tree = await klasifikasiService.getTree(
                tipe as string,
                ruleSetId as string,
                organizationalScope,
                readsInactiveRuleSets(req),
            );
            res.setHeader('Cache-Control', CATALOG_CACHE_CONTROL);
            return res.json({ success: true, data: tree });
        }

        const data = await klasifikasiService.getAll({
            tipe: tipe as string,
            search: search as string,
            ruleSetId: ruleSetId as string,
            organizationalScope,
            includeInactive: readsInactiveRuleSets(req),
        });

        res.setHeader('Cache-Control', CATALOG_CACHE_CONTROL);
        res.json({ success: true, data });
    } catch (error) {
        log.error({ err: error }, 'Error fetching klasifikasi:');
        next(error);
    }
});

router.get('/stats', validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const organizationalScope = (req.query.scope === 'kanwil' || req.query.scope === 'kantah')
            ? req.query.scope
            : 'kementerian';
        const stats = await klasifikasiService.getStats(
            req.query.ruleSetId as string,
            readsInactiveRuleSets(req),
            organizationalScope,
        );
        res.json({ success: true, data: stats });
    } catch (error) {
        log.error({ err: error }, 'Error fetching stats:');
        next(error);
    }
});

router.get('/:kode', validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const kode = req.params.kode as string;
        const ruleSetId = req.query.ruleSetId as string;
        const scope = req.query.scope === 'kanwil' || req.query.scope === 'kantah'
            ? req.query.scope
            : 'kementerian';
        const item = await klasifikasiService.getByKode(kode, ruleSetId, scope, readsInactiveRuleSets(req));

        if (!item) {
            return res.status(404).json({ error: 'Klasifikasi not found', message: 'Klasifikasi tidak ditemukan.' });
        }

        // Also get children
        const children = await klasifikasiService.getChildren(kode, ruleSetId, scope, readsInactiveRuleSets(req));

        res.json({ success: true, data: { ...item, children } });
    } catch (error) {
        log.error({ err: error }, 'Error fetching klasifikasi:');
        next(error);
    }
});

router.post('/', permissionMiddleware('klasifikasi', 'create'), validateBody(klasifikasiBodySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const {
            ruleSetId, kode, sourceCode, sourceRecordKey, organizationalScope,
            jenis, keterangan, kategori, parentKode, tipe, level, isSelectable, sourcePage,
        } = req.body;

        if (!ruleSetId || !kode || !jenis || !tipe) {
            return res.status(400).json({ error: 'ruleSetId, kode, jenis, and tipe are required', message: 'Versi aturan, kode, jenis, dan tipe wajib diisi.' });
        }

        const created = await klasifikasiService.create({
            ruleSetId,
            kode,
            sourceCode: sourceCode || kode,
            sourceRecordKey: sourceRecordKey || `manual:${randomUUID()}`,
            organizationalScope: organizationalScope || 'kementerian',
            jenis,
            keterangan: keterangan || null,
            kategori: kategori || null,
            parentKode: parentKode || null,
            tipe,
            level: level ?? 0,
            isActive: true,
            isSelectable: isSelectable ?? true,
            sourcePage: sourcePage ?? null,
        }, {
            actorId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            reason: typeof req.body.changeReason === 'string' ? req.body.changeReason.trim() : undefined,
        });

        res.status(201).json({ success: true, data: created });
    } catch (error) {
        log.error({ err: error }, 'Error creating klasifikasi:');
        next(error);
    }
});

router.put('/items/:id', permissionMiddleware('klasifikasi', 'update'), validateBody(klasifikasiBodySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0 || !req.body.ruleSetId) {
            return res.status(400).json({ error: 'ID item dan ruleSetId draft wajib diisi' });
        }
        const allowed = (({
            ruleSetId, jenis, keterangan, kategori, parentKode, tipe, level,
            isActive, isSelectable, sourceCode, sourceRecordKey, organizationalScope, sourcePage,
        }) => ({
            ruleSetId, jenis, keterangan, kategori, parentKode, tipe, level,
            isActive, isSelectable, sourceCode, sourceRecordKey, organizationalScope, sourcePage,
        }))(req.body);
        const updated = await klasifikasiService.updateById(id, allowed, {
            actorId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            reason: typeof req.body.changeReason === 'string' ? req.body.changeReason.trim() : undefined,
        });
        if (!updated) return res.status(404).json({ error: 'Butir klasifikasi tidak ditemukan pada draft' });
        res.json({ success: true, data: updated });
    } catch (error) {
        next(error);
    }
});

router.delete('/items/:id', permissionMiddleware('klasifikasi', 'delete'), validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const id = Number(req.params.id);
        const ruleSetId = req.query.ruleSetId as string;
        if (!Number.isInteger(id) || id <= 0 || !ruleSetId) {
            return res.status(400).json({ error: 'ID item dan ruleSetId draft wajib diisi' });
        }
        const deleted = await klasifikasiService.deleteById(id, ruleSetId, {
            actorId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            reason: typeof req.query.reason === 'string' ? req.query.reason.trim() : undefined,
        });
        if (!deleted) return res.status(404).json({ error: 'Butir klasifikasi tidak ditemukan pada draft' });
        res.json({ success: true, message: 'Butir klasifikasi dinonaktifkan', data: deleted });
    } catch (error) {
        next(error);
    }
});

router.put('/:kode', permissionMiddleware('klasifikasi', 'update'), (_req: AuthRequest, res: Response) => {
    res.status(410).json({
        error: 'Perubahan klasifikasi berdasarkan kode sudah dihentikan',
        message: 'Gunakan endpoint /api/klasifikasi/items/:id dengan ruleSetId draft agar kode yang sama pada lingkup berbeda tidak ikut berubah.',
    });
});

router.delete('/:kode', permissionMiddleware('klasifikasi', 'delete'), (_req: AuthRequest, res: Response) => {
    res.status(410).json({
        error: 'Penghapusan klasifikasi berdasarkan kode sudah dihentikan',
        message: 'Gunakan endpoint /api/klasifikasi/items/:id dengan ruleSetId draft.',
    });
});

export default router;
