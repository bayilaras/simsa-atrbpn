import { Router, Request, Response } from 'express';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { roleMiddleware } from '../middlewares/role.middleware';
import { jraService } from '../services/klasifikasi.service';
import { createLogger } from '../utils/logger';
import { ValidationError } from '../utils/errors';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { jraBodySchema, katalogQuerySchema } from '../validators/katalog-aturan.schemas';

const log = createLogger('JraRoutes');

const router = Router();

// Rule catalogs are reference data, not records. Unlike the global /api
// no-store policy, the browser may keep a copy but must revalidate it on every
// request (Express ETag -> 304), so a newly published edition is never stale.
const CATALOG_CACHE_CONTROL = 'private, no-cache';

export function normalizeStructuredJraFields(data: Record<string, any>) {
    const calculationMode = data.calculationMode;
    if (!['duration', 'manual'].includes(calculationMode)) {
        throw new ValidationError('Mode hitung JRA wajib dipilih secara eksplisit: duration atau manual.');
    }

    const dispositionCode = data.dispositionCode;
    if (!['musnah', 'permanen', 'dinilai_kembali', 'manual_review'].includes(dispositionCode)) {
        throw new ValidationError('Keputusan JRA terstruktur wajib dipilih secara eksplisit.');
    }

    const structuredMonth = (value: unknown, field: string): number | null => {
        if (value === null || value === undefined || value === '') return null;
        const parsed = typeof value === 'number' ? value : Number(value);
        if (!Number.isInteger(parsed) || parsed < 0) {
            throw new ValidationError(`${field} harus berupa jumlah bulan bulat non-negatif.`);
        }
        if (parsed > 1200) {
            throw new ValidationError(`${field} paling lama 1200 bulan (100 tahun).`);
        }
        return parsed;
    };
    let activeMonths = structuredMonth(data.activeMonths, 'Bulan aktif');
    let inactiveMonths = structuredMonth(data.inactiveMonths, 'Bulan inaktif');
    const triggerGuidance = typeof data.triggerGuidance === 'string'
        ? data.triggerGuidance.trim()
        : '';

    if (calculationMode === 'duration' && (activeMonths === null || inactiveMonths === null)) {
        throw new ValidationError('Mode durasi memerlukan bulan aktif dan bulan inaktif terstruktur.');
    }
    if (calculationMode === 'manual') {
        // Textual durations and conditional phrases are evidence only. They must
        // never be promoted into executable retention durations.
        activeMonths = null;
        inactiveMonths = null;
        if (data.isSelectable !== false && triggerGuidance.length < 10) {
            throw new ValidationError('Mode manual memerlukan panduan pemicu/bukti sedikitnya 10 karakter.');
        }
    }
    if (calculationMode === 'duration' && dispositionCode === 'manual_review') {
        throw new ValidationError('Keputusan bersyarat/wajib appraisal harus memakai mode manual.');
    }

    return {
        activeMonths,
        inactiveMonths,
        calculationMode,
        dispositionCode,
        triggerGuidance: triggerGuidance || null,
        contentHash: null,
    };
}

// Apply auth middleware to all routes
router.use(authMiddleware);

// Editions other than the active one are opened only in the super_admin editor.
const readsInactiveRuleSets = (req: AuthRequest) => req.user?.role === 'super_admin';

router.get('/', validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const { tipe, search, format, ruleSetId } = req.query;

        if (format === 'tree') {
            const tree = await jraService.getTree(tipe as string, ruleSetId as string, readsInactiveRuleSets(req));
            res.setHeader('Cache-Control', CATALOG_CACHE_CONTROL);
            return res.json({ success: true, data: tree });
        }

        const data = await jraService.getAll({
            tipe: tipe as string,
            search: search as string,
            ruleSetId: ruleSetId as string,
            includeInactive: readsInactiveRuleSets(req),
        });

        res.setHeader('Cache-Control', CATALOG_CACHE_CONTROL);
        res.json({ success: true, data });
    } catch (error) {
        log.error({ err: error }, 'Error fetching JRA:');
        next(error);
    }
});

router.get('/:kode', validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const kode = req.params.kode as string;
        const item = await jraService.getByKode(kode, req.query.ruleSetId as string, readsInactiveRuleSets(req));

        if (!item) {
            return res.status(404).json({ error: 'JRA not found', message: 'Butir JRA tidak ditemukan.' });
        }

        res.json({ success: true, data: item });
    } catch (error) {
        log.error({ err: error }, 'Error fetching JRA:');
        next(error);
    }
});

