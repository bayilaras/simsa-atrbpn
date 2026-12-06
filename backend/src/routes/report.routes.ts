import { Router, Response } from 'express';
import { reportService, ReportFilters, ArsipReportFilters, LendingReportFilters } from '../services/report.service';
import { exportService } from '../services/export.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { permissionMiddleware } from '../middlewares/role.middleware';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { createLogger } from '../utils/logger';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { exportLimiter } from '../middlewares/rate-limiter.middleware';
import { ExportCompletenessError } from '../services/export-completeness.js';
import { auditExport } from '../services/export-audit';
import { keteranganPeriodeLaporan, periodeLaporanArsip, periodeLaporanSurat } from '../services/laporan-periode';
import { jakartaDate } from '../utils/jakarta-date.js';
import { eksporPeminjamanService, STATUS_PEMINJAMAN } from '../services/export-peminjaman';
import { AKHIRAN_BERKAS, berkasDariTabel, JENIS_KONTEN, pilihanSaringan, SaringanEksporTidakSah, tanggalSaringan } from '../services/export-tabel';
import { validateQuery } from '../middlewares/validate.middleware.js';
import { daftarQuerySchema } from '../validators/daftar-query.schemas.js';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';

const log = createLogger('ReportRoutes');

function tanggalIsoOpsional(value: unknown): string | null | undefined {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const parsed = Date.parse(`${value}T00:00:00Z`);
        if (!Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value) return value;
    }
    return null;
}

function tahunLaporanOpsional(value: unknown): number | undefined | null {
    if (value === undefined || value === '') return undefined;
    if (typeof value !== 'string' || !/^\d{4}$/.test(value.trim())) return null;
    const parsed = Number(value.trim());
    return parsed >= 1900 && parsed <= 2100 ? parsed : null;
}

const REPORT_PERIODS = new Set(['daily', 'weekly', 'monthly', 'yearly']);
const ARSIP_REPORT_TYPES = new Set(['all', 'expiring', 'permanent', 'destroyed']);
const LENDING_REPORT_STATUSES = new Set(['all', 'borrowed', 'returned', 'overdue']);

const router = Router();

router.use(authMiddleware);

// ==================== SURAT MASUK REPORTS ====================

router.get('/surat-masuk', permissionMiddleware('reports', 'read'), validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        const { year, month, tanggalDari, tanggalSampai, period, page, limit } = req.query;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const parsedYear = tahunLaporanOpsional(year);
        const parsedDari = tanggalIsoOpsional(tanggalDari);
        const parsedSampai = tanggalIsoOpsional(tanggalSampai);
        const parsedMonth = month !== undefined && month !== '' ? Number(month) : undefined;
        const validPeriod = period === undefined || period === '' || (typeof period === 'string' && REPORT_PERIODS.has(period));
        if (parsedYear === null || parsedDari === null || parsedSampai === null || !validPeriod || (parsedMonth !== undefined && (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12))) {
            res.status(400).json({ error: 'Parameter tanggal, tahun, bulan, atau periode laporan tidak valid.' });
            return;
        }

        const filters: ReportFilters = {
            unitKerjaId: unitKerjaId as string,
            year: parsedYear,
            month: parsedMonth,
            tanggalDari: parsedDari,
            tanggalSampai: parsedSampai,
            period: (period as 'daily' | 'weekly' | 'monthly' | 'yearly') || undefined,
            page: page ? parseInt(page as string, 10) : 1,
            limit: limit ? parseInt(limit as string, 10) : 50,
            securityClassifications: allowedSecurityClassifications(req.user),
        };

        const report = await reportService.getSuratMasukReport(filters);
        res.json(report);
    } catch (error) {
        log.error({ err: error }, 'Error getting surat masuk report:');
        res.status(500).json({ error: 'Failed to generate report', message: 'Laporan gagal dibuat. Silakan coba lagi.' });
    }
});

// ==================== SURAT KELUAR REPORTS ====================

