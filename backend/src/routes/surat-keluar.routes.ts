import { scheduleMalwareScanWake } from '../services/malware-scan-dispatch.service.js';
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { ARCHIVE_UPLOAD_MAX_BYTES, isPdfUploadMetadata } from '../config/archive-upload.js';
import { boundedMulterLimits, sanitizeUploadFileName } from '../utils/upload-security.js';
import { ValidationError } from '../utils/errors.js';
import { suratKeluarService } from '../services/surat-keluar.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware } from '../middlewares/role.middleware';
import { validateBody, validateQuery, validateIdParam } from '../middlewares/validate.middleware';
import { badanGalatValidasi } from '../utils/galat-validasi.js';
import {
    createSuratKeluarSchema,
    updateSuratKeluarSchema,
    querySuratKeluarSchema,
    nextSuratNumberQuerySchema,
    archiveRegistrationSchema,
    hapusSuratSchema,
} from '../validators/schemas';
import { createLogger } from '../utils/logger';
import { tahunQuerySchema } from '../validators/daftar-query.schemas.js';
import { blobStorageService } from '../services/blob-storage.service';
import { deleteRequestCreatedBlob } from '../utils/blob-upload-compensation.js';
import { bolehMemakaiLokasiUnit, resolveRecordUnitScope, scopeForAuthorizedRead } from '../utils/record-unit-scope.js';
import {
    sanitizeSuratKeluarWithLinks,
    sanitizeSuratRecord,
} from '../utils/sanitize-surat-response.js';
import {
    allowedSecurityClassifications,
    isAllowedForClassification,
    normalizeSecurityClassification,
    recordAccessService,
} from '../services/record-access.service.js';
import { PESAN_KELAS_MELEBIHI_KEWENANGAN, PESAN_LOKASI_SIMPAN_TIDAK_SESUAI, PESAN_SURAT_HAPUS_TIDAK_DITEMUKAN } from '../constants/pesan-akses.js';
import auditLogService from '../services/audit-log.service.js';
import { suratAksiPayload } from '../services/rangkaian/aksi.js';
import { alasanArsipSatuanDitahan, kesiapanArsipSurat } from '../services/rangkaian/kesiapan-arsip.js';
import { badanPerluPersetujuan, rekamanPerluPersetujuan } from '../services/access/perlu-persetujuan.js';
import { approvalService } from '../services/approval.service.js';
import { berkasHanyaTayang } from '../services/access/berkas-akses.js';
import { fileValidationMiddleware } from '../middlewares/file-validation.middleware.js';
import { sanitizeMultipartInput } from '../middlewares/sanitize.middleware.js';
import { uploadLimiter } from '../middlewares/rate-limiter.middleware.js';

const multipartUploadLimiter = (req: Request, res: Response, next: NextFunction) =>
    req.is('multipart/form-data') ? uploadLimiter(req, res, next) : next();

const log = createLogger('SuratKeluarRoutes');

// Keep uploads in memory until the private Blob ingest path accepts them.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: boundedMulterLimits({ fileSize: ARCHIVE_UPLOAD_MAX_BYTES, files: 1, fields: 40 }),
    fileFilter: (req, file, cb) => {
        if (isPdfUploadMetadata(file.originalname, file.mimetype)) {
            cb(null, true);
        } else {
            cb(new ValidationError('Hanya PDF yang diperbolehkan (maks. 10 MiB).'));
        }
    }
});

const router = Router();

function resolveListUnitKerjaId(req: AuthRequest, requested?: string): string | null {
    const scope = resolveRecordUnitScope(req);
    return scope === null ? requested || null : scope;
}

function sendValidationFailure(res: Response, issues: Array<{ path: PropertyKey[]; message: string }>) {
    return res.status(400).json(badanGalatValidasi(issues));
}

