import { db } from '../config/database';
import { auditLog, users } from '../db/schema';
import { eq, and, desc, sql, gte, lt, lte, or, exists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { createLogger } from '../utils/logger';
import { memuatTeks } from '../utils/cari-teks.js';
import { escapeLike, LIKE_ESCAPE } from '../utils/nomor-surat.js';
import { KOLOM_ARSIP, KOLOM_SURAT_KELUAR, KOLOM_SURAT_MASUK } from './access/kolom-rekaman.js';
import { normalizeSecurityClassification } from './access/visibility-spec.js';

const log = createLogger('AuditLogService');

const ISI_COLUMNS = new Set(
    Object.entries({ ...KOLOM_ARSIP, ...KOLOM_SURAT_MASUK, ...KOLOM_SURAT_KELUAR })
        .filter(([, cat]) => cat === 'isi')
        .map(([key]) => key),
);
const INTERNAL_AUDIT_KEYS = new Set([
    'driveFolderId',
    'driveUploadFolderId',
    'objectGeneration',
    'sourceDocumentObjectGeneration',
    'fileLampiranObjectGeneration',
    'tandaTanganDigital',
    'firebaseUid',
    'identityProvider',
    'authMigratedAt',
    'password',
    'pembaca',
]);
const CONTROLLED_TEXT_KEYS = new Set([
    'perihal',
    'uraianIsi',
    'dasarHukum',
    'alasanPenetapan',
    'lokasiBackup',
    'catatan',
    'catatanKonversi',
    'catatanVerifikasi',
    'keterangan',
    'uraianBerkas',
    'perihalOriginal',
]);
const ALWAYS_CONTROLLED_ENTITIES = new Set(['arsip_terjaga', 'arsip_vital', 'arsip_elektronik']);

function isControlledAuditSnapshot(entityType: string | null | undefined, record: Record<string, unknown>): boolean {
    if (entityType && ALWAYS_CONTROLLED_ENTITIES.has(entityType)) return true;
    const rawClass = (record.klasifikasiKeamanan ?? record.sifatSurat) as string | null | undefined;
    if (rawClass === undefined) return false;
    const norm = normalizeSecurityClassification(rawClass);
    return norm === 'terbatas' || norm === 'rahasia' || norm === 'sangat_rahasia';
}

function sanitizeSnapshotObject(
    value: unknown,
    redactControlledText: boolean,
    depth = 0,
): unknown {
    if (!value || typeof value !== 'object' || depth > 6) return value;
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeSnapshotObject(item, redactControlledText, depth + 1));
    }
    const input = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(input)) {
        if (INTERNAL_AUDIT_KEYS.has(key) || ISI_COLUMNS.has(key)) continue;
        if (redactControlledText && CONTROLLED_TEXT_KEYS.has(key) && typeof entry === 'string' && entry.length > 0) {
            out[key] = '[Dirahasiakan]';
            continue;
        }
        out[key] = sanitizeSnapshotObject(entry, redactControlledText, depth + 1);
    }
    return out;
}

export function sanitizeAuditChanges(entityType: string | null | undefined, changes: unknown): unknown {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return changes;
    const root = changes as Record<string, unknown>;
    const beforeObj = root.before && typeof root.before === 'object' && !Array.isArray(root.before)
        ? (root.before as Record<string, unknown>)
        : null;
    const afterObj = root.after && typeof root.after === 'object' && !Array.isArray(root.after)
        ? (root.after as Record<string, unknown>)
        : null;
    const controlled = Boolean(
        (beforeObj && isControlledAuditSnapshot(entityType, beforeObj))
        || (afterObj && isControlledAuditSnapshot(entityType, afterObj))
        || (entityType && ALWAYS_CONTROLLED_ENTITIES.has(entityType)),
    );
    return sanitizeSnapshotObject(root, controlled, 0);
}

export interface LogActionData {
    userId?: string;
    userEmail?: string;
    action: 'create' | 'update' | 'delete' | 'cancel' | 'archive' | 'restore' | 'status_change' | 'distribute' | 'receive_distribution' | 'process_distribution' | 'reject_distribution' | 'view' | 'download' | 'verify_integrity' | 'hold' | 'release_hold' | 'request_access' | 'approve_access' | 'deny_access' | 'revoke_access' | 'merge' | 'link' | 'view_via_rangkaian' | 'export' | 'sign_in' | 'sign_in_failed' | 'sign_out' | 'change_password' | 'send_deadline_digest';
    entityType: 'surat_masuk' | 'surat_keluar' | 'arsip' | 'arsip_rule_assignment' | 'user' | 'unit_kerja' | 'surat_template' | 'user_preferences' | 'storage_location' | 'archive_lending' | 'surat_distribution' | 'autentikasi' | 'layanan_arsip' | 'dosir' | 'penyusutan' | 'file_attachment' | 'arsip_elektronik' | 'tunjuk_silang' | 'record_access_grant' | 'regulatory_rule_set' | 'rangkaian_surat' | 'rangkaian_relasi' | 'audit_log' | 'deadline_digest';
    entityId?: string;
    changes?: {
        before?: Record<string, any>;
        after?: Record<string, any>;
        fields?: string[];
        [key: string]: any;
    };
    ipAddress?: string;
}

/** Sign-in, sign-out and own-password entries written by the Better Auth hooks (auth-audit.service). */
export const AUTHENTICATION_AUDIT_ACTIONS = ['sign_in', 'sign_in_failed', 'sign_out', 'change_password'] as const;

