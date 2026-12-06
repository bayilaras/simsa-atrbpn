import { and, desc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import { db } from '../config/database';
import { recordAccessGrants, users } from '../db/schema';
import {
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ValidationError,
} from '../utils/errors';
import type { RequestRecordAccessInput } from '../validators/record-access-grant.schemas';
import { denganRetryDeadlock } from '../utils/deadlock-retry.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';
import { lockAuthorizationMandatesShared } from '../utils/authorization-mandate-lock.js';
import { isReadOnlyRole, type Role } from '../config/permissions.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import {
    normalizeSecurityClassification,
    recordAccessService,
    requiresExplicitAccessGrant,
    type RecordEntityType,
    type RecordUser,
} from './record-access.service';
import { isGrantEligible } from './rangkaian/grant-eligibility.js';
import { rowsOf } from './rangkaian/sql-rows.js';

const MAX_GRANT_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_GRANT_DURATION_MS = 15 * 60 * 1000;

function isPostgresUniqueViolation(error: unknown): boolean {
    // Drizzle membungkus galat pg di `.cause`; periksa seluruh rantainya.
    return hasPostgresErrorCode(error, '23505');
}

async function withUniqueConflict<T>(operation: () => Promise<T>, message: string): Promise<T> {
    try {
        return await operation();
    } catch (error) {
        // The partial unique indexes are the final arbiter when two requests
        // race between the pre-check and insert/update.
        if (isPostgresUniqueViolation(error)) throw new ConflictError(message);
        throw error;
    }
}

async function expireStaleGrants(
    executor: any,
    auditContext?: CriticalAuditContext,
    options: { targetUserId?: string | null; systemAttribution?: boolean } = {},
): Promise<void> {
    const now = new Date();
    const conditions = [
        eq(recordAccessGrants.status, 'approved'),
        lte(recordAccessGrants.expiresAt, now),
    ];
    if (options.targetUserId) {
        conditions.push(eq(recordAccessGrants.targetUserId, options.targetUserId));
    }
    const expired = await executor
        .update(recordAccessGrants)
        .set({ status: 'expired', updatedAt: now })
        .where(and(...conditions))
        .returning();

    const effectiveAudit: CriticalAuditContext = options.systemAttribution || !auditContext
        ? { userId: undefined, userEmail: undefined, ipAddress: undefined }
        : auditContext;
    for (const grant of expired) {
        await auditLogService.logActionOrThrow({
            ...effectiveAudit,
            action: 'status_change',
            entityType: 'record_access_grant',
            entityId: grant.id,
            changes: {
                before: { status: 'approved' },
                after: { status: 'expired', expiredAt: now },
                reason: 'Masa berlaku akses berakhir otomatis.',
            },
        }, executor);
    }
}

function sanitizeApplicantGrant<T extends Record<string, any>>(grant: T, ownerUnitKerjaId?: string | null): Partial<T> {
    if (grant.status === 'approved') return grant;
    const sameUnit = Boolean(ownerUnitKerjaId && grant.unitKerjaId && ownerUnitKerjaId === grant.unitKerjaId);
    const {
        requiredClassification: _requiredClassification,
        entityId,
        unitKerjaId,
        ...rest
    } = grant;
    return {
        ...rest,
        entityId: sameUnit ? entityId : null,
        unitKerjaId: sameUnit ? unitKerjaId : null,
    } as unknown as Partial<T>;
}

async function assertActiveSuperAdmin(tx: any, actorId: string): Promise<void> {
    if (typeof tx?.execute === 'function') {
        await lockAuthorizationMandatesShared(tx);
    }
    const [actor] = await tx
        .select({ id: users.id, role: users.role, isActive: users.isActive })
        .from(users)
        .where(eq(users.id, actorId))
        .limit(1)
        .for('share');
    if (!actor || !actor.isActive || actor.role !== 'super_admin') {
        throw new ForbiddenError('Kewenangan Super Admin aktif diperlukan.');
    }
}

type GrantRequestMode = RequestRecordAccessInput['accessMode'];