// UUID surat masuk sumber hanya untuk pengguna yang boleh membaca surat itu;
// detail sumber yang tidak terbaca memberi 404, jadi id-nya ikut disembunyikan.
async function balasanUntukTerbaca(req: AuthRequest, suratMasukId: string | null | undefined) {
    if (!suratMasukId) return null;
    const access = await recordAccessService.checkRead(req.user, 'surat_masuk', suratMasukId);
    return access.exists && access.allowed ? suratMasukId : null;
}

// Id arsip hanya untuk pengguna yang boleh membuka detail arsip itu
// (pemeriksaan yang sama dengan GET /api/arsip/:id).
async function arsipIdTerbaca(req: AuthRequest, suratId: string) {
    const arsipId = await suratKeluarService.findArsipId(suratId);
    if (!arsipId) return null;
    const access = await recordAccessService.check(req.user, 'arsip', arsipId);
    return access.exists && access.allowed ? arsipId : null;
}

router.use(authMiddleware);

// GET /api/surat-keluar - List with pagination
router.get('/', validateQuery(querySuratKeluarSchema), async (req: AuthRequest, res, next) => {
    try {
        // Use validated query from res.locals (set by validateQuery middleware)
        const validatedQuery = res.locals.validatedQuery || {};
        const { tahun, tanggalDari, tanggalSampai, naskahDinas, status, klasifikasiFasilitatif, klasifikasiSubstantif, search, persetujuan, urutan, page, limit } = validatedQuery;

        // Resolve unitKerjaId based on user's role (enforces unit kerja isolation)
        const unitKerjaId = resolveListUnitKerjaId(req, validatedQuery.unitKerjaId);

        const result = await suratKeluarService.findAll({
            unitKerjaId,
            tahun,
            tanggalDari,
            tanggalSampai,
            naskahDinas,
            status,
            klasifikasiFasilitatif,
            klasifikasiSubstantif,
            search,
            persetujuan,
            urutan,
            page,
            limit,
            securityClassifications: allowedSecurityClassifications(req.user),
            pembaca: req.user,
        });

        res.json({
            success: true,
            ...result,
            data: result.data.map((item) => sanitizeSuratRecord(item, 'surat_keluar')),
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/surat-keluar/next-number - Get next number
router.get('/next-number', async (req: AuthRequest, res, next) => {
    try {
        const queryValidation = nextSuratNumberQuerySchema.safeParse(req.query);
        if (!queryValidation.success) {
            return res.status(400).json({ error: 'Parameter preview nomor surat tidak valid' });
        }
        const requestedUnit = queryValidation.data.unitKerjaId;
        const unitKerjaId = resolveListUnitKerjaId(req, requestedUnit);

        if (!unitKerjaId) {
            return res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        }

        const preview = await suratKeluarService.getNextNumber(
            unitKerjaId as string,
            {
                tahun: queryValidation.data.tahun,
                tanggalSurat: queryValidation.data.tanggalSurat,
                naskahDinas: queryValidation.data.naskahDinas,
                noUrut: queryValidation.data.noUrut,
            },
        );

        res.json({ success: true, data: preview });
    } catch (error) {
        next(error);
    }
});

// GET /api/surat-keluar/stats
router.get('/stats', validateQuery(tahunQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        // Resolve unitKerjaId based on user's role (enforces unit kerja isolation)
        const requestedUnit = typeof req.query.unitKerjaId === 'string' ? req.query.unitKerjaId : undefined;
        const unitKerjaId = resolveListUnitKerjaId(req, requestedUnit);
        const tahun: number | undefined = res.locals.validatedQuery?.tahun;

        const stats = await suratKeluarService.getStats(
            unitKerjaId,
            tahun,
            allowedSecurityClassifications(req.user),
        );

        res.json({ success: true, data: stats });
    } catch (error) {
        next(error);
    }
});

// GET /api/surat-keluar/:id - pemilik, atau lintas unit via rangkaian (selalu read-only)
router.get('/:id', validateIdParam(), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const access = await recordAccessService.checkRead(req.user, 'surat_keluar', id);
        if (!access.exists || !access.allowed) {
            const perlu = await rekamanPerluPersetujuan(req.user, 'surat_keluar', id, access);
            if (perlu) return res.status(403).json(badanPerluPersetujuan(perlu));
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }
        const result = await suratKeluarService.findById(id, scopeForAuthorizedRead(req, access));
        if (!result) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }
        if (access.via !== 'owner') {
            await auditLogService.logActionOrThrow({
                userId: req.user?.id,
                userEmail: req.user?.email,
                action: 'view_via_rangkaian',
                entityType: 'surat_keluar',
                entityId: id,
                changes: { via: access.via, rangkaianId: access.rangkaianId, grantId: access.grantId },
                ipAddress: req.ip,
            });
        }

        // P3 (§7): aksiDiizinkan/statusAlur dari server; hanya membaca.
        // pengajuanAtasNama hanya petunjuk tampilan; rute pengajuan memeriksa ulang.
        const [aksi, balasanUntuk, arsipId, pengajuanAtasNama] = await Promise.all([
            suratAksiPayload(req.user!, 'surat_keluar', id, access),
            balasanUntukTerbaca(req, result.balasanUntuk),
            arsipIdTerbaca(req, id),
            access.via === 'owner'
                ? approvalService.pengajuanAtasNamaUntuk(result as any, {
                    id: req.user!.id,
                    role: req.user!.role,
                    unitKerjaId: req.user!.unitKerjaId,
                })
                : Promise.resolve(null),
        ]);
        res.json({
            success: true,
            data: {
                ...sanitizeSuratRecord(result, 'surat_keluar'),
                balasanUntuk,
                arsipId,
                pengajuanAtasNama,
                aksesMelalui: access.via,
                berkasHanyaTayang: berkasHanyaTayang(access),
                ...aksi,
            },
        });
    } catch (error) {
        next(error);
    }
});

// POST /api/surat-keluar
router.post('/',
    canWriteMiddleware(),
    multipartUploadLimiter,
    upload.single('file'),
    // sanitizeInput global berjalan sebelum multer; isi multipart disaring di sini.
    sanitizeMultipartInput,
    fileValidationMiddleware,
    async (req: AuthRequest, res, next) => {
        let requestCreatedBlobUrl: string | null = null;
        let requestCreatedObjectGeneration: string | null = null;
        try {
            const file = req.file;

            const bodyValidation = createSuratKeluarSchema.safeParse(req.body);
            if (!bodyValidation.success) {
                return sendValidationFailure(res, bodyValidation.error.issues);
            }

            if (!isAllowedForClassification(req.user, bodyValidation.data.klasifikasiKeamanan)) {
                return res.status(403).json({ error: PESAN_KELAS_MELEBIHI_KEWENANGAN });
            }

            const unitScope = resolveRecordUnitScope(req);
            const serverUnitKerjaId = unitScope === null ? bodyValidation.data.unitKerjaId : unitScope;

            if (!serverUnitKerjaId) {
                return res.status(403).json({ error: 'Unit kerja pengguna belum ditetapkan.' });
            }

            // Wewenang tindak lanjut (pemilik induk / target disposisi hidup / pengawas)
            // dan checkRead atas induk diperiksa di hook, di dalam transaksi create.

            if (file && bodyValidation.data.filePath) {
                return res.status(400).json({
                    success: false,
                    error: 'Pilih salah satu metode unggah berkas.',
                });
            }

            // Determine the locator from either direct upload or server fallback.
            let filePath: string | null = bodyValidation.data.filePath || null;
            let fileOriginalName: string | null = bodyValidation.data.fileOriginalName || null;

            // Multipart is a bounded server-side compatibility path.
            if (file && file.buffer && !filePath) {
                try {
                    const safeFileName = sanitizeUploadFileName(file.originalname, 'surat-keluar.pdf');
                    const blobFile = await blobStorageService.uploadUntrustedFile({
                        fileName: safeFileName,
                        mimeType: file.mimetype,
                        buffer: file.buffer,
                        folder: 'surat-keluar',
                    });
                    requestCreatedBlobUrl = blobFile.url;
                    requestCreatedObjectGeneration = blobFile.generation || null;
                    filePath = `blob:${blobFile.url}`;
                    fileOriginalName = safeFileName;
                    log.info({ mimeType: file.mimetype, sizeBytes: file.size }, 'File uploaded to private object storage');
                } catch (uploadError: any) {
                    log.error({ err: uploadError }, 'Failed to upload file to private object storage');
                    return res.status(500).json({
                        success: false,
                        error: 'Gagal mengunggah file',
                        code: 'BLOB_UPLOAD_FAILED',
                    });
                }
            }

            if (filePath && !fileOriginalName) {
                return res.status(400).json({
                    success: false,
                    error: 'Nama asli berkas wajib disertakan untuk registrasi bitstream.',
                });
            }

            const result = await suratKeluarService.create({
                ...bodyValidation.data,
                unitKerjaId: serverUnitKerjaId,
                createdBy: req.user?.id,
                actor: req.user,
                filePath,
                fileOriginalName,
            }, {
                userId: req.user?.id,
                userEmail: req.user?.email,
                ipAddress: req.ip,
            }, bodyValidation.data.filePath && req.user ? {
                blobUrl: bodyValidation.data.filePath,
                purpose: 'surat_keluar',
                uploadedBy: req.user.id,
            } : undefined, filePath && fileOriginalName ? {
                fileName: fileOriginalName,
                locator: filePath,
                mimeType: file?.mimetype,
                buffer: file?.buffer,
                uploadedById: req.user?.id,
                objectGeneration: file ? requestCreatedObjectGeneration : undefined,
            } : undefined);

            requestCreatedBlobUrl = null;

            if (filePath) scheduleMalwareScanWake();
            res.status(201).json({ success: true, data: sanitizeSuratRecord(result, 'surat_keluar') });
        } catch (error) {
            await deleteRequestCreatedBlob(requestCreatedBlobUrl, {
                operation: 'surat_keluar_create',
                userId: req.user?.id,
            }, requestCreatedObjectGeneration);
            next(error);
        }
    }
);

// PUT /api/surat-keluar/:id - Update (supports file upload)
router.put('/:id', validateIdParam(),
    canWriteMiddleware(),
    multipartUploadLimiter,
    upload.single('file'),
    // sanitizeInput global berjalan sebelum multer; isi multipart disaring di sini.
    sanitizeMultipartInput,
    fileValidationMiddleware,
    async (req: AuthRequest, res, next) => {
        let requestCreatedBlobUrl: string | null = null;
        let requestCreatedObjectGeneration: string | null = null;
        try {
            const id = req.params.id as string;
            const file = req.file;
            const unitScope = resolveRecordUnitScope(req);
            const existing = await suratKeluarService.findById(id, unitScope);

            if (!existing) {
                return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
            }
            const access = await recordAccessService.check(req.user, 'surat_keluar', id);
            // Pembaca surat diberi tahu alasannya; selain itu 404 agar keberadaan surat tidak terbuka.
            if (!access.exists || !access.mutable) {
                if (!(access.exists && access.allowed && existing.isArchived)) {
                    return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
                }
            }
            if (existing.isArchived) {
                return res.status(409).json({
                    error: 'Surat yang sudah diarsipkan tidak dapat diubah.',
                });
            }
            if (!['draft', 'rejected'].includes(existing.approvalStatus)) {
                return res.status(409).json({
                    error: 'Surat yang sedang atau telah disetujui tidak dapat diedit. Tolak alur aktif atau buat surat koreksi baru.',
                });
            }

            // Validate and strip unknown fields from body
            const bodyValidation = updateSuratKeluarSchema.safeParse(req.body);

            if (!bodyValidation.success) {
                return sendValidationFailure(res, bodyValidation.error.issues);
            }
            // Plafon peran yang sama dengan POST; mengirim ulang kelas yang sudah
            // melekat bukan kenaikan (sama dengan PUT arsip).
            if (
                bodyValidation.data.klasifikasiKeamanan !== undefined
                && !isAllowedForClassification(req.user, bodyValidation.data.klasifikasiKeamanan)
                && normalizeSecurityClassification(bodyValidation.data.klasifikasiKeamanan)
                    !== normalizeSecurityClassification(existing.klasifikasiKeamanan)
            ) {
                return res.status(403).json({ error: PESAN_KELAS_MELEBIHI_KEWENANGAN });
            }

            if (file && bodyValidation.data.filePath) {
                return res.status(400).json({
                    success: false,
                    error: 'Pilih salah satu metode unggah berkas.',
                });
            }

            const updateData: any = bodyValidation.data;

            // If filePath came from direct upload, use its pending lease.
            // Otherwise, if a file was uploaded via multipart (legacy), upload to Blob server-side
            if (file && file.buffer && !updateData.filePath) {
                try {
                    const safeFileName = sanitizeUploadFileName(file.originalname, 'surat-keluar.pdf');
                    const blobFile = await blobStorageService.uploadUntrustedFile({
                        fileName: safeFileName,
                        mimeType: file.mimetype,
                        buffer: file.buffer,
                        folder: 'surat-keluar',
                    });
                    requestCreatedBlobUrl = blobFile.url;
                    requestCreatedObjectGeneration = blobFile.generation || null;
                    updateData.filePath = `blob:${blobFile.url}`;
                    updateData.fileOriginalName = safeFileName;
                    log.info({ mimeType: file.mimetype, sizeBytes: file.size }, 'File uploaded to private object storage (update)');
                } catch (uploadError: any) {
                    log.error({ err: uploadError }, 'Failed to upload file to private object storage');
                    return res.status(500).json({
                        success: false,
                        error: 'Gagal mengunggah file',
                        code: 'BLOB_UPLOAD_FAILED',
                    });
                }
            }

            const isNewClientBlob = Boolean(
                !file
                && bodyValidation.data.filePath
                && bodyValidation.data.filePath !== existing.filePath,
            );
            if (isNewClientBlob && !updateData.fileOriginalName) {
                return res.status(400).json({
                    success: false,
                    error: 'Nama asli berkas wajib disertakan untuk registrasi bitstream.',
                });
            }
            const shouldRegisterAttachment = Boolean(
                updateData.filePath
                && updateData.fileOriginalName
                && (file || updateData.filePath !== existing.filePath),
            );
            const result = await suratKeluarService.update(
                id,
                updateData,
                unitScope,
                isNewClientBlob && req.user ? {
                    blobUrl: bodyValidation.data.filePath!,
                    purpose: 'surat_keluar',
                    uploadedBy: req.user.id,
                } : undefined,
                {
                    userId: req.user?.id,
                    userEmail: req.user?.email,
                    ipAddress: req.ip,
                },
                shouldRegisterAttachment ? {
                    fileName: updateData.fileOriginalName,
                    locator: updateData.filePath,
                    mimeType: file?.mimetype,
                    buffer: file?.buffer,
                    uploadedById: req.user?.id,
                    objectGeneration: file ? requestCreatedObjectGeneration : undefined,
                } : undefined,
            );

            if (!result) {
                await deleteRequestCreatedBlob(requestCreatedBlobUrl, {
                    operation: 'surat_keluar_update_not_found',
                    entityId: id,
                }, requestCreatedObjectGeneration);
                requestCreatedBlobUrl = null;
                return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
            }

            requestCreatedBlobUrl = null;

            if (shouldRegisterAttachment) scheduleMalwareScanWake();
            res.json({ success: true, data: sanitizeSuratRecord(result, 'surat_keluar') });
        } catch (error: any) {
            await deleteRequestCreatedBlob(requestCreatedBlobUrl, {
                operation: 'surat_keluar_update',
                entityId: req.params.id,
                userId: req.user?.id,
            }, requestCreatedObjectGeneration);
            log.error({ err: error }, 'Failed to update outgoing letter');
            next(error);
        }
    }
);

// DELETE /api/surat-keluar/:id
router.delete('/:id', validateIdParam(), canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const unitScope = resolveRecordUnitScope(req);
        const existing = await suratKeluarService.findById(id, unitScope);
        if (!existing) {
            return res.status(404).json({ error: 'Surat keluar not found', message: PESAN_SURAT_HAPUS_TIDAK_DITEMUKAN });
        }
        const access = await recordAccessService.check(req.user, 'surat_keluar', id);
        // Pembaca surat diberi tahu alasannya; selain itu 404 agar keberadaan surat tidak terbuka.
        if (!access.exists || !access.mutable) {
            if (!(access.exists && access.allowed && existing.isArchived)) {
                return res.status(404).json({ error: 'Surat keluar not found', message: PESAN_SURAT_HAPUS_TIDAK_DITEMUKAN });
            }
        }
        if (existing.isArchived) {
            return res.status(409).json({
                error: 'Surat yang telah diarsipkan tidak dapat dihapus melalui CRUD.',
            });
        }
        if (!['draft', 'rejected'].includes(existing.approvalStatus)) {
            return res.status(409).json({
                error: 'Surat yang sedang atau telah disetujui tidak dapat dihapus.',
            });
        }
        // Alasan dicatat di audit hapus dan tampil di daftar Surat Terhapus.
        const badan = hapusSuratSchema.safeParse(req.body ?? {});
        if (!badan.success) {
            return sendValidationFailure(res, badan.error.issues);
        }
        const result = await suratKeluarService.delete(id, req.user?.id, unitScope, {
            userId: req.user?.id,
            userEmail: req.user?.email,
            ipAddress: req.ip,
        }, { alasan: badan.data.alasan });

        if (!result) {
            return res.status(404).json({ error: 'Surat keluar not found', message: PESAN_SURAT_HAPUS_TIDAK_DITEMUKAN });
        }

        res.json({ success: true, message: 'Surat keluar berhasil dihapus.' });
    } catch (error) {
        next(error);
    }
});