router.get('/surat-keluar', permissionMiddleware('reports', 'read'), validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        const { year, tanggalDari, tanggalSampai, period, page, limit } = req.query;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const parsedYear = tahunLaporanOpsional(year);
        const parsedDari = tanggalIsoOpsional(tanggalDari);
        const parsedSampai = tanggalIsoOpsional(tanggalSampai);
        const validPeriod = period === undefined || period === '' || (typeof period === 'string' && REPORT_PERIODS.has(period));
        if (parsedYear === null || parsedDari === null || parsedSampai === null || !validPeriod) {
            res.status(400).json({ error: 'Parameter tanggal, tahun, atau periode laporan tidak valid.' });
            return;
        }

        const filters: ReportFilters = {
            unitKerjaId: unitKerjaId as string,
            year: parsedYear,
            tanggalDari: parsedDari,
            tanggalSampai: parsedSampai,
            period: (period as 'daily' | 'weekly' | 'monthly' | 'yearly') || undefined,
            page: page ? parseInt(page as string, 10) : 1,
            limit: limit ? parseInt(limit as string, 10) : 50,
            securityClassifications: allowedSecurityClassifications(req.user),
        };

        const report = await reportService.getSuratKeluarReport(filters);
        res.json(report);
    } catch (error) {
        log.error({ err: error }, 'Error getting surat keluar report:');
        res.status(500).json({ error: 'Failed to generate report', message: 'Laporan gagal dibuat. Silakan coba lagi.' });
    }
});

// ==================== ARSIP REPORTS ====================

router.get('/arsip', permissionMiddleware('reports', 'read'), validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        const { type, mediaType, daysAhead, year, page, limit } = req.query;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const parsedYear = tahunLaporanOpsional(year);
        const parsedType = type === undefined || type === '' ? 'all' : String(type);
        const parsedDaysAhead = daysAhead !== undefined && daysAhead !== '' ? Number(daysAhead) : 30;
        if (parsedYear === null || !ARSIP_REPORT_TYPES.has(parsedType) || !Number.isInteger(parsedDaysAhead) || parsedDaysAhead < 1 || parsedDaysAhead > 3650) {
            res.status(400).json({ error: 'Parameter laporan arsip tidak valid.' });
            return;
        }

        const filters: ArsipReportFilters = {
            unitKerjaId: unitKerjaId as string,
            type: parsedType as 'expiring' | 'permanent' | 'destroyed' | 'all',
            mediaType: mediaType as string | undefined,
            daysAhead: parsedDaysAhead,
            year: parsedYear,
            page: page ? parseInt(page as string, 10) : 1,
            limit: limit ? parseInt(limit as string, 10) : 50,
            securityClassifications: allowedSecurityClassifications(req.user),
        };

        const report = await reportService.getArsipReport(filters);
        res.json(report);
    } catch (error) {
        log.error({ err: error }, 'Error getting arsip report:');
        res.status(500).json({ error: 'Failed to generate report', message: 'Laporan gagal dibuat. Silakan coba lagi.' });
    }
});

// ==================== LENDING REPORTS ====================

router.get('/lending', permissionMiddleware('reports', 'read'), validateQuery(daftarQuerySchema), async (req: AuthRequest, res: Response) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        const { status, tanggalDari, tanggalSampai, page, limit } = req.query;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const parsedDari = tanggalIsoOpsional(tanggalDari);
        const parsedSampai = tanggalIsoOpsional(tanggalSampai);
        const parsedStatus = status === undefined || status === '' ? 'all' : String(status);
        if (parsedDari === null || parsedSampai === null || !LENDING_REPORT_STATUSES.has(parsedStatus)) {
            res.status(400).json({ error: 'Parameter tanggal atau status peminjaman tidak valid.' });
            return;
        }

        const filters: LendingReportFilters = {
            unitKerjaId,
            status: parsedStatus as 'borrowed' | 'returned' | 'overdue' | 'all',
            tanggalDari: parsedDari,
            tanggalSampai: parsedSampai,
            page: page ? parseInt(page as string, 10) : 1,
            limit: limit ? parseInt(limit as string, 10) : 50,
            securityClassifications: allowedSecurityClassifications(req.user),
        };

        const report = await reportService.getLendingReport(filters);
        res.json(report);
    } catch (error) {
        log.error({ err: error }, 'Error getting lending report:');
        res.status(500).json({ error: 'Failed to generate report', message: 'Laporan gagal dibuat. Silakan coba lagi.' });
    }
});

