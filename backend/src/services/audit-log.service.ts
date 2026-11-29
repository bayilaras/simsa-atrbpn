import { db } from '../config/database';
import { auditLog, users } from '../db/schema';
import { eq, and, desc, sql, gte, lt, lte, ilike, or, exists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { createLogger } from '../utils/logger';

const log = createLogger('AuditLogService');

export interface LogActionData {
    userId?: string;
    userEmail?: string;
    action: 'create' | 'update' | 'delete' | 'cancel' | 'archive' | 'restore' | 'status_change' | 'distribute' | 'receive_distribution' | 'process_distribution' | 'reject_distribution' | 'view' | 'download' | 'verify_integrity' | 'hold' | 'release_hold' | 'request_access' | 'approve_access' | 'deny_access' | 'revoke_access' | 'merge' | 'link' | 'view_via_rangkaian' | 'export' | 'sign_in' | 'sign_in_failed' | 'sign_out' | 'change_password';
    entityType: 'surat_masuk' | 'surat_keluar' | 'arsip' | 'arsip_rule_assignment' | 'user' | 'unit_kerja' | 'surat_template' | 'user_preferences' | 'storage_location' | 'archive_lending' | 'surat_distribution' | 'autentikasi' | 'layanan_arsip' | 'dosir' | 'penyusutan' | 'file_attachment' | 'arsip_elektronik' | 'tunjuk_silang' | 'record_access_grant' | 'regulatory_rule_set' | 'rangkaian_surat' | 'rangkaian_relasi' | 'audit_log';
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
        data: LogActionData,
        executor: AuditInsertExecutor = db,
    ): Promise<void> {
        try {
            await executor.insert(auditLog).values({
                userId: data.userId || null,
                userEmail: data.userEmail || null,
                action: data.action,
                entityType: data.entityType,
                entityId: data.entityId || null,
                changes: data.changes || null,
                ipAddress: data.ipAddress || null,
            });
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
            conditions.push(
                or(
                    ilike(auditLog.userEmail, `%${search}%`),
                    ilike(auditLog.action, `%${search}%`),
                    ilike(auditLog.entityType, `%${search}%`),
                    exists(db
                        .select({ id: searchUser.id })
                        .from(searchUser)
                        .where(and(eq(searchUser.id, auditLog.userId), ilike(searchUser.name, `%${search}%`)))),
                    ilike(sql`${auditLog.entityId}::text`, `${search}%`),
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

        // Get total count
        const [{ count }] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(auditLog)
            .where(whereClause);

        // Get logs with user info
        const logs = await db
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
            .offset(offset);

        return {
            data: logs,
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
        return db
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
            .orderBy(desc(auditLog.createdAt), desc(auditLog.id));
    },
};

export default auditLogService;
