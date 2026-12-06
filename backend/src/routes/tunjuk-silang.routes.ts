import { Router, Response, NextFunction } from 'express';
import {
    tunjukSilangService,
    type CrossReferenceEntityLabel,
} from '../services/tunjuk-silang.service.js';
import { authMiddleware, type AuthRequest } from '../middlewares/auth.middleware.js';
import { canWriteMiddleware, roleMiddleware } from '../middlewares/role.middleware.js';
import { uuidParamValidator } from '../middlewares/validate.middleware.js';
import {
    recordAccessService,
    type RecordAccessResult,
    type RecordEntityType,
} from '../services/record-access.service.js';
import { dosirService } from '../services/dosir.service.js';
import { resolveRecordUnitScope } from '../utils/record-unit-scope.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';

const router = Router();

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

// All routes require authentication
router.use(authMiddleware);

type CrossReferenceEntityType = RecordEntityType | 'dosir';
const ENTITY_TYPES = new Set<CrossReferenceEntityType>(['arsip', 'surat_masuk', 'surat_keluar', 'dosir']);
const RELATION_TYPES = new Set([
    'balasan',
    'tindak_lanjut',
    'lampiran',
    'referensi',
    'revisi',
    'duplikat',
    'berkaitan',
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function checkEntityAccess(
    req: AuthRequest,
    entityType: string,
    entityId: string,
): Promise<RecordAccessResult> {
    const results = await checkEntityAccessMany(req, [{ entityType, entityId }]);
    return results.get(entityAccessKey(entityType, entityId)) || inaccessibleResult();
}

function entityAccessKey(entityType: string, entityId: string) {
    return `${entityType}:${entityId}`;
}

function inaccessibleResult(): RecordAccessResult {
    return {
        exists: false,
        allowed: false,
        mutable: false,
        unitKerjaId: null,
        classification: null,
        grantId: null,
        accessPurpose: null,
        grantAccessMode: null,
        grantExpiresAt: null,
    };
}

async function checkEntityAccessMany(
    req: AuthRequest,
    subjects: Array<{ entityType: string; entityId: string }>,
): Promise<Map<string, RecordAccessResult>> {
    const uniqueSubjects = [...new Map(subjects.map((subject) => [
        entityAccessKey(subject.entityType, subject.entityId),
        subject,
    ])).values()];
    const dosirIds = uniqueSubjects
        .filter((subject) => subject.entityType === 'dosir')
        .map((subject) => subject.entityId);
    const recordSubjects = uniqueSubjects.filter((subject) =>
        ['arsip', 'surat_masuk', 'surat_keluar'].includes(subject.entityType),
    );

    const hasBatchCheck = typeof (recordAccessService as { checkOwnerBatch?: unknown }).checkOwnerBatch === 'function';
    const [dosirRows, recordResults] = await Promise.all([
        dosirService.getAccessMetadata(dosirIds, resolveRecordUnitScope(req)),
        hasBatchCheck
            ? recordAccessService.checkOwnerBatch(
                req.user,
                recordSubjects.map((subject) => ({
                    entityType: subject.entityType as RecordEntityType,
                    entityId: subject.entityId,
                })),
            ).then((batchMap) => recordSubjects.map((subject) => ({
                subject,
                access: batchMap.get(`${subject.entityType}:${subject.entityId}`) ?? inaccessibleResult(),
            })))
            : Promise.all(recordSubjects.map(async (subject) => ({
                subject,
                access: await recordAccessService.check(
                    req.user,
                    subject.entityType as RecordEntityType,
                    subject.entityId,
                ),
            }))),
    ]);

    const results = new Map<string, RecordAccessResult>();
    const dosirById = new Map(dosirRows.map((record) => [record.id, record]));
    for (const subject of uniqueSubjects) {
        const key = entityAccessKey(subject.entityType, subject.entityId);
        if (subject.entityType === 'dosir') {
            const record = dosirById.get(subject.entityId);
            results.set(key, record ? {
                exists: true,
                allowed: true,
                mutable: record.status === 'open' && req.user?.role !== 'auditor',
                unitKerjaId: record.unitKerjaId,
                classification: null,
                grantId: null,
                accessPurpose: null,
                grantAccessMode: null,
                grantExpiresAt: null,
            } : inaccessibleResult());
        } else if (!['arsip', 'surat_masuk', 'surat_keluar'].includes(subject.entityType)) {
            results.set(key, inaccessibleResult());
        }
    }
    for (const { subject, access } of recordResults) {
        results.set(entityAccessKey(subject.entityType, subject.entityId), access);
    }
    return results;
}

interface CrossReferenceEndpointLabel {
    accessible: boolean;
    nomor: string | null;
    judul: string | null;
    jenis: string | null;
}

function isReadable(access: RecordAccessResult | undefined) {
    return access?.exists === true && access.allowed === true;
}

/**
 * Labels are read only for records the caller may open; every other endpoint
 * gets the same empty label so the client can show a neutral placeholder.
 */
async function describeReadableEntities(
    subjects: Array<{ entityType: string; entityId: string }>,
    accessByKey: Map<string, RecordAccessResult>,
) {
    const labels: Map<string, CrossReferenceEntityLabel> = await tunjukSilangService.describeEntities(
        subjects.filter((subject) =>
            isReadable(accessByKey.get(entityAccessKey(subject.entityType, subject.entityId)))),
    );
    return (entityType: string, entityId: string): CrossReferenceEndpointLabel => {
        const key = entityAccessKey(entityType, entityId);
        const label = labels.get(key);
        if (!label || !isReadable(accessByKey.get(key))) {
            return { accessible: false, nomor: null, judul: null, jenis: null };
        }
        return { accessible: true, nomor: label.nomor, judul: label.judul, jenis: label.jenis };
    };
}

// GET /api/tunjuk-silang — List all cross-references
router.get('/', roleMiddleware(['super_admin']), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const filters = {
            jenisRelasi: req.query.jenisRelasi as string | undefined,
            page: req.query.page ? Number(req.query.page) : 1,
            limit: req.query.limit ? Number(req.query.limit) : 20,
        };
        if (!Number.isInteger(filters.page) || filters.page < 1 ||
            !Number.isInteger(filters.limit) || filters.limit < 1 || filters.limit > 100 ||
            (filters.jenisRelasi && !RELATION_TYPES.has(filters.jenisRelasi))) {
            return res.status(400).json({ error: 'Invalid cross-reference filters', message: 'Filter tunjuk silang tidak valid.' });
        }
        const result = await tunjukSilangService.findAll(filters);
        const endpoints = result.data.flatMap((reference) => [
            { entityType: reference.sourceType, entityId: reference.sourceId },
            { entityType: reference.targetType, entityId: reference.targetId },
        ]);
        const labelOf = await describeReadableEntities(
            endpoints,
            await checkEntityAccessMany(req, endpoints),
        );
        res.json({
            ...result,
            data: result.data.map((reference) => ({
                ...reference,
                sourceLabel: labelOf(reference.sourceType, reference.sourceId),
                targetLabel: labelOf(reference.targetType, reference.targetId),
            })),
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/tunjuk-silang/stats — Statistics
router.get('/stats', roleMiddleware(['super_admin']), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const stats = await tunjukSilangService.getStats();
        res.json(stats);
    } catch (error) {
        next(error);
    }
});

// GET /api/tunjuk-silang/:type/:id — Get cross-references for a specific entity
router.get('/:type/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const entityType = String(req.params.type) as CrossReferenceEntityType;
        const entityId = String(req.params.id);
        if (!ENTITY_TYPES.has(entityType)) {
            return res.status(400).json({ error: 'Invalid entity type', message: 'Jenis data tidak dikenali.' });
        }
        const page = req.query.page ? Number(req.query.page) : 1;
        const limit = req.query.limit ? Number(req.query.limit) : 100;
        if (!Number.isInteger(page) || page < 1 ||
            !Number.isInteger(limit) || limit < 1 || limit > 100) {
            return res.status(400).json({ error: 'Invalid cross-reference pagination', message: 'Halaman daftar tunjuk silang tidak valid.' });
        }
        const sourceAccess = await checkEntityAccess(req, entityType, entityId);
        if (!sourceAccess.exists || !sourceAccess.allowed) {
            return res.status(404).json({ error: 'Dokumen tidak ditemukan atau di luar jangkauan Anda' });
        }
        // Filter before paginating: pages and the total count only reflect
        // relations whose related record the caller may open.
        const references = await tunjukSilangService.findByEntity(entityType, entityId);
        const relatedAccess = await checkEntityAccessMany(req, references.map((reference) => ({
            entityType: reference.relatedType,
            entityId: reference.relatedId,
        })));
        const filtered = references.filter((reference) =>
            isReadable(relatedAccess.get(entityAccessKey(reference.relatedType, reference.relatedId))));
        const offset = (page - 1) * limit;
        const pageItems = filtered.slice(offset, offset + limit);
        relatedAccess.set(entityAccessKey(entityType, entityId), sourceAccess);
        const labelOf = await describeReadableEntities([
            { entityType, entityId },
            ...pageItems.map((reference) => ({
                entityType: reference.relatedType,
                entityId: reference.relatedId,
            })),
        ], relatedAccess);
        res.json({
            data: pageItems.map((reference) => ({
                ...reference,
                relatedLabel: labelOf(reference.relatedType, reference.relatedId),
            })),
            subject: labelOf(entityType, entityId),
            pagination: { page, limit, total: filtered.length },
        });
    } catch (error) {
        next(error);
    }
});

// POST /api/tunjuk-silang — Create cross-reference
router.post('/', canWriteMiddleware(), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const { sourceType, sourceId, targetType, targetId, jenisRelasi, keterangan } = req.body;

        if (!sourceType || !sourceId || !targetType || !targetId || !jenisRelasi) {
            return res.status(400).json({
                error: 'Dokumen sumber, dokumen tujuan, dan jenis hubungan wajib diisi',
            });
        }

        if (!ENTITY_TYPES.has(sourceType) || !ENTITY_TYPES.has(targetType) ||
            typeof sourceId !== 'string' || typeof targetId !== 'string' ||
            !UUID_PATTERN.test(sourceId) || !UUID_PATTERN.test(targetId) ||
            !RELATION_TYPES.has(jenisRelasi) ||
            (keterangan !== undefined && (typeof keterangan !== 'string' || keterangan.length > 2000))) {
            return res.status(400).json({ error: 'Data tunjuk silang tidak valid' });
        }
        if (sourceType === targetType && sourceId === targetId) {
            return res.status(400).json({ error: 'Dokumen tidak dapat ditautkan dengan dirinya sendiri' });
        }

        const entityAccess = await checkEntityAccessMany(req, [
            { entityType: sourceType, entityId: sourceId },
            { entityType: targetType, entityId: targetId },
        ]);
        const sourceAccess = entityAccess.get(entityAccessKey(sourceType, sourceId)) || inaccessibleResult();
        const targetAccess = entityAccess.get(entityAccessKey(targetType, targetId)) || inaccessibleResult();
        if (!sourceAccess.exists || !sourceAccess.allowed || !sourceAccess.mutable ||
            !targetAccess.exists || !targetAccess.allowed || !targetAccess.mutable) {
            return res.status(404).json({
                error: 'Dokumen sumber atau tujuan tidak dapat ditautkan: dokumen tidak ditemukan, di luar jangkauan Anda, atau sudah tidak dapat diubah',
            });
        }
        if (!sourceAccess.unitKerjaId || sourceAccess.unitKerjaId !== targetAccess.unitKerjaId) {
            return res.status(400).json({ error: 'Tunjuk silang hanya dapat dibuat dalam unit kerja yang sama' });
        }

        const userId = req.user?.id;
        const result = await tunjukSilangService.create({
            sourceType,
            sourceId,
            targetType,
            targetId,
            jenisRelasi,
            keterangan: keterangan || null,
            createdBy: userId,
        }, {
            userId,
            userEmail: req.user?.email,
            ipAddress: (req.ip || '') as string,
        });
        res.status(201).json(result);
    } catch (error) {
        if (hasPostgresErrorCode(error, '23505')) {
            return res.status(409).json({ error: 'Tunjuk silang aktif tersebut sudah tercatat' });
        }
        next(error);
    }
});