/**
 * Bagian bersama `request()` dan `requestViaRangkaian()` (T6-4): tolak bila
 * masih ada permohonan pending/grant approved, sisipkan permohonan pending,
 * lalu audit di transaksi yang sama. Gerbang kewenangan tetap milik pemanggil.
 */
async function insertPendingGrant(
    tx: any,
    user: RecordUser & { id: string },
    ref: { type: RecordEntityType; id: string; unitKerjaId: string; classification: string },
    input: { purpose: string; accessMode: GrantRequestMode },
    auditContext?: CriticalAuditContext,
    extraChanges: Record<string, unknown> = {},
) {
    if (input.accessMode === 'manage' && isReadOnlyRole((user.role || 'user') as Role)) {
        throw new ForbiddenError('Peran hanya-baca tidak dapat meminta akses kelola.');
    }
    const [existing] = await tx
        .select({
            id: recordAccessGrants.id,
            status: recordAccessGrants.status,
            requiredClassification: recordAccessGrants.requiredClassification,
            unitKerjaId: recordAccessGrants.unitKerjaId,
        })
        .from(recordAccessGrants)
        .where(and(
            eq(recordAccessGrants.targetUserId, user.id),
            eq(recordAccessGrants.entityType, ref.type),
            eq(recordAccessGrants.entityId, ref.id),
            inArray(recordAccessGrants.status, ['pending', 'approved']),
        ))
        .limit(1);
    if (existing) {
        const staleState = (existing.requiredClassification && existing.requiredClassification !== ref.classification)
            || (existing.unitKerjaId && existing.unitKerjaId !== ref.unitKerjaId);
        if (!staleState) {
            throw new ConflictError(
                existing.status === 'approved'
                    ? 'Akses aktif untuk rekod ini masih berlaku.'
                    : 'Permohonan akses untuk rekod ini masih menunggu keputusan.',
            );
        }
        const now = new Date();
        const nextStatus = existing.status === 'approved' ? 'revoked' : 'denied';
        await tx
            .update(recordAccessGrants)
            .set(existing.status === 'approved'
                ? { status: 'revoked', revokedAt: now, revocationReason: 'Klasifikasi atau unit rekaman telah berubah.', updatedAt: now }
                : { status: 'denied', decidedAt: now, decisionReason: 'Klasifikasi atau unit rekaman telah berubah.', updatedAt: now })
            .where(eq(recordAccessGrants.id, existing.id))
            .returning();
        await auditLogService.logActionOrThrow({
            userId: undefined,
            userEmail: undefined,
            ipAddress: undefined,
            action: existing.status === 'approved' ? 'revoke_access' : 'deny_access',
            entityType: 'record_access_grant',
            entityId: existing.id,
            changes: {
                before: { status: existing.status },
                after: { status: nextStatus },
                reason: 'Klasifikasi atau unit rekaman telah berubah.',
            },
        }, tx);
    }

    const [created] = await tx
        .insert(recordAccessGrants)
        .values({
            requesterId: user.id,
            targetUserId: user.id,
            entityType: ref.type,
            entityId: ref.id,
            unitKerjaId: ref.unitKerjaId,
            requiredClassification: ref.classification,
            purpose: input.purpose.trim(),
            accessMode: input.accessMode,
            status: 'pending',
        })
        .returning();
    if (!created) throw new ConflictError('Permohonan akses gagal dibuat.');
    if (auditContext) {
        await auditLogService.logActionOrThrow({
            ...auditContext,
            action: 'request_access',
            entityType: 'record_access_grant',
            entityId: created.id,
            changes: {
                entityType: created.entityType,
                entityId: created.entityId,
                unitKerjaId: created.unitKerjaId,
                requiredClassification: created.requiredClassification,
                purpose: created.purpose,
                accessMode: created.accessMode,
                ...extraChanges,
            },
        }, tx);
    }
    return created;
}

