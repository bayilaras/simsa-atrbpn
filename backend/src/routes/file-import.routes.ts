import { Router, type NextFunction, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authMiddleware, type AuthRequest } from '../middlewares/auth.middleware';
import { canWriteMiddleware } from '../middlewares/role.middleware.js';
import { importLimiter, importDiscoveryLimiter, importPreviewLimiter } from '../middlewares/rate-limiter.middleware.js';
import { validateBody } from '../middlewares/validate.middleware.js';
import { PayloadTooLargeError, ValidationError } from '../utils/errors.js';
import { fileImportService } from '../services/file-import.service.js';
import { IMPORT_FILE_LIMITS, assertImportFileType, type ImportFileUpload } from '../services/import-file-reader.js';
import { GOOGLE_SHEETS_LIMITS } from '../services/google-sheets-source.js';
import { IMPORT_TIME_BUDGET_MS, type ImportResume } from '../services/import-resume.js';
import { importAuditContext, importSync, resolveImportUnit, withImportRequest } from './import-request.js';
import { boundedMulterLimits } from '../utils/upload-security.js';

/**
 * CSV/XLSX import of surat masuk/keluar with the Google Sheets import's
 * column mapping and resumable parts. Mounted at /api/import/berkas. The
 * older exact-header CSV endpoints under /api/migration stay for older
 * clients; /api/migration/arsip remains the archive import.
 */
const router = Router();
router.use(authMiddleware);

const upload = multer({
    // Held in memory for this request only; the source file is never stored.
    storage: multer.memoryStorage(),
    limits: boundedMulterLimits({ fileSize: IMPORT_FILE_LIMITS.bytes, files: 1, fields: 8, fieldSize: 1024, parts: 9 }),
    fileFilter: (_req, file, callback) => {
        try { assertImportFileType(file.originalname, file.mimetype); callback(null, true); }
        catch (error) { callback(error as Error); }
    },
});

function receiveFile(req: AuthRequest, res: Response, next: NextFunction) {
    upload.single('file')(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError) {
            next(error.code === 'LIMIT_FILE_SIZE'
                ? new PayloadTooLargeError('Berkas melebihi batas 4 MiB. Pecah data menjadi beberapa berkas.')
                : new ValidationError('Kirim satu berkas CSV atau XLSX pada kolom "file".'));
            return;
        }
        if (error) { next(error); return; }
        if (!req.file) { next(new ValidationError('Pilih berkas CSV atau XLSX.')); return; }
        next();
    });
}

const uploaded = (req: AuthRequest): ImportFileUpload => req.file!;
// Tab names are matched exactly, including spaces.
const sheet = z.string().min(1).max(100).regex(/^[^\u0000-\u001f]+$/).optional();
const sheetsInput = z.object({}).strict();
const previewInput = z.object({
    type: z.enum(['surat-masuk', 'surat-keluar']).default('surat-masuk'),
    sheet,
    maxRows: z.string().regex(/^\d{1,3}$/).transform(Number)
        .pipe(z.number().int().min(1).max(GOOGLE_SHEETS_LIMITS.previewRows)).default(10),
    // The destination unit; with it the preview also finds the rows already recorded there.
    unitKerjaId: z.string().trim().max(50).optional(),
}).strict();
const importInput = z.object({
    sheet,
    unitKerjaId: z.string().trim().max(50).optional(),
    // A later part names its first data row and the prefixHash the previous part returned.
    startRow: z.string().regex(/^\d{1,4}$/).transform(Number).pipe(z.number().int().max(GOOGLE_SHEETS_LIMITS.dataRows)).optional(),
    prefixHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    // Update letters already recorded when the file changed them (see import-sync).
    sinkron: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
}).strict().refine(body => body.startRow === undefined
    ? body.prefixHash === undefined
    : body.startRow === 0 || body.prefixHash !== undefined, {
    message: 'prefixHash wajib dikirim bersama startRow dari bagian impor sebelumnya.', path: ['prefixHash'],
});

router.post('/lembar', importDiscoveryLimiter, canWriteMiddleware(), receiveFile, validateBody(sheetsInput), async (req: AuthRequest, res, next) => {
    try { res.json(await fileImportService.sheets(uploaded(req))); } catch (error) { next(error); }
});

router.post('/preview', importPreviewLimiter, canWriteMiddleware(), receiveFile, validateBody(previewInput), async (req: AuthRequest, res, next) => {
    try {
        const { type, sheet: name, maxRows } = req.body;
        // Rows are judged for the importing user; a named unit is resolved and authorized as the import resolves it.
        const unitKerjaId = req.body.unitKerjaId === undefined ? undefined : resolveImportUnit(req, res);
        if (unitKerjaId === null) return;
        res.json(await fileImportService.preview(uploaded(req), name, maxRows, type, { importer: importAuditContext(req), unitKerjaId }));
    } catch (error) { next(error); }
});

for (const kind of ['masuk', 'keluar'] as const) {
    router.post(`/surat-${kind}`, importLimiter, canWriteMiddleware(), receiveFile, validateBody(importInput), async (req: AuthRequest, res, next) => {
        try {
            const unitKerjaId = resolveImportUnit(req, res);
            if (!unitKerjaId) return;
            const audit = importAuditContext(req);
            // Each part re-sends the same file; without startRow the whole file is one request.
            const resume: ImportResume | undefined = req.body.startRow === undefined ? undefined
                : { startRow: req.body.startRow, prefixHash: req.body.prefixHash, deadlineAt: Date.now() + IMPORT_TIME_BUDGET_MS };
            const result = await withImportRequest(req, res, options => fileImportService.importSurat(`surat-${kind}`, uploaded(req),
                req.body.sheet, unitKerjaId, audit, options, resume, importSync(req, req.body.sinkron)));
            if (!res.destroyed) res.json({ ...result, ...(res.locals.requestId ? { requestId: res.locals.requestId } : {}) });
        } catch (error) { next(error); }
    });
}

export default router;
