import { inArray, sql } from 'drizzle-orm';
import { arsip } from '../../db/schema';
import { ValidationError } from '../../utils/errors';
import type { CriticalAuditContext } from '../audit-log.service.js';
import type { DispositionActor } from '../penyusutan-authority';

export interface PenyusutanFilters {
    unitKerjaId: string;
    jenisPenyusutan?: 'pemindahan' | 'pemusnahan' | 'penyerahan';
    status?: string;
    page?: number;
    limit?: number;
    securityClassifications?: string[] | null;
}

export interface CreatePenyusutanData {
    unitKerjaId: string;
    jenisPenyusutan: 'pemindahan' | 'pemusnahan' | 'penyerahan' | 'alih_media';
    nomorBA?: string;
    keterangan?: string;
    arsipIds: string[];
    createdBy?: string;
    securityClassifications?: string[] | null;
    auditContext?: CriticalAuditContext;
    actor?: DispositionActor;
}

export type PenyusutanStatus = 'draft' | 'proposed' | 'reviewed' | 'approved' | 'executed';

export const STATUS_FLOW: Record<PenyusutanStatus, PenyusutanStatus | null> = {
    draft: 'proposed',
    proposed: 'reviewed',
    reviewed: 'approved',
    approved: 'executed',
    executed: null,
};

export const JENIS_TO_DISPOSAL_STATUS: Record<string, string> = {
    pemindahan: 'proposed_pindah',
    pemusnahan: 'proposed_musnah',
    penyerahan: 'proposed_serah',
    alih_media: 'proposed_alih_media',
};

export function archiveSecurityCondition(classes: string[] | null | undefined) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    return inArray(
        sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
        classes,
    );
}

export function isAllowedArchiveClass(
    classification: string | null | undefined,
    classes: string[] | null | undefined,
) {
    if (classes === undefined || classes === null) return true;
    return classes.includes((classification || 'biasa').trim().toLowerCase());
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export function assertArchiveIdList(arsipIds: string[]) {
    if (arsipIds.length === 0) {
        throw new ValidationError('Minimal satu arsip harus dipilih.');
    }
    if (new Set(arsipIds).size !== arsipIds.length) {
        throw new ValidationError('Daftar arsip mengandung ID duplikat.');
    }
}

/**
 * A disposal decision may only use the immutable rule assignment captured when
 * the archive was registered (or subsequently re-verified). Denormalized labels
 * alone are deliberately insufficient: IDs and hashes make the exact rule
 * versions behind the decision traceable.
 */
export function getRuleProvenanceBlockReason(row: any): string | null {
    const status = String(row.ruleProvenanceStatus || '').trim().toLowerCase();

    if (status === 'legacy_unverified') {
        return 'status legacy_unverified: arsip lama belum diverifikasi terhadap master klasifikasi dan JRA aktif; lakukan verifikasi aturan terlebih dahulu';
    }
    if (status === 'pending_jra') {
        return 'status pending_jra: penetapan JRA belum selesai; pilih butir JRA aktif dan simpan snapshot aturan terverifikasi';
    }
    if (status !== 'verified') {
        return 'status provenance aturan harus verified';
    }

    const missing: string[] = [];
    if (!Number.isInteger(row.klasifikasiArsipId) || row.klasifikasiArsipId <= 0) {
        missing.push('klasifikasiArsipId');
    }
    if (!String(row.klasifikasiRuleSetId || '').trim()) missing.push('klasifikasiRuleSetId');
    if (!Number.isInteger(row.jraItemId) || row.jraItemId <= 0) missing.push('jraItemId');
    if (!String(row.jraRuleSetId || '').trim()) missing.push('jraRuleSetId');
    if (!String(row.currentRuleSnapshotId || '').trim()) missing.push('currentRuleSnapshotId');
    if (!SHA256_PATTERN.test(String(row.klasifikasiSnapshotHash || ''))) {
        missing.push('klasifikasiSnapshotHash');
    }
    if (!SHA256_PATTERN.test(String(row.retentionDecisionHash || ''))) {
        missing.push('retentionDecisionHash');
    }

    if (missing.length > 0) {
        return `snapshot aturan terverifikasi tidak lengkap atau tidak valid (${missing.join(', ')})`;
    }
    return null;
}

export function assertVerifiedRuleProvenance(rows: any[], context: string) {
    const blocked = rows
        .map((row: any) => ({ row, reason: getRuleProvenanceBlockReason(row) }))
        .filter((item: any) => item.reason);
    if (blocked.length > 0) {
        throw new ValidationError(
            `${context}: ${blocked.map((item: any) => `${item.row.id} (${item.reason})`).join(', ')}`
        );
    }
}
