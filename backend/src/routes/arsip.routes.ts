import { Router } from 'express';
import { arsipService } from '../services/arsip.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware } from '../middlewares/role.middleware';
import { validateBody, validateQuery, validateIdParam } from '../middlewares/validate.middleware';
import {
    updateArsipSchema,
    queryArsipSchema,
    reconcileArchiveRulesSchema,
    createArsipManualSchema,
} from '../validators/schemas';
import { canAccessUnit, type Role } from '../config/permissions';
import { resolveEffectiveUnitKerjaId } from '../utils/resolve-unit-kerja';
import {
    archiveFulltextQuerySchema,
    archiveSuggestionsQuerySchema,
    archiveKeywordsQuerySchema,
    archiveRelatedQuerySchema,
} from '../validators/arsip-search.schemas';
import { fullTextSearchService } from '../services/fulltext-search.service';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { boundedPositiveInteger } from '../utils/bounded-positive-integer.js';
import { tahunQuerySchema } from '../validators/daftar-query.schemas.js';
import {
    allowedSecurityClassifications,
    isAllowedForClassification,
    recordAccessService,
} from '../services/record-access.service.js';
import { PESAN_KELAS_MELEBIHI_KEWENANGAN, PESAN_LOKASI_SIMPAN_TIDAK_SESUAI } from '../constants/pesan-akses.js';
import { bolehMemakaiLokasiUnit } from '../utils/record-unit-scope.js';
import { normalizeSecurityClassification } from '../services/access/visibility-spec.js';
import { badanPerluPersetujuan, rekamanPerluPersetujuan } from '../services/access/perlu-persetujuan.js';
import { aksiArsipPayload } from '../services/access/arsip-aksi.js';

const router = Router();

const MAX_EXPIRING_DAYS = 365;

router.use(authMiddleware);

