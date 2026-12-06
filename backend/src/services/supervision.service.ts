import { db } from '../config/database';
import {
    auditLog,
    users,
    arsip,
    arsipRuleSnapshots,
    jadwalRetensiArsip,
    jraAppraisalCases,
    jraAppraisalDecisions,
    regulatoryRuleSets,
    retentionTriggerEvents,
    retentionTriggerVerifications,
} from '../db/schema';
import { eq, and, desc, sql, gte, isNotNull, notInArray } from 'drizzle-orm';
import { AUTHENTICATION_AUDIT_ACTIONS } from './audit-log.service.js';
import {
    CURRENT_APPRAISAL_CASE_JOIN,
    CURRENT_APPRAISAL_DECISION_JOIN,
    CURRENT_RETENTION_TRIGGER_JOIN,
    CURRENT_RETENTION_VERIFICATION_JOIN,
    RETENTION_GOVERNANCE_EVIDENCE_SELECT,
} from './archive-rule-assignment.service';
import { arsipService } from './arsip.service';
import { klasifikasiInSql } from './access/visibility-spec';
import { jakartaDate, jakartaYearMonth } from '../utils/jakarta-date.js';
import { jedaTiapBaris } from './export-pdf-tabel.js';

const SUPERVISION_RETENTION_SELECT = {
    id: arsip.id,
    nomorBerkas: arsip.nomorBerkas,
    uraianBerkas: arsip.uraianBerkas,
    unitKerjaId: arsip.unitKerjaId,
    ruleProvenanceStatus: arsip.ruleProvenanceStatus,
    currentRuleSnapshotId: arsip.currentRuleSnapshotId,
    currentRetentionTriggerEventId: arsip.currentRetentionTriggerEventId,
    currentAppraisalDecisionId: arsip.currentAppraisalDecisionId,
    retentionTriggerDate: arsip.retentionTriggerDate,
    retentionTriggerEvidence: arsip.retentionTriggerEvidence,
    tanggalKadaluarsa: arsip.tanggalKadaluarsa,
    legalHold: arsip.legalHold,
    disposalStatus: arsip.disposalStatus,
    jraItemId: arsip.jraItemId,
    jraRuleSetId: arsip.jraRuleSetId,
    jraKode: arsip.jraKode,
    retentionDecisionHash: arsip.retentionDecisionHash,
    ruleSnapshotId: arsipRuleSnapshots.id,
    ruleSnapshotArsipId: arsipRuleSnapshots.arsipId,
    ruleSnapshotStatus: arsipRuleSnapshots.status,
    ruleSnapshotJraItemId: arsipRuleSnapshots.jraItemId,
    ruleSnapshotJraRuleSetId: arsipRuleSnapshots.jraRuleSetId,
    ruleSnapshot: arsipRuleSnapshots.snapshot,
    ruleSnapshotSha256: arsipRuleSnapshots.snapshotSha256,
    jraRuleSetStatus: regulatoryRuleSets.status,
    createdAt: arsip.createdAt,
    updatedAt: arsip.updatedAt,
    ...RETENTION_GOVERNANCE_EVIDENCE_SELECT,
};

function retentionGovernanceJoins(query: any) {
    return query
        .leftJoin(arsipRuleSnapshots, and(
            eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
            eq(arsipRuleSnapshots.arsipId, arsip.id),
        ))
        .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
        .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
        .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
        .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
        .leftJoin(regulatoryRuleSets, eq(arsip.jraRuleSetId, regulatoryRuleSets.id));
}

export class SupervisionService {

    /**
     * Get daily activity stats for the last n days
     */
    async getActivityStats(days: number = 7) {
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(endDate.getDate() - days);

        // created_at is a timestamp without time zone holding UTC; bucket by the WIB calendar day.
        const hariWib = sql<string>`to_char((${auditLog.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')`;
        const stats = await db
            .select({
                date: hariWib,
                action: auditLog.action,
                count: sql<number>`count(*)::int`,
            })
            .from(auditLog)
            .where(gte(auditLog.createdAt, startDate))
            .groupBy(hariWib, auditLog.action)
            .orderBy(hariWib);

        // Pivot data for chart
        const dates = [...new Set(stats.map(s => s.date))].sort();
        const actions = ['create', 'update', 'delete', 'archive'];

        const chartData = dates.map(date => {
            const dayStats = stats.filter(s => s.date === date);
            const result: any = { date };
            actions.forEach(action => {
                const found = dayStats.find(s => s.action === action);
                result[action] = found?.count || 0;
            });
            return result;
        });

        return chartData;
    }

