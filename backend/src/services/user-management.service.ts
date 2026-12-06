import { db } from '../config/database';
import { users, unitKerja, sessions, accounts, suratKeluar } from '../db/schema';
import { eq, or, and, desc, sql } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { hashCredentialPassword } from '../config/password-hashing.js';
import { newPasswordProblem } from '../config/password-policy.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import { ROLE_MANDATED_UNIT_KERJA } from '../utils/resolve-unit-kerja.js';
import {
    ConflictError,
    ForbiddenError,
    ValidationError,
} from '../utils/errors.js';
import { lockAuthorizationMandatesExclusive } from '../utils/authorization-mandate-lock.js';
import { ASSIGNABLE_ROLES, KNOWN_ROLES } from '../config/permissions.js';
import { pastikanBelumBerubah } from '../utils/versi-rekaman.js';
import { memuatTeks } from '../utils/cari-teks.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';
import { rowsOf } from './rangkaian/sql-rows.js';

export interface UserFilters {
    search?: string;
    role?: string;
    unitKerjaId?: string;
    isActive?: boolean;
    page?: number;
    limit?: number;
}

export interface UpdateUserData {
    role?: string;
    unitKerjaId?: string | null;
    isActive?: boolean;
    jabatan?: string | null;
    nip?: string | null;
    /** Sent only by the approval dialog after the owner of the email was confirmed. */
    ownerConfirmed?: boolean;
    /** updatedAt the edit form loaded; a change by someone else since then is refused (409). */
    expectedUpdatedAt?: Date;
}

export const PENDING_APPROVAL_CONFIRMATION_MESSAGE =
    'Setujui akun ini melalui Setujui akses setelah memastikan langsung kepada pemilik emailnya.';

export interface CreateUserData {
    email: string;
    name: string;
    role: string;
    unitKerjaId?: string | null;
    jabatan?: string | null;
    nip?: string | null;
    password?: string;
}

// Valid roles
export const VALID_ROLES = KNOWN_ROLES;
export type Role = typeof VALID_ROLES[number];

export const SELF_PASSWORD_RESET_MESSAGE =
    'Gunakan Ubah Kata Sandi di halaman Pengaturan untuk akun Anda sendiri.';

export function normalizeUserUnitAssignment(
    role: Role,
    unitKerjaId: string | null | undefined,
    explicitUnit: boolean,
): string | null {
    // A super administrator is deliberately cross-unit. Persisting a nominal
    // unit would disagree with the runtime resolver and mislead administrators.
    if (role === 'super_admin') return null;
    if (role === 'admin_unit' && !unitKerjaId?.trim()) {
        throw new ValidationError('Unit kerja wajib untuk admin unit.');
    }

    const mandatedUnit = ROLE_MANDATED_UNIT_KERJA[role];
    if (typeof mandatedUnit !== 'string') return unitKerjaId?.trim() || null;

    const normalized = unitKerjaId?.trim() || null;
    if (explicitUnit && normalized !== mandatedUnit) {
        throw new ValidationError('Peran ini memakai unit kerja yang sudah ditetapkan dan tidak dapat diganti.');
    }

    return mandatedUnit;
}

type UserManagementTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function requireActiveSuperAdminActor(
    tx: UserManagementTransaction,
    auditContext: CriticalAuditContext | undefined,
) {
    if (!auditContext?.userId) {
        throw new ForbiddenError('Konteks administrator wajib untuk perubahan pengguna.');
    }

    // Reload after the exclusive mandate gate is held. A request which passed
    // middleware before its actor was demoted/deactivated must not retain stale
    // super-admin authority inside this transaction.
    const [actor] = await tx
        .select()
        .from(users)
        .where(eq(users.id, auditContext.userId))
        .limit(1)
        .for('update');

    if (!actor || actor.isActive !== true || actor.role !== 'super_admin') {
        throw new ForbiddenError('Aktor bukan super admin aktif. Muat ulang sesi Anda.');
    }

    return actor;
}

function selectUserById(executor: Pick<typeof db, 'select'>, userId: string) {
    return executor
        .select({
            id: users.id,
            email: users.email,
            name: users.name,
            image: users.image,
            role: users.role,
            unitKerjaId: users.unitKerjaId,
            unitKerjaName: unitKerja.name,
            jabatan: users.jabatan,
            nip: users.nip,
            isActive: users.isActive,
            emailVerified: users.emailVerified,
            createdAt: users.createdAt,
            updatedAt: users.updatedAt,
        })
        .from(users)
        .leftJoin(unitKerja, eq(users.unitKerjaId, unitKerja.id))
        .where(eq(users.id, userId))
        .limit(1);
}

