import { db } from '../config/database.js';
import { suratMasuk } from '../db/schema/surat-masuk.js';
import { suratKeluar } from '../db/schema/surat-keluar.js';
import { arsip } from '../db/schema/arsip.js';
import { arsipRuleSnapshots } from '../db/schema/arsip-rule-snapshots.js';
import {
    jraAppraisalCases,
    jraAppraisalDecisions,
    retentionTriggerEvents,
    retentionTriggerVerifications,
} from '../db/schema/index.js';
import { unitKerja } from '../db/schema/unit-kerja.js';
import { archiveLending } from '../db/schema/archive-lending.js';
import { storageLocations } from '../db/schema/storage-locations.js';
import { penyusutanArsip } from '../db/schema/penyusutan.js';
import { arsipVital } from '../db/schema/arsip-vital.js';
import { arsipTerjaga } from '../db/schema/arsip-terjaga.js';
import { sql, eq, and, gte, lte, lt, count, inArray, or, isNull, isNotNull } from 'drizzle-orm';
import { createLogger } from '../utils/logger.js';
import { jakartaDate, jakartaYearMonth, selisihHariKalender } from '../utils/jakarta-date.js';
import { arsipService } from './arsip.service.js';
import { batchSecurityCondition } from './access/batch-penyusutan.js';
import {
    CURRENT_APPRAISAL_CASE_JOIN,
    CURRENT_APPRAISAL_DECISION_JOIN,
    CURRENT_RETENTION_TRIGGER_JOIN,
    CURRENT_RETENTION_VERIFICATION_JOIN,
    RETENTION_GOVERNANCE_EVIDENCE_SELECT,
} from './archive-rule-assignment.service.js';
import { barisDari, klasifikasiInSql } from './access/visibility-spec.js';
import { dashboardCache } from '../utils/memory-cache.js';

const log = createLogger('DashboardService');

// Legacy NULL flags remain readable; only an explicit soft deletion hides a letter.
const incomingNotDeleted = or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted));
const outgoingNotDeleted = or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted));

function arsipClassificationCondition(classes: string[] | null | undefined) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    return inArray(
        sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
        classes,
    );
}

/**
 * Pinjaman yang masuk hitungan Dashboard: sama dengan halaman Peminjaman.
 * Pinjaman per boks tidak punya arsip_id, jadi cakupannya mengikuti unit
 * pemilik lokasi simpan; pinjaman per arsip mengikuti unit dan kelas arsipnya.
 */
export function lendingTargetCondition(
    unitKerjaId: string | null | undefined,
    classes: string[] | null | undefined,
) {
    const unitArsip = unitKerjaId ? sql` AND a.unit_kerja_id = ${unitKerjaId}` : sql``;
    // Normalisasi kelas memakai padanan SQL bersama, sama dengan daftar arsip.
    const kelas = klasifikasiInSql(sql.raw('a.klasifikasi_keamanan'), classes);
    const kelasArsip = kelas ? sql` AND ${kelas}` : sql``;
    const unitBoks = unitKerjaId
        ? sql` AND EXISTS (
                SELECT 1 FROM storage_locations sl
                WHERE sl.id = ${archiveLending.storageLocationId} AND sl.unit_kerja_id = ${unitKerjaId}
            )`
        : sql``;
    return sql`(
            (${archiveLending.lendingType} = 'arsip' AND EXISTS (
                SELECT 1 FROM arsip a
                WHERE a.id = ${archiveLending.arsipId}${unitArsip}${kelasArsip}
            ))
            OR (${archiveLending.lendingType} = 'box'${unitBoks})
        )`;
}

function incomingClassificationCondition(classes: string[] | null | undefined) {
    return klasifikasiInSql(suratMasuk.sifatSurat, classes);
}

function outgoingClassificationCondition(classes: string[] | null | undefined) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    // Match the surat-keluar catalog policy: only legacy NULL rows are Terbatas.
    // The presence of Terbatas in a user's scope must not expose secret records.
    return inArray(
        sql<string>`lower(coalesce(${suratKeluar.klasifikasiKeamanan}, 'terbatas'))`,
        classes,
    );
}

type UnitHierarki = { id: string; name: string | null; parentId: string | null };

/**
 * Urutan unit untuk perbandingan semua unit: setiap induk diikuti anak-anaknya
 * (depth-first), saudara diurut nama lalu id, sehingga urutan tidak bergantung
 * pada jumlah surat. Unit dengan induk yang tidak ada diperlakukan sebagai akar.
 */
function urutkanHierarkiUnit(units: UnitHierarki[]): string[] {
    const ids = new Set(units.map((unit) => unit.id));
    const urutNama = (a: UnitHierarki, b: UnitHierarki) =>
        (a.name ?? '').localeCompare(b.name ?? '', 'id') || a.id.localeCompare(b.id);
    const anak = new Map<string | null, UnitHierarki[]>();
    for (const unit of units) {
        const induk = unit.parentId && unit.parentId !== unit.id && ids.has(unit.parentId) ? unit.parentId : null;
        anak.set(induk, [...(anak.get(induk) ?? []), unit]);
    }
    const urutan: string[] = [];
    const dikunjungi = new Set<string>();
    const kunjungi = (unit: UnitHierarki) => {
        if (dikunjungi.has(unit.id)) return;
        dikunjungi.add(unit.id);
        urutan.push(unit.id);
        for (const turunan of [...(anak.get(unit.id) ?? [])].sort(urutNama)) kunjungi(turunan);
    };
    for (const akar of [...(anak.get(null) ?? [])].sort(urutNama)) kunjungi(akar);
    // Siklus induk tanpa akar tetap ditampilkan, tidak dibuang diam-diam.
    for (const unit of [...units].sort(urutNama)) kunjungi(unit);
    return urutan;
}