router.post('/', roleMiddleware(['super_admin']), validateBody(jraBodySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const {
            ruleSetId, kode, uraian, retensiAktif, retensiInaktif, keterangan,
            kategori, parentKode, tipe, level, isSelectable, sourcePage,
        } = req.body;

        if (!ruleSetId || !kode || !uraian || !tipe) {
            return res.status(400).json({ error: 'ruleSetId, kode, uraian, and tipe are required', message: 'Versi aturan, kode, uraian, dan tipe wajib diisi.' });
        }

        const existing = await jraService.getByKode(kode, ruleSetId, true);
        if (existing) {
            return res.status(400).json({ error: 'Kode already exists', message: 'Kode sudah dipakai.' });
        }

        const created = await jraService.create({
            ruleSetId,
            kode,
            uraian,
            retensiAktif: retensiAktif || null,
            retensiInaktif: retensiInaktif || null,
            keterangan: keterangan || null,
            kategori: kategori || null,
            parentKode: parentKode || null,
            tipe,
            level: level ?? 0,
            isActive: true,
            isSelectable: isSelectable ?? true,
            sourcePage: sourcePage ?? null,
            ...normalizeStructuredJraFields(req.body),
        }, {
            actorId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            reason: typeof req.body.changeReason === 'string' ? req.body.changeReason.trim() : undefined,
        });

        res.status(201).json({ success: true, data: created });
    } catch (error) {
        log.error({ err: error }, 'Error creating JRA:');
        next(error);
    }
});

router.put('/items/:id', roleMiddleware(['super_admin']), validateBody(jraBodySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0 || !req.body.ruleSetId) {
            return res.status(400).json({ error: 'ID item dan ruleSetId draft wajib diisi' });
        }
        const {
            ruleSetId, uraian, retensiAktif, retensiInaktif, keterangan, kategori,
            parentKode, tipe, level, isActive, isSelectable, sourcePage,
        } = req.body;
        const updated = await jraService.updateById(id, {
            ruleSetId, uraian, retensiAktif, retensiInaktif, keterangan, kategori,
            parentKode, tipe, level, isActive, isSelectable, sourcePage,
            ...normalizeStructuredJraFields(req.body),
        }, {
            actorId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            reason: typeof req.body.changeReason === 'string' ? req.body.changeReason.trim() : undefined,
        });
        if (!updated) return res.status(404).json({ error: 'Butir JRA tidak ditemukan pada draft' });
        res.json({ success: true, data: updated });
    } catch (error) {
        next(error);
    }
});

router.delete('/items/:id', roleMiddleware(['super_admin']), validateQuery(katalogQuerySchema), async (req: AuthRequest, res: Response, next) => {
    try {
        const id = Number(req.params.id);
        const ruleSetId = req.query.ruleSetId as string;
        if (!Number.isInteger(id) || id <= 0 || !ruleSetId) {
            return res.status(400).json({ error: 'ID item dan ruleSetId draft wajib diisi' });
        }
        const deleted = await jraService.deleteById(id, ruleSetId, {
            actorId: req.user?.id,
            actorEmail: req.user?.email,
            ipAddress: req.ip,
            reason: typeof req.query.reason === 'string' ? req.query.reason.trim() : undefined,
        });
        if (!deleted) return res.status(404).json({ error: 'Butir JRA tidak ditemukan pada draft' });
        res.json({ success: true, message: 'Butir JRA dinonaktifkan', data: deleted });
    } catch (error) {
        next(error);
    }
});

router.put('/:kode', roleMiddleware(['super_admin']), (_req: AuthRequest, res: Response) => {
    res.status(410).json({
        error: 'Perubahan JRA berdasarkan kode sudah dihentikan',
        message: 'Gunakan endpoint /api/jra/items/:id dengan ruleSetId draft agar versi aturan terbit tetap utuh.',
    });
});

router.delete('/:kode', roleMiddleware(['super_admin']), (_req: AuthRequest, res: Response) => {
    res.status(410).json({
        error: 'Penghapusan JRA berdasarkan kode sudah dihentikan',
        message: 'Gunakan endpoint /api/jra/items/:id dengan ruleSetId draft.',
    });
});

export default router;