    /**
     * Get top active users
     */
    async getUserActivityStats(limit: number = 5) {
        const stats = await db
            .select({
                userId: auditLog.userId,
                userName: users.name,
                userEmail: users.email, // Fallback if name is null
                actionCount: sql<number>`count(*)::int`,
            })
            .from(auditLog)
            .leftJoin(users, eq(auditLog.userId, users.id))
            // Work done in the application only: signing in and out is not
            // activity, and failed sign-ins belong to no user.
            .where(and(
                isNotNull(auditLog.userId),
                notInArray(auditLog.action, [...AUTHENTICATION_AUDIT_ACTIONS]),
            ))
            .groupBy(auditLog.userId, users.name, users.email)
            .orderBy(desc(sql`count(*)`))
            .limit(limit);

        return stats.map(s => ({
            ...s,
            userName: s.userName || s.userEmail || 'Unknown User'
        }));
    }

    /**
     * Get compliance statistics
     */
    async getComplianceStats() {
        // Hari ini dan batas ke depan menurut kalender WIB, bukan jam server.
        const now = new Date();
        const today = jakartaDate(now);
        const in30Days = new Date(`${today}T00:00:00.000Z`);
        in30Days.setUTCDate(in30Days.getUTCDate() + 30);
        const in90Days = new Date(`${today}T00:00:00.000Z`);
        in90Days.setUTCDate(in90Days.getUTCDate() + 90);

        // Push column-level coverage/hold/staleness aggregates into SQL so
        // unverified, untriggered, and already-disposed archives are never
        // hydrated into Node.js memory.
        const { arsipElektronik } = await import('../db/schema/arsip-elektronik');
        const { year, month } = jakartaYearMonth(now);
        const startOfMonth = new Date(Date.UTC(year, month - 1, 1) - 7 * 3_600_000);

        const hasExecute = typeof (db as any).execute === 'function';
        let sqlCounts: {
            totalArchives: number;
            verified: number;
            legacyUnverified: number;
            pendingJra: number;
            missingTriggerEvidence: number;
            legalHolds: number;
            staleRuleVersion: number;
        } | null = null;
        let archiveRows: any[];
        let masterRules: { manualRules?: number } | undefined;
        let unverifiedElectronic: { count?: number }[];
        let newArchives: { count?: number } | undefined;

        if (hasExecute) {
            const [rawCounts, filteredArchiveRows, [masterRulesRow], unverifiedRows, [newArchivesRow]] = await Promise.all([
                db.execute(sql`
                    SELECT
                        count(*)::int AS "totalArchives",
                        count(*) FILTER (WHERE a.rule_provenance_status = 'verified')::int AS "verified",
                        count(*) FILTER (WHERE a.rule_provenance_status = 'legacy_unverified')::int AS "legacyUnverified",
                        count(*) FILTER (WHERE a.rule_provenance_status = 'pending_jra' OR a.jra_item_id IS NULL)::int AS "pendingJra",
                        count(*) FILTER (WHERE a.current_retention_trigger_event_id IS NULL)::int AS "missingTriggerEvidence",
                        count(*) FILTER (WHERE a.legal_hold = true)::int AS "legalHolds",
                        count(*) FILTER (WHERE a.rule_provenance_status = 'verified' AND coalesce(rs.status, '') <> 'active')::int AS "staleRuleVersion"
                    FROM arsip a
                    LEFT JOIN regulatory_rule_sets rs ON rs.id = a.jra_rule_set_id
                `),
                retentionGovernanceJoins(
                    db.select(SUPERVISION_RETENTION_SELECT).from(arsip),
                ).where(and(
                    eq(arsip.ruleProvenanceStatus, 'verified'),
                    isNotNull(arsip.currentRetentionTriggerEventId),
                    sql`coalesce(${arsip.disposalStatus}, 'active') = 'active'`,
                )),
                db
                    .select({
                        manualRules: sql<number>`count(*) filter (where ${jadwalRetensiArsip.isSelectable} = true and ${jadwalRetensiArsip.dispositionCode} in ('manual_review', 'dinilai_kembali'))::int`,
                    })
                    .from(jadwalRetensiArsip)
                    .innerJoin(
                        regulatoryRuleSets,
                        and(
                            eq(jadwalRetensiArsip.ruleSetId, regulatoryRuleSets.id),
                            eq(regulatoryRuleSets.status, 'active'),
                        ),
                    ),
                db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(arsipElektronik)
                    .where(eq(arsipElektronik.statusVerifikasi, 'pending')),
                db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(arsip)
                    .where(gte(arsip.createdAt, startOfMonth)),
            ]);
            const countRows = Array.isArray(rawCounts) ? rawCounts : ((rawCounts as any)?.rows ?? []);
            const row0 = countRows[0] as Record<string, unknown> | undefined;
            sqlCounts = {
                totalArchives: Number(row0?.totalArchives ?? 0),
                verified: Number(row0?.verified ?? 0),
                legacyUnverified: Number(row0?.legacyUnverified ?? 0),
                pendingJra: Number(row0?.pendingJra ?? 0),
                missingTriggerEvidence: Number(row0?.missingTriggerEvidence ?? 0),
                legalHolds: Number(row0?.legalHolds ?? 0),
                staleRuleVersion: Number(row0?.staleRuleVersion ?? 0),
            };
            archiveRows = filteredArchiveRows;
            masterRules = masterRulesRow;
            unverifiedElectronic = unverifiedRows;
            newArchives = newArchivesRow;
        } else {
            const [allArchiveRows, [masterRulesRow], unverifiedRows, [newArchivesRow]] = await Promise.all([
                retentionGovernanceJoins(
                    db.select(SUPERVISION_RETENTION_SELECT).from(arsip),
                ),
                db
                    .select({
                        manualRules: sql<number>`count(*) filter (where ${jadwalRetensiArsip.isSelectable} = true and ${jadwalRetensiArsip.dispositionCode} in ('manual_review', 'dinilai_kembali'))::int`,
                    })
                    .from(jadwalRetensiArsip)
                    .innerJoin(
                        regulatoryRuleSets,
                        and(
                            eq(jadwalRetensiArsip.ruleSetId, regulatoryRuleSets.id),
                            eq(regulatoryRuleSets.status, 'active'),
                        ),
                    ),
                db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(arsipElektronik)
                    .where(eq(arsipElektronik.statusVerifikasi, 'pending')),
                db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(arsip)
                    .where(gte(arsip.createdAt, startOfMonth)),
            ]);
            archiveRows = allArchiveRows;
            masterRules = masterRulesRow;
            unverifiedElectronic = unverifiedRows;
            newArchives = newArchivesRow;
        }

        const in30DaysIso = in30Days.toISOString().split('T')[0];
        const in90DaysIso = in90Days.toISOString().split('T')[0];
        const quality = {
            totalArchives: sqlCounts ? sqlCounts.totalArchives : archiveRows.length,
            verified: sqlCounts?.verified ?? 0,
            legacyUnverified: sqlCounts?.legacyUnverified ?? 0,
            pendingJra: sqlCounts?.pendingJra ?? 0,
            missingTriggerEvidence: sqlCounts?.missingTriggerEvidence ?? 0,
            manualReviewBacklog: 0,
            legalHolds: sqlCounts?.legalHolds ?? 0,
            staleRuleVersion: sqlCounts?.staleRuleVersion ?? 0,
            overdueRetention: 0,
            dueWithin30Days: 0,
            dueWithin90Days: 0,
        };
        for (const [index, row] of archiveRows.entries()) {
            await jedaTiapBaris(index);
            if (!sqlCounts) {
                if (row.ruleProvenanceStatus === 'verified') quality.verified += 1;
                else if (row.ruleProvenanceStatus === 'legacy_unverified') quality.legacyUnverified += 1;
                if (row.ruleProvenanceStatus === 'pending_jra' || !row.jraItemId) quality.pendingJra += 1;
                if (!row.currentRetentionTriggerEventId) quality.missingTriggerEvidence += 1;
                if (row.legalHold) quality.legalHolds += 1;
                if (row.ruleProvenanceStatus === 'verified' && row.jraRuleSetStatus !== 'active') quality.staleRuleVersion += 1;
            }
            const evaluation = arsipService.evaluateCanonicalRetention(row);
            if (!evaluation.verified) continue;
            if (!evaluation.effectiveDispositionCode
                && (row.disposalStatus || 'active') === 'active') {
                quality.manualReviewBacklog += 1;
            }
            if (row.legalHold || (row.disposalStatus || 'active') !== 'active'
                || evaluation.effectiveDispositionCode !== 'musnah') continue;
            const expiry = evaluation.dates.tanggalKadaluarsa;
            if (!expiry) continue;
            if (expiry <= today) quality.overdueRetention += 1;
            else if (expiry <= in30DaysIso) quality.dueWithin30Days += 1;
            else if (expiry <= in90DaysIso) quality.dueWithin90Days += 1;
        }

        return {
            ...quality,
            verifiedCoveragePercent: quality.totalArchives
                ? Math.round(((quality.verified || 0) / quality.totalArchives) * 10000) / 100
                : 100,
            masterManualRules: masterRules?.manualRules || 0,
            unverifiedElectronic: unverifiedElectronic[0]?.count || 0,
            newArchivesThisMonth: newArchives?.count || 0,
        };
    }

