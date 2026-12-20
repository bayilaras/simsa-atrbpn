import { db } from '../config/database';
import { suratMasuk } from '../db/schema/surat-masuk';
import { suratKeluar } from '../db/schema/surat-keluar';
import { arsip } from '../db/schema/arsip';
import {
    archiveLending,
    storageLocations,
    arsipRuleSnapshots,
    jraAppraisalCases,
    jraAppraisalDecisions,
    penyusutanArsip,
    retentionTriggerEvents,
    retentionTriggerVerifications,
} from '../db/schema';
import { eq, and, desc, sql, gte, lte, or, isNull, isNotNull, inArray } from 'drizzle-orm';
import { klasifikasiInSql } from './access/visibility-spec';
import { archiveLendingService } from './archive-lending.service';
import { periodeLaporanArsip, periodeLaporanSurat } from './laporan-periode';
import { jakartaDate, jakartaYearMonth } from '../utils/jakarta-date.js';
import { sedangDiprosesSql } from './surat-masuk-status-sql.js';
import {
    archiveRuleAssignmentService,
    CURRENT_APPRAISAL_CASE_JOIN,
    CURRENT_APPRAISAL_DECISION_JOIN,
    CURRENT_RETENTION_TRIGGER_JOIN,
    CURRENT_RETENTION_VERIFICATION_JOIN,
    RETENTION_GOVERNANCE_EVIDENCE_SELECT,
} from './archive-rule-assignment.service';

// Types
export interface ReportFilters {
    unitKerjaId: string;
    period?: 'daily' | 'weekly' | 'monthly' | 'yearly';
    year?: number;
    month?: number;
    tanggalDari?: string;
    tanggalSampai?: string;
    page?: number;
    limit?: number;
    securityClassifications?: string[] | null;
}

export interface ArsipReportFilters {
    unitKerjaId: string;
    type: 'expiring' | 'permanent' | 'destroyed' | 'all';
    mediaType?: string;
    daysAhead?: number;
    year?: number;
    page?: number;
    limit?: number;
    securityClassifications?: string[] | null;
}

export interface LendingReportFilters {
    unitKerjaId?: string;
    status?: 'borrowed' | 'returned' | 'overdue' | 'all';
    tanggalDari?: string;
    tanggalSampai?: string;
    page?: number;
    limit?: number;
    securityClassifications?: string[];
}

class ReportService {
    private evaluateArchiveRetention(row: any) {
        return archiveRuleAssignmentService.evaluateCanonicalRetention(
            row.retentionTriggerDate,
            {
                arsipId: row.id,
                ruleProvenanceStatus: row.ruleProvenanceStatus,
                currentRuleSnapshotId: row.currentRuleSnapshotId,
                jraItemId: row.jraItemId,
                jraRuleSetId: row.jraRuleSetId,
                retentionDecisionHash: row.retentionDecisionHash,
                snapshotId: row.ruleSnapshotId,
                snapshotArsipId: row.ruleSnapshotArsipId,
                snapshotStatus: row.ruleSnapshotStatus,
                snapshotJraItemId: row.ruleSnapshotJraItemId,
                snapshotJraRuleSetId: row.ruleSnapshotJraRuleSetId,
                snapshot: row.ruleSnapshot,
                snapshotSha256: row.ruleSnapshotSha256,
                currentRetentionTriggerEventId: row.currentRetentionTriggerEventId,
                triggerEventRecordId: row.triggerEventRecordId,
                triggerEventArsipId: row.triggerEventArsipId,
                triggerEventDate: row.triggerEventDate,
                triggerEventRevision: row.triggerEventRevision,
                triggerEventActorId: row.triggerEventActorId,
                triggerVerificationVerdict: row.triggerVerificationVerdict,
                triggerVerifierId: row.triggerVerifierId,
                latestTriggerEventRevision: row.latestTriggerEventRevision,
                currentAppraisalDecisionId: row.currentAppraisalDecisionId,
                appraisalDecisionRecordId: row.appraisalDecisionRecordId,
                appraisalDecisionArsipId: row.appraisalDecisionArsipId,
                appraisalDecisionStatus: row.appraisalDecisionStatus,
                appraisalDecisionOutcome: row.appraisalDecisionOutcome,
                appraisalDecisionSnapshot: row.appraisalDecisionSnapshot,
                appraisalDecisionSha256: row.appraisalDecisionSha256,
                appraisalCaseStatus: row.appraisalCaseStatus,
                hasActiveAppraisalCase: row.hasActiveAppraisalCase,
            },
        );
    }

