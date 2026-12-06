import { createHash } from 'node:crypto';
import type { Role } from '../../config/permissions';
import { canAccessUnit } from '../../config/permissions';
import type { RetentionOutcome } from '../../db/schema';
import {
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ValidationError,
} from '../../utils/errors';
import type { RecordUser } from '../record-access.service';

export interface RetentionGovernanceActor extends RecordUser {
    id: string;
    email?: string | null;
    ipAddress?: string | null;
}

export const REVIEWER_ROLES = new Set(['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen']);

function canonicalJson(value: unknown): string {
    if (value instanceof Date) return JSON.stringify(value.toISOString());
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
        .sort()
        .filter((key) => record[key] !== undefined)
        .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
        .join(',')}}`;
}

export function canonicalSha256(value: unknown): string {
    return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function recordObject(value: unknown): Record<string, any> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, any>
        : null;
}

export function derivePermanentTransferStatus(
    eventTypes: string[],
    cancellationStatuses: string[] = [],
): 'draft' | 'cancellation_pending' | 'cancelled' | 'handed_over' | 'acknowledged' {
    if (eventTypes.includes('acknowledgement')) return 'acknowledged';
    if (eventTypes.includes('handover')) return 'handed_over';
    if (cancellationStatuses.includes('approved')) return 'cancelled';
    if (cancellationStatuses.includes('pending')) return 'cancellation_pending';
    return 'draft';
}

/**
 * Permanen at file level is the conservative ceiling: its child components
 * cannot be downgraded. Manual appraisal may otherwise resolve each component
 * independently, including an explicit Permanen exception in a Musnah series.
 */
export function validateItemOutcomeHierarchy(
    parentOutcome: RetentionOutcome,
    children: Array<{ outcome: RetentionOutcome }>,
): void {
    if (
        parentOutcome === 'permanen'
        && children.some((item) => item.outcome !== 'permanen')
    ) {
        throw new ValidationError(
            'Komponen dari berkas Permanen tidak dapat diturunkan menjadi Musnah atau Dinilai Kembali.',
        );
    }
}

export function isUniqueViolation(error: unknown): boolean {
    return Boolean(
        error
        && typeof error === 'object'
        && 'code' in error
        && (error as { code?: unknown }).code === '23505',
    );
}

export async function withUniqueConflict<T>(operation: () => Promise<T>, message: string): Promise<T> {
    try {
        return await operation();
    } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictError(message);
        throw error;
    }
}

export function assertReviewer(actor: RetentionGovernanceActor): void {
    if (!REVIEWER_ROLES.has(actor.role || '')) {
        throw new ForbiddenError('Keputusan wajib dilakukan pejabat penelaah yang berwenang.');
    }
}

export function assertUnitAccess(actor: RetentionGovernanceActor, unitKerjaId: string): void {
    if (!actor.role || !canAccessUnit(actor.role as Role, actor.unitKerjaId || null, unitKerjaId)) {
        throw new NotFoundError('Rekod tata kelola retensi');
    }
}

export function assertVerifiedRuleContext(record: {
    ruleProvenanceStatus?: string | null;
    currentRuleSnapshotId?: string | null;
    jraItemId?: number | null;
    jraRuleSetId?: string | null;
    retentionDecisionHash?: string | null;
}): void {
    if (
        record.ruleProvenanceStatus !== 'verified'
        || !record.currentRuleSnapshotId
        || !record.jraItemId
        || !record.jraRuleSetId
        || !/^[0-9a-f]{64}$/.test(record.retentionDecisionHash || '')
    ) {
        throw new ConflictError(
            'Appraisal memerlukan snapshot klasifikasi dan JRA yang sudah terverifikasi.',
        );
    }
}
