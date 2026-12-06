import { Router } from 'express';
import { storageLocationService } from '../services/storage-location.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { permissionMiddleware } from '../middlewares/role.middleware';
import { validateBody, validateQuery, uuidParamValidator } from '../middlewares/validate.middleware';
import { createStorageLocationSchema, updateStorageLocationSchema } from '../validators/schemas';
import { resolveRecordUnitScope } from '../utils/record-unit-scope.js';
import { getFrontendOrigin } from '../utils/frontend-origin.js';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { lokasiSimpanQuerySchema } from '../validators/daftar-query.schemas.js';

const router = Router();

router.use(authMiddleware);

function requestedUnit(req: AuthRequest): string | undefined {
    const value = req.query.unitKerjaId;
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readUnitScope(req: AuthRequest): string | null {
    const assignedScope = resolveRecordUnitScope(req);
    return assignedScope === null ? requestedUnit(req) || null : assignedScope || null;
}

function writeUnitScope(req: AuthRequest, createUnit?: unknown): string | null {
    const assignedScope = resolveRecordUnitScope(req);
    if (assignedScope !== null) return assignedScope || null;

    const explicitUnit = typeof createUnit === 'string' && createUnit.trim()
        ? createUnit.trim()
        : requestedUnit(req);
    return explicitUnit || null;
}

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

router.get('/', validateQuery(lokasiSimpanQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = readUnitScope(req);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk melihat lokasi.' });
        }
        const { level, parentId, search, page, limit } = req.query as any;

        const result = await storageLocationService.findAll({
            unitKerjaId,
            level,
            parentId: parentId === 'null' ? null : parentId,
            search,
            page: page ? parseInt(page) : 1,
            limit: limit ? parseInt(limit) : 50,
            securityClassifications: allowedSecurityClassifications(req.user),
        });

        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

router.get('/tree', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = readUnitScope(req);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk melihat lokasi.' });
        }

        const tree = await storageLocationService.getTree(unitKerjaId, allowedSecurityClassifications(req.user));
        res.json({ success: true, data: tree });
    } catch (error) {
        next(error);
    }
});

router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitKerjaId = readUnitScope(req);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk melihat lokasi.' });
        }
        const result = await storageLocationService.findByIdWithArsipCount(
            id as string,
            unitKerjaId,
            allowedSecurityClassifications(req.user),
        );

        if (!result) {
            return res.status(404).json({ error: 'Lokasi simpan tidak ditemukan.' });
        }

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

router.get('/:id/qr', async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitKerjaId = readUnitScope(req);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk membuat QR lokasi.' });
        }

        const result = await storageLocationService.generateQRCode(
            id as string,
            getFrontendOrigin(),
            unitKerjaId,
        );
        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

router.post('/', permissionMiddleware('storage_locations', 'create'), validateBody(createStorageLocationSchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = writeUnitScope(req, req.body.unitKerjaId);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk membuat lokasi.' });
        }

        const result = await storageLocationService.create({
            ...req.body,
            unitKerjaId,
        }, unitKerjaId, {
            userId: req.user?.id,
            userEmail: req.user?.email,
            ipAddress: req.ip,
        });

        res.status(201).json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

router.put('/:id', permissionMiddleware('storage_locations', 'update'), validateBody(updateStorageLocationSchema), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitKerjaId = writeUnitScope(req);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk memperbarui lokasi.' });
        }

        const result = await storageLocationService.update(id as string, req.body, unitKerjaId, {
            userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip,
        });

        if (!result) {
            return res.status(404).json({ error: 'Lokasi simpan tidak ditemukan.' });
        }

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

router.delete('/:id', permissionMiddleware('storage_locations', 'delete'), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitKerjaId = writeUnitScope(req);
        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId wajib dipilih untuk menghapus lokasi.' });
        }

        const result = await storageLocationService.delete(id as string, unitKerjaId, {
            userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip,
        }, allowedSecurityClassifications(req.user));

        if (!result) {
            return res.status(404).json({ error: 'Lokasi simpan tidak ditemukan.' });
        }

        res.json({ success: true, message: 'Lokasi simpan berhasil dihapus.' });
    } catch (error) {
        next(error);
    }
});

export default router;