    private canonicalDispositionLabel(code: string | null | undefined) {
        if (code === 'musnah') return 'Musnah';
        if (code === 'permanen') return 'Permanen';
        if (code === 'dinilai_kembali' || code === 'manual_review') return 'Dinilai Kembali';
        return null;
    }

    private incomingClassificationCondition(classes: string[] | null | undefined) {
        return klasifikasiInSql(suratMasuk.sifatSurat, classes);
    }

    private arsipClassificationCondition(classes: string[] | null | undefined) {
        if (classes === undefined || classes === null) return undefined;
        if (classes.length === 0) return sql`false`;
        return inArray(
            sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
            classes,
        );
    }

    private outgoingClassificationCondition(classes: string[] | null | undefined) {
        // Match the surat-keluar catalog policy: only legacy NULL rows are Terbatas.
        return klasifikasiInSql(sql`coalesce(${suratKeluar.klasifikasiKeamanan}, 'terbatas')`, classes);
    }

    // ==================== SURAT MASUK REPORTS ====================
    async getSuratMasukReport(filters: ReportFilters) {
        const { unitKerjaId, year, tanggalDari, tanggalSampai, page = 1, limit = 50, securityClassifications } = filters;
        const offset = (page - 1) * limit;

        const conditions = [
            eq(suratMasuk.unitKerjaId, unitKerjaId),
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,  // Exclude soft-deleted records (NULL-safe)
            this.incomingClassificationCondition(securityClassifications),
        ];

        // Aturan periode dipakai bersama oleh ekspor Laporan (laporan-periode.ts).
        const periode = periodeLaporanSurat({ year, tanggalDari, tanggalSampai });
        if (periode.tanggalDari) {
            conditions.push(gte(suratMasuk.tanggalSurat, periode.tanggalDari));
        }
        if (periode.tanggalSampai) {
            conditions.push(lte(suratMasuk.tanggalSurat, periode.tanggalSampai));
        }
        if (periode.tahun) {
            conditions.push(eq(suratMasuk.tahun, periode.tahun));
        }

        const countResult = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(suratMasuk)
            .where(and(...conditions));
        const total = countResult?.[0]?.count ?? 0;

        const data = await db
            .select({
                id: suratMasuk.id,
                noUrut: suratMasuk.noUrut,
                nomorSurat: suratMasuk.nomorSurat,
                tanggalSurat: suratMasuk.tanggalSurat,
                dari: suratMasuk.dari,
                kepada: suratMasuk.kepada,
                perihal: suratMasuk.perihal,
                jenisSurat: suratMasuk.jenisSurat,
                sifatSurat: suratMasuk.sifatSurat,
                status: suratMasuk.status,
                sedangDiproses: sql<boolean>`${sedangDiprosesSql()}`,
                isArchived: suratMasuk.isArchived,
                createdAt: suratMasuk.createdAt,
            })
            .from(suratMasuk)
            .where(and(...conditions))
            // id sebagai pengikat: surat bertanggal sama tidak berpindah halaman.
            .orderBy(desc(suratMasuk.tanggalSurat), desc(suratMasuk.id))
            .limit(limit)
            .offset(offset);

        const stats = await this.getSuratMasukStats(unitKerjaId, year, securityClassifications);

        return {
            data,
            stats,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit) || 1,
            },
        };
    }

    async getSuratMasukStats(
        unitKerjaId: string,
        year?: number,
        securityClassifications?: string[] | null,
    ) {
        const currentYear = year || jakartaYearMonth().year;
        const conditions = [
            eq(suratMasuk.unitKerjaId, unitKerjaId),
            eq(suratMasuk.tahun, currentYear),
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,  // Exclude soft-deleted records (NULL-safe)
            this.incomingClassificationCondition(securityClassifications),
        ];

        const stats = await db
            .select({
                total: sql<number>`count(*)::int`,
                belumDibalas: sql<number>`count(*) filter (where ${suratMasuk.status} = 'belum_dibalas')::int`,
                sudahDibalas: sql<number>`count(*) filter (where ${suratMasuk.status} = 'sudah_dibalas')::int`,
                // Bagian dari belumDibalas (syarat status yang sama).
                sedangDiproses: sql<number>`count(*) filter (where ${suratMasuk.status} = 'belum_dibalas' and ${sedangDiprosesSql()})::int`,
                diarsipkan: sql<number>`count(*) filter (where ${suratMasuk.isArchived} = true)::int`,
            })
            .from(suratMasuk)
            .where(and(...conditions));

        const monthlyBreakdown = await db
            .select({
                month: sql<number>`extract(month from ${suratMasuk.tanggalSurat})::int`,
                count: sql<number>`count(*)::int`,
            })
            .from(suratMasuk)
            .where(and(...conditions))
            .groupBy(sql`extract(month from ${suratMasuk.tanggalSurat})`)
            .orderBy(sql`extract(month from ${suratMasuk.tanggalSurat})`);

        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const monthlyData = monthNames.map((name, index) => {
            const found = monthlyBreakdown.find(m => m.month === index + 1);
            return { month: name, count: found?.count || 0 };
        });

        return {
            summary: stats[0] || { total: 0, belumDibalas: 0, sudahDibalas: 0, sedangDiproses: 0, diarsipkan: 0 },
            monthly: monthlyData,
        };
    }

    // ==================== SURAT KELUAR REPORTS ====================
    async getSuratKeluarReport(filters: ReportFilters) {
        const { unitKerjaId, year, tanggalDari, tanggalSampai, page = 1, limit = 50, securityClassifications } = filters;
        const offset = (page - 1) * limit;

        const conditions = [
            eq(suratKeluar.unitKerjaId, unitKerjaId),
            or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted))!,  // Exclude soft-deleted records (NULL-safe)
            this.outgoingClassificationCondition(securityClassifications),
        ];

        // Aturan periode dipakai bersama oleh ekspor Laporan (laporan-periode.ts).
        const periode = periodeLaporanSurat({ year, tanggalDari, tanggalSampai });
        if (periode.tanggalDari) {
            conditions.push(gte(suratKeluar.tanggalSurat, periode.tanggalDari));
        }
        if (periode.tanggalSampai) {
            conditions.push(lte(suratKeluar.tanggalSurat, periode.tanggalSampai));
        }
        if (periode.tahun) {
            conditions.push(eq(suratKeluar.tahun, periode.tahun));
        }

        const countResult = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(suratKeluar)
            .where(and(...conditions));
        const total = countResult?.[0]?.count ?? 0;

        const data = await db
            .select({
                id: suratKeluar.id,
                noUrut: suratKeluar.noUrut,
                nomorSurat: suratKeluar.nomorSurat,
                tanggalSurat: suratKeluar.tanggalSurat,
                kepada: suratKeluar.kepada,
                perihal: suratKeluar.perihal,
                naskahDinas: suratKeluar.naskahDinas,
                isArchived: suratKeluar.isArchived,
                createdAt: suratKeluar.createdAt,
            })
            .from(suratKeluar)
            .where(and(...conditions))
            .orderBy(desc(suratKeluar.tanggalSurat), desc(suratKeluar.id))
            .limit(limit)
            .offset(offset);

        const stats = await this.getSuratKeluarStats(unitKerjaId, year, securityClassifications);

        return {
            data,
            stats,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit) || 1,
            },
        };
    }

    async getSuratKeluarStats(
        unitKerjaId: string,
        year?: number,
        securityClassifications?: string[] | null,
    ) {
        const currentYear = year || jakartaYearMonth().year;
        const conditions = [
            eq(suratKeluar.unitKerjaId, unitKerjaId),
            eq(suratKeluar.tahun, currentYear),
            or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted))!,  // Exclude soft-deleted records (NULL-safe)
            this.outgoingClassificationCondition(securityClassifications),
        ];

        const stats = await db
            .select({
                total: sql<number>`count(*)::int`,
                diarsipkan: sql<number>`count(*) filter (where ${suratKeluar.isArchived} = true)::int`,
            })
            .from(suratKeluar)
            .where(and(...conditions));

        const monthlyBreakdown = await db
            .select({
                month: sql<number>`extract(month from ${suratKeluar.tanggalSurat})::int`,
                count: sql<number>`count(*)::int`,
            })
            .from(suratKeluar)
            .where(and(...conditions))
            .groupBy(sql`extract(month from ${suratKeluar.tanggalSurat})`)
            .orderBy(sql`extract(month from ${suratKeluar.tanggalSurat})`);

        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const monthlyData = monthNames.map((name, index) => {
            const found = monthlyBreakdown.find(m => m.month === index + 1);
            return { month: name, count: found?.count || 0 };
        });

        return {
            summary: stats[0] || { total: 0, diarsipkan: 0 },
            monthly: monthlyData,
        };
    }

    // ==================== ARSIP REPORTS ====================
    async getArsipReport(filters: ArsipReportFilters) {
        const { unitKerjaId, type = 'all', mediaType, daysAhead = 30, year, page = 1, limit = 50, securityClassifications } = filters;
        const offset = (page - 1) * limit;

        const conditions = [
            eq(arsip.unitKerjaId, unitKerjaId),
            this.arsipClassificationCondition(securityClassifications),
        ];

        // Hari ini dan batas ke depan menurut kalender WIB, bukan jam server.
        const todayIso = jakartaDate();
        const futureIso = new Date(Date.parse(`${todayIso}T00:00:00.000Z`) + daysAhead * 86_400_000).toISOString().slice(0, 10);

        if (type === 'destroyed') {
            // An executed status is shared by pemindahan, penyerahan permanen,
            // alih media, and pemusnahan. A destruction report must be backed by
            // the exact executed pemusnahan batch, not merely that shared cache.
            conditions.push(eq(arsip.disposalStatus, 'executed'));
            conditions.push(sql`exists (
                select 1
                from ${penyusutanArsip}
                where ${penyusutanArsip.id} = ${arsip.disposalBatchId}
                  and ${penyusutanArsip.jenisPenyusutan} = 'pemusnahan'
                  and ${penyusutanArsip.status} = 'executed'
            )`);
        }

        if (mediaType && mediaType !== 'all') {
            conditions.push(eq(arsip.mediaType, mediaType));
        }

        const periode = periodeLaporanArsip({ year });
        if (periode.tahun) {
            conditions.push(eq(arsip.tahun, periode.tahun));
        }

        // 'expiring' and 'permanent' keep only archives whose canonical
        // evaluation verifies, which needs verified rules and a trigger (and no
        // hold for 'expiring'): those conditions go to SQL so the rest is never
        // loaded. Every other type keeps every row, so only the requested page
        // is loaded and evaluated; the order and the count are the full scan's.
        const disaringEvaluasi = type === 'expiring' || type === 'permanent';
        if (disaringEvaluasi) {
            conditions.push(eq(arsip.ruleProvenanceStatus, 'verified'), isNotNull(arsip.currentRetentionTriggerEventId));
        }
        if (type === 'expiring') {
            conditions.push(eq(arsip.legalHold, false));
        }

        const kueriBaris = db
            .select({
                id: arsip.id,
                kodeKlasifikasi: arsip.kodeKlasifikasi,
                jenisArsip: arsip.jenisArsip,
                mediaType: arsip.mediaType,
                nomorBerkas: arsip.nomorBerkas,
                uraianBerkas: arsip.uraianBerkas,
                tanggalArsip: arsip.tanggalArsip,
                tahun: arsip.tahun,
                retensiAktif: arsip.retensiAktif,
                retensiInaktif: arsip.retensiInaktif,
                tanggalKadaluarsa: arsip.tanggalKadaluarsa,
                retentionTriggerDate: arsip.retentionTriggerDate,
                legalHold: arsip.legalHold,
                hasilAkhir: arsip.hasilAkhir,
                disposalStatus: arsip.disposalStatus,
                ruleProvenanceStatus: arsip.ruleProvenanceStatus,
                currentRuleSnapshotId: arsip.currentRuleSnapshotId,
                currentRetentionTriggerEventId: arsip.currentRetentionTriggerEventId,
                currentAppraisalDecisionId: arsip.currentAppraisalDecisionId,
                jraItemId: arsip.jraItemId,
                jraRuleSetId: arsip.jraRuleSetId,
                retentionDecisionHash: arsip.retentionDecisionHash,
                ruleSnapshotId: arsipRuleSnapshots.id,
                ruleSnapshotArsipId: arsipRuleSnapshots.arsipId,
                ruleSnapshotStatus: arsipRuleSnapshots.status,
                ruleSnapshotJraItemId: arsipRuleSnapshots.jraItemId,
                ruleSnapshotJraRuleSetId: arsipRuleSnapshots.jraRuleSetId,
                ruleSnapshot: arsipRuleSnapshots.snapshot,
                ruleSnapshotSha256: arsipRuleSnapshots.snapshotSha256,
                ...RETENTION_GOVERNANCE_EVIDENCE_SELECT,
                createdAt: arsip.createdAt,
            })
            .from(arsip)
            .leftJoin(arsipRuleSnapshots, and(
                eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                eq(arsipRuleSnapshots.arsipId, arsip.id),
            ))
            .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
            .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
            .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
            .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
            .where(and(...conditions))
            .orderBy(desc(arsip.createdAt), desc(arsip.id))
            .$dynamic();
        const rows = disaringEvaluasi ? await kueriBaris : await kueriBaris.limit(limit).offset(offset);

        const canonicalRows = rows.flatMap((row) => {
            const evaluation = this.evaluateArchiveRetention(row);
            const expiry = evaluation.dates.tanggalKadaluarsa;
            const dispositionCode = evaluation.effectiveDispositionCode;
            const {
                ruleSnapshotId: _ruleSnapshotId,
                ruleSnapshotArsipId: _ruleSnapshotArsipId,
                ruleSnapshotStatus: _ruleSnapshotStatus,
                ruleSnapshotJraItemId: _ruleSnapshotJraItemId,
                ruleSnapshotJraRuleSetId: _ruleSnapshotJraRuleSetId,
                ruleSnapshot: _ruleSnapshot,
                ruleSnapshotSha256: _ruleSnapshotSha256,
                triggerEventRecordId: _triggerEventRecordId,
                triggerEventArsipId: _triggerEventArsipId,
                triggerEventType: _triggerEventType,
                triggerEventLabel: _triggerEventLabel,
                triggerEventDate: _triggerEventDate,
                triggerEventEvidenceUri: _triggerEventEvidenceUri,
                triggerEventRevision: _triggerEventRevision,
                triggerEventActorId: _triggerEventActorId,
                triggerVerificationVerdict: _triggerVerificationVerdict,
                triggerVerifierId: _triggerVerifierId,
                latestTriggerEventRevision: _latestTriggerEventRevision,
                appraisalDecisionRecordId: _appraisalDecisionRecordId,
                appraisalDecisionArsipId: _appraisalDecisionArsipId,
                appraisalDecisionStatus: _appraisalDecisionStatus,
                appraisalDecisionOutcome: _appraisalDecisionOutcome,
                appraisalDecisionSnapshot: _appraisalDecisionSnapshot,
                appraisalDecisionSha256: _appraisalDecisionSha256,
                appraisalCaseStatus: _appraisalCaseStatus,
                hasActiveAppraisalCase: _hasActiveAppraisalCase,
                ...archiveRow
            } = row;
            const canonical = {
                ...archiveRow,
                retentionTriggerType: evaluation.verified ? row.triggerEventType : null,
                retentionTriggerLabel: evaluation.verified ? row.triggerEventLabel : null,
                retentionTriggerDate: evaluation.verified ? row.triggerEventDate : null,
                retentionTriggerEvidence: evaluation.verified
                    ? row.triggerEventEvidenceUri
                    : null,
                tanggalKadaluarsa: evaluation.verified ? expiry : null,
                hasilAkhir: evaluation.verified
                    ? this.canonicalDispositionLabel(dispositionCode)
                    : null,
                retentionEvaluationStatus: evaluation.verified
                    ? (evaluation.effectiveDispositionCode ? 'effective' : 'appraisal_required')
                    : 'blocked',
                retentionBlockReason: evaluation.blockReason
                    || evaluation.dispositionBlockReason
                    || evaluation.calculationBlockReason,
                canonicalRetention: evaluation,
            };

            if (type === 'expiring') {
                if (row.legalHold || !evaluation.verified
                    || !evaluation.calculationEligible || !expiry
                    || expiry < todayIso || expiry > futureIso) return [];
            } else if (type === 'permanent') {
                if (!evaluation.verified || dispositionCode !== 'permanen') return [];
            }
            return [canonical];
        });

        const [total, stats] = await Promise.all([
            disaringEvaluasi
                ? Promise.resolve(canonicalRows.length)
                : db.select({ n: sql<number>`count(*)::int` }).from(arsip).where(and(...conditions)).then((r) => Number(r[0]?.n ?? 0)),
            this.getArsipStats(
                unitKerjaId,
                year,
                securityClassifications,
                type === 'permanent' && (!mediaType || mediaType === 'all') ? canonicalRows.length : undefined,
            ),
        ]);
        const filteredData = disaringEvaluasi ? canonicalRows.slice(offset, offset + limit) : canonicalRows;

        return {
            data: filteredData,
            stats,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit) || 1,
            },
        };
    }

    async getArsipStats(
        unitKerjaId: string,
        year?: number,
        securityClassifications?: string[] | null,
        precomputedPermanentCount?: number,
    ) {
        const conditions = [
            eq(arsip.unitKerjaId, unitKerjaId),
            this.arsipClassificationCondition(securityClassifications),
        ];
        if (year) {
            conditions.push(eq(arsip.tahun, year));
        }

        const [stats, retentionRows, byClassification, byMediaType] = await Promise.all([
            db
                .select({
                    total: sql<number>`count(*)::int`,
                    masuk: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'masuk')::int`,
                    keluar: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'keluar')::int`,
                })
                .from(arsip)
                .where(and(...conditions)),
            precomputedPermanentCount !== undefined
                ? Promise.resolve(null)
                : db
                    .select({
                        id: arsip.id,
                        retentionTriggerDate: arsip.retentionTriggerDate,
                        ruleProvenanceStatus: arsip.ruleProvenanceStatus,
                        currentRuleSnapshotId: arsip.currentRuleSnapshotId,
                        currentRetentionTriggerEventId: arsip.currentRetentionTriggerEventId,
                        currentAppraisalDecisionId: arsip.currentAppraisalDecisionId,
                        jraItemId: arsip.jraItemId,
                        jraRuleSetId: arsip.jraRuleSetId,
                        retentionDecisionHash: arsip.retentionDecisionHash,
                        ruleSnapshotId: arsipRuleSnapshots.id,
                        ruleSnapshotArsipId: arsipRuleSnapshots.arsipId,
                        ruleSnapshotStatus: arsipRuleSnapshots.status,
                        ruleSnapshotJraItemId: arsipRuleSnapshots.jraItemId,
                        ruleSnapshotJraRuleSetId: arsipRuleSnapshots.jraRuleSetId,
                        ruleSnapshot: arsipRuleSnapshots.snapshot,
                        ruleSnapshotSha256: arsipRuleSnapshots.snapshotSha256,
                        ...RETENTION_GOVERNANCE_EVIDENCE_SELECT,
                    })
                    .from(arsip)
                    .leftJoin(arsipRuleSnapshots, and(
                        eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                        eq(arsipRuleSnapshots.arsipId, arsip.id),
                    ))
                    .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
                    .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
                    .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
                    .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
                    // A verified evaluation needs verified rules and a trigger; other
                    // archives can never count as Permanen, so they are not loaded.
                    .where(and(...conditions, eq(arsip.ruleProvenanceStatus, 'verified'), isNotNull(arsip.currentRetentionTriggerEventId))),
            db
                .select({
                    kode: arsip.kodeKlasifikasi,
                    count: sql<number>`count(*)::int`,
                })
                .from(arsip)
                .where(and(...conditions))
                .groupBy(arsip.kodeKlasifikasi)
                .orderBy(desc(sql`count(*)`), arsip.kodeKlasifikasi)
                .limit(10),
            db
                .select({
                    mediaType: arsip.mediaType,
                    count: sql<number>`count(*)::int`,
                })
                .from(arsip)
                .where(and(...conditions))
                .groupBy(arsip.mediaType)
                .orderBy(desc(sql`count(*)`), arsip.mediaType),
        ]);

        const permanentCount = precomputedPermanentCount !== undefined
            ? precomputedPermanentCount
            : (retentionRows || []).filter((row) => {
                const evaluation = this.evaluateArchiveRetention(row);
                return evaluation.verified
                    && evaluation.effectiveDispositionCode === 'permanen';
            }).length;

        return {
            summary: { ...(stats[0] || { total: 0, masuk: 0, keluar: 0 }), permanen: permanentCount },
            byClassification,
            byMediaType,
        };
    }

    // ==================== LENDING REPORTS ====================
    // Reuse the lending catalog predicate: unit ownership per lending_type and
    // the borrowed archive's security class, applied before counting/paging.
    async getLendingReport(filters: LendingReportFilters) {
        const { unitKerjaId, status = 'all', tanggalDari, tanggalSampai, page = 1, limit = 50, securityClassifications = [] } = filters;
        const offset = (page - 1) * limit;
        // Status Dipinjam/Terlambat sama dengan daftar Peminjaman: terlambat
        // berarti belum kembali dan jatuh temponya sebelum hari ini (WIB).
        const today = jakartaDate();

        const conditions: any[] = archiveLendingService.statusConditions(status === 'all' ? undefined : status, today);

        if (tanggalDari) {
            conditions.push(gte(archiveLending.borrowDate, tanggalDari));
        }
        if (tanggalSampai) {
            conditions.push(lte(archiveLending.borrowDate, tanggalSampai));
        }

        const whereClause = archiveLendingService.readableWhere(unitKerjaId ?? null, securityClassifications, ...conditions);

        const countResult = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(archiveLending)
            .where(whereClause);
        const total = countResult?.[0]?.count ?? 0;

        const data = await db
            .select({
                id: archiveLending.id,
                lendingType: archiveLending.lendingType,
                borrowerName: archiveLending.borrowerName,
                departmentUnit: archiveLending.departmentUnit,
                borrowDate: archiveLending.borrowDate,
                dueDate: archiveLending.dueDate,
                returnDate: archiveLending.returnDate,
                status: archiveLending.status,
                purpose: archiveLending.purpose,
                // Yang dipinjam: arsip (nomor berkas, uraian) atau boks (kode,
                // nama). whereClause sudah membatasi unit dan kelas arsipnya.
                nomorBerkas: arsip.nomorBerkas,
                uraianBerkas: arsip.uraianBerkas,
                kodeBoks: storageLocations.code,
                namaBoks: storageLocations.name,
            })
            .from(archiveLending)
            .leftJoin(arsip, and(eq(archiveLending.lendingType, 'arsip'), eq(archiveLending.arsipId, arsip.id)))
            .leftJoin(storageLocations, and(eq(archiveLending.lendingType, 'box'), eq(archiveLending.storageLocationId, storageLocations.id)))
            .where(whereClause)
            .orderBy(desc(archiveLending.borrowDate), desc(archiveLending.id))
            .limit(limit)
            .offset(offset);

        const stats = await this.getLendingStats(unitKerjaId, securityClassifications);

        return {
            data: data.map(row => ({ ...row, status: archiveLendingService.statusTampil(row, today) })),
            stats,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit) || 1,
            },
        };
    }

    async getLendingStats(unitKerjaId?: string, securityClassifications: string[] = []) {
        // Sama dengan archiveLendingService.getStats: hari ini menurut WIB.
        const now = jakartaDate();
        const readable = (...conditions: any[]) =>
            archiveLendingService.readableWhere(unitKerjaId ?? null, securityClassifications, ...conditions);

        const stats = await db
            .select({
                total: sql<number>`count(*)::int`,
                borrowed: sql<number>`count(*) filter (where ${archiveLending.status} in ('borrowed', 'overdue'))::int`,
                returned: sql<number>`count(*) filter (where ${archiveLending.status} = 'returned')::int`,
                overdue: sql<number>`count(*) filter (where ${archiveLending.status} in ('borrowed', 'overdue') and ${archiveLending.dueDate} < ${now})::int`,
            })
            .from(archiveLending)
            .where(readable());

        // Recent lending activity by month (sargable date range for borrow_date index)
        const currentYear = jakartaYearMonth().year;
        const yearStart = `${currentYear}-01-01`;
        const yearEnd = `${currentYear}-12-31`;
        const monthlyLending = await db
            .select({
                month: sql<number>`extract(month from ${archiveLending.borrowDate})::int`,
                count: sql<number>`count(*)::int`,
            })
            .from(archiveLending)
            .where(readable(and(
                gte(archiveLending.borrowDate, yearStart),
                lte(archiveLending.borrowDate, yearEnd),
            )))
            .groupBy(sql`extract(month from ${archiveLending.borrowDate})`)
            .orderBy(sql`extract(month from ${archiveLending.borrowDate})`);

        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const monthlyData = monthNames.map((name, index) => {
            const found = monthlyLending.find(m => m.month === index + 1);
            return { month: name, count: found?.count || 0 };
        });

        return {
            summary: stats[0] || { total: 0, borrowed: 0, returned: 0, overdue: 0 },
            monthly: monthlyData,
        };
    }

    // ==================== SUMMARY REPORTS ====================
    async getSummaryReport(
        unitKerjaId: string,
        year?: number,
        securityClassifications?: string[] | null,
    ) {
        const currentYear = year || jakartaYearMonth().year;

        const [suratMasukStats, suratKeluarStats, arsipStats, lendingStats] = await Promise.all([
            this.getSuratMasukStats(unitKerjaId, currentYear, securityClassifications),
            this.getSuratKeluarStats(unitKerjaId, currentYear, securityClassifications),
            this.getArsipStats(unitKerjaId, currentYear, securityClassifications),
            this.getLendingStats(unitKerjaId, securityClassifications ?? []),
        ]);

        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        const combinedMonthly = monthNames.map((month, index) => ({
            month,
            masuk: suratMasukStats.monthly[index]?.count || 0,
            keluar: suratKeluarStats.monthly[index]?.count || 0,
        }));

        return {
            year: currentYear,
            suratMasuk: suratMasukStats.summary,
            suratKeluar: suratKeluarStats.summary,
            arsip: arsipStats.summary,
            peminjaman: lendingStats.summary,
            monthlyTrend: combinedMonthly,
        };
    }
}

export const reportService = new ReportService();