// POST /api/surat-keluar/:id/archive-full - Archive with metadata (creates arsip entry)
router.post('/:id/archive-full', validateIdParam(), canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const existing = await suratKeluarService.findById(id, resolveRecordUnitScope(req));

        if (!existing) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }
        // Access first, so the approval status of a letter the caller cannot
        // open is not revealed through a 409.
        const access = await recordAccessService.check(req.user, 'surat_keluar', id);
        if (!access.exists || !access.mutable) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }
        if (existing.approvalStatus !== 'approved') {
            return res.status(409).json({
                error: 'Surat keluar harus memperoleh persetujuan final sebelum dapat diregistrasikan sebagai arsip.',
            });
        }
        // Surat anggota alur surat diarsipkan utuh bersama alurnya (Arsipkan Berkas), bukan satu per satu.
        const arsipDitahan = alasanArsipSatuanDitahan(await kesiapanArsipSurat('surat_keluar', id));
        if (arsipDitahan) {
            return res.status(409).json({ error: arsipDitahan, message: arsipDitahan, code: 'ARSIP_MELALUI_ALUR_SURAT' });
        }
        const parsed = archiveRegistrationSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json(badanGalatValidasi(parsed.error.issues));
        }
        // Kelas arsip >= kelas sumber ditegakkan ArsipService di bawah kunci
        // baris. Plafon peran tidak berlaku bagi kelas yang sama dengan kelas
        // sumber: pemegang grant kelola (access.mutable) mempertahankan kelas
        // sumber walau melampaui plafonnya, alih-alih dipaksa menurunkannya.
        const kelasSumber = normalizeSecurityClassification(access.classification);
        const kelasArsip = parsed.data.klasifikasiKeamanan ?? kelasSumber;
        if (!isAllowedForClassification(req.user, kelasArsip) && kelasArsip !== kelasSumber) {
            return res.status(403).json({ error: PESAN_KELAS_MELEBIHI_KEWENANGAN });
        }
        if (parsed.data.storageLocationId
            && !bolehMemakaiLokasiUnit(req, access.unitKerjaId || existing.unitKerjaId)) {
            return res.status(400).json({ error: PESAN_LOKASI_SIMPAN_TIDAK_SESUAI });
        }

        const { arsipService } = await import('../services/arsip.service');

        const result = await arsipService.archiveFromSuratKeluar(id, {
            ...parsed.data,
            createdBy: req.user?.id,
        }, access.unitKerjaId || existing.unitKerjaId, {
            userId: req.user?.id,
            userEmail: req.user?.email,
            ipAddress: req.ip,
        });

        res.json({ success: true, data: result, message: 'Surat keluar diarsipkan ke modul Arsip' });
    } catch (error: unknown) {
        if (error instanceof Error && error.message === 'Surat keluar sudah diarsipkan') {
            return res.status(400).json({ error: error.message });
        }
        next(error);
    }
});