// DELETE /api/tunjuk-silang/:id — Traceably cancel a cross-reference
router.delete('/:id', canWriteMiddleware(), async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
        const id = String(req.params.id);
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
        if (reason.length < 10 || reason.length > 1000) {
            return res.status(400).json({ error: 'Alasan pembatalan wajib diisi (10–1000 karakter)' });
        }
        const reference = await tunjukSilangService.findById(id);
        if (!reference) return res.status(404).json({ error: 'Tunjuk silang tidak ditemukan' });
        const ownerId = req.user!.role === 'super_admin' ? null : req.user!.id;
        if (ownerId !== null && reference.createdBy !== ownerId) {
            return res.status(404).json({ error: 'Tunjuk silang tidak ditemukan' });
        }
        const entityAccess = await checkEntityAccessMany(req, [
            { entityType: reference.sourceType, entityId: reference.sourceId },
            { entityType: reference.targetType, entityId: reference.targetId },
        ]);
        const sourceAccess = entityAccess.get(
            entityAccessKey(reference.sourceType, reference.sourceId),
        ) || inaccessibleResult();
        const targetAccess = entityAccess.get(
            entityAccessKey(reference.targetType, reference.targetId),
        ) || inaccessibleResult();
        if (!sourceAccess.allowed || !targetAccess.allowed) {
            return res.status(404).json({ error: 'Tunjuk silang tidak ditemukan' });
        }
        if (!sourceAccess.mutable || !targetAccess.mutable) {
            return res.status(409).json({
                error: 'Tunjuk silang tidak dapat dibatalkan ketika salah satu rekod dikunci, diarsipkan, atau dalam legal hold',
            });
        }

        const cancelled = await tunjukSilangService.cancel(
            id,
            req.user!.id,
            reason,
            ownerId,
            {
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: (req.ip || '') as string,
            },
        );
        if (!cancelled) return res.status(404).json({ error: 'Tunjuk silang tidak ditemukan' });
        return res.json({ success: true, data: cancelled });
    } catch (error) {
        next(error);
    }
});

export default router;
