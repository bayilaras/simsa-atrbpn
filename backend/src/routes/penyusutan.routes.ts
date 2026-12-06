import { Router, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware, permissionMiddleware } from '../middlewares/role.middleware';
import { canAccessUnit, Role } from '../config/permissions';
import { penyusutanService } from '../services/penyusutan.service';
import type { DispositionActor } from '../services/penyusutan-authority';
import { validateBody, validateQuery, uuidParamValidator } from '../middlewares/validate.middleware';
import { createPenyusutanSchema, removePenyusutanItemsSchema } from '../validators/schemas';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';
import { advancePenyusutanSchema, recoverInactiveTransferSchema } from '../validators/penyusutan-evidence.schemas';
import { exportLimiter, sensitiveLimiter, uploadLimiter } from '../middlewares/rate-limiter.middleware';
import { printTemplateService } from '../services/print-template.service';
import { auditExport } from '../services/export-audit';
import { contentDisposition } from '../utils/content-disposition.js';
import { scheduleMalwareScanWake } from '../services/malware-scan-dispatch.service.js';
import { assertExecutionEvidenceUpload } from '../config/archive-upload.js';
import { resolveEffectiveUnitKerjaId, resolveUnitKerjaId } from '../utils/resolve-unit-kerja';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { LEGACY_PERMANENT_TRANSFER_READ_ONLY_MESSAGE } from '../utils/permanent-transfer-policy';
import { sanitizeMultipartInput } from '../middlewares/sanitize.middleware.js';
import { boundedMulterLimits } from '../utils/upload-security.js';

const router = Router();
const EVIDENCE_ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const evidenceUpload = multer({
    storage: multer.memoryStorage(),
    limits: boundedMulterLimits({ fileSize: 10 * 1024 * 1024, files: 1, fields: 2, fieldSize: 4 * 1024 }),
    fileFilter: (_req, file, cb) => {
        if (!EVIDENCE_ALLOWED_MIMES.has(file.mimetype)) {
            cb(null, false);
            return;
        }
        cb(null, true);
    },
});

router.use(authMiddleware);

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

function requireConcreteUnitScope(req: AuthRequest, res: Response): string | null {
    const unitKerjaId = resolveUnitKerjaId(req);
    if (!unitKerjaId) {
        res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        return null;
    }
    return unitKerjaId;
}

function dispositionActor(req: AuthRequest): DispositionActor | undefined {
    if (!req.user) return undefined;
    return {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        unitKerjaId: resolveEffectiveUnitKerjaId(
            req.user.role as Role,
            req.user.unitKerjaId,
        ) || '',
        ipAddress: req.ip,
    };
}

// ==================== PRINT TEMPLATES ====================

// GET /api/penyusutan/print/daftar-arsip-aktif - Formulir 4
router.get('/print/daftar-arsip-aktif', exportLimiter, permissionMiddleware('arsip', 'export'), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        const rawTahun = req.query.tahun;
        const tahun = rawTahun !== undefined && rawTahun !== '' ? Number(rawTahun) : undefined;
        if (tahun !== undefined && (!Number.isInteger(tahun) || tahun < 1900 || tahun > 2100)) {
            return res.status(400).json({ error: 'Parameter tahun tidak valid.' });
        }
        if (!unitKerjaId) return;
        const pdf = await printTemplateService.generateDaftarArsipAktif(
            unitKerjaId,
            tahun,
            allowedSecurityClassifications(req.user),
        );
        await auditExport(req, { source: 'penyusutan', type: 'arsip', format: 'pdf', formulirType: 'formulir4', filters: { unitKerjaId, tahun } });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition('inline', `daftar-arsip-aktif-${unitKerjaId}.pdf`, 'daftar-arsip-aktif.pdf'));
        res.send(pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/print/daftar-arsip-inaktif - Formulir 6
router.get('/print/daftar-arsip-inaktif', exportLimiter, permissionMiddleware('arsip', 'export'), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        const rawTahun = req.query.tahun;
        const tahun = rawTahun !== undefined && rawTahun !== '' ? Number(rawTahun) : undefined;
        if (tahun !== undefined && (!Number.isInteger(tahun) || tahun < 1900 || tahun > 2100)) {
            return res.status(400).json({ error: 'Parameter tahun tidak valid.' });
        }
        if (!unitKerjaId) return;
        const pdf = await printTemplateService.generateDaftarArsipInaktif(
            unitKerjaId,
            tahun,
            allowedSecurityClassifications(req.user),
        );
        await auditExport(req, { source: 'penyusutan', type: 'arsip', format: 'pdf', formulirType: 'formulir6', filters: { unitKerjaId, tahun } });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition('inline', `daftar-arsip-inaktif-${unitKerjaId}.pdf`, 'daftar-arsip-inaktif.pdf'));
        res.send(pdf);
    } catch (error) {
        next(error);
    }
});

