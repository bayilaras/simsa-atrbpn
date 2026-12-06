import { Router, Response, NextFunction } from 'express';
import { dosirService } from '../services/dosir.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware } from '../middlewares/role.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { uuidParamValidator } from '../middlewares/validate.middleware';
import { createDosirSchema, updateDosirSchema, linkSuratToDosirSchema } from '../validators/schemas';
import { sensitiveLimiter } from '../middlewares/rate-limiter.middleware';
import { createLogger } from '../utils/logger';
import {
    resolveRecordUnitScope,
    type RecordUnitScope,
} from '../utils/record-unit-scope.js';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { sanitizeSuratRecord } from '../utils/sanitize-surat-response.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';
import { AppError } from '../utils/errors.js';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';

const log = createLogger('DosirRoutes');

const router = Router();

router.use(authMiddleware);

/**
 * Collection endpoints may honor an explicit unit selected by a super admin.
 * Every other role remains pinned to the authoritative scope returned by
 * resolveRecordUnitScope; a missing assigned scope must fail closed.
 */
function resolveDosirCollectionUnitScope(
    req: AuthRequest,
    res: Response,
): RecordUnitScope | undefined {
    const requestedUnit = typeof req.query.unitKerjaId === 'string'
        ? req.query.unitKerjaId.trim()
        : '';
    const unitKerjaId = resolveRecordUnitScope(req);

    if (req.user?.role === 'super_admin') {
        return requestedUnit || null;
    }

    if (!unitKerjaId) {
        res.status(403).json({ success: false, error: 'Mandat unit kerja tidak tersedia' });
        return undefined;
    }

    if (requestedUnit && requestedUnit !== unitKerjaId) {
        res.status(403).json({ success: false, error: 'Unit kerja tidak berada dalam cakupan akses' });
        return undefined;
    }

    return unitKerjaId;
}

// Validate all :id and :suratId params as UUID
router.param('id', uuidParamValidator);
router.param('suratId', uuidParamValidator);