interface MonthlyStats {
    month: string;
    masuk: number;
    keluar: number;
}

interface DashboardStats {
    totalMasuk: number;
    totalKeluar: number;
    totalArsip: number;
    arsipMasuk: number;
    arsipKeluar: number;
    arsipLainnya: number;
    masukBulanIni: number;
    keluarBulanIni: number;
    monthlyTrend: MonthlyStats[];
    statusBreakdown: {
        masuk: { status: string; count: number }[];
        keluar: { status: string; count: number }[];
    };
}

export interface RataRataTahapAlur {
    /** Rata-rata dalam hari, satu angka desimal; null bila belum ada alur yang dapat dihitung. */
    rataRataHari: number | null;
    /** Jumlah alur surat yang masuk hitungan rata-rata ini. */
    jumlahAlur: number;
}

export interface KinerjaAlurPerUnit {
    unitKerjaId: string;
    unitKerjaNama: string | null;
    berkasArsip: number;
    tanpaLokasi: number;
    terverifikasi: number;
    menungguVerifikasi: number;
    belumDicatat: number;
}

/** Ringkasan agregat alur surat sampai arsip; tidak memuat isi surat atau arsip. */
export interface KinerjaAlur {
    waktuPenyelesaian: {
        disposisiKeSelesai: RataRataTahapAlur;
        selesaiKeDiarsipkan: RataRataTahapAlur;
        disposisiKeDiarsipkan: RataRataTahapAlur;
    };
    berkasArsip: number;
    berkasTanpaLokasi: number;
    verifikasiPemicu: {
        terverifikasi: number;
        menungguVerifikasi: number;
        belumDicatat: number;
    };
    perUnit: KinerjaAlurPerUnit[];
}

function rataRataTahap(hari: unknown, jumlah: unknown): RataRataTahapAlur {
    const jumlahAlur = Number(jumlah) || 0;
    const nilai = hari === null || hari === undefined ? NaN : Number(hari);
    return {
        rataRataHari: jumlahAlur > 0 && Number.isFinite(nilai) ? Math.round(nilai * 10) / 10 : null,
        jumlahAlur,
    };
}