// ==================== SUMMARY REPORTS ====================

router.get('/summary', permissionMiddleware('reports', 'read'), async (req: AuthRequest, res: Response) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        const { year } = req.query;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
            return;
        }

        const parsedYear = tahunLaporanOpsional(year);
        if (parsedYear === null) {
            res.status(400).json({ error: 'Tahun laporan tidak valid.' });
            return;
        }

        const report = await reportService.getSummaryReport(
            unitKerjaId as string,
            parsedYear,
            allowedSecurityClassifications(req.user),
        );
        res.json(report);
    } catch (error) {
        log.error({ err: error }, 'Error getting summary report:');
        res.status(500).json({ error: 'Failed to generate report', message: 'Laporan gagal dibuat. Silakan coba lagi.' });
    }
});

// ==================== EXPORT REPORTS ====================

// Rekap peminjaman memakai penyaring tab Peminjaman (status, rentang tanggal
// pinjam), bukan tahun; didaftarkan sebelum rute ekspor umum di bawah.
router.get('/export/peminjaman/:format', exportLimiter, permissionMiddleware('reports', 'export'), async (req: AuthRequest, res: Response) => {
    try {
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        if (!unitKerjaId) {
            res.status(400).json({ error: 'Unit kerja wajib dipilih.' });
            return;
        }
        const format = pilihanSaringan(req.params.format, ['excel', 'pdf'] as const, 'format berkas');
        if (!format) throw new SaringanEksporTidakSah('Format berkas tidak dikenali.');

        const saringan = {
            unitKerjaId,
            status: pilihanSaringan(req.query.status, STATUS_PEMINJAMAN, 'status') ?? 'all',
            tanggalDari: tanggalSaringan(req.query.tanggalDari, 'Dari Tanggal'),
            tanggalSampai: tanggalSaringan(req.query.tanggalSampai, 'Sampai Tanggal'),
            securityClassifications: allowedSecurityClassifications(req.user),
        };
        const buffer = await berkasDariTabel(await eksporPeminjamanService.tabel(saringan), format);
        await auditExport(req, { source: 'laporan', type: 'peminjaman', format, filters: saringan });

        res.setHeader('Content-Type', JENIS_KONTEN[format]);
        res.setHeader('Content-Disposition', `attachment; filename="laporan-peminjaman-${jakartaDate()}.${AKHIRAN_BERKAS[format]}"`);
        res.send(buffer);
    } catch (error) {
        if (error instanceof ExportCompletenessError) {
            res.status(error.statusCode).json({ error: error.code, message: error.message, limit: error.limit, total: error.total });
            return;
        }
        if (error instanceof SaringanEksporTidakSah) {
            res.status(400).json({ error: 'INVALID_EXPORT_FILTER', message: error.message });
            return;
        }
        log.error({ err: error }, 'Error exporting lending report:');
        if (!res.headersSent) {
            if (publicErrorStatus(error) === 503) {
                res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
                return;
            }
            res.status(500).json({ error: 'Gagal mengekspor laporan. Silakan coba lagi.' });
        }
    }
});