// GET /api/arsip - List with pagination
router.get('/', validateQuery(queryArsipSchema), async (req: AuthRequest, res, next) => {
    try {
        const validatedQuery = res.locals.validatedQuery || {};
        const { jenisSurat, tahun, search, storageLocationId, page, limit } = validatedQuery;

        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit,
        // only super_admin/auditor may list another unit (or all units). This prevents a
        // staff user from reading other units' archives (or the whole table via no param).
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;

        const result = await arsipService.findAll({
            unitKerjaId,
            securityClassifications: allowedSecurityClassifications(req.user),
            jenisArsip: jenisSurat,
            tahun,
            search,
            storageLocationId,
            page,
            limit,
        });

        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/expiring - Get expiring archives
router.get('/expiring', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const data = await arsipService.getExpiring(
            unitKerjaId as string,
            boundedPositiveInteger(req.query.daysAhead, 30, MAX_EXPIRING_DAYS),
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/stats
router.get('/stats', validateQuery(tahunQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId || null;
        const tahun: number | undefined = res.locals.validatedQuery?.tahun;

        // A super administrator may intentionally request an aggregate across
        // all units. Every scoped role must still resolve to one authoritative
        // unit so a missing assignment can never widen access.
        if (!unitKerjaId && req.user?.role !== 'super_admin') {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const stats = await arsipService.getStats(
            unitKerjaId,
            tahun ? Number(tahun) : undefined,
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/search/fulltext - Full-text search across document content
router.get('/search/fulltext', validateQuery(archiveFulltextQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { q, jenisArsip, tahun, page, limit } = res.locals.validatedQuery;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const result = await fullTextSearchService.search({
            query: q,
            unitKerjaId,
            jenisArsip,
            tahun,
            securityClassifications: allowedSecurityClassifications(req.user),
            user: req.user,
            page,
            limit,
        });

        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/search/suggestions - Autocomplete suggestions
router.get('/search/suggestions', validateQuery(archiveSuggestionsQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { q, limit } = res.locals.validatedQuery;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const suggestions = await fullTextSearchService.getSuggestions(
            q,
            unitKerjaId,
            limit,
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data: suggestions });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/search/keywords - Search by keywords
router.get('/search/keywords', validateQuery(archiveKeywordsQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { keywords, page, limit } = res.locals.validatedQuery;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const result = await fullTextSearchService.searchByKeywords(
            keywords,
            unitKerjaId,
            {
                limit,
                offset: (page - 1) * limit,
                securityClassifications: allowedSecurityClassifications(req.user),
                user: req.user,
            }
        );

        res.json({
            success: true,
            data: result.data,
            total: result.total,
            page,
            totalPages: Math.ceil(result.total / limit)
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/:id/related - Get related documents
router.get('/:id/related', validateIdParam(), validateQuery(archiveRelatedQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId;
        const { limit } = res.locals.validatedQuery;

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const sourceAccess = await recordAccessService.check(req.user, 'arsip', id as string);
        if (!sourceAccess.exists || !sourceAccess.allowed) {
            return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
        }

        const related = await fullTextSearchService.getRelatedDocuments(
            id as string,
            unitKerjaId,
            limit,
            allowedSecurityClassifications(req.user),
            req.user,
        );

        res.json({ success: true, data: related });
    } catch (error) {
        next(error);
    }
});

// GET /api/arsip/:id
router.get('/:id', validateIdParam(), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const result = await arsipService.findById(id as string);

        if (!result) {
            return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
        }
        const access = await recordAccessService.check(req.user, 'arsip', id as string);
        if (!access.exists || !access.allowed) {
            const perlu = await rekamanPerluPersetujuan(req.user, 'arsip', id as string, access);
            if (perlu) return res.status(403).json(badanPerluPersetujuan(perlu));
            return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
        }

        // Hak aksi ikut di dalam `data` (pola detail surat) agar halaman detail
        // mengunci tombol dengan predikat yang sama dengan PUT.
        res.json({ success: true, data: { ...result, ...aksiArsipPayload(req.user?.role, access, result) } });
    } catch (error) {
        next(error);
    }
});

// POST /api/arsip
router.post('/',
    canWriteMiddleware(),
    async (_req: AuthRequest, res) => {
        // The former endpoint accepted a DTO that did not match the archive
        // table and could create records without authoritative rule evidence.
        // Registration is now performed atomically from surat masuk/keluar;
        // OCR imports remain non-actionable until explicitly reconciled.
        return res.status(410).json({
            error: 'Direct archive registration is disabled',
            message: 'Gunakan archive-full pada surat masuk/keluar, lalu pilih klasifikasi dan JRA aktif. Arsip hasil impor harus direkonsiliasi sebelum penyusutan.',
        });
    }
);

// POST /api/arsip/manual - Tambah Arsip tanpa surat sumber (termasuk dokumen bukan surat)
router.post('/manual',
    canWriteMiddleware(),
    validateBody(createArsipManualSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const { unitKerjaId: unitDiminta, storageLocationId, klasifikasiKeamanan, jumlah, ...metadata } = req.body;
            const role = (req.user?.role || 'user') as Role;
            const unitKerjaId = resolveEffectiveUnitKerjaId(role, req.user?.unitKerjaId, unitDiminta ?? null);
            if (!unitKerjaId) {
                return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            }
            if (!canAccessUnit(role, req.user?.unitKerjaId || null, unitKerjaId)) {
                return res.status(403).json({ error: 'Anda tidak berwenang menambah arsip untuk unit kerja tersebut.' });
            }
            const kelas = klasifikasiKeamanan ?? 'biasa';
            if (!isAllowedForClassification(req.user, kelas)) {
                return res.status(403).json({ error: PESAN_KELAS_MELEBIHI_KEWENANGAN });
            }
            if (storageLocationId && !bolehMemakaiLokasiUnit(req, unitKerjaId)) {
                return res.status(400).json({ error: PESAN_LOKASI_SIMPAN_TIDAK_SESUAI });
            }
            const result = await arsipService.create({
                ...metadata,
                unitKerjaId,
                tahun: Number(String(metadata.tanggalArsip).slice(0, 4)),
                jumlah: jumlah ?? 1,
                klasifikasiKeamanan: kelas,
                storageLocationId: storageLocationId ?? null,
                createdBy: req.user?.id,
            }, {
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
            }, { tolakNomorBerkasGanda: true, sumber: 'manual' });
            res.status(201).json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// PUT /api/arsip/:id
router.put('/:id', validateIdParam(),
    canWriteMiddleware(),
    validateBody(updateArsipSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const { id } = req.params;
            // Versi yang dimuat dialog dibandingkan di dalam transaksi ubah; bukan metadata.
            const { expectedUpdatedAt, ...metadata } = req.body;
            const existing = await arsipService.findById(id as string);
            if (!existing) {
                return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
            }
            const access = await recordAccessService.check(req.user, 'arsip', id as string);
            if (!access.exists || !access.mutable) {
                return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
            }
            // Mengirim ulang kelas yang sudah melekat bukan kenaikan; plafon peran
            // hanya berlaku bila kelasnya berubah.
            if (
                metadata.klasifikasiKeamanan !== undefined
                && !isAllowedForClassification(req.user, metadata.klasifikasiKeamanan)
                && normalizeSecurityClassification(metadata.klasifikasiKeamanan)
                    !== normalizeSecurityClassification(existing.klasifikasiKeamanan)
            ) {
                return res.status(403).json({ error: PESAN_KELAS_MELEBIHI_KEWENANGAN });
            }
            // Juga untuk null: hanya unit pemilik arsip atau super_admin yang
            // memindahkan maupun melepas lokasi simpan arsip.
            if (
                metadata.storageLocationId !== undefined
                && (metadata.storageLocationId ?? null) !== (existing.storageLocationId ?? null)
                && !bolehMemakaiLokasiUnit(req, existing.unitKerjaId)
            ) {
                return res.status(400).json({ error: PESAN_LOKASI_SIMPAN_TIDAK_SESUAI });
            }
            const result = await arsipService.update(id as string, metadata, {
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
            }, { expectedUpdatedAt });

            if (!result) {
                return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
            }

            res.json({ success: true, data: result });
        } catch (error) {
            next(error);
        }
    }
);

// DELETE /api/arsip/:id
router.delete('/:id', validateIdParam(), canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    // An archive is a record, not ordinary application data. Physical deletion
    // here would bypass JRA appraisal, legal hold, approvals, witnesses and the
    // permanent evidence of disposition. All outcomes therefore go through the
    // penyusutan workflow; even super_admin cannot use CRUD deletion.
    return res.status(409).json({
        error: 'Direct archive deletion is disabled',
        message: 'Gunakan workflow Penyusutan Arsip sesuai JRA dan legal hold.',
    });
});

// GET /api/arsip/:id/rule-history - Append-only classification/JRA evidence
router.get('/:id/rule-history', validateIdParam(), async (req: AuthRequest, res, next) => {
    try {
        const { id } = req.params;
        const access = await recordAccessService.check(req.user, 'arsip', id as string);
        if (!access.exists || !access.allowed) {
            return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
        }
        const history = await arsipService.getRuleHistory(id as string);
        res.json({ success: true, data: history });
    } catch (error) {
        next(error);
    }
});

// POST /api/arsip/:id/reconcile-rules - Correct by appending a new evidence revision
router.post(
    '/:id/reconcile-rules',
    validateIdParam(),
    canWriteMiddleware(),
    validateBody(reconcileArchiveRulesSchema),
    async (req: AuthRequest, res, next) => {
        try {
            const { id } = req.params;
            const existing = await arsipService.findById(id as string);
            const access = await recordAccessService.check(req.user, 'arsip', id as string);
            if (!existing || !access.exists || !access.mutable) {
                return res.status(404).json({ error: 'Arsip not found', message: 'Arsip tidak ditemukan.' });
            }

            const result = await arsipService.reconcileRules(
                id as string,
                existing.unitKerjaId,
                {
                    klasifikasiItemId: req.body.klasifikasiItemId,
                    jraItemId: req.body.jraItemId,
                },
                req.body.reason,
                req.user?.id,
                {
                    userId: req.user?.id,
                    userEmail: req.user?.email,
                    ipAddress: req.ip,
                },
            );

            res.json({ success: true, data: result.archive, snapshot: result.snapshot });
        } catch (error) {
            next(error);
        }
    },
);

export default router;