// POST /api/surat-keluar/:id/archive - Simple archive
router.post('/:id/archive', canWriteMiddleware(), async (req: AuthRequest, res, next) => {
    void req;
    void next;
    return res.status(410).json({
        success: false,
        error: 'Jalur arsip sederhana telah dinonaktifkan',
        message: 'Gunakan archive-full agar metadata, JRA, klasifikasi, dan snapshot peraturan tercatat secara atomik.',
    });
});

// GET /api/surat-keluar/:id/source - Get source surat masuk yang dibalas
router.get('/:id/source', validateIdParam(), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const unitScope = resolveRecordUnitScope(req);
        const existing = await suratKeluarService.findById(id, unitScope);

        if (!existing) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }
        const parentAccess = await recordAccessService.check(req.user, 'surat_keluar', id);
        if (!parentAccess.exists || !parentAccess.allowed) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }

        const source = await suratKeluarService.getSourceSuratMasuk(id, unitScope);
        const sourceAccess = source
            ? await recordAccessService.check(req.user, 'surat_masuk', source.id)
            : null;
        res.json({
            success: true,
            data: source && sourceAccess?.exists && sourceAccess.allowed
                ? sanitizeSuratRecord(source, 'surat_masuk')
                : null,
        });
    } catch (error) {
        next(error);
    }
});