export function validateGrantExpiry(value: string | Date, now = new Date()): Date {
    const expiresAt = value instanceof Date ? value : new Date(value);
    const duration = expiresAt.getTime() - now.getTime();
    if (!Number.isFinite(expiresAt.getTime())) {
        throw new ValidationError('Waktu kedaluwarsa tidak valid.');
    }
    if (duration < MIN_GRANT_DURATION_MS) {
        throw new ValidationError('Akses harus berlaku setidaknya 15 menit.');
    }
    if (duration > MAX_GRANT_DURATION_MS) {
        throw new ValidationError('Akses tidak boleh diberikan lebih dari 30 hari.');
    }
    return expiresAt;
}

export const recordAccessGrantService = {
    async request(
        user: RecordUser,
        input: RequestRecordAccessInput,
        auditContext?: CriticalAuditContext,
    ) {
        if (!user.id) throw new ForbiddenError();

        const target = await recordAccessService.inspect(
            user,
            input.entityType,
            input.entityId,
        );
        if (!target.exists || !target.requestable || !target.unitKerjaId) {
            throw new NotFoundError('Rekod');
        }

        const classification = normalizeSecurityClassification(target.classification);
        if (!requiresExplicitAccessGrant(classification)) {
            throw new ConflictError('Rekod ini tidak memerlukan persetujuan akses khusus.');
        }

        return withUniqueConflict(() => denganRetryDeadlock(() => db.transaction(async (tx) => {
            await expireStaleGrants(tx, auditContext, { targetUserId: user.id! });
            const created = await insertPendingGrant(tx, { ...user, id: user.id! }, {
                type: input.entityType,
                id: input.entityId,
                unitKerjaId: target.unitKerjaId!,
                classification,
            }, input, auditContext);
            return sanitizeApplicantGrant(created, user.unitKerjaId);
        })), 'Permohonan aktif untuk rekod ini sudah ada. Muat ulang data.');
    },

    /**
     * Ajukan grant untuk node tersamar dalam rangkaian (§4.11). `inspect()` tidak
     * dipakai karena mensyaratkan unit pemilik; gerbangnya `isGrantEligible`, sama
     * persis dengan re-check persetujuan. Anggota yang tidak ada, surat terhapus,
     * atau di luar jangkauan sama-sama 404 agar keberadaannya tidak bocor.
     */
    async requestViaRangkaian(
        user: RecordUser,
        anggotaId: string,
        input: { purpose: string; accessMode: 'view' | 'download' },
        auditContext?: CriticalAuditContext,
        outerTx?: any,
    ) {
        if (!user.id) throw new ForbiddenError();
        const pemohon = { ...user, id: user.id };
        const run = async (tx: any) => {
            await expireStaleGrants(tx, auditContext, { targetUserId: user.id });
            const [ref] = rowsOf<{ type: 'surat_masuk' | 'surat_keluar'; id: string; unit_kerja_id: string | null; classification: string | null }>(
                await tx.execute(sql`
                    SELECT CASE WHEN a.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END AS type,
                           coalesce(a.surat_masuk_id, a.surat_keluar_id)::text AS id,
                           coalesce(sm.unit_kerja_id, sk.unit_kerja_id) AS unit_kerja_id,
                           CASE WHEN a.surat_masuk_id IS NOT NULL THEN sm.sifat_surat
                                ELSE coalesce(sk.klasifikasi_keamanan, 'terbatas') END AS classification
                      FROM rangkaian_anggota a
                      LEFT JOIN surat_masuk sm ON sm.id = a.surat_masuk_id
                      LEFT JOIN surat_keluar sk ON sk.id = a.surat_keluar_id
                     WHERE a.id = ${anggotaId}
                       AND coalesce(sm.is_deleted, sk.is_deleted) IS NOT TRUE`),
            );
            if (!ref?.unit_kerja_id || !(await isGrantEligible(tx, pemohon, { type: ref.type, id: ref.id, unitKerjaId: ref.unit_kerja_id }))) {
                throw new NotFoundError('Rekod');
            }
            const classification = normalizeSecurityClassification(ref.classification);
            if (!requiresExplicitAccessGrant(classification)) {
                throw new ConflictError('Rekod ini tidak memerlukan persetujuan akses khusus.');
            }
            return insertPendingGrant(tx, pemohon, {
                type: ref.type,
                id: ref.id,
                unitKerjaId: ref.unit_kerja_id,
                classification,
            }, input, auditContext, { via: 'rangkaian', anggotaId });
        };
        // G-RETRY: transaksi milik sendiri diulang pada 40P01/40001; 23505 dari
        // indeks unik parsial menjadi 409 SETELAH transaksinya dibuang.
        return outerTx
            ? run(outerTx)
            : withUniqueConflict(
                () => denganRetryDeadlock(() => db.transaction(run)),
                'Permohonan aktif untuk rekod ini sudah ada. Muat ulang data.',
            );
    },

    async listMine(
        userId: string,
        filters: { status?: string; page: number; limit: number },
        auditContext: CriticalAuditContext,
        userUnitKerjaId?: string | null,
    ) {
        const hasExecute = typeof (db as any).execute === 'function';
        let needsExpiry = !hasExecute;
        if (hasExecute) {
            const staleRows = rowsOf<{ id: string }>(await db.execute(sql`
                SELECT id FROM record_access_grants
                 WHERE target_user_id = ${userId}
                   AND status = 'approved'
                   AND expires_at <= now()
                 LIMIT 1
            `));
            needsExpiry = staleRows.length > 0;
        }
        if (needsExpiry) {
            await denganRetryDeadlock(() => db.transaction(async (tx) => {
                await expireStaleGrants(tx, auditContext, { targetUserId: userId });
            }));
        }
        const conditions = [eq(recordAccessGrants.targetUserId, userId)];
        if (filters.status) conditions.push(eq(recordAccessGrants.status, filters.status));
        const where = and(...conditions);
        const [[{ count }], data] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(recordAccessGrants)
                .where(where),
            db
                .select()
                .from(recordAccessGrants)
                .where(where)
                .orderBy(desc(recordAccessGrants.requestedAt))
                .limit(filters.limit)
                .offset((filters.page - 1) * filters.limit),
        ]);
        return {
            data: data.map((item: any) => sanitizeApplicantGrant(item, userUnitKerjaId)),
            pagination: {
                page: filters.page,
                limit: filters.limit,
                total: count,
                totalPages: Math.ceil(count / filters.limit),
            },
        };
    },

    async listForReview(
        filters: { status?: string; page: number; limit: number },
        auditContext: CriticalAuditContext,
    ) {
        const hasExecute = typeof (db as any).execute === 'function';
        let needsExpiry = !hasExecute;
        if (hasExecute) {
            const staleRows = rowsOf<{ id: string }>(await db.execute(sql`
                SELECT id FROM record_access_grants
                 WHERE status = 'approved'
                   AND expires_at <= now()
                 LIMIT 1
            `));
            needsExpiry = staleRows.length > 0;
        }
        if (needsExpiry) {
            await denganRetryDeadlock(() => db.transaction(async (tx) => {
                await expireStaleGrants(tx, auditContext, { systemAttribution: true });
            }));
        }
        const where = filters.status
            ? eq(recordAccessGrants.status, filters.status)
            : eq(recordAccessGrants.status, 'pending');
        const [[{ count }], data] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(recordAccessGrants)
                .where(where),
            db
                .select({
                    id: recordAccessGrants.id,
                    requesterId: recordAccessGrants.requesterId,
                    requesterEmail: users.email,
                    requesterName: users.name,
                    entityType: recordAccessGrants.entityType,
                    entityId: recordAccessGrants.entityId,
                    unitKerjaId: recordAccessGrants.unitKerjaId,
                    requiredClassification: recordAccessGrants.requiredClassification,
                    purpose: recordAccessGrants.purpose,
                    accessMode: recordAccessGrants.accessMode,
                    status: recordAccessGrants.status,
                    requestedAt: recordAccessGrants.requestedAt,
                    decidedBy: recordAccessGrants.decidedBy,
                    decidedAt: recordAccessGrants.decidedAt,
                    decisionReason: recordAccessGrants.decisionReason,
                    expiresAt: recordAccessGrants.expiresAt,
                    revokedAt: recordAccessGrants.revokedAt,
                })
                .from(recordAccessGrants)
                .innerJoin(users, eq(recordAccessGrants.targetUserId, users.id))
                .where(where)
                .orderBy(desc(recordAccessGrants.requestedAt))
                .limit(filters.limit)
                .offset((filters.page - 1) * filters.limit),
        ]);
        return {
            data,
            pagination: {
                page: filters.page,
                limit: filters.limit,
                total: count,
                totalPages: Math.ceil(count / filters.limit),
            },
        };
    },

    async approve(
        id: string,
        approverId: string,
        reason: string,
        expiry: string | Date,
        auditContext?: CriticalAuditContext,
    ) {
        const now = new Date();
        const expiresAt = validateGrantExpiry(expiry, now);
        return withUniqueConflict(() => denganRetryDeadlock(() => db.transaction(async (tx) => {
            await assertActiveSuperAdmin(tx, approverId);
            await expireStaleGrants(tx, auditContext, { systemAttribution: true });
            const [request] = await tx
                .select()
                .from(recordAccessGrants)
                .where(eq(recordAccessGrants.id, id))
                .limit(1)
                .for('update');
            if (!request) throw new NotFoundError('Permohonan akses');
            if (request.status !== 'pending') {
                throw new ConflictError('Permohonan akses sudah diproses.');
            }
            if (request.targetUserId === approverId || request.requesterId === approverId) {
                throw new ForbiddenError('Pemohon tidak boleh menyetujui aksesnya sendiri.');
            }

            const [targetUser] = await tx
                .select({
                    id: users.id,
                    role: users.role,
                    isActive: users.isActive,
                    unitKerjaId: users.unitKerjaId,
                })
                .from(users)
                .where(eq(users.id, request.targetUserId))
                .limit(1)
                .for('update');
            if (
                !targetUser?.isActive ||
                (request.accessMode === 'manage' && isReadOnlyRole((targetUser.role || 'user') as Role)) ||
                !(await isGrantEligible(tx, targetUser, {
                    type: request.entityType as RecordEntityType,
                    id: request.entityId,
                    unitKerjaId: request.unitKerjaId,
                }))
            ) {
                throw new ConflictError('Mandat unit atau status pengguna telah berubah.');
            }

            if (typeof recordAccessService.inspect === 'function') {
                const targetRecord = await recordAccessService.inspect(
                    { id: approverId, role: 'super_admin', unitKerjaId: null },
                    request.entityType as RecordEntityType,
                    request.entityId,
                    tx,
                );
                const currentClass = normalizeSecurityClassification(targetRecord.classification);
                if (
                    !targetRecord.exists
                    || !targetRecord.requestable
                    || targetRecord.unitKerjaId !== request.unitKerjaId
                    || currentClass !== request.requiredClassification
                ) {
                    throw new ConflictError('Status atau klasifikasi rekod sasaran telah berubah.');
                }
            }

            const [active] = await tx
                .select({ id: recordAccessGrants.id })
                .from(recordAccessGrants)
                .where(and(
                    eq(recordAccessGrants.targetUserId, request.targetUserId),
                    eq(recordAccessGrants.entityType, request.entityType),
                    eq(recordAccessGrants.entityId, request.entityId),
                    eq(recordAccessGrants.status, 'approved'),
                    ne(recordAccessGrants.id, request.id),
                ))
                .limit(1)
                .for('update');
            if (active) throw new ConflictError('Akses aktif untuk rekod ini sudah ada.');

            const [updated] = await tx
                .update(recordAccessGrants)
                .set({
                    status: 'approved',
                    decidedBy: approverId,
                    decidedAt: now,
                    decisionReason: reason.trim(),
                    expiresAt,
                    updatedAt: now,
                })
                .where(and(
                    eq(recordAccessGrants.id, id),
                    eq(recordAccessGrants.status, 'pending'),
                ))
                .returning();
            if (!updated) throw new ConflictError('Status permohonan berubah. Muat ulang data.');
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'approve_access',
                    entityType: 'record_access_grant',
                    entityId: updated.id,
                    changes: {
                        before: { status: request.status },
                        after: {
                            status: updated.status,
                            targetUserId: updated.targetUserId,
                            entityType: updated.entityType,
                            entityId: updated.entityId,
                            purpose: updated.purpose,
                            accessMode: updated.accessMode,
                            expiresAt: updated.expiresAt,
                            reason: updated.decisionReason,
                        },
                    },
                }, tx);
            }
            return updated;
        })), 'Akses aktif untuk rekod ini sudah ada. Muat ulang data.');
    },

    async deny(
        id: string,
        approverId: string,
        reason: string,
        auditContext?: CriticalAuditContext,
    ) {
        const now = new Date();
        return denganRetryDeadlock(() => db.transaction(async (tx) => {
        await assertActiveSuperAdmin(tx, approverId);
        const [existing] = await tx
            .select({
                id: recordAccessGrants.id,
                status: recordAccessGrants.status,
                targetUserId: recordAccessGrants.targetUserId,
                requesterId: recordAccessGrants.requesterId,
            })
            .from(recordAccessGrants)
            .where(eq(recordAccessGrants.id, id))
            .limit(1)
            .for('update');
        if (!existing) throw new NotFoundError('Permohonan akses');
        if (existing.targetUserId === approverId || existing.requesterId === approverId) {
            throw new ForbiddenError('Pemohon tidak boleh menolak permohonannya sendiri.');
        }
        if (existing.status !== 'pending') {
            throw new ConflictError('Permohonan tidak dapat ditolak atau sudah diproses.');
        }
        const [updated] = await tx
            .update(recordAccessGrants)
            .set({
                status: 'denied',
                decidedBy: approverId,
                decidedAt: now,
                decisionReason: reason.trim(),
                updatedAt: now,
            })
            .where(and(
                eq(recordAccessGrants.id, id),
                eq(recordAccessGrants.status, 'pending'),
            ))
            .returning();
        if (!updated) throw new ConflictError('Permohonan tidak dapat ditolak atau sudah diproses.');
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'deny_access',
                entityType: 'record_access_grant',
                entityId: updated.id,
                changes: {
                    before: { status: 'pending' },
                    after: {
                        status: updated.status,
                        targetUserId: updated.targetUserId,
                        entityType: updated.entityType,
                        entityId: updated.entityId,
                        reason: updated.decisionReason,
                    },
                },
            }, tx);
        }
        return updated;
        }));
    },

    async revoke(
        id: string,
        actorId: string,
        reason: string,
        auditContext?: CriticalAuditContext,
    ) {
        const now = new Date();
        return denganRetryDeadlock(() => db.transaction(async (tx) => {
        await assertActiveSuperAdmin(tx, actorId);
        const [existing] = await tx
            .select({ id: recordAccessGrants.id, status: recordAccessGrants.status })
            .from(recordAccessGrants)
            .where(eq(recordAccessGrants.id, id))
            .limit(1)
            .for('update');
        if (!existing) throw new NotFoundError('Permohonan akses');
        if (existing.status !== 'approved') {
            throw new ConflictError('Akses tidak aktif atau sudah dicabut.');
        }
        const [updated] = await tx
            .update(recordAccessGrants)
            .set({
                status: 'revoked',
                revokedBy: actorId,
                revokedAt: now,
                revocationReason: reason.trim(),
                updatedAt: now,
            })
            .where(and(
                eq(recordAccessGrants.id, id),
                eq(recordAccessGrants.status, 'approved'),
            ))
            .returning();
        if (!updated) throw new ConflictError('Akses tidak aktif atau sudah dicabut.');
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'revoke_access',
                entityType: 'record_access_grant',
                entityId: updated.id,
                changes: {
                    before: { status: 'approved' },
                    after: {
                        status: updated.status,
                        targetUserId: updated.targetUserId,
                        entityType: updated.entityType,
                        entityId: updated.entityId,
                        reason: updated.revocationReason,
                    },
                },
            }, tx);
        }
        return updated;
        }));
    },
};

export default recordAccessGrantService;