router.get('/', validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response) => {
    try {
        const { status, kategori, search, limit, offset } = req.query;
        const unitScope = resolveDosirCollectionUnitScope(req, res);
        if (unitScope === undefined) return;

        const data = await dosirService.getAll({
            unitKerjaId: unitScope,
            status: status as string,
            kategori: kategori as string,
            search: search as string,
            limit: limit ? parseInt(limit as string) : 50,
            offset: offset ? parseInt(offset as string) : 0,
            securityClassifications: allowedSecurityClassifications(req.user),
        });

        res.json({ success: true, data });
    } catch (error) {
        log.error({ err: error }, 'Error fetching dosir:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/stats', async (req: AuthRequest, res: Response) => {
    try {
        const unitScope = resolveDosirCollectionUnitScope(req, res);
        if (unitScope === undefined) return;
        const stats = await dosirService.getStats(unitScope);
        res.json({ success: true, data: stats });
    } catch (error) {
        log.error({ err: error }, 'Error fetching stats:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/generate-kode', async (req: AuthRequest, res: Response) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req);
        if (!unitKerjaId) {
            res.status(400).json({
                success: false,
                error: 'unitKerjaId is required for all-unit administrators',
                message: 'Pilih unit kerja terlebih dahulu.',
            });
            return;
        }
        const kode = await dosirService.generateKode(unitKerjaId);
        res.json({ success: true, data: { kode } });
    } catch (error) {
        log.error({ err: error }, 'Error generating kode:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
    try {
        const { id } = req.params;
        const data = await dosirService.getById(
            id as string,
            resolveRecordUnitScope(req),
            allowedSecurityClassifications(req.user),
        );

        if (!data) {
            res.status(404).json({ success: false, error: 'Dosir tidak ditemukan atau sudah dihapus.' });
            return;
        }

        res.json({
            success: true,
            data: {
                ...data,
                suratMasuk: (data.suratMasuk || []).map((item: any) => sanitizeSuratRecord(item, 'surat_masuk')),
                suratKeluar: (data.suratKeluar || []).map((item: any) => sanitizeSuratRecord(item, 'surat_keluar')),
            },
        });
    } catch (error) {
        log.error({ err: error }, 'Error fetching dosir:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.get('/:id/timeline', async (req: AuthRequest, res: Response) => {
    try {
        const { id } = req.params;
        const timeline = await dosirService.getTimeline(
            id as string,
            resolveRecordUnitScope(req),
            allowedSecurityClassifications(req.user),
        );

        if (!timeline) {
            res.status(404).json({ success: false, error: 'Dosir tidak ditemukan atau sudah dihapus.' });
            return;
        }

        res.json({ success: true, data: timeline });
    } catch (error) {
        log.error({ err: error }, 'Error fetching timeline:');
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error, res.locals?.requestId));
    }
});

router.post('/', canWriteMiddleware(), validateBody(createDosirSchema), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const user = req.user;
        const { kode, judul, deskripsi, kategori, tanggalMulai } = req.body;

        if (!judul) {
            res.status(400).json({ success: false, error: 'Judul is required', message: 'Judul wajib diisi.' });
            return;
        }

        const unitKerjaId = resolveUnitKerjaId(req);
        if (!unitKerjaId) {
            res.status(400).json({
                success: false,
                error: 'unitKerjaId is required for all-unit administrators',
                message: 'Pilih unit kerja terlebih dahulu.',
            });
            return;
        }
        // Tanpa kode, layanan membuat kode berikutnya di bawah kunci unit.
        const data = await dosirService.create({
            unitKerjaId,
            kode: kode || undefined,
            judul,
            deskripsi,
            kategori,
            tanggalMulai,
            createdBy: user?.id,
        }, {
            userId: user?.id,
            userEmail: user?.email,
            ipAddress: (req.ip || '') as string,
        });

        res.status(201).json({ success: true, data });
    } catch (error) {
        if (error instanceof AppError) {
            next(error);
            return;
        }
        log.error({ err: error }, 'Error creating dosir:');
        if (publicErrorStatus(error) === 503) {
            res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
            return;
        }
        res.status(500).json({ success: false, error: 'Dosir belum tersimpan. Silakan coba lagi.' });
    }
});

router.put('/:id', canWriteMiddleware(), validateBody(updateDosirSchema), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const user = req.user;
        const { id } = req.params;
        const updateData = req.body;
        const unitScope = resolveRecordUnitScope(req);

        const data = await dosirService.update(id as string, updateData, unitScope, {
            userId: user?.id,
            userEmail: user?.email,
            ipAddress: (req.ip || '') as string,
        });

        if (!data) {
            res.status(404).json({ success: false, error: 'Dosir tidak ditemukan atau sudah dihapus.' });
            return;
        }

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

router.delete('/:id', sensitiveLimiter, canWriteMiddleware(), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const user = req.user;
        const { id } = req.params;
        const unitScope = resolveRecordUnitScope(req);

        const deleted = await dosirService.delete(id as string, unitScope, {
            userId: user?.id,
            userEmail: user?.email,
            ipAddress: (req.ip || '') as string,
        });
        if (!deleted) {
            res.status(404).json({ success: false, error: 'Dosir tidak ditemukan atau sudah dihapus.' });
            return;
        }

        res.json({ success: true, message: 'Dosir dihapus.' });
    } catch (error) {
        if (error instanceof AppError) {
            next(error);
            return;
        }
        log.error({ err: error }, 'Error deleting dosir:');
        if (publicErrorStatus(error) === 503) {
            res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
            return;
        }
        res.status(500).json({ success: false, error: 'Dosir belum dapat dihapus. Silakan coba lagi.' });
    }
});

router.post('/:id/surat', canWriteMiddleware(), validateBody(linkSuratToDosirSchema), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const { id } = req.params;
        const { type, suratId, notes } = req.body;

        if (!type || !suratId) {
            res.status(400).json({ success: false, error: 'type and suratId required', message: 'Pilih surat yang akan ditautkan.' });
            return;
        }

        let link;
        if (type === 'masuk') {
            link = await dosirService.addSuratMasuk(
                id as string,
                suratId,
                notes,
                resolveRecordUnitScope(req),
                allowedSecurityClassifications(req.user),
                { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            );
        } else if (type === 'keluar') {
            link = await dosirService.addSuratKeluar(
                id as string,
                suratId,
                notes,
                resolveRecordUnitScope(req),
                allowedSecurityClassifications(req.user),
                { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            );
        } else {
            res.status(400).json({ success: false, error: 'Invalid type. Use masuk or keluar', message: 'Jenis surat harus surat masuk atau surat keluar.' });
            return;
        }

        if (!link) {
            res.status(404).json({ success: false, error: 'Dosir atau surat tidak ditemukan, atau surat bukan milik unit kerja dosir ini.' });
            return;
        }

        res.status(201).json({ success: true, data: link });
    } catch (error: any) {
        if (error instanceof AppError) {
            next(error);
            return;
        }
        if (hasPostgresErrorCode(error, '23505')) { // Duplicate key
            res.status(409).json({ success: false, error: 'Surat ini sudah ada di dosir.' });
            return;
        }
        log.error({ err: error }, 'Error linking surat:');
        if (publicErrorStatus(error) === 503) {
            res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
            return;
        }
        res.status(500).json({ success: false, error: 'Surat belum dapat ditambahkan ke dosir. Silakan coba lagi.' });
    }
});

router.delete('/:id/surat/:type/:suratId', canWriteMiddleware(), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const { id, type, suratId } = req.params;
        let result;

        if (type === 'masuk') {
            result = await dosirService.removeSuratMasuk(
                id as string,
                suratId as string,
                resolveRecordUnitScope(req),
                allowedSecurityClassifications(req.user),
                { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            );
        } else if (type === 'keluar') {
            result = await dosirService.removeSuratKeluar(
                id as string,
                suratId as string,
                resolveRecordUnitScope(req),
                allowedSecurityClassifications(req.user),
                { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            );
        } else {
            res.status(400).json({ success: false, error: 'Jenis surat harus masuk atau keluar.' });
            return;
        }

        // Tautan ke surat yang tidak terlihat pemanggil dijawab sama dengan "tidak tertaut".
        if (!result) {
            res.status(404).json({ success: false, error: 'Surat tidak ditemukan pada dosir ini.' });
            return;
        }

        res.json({ success: true, message: 'Surat dilepas dari dosir.' });
    } catch (error) {
        if (error instanceof AppError) {
            next(error);
            return;
        }
        log.error({ err: error }, 'Error unlinking surat:');
        if (publicErrorStatus(error) === 503) {
            res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
            return;
        }
        res.status(500).json({ success: false, error: 'Surat belum dapat dilepas dari dosir. Silakan coba lagi.' });
    }
});

export default router;