export const dashboardService = {
    async getStats(
        unitKerjaId?: string | null,
        tahun?: number,
        securityClassifications?: string[] | null,
    ): Promise<DashboardStats> {
        // "Bulan ini" dan tahun bawaan mengikuti kalender WIB, bukan jam server (UTC).
        const sekarang = jakartaYearMonth();
        const currentYear = tahun || sekarang.year;
        const currentMonth = sekarang.month;
        const classesKey = securityClassifications === null
            ? '*'
            : (securityClassifications ?? []).slice().sort().join(',');
        return dashboardCache.getOrLoad(
            `stats:${unitKerjaId ?? '*'}:${currentYear}:${currentMonth}:${classesKey}`,
            async () => this.loadStats(unitKerjaId, currentYear, currentMonth, securityClassifications),
        );
    },

    async loadStats(
        unitKerjaId: string | null | undefined,
        currentYear: number,
        currentMonth: number,
        securityClassifications?: string[] | null,
    ): Promise<DashboardStats> {
        const incomingClass = incomingClassificationCondition(securityClassifications);
        const outgoingClass = outgoingClassificationCondition(securityClassifications);
        const archiveClass = arsipClassificationCondition(securityClassifications);

        const yearStart = `${currentYear}-01-01`;
        const yearEnd = `${currentYear}-12-31`;

        // === Run all independent queries in parallel ===
        const [
            [totalMasukResult],
            [totalKeluarResult],
            [archiveCounts],
            masukMonthlyRaw,
            keluarMonthlyRaw,
            masukStatusBreakdown,
            keluarJenisBreakdown,
        ] = await Promise.all([
            // Total counts (ALL years)
            db.select({ count: count() }).from(suratMasuk)
                .where(and(
                    incomingNotDeleted,
                    unitKerjaId ? eq(suratMasuk.unitKerjaId, unitKerjaId) : undefined,
                    incomingClass,
                )),
            db.select({ count: count() }).from(suratKeluar)
                .where(and(
                    outgoingNotDeleted,
                    unitKerjaId ? eq(suratKeluar.unitKerjaId, unitKerjaId) : undefined,
                    outgoingClass,
                )),
            // All archive counters share one scan and the same visibility scope.
            db.select({
                total: count(),
                masuk: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'masuk')::int`,
                keluar: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'keluar')::int`,
                lainnya: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'lainnya')::int`,
            }).from(arsip)
                .where(and(
                    unitKerjaId ? eq(arsip.unitKerjaId, unitKerjaId) : undefined,
                    archiveClass,
                )),

            // Monthly trend: 1 aggregated query per table instead of 24 sequential queries
            db.select({
                month: sql<number>`EXTRACT(MONTH FROM ${suratMasuk.tanggalSurat})::int`,
                count: count(),
            }).from(suratMasuk)
                .where(and(
                    incomingNotDeleted,
                    gte(suratMasuk.tanggalSurat, yearStart),
                    lte(suratMasuk.tanggalSurat, yearEnd),
                    unitKerjaId ? eq(suratMasuk.unitKerjaId, unitKerjaId) : undefined,
                    incomingClass,
                ))
                .groupBy(sql`EXTRACT(MONTH FROM ${suratMasuk.tanggalSurat})`),

            db.select({
                month: sql<number>`EXTRACT(MONTH FROM ${suratKeluar.tanggalSurat})::int`,
                count: count(),
            }).from(suratKeluar)
                .where(and(
                    outgoingNotDeleted,
                    gte(suratKeluar.tanggalSurat, yearStart),
                    lte(suratKeluar.tanggalSurat, yearEnd),
                    unitKerjaId ? eq(suratKeluar.unitKerjaId, unitKerjaId) : undefined,
                    outgoingClass,
                ))
                .groupBy(sql`EXTRACT(MONTH FROM ${suratKeluar.tanggalSurat})`),

            // Status breakdowns (year-filtered)
            db.select({ status: suratMasuk.status, count: count() })
                .from(suratMasuk)
                .where(and(
                    incomingNotDeleted,
                    eq(suratMasuk.tahun, currentYear),
                    unitKerjaId ? eq(suratMasuk.unitKerjaId, unitKerjaId) : undefined,
                    incomingClass,
                ))
                .groupBy(suratMasuk.status),

            db.select({ status: suratKeluar.naskahDinas, count: count() })
                .from(suratKeluar)
                .where(and(
                    outgoingNotDeleted,
                    eq(suratKeluar.tahun, currentYear),
                    unitKerjaId ? eq(suratKeluar.unitKerjaId, unitKerjaId) : undefined,
                    outgoingClass,
                ))
                .groupBy(suratKeluar.naskahDinas),
        ]);

        // Build monthly trend from aggregated results (O(12) map instead of 24 queries)
        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
        const masukByMonth = new Map(masukMonthlyRaw.map((r: any) => [r.month, r.count]));
        const keluarByMonth = new Map(keluarMonthlyRaw.map((r: any) => [r.month, r.count]));

        const monthlyTrend: MonthlyStats[] = monthNames.map((name, i) => ({
            month: name,
            masuk: (masukByMonth.get(i + 1) || 0) as number,
            keluar: (keluarByMonth.get(i + 1) || 0) as number,
        }));

        return {
            totalMasuk: totalMasukResult?.count || 0,
            totalKeluar: totalKeluarResult?.count || 0,
            totalArsip: archiveCounts?.total || 0,
            arsipMasuk: archiveCounts?.masuk || 0,
            arsipKeluar: archiveCounts?.keluar || 0,
            arsipLainnya: archiveCounts?.lainnya || 0,
            // Reuse the calendar-month buckets instead of rescanning each table.
            // A local Date converted to UTC used to omit the month's final day.
            masukBulanIni: (masukByMonth.get(currentMonth) || 0) as number,
            keluarBulanIni: (keluarByMonth.get(currentMonth) || 0) as number,
            monthlyTrend,
            statusBreakdown: {
                masuk: masukStatusBreakdown.map((s: any) => ({ status: s.status || 'Tanpa keterangan', count: s.count })),
                keluar: keluarJenisBreakdown.map((s: any) => ({ status: s.status || 'Tanpa keterangan', count: s.count })),
            },
        };
    },

    async getRecentActivity(
        unitKerjaId?: string | null,
        limit: number = 10,
        securityClassifications?: string[] | null,
    ) {
        const incomingClass = incomingClassificationCondition(securityClassifications);
        // Get recent surat masuk
        const recentMasuk = await db
            .select({
                id: suratMasuk.id,
                type: sql<string>`'masuk'`,
                nomorSurat: suratMasuk.nomorSurat,
                perihal: suratMasuk.perihal,
                tanggal: suratMasuk.tanggalSurat,
                createdAt: suratMasuk.createdAt,
            })
            .from(suratMasuk)
            .where(and(
                incomingNotDeleted,
                unitKerjaId ? eq(suratMasuk.unitKerjaId, unitKerjaId) : undefined,
                incomingClass,
            ))
            .orderBy(sql`${suratMasuk.createdAt} DESC`)
            .limit(limit);

        // Get recent surat keluar
        const recentKeluar = await db
            .select({
                id: suratKeluar.id,
                type: sql<string>`'keluar'`,
                nomorSurat: suratKeluar.nomorSurat,
                perihal: suratKeluar.perihal,
                tanggal: suratKeluar.tanggalSurat,
                createdAt: suratKeluar.createdAt,
            })
            .from(suratKeluar)
            .where(and(
                outgoingNotDeleted,
                unitKerjaId ? eq(suratKeluar.unitKerjaId, unitKerjaId) : undefined,
                outgoingClassificationCondition(securityClassifications),
            ))
            .orderBy(sql`${suratKeluar.createdAt} DESC`)
            .limit(limit);

        // Combine and sort by createdAt
        const combined = [...recentMasuk, ...recentKeluar]
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, limit);

        return combined;
    },

    async getExpiringArchives(
        unitKerjaId?: string | null,
        daysAhead: number = 30,
        securityClassifications?: string[] | null,
    ) {
        const hariIni = jakartaDate();
        const expiringArchives = await arsipService.getExpiring(
            unitKerjaId,
            daysAhead,
            securityClassifications,
        );

        return expiringArchives
            .slice(0, 10)
            .map((a: any) => ({
            ...a,
            daysLeft: selisihHariKalender(hariIni, String(a.tanggalKadaluarsa)),
        }));
    },

    async getUnitKerjaComparison(
        unitKerjaId?: string | null,
        tahun?: number,
        securityClassifications?: string[] | null,
        allowRelatedUnits = false,
    ) {
        try {
            const currentYear = tahun || jakartaYearMonth().year;
            const incomingClass = incomingClassificationCondition(securityClassifications);
            const outgoingClass = outgoingClassificationCondition(securityClassifications);
            const archiveClass = arsipClassificationCondition(securityClassifications);

            // 1. Determine which units to compare
            let targetUnitIds: string[] = [];
            let urutanHierarki = false;

            if (!allowRelatedUnits) {
                // A scoped user may only see their own unit, never sibling or
                // child-unit aggregates that could reveal protected activity.
                if (!unitKerjaId) return [];
                targetUnitIds = [unitKerjaId];
            } else if (!unitKerjaId) {
                // Semua unit: induk dan anak masing-masing dengan hitungan
                // rekamannya sendiri, tanpa roll-up anak ke induk.
                const allUnits = await db
                    .select({ id: unitKerja.id, name: unitKerja.name, parentId: unitKerja.parentId })
                    .from(unitKerja);
                targetUnitIds = urutkanHierarkiUnit(allUnits);
                urutanHierarki = true;
            } else {
                const children = await db
                    .select({ id: unitKerja.id, name: unitKerja.name })
                    .from(unitKerja)
                    .where(eq(unitKerja.parentId, unitKerjaId));

                if (children.length > 0) {
                    targetUnitIds = children.map((c: any) => c.id);
                } else {
                    const currentUnit = await db
                        .select({ parentId: unitKerja.parentId })
                        .from(unitKerja)
                        .where(eq(unitKerja.id, unitKerjaId));

                    const parentId = currentUnit[0]?.parentId;

                    if (parentId) {
                        const siblings = await db
                            .select({ id: unitKerja.id, name: unitKerja.name })
                            .from(unitKerja)
                            .where(eq(unitKerja.parentId, parentId));
                        targetUnitIds = siblings.map((s: any) => s.id);
                    } else {
                        targetUnitIds = [unitKerjaId];
                    }
                }

                if (!targetUnitIds.includes(unitKerjaId)) {
                    targetUnitIds.push(unitKerjaId);
                }
            }

            if (targetUnitIds.length === 0) return [];

            // 2. Fetch all data in parallel with aggregated queries instead of N+1 loop
            const [unitNames, masukCounts, keluarCounts, arsipCounts] = await Promise.all([
                db.select({ id: unitKerja.id, name: unitKerja.name })
                    .from(unitKerja)
                    .where(inArray(unitKerja.id, targetUnitIds)),

                db.select({ unitId: suratMasuk.unitKerjaId, count: count() })
                    .from(suratMasuk)
                    .where(and(
                        incomingNotDeleted,
                        inArray(suratMasuk.unitKerjaId, targetUnitIds),
                        eq(suratMasuk.tahun, currentYear),
                        incomingClass,
                    ))
                    .groupBy(suratMasuk.unitKerjaId),

                db.select({ unitId: suratKeluar.unitKerjaId, count: count() })
                    .from(suratKeluar)
                    .where(and(
                        outgoingNotDeleted,
                        inArray(suratKeluar.unitKerjaId, targetUnitIds),
                        eq(suratKeluar.tahun, currentYear),
                        outgoingClass,
                    ))
                    .groupBy(suratKeluar.unitKerjaId),

                db.select({ unitId: arsip.unitKerjaId, count: count() })
                    .from(arsip)
                    .where(and(
                        inArray(arsip.unitKerjaId, targetUnitIds),
                        eq(arsip.tahun, currentYear),
                        archiveClass,
                    ))
                    .groupBy(arsip.unitKerjaId),
            ]);

            // 3. Build result from maps
            const nameMap = new Map(unitNames.map((u: any) => [u.id, u.name]));
            const masukMap = new Map<string, number>(masukCounts.map((r: any) => [r.unitId, r.count]));
            const keluarMap = new Map<string, number>(keluarCounts.map((r: any) => [r.unitId, r.count]));
            const arsipMap = new Map<string, number>(arsipCounts.map((r: any) => [r.unitId, r.count]));

            const comparisonData = targetUnitIds.map(unitId => ({
                name: nameMap.get(unitId) || unitId,
                masuk: masukMap.get(unitId) || 0,
                keluar: keluarMap.get(unitId) || 0,
                arsip: arsipMap.get(unitId) || 0,
            }));

            return urutanHierarki ? comparisonData : comparisonData.sort((a, b) => b.masuk - a.masuk);
        } catch (error) {
            log.error({ err: error }, '[DashboardService] Error in getUnitKerjaComparison:');
            throw error;
        }
    },

    async getWidgetData(
        unitKerjaId?: string | null,
        securityClassifications?: string[] | null,
    ) {
        const today = jakartaDate();
        const classesKey = securityClassifications === null
            ? '*'
            : (securityClassifications ?? []).slice().sort().join(',');
        return dashboardCache.getOrLoad(
            `widgets:${unitKerjaId ?? '*'}:${today}:${classesKey}`,
            async () => this.loadWidgetData(unitKerjaId, today, securityClassifications),
        );
    },

    async loadWidgetData(
        unitKerjaId: string | null | undefined,
        today: string,
        securityClassifications?: string[] | null,
    ) {
        try {
            const archiveClass = arsipClassificationCondition(securityClassifications);
            const lendingTarget = lendingTargetCondition(unitKerjaId, securityClassifications);

            // Build unit kerja filter conditions for each table
            const arsipUnitFilter = unitKerjaId ? [eq(arsip.unitKerjaId, unitKerjaId)] : [];
            const storageUnitFilter = unitKerjaId ? [eq(storageLocations.unitKerjaId, unitKerjaId)] : [];
            const penyusutanUnitFilter = unitKerjaId ? [eq(penyusutanArsip.unitKerjaId, unitKerjaId)] : [];
            const vitalUnitFilter = unitKerjaId ? [eq(arsipVital.unitKerjaId, unitKerjaId)] : [];
            const terjagaUnitFilter = unitKerjaId ? [eq(arsipTerjaga.unitKerjaId, unitKerjaId)] : [];

            const [
                // Archive Lifecycle — counted in SQL, then evaluated from an explicit retention trigger
                [lifecycleCounts],
                arsipLifecycleData,
                // Storage Capacity
                storageData,
                // Lending Overview
                lendingBorrowedResult,
                lendingOverdueResult,
                // Penyusutan Overview
                penyusutanStatusData,
                // Vital/Terjaga Alerts
                vitalUnprotectedResult,
                terjagaReportingData,
                vitalTotalResult,
                // Media Breakdown
                mediaData,
            ] = await Promise.all([
                // 1a. Held and missing-trigger records are never classified as
                // active/inactive/expired, and unverified rule provenance never reaches
                // the canonical evaluation, so these buckets need no rule evidence.
                db.select({
                    total: count(),
                    held: sql<number>`count(*) filter (where ${arsip.legalHold})::int`,
                    missingTrigger: sql<number>`count(*) filter (where not ${arsip.legalHold}
                        and ${arsip.currentRetentionTriggerEventId} is null)::int`,
                    unverifiedRules: sql<number>`count(*) filter (where not ${arsip.legalHold}
                        and ${arsip.currentRetentionTriggerEventId} is not null
                        and ${arsip.ruleProvenanceStatus} is distinct from 'verified')::int`,
                }).from(arsip)
                    .where(and(...arsipUnitFilter, archiveClass)),

                // 1b. Fetch the fields of a single, shared lifecycle evaluation only
                // for the archives that reach it.
                db.select({
                    id: arsip.id,
                    retentionTriggerDate: arsip.retentionTriggerDate,
                    legalHold: arsip.legalHold,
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
                }).from(arsip)
                    .leftJoin(arsipRuleSnapshots, and(
                        eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                        eq(arsipRuleSnapshots.arsipId, arsip.id),
                    ))
                    .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
                    .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
                    .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
                    .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
                    .where(and(
                        ...arsipUnitFilter,
                        archiveClass,
                        eq(arsip.legalHold, false),
                        isNotNull(arsip.currentRetentionTriggerEventId),
                        eq(arsip.ruleProvenanceStatus, 'verified'),
                    )),

                // 2. Storage Capacity — top-level locations (gedung) with aggregate capacity.
                // Kode lokasi hanya unik per unit (setiap unit mulai dari G1), jadi
                // unit pemilik ikut dibaca dan menjadi bagian urutan.
                db.select({
                    id: storageLocations.id,
                    name: storageLocations.name,
                    code: storageLocations.code,
                    level: storageLocations.level,
                    capacity: storageLocations.capacity,
                    unitKerjaId: storageLocations.unitKerjaId,
                    unitKerjaName: unitKerja.name,
                }).from(storageLocations)
                    .leftJoin(unitKerja, eq(unitKerja.id, storageLocations.unitKerjaId))
                    .where(and(
                        ...storageUnitFilter,
                        eq(storageLocations.level, 'gedung'),
                    ))
                    .orderBy(storageLocations.code, storageLocations.unitKerjaId, storageLocations.id)
                    .limit(10),

                // 3. Lending — belum kembali (arsip dan boks), termasuk yang terlambat
                db.select({ count: count() }).from(archiveLending)
                    .where(and(
                        inArray(archiveLending.status, ['borrowed', 'overdue']),
                        lendingTarget,
                    )),

                // 4. Lending — terlambat: jatuh tempo sebelum hari ini (WIB)
                db.select({ count: count() }).from(archiveLending)
                    .where(and(
                        inArray(archiveLending.status, ['borrowed', 'overdue']),
                        lt(archiveLending.dueDate, today),
                        lendingTarget,
                    )),

                // 5. Penyusutan — count per status, with the batch list's
                // visibility rule (every item within the caller's classes).
                db.select({
                    status: penyusutanArsip.status,
                    count: sql<number>`count(*)::int`,
                }).from(penyusutanArsip)
                    .where(and(...penyusutanUnitFilter, batchSecurityCondition(securityClassifications)))
                    .groupBy(penyusutanArsip.status),

                // 6. Vital — unprotected
                db.select({ count: count() }).from(arsipVital)
                    .innerJoin(arsip, eq(arsipVital.arsipId, arsip.id))
                    .where(and(
                        ...vitalUnitFilter,
                        eq(arsipVital.statusProteksi, 'belum_diproteksi'),
                        archiveClass,
                    )),

                // 7. Keep every reporting stage. Recorded status also covers legacy
                // entries and cancellations; it does not identify a draft or receipt.
                db.select({ status: arsipTerjaga.statusPelaporan, count: count() }).from(arsipTerjaga)
                    .innerJoin(arsip, eq(arsipTerjaga.arsipId, arsip.id))
                    .where(and(
                        ...terjagaUnitFilter,
                        archiveClass,
                    ))
                    .groupBy(arsipTerjaga.statusPelaporan),

                // 8. Vital — total
                db.select({ count: count() }).from(arsipVital)
                    .innerJoin(arsip, eq(arsipVital.arsipId, arsip.id))
                    .where(and(...vitalUnitFilter, archiveClass)),

                // 9. Media breakdown
                db.select({
                    mediaType: arsip.mediaType,
                    count: count(),
                }).from(arsip)
                    .where(and(...arsipUnitFilter, archiveClass))
                    .groupBy(arsip.mediaType),
            ]);

            const terjagaReportingStages = {
                belum_dilaporkan: 0, dicatat: 0, dikirim: 0, diterima: 0,
                bukti_diverifikasi: 0, perlu_ditinjau: 0,
            };
            for (const row of terjagaReportingData) {
                const stage = Object.hasOwn(terjagaReportingStages, row.status)
                    ? row.status as keyof typeof terjagaReportingStages : 'perlu_ditinjau';
                terjagaReportingStages[stage] += row.count;
            }
            const terjagaTotal = Object.values(terjagaReportingStages).reduce((sum, value) => sum + value, 0);

            // Kapasitas per gedung dihitung dari pohon lokasi yang sebenarnya
            // (parent_id), bukan dari awalan kode: kode adalah teks bebas dan
            // setiap unit memulai kode otomatisnya dari G1. Satu kueri untuk
            // semua gedung, bukan satu per gedung.
            let storageCapacity: any[] = [];
            if (storageData.length > 0) {
                const gedungIds = storageData.map((loc: any) => loc.id);
                // Isi dihitung dari arsip yang menautkan lokasi mana pun di bawah
                // gedung (gedung, ruang, rak, atau boks), dengan saringan unit dan
                // kelas yang sama dengan widget lain; kolom current_count tidak
                // pernah diisi. UNION (bukan UNION ALL) menghentikan penelusuran
                // bila parent_id membentuk lingkaran.
                const isiLokasi = and(
                    sql`${arsip.storageLocationId} IN (SELECT id FROM pohon)`,
                    ...arsipUnitFilter,
                    archiveClass,
                );
                const perGedung = barisDari<{
                    gedungId: string; boxCount: number; totalCapacity: number; currentCount: number;
                }>(await db.execute(sql`
                    WITH RECURSIVE pohon (gedung_id, id, unit_kerja_id, level, capacity) AS (
                        SELECT id, id, unit_kerja_id, level, capacity
                          FROM storage_locations
                         WHERE ${inArray(storageLocations.id, gedungIds)}
                        UNION
                        SELECT pohon.gedung_id, anak.id, anak.unit_kerja_id, anak.level, anak.capacity
                          FROM storage_locations anak
                          JOIN pohon ON anak.parent_id = pohon.id AND anak.unit_kerja_id = pohon.unit_kerja_id
                    ), isi AS (
                        SELECT ${arsip.storageLocationId} AS id, count(*)::int AS total
                          FROM arsip
                         WHERE ${isiLokasi}
                         GROUP BY ${arsip.storageLocationId}
                    )
                    SELECT pohon.gedung_id AS "gedungId",
                           (count(*) FILTER (WHERE pohon.level = 'box'))::int AS "boxCount",
                           COALESCE(sum(pohon.capacity) FILTER (WHERE pohon.level = 'box'), 0)::int AS "totalCapacity",
                           COALESCE(sum(isi.total), 0)::int AS "currentCount"
                      FROM pohon
                      LEFT JOIN isi ON isi.id = pohon.id
                     GROUP BY pohon.gedung_id`));
                const statsMap = new Map(perGedung.map((row) => [row.gedungId, row]));

                storageCapacity = storageData.map((loc: any) => {
                    const stats = statsMap.get(loc.id);
                    const totalCapacity = Number(stats?.totalCapacity) || 0;
                    const totalCount = Number(stats?.currentCount) || 0;
                    return {
                        id: loc.id,
                        name: loc.name,
                        code: loc.code,
                        // Dua unit dapat memiliki gedung berkode sama; unit pemilik
                        // membedakan barisnya pada tampilan semua unit.
                        unitKerjaId: loc.unitKerjaId,
                        unitKerjaName: loc.unitKerjaName ?? null,
                        totalCapacity,
                        currentCount: totalCount,
                        boxCount: Number(stats?.boxCount) || 0,
                        usagePercent: totalCapacity
                            ? Math.round((totalCount / totalCapacity) * 100)
                            : 0,
                    };
                });
            }

            // Build penyusutan overview object
            const penyusutanStatuses = ['draft', 'proposed', 'reviewed', 'approved', 'executed'];
            const penyusutanMap = new Map(penyusutanStatusData.map((s: any) => [s.status, s.count]));
            const penyusutanOverview = penyusutanStatuses.map(status => ({
                status,
                count: penyusutanMap.get(status) || 0,
            }));

            // Calculate the remaining lifecycle counts through the same trigger-aware logic
            // used by retention candidates and penyusutan workflows. The SQL buckets (1a)
            // and the evaluated rows (1b) partition the same archive scope.
            let aktifCount = 0;
            let inaktifCount = 0;
            let kadaluarsaCount = 0;
            let belumDitentukan = lifecycleCounts?.unverifiedRules || 0;
            const heldCount = lifecycleCounts?.held || 0;
            const missingTriggerCount = lifecycleCounts?.missingTrigger || 0;
            let manualReviewCount = 0;
            let unverifiedRulesCount = lifecycleCounts?.unverifiedRules || 0;

            for (const archive of arsipLifecycleData) {
                const evaluation = arsipService.evaluateCanonicalRetention(archive);
                if (!evaluation.verified) {
                    unverifiedRulesCount += 1;
                    belumDitentukan += 1;
                    continue;
                }
                if (!evaluation.calculationEligible) {
                    manualReviewCount += 1;
                    belumDitentukan += 1;
                    continue;
                }
                if (!evaluation.effectiveDispositionCode) {
                    manualReviewCount += 1;
                }

                const status = evaluation.status;
                if (status === 'aktif' || status === 'akan_inaktif') aktifCount += 1;
                if (status === 'inaktif' || status === 'akan_kadaluarsa') inaktifCount += 1;
                if (status === 'kadaluarsa') kadaluarsaCount += 1;
            }

            const totalArsip = lifecycleCounts?.total || 0;

            return {
                archiveLifecycle: {
                    aktif: aktifCount,
                    inaktif: inaktifCount,
                    kadaluarsa: kadaluarsaCount,
                    belumDitentukan,
                    held: heldCount,
                    missingTrigger: missingTriggerCount,
                    manualReview: manualReviewCount,
                    unverifiedRules: unverifiedRulesCount,
                    total: totalArsip,
                },
                storageCapacity,
                lendingOverview: {
                    borrowed: lendingBorrowedResult[0]?.count || 0,
                    overdue: lendingOverdueResult[0]?.count || 0,
                },
                penyusutanOverview,
                vitalTerjagaAlerts: {
                    vitalUnprotected: vitalUnprotectedResult[0]?.count || 0,
                    vitalTotal: vitalTotalResult[0]?.count || 0,
                    // Legacy clients receive a conservative pending count. New
                    // clients should display the explicit stages below.
                    terjagaUnreported: terjagaTotal - terjagaReportingStages.bukti_diverifikasi,
                    terjagaTotal,
                    terjagaReportingStages,
                },
                mediaBreakdown: mediaData.map((m: any) => ({
                    type: m.mediaType || 'Lainnya',
                    count: m.count,
                })),
            };
        } catch (error) {
            log.error({ err: error }, '[DashboardService] Error in getWidgetData:');
            throw error;
        }
    },

    /**
     * Ringkasan kinerja alur surat sampai arsip untuk halaman Pengawasan.
     * unitKerjaId kosong berarti semua unit.
     */
    async getKinerjaAlur(unitKerjaId?: string | null): Promise<KinerjaAlur> {
        return dashboardCache.getOrLoad(
            `kinerja-alur:${unitKerjaId ?? '*'}`,
            async () => this.loadKinerjaAlur(unitKerjaId),
        );
    },

    async loadKinerjaAlur(unitKerjaId?: string | null): Promise<KinerjaAlur> {
        // Alur dihitung pada unit pengolahnya; sebelum diberkaskan, pada unit pencatatnya.
        const unitAlur = unitKerjaId
            ? sql` AND coalesce(rs.unit_pengolah_id, rs.unit_pencatat_id) = ${unitKerjaId}`
            : sql``;
        const unitArsip = unitKerjaId ? sql` AND a.unit_kerja_id = ${unitKerjaId}` : sql``;

        // Kolom timestamp tanpa zona (sent_at, arsip.created_at) menyimpan UTC.
        // Alur data lama dan alur yang sudah digabung tidak ikut dihitung.
        // Selisih negatif (urutan waktu tidak wajar) tidak masuk rata-rata.
        const [waktuResult, unitResult] = await Promise.all([
            db.execute(sql`
                WITH alur AS (
                    SELECT rs.selesai_at AS selesai_at,
                           coalesce(a.created_at AT TIME ZONE 'UTC', rs.diberkaskan_at) AS diarsipkan_at,
                           (SELECT min(sd.sent_at) FROM surat_distributions sd WHERE sd.rangkaian_id = rs.id)
                               AT TIME ZONE 'UTC' AS disposisi_at
                      FROM rangkaian_surat rs
                      LEFT JOIN arsip a ON a.rangkaian_id = rs.id
                     WHERE rs.asal <> 'data_lama' AND rs.status <> 'digabung'${unitAlur}
                )
                SELECT count(*) FILTER (WHERE selesai_at >= disposisi_at)::int AS n_disposisi_selesai,
                       avg(extract(epoch FROM selesai_at - disposisi_at)) FILTER (WHERE selesai_at >= disposisi_at) / 86400.0
                           AS hari_disposisi_selesai,
                       count(*) FILTER (WHERE diarsipkan_at >= selesai_at)::int AS n_selesai_arsip,
                       avg(extract(epoch FROM diarsipkan_at - selesai_at)) FILTER (WHERE diarsipkan_at >= selesai_at) / 86400.0
                           AS hari_selesai_arsip,
                       count(*) FILTER (WHERE diarsipkan_at >= disposisi_at)::int AS n_disposisi_arsip,
                       avg(extract(epoch FROM diarsipkan_at - disposisi_at)) FILTER (WHERE diarsipkan_at >= disposisi_at) / 86400.0
                           AS hari_disposisi_arsip
                  FROM alur`),
            db.execute(sql`
                SELECT x.unit_kerja_id AS unit_kerja_id, uk.name AS unit_kerja_nama,
                       count(*)::int AS berkas_arsip,
                       count(*) FILTER (WHERE x.tanpa_lokasi)::int AS tanpa_lokasi,
                       count(*) FILTER (WHERE x.terverifikasi)::int AS terverifikasi,
                       count(*) FILTER (WHERE NOT x.terverifikasi AND x.ada_pemicu)::int AS menunggu_verifikasi,
                       count(*) FILTER (WHERE NOT x.terverifikasi AND NOT x.ada_pemicu)::int AS belum_dicatat
                  FROM (
                    SELECT a.unit_kerja_id,
                           (a.storage_location_id IS NULL
                               AND coalesce(btrim(a.lokasi_fc), '') = ''
                               AND coalesce(btrim(a.lokasi_laci), '') = ''
                               AND coalesce(btrim(a.lokasi_folder), '') = '') AS tanpa_lokasi,
                           (a.current_retention_trigger_event_id IS NOT NULL) AS terverifikasi,
                           EXISTS (SELECT 1 FROM retention_trigger_events e WHERE e.arsip_id = a.id) AS ada_pemicu
                      FROM arsip a
                     WHERE a.rangkaian_id IS NOT NULL${unitArsip}
                  ) x
                  LEFT JOIN unit_kerja uk ON uk.id = x.unit_kerja_id
                 GROUP BY x.unit_kerja_id, uk.name
                 ORDER BY uk.name NULLS LAST, x.unit_kerja_id`),
        ]);

        const [waktu] = barisDari<{
            n_disposisi_selesai: number; hari_disposisi_selesai: string | number | null;
            n_selesai_arsip: number; hari_selesai_arsip: string | number | null;
            n_disposisi_arsip: number; hari_disposisi_arsip: string | number | null;
        }>(waktuResult);
        const perUnit: KinerjaAlurPerUnit[] = barisDari<{
            unit_kerja_id: string; unit_kerja_nama: string | null; berkas_arsip: number; tanpa_lokasi: number;
            terverifikasi: number; menunggu_verifikasi: number; belum_dicatat: number;
        }>(unitResult).map((row) => ({
            unitKerjaId: row.unit_kerja_id,
            unitKerjaNama: row.unit_kerja_nama,
            berkasArsip: Number(row.berkas_arsip) || 0,
            tanpaLokasi: Number(row.tanpa_lokasi) || 0,
            terverifikasi: Number(row.terverifikasi) || 0,
            menungguVerifikasi: Number(row.menunggu_verifikasi) || 0,
            belumDicatat: Number(row.belum_dicatat) || 0,
        }));
        const jumlah = (kolom: keyof Omit<KinerjaAlurPerUnit, 'unitKerjaId' | 'unitKerjaNama'>) =>
            perUnit.reduce((total, row) => total + row[kolom], 0);

        return {
            waktuPenyelesaian: {
                disposisiKeSelesai: rataRataTahap(waktu?.hari_disposisi_selesai, waktu?.n_disposisi_selesai),
                selesaiKeDiarsipkan: rataRataTahap(waktu?.hari_selesai_arsip, waktu?.n_selesai_arsip),
                disposisiKeDiarsipkan: rataRataTahap(waktu?.hari_disposisi_arsip, waktu?.n_disposisi_arsip),
            },
            berkasArsip: jumlah('berkasArsip'),
            berkasTanpaLokasi: jumlah('tanpaLokasi'),
            verifikasiPemicu: {
                terverifikasi: jumlah('terverifikasi'),
                menungguVerifikasi: jumlah('menungguVerifikasi'),
                belumDicatat: jumlah('belumDicatat'),
            },
            perUnit,
        };
    },
};