async function validateCreatePrerequisites(
    tx: UserManagementTransaction,
    normalizedEmail: string,
    normalizedUnitKerjaId: string | null,
    auditContext: CriticalAuditContext,
) {
    await lockAuthorizationMandatesExclusive(tx);
    await requireActiveSuperAdminActor(tx, auditContext);

    const [existingUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${normalizedEmail}`)
        .limit(1);
    if (existingUser) throw new ValidationError('Email sudah terdaftar');

    if (normalizedUnitKerjaId) {
        const [unit] = await tx
            .select({ id: unitKerja.id })
            .from(unitKerja)
            .where(eq(unitKerja.id, normalizedUnitKerjaId))
            .limit(1);
        if (!unit) throw new ValidationError('Unit kerja tidak dikenali.');
    }
}

async function persistCreatedUser(
    data: CreateUserData,
    normalizedEmail: string,
    normalizedUnitKerjaId: string | null,
    passwordHash: string | undefined,
    auditContext: CriticalAuditContext,
) {
    try {
        return await db.transaction(async (tx) => {
            // Check authority, unit and duplicate email inside the write
            // transaction. This closes actor deactivation and unit deletion races.
            await validateCreatePrerequisites(
                tx,
                normalizedEmail,
                normalizedUnitKerjaId,
                auditContext,
            );

            const [newUser] = await tx
                .insert(users)
                .values({
                    email: normalizedEmail,
                    name: data.name,
                    role: data.role,
                    unitKerjaId: normalizedUnitKerjaId,
                    jabatan: data.jabatan || null,
                    nip: data.nip || null,
                    isActive: true,
                    emailVerified: Boolean(passwordHash),
                    identityProvider: 'better_auth',
                })
                .returning();

            if (!newUser) throw new Error('Failed to create user');

            if (passwordHash) {
                await tx.insert(accounts).values({
                    userId: newUser.id,
                    issuer: 'local:credential',
                    accountId: newUser.id,
                    providerId: 'credential',
                    password: passwordHash,
                });
            }

            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'create',
                entityType: 'user',
                entityId: newUser.id,
                changes: {
                    after: {
                        email: newUser.email,
                        name: newUser.name,
                        role: newUser.role,
                        unitKerjaId: newUser.unitKerjaId,
                        isActive: newUser.isActive,
                        identityProvider: 'better_auth',
                    },
                },
            }, tx);

            const [profile] = await selectUserById(tx, newUser.id);
            return profile || newUser;
        });
    } catch (error) {
        if (hasPostgresErrorCode(error, '23505')) {
            throw new ConflictError('Email sudah terdaftar.');
        }
        throw error;
    }
}

export const userManagementService = {
    /**
     * Create a new user (by Super Admin)
     */
    async createUser(data: CreateUserData, auditContext: CriticalAuditContext) {
        const normalizedEmail = data.email.trim().toLowerCase();
        // Validate role
        if (!(ASSIGNABLE_ROLES as readonly string[]).includes(data.role)) {
            throw new ValidationError('Peran tidak dikenali.');
        }
        const normalizedUnitKerjaId = normalizeUserUnitAssignment(
            data.role as Role,
            data.unitKerjaId,
            Object.prototype.hasOwnProperty.call(data, 'unitKerjaId'),
        );
        // Better Auth receives its own scrypt hash, and an optional credential
        // account is stored in the same transaction as the domain user and
        // critical audit record.
        const passwordHash = data.password ? await hashPassword(data.password) : undefined;
        return persistCreatedUser(
            data,
            normalizedEmail,
            normalizedUnitKerjaId,
            passwordHash,
            auditContext,
        );
    },

    /**
     * List users with filters and pagination
     */
    async listUsers(filters: UserFilters = {}) {
        const { search, role, unitKerjaId, isActive, page = 1, limit = 20 } = filters;
        const offset = (page - 1) * limit;

        // Build where conditions
        const conditions = [];

        if (search) {
            conditions.push(
                or(
                    memuatTeks(users.name, search),
                    memuatTeks(users.email, search),
                ),
            );
        }

        if (role) {
            conditions.push(eq(users.role, role));
        }

        if (unitKerjaId) {
            conditions.push(eq(users.unitKerjaId, unitKerjaId));
        }

        if (isActive !== undefined) {
            conditions.push(eq(users.isActive, isActive));
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        // Get total count and user page concurrently
        const [[{ count }], userList] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)` })
                .from(users)
                .where(whereClause),
            db
                .select({
                    id: users.id,
                    email: users.email,
                    name: users.name,
                    image: users.image,
                    role: users.role,
                    unitKerjaId: users.unitKerjaId,
                    unitKerjaName: unitKerja.name,
                    jabatan: users.jabatan,
                    nip: users.nip,
                    isActive: users.isActive,
                    createdAt: users.createdAt,
                    updatedAt: users.updatedAt,
                })
                .from(users)
                .leftJoin(unitKerja, eq(users.unitKerjaId, unitKerja.id))
                .where(whereClause)
                .orderBy(desc(users.createdAt))
                .limit(limit)
                .offset(offset),
        ]);

        return {
            data: userList,
            pagination: {
                page,
                limit,
                total: Number(count),
                totalPages: Math.ceil(Number(count) / limit),
            },
        };
    },

    /**
     * Get single user by ID
     */
    async getUserById(userId: string) {
        const [user] = await selectUserById(db, userId);

        return user || null;
    },

    /**
     * Update user (role, unitKerja, isActive)
     */
    async updateUser(
        userId: string,
        data: UpdateUserData,
        auditContext: CriticalAuditContext,
    ) {
        // Validate role if provided
        if (data.role !== undefined && !(ASSIGNABLE_ROLES as readonly string[]).includes(data.role)) {
            throw new ValidationError('Peran tidak dikenali.');
        }

        const updateData: any = {
            updatedAt: new Date(),
        };

        if (data.role !== undefined) updateData.role = data.role;
        if (data.isActive !== undefined) updateData.isActive = data.isActive;
        if (data.jabatan !== undefined) updateData.jabatan = data.jabatan;
        if (data.nip !== undefined) updateData.nip = data.nip;

        return db.transaction(async (tx) => {
        // Serialize every privileged user mutation with approval's shared gate,
        // then re-authorize the actor before locking the target. This gives role
        // revocation a transactionally observable boundary for in-flight calls.
        await lockAuthorizationMandatesExclusive(tx);
        const actor = await requireActiveSuperAdminActor(tx, auditContext);

        const existingUser = actor.id === userId
            ? actor
            : (await tx
                .select()
                .from(users)
                .where(eq(users.id, userId))
                .limit(1)
                .for('update'))[0];
        if (!existingUser) return null;
        // The row is locked: a change by another administrator since the form
        // was opened is not overwritten.
        pastikanBelumBerubah(existingUser.updatedAt, data.expectedUpdatedAt);

        // Approving a pending identity is an explicit mandate decision. Never
        // infer the role from a supplied unit or reuse a legacy pending unit.
        if (existingUser.role === 'user') {
            if (data.role === undefined && data.unitKerjaId?.trim()) {
                throw new ValidationError('Pilih peran untuk menyetujui akses pengguna.');
            }
            if (data.role === 'admin_unit' && !data.unitKerjaId?.trim()) {
                throw new ValidationError('Unit kerja wajib dipilih saat menyetujui Admin Unit.');
            }
            // Anyone can sign up with a Google account; granting a role is an
            // approval and needs the confirmation the approval dialog asks for.
            if (data.role !== undefined && data.role !== 'user' && data.ownerConfirmed !== true) {
                throw new ValidationError(PENDING_APPROVAL_CONFIRMATION_MESSAGE);
            }
        }
        const approvesPendingAccount = existingUser.role === 'user'
            && data.role !== undefined && data.role !== 'user';

        if (auditContext?.userId === userId) {
            if (data.isActive === false && existingUser.isActive) {
                throw new ValidationError('Anda tidak dapat menonaktifkan akun sendiri.');
            }
            if (data.role !== undefined && data.role !== existingUser.role) {
                throw new ValidationError('Anda tidak dapat mengubah peran akun sendiri.');
            }
        }

        const removesActiveSuperAdmin = existingUser.role === 'super_admin'
            && existingUser.isActive
            && (
                (data.role !== undefined && data.role !== 'super_admin')
                || data.isActive === false
            );

        if (removesActiveSuperAdmin) {
            const [{ count }] = await tx
                .select({ count: sql<number>`count(*)` })
                .from(users)
                .where(and(eq(users.role, 'super_admin'), eq(users.isActive, true)));

            if (Number(count) <= 1) {
                throw new ConflictError('Minimal satu super admin aktif harus tetap tersedia.');
            }
        }

        const nextRole = (data.role ?? existingUser.role) as Role;
        const nextUnitKerjaId = normalizeUserUnitAssignment(
            nextRole,
            data.unitKerjaId !== undefined ? data.unitKerjaId : existingUser.unitKerjaId,
            data.unitKerjaId !== undefined,
        );

        const roleChanged = data.role !== undefined && data.role !== existingUser.role;
        const unitChanged = nextUnitKerjaId !== existingUser.unitKerjaId;
        const activeStateChanged = data.isActive !== undefined
            && data.isActive !== existingUser.isActive;
        const changesApprovalMandate = roleChanged
            || unitChanged
            || (data.isActive === false && existingUser.isActive);

        if (changesApprovalMandate) {
            const [pendingApproval] = await tx
                .select({
                    id: suratKeluar.id,
                    nomorSurat: suratKeluar.nomorSurat,
                })
                .from(suratKeluar)
                .where(and(
                    eq(suratKeluar.currentApproverId, userId),
                    eq(suratKeluar.approvalStatus, 'pending'),
                    sql`${suratKeluar.isDeleted} IS NOT TRUE`,
                ))
                .limit(1)
                .for('update');

            if (pendingApproval) {
                const reference = pendingApproval.nomorSurat
                    ? ` (${pendingApproval.nomorSurat})`
                    : '';
                throw new ConflictError(
                    `Pengguna masih menjadi penyetuju aktif untuk surat pending${reference}. `
                    + 'Selesaikan atau teruskan persetujuan terlebih dahulu.',
                );
            }
        }

        if (data.unitKerjaId !== undefined || nextUnitKerjaId !== existingUser.unitKerjaId) {
            updateData.unitKerjaId = nextUnitKerjaId;
        }

        if (nextUnitKerjaId && nextUnitKerjaId !== existingUser.unitKerjaId) {
            const [unit] = await tx
                .select({ id: unitKerja.id })
                .from(unitKerja)
                .where(eq(unitKerja.id, nextUnitKerjaId))
                .limit(1);
            if (!unit) throw new ValidationError('Unit kerja tidak dikenali.');
        }

        const [updatedUser] = await tx
            .update(users)
            .set(updateData)
            .where(eq(users.id, userId))
            .returning();

        if (!updatedUser) {
            return null;
        }

        if (roleChanged || unitChanged || activeStateChanged) {
            await tx.delete(sessions).where(eq(sessions.userId, userId));
        }

        if (
            existingUser.role !== 'user'
            && typeof tx?.execute === 'function'
            && (roleChanged || unitChanged || (existingUser.isActive && !updatedUser.isActive))
        ) {
            const now = new Date();
            const reason = 'Mandat peran, unit kerja, atau status aktif pengguna berubah.';
            const revokedGrants = rowsOf<{ id: string; previous_status: string; next_status: string }>(
                await tx.execute(sql`
                    WITH target_grants AS (
                        SELECT id, status AS previous_status
                          FROM record_access_grants
                         WHERE target_user_id = ${userId}
                           AND status IN ('approved', 'pending')
                         FOR UPDATE
                    ),
                    updated AS (
                        UPDATE record_access_grants g
                           SET status = CASE WHEN t.previous_status = 'approved' THEN 'revoked' ELSE 'denied' END,
                               revoked_at = CASE WHEN t.previous_status = 'approved' THEN ${now} ELSE g.revoked_at END,
                               decided_by = CASE WHEN t.previous_status = 'pending' THEN ${actor.id} ELSE g.decided_by END,
                               decided_at = CASE WHEN t.previous_status = 'pending' THEN ${now} ELSE g.decided_at END,
                               decision_reason = ${reason},
                               updated_at = ${now}
                          FROM target_grants t
                         WHERE g.id = t.id
                         RETURNING g.id, t.previous_status, g.status AS next_status
                    )
                    SELECT id, previous_status, next_status FROM updated
                `),
            );
            for (const grant of revokedGrants) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'status_change',
                    entityType: 'record_access_grant',
                    entityId: grant.id,
                    changes: {
                        before: { status: grant.previous_status },
                        after: { status: grant.next_status },
                        reason,
                    },
                }, tx);
            }
        }

        await auditLogService.logActionOrThrow({
            ...auditContext,
            action: 'update',
            entityType: 'user',
            entityId: userId,
            changes: {
                before: {
                    role: existingUser.role,
                    unitKerjaId: existingUser.unitKerjaId,
                    isActive: existingUser.isActive,
                    jabatan: existingUser.jabatan,
                    nip: existingUser.nip,
                },
                after: {
                    role: updatedUser.role,
                    unitKerjaId: updatedUser.unitKerjaId,
                    isActive: updatedUser.isActive,
                    jabatan: updatedUser.jabatan,
                    nip: updatedUser.nip,
                },
                fields: Object.keys(data).filter(field => field !== 'ownerConfirmed'),
                ...(approvesPendingAccount ? { pemilikEmailDikonfirmasi: true } : {}),
            },
        }, tx);

        const [profile] = await selectUserById(tx, userId);
        return profile || updatedUser;
        });
    },

    /**
     * Deactivate user (soft delete)
     */
    async deactivateUser(userId: string, auditContext: CriticalAuditContext) {
        return this.updateUser(userId, { isActive: false }, auditContext);
    },

    /**
     * Set a new email+password credential for another user (by Super Admin).
     * This is the only recovery path: production sends no reset email.
     */
    async resetPassword(userId: string, newPassword: string, auditContext: CriticalAuditContext) {
        // Better Auth's configured hasher, so normal sign-in verifies the
        // result. Hash before taking the mandate gate; scrypt is slow.
        const passwordHash = await hashCredentialPassword(newPassword);

        return db.transaction(async (tx) => {
            await lockAuthorizationMandatesExclusive(tx);
            const actor = await requireActiveSuperAdminActor(tx, auditContext);

            const [target] = await tx
                .select({ id: users.id, role: users.role, isActive: users.isActive, email: users.email, name: users.name })
                .from(users)
                .where(eq(users.id, userId))
                .limit(1)
                .for('update');
            if (!target) return null;

            // Same rules as the request validation, now with the account's
            // own email and name.
            const passwordProblem = newPasswordProblem(newPassword, target);
            if (passwordProblem) throw new ValidationError(passwordProblem);

            // The uuid lookup ignores case but accounts.account_id is text:
            // compare and write the stored id, never the id as requested.
            const targetId = target.id;

            // Changing one's own password must prove the current one.
            if (actor.id === targetId) {
                throw new ValidationError(SELF_PASSWORD_RESET_MESSAGE);
            }

            // A pending identity has no approved mandate yet; approval stays
            // the first decision. Inactive accounts are allowed: they cannot
            // sign in until reactivated, so resetting first means the
            // forgotten password is never valid again.
            if (target.role === 'user') {
                throw new ConflictError('Akun masih menunggu persetujuan. Setujui akses pengguna terlebih dahulu.');
            }

            // Better Auth looks the credential up by (user, 'credential',
            // account_id = user id), as createUser and migration 0015 write it.
            const credentialWhere = and(
                eq(accounts.userId, targetId),
                eq(accounts.providerId, 'credential'),
                eq(accounts.accountId, targetId),
            );
            const updatedCredentials = await tx
                .update(accounts)
                .set({ password: passwordHash, updatedAt: new Date() })
                .where(credentialWhere)
                .returning({ id: accounts.id });
            const credentialCreated = updatedCredentials.length === 0;
            if (credentialCreated) {
                // Google-only identity: add the same credential row createUser writes.
                await tx.insert(accounts).values({
                    userId: targetId,
                    issuer: 'local:credential',
                    accountId: targetId,
                    providerId: 'credential',
                    password: passwordHash,
                });
            }

            const revokedSessions = await tx
                .delete(sessions)
                .where(eq(sessions.userId, targetId))
                .returning({ id: sessions.id });

            // Never record the password or its hash.
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'user',
                entityId: targetId,
                changes: {
                    fields: ['password'],
                    after: {
                        password: 'diatur ulang',
                        credentialAccount: credentialCreated ? 'dibuat' : 'diperbarui',
                        revokedSessions: revokedSessions.length,
                    },
                },
            }, tx);

            return {
                userId: targetId,
                credentialCreated,
                revokedSessions: revokedSessions.length,
            };
        });
    },

    /**
     * Get available roles
     */
    getRoles() {
        return ASSIGNABLE_ROLES.map(role => ({
            value: role,
            label: this.getRoleLabel(role),
        }));
    },

    /**
     * Get human-readable role label
     */
    getRoleLabel(role: string): string {
        const labels: Record<string, string> = {
            'super_admin': 'Super Admin',
            'admin_unit': 'Admin Unit Kerja',
            'admin_dirjen': 'Admin Dirjen PTPP',
            'admin_sesditjen': 'Admin Sesditjen',
            'staff': 'Staff',
            'auditor': 'Auditor (Unit Terbatas)',
            'user': 'User',
        };
        return labels[role] || role;
    },

    /**
     * List all unit kerja for dropdown
     */
    async listUnitKerja() {
        return db
            .select({
                id: unitKerja.id,
                name: unitKerja.name,
            })
            .from(unitKerja)
            .orderBy(unitKerja.name);
    },
};

export default userManagementService;
