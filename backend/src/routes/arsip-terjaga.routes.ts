import { Router } from 'express';
import { arsipTerjagaService } from '../services/arsip-terjaga.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware, permissionMiddleware } from '../middlewares/role.middleware';
import { validateBody, validateQuery, uuidParamValidator } from '../middlewares/validate.middleware';
import { createArsipTerjagaSchema, updateArsipTerjagaSchema } from '../validators/schemas';

import { printTemplateService } from '../services/print-template.service';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { resolveRecordUnitScope } from '../utils/record-unit-scope.js';
import {
    allowedSecurityClassifications,
    recordAccessService,
} from '../services/record-access.service.js';
import type { CriticalAuditContext } from '../services/audit-log.service.js';
import { terjagaReportService } from '../services/terjaga-report.service';
import { createTerjagaReportSchema, transitionTerjagaReportSchema } from '../validators/terjaga-report.schemas';
import { exportLimiter, sensitiveLimiter } from '../middlewares/rate-limiter.middleware';
import { auditExport } from '../services/export-audit';
import { contentDisposition } from '../utils/content-disposition.js';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';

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

// Print Daftar Arsip Terjaga
router.get('/print/daftar', exportLimiter, permissionMiddleware('arsip_terjaga', 'export'), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        if (!unitKerjaId) return res.status(400).json({ error: 'Unit Kerja ID required', message: 'Pilih unit kerja terlebih dahulu.' });

        const pdfBuffer = await printTemplateService.generateDaftarArsipTerjaga(
            unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await auditExport(req, {
            source: 'arsip-terjaga',
            type: 'arsip',
            format: 'pdf',
            filters: { unitKerjaId },
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition('inline', `daftar-arsip-terjaga-${unitKerjaId}.pdf`, 'daftar-arsip-terjaga.pdf'));
        res.send(pdfBuffer);
    } catch (error) {
        next(error);
    }
});

// Validate all :id params as UUID
router.param('id', uuidParamValidator);
router.param('reportId', uuidParamValidator);

router.get('/:id/reports', async (req: AuthRequest, res, next) => {
    try {
        const result = await terjagaReportService.list(String(req.params.id), { ...req.user, ipAddress: req.ip });
        res.json({ success: true, data: result });
    } catch (error) { next(error); }
});

router.post('/:id/reports', canWriteMiddleware(), sensitiveLimiter, validateBody(createTerjagaReportSchema), async (req: AuthRequest, res, next) => {
    try {
        const result = await terjagaReportService.createDraft(String(req.params.id), req.body, { ...req.user, ipAddress: req.ip });
        res.status(201).json({ success: true, data: result });
    } catch (error) { next(error); }
});

router.post('/:id/reports/:reportId/transitions', canWriteMiddleware(), sensitiveLimiter, validateBody(transitionTerjagaReportSchema), async (req: AuthRequest, res, next) => {
    try {
        const result = await terjagaReportService.transition(String(req.params.id), String(req.params.reportId), req.body, { ...req.user, ipAddress: req.ip });
        res.json({ success: true, data: result });
    } catch (error) { next(error); }
});