router.get('/export/:type/:format', exportLimiter, permissionMiddleware('reports', 'export'), async (req: AuthRequest, res: Response) => {
    try {
        const type = String(req.params.type), format = String(req.params.format);
        // Enforce unit-kerja isolation: staff/admin roles are forced to their own unit;
        // only super_admin/auditor may target another unit via query param.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;
        const { year, tanggalDari, tanggalSampai, arsipType, mediaType } = req.query;

        if (!unitKerjaId) {
            res.status(400).json({ error: 'Unit kerja wajib dipilih.' });
            return;
        }

        if (!['surat-masuk', 'surat-keluar', 'arsip'].includes(type) || !['excel', 'pdf'].includes(format)) {
            res.status(400).json({ error: 'Jenis laporan tidak dikenal.' });
            return;
        }
        // The arsip report filters (Akan Kadaluarsa/Permanen/Musnah, media) are
        // not supported by the export query; refuse rather than export rows
        // that do not match what the operator sees.
        if (type === 'arsip' && ((arsipType && arsipType !== 'all') || (mediaType && mediaType !== 'all'))) {
            res.status(422).json({
                error: 'EXPORT_FILTER_UNSUPPORTED',
                message: 'Ekspor laporan arsip hanya tersedia untuk filter "Semua" dan "Semua Media". Ubah filter, atau gunakan tombol Export di halaman Arsip.',
            });
            return;
        }

        let buffer: Buffer;
        const filename = `laporan-${type}-${jakartaDate()}`;

        // Periode dihitung dengan fungsi yang sama dengan tabel laporan, supaya
        // isi berkas sama dengan yang tampil di layar.
        let parsedYear: number | undefined;
        if (year !== undefined && year !== '') {
            if (typeof year !== 'string' || !/^\d{4}$/.test(year.trim())) {
                res.status(400).json({ error: 'Tahun laporan tidak valid.' });
                return;
            }
            parsedYear = Number(year.trim());
            if (parsedYear < 1900 || parsedYear > 2100) {
                res.status(400).json({ error: 'Tahun laporan tidak valid.' });
                return;
            }
        }
        const dariAman = type === 'arsip' ? undefined : tanggalSaringan(tanggalDari, 'tanggal dari');
        const sampaiAman = type === 'arsip' ? undefined : tanggalSaringan(tanggalSampai, 'tanggal sampai');
        if (dariAman && sampaiAman && dariAman > sampaiAman) {
            res.status(400).json({ error: 'Rentang tanggal tidak valid: tanggal dari melebihi tanggal sampai.' });
            return;
        }
        const pilihan = {
            year: parsedYear,
            tanggalDari: dariAman,
            tanggalSampai: sampaiAman,
        };
        const periode = type === 'arsip' ? periodeLaporanArsip(pilihan) : periodeLaporanSurat(pilihan);
        const filters: any = {
            unitKerjaId: unitKerjaId as string,
            ...periode,
            securityClassifications: allowedSecurityClassifications(req.user),
        };
        const opsi = { keteranganPeriode: keteranganPeriodeLaporan(periode) };

        if (type === 'surat-masuk') {
            if (format === 'excel') {
                buffer = await exportService.generateExcelSuratMasuk(filters, opsi);
                res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
                res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
            } else {
                buffer = await exportService.generatePdfSuratMasuk(filters, opsi);
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
            }
        } else if (type === 'surat-keluar') {
            if (format === 'excel') {
                buffer = await exportService.generateExcelSuratKeluar({ ...filters, pembaca: req.user }, opsi);
                res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
                res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
            } else {
                buffer = await exportService.generatePdfSuratKeluar({ ...filters, pembaca: req.user }, opsi);
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
            }
        } else if (type === 'arsip') {
            if (format === 'excel') {
                buffer = await exportService.generateExcelArsip(filters);
                res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
                res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
            } else {
                buffer = await exportService.generatePdfArsip(filters);
                res.setHeader('Content-Type', 'application/pdf');
                res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
            }
        } else {
            res.status(400).json({ error: 'Jenis laporan tidak dikenal.' });
            return;
        }

        await auditExport(req, { source: 'laporan', type: type as 'surat-masuk' | 'surat-keluar' | 'arsip', format: format as 'excel' | 'pdf', filters });
        res.send(buffer);
    } catch (error) {
        if (!res.headersSent) {
            res.removeHeader('Content-Type');
            res.removeHeader('Content-Disposition');
        }
        if (error instanceof ExportCompletenessError) {
            res.status(error.statusCode).json({ error: error.code, message: error.message, limit: error.limit, total: error.total });
            return;
        }
        if (error instanceof SaringanEksporTidakSah) {
            res.status(400).json({ error: 'INVALID_EXPORT_FILTER', message: error.message });
            return;
        }
        log.error({ err: error }, 'Error exporting report:');
        if (!res.headersSent) {
            if (publicErrorStatus(error) === 503) {
                res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
                return;
            }
            res.status(500).json({ error: 'Gagal mengekspor laporan. Silakan coba lagi.' });
        }
    }
});

export const reportRoutes = router;
