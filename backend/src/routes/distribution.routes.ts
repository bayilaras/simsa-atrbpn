import { Router, type Response } from 'express';
import { distributionService, PESAN_BELUM_DAPAT_MEMBACA } from '../services/distribution.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware } from '../middlewares/role.middleware';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { canAccessUnit, Role } from '../config/permissions';
import { validateBody, validateQuery, validateIdParam, uuidParamValidator } from '../middlewares/validate.middleware';
import { createDistributionSchema, processDistributionSchema, rejectDistributionSchema, type CreateDistribution } from '../validators/schemas';
import { INSTRUKSI_DISPOSISI } from '../config/instruksi-disposisi.js';
import { isAjukanAksesEnabled } from '../services/rangkaian/deps.js';
import { resolveRecordUnitScope } from '../utils/record-unit-scope';
import { sanitizeSuratRecord } from '../utils/sanitize-surat-response';
import {
    allowedSecurityClassifications,
    recordAccessService,
} from '../services/record-access.service';
import auditLogService from '../services/audit-log.service.js';
import { createLogger } from '../utils/logger';
import { permissionMiddleware } from '../middlewares/role.middleware';
import { exportLimiter } from '../middlewares/rate-limiter.middleware';
import { auditExport } from '../services/export-audit';
import { ExportCompletenessError } from '../services/export-completeness.js';
import { eksporDisposisiService, KOTAK_DISPOSISI, STATUS_DISPOSISI } from '../services/export-disposisi';
import { AKHIRAN_BERKAS, berkasDariTabel, JENIS_KONTEN, pilihanSaringan, SaringanEksporTidakSah } from '../services/export-tabel';
import { jakartaDate } from '../utils/jakarta-date.js';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';

const router = Router();
const log = createLogger('distribution-routes');

function resolveConcreteDistributionUnit(req: AuthRequest, res: Response): string | null {
    const unitKerjaId = resolveUnitKerjaId(req) || req.user?.unitKerjaId || '';
    if (!unitKerjaId) {
        if (req.user?.role === 'super_admin') {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        } else {
            // An unprovisioned scoped account must not learn whether a
            // distribution exists in the caller-supplied unit.
            res.status(404).json({ error: 'Distribusi tidak ditemukan.' });
        }
        return null;
    }
    return unitKerjaId;
}

router.use(authMiddleware);

// Validate all :id params as UUID
router.param('id', uuidParamValidator);

/**
 * @route GET /api/distributions/units
 * @desc Get units that can receive distributions
 */
router.get('/units', async (req: AuthRequest, res, next) => {
    try {
        const { excludeUnitId } = req.query;
        const units = await distributionService.getDistributableUnits(excludeUnitId as string);
        res.json({ success: true, data: units });
    } catch (error) {
        next(error);
    }
});

/**
 * @route GET /api/distributions/opsi
 * @desc Chip instruksi statis dan status jalur akses disposisi surat terkendali
 */
router.get('/opsi', (_req: AuthRequest, res) => {
    res.json({ success: true, data: { instruksi: INSTRUKSI_DISPOSISI, jalurAksesTerkendali: isAjukanAksesEnabled() } });
});

/**
 * @route GET /api/distributions/inbox
 * @desc Kotak disposisi unit; baris surat yang tidak boleh dibaca tampil tersamar (§4.8).
 *       `?lewatBatas=true` hanya menampilkan disposisi terbuka yang lewat batas waktu (WIB).
 */
router.get('/inbox', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit.
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        const { status, page, limit } = req.query;

        if (!unitKerjaId) return;
        const normalizedStatus = typeof status === 'string' && status.trim() !== '' ? status.trim() : undefined;
        if (normalizedStatus && !['sent', 'received', 'processed', 'rejected'].includes(normalizedStatus)) {
            return res.status(400).json({ success: false, error: 'Status disposisi tidak valid.' });
        }

        const result = await distributionService.findInbox(unitKerjaId as string, {
            status: normalizedStatus,
            page: page ? parseInt(page as string, 10) : 1,
            limit: limit ? parseInt(limit as string, 10) : 20,
            lewatBatas: req.query.lewatBatas === 'true',
        }, req.user);

        res.json({ success: true, ...result });
    } catch (error) {
        next(error);
    }
});

/**
 * @route GET /api/distributions/outbox
 * @desc Get sent distributions from a unit
 */