export interface AuditLogFilters {
    entityType?: string;
    entityId?: string;
    action?: string;
    userId?: string;
    search?: string;
    startDate?: Date;
    /** Batas akhir inklusif (timestamp lengkap). */
    endDate?: Date;
    /** Batas akhir eksklusif, mis. 00.00 WIB hari setelah tanggal akhir. */
    endBefore?: Date;
    page?: number;
    limit?: number;
}

export type CriticalAuditContext = Pick<
    LogActionData,
    'userId' | 'userEmail' | 'ipAddress'
>;

type AuditInsertExecutor = Pick<typeof db, 'insert'>;

export const auditLogService = {
    // Track consecutive audit failures for alerting
    _consecutiveFailures: 0 as number,

    /**
     * Log an action to audit trail
     */
    async logActionOrThrow(
        data: LogActionData | LogActionData[],
        executor: AuditInsertExecutor = db,
    ): Promise<void> {
        const entries = Array.isArray(data) ? data : [data];
        if (entries.length === 0) return;
        try {
            const values = entries.map((entry) => ({
                userId: entry.userId || null,
                userEmail: entry.userEmail || null,
                action: entry.action,
                entityType: entry.entityType,
                entityId: entry.entityId || null,
                changes: entry.changes || null,
                ipAddress: entry.ipAddress || null,
            }));
            if (Array.isArray(data)) {
                await executor.insert(auditLog).values(values);
            } else {
                await executor.insert(auditLog).values(values[0]);
            }
            // Reset failure counter on success
            auditLogService._consecutiveFailures = 0;
        } catch (error) {
            log.error({ err: error }, 'Failed to log audit action:');
            // Track consecutive failures - alert if audit logging is persistently broken
            auditLogService._consecutiveFailures = (auditLogService._consecutiveFailures || 0) + 1;
            if (auditLogService._consecutiveFailures >= 5) {
                log.error('[CRITICAL] Audit logging has failed 5+ times consecutively. Investigate immediately.');
                // In production, this should trigger an alert/notification
            }
            throw error;
        }
    },

    /**
     * List audit logs with filters and pagination
     */
    async listLogs(filters: AuditLogFilters = {}) {
        const { entityType, entityId, action, userId, search, startDate, endDate, endBefore, page = 1, limit = 50 } = filters;
        const offset = (page - 1) * limit;

        // Build where conditions
        const conditions = [];

        if (entityType) {
            conditions.push(eq(auditLog.entityType, entityType));
        }

        if (entityId) {
            conditions.push(eq(auditLog.entityId, entityId));
        }

        if (action) {
            conditions.push(eq(auditLog.action, action));
        }

        if (userId) {
            conditions.push(eq(auditLog.userId, userId));
        }

        if (search) {
            // Nama pengguna dicari lewat subquery agar kueri hitungan tidak
            // perlu ikut join ke users.
            const searchUser = alias(users, 'audit_search_user');
            const prefixPola = `${escapeLike(search)}%`;
            conditions.push(
                or(
                    memuatTeks(auditLog.userEmail, search),
                    memuatTeks(auditLog.action, search),
                    memuatTeks(auditLog.entityType, search),
                    exists(db
                        .select({ id: searchUser.id })
                        .from(searchUser)
                        .where(and(eq(searchUser.id, auditLog.userId), memuatTeks(searchUser.name, search)))),
                    sql`${auditLog.entityId}::text ILIKE ${prefixPola} ${LIKE_ESCAPE}`,
                )
            );
        }

        if (startDate) {
            conditions.push(gte(auditLog.createdAt, startDate));
        }

        if (endDate) {
            conditions.push(lte(auditLog.createdAt, endDate));
        }

        if (endBefore) {
            conditions.push(lt(auditLog.createdAt, endBefore));
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [[{ count }], logs] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(auditLog)
                .where(whereClause),
            db
                .select({
                    id: auditLog.id,
                    userId: auditLog.userId,
                    userEmail: auditLog.userEmail,
                    userName: users.name,
                    userImage: users.image,
                    action: auditLog.action,
                    entityType: auditLog.entityType,
                    entityId: auditLog.entityId,
                    changes: auditLog.changes,
                    ipAddress: auditLog.ipAddress,
                    createdAt: auditLog.createdAt,
                })
                .from(auditLog)
                .leftJoin(users, eq(auditLog.userId, users.id))
                .where(whereClause)
                .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
                .limit(limit)
                .offset(offset),
        ]);

        return {
            data: logs.map((row) => ({
                ...row,
                changes: sanitizeAuditChanges(row.entityType, row.changes) as Record<string, unknown> | null,
            })),
            pagination: {
                page,
                limit,
                total: count,
                totalPages: Math.ceil(count / limit),
            },
        };
    },

    /**
     * Get audit history for a specific entity
     */
    async getEntityHistory(entityType: string, entityId: string) {
        const rows = await db
            .select({
                id: auditLog.id,
                userId: auditLog.userId,
                userEmail: auditLog.userEmail,
                userName: users.name,
                action: auditLog.action,
                changes: auditLog.changes,
                ipAddress: auditLog.ipAddress,
                createdAt: auditLog.createdAt,
            })
            .from(auditLog)
            .leftJoin(users, eq(auditLog.userId, users.id))
            .where(
                and(
                    eq(auditLog.entityType, entityType),
                    eq(auditLog.entityId, entityId)
                )
            )
            .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
            .limit(200);
        return rows.map((row) => ({
            ...row,
            changes: sanitizeAuditChanges(entityType, row.changes) as Record<string, unknown> | null,
        }));
    },
};

export default auditLogService;