// GET /api/surat-keluar/:id/with-links - Get surat with all linked data
router.get('/:id/with-links', validateIdParam(), async (req: AuthRequest, res, next) => {
    try {
        const id = req.params.id as string;
        const result = await suratKeluarService.findByIdWithLinks(id, resolveRecordUnitScope(req));

        if (!result) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }
        const parentAccess = await recordAccessService.check(req.user, 'surat_keluar', id);
        if (!parentAccess.exists || !parentAccess.allowed) {
            return res.status(404).json({ error: 'Surat keluar not found', message: 'Surat keluar tidak ditemukan.' });
        }

        const [sourceAccess, archiveAccess] = await Promise.all([
            result.sourceSuratMasuk
                ? recordAccessService.check(req.user, 'surat_masuk', result.sourceSuratMasuk.id)
                : Promise.resolve(null),
            result.arsipEntry
                ? recordAccessService.check(req.user, 'arsip', result.arsipEntry.id)
                : Promise.resolve(null),
        ]);
        const sourceVisible = Boolean(sourceAccess?.exists && sourceAccess.allowed);
        const sanitized = sanitizeSuratKeluarWithLinks({
            ...result,
            balasanUntuk: sourceVisible ? result.balasanUntuk : null,
            sourceSuratMasuk: sourceVisible ? result.sourceSuratMasuk : null,
            arsipEntry: archiveAccess?.exists && archiveAccess.allowed ? result.arsipEntry : null,
        });
        res.json({ success: true, data: sanitized });
    } catch (error) {
        next(error);
    }
});

export default router;
