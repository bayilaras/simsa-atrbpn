import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ARCHIVE_ID = '550e8400-e29b-41d4-a716-446655440001';

const mocks = vi.hoisted(() => ({
    user: {
        id: '550e8400-e29b-41d4-a716-446655440010',
        email: 'admin@example.test',
        role: 'admin_dirjen',
        unitKerjaId: 'ditjen',
    },
    arsip: {
        findAll: vi.fn(),
        findById: vi.fn(),
        update: vi.fn(),
        getRuleHistory: vi.fn(),
        reconcileRules: vi.fn(),
    },
    recordAccess: { check: vi.fn() },
    isAllowedForClassification: vi.fn(),
    audit: { logAction: vi.fn() },
    fulltext: {
        search: vi.fn(),
        getSuggestions: vi.fn(),
        searchByKeywords: vi.fn(),
        getRelatedDocuments: vi.fn(),
    },
}));

vi.mock('../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = { ...mocks.user };
        next();
    },
}));

vi.mock('../middlewares/role.middleware.js', () => ({
    canWriteMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/arsip.service.js', () => ({ arsipService: mocks.arsip }));
vi.mock('../services/audit-log.service.js', () => ({ default: mocks.audit }));
vi.mock('../services/fulltext-search.service.js', () => ({ fullTextSearchService: mocks.fulltext }));
vi.mock('../services/record-access.service.js', () => ({
    allowedSecurityClassifications: () => ['biasa', 'terbatas'],
    isAllowedForClassification: mocks.isAllowedForClassification,
    recordAccessService: mocks.recordAccess,
}));
vi.mock('../utils/resolve-unit-kerja.js', () => ({
    resolveUnitKerjaId: (req: any) => req.user?.unitKerjaId || null,
}));

const { default: router } = await import('../routes/arsip.routes.js');

const app = express();
app.use(express.json());
app.use('/arsip', router);
app.use((error: any, _req: any, res: any, _next: any) => {
    res.status(error?.statusCode || 500).json({ error: error?.message || 'Request failed' });
});

function access(mutable = true, allowed = true) {
    return {
        exists: true,
        allowed,
        mutable,
        unitKerjaId: 'ditjen',
        classification: 'biasa',
    };
}

describe('arsip rule reconciliation routes', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.isAllowedForClassification.mockReturnValue(true);
        mocks.arsip.findById.mockResolvedValue({
            id: ARCHIVE_ID,
            unitKerjaId: 'ditjen',
            ruleProvenanceStatus: 'legacy_unverified',
            klasifikasiArsipId: null,
            jraItemId: null,
            currentRuleSnapshotId: null,
        });
        mocks.recordAccess.check.mockResolvedValue(access());
        mocks.arsip.reconcileRules.mockResolvedValue({
            archive: {
                id: ARCHIVE_ID,
                ruleProvenanceStatus: 'verified',
                klasifikasiArsipId: 10,
                jraItemId: 20,
                currentRuleSnapshotId: 'snapshot-1',
            },
            snapshot: { id: 'snapshot-1', revision: 1 },
        });
        mocks.arsip.getRuleHistory.mockResolvedValue([
            { id: 'snapshot-1', revision: 1, status: 'verified' },
        ]);
    });

    it('updates archive metadata without resetting security or retention', async () => {
        const stored = {
            id: ARCHIVE_ID, unitKerjaId: 'ditjen', klasifikasiKeamanan: 'terbatas',
            keterangan: 'Catatan lama', retensiAktif: '2 tahun', retensiInaktif: '3 tahun',
        };
        mocks.arsip.findById.mockResolvedValue(stored);
        mocks.arsip.update.mockImplementation(async (_id, patch) => ({ ...stored, ...patch }));
        const patch = { nomorBerkas: 'B-001', uraianBerkas: 'Uraian dikoreksi', keterangan: 'Catatan baru' };

        const response = await request(app).put(`/arsip/${ARCHIVE_ID}`).send(patch).expect(200);

        expect(mocks.arsip.update).toHaveBeenCalledWith(ARCHIVE_ID, patch, expect.any(Object), { expectedUpdatedAt: undefined });
        expect(mocks.isAllowedForClassification).not.toHaveBeenCalled();
        expect(response.body.data).toMatchObject({ ...stored, ...patch });
    });

    it('rejects empty and legacy archive updates before writing', async () => {
        await request(app).put(`/arsip/${ARCHIVE_ID}`).send({}).expect(400);
        await request(app).put(`/arsip/${ARCHIVE_ID}`).send({ catatan: 'Koreksi' }).expect(400);
        expect(mocks.arsip.update).not.toHaveBeenCalled();
    });

    it('still checks authority for an explicitly changed security classification', async () => {
        mocks.isAllowedForClassification.mockReturnValue(false);
        const response = await request(app).put(`/arsip/${ARCHIVE_ID}`)
            .send({ klasifikasiKeamanan: 'sangat_rahasia' }).expect(403);
        expect(mocks.arsip.update).not.toHaveBeenCalled();
        // Pesan menyebut siapa yang berwenang agar formulir tidak berhenti di penolakan.
        expect(response.body.error).toBe(
            'Klasifikasi keamanan melebihi kewenangan pengguna. Kelas Rahasia dan Sangat Rahasia hanya dapat ditetapkan oleh Super Admin.',
        );
    });

    it('validates item IDs and a meaningful reason before reconciliation', async () => {
        await request(app)
            .post(`/arsip/${ARCHIVE_ID}/reconcile-rules`)
            .send({ klasifikasiItemId: 0, jraItemId: 20, reason: 'singkat' })
            .expect(400);

        expect(mocks.arsip.findById).not.toHaveBeenCalled();
        expect(mocks.arsip.reconcileRules).not.toHaveBeenCalled();
    });

    it('hides an archive that is outside the caller mutable scope', async () => {
        mocks.recordAccess.check.mockResolvedValue(access(false));

        await request(app)
            .post(`/arsip/${ARCHIVE_ID}/reconcile-rules`)
            .send({
                klasifikasiItemId: 10,
                jraItemId: 20,
                reason: 'Verifikasi ulang butir peraturan aktif',
            })
            .expect(404);

        expect(mocks.arsip.reconcileRules).not.toHaveBeenCalled();
    });

    it('uses the archive unit and authenticated actor, then audits the appended revision', async () => {
        const response = await request(app)
            .post(`/arsip/${ARCHIVE_ID}/reconcile-rules`)
            .send({
                klasifikasiItemId: 10,
                jraItemId: 20,
                reason: 'Verifikasi ulang butir peraturan aktif',
                unitKerjaId: 'unit-yang-dipalsukan',
            })
            .expect(400);

        // The strict request schema rejects caller-supplied scope rather than
        // allowing it to influence the archive transaction.
        expect(response.body).toMatchObject({
            error: expect.any(String),
        });
        expect(mocks.arsip.reconcileRules).not.toHaveBeenCalled();

        const success = await request(app)
            .post(`/arsip/${ARCHIVE_ID}/reconcile-rules`)
            .send({
                klasifikasiItemId: 10,
                jraItemId: 20,
                reason: 'Verifikasi ulang butir peraturan aktif',
            })
            .expect(200);

        expect(mocks.arsip.reconcileRules).toHaveBeenCalledWith(
            ARCHIVE_ID,
            'ditjen',
            { klasifikasiItemId: 10, jraItemId: 20 },
            'Verifikasi ulang butir peraturan aktif',
            mocks.user.id,
            expect.objectContaining({
                userId: mocks.user.id,
                userEmail: mocks.user.email,
            }),
        );
        expect(mocks.audit.logAction).not.toHaveBeenCalled();
        expect(success.body).toMatchObject({
            success: true,
            data: { ruleProvenanceStatus: 'verified' },
            snapshot: { id: 'snapshot-1', revision: 1 },
        });
    });

    describe('GET detail carries the server write capability inside data', () => {
        const aktif = { disposalStatus: 'active', legalHold: false, disposalBatchId: null };

        it('allows both actions for a writable admin on an active archive', async () => {
            mocks.arsip.findById.mockResolvedValue({ id: ARCHIVE_ID, unitKerjaId: 'ditjen', ...aktif });
            const response = await request(app).get(`/arsip/${ARCHIVE_ID}`).expect(200);
            expect(response.body.data).toMatchObject({
                id: ARCHIVE_ID,
                aksiDiizinkan: ['ubah_metadata', 'rekonsiliasi_aturan'],
                alasanTerkunci: null,
                izinAkses: null,
            });
            expect(response.body).not.toHaveProperty('aksiDiizinkan');
        });

        it('locks both actions when the grant only allows viewing', async () => {
            mocks.arsip.findById.mockResolvedValue({ id: ARCHIVE_ID, unitKerjaId: 'ditjen', ...aktif });
            mocks.recordAccess.check.mockResolvedValue({
                ...access(false), classification: 'terbatas', grantId: 'g', grantAccessMode: 'view', grantExpiresAt: null,
            });
            const response = await request(app).get(`/arsip/${ARCHIVE_ID}`).expect(200);
            expect(response.body.data).toMatchObject({
                aksiDiizinkan: [],
                alasanTerkunci: 'perlu_izin_kelola',
                izinAkses: { mode: 'view', berlakuSampai: null },
            });
        });

        it('fails closed when the read model has no disposal state', async () => {
            const response = await request(app).get(`/arsip/${ARCHIVE_ID}`).expect(200);
            expect(response.body.data).toMatchObject({ aksiDiizinkan: [], alasanTerkunci: 'proses_penyusutan' });
        });
    });

    it('returns rule history only after record-level access succeeds', async () => {
        await request(app)
            .get(`/arsip/${ARCHIVE_ID}/rule-history`)
            .expect(200)
            .expect(({ body }) => {
                expect(body.data).toEqual([
                    { id: 'snapshot-1', revision: 1, status: 'verified' },
                ]);
            });

        mocks.recordAccess.check.mockResolvedValue({ exists: false, allowed: false, mutable: false });
        await request(app)
            .get(`/arsip/${ARCHIVE_ID}/rule-history`)
            .expect(404);

        expect(mocks.arsip.getRuleHistory).toHaveBeenCalledTimes(1);
    });
});
