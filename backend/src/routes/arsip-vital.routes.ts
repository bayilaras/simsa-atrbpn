import { Router } from 'express';
import { arsipVitalService } from '../services/arsip-vital.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware, permissionMiddleware } from '../middlewares/role.middleware';
import { validateBody, validateQuery, uuidParamValidator } from '../middlewares/validate.middleware';
import { createArsipVitalSchema, updateArsipVitalSchema } from '../validators/schemas';

import { printTemplateService } from '../services/print-template.service';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { resolveRecordUnitScope } from '../utils/record-unit-scope.js';
import {
    allowedSecurityClassifications,
    recordAccessService,
} from '../services/record-access.service.js';
import type { CriticalAuditContext } from '../services/audit-log.service.js';
import { auditExport } from '../services/export-audit';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';
import { exportLimiter } from '../middlewares/rate-limiter.middleware';
import { contentDisposition } from '../utils/content-disposition.js';

const router = Router();

function criticalAuditContext(req: AuthRequest): CriticalAuditContext {
    return {
        userId: req.user?.id,
        userEmail: req.user?.email,
        ipAddress: req.ip,
    };
}

// Authentication must run before every authorization check, including print.
router.use(authMiddleware);

// Print Daftar Arsip Vital (a PDF export of up to 1,000 rows, rate-limited like /api/export)
router.get('/print/daftar', exportLimiter, permissionMiddleware('arsip_vital', 'export'), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        if (!unitKerjaId) return res.status(400).json({ error: 'Unit Kerja ID required', message: 'Pilih unit kerja terlebih dahulu.' });

        // Daftar tercetak memakai filter yang sama dengan tabel di layar.
        const filterTeks = (nilai: unknown) => (typeof nilai === 'string' && nilai ? nilai.slice(0, 200) : undefined);
        const filter = {
            search: filterTeks(req.query.search),
            kategoriVital: filterTeks(req.query.kategoriVital),
            statusProteksi: filterTeks(req.query.statusProteksi),
        };
        const pdfBuffer = await printTemplateService.generateDaftarArsipVital(
            unitKerjaId,
            allowedSecurityClassifications(req.user),
            filter,
        );
        // Daftar tercetak adalah ekspor data: dicatat sebelum berkas dikirim,
        // dan kegagalan pencatatan membatalkan pengiriman (sama dengan ekspor lain).
        await auditExport(req, {
            source: 'arsip-vital',
            type: 'arsip',
            format: 'pdf',
            filters: { unitKerjaId, ...filter },
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition('inline', `daftar-arsip-vital-${unitKerjaId}.pdf`, 'daftar-arsip-vital.pdf'));
        res.send(pdfBuffer);
    } catch (error) {
        next(error);
    }
});

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

// GET /api/arsip-vital - List all arsip vital
router.get('/', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { kategoriVital, tingkatKekritisan, statusProteksi, search, page, limit } = req.query;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const result = await arsipVitalService.findAll({
            unitKerjaId,
            kategoriVital: kategoriVital as string,
            tingkatKekritisan: tingkatKekritisan as string,
            statusProteksi: statusProteksi as string,
            search: search as string,
            page: page ? Number(page) : 1,
            limit: limit ? Number(limit) : 20,
            securityClassifications: allowedSecurityClassifications(req.user),
        });

        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-vital/stats - Get statistics
router.get('/stats', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const stats = await arsipVitalService.getStats(
            unitKerjaId as string,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-vital/due-review - Get items due for review
router.get('/due-review', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { daysAhead } = req.query;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const data = await arsipVitalService.getDueForReview(
            unitKerjaId as string,
            daysAhead ? Number(daysAhead) : 30,
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-vital/:id - Get single arsip vital
router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitScope = resolveRecordUnitScope(req);
        let result = await arsipVitalService.findById(
            id as string,
            unitScope,
            allowedSecurityClassifications(req.user),
        );
        if (!result && req.user?.id && unitScope !== '') {
            const candidate = await arsipVitalService.findById(id as string, unitScope, null);
            if (candidate?.arsipId) {
                const grantAccess = await recordAccessService.check(req.user, 'arsip', candidate.arsipId);
                if (grantAccess.exists && grantAccess.allowed) result = candidate;
            }
        } else if (result?.arsipId) {
            const access = await recordAccessService.check(req.user, 'arsip', result.arsipId);
            if (!access.exists || !access.allowed) {
                return res.status(404).json({ error: 'Arsip vital not found', message: 'Arsip vital tidak ditemukan.' });
            }
        }

        if (!result) {
            return res.status(404).json({ error: 'Arsip vital not found', message: 'Arsip vital tidak ditemukan.' });
        }

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// Changing or removing a designation is a mutation of the parent archive, so
// it needs the same manage access as designating it.
async function canManageParentArchive(req: AuthRequest, arsipId: string) {
    const access = await recordAccessService.check(req.user, 'arsip', arsipId);
    return access.exists && access.mutable;
}

// POST /api/arsip-vital - Designate archive as vital
router.post('/',
    canWriteMiddleware(),
    validateBody(createArsipVitalSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const access = await recordAccessService.check(req.user, 'arsip', req.body.arsipId);
            if (!access.exists || !access.mutable || !access.unitKerjaId) {
                return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
            }

            const result = await arsipVitalService.create({
                ...req.body,
                // Unit is authoritative metadata of the parent archive, never a
                // client-selected value.
                unitKerjaId: access.unitKerjaId,
                createdBy: req.user?.id,
            }, criticalAuditContext(req));

            res.status(201).json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// PUT /api/arsip-vital/:id - Update arsip vital
router.put('/:id',
    canWriteMiddleware(),
    validateBody(updateArsipVitalSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const { id } = req.params;
            const unitScope = resolveRecordUnitScope(req);
            const existing = await arsipVitalService.findById(
                id as string,
                unitScope,
                null,
            );

            if (!existing || !(await canManageParentArchive(req, existing.arsipId))) {
                return res.status(404).json({ error: 'Arsip vital not found', message: 'Arsip vital tidak ditemukan.' });
            }

            const result = await arsipVitalService.update(
                id as string,
                req.body,
                unitScope,
                criticalAuditContext(req),
            );
            if (!result) {
                return res.status(404).json({ error: 'Arsip vital not found', message: 'Arsip vital tidak ditemukan.' });
            }

            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// DELETE /api/arsip-vital/:id - Remove vital designation
router.delete('/:id', canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitScope = resolveRecordUnitScope(req);
        const existing = await arsipVitalService.findById(
            id as string,
            unitScope,
            allowedSecurityClassifications(req.user),
        );

        if (!existing || !(await canManageParentArchive(req, existing.arsipId))) {
            return res.status(404).json({ error: 'Arsip vital not found', message: 'Arsip vital tidak ditemukan.' });
        }

        const deleted = await arsipVitalService.delete(
            id as string,
            unitScope,
            criticalAuditContext(req),
        );
        if (!deleted) {
            return res.status(404).json({ error: 'Arsip vital not found', message: 'Arsip vital tidak ditemukan.' });
        }

        res.json({ success: true, message: 'Arsip vital designation removed' });
    } catch (error) {
        next(error);
    }
});

export default router;