    /**
     * Work queue behind the quality cards. It deliberately returns only
     * metadata needed for triage; document content remains behind normal
     * record-level access controls.
     */
    async getComplianceIssues(limit: number = 50, securityClassifications?: string[] | null) {
        const safeLimit = Math.max(1, Math.min(limit, 200));
        // Same Jakarta calendar as getComplianceStats, so the summary and this list agree.
        const today = jakartaDate(new Date());
        const in90Days = new Date(`${today}T00:00:00.000Z`);
        in90Days.setUTCDate(in90Days.getUTCDate() + 90);
        const dueCutoff = in90Days.toISOString().slice(0, 10);

        // Only classes the role may list; unrecognized legacy values never surface.
        const rows = await retentionGovernanceJoins(
            db.select(SUPERVISION_RETENTION_SELECT).from(arsip),
        )
            .where(klasifikasiInSql(arsip.klasifikasiKeamanan, securityClassifications))
            .orderBy(desc(arsip.updatedAt))
            .limit(5000);

        const collected: any[] = [];
        for (const [index, row] of rows.entries()) {
            await jedaTiapBaris(index);
            const issues: string[] = [];
            if (row.ruleProvenanceStatus === 'legacy_unverified') issues.push('legacy_unverified');
            if (row.ruleProvenanceStatus === 'pending_jra' || !row.jraItemId) issues.push('pending_jra');
            if (!row.currentRetentionTriggerEventId) issues.push('missing_trigger_evidence');
            const evaluation = arsipService.evaluateCanonicalRetention(row);
            if (!evaluation.verified
                && row.ruleProvenanceStatus === 'verified'
                && row.currentRetentionTriggerEventId) {
                issues.push('invalid_retention_governance');
            }
            if (evaluation.verified && !evaluation.effectiveDispositionCode) {
                issues.push('manual_review');
            }
            if (row.legalHold) issues.push('legal_hold');
            if (row.jraRuleSetStatus && row.jraRuleSetStatus !== 'active') issues.push('stale_rule_version');
            const expiry = evaluation.verified ? evaluation.dates.tanggalKadaluarsa : null;
            if (expiry && expiry >= today && expiry <= dueCutoff) issues.push('due_within_90_days');
            if (issues.length === 0) continue;
            collected.push({
                id: row.id,
                nomorBerkas: row.nomorBerkas,
                uraianBerkas: row.uraianBerkas,
                unitKerjaId: row.unitKerjaId,
                ruleProvenanceStatus: row.ruleProvenanceStatus,
                retentionTriggerDate: evaluation.verified ? row.triggerEventDate : null,
                retentionTriggerEvidence: evaluation.verified ? row.triggerEventEvidenceUri : null,
                tanggalKadaluarsa: expiry,
                legalHold: row.legalHold,
                jraItemId: row.jraItemId,
                jraKode: row.jraKode,
                jraDispositionCode: evaluation.normalizedRetention?.dispositionCode || null,
                effectiveDispositionCode: evaluation.effectiveDispositionCode,
                retentionBlockReason: evaluation.blockReason
                    || evaluation.dispositionBlockReason
                    || evaluation.calculationBlockReason,
                jraRuleSetStatus: row.jraRuleSetStatus,
                createdAt: row.createdAt,
                issues,
            });
            if (collected.length >= safeLimit) break;
        }
        return collected;
    }
}

export const supervisionService = new SupervisionService();