router.get('/outbox', validateQuery(daftarQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit.
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        const { status, page, limit } = req.query;

        if (!unitKerjaId) return;
        const normalizedStatus = typeof status === 'string' && status.trim() !== '' ? status.trim() : undefined;
        if (normalizedStatus && !['sent', 'received', 'processed', 'rejected'].includes(normalizedStatus)) {
            return res.status(400).json({ success: false, error: 'Status disposisi tidak valid.' });
        }

        const result = await distributionService.findOutbox(unitKerjaId as string, {
            status: normalizedStatus,
            page: page ? parseInt(page as string, 10) : 1,
            limit: limit ? parseInt(limit as string, 10) : 20,
        }, allowedSecurityClassifications(req.user));
        const safeData = typeof (distributionService as { samarkanOutboxUntukPembaca?: unknown }).samarkanOutboxUntukPembaca === 'function'
            ? await distributionService.samarkanOutboxUntukPembaca(result.data, req.user)
            : result.data;

        res.json({ success: true, ...result, data: safeData });
    } catch (error) {
        next(error);
    }
});

/**
 * @route GET /api/distributions/stats
 * @desc Get distribution statistics for dashboard
 */
router.get('/stats', async (req: AuthRequest, res, next) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit.
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);

        if (!unitKerjaId) return;

        const stats = await distributionService.getStats(
            unitKerjaId as string,
            allowedSecurityClassifications(req.user),
        );
        res.json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
});

/**
 * @route GET /api/distributions/export/:kotak/:format
 * @desc Rekap disposisi (Excel/PDF) untuk Kotak Masuk atau Kotak Keluar dengan
 *       penyaring yang sama dengan layar. Baris diambil lewat findInbox /
 *       findOutbox, sehingga surat yang tidak boleh dibaca tetap tersamar.
 *       Ekspor dicatat di audit log sebelum berkas dikirim.
 */
router.get('/export/:kotak/:format', exportLimiter, permissionMiddleware('reports', 'export'), async (req: AuthRequest, res, next) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit.
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        if (!unitKerjaId) return;

        const kotak = pilihanSaringan(req.params.kotak, KOTAK_DISPOSISI, 'kotak disposisi');
        const format = pilihanSaringan(req.params.format, ['excel', 'pdf'] as const, 'format berkas');
        if (!kotak || !format) throw new SaringanEksporTidakSah('Jenis ekspor tidak dikenali.');
        const lewatBatas = pilihanSaringan(req.query.lewatBatas, ['true', 'false'] as const, 'lewat batas waktu') === 'true';
        if (lewatBatas && kotak !== 'inbox') {
            throw new SaringanEksporTidakSah('Penyaring lewat batas waktu hanya tersedia untuk Kotak Masuk.');
        }
        const saringan = {
            kotak,
            unitKerjaId,
            status: pilihanSaringan(req.query.status, STATUS_DISPOSISI, 'status'),
            lewatBatas: lewatBatas || undefined,
        };

        const tabel = await eksporDisposisiService.tabel(saringan, req.user, allowedSecurityClassifications(req.user));
        const buffer = await berkasDariTabel(tabel, format);
        await auditExport(req, { source: 'distribusi', type: 'disposisi', format, filters: saringan });

        const nama = kotak === 'inbox' ? 'kotak-masuk' : 'kotak-keluar';
        res.setHeader('Content-Type', JENIS_KONTEN[format]);
        res.setHeader('Content-Disposition', `attachment; filename="rekap-disposisi-${nama}-${jakartaDate()}.${AKHIRAN_BERKAS[format]}"`);
        res.send(buffer);
    } catch (error) {
        if (error instanceof ExportCompletenessError) {
            return res.status(error.statusCode).json({ error: error.code, message: error.message, limit: error.limit, total: error.total });
        }
        if (error instanceof SaringanEksporTidakSah) {
            return res.status(400).json({ error: 'INVALID_EXPORT_FILTER', message: error.message });
        }
        next(error);
    }
});

/**
 * @route GET /api/distributions/surat/:suratId
 * @desc Get distribution history for a specific surat
 */