// GET /api/arsip-terjaga - List all arsip terjaga
router.get('/', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const { kategoriTerjaga, statusPelaporan, statusKepatuhan, search, page, limit } = req.query;
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const result = await arsipTerjagaService.findAll({
            unitKerjaId,
            kategoriTerjaga: kategoriTerjaga as string,
            statusPelaporan: statusPelaporan as string,
            statusKepatuhan: statusKepatuhan as string,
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

// GET /api/arsip-terjaga/stats - Get statistics
router.get('/stats', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const stats = await arsipTerjagaService.getStats(
            unitKerjaId as string,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-terjaga/due-reporting - Get items due for reporting
router.get('/due-reporting', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { daysAhead } = req.query;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const data = await arsipTerjagaService.getDueForReporting(
            unitKerjaId as string,
            daysAhead ? Number(daysAhead) : 30,
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip-terjaga/laporan-anri - Generate ANRI report data
router.get('/laporan-anri', exportLimiter, permissionMiddleware('arsip_terjaga', 'export'), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const rawTahun = req.query.tahun;
        const tahun = rawTahun !== undefined && rawTahun !== '' ? Number(rawTahun) : undefined;
        if (tahun !== undefined && (!Number.isInteger(tahun) || tahun < 1900 || tahun > 2100)) {
            return res.status(400).json({ error: 'Invalid tahun', message: 'Parameter tahun tidak valid.' });
        }

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const data = await arsipTerjagaService.generateLaporanANRI(
            unitKerjaId as string,
            tahun,
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

async function canManageParentTerjagaArchive(req: AuthRequest, arsipId: string) {
    const access = await recordAccessService.check(req.user, 'arsip', arsipId);
    return access.exists && access.mutable;
}

// GET /api/arsip-terjaga/:id - Get single arsip terjaga
router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitScope = resolveRecordUnitScope(req);
        let result = await arsipTerjagaService.findById(
            id as string,
            unitScope,
            allowedSecurityClassifications(req.user),
        );
        if (!result && req.user?.id && unitScope !== '') {
            const candidate = await arsipTerjagaService.findById(id as string, unitScope, null);
            if (candidate?.arsipId) {
                const grantAccess = await recordAccessService.check(req.user, 'arsip', candidate.arsipId);
                if (grantAccess.exists && grantAccess.allowed) result = candidate;
            }
        } else if (result?.arsipId) {
            const access = await recordAccessService.check(req.user, 'arsip', result.arsipId);
            if (!access.exists || !access.allowed) {
                return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
            }
        }

        if (!result) {
            return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
        }

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// POST /api/arsip-terjaga - Designate archive as terjaga
router.post('/',
    canWriteMiddleware(),
    validateBody(createArsipTerjagaSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const access = await recordAccessService.check(req.user, 'arsip', req.body.arsipId);
            if (!access.exists || !access.mutable || !access.unitKerjaId) {
                return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
            }

            const result = await arsipTerjagaService.create({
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

// PUT /api/arsip-terjaga/:id - Update arsip terjaga
router.put('/:id',
    canWriteMiddleware(),
    validateBody(updateArsipTerjagaSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const { id } = req.params;
            const unitScope = resolveRecordUnitScope(req);
            const existing = await arsipTerjagaService.findById(
                id as string,
                unitScope,
                null,
            );

            if (!existing || !(await canManageParentTerjagaArchive(req, existing.arsipId))) {
                return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
            }

            const result = await arsipTerjagaService.update(
                id as string,
                req.body,
                unitScope,
                criticalAuditContext(req),
            );
            if (!result) {
                return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
            }

            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// PUT /api/arsip-terjaga/:id/report - Mark as reported to ANRI
router.put('/:id/report',
    canWriteMiddleware(),
    sensitiveLimiter,
    validateBody(createTerjagaReportSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const { id } = req.params;
            const { nomorLaporan, tanggalPelaporan } = req.body;
            const unitScope = resolveRecordUnitScope(req);

            if (!nomorLaporan || !tanggalPelaporan) {
                return res.status(400).json({ error: 'nomorLaporan and tanggalPelaporan are required', message: 'Nomor laporan dan tanggal pelaporan wajib diisi.' });
            }

            const existing = await arsipTerjagaService.findById(
                id as string,
                unitScope,
                null,
            );
            if (!existing || !(await canManageParentTerjagaArchive(req, existing.arsipId))) {
                return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
            }

            const result = await arsipTerjagaService.markAsReported(
                id as string,
                nomorLaporan,
                tanggalPelaporan,
                unitScope,
                criticalAuditContext(req),
            );
            if (!result) {
                return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
            }

            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// DELETE /api/arsip-terjaga/:id - Remove terjaga designation
router.delete('/:id', canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitScope = resolveRecordUnitScope(req);
        const existing = await arsipTerjagaService.findById(
            id as string,
            unitScope,
            allowedSecurityClassifications(req.user),
        );

        if (!existing) {
            return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
        }

        const deleted = await arsipTerjagaService.delete(
            id as string,
            unitScope,
            criticalAuditContext(req),
        );
        if (!deleted) {
            return res.status(404).json({ error: 'Arsip terjaga not found', message: 'Arsip terjaga tidak ditemukan.' });
        }

        res.json({ success: true, message: 'Arsip terjaga designation removed' });
    } catch (error) {
        next(error);
    }
});

export default router;