// ==================== CANDIDATES ====================

// GET /api/penyusutan/candidates - Get disposal candidates
router.get('/candidates', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        const { type } = req.query;
        if (!unitKerjaId) return;
        if (!type || typeof type !== 'string') {
            return res.status(400).json({ error: 'type (pemindahan|pemusnahan|penyerahan) is required', message: 'Pilih jenis penyusutan.' });
        }
        const candidates = await penyusutanService.getCandidates(
            unitKerjaId,
            type,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: candidates, total: candidates.length });
    } catch (error) {
        next(error);
    }
});

// ==================== BATCH CRUD ====================

// GET /api/penyusutan - List batches
router.get('/', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        const { jenisPenyusutan, status, page, limit } = req.query;
        if (!unitKerjaId) return;
        const result = await penyusutanService.findAll({
            unitKerjaId,
            jenisPenyusutan: jenisPenyusutan as any,
            status: status as any,
            page: page ? Number(page) : 1,
            limit: limit ? Number(limit) : 20,
            securityClassifications: allowedSecurityClassifications(req.user),
        });
        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id - Get batch detail
router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId) return;
        const result = await penyusutanService.findById(
            String(req.params.id),
            unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        if (!result) {
            return res.status(404).json({ error: 'Batch not found', message: 'Batch tidak ditemukan.' });
        }
        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// POST /api/penyusutan - Create new batch
router.post('/', canWriteMiddleware(), sensitiveLimiter, validateBody(createPenyusutanSchema), async (req: AuthRequest, res, next) => {
    try {
        const { jenisPenyusutan, keterangan, arsipIds } = req.body;
        if (jenisPenyusutan === 'penyerahan') {
            return res.status(409).json({ error: LEGACY_PERMANENT_TRANSFER_READ_ONLY_MESSAGE });
        }
        const callerRole = (req.user?.role || 'user') as Role;
        const unitKerjaId = resolveEffectiveUnitKerjaId(
            callerRole,
            req.user?.unitKerjaId,
            req.body.unitKerjaId,
        );
        if (!unitKerjaId || !jenisPenyusutan || !arsipIds || !Array.isArray(arsipIds)) {
            return res.status(400).json({
                error: 'unitKerjaId, jenisPenyusutan, and arsipIds[] are required',
                message: 'Unit kerja, jenis penyusutan, dan daftar arsip wajib diisi.',
            });
        }
        // unitKerjaId is client-supplied, so the caller must be scoped to that unit
        if (!canAccessUnit(callerRole, req.user?.unitKerjaId || null, unitKerjaId)) {
            return res.status(403).json({ error: 'Anda tidak berwenang membuat penyusutan untuk unit kerja tersebut' });
        }
        const result = await penyusutanService.create({
            unitKerjaId,
            jenisPenyusutan,
            keterangan,
            arsipIds,
            createdBy: req.user?.id,
            securityClassifications: allowedSecurityClassifications(req.user),
            auditContext: {
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
            },
            actor: dispositionActor(req),
        });
        res.status(201).json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

// PUT /api/penyusutan/:id/status - Advance workflow status
router.put('/:id/status', canWriteMiddleware(), sensitiveLimiter, validateBody(advancePenyusutanSchema), async (req: AuthRequest, res, next) => {
    try {
        const { catatan, executionEvidence } = req.body;
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId) return;
        const result = await penyusutanService.updateStatus(String(req.params.id), {
            catatan,
            executionEvidence,
            user: dispositionActor(req),
        }, unitKerjaId, allowedSecurityClassifications(req.user));
        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

router.get('/:id/execution-options', canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId || !req.user) return;
        const data = await penyusutanService.getExecutionOptions(String(req.params.id), {
            ...req.user, unitKerjaId: req.user.unitKerjaId || '',
        }, unitKerjaId, allowedSecurityClassifications(req.user));
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

router.post('/:id/evidence', canWriteMiddleware(), uploadLimiter, (req: AuthRequest, res, next) => {
    if (req.user?.role !== 'super_admin') return res.status(403).json({ error: 'Akses pencatat pelaksanaan diperlukan.' });
    next();
}, evidenceUpload.single('file'), sanitizeMultipartInput, async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId || !req.user) return;
        const archiveId = z.string().uuid().safeParse(req.body.arsipId);
        const file = req.file;
        if (!archiveId.success || !file) {
            return res.status(400).json({ error: 'Pilih arsip dan unggah bukti PDF, JPEG, atau PNG yang valid (maksimal 10 MB).' });
        }
        try {
            assertExecutionEvidenceUpload(file.originalname, file.mimetype, file.buffer.length, file.buffer);
        } catch {
            return res.status(400).json({ error: 'Pilih arsip dan unggah bukti PDF, JPEG, atau PNG yang valid (maksimal 10 MB).' });
        }
        const attachment = await penyusutanService.uploadExecutionEvidence(String(req.params.id), archiveId.data, file, {
            ...req.user, unitKerjaId: req.user.unitKerjaId || '', ipAddress: req.ip,
        }, unitKerjaId, allowedSecurityClassifications(req.user));
        scheduleMalwareScanWake();
        res.status(201).json({ success: true, data: { id: attachment.id, fileName: attachment.fileName,
            malwareScanStatus: attachment.malwareScanStatus, integrityStatus: attachment.integrityStatus },
            message: 'Bukti masuk karantina dan dapat dipilih setelah pemeriksaan malware serta integritas selesai.' });
    } catch (error) {
        next(error);
    }
});

const evidenceBlobSchema = z.object({
    arsipId: z.string().uuid(),
    blobUrl: z.string().trim().url().max(2048),
    fileName: z.string()
        .trim()
        .min(1)
        .max(200)
        .regex(/\.(?:pdf|jpe?g|png)$/i, 'Bukti harus berformat PDF, JPEG, atau PNG.')
        .refine(
            (value) => !value.includes('..') && !/[\\/\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(value),
            'Nama berkas bukti tidak valid.',
        ),
}).strict();

router.post('/:id/evidence-blob', canWriteMiddleware(), uploadLimiter, (req: AuthRequest, res, next) => {
    if (req.user?.role !== 'super_admin') return res.status(403).json({ error: 'Akses pencatat pelaksanaan diperlukan.' });
    next();
}, validateBody(evidenceBlobSchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId || !req.user) return;
        const { arsipId, blobUrl, fileName } = req.body;
        const attachment = await penyusutanService.uploadExecutionEvidenceFromBlob(
            String(req.params.id),
            arsipId,
            { blobUrl, fileName },
            { ...req.user, unitKerjaId: req.user.unitKerjaId || '', ipAddress: req.ip },
            unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        scheduleMalwareScanWake();
        res.status(201).json({
            success: true,
            data: {
                id: attachment.id,
                fileName: attachment.fileName,
                malwareScanStatus: attachment.malwareScanStatus,
                integrityStatus: attachment.integrityStatus,
            },
            message: 'Bukti masuk karantina dan dapat dipilih setelah pemeriksaan malware serta integritas selesai.',
        });
    } catch (error) {
        next(error);
    }
});

router.post('/:id/recover-transfer', canWriteMiddleware(), sensitiveLimiter, validateBody(recoverInactiveTransferSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const unitKerjaId = requireConcreteUnitScope(req, res);
            if (!unitKerjaId || !req.user) return;
            const data = await penyusutanService.recoverInactiveTransfer(String(req.params.id), req.body.reason, {
                ...req.user, unitKerjaId: req.user.unitKerjaId || '', ipAddress: req.ip,
            }, unitKerjaId, allowedSecurityClassifications(req.user));
            res.json({ success: true, data });
        } catch (error) {
        next(error);
    }
    });

// POST /api/penyusutan/:id/items - Add items to batch
router.post('/:id/items', canWriteMiddleware(), sensitiveLimiter, validateBody(removePenyusutanItemsSchema), async (req: AuthRequest, res, next) => {
    try {
        const { arsipIds } = req.body;
        if (!arsipIds || !Array.isArray(arsipIds)) {
            return res.status(400).json({ error: 'arsipIds[] is required', message: 'Pilih minimal satu arsip.' });
        }
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId) return;
        const result = await penyusutanService.addItems(
            String(req.params.id),
            arsipIds,
            unitKerjaId,
            allowedSecurityClassifications(req.user),
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            dispositionActor(req),
        );
        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// DELETE /api/penyusutan/:id/items - Remove items from batch
router.delete('/:id/items', canWriteMiddleware(), sensitiveLimiter, validateBody(removePenyusutanItemsSchema), async (req: AuthRequest, res, next) => {
    try {
        const { arsipIds } = req.body;
        if (!arsipIds || !Array.isArray(arsipIds)) {
            return res.status(400).json({ error: 'arsipIds[] is required', message: 'Pilih minimal satu arsip.' });
        }
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId) return;
        const result = await penyusutanService.removeItems(
            String(req.params.id),
            arsipIds,
            unitKerjaId,
            allowedSecurityClassifications(req.user),
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            dispositionActor(req),
        );
        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// DELETE /api/penyusutan/:id - Delete draft batch
router.delete('/:id', canWriteMiddleware(), sensitiveLimiter, async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = requireConcreteUnitScope(req, res);
        if (!unitKerjaId) return;
        const result = await penyusutanService.deleteBatch(
            String(req.params.id),
            unitKerjaId,
            allowedSecurityClassifications(req.user),
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            dispositionActor(req),
        );
        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// ==================== BATCH PRINT TEMPLATES ====================

router.use('/:id/print', exportLimiter, permissionMiddleware('arsip', 'export'), (req: AuthRequest, res, next) => {
    const unitKerjaId = requireConcreteUnitScope(req, res);
    if (!unitKerjaId) return;
    res.locals.unitKerjaId = unitKerjaId;
    next();
});

async function sendBatchPrintPdf(
    req: AuthRequest,
    res: Response,
    formulirType: string,
    fileName: string,
    fallbackName: string,
    pdf: Buffer,
) {
    await auditExport(req, {
        source: 'penyusutan',
        type: 'arsip',
        format: 'pdf',
        formulirType,
        filters: { batchId: String(req.params.id), unitKerjaId: res.locals.unitKerjaId },
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', contentDisposition('inline', fileName, fallbackName));
    res.send(pdf);
}

// GET /api/penyusutan/:id/print/usul-musnah - Formulir 16
router.get('/:id/print/usul-musnah', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateDaftarUsulMusnah(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'usul-musnah', `usul-musnah-${id}.pdf`, 'usul-musnah.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/usul-pindah - Formulir 14
router.get('/:id/print/usul-pindah', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateDaftarUsulPindah(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'usul-pindah', `usul-pindah-${id}.pdf`, 'usul-pindah.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/usul-serah - Formulir 17
router.get('/:id/print/usul-serah', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateDaftarUsulSerah(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'usul-serah', `usul-serah-${id}.pdf`, 'usul-serah.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/berita-acara - Generic (dispatches by type)
router.get('/:id/print/berita-acara', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateBeritaAcara(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'berita-acara', `berita-acara-${id}.pdf`, 'berita-acara.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/berita-acara-pemindahan
router.get('/:id/print/berita-acara-pemindahan', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateBeritaAcaraPemindahan(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'berita-acara-pemindahan', `ba-pemindahan-${id}.pdf`, 'ba-pemindahan.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/berita-acara-pemusnahan
router.get('/:id/print/berita-acara-pemusnahan', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateBeritaAcaraPemusnahan(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'berita-acara-pemusnahan', `ba-pemusnahan-${id}.pdf`, 'ba-pemusnahan.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/berita-acara-alih-media
router.get('/:id/print/berita-acara-alih-media', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateBeritaAcaraAlihMedia(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'berita-acara-alih-media', `ba-alih-media-${id}.pdf`, 'ba-alih-media.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/berita-acara-penyerahan
router.get('/:id/print/berita-acara-penyerahan', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateBeritaAcaraPenyerahan(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'berita-acara-penyerahan', `ba-penyerahan-${id}.pdf`, 'ba-penyerahan.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

// GET /api/penyusutan/:id/print/surat-permohonan-penyerahan
router.get('/:id/print/surat-permohonan-penyerahan', async (req: AuthRequest, res, next) => {
    try {
        const id = String(req.params.id);
        const pdf = await printTemplateService.generateSuratPermohonanPenyerahan(
            id,
            res.locals.unitKerjaId,
            allowedSecurityClassifications(req.user),
        );
        await sendBatchPrintPdf(req, res, 'surat-permohonan-penyerahan', `surat-permohonan-${id}.pdf`, 'surat-permohonan.pdf', pdf);
    } catch (error) {
        next(error);
    }
});

export default router;