router.get('/surat/:suratId', validateIdParam('suratId'), async (req: AuthRequest, res, next) => {
    try {
        const suratId = req.params.suratId as string;
        // Siapa pun yang boleh membuka surat boleh mencetak lembar disposisinya:
        // unit pencatat, unit tujuan disposisi (peserta), dan pengawas.
        const sourceAccess = await recordAccessService.checkRead(req.user, 'surat_masuk', suratId);
        if (!sourceAccess.exists || !sourceAccess.allowed) {
            return res.status(404).json({ error: 'Distribution history not found', message: 'Riwayat disposisi tidak ditemukan.' });
        }
        // Pengawas bukan unit asal maupun tujuan, jadi ia melihat baris yang
        // dilihat unit pencatat. Pemilik dan peserta tetap dibatasi ke unitnya.
        const unitScope = sourceAccess.via === 'pengawas' && sourceAccess.unitKerjaId
            ? sourceAccess.unitKerjaId
            : resolveRecordUnitScope(req);
        const history = await distributionService.getHistoryBySurat(suratId, unitScope);
        if (history.length === 0) {
            return res.status(404).json({ error: 'Distribution history not found', message: 'Riwayat disposisi tidak ditemukan.' });
        }
        if (sourceAccess.via !== 'owner') {
            await auditLogService.logActionOrThrow({
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
                action: 'view_via_rangkaian',
                entityType: 'surat_masuk',
                entityId: suratId,
                changes: {
                    via: sourceAccess.via,
                    rangkaianId: sourceAccess.rangkaianId,
                    grantId: sourceAccess.grantId,
                    jalur: 'riwayat_disposisi',
                },
            });
            if (sourceAccess.grantId && typeof recordAccessService.markGrantUsed === 'function') {
                await recordAccessService.markGrantUsed(sourceAccess.grantId);
            }
        }
        res.json({ success: true, data: history });
    } catch (error) {
        next(error);
    }
});

/**
 * @route GET /api/distributions/:id/kandidat-penyelesaian
 * @desc Surat keluar approved milik unit target di rangkaian yang sama (picker Penyelesaian)
 */
router.get('/:id/kandidat-penyelesaian', async (req: AuthRequest, res, next) => {
    try {
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        if (!unitKerjaId) return;
        const data = await distributionService.kandidatPenyelesaian(req.params.id as string, unitKerjaId, req.user);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
});

/**
 * @route GET /api/distributions/:id
 * @desc Detail disposisi. findById membatasi ke unit sumber ATAU target; setiap
 *       pemanggil (termasuk unit sumber) melewati checkRead atas surat induk (C-1).
 *       Tidak boleh membaca → bentuk tersamar (routing saja); jalur non-pemilik diaudit.
 */
router.get('/:id', async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const result = await distributionService.findById(id, resolveRecordUnitScope(req));
        if (!result) {
            return res.status(404).json({ error: 'Distribusi tidak ditemukan.' });
        }
        const baca = await recordAccessService.checkRead(req.user, 'surat_masuk', result.surat.id);
        if (!baca.exists || !baca.allowed) {
            return res.json({ success: true, data: distributionService.samarkan(result) });
        }
        if (baca.via !== 'owner') {
            await auditLogService.logActionOrThrow({
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
                action: 'view_via_rangkaian',
                entityType: 'surat_masuk',
                entityId: result.surat.id,
                changes: { via: baca.via, rangkaianId: baca.rangkaianId, grantId: baca.grantId, distribusiId: id },
            });
            if (baca.grantId && typeof recordAccessService.markGrantUsed === 'function') {
                await recordAccessService.markGrantUsed(baca.grantId);
            }
        }

        res.json({
            success: true,
            data: {
                ...result,
                surat: sanitizeSuratRecord(result.surat, 'surat_masuk'),
                masked: false,
            },
        });
    } catch (error) {
        next(error);
    }
});

/**
 * @route POST /api/distributions
 * @desc Create new distribution (send surat to target unit)
 */
router.post('/', canWriteMiddleware(), validateBody(createDistributionSchema), async (req: AuthRequest, res, next) => {
    try {
        // Bentuk tunggal lama (`targetUnitId`) dinormalkan skema menjadi satu target;
        // responsnya tetap objek tunggal. Bentuk jamak (`targets`) mengembalikan array.
        const { suratMasukId, sourceUnitId, targets, instruksi, ccUnits, bentuk } = req.body as CreateDistribution;

        if (!suratMasukId || !sourceUnitId) {
            return res.status(400).json({ error: 'suratMasukId dan sourceUnitId wajib diisi' });
        }

        // Prevent sending on behalf of another unit: the caller must be allowed to act
        // for sourceUnitId. Only super_admin may act for any unit; read-only roles
        // such as auditor never reach this point (canWriteMiddleware above).
        const callerRole = (req.user?.role || 'user') as Role;
        if (!canAccessUnit(callerRole, req.user?.unitKerjaId || null, sourceUnitId)) {
            return res.status(403).json({ error: 'Anda tidak berwenang mendistribusikan surat atas nama unit tersebut' });
        }

        const sourceAccess = await recordAccessService.check(req.user, 'surat_masuk', suratMasukId);
        if (!sourceAccess.exists || !sourceAccess.mutable || sourceAccess.unitKerjaId !== sourceUnitId) {
            return res.status(404).json({ error: 'Data tidak ditemukan.' });
        }

        const rows = await distributionService.distributeMany({
            suratMasukId,
            sourceUnitId,
            targets: targets ?? [],
            instruksi,
            ccUnits,
            sentBy: req.user?.id,
        }, {
            userId: req.user?.id,
            userEmail: req.user?.email,
            ipAddress: req.ip,
        });

        res.status(201).json({ success: true, data: bentuk === 'jamak' ? rows : rows[0] });
    } catch (error) {
        next(error);
    }
});

/**
 * @route PUT /api/distributions/:id/receive
 * @desc Terima eksplisit; hanya bila surat induk dapat dibaca (checkRead).
 */
router.put('/:id/receive', canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        if (!unitKerjaId) return;
        const record = await distributionService.findById(id, unitKerjaId);
        if (!record) {
            return res.status(404).json({ error: 'Distribusi tidak ditemukan.' });
        }
        const baca = await recordAccessService.checkRead(req.user, 'surat_masuk', record.surat.id);
        if (!baca.exists || !baca.allowed) {
            return res.status(403).json({ error: PESAN_BELUM_DAPAT_MEMBACA });
        }
        const result = await distributionService.receive(
            id,
            req.user?.id || '',
            unitKerjaId,
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
        );

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

/**
 * @route PUT /api/distributions/:id/process
 * @desc Penyelesaian disposisi (surat keluar penyelesaian ATAU catatan ≥ 10 karakter).
 *       checkRead atas induk diperiksa di layanan, di dalam transaksi berkunci.
 */
router.put('/:id/process', canWriteMiddleware(), validateBody(processDistributionSchema), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        if (!unitKerjaId) return;
        if (!(await distributionService.findById(id, unitKerjaId))) {
            return res.status(404).json({ error: 'Distribusi tidak ditemukan.' });
        }
        const result = await distributionService.process(
            id,
            unitKerjaId,
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
            req.body,
            req.user,
        );

        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
});

/**
 * @route PUT /api/distributions/:id/reject
 * @desc Tolak & Kembalikan. Tetap tersedia untuk baris tersamar (target tidak
 *       perlu dapat membaca surat); responsnya disamarkan bila surat induk tidak
 *       terbaca oleh pemanggil (A-I1).
 */
router.put('/:id/reject', canWriteMiddleware(), validateBody(rejectDistributionSchema), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const { reason } = req.body;

        if (!reason) {
            return res.status(400).json({ error: 'Alasan penolakan wajib diisi' });
        }
        const unitKerjaId = resolveConcreteDistributionUnit(req, res);
        if (!unitKerjaId) return;
        const record = await distributionService.findById(id, unitKerjaId);
        if (!record) {
            return res.status(404).json({ error: 'Distribusi tidak ditemukan.' });
        }

        const result = await distributionService.reject(
            id,
            reason,
            unitKerjaId,
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip },
        );

        // A-I1 (§4.8): Tolak tersedia untuk baris tersamar, jadi responsnya pun
        // wajib tersamar bila pemanggil (setelah penolakan) tidak dapat membaca
        // surat induk -- jangan bocorkan id surat, instruksi, atau catatan.
        // N-3: penolakan sudah ter-commit; kegagalan cek baca pasca-commit tidak
        // boleh menjadi 500 (klien akan mengira Tolak gagal). Gagal tertutup:
        // kembalikan bentuk tersamar.
        let dapatBaca = false;
        try {
            const baca = await recordAccessService.checkRead(req.user, 'surat_masuk', record.surat.id);
            dapatBaca = baca.exists && baca.allowed;
        } catch (error) {
            log.error({ err: error, distribusiId: id }, 'Cek baca setelah Tolak gagal; respons disamarkan');
        }
        res.json({ success: true, data: dapatBaca ? result : distributionService.samarkan(result) });
    } catch (error) {
        next(error);
    }
});

export default router;
