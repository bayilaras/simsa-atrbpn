import { z } from 'zod';
import { ASSIGNABLE_ROLES, KNOWN_ROLES } from '../config/permissions.js';
import { newPasswordProblem } from '../config/password-policy.js';
import { BATAS_BARIS_HALAMAN, queryInteger } from '../validators/daftar-query.schemas.js';
import { updatedAtDimuatSchema } from '../validators/schemas.js';

// Valid roles
const roles = KNOWN_ROLES;

// A password a Super Admin sets must follow the rules for new passwords
// (config/password-policy.ts). The message never echoes the value.
function refuseWeakPassword(password: string, owner: { email?: string; name?: string }, ctx: z.RefinementCtx, path: string[]) {
    const problem = newPasswordProblem(password, owner);
    if (problem) ctx.addIssue({ code: 'custom', message: problem, path });
}

// Query params for listing users
export const listUsersSchema = z.object({
    search: z.string().max(200).optional(),
    role: z.enum(roles).optional(),
    unitKerjaId: z.string().max(50).optional(),
    isActive: z.enum(['true', 'false']).optional().transform(val => val === 'true' ? true : val === 'false' ? false : undefined),
    // NaN, zero and negative values used to reach LIMIT/OFFSET.
    page: queryInteger(1, 1_000_000).optional().default(1),
    limit: queryInteger(1, BATAS_BARIS_HALAMAN).optional().default(20),
});

// Update user body
export const updateUserSchema = z.object({
    role: z.enum(ASSIGNABLE_ROLES).optional(),
    unitKerjaId: z.string().nullable().optional(),
    isActive: z.boolean().optional(),
    jabatan: z.string().max(100).nullable().optional(),
    nip: z.string().max(30).nullable().optional(),
    // The approval dialog's "Saya sudah memastikan langsung kepada pemilik
    // email ini." Required to give a pending account a role.
    ownerConfirmed: z.boolean().optional(),
    // The updatedAt the edit form loaded (optimistic concurrency, optional).
    expectedUpdatedAt: updatedAtDimuatSchema,
});

// Params with userId. uuid() also accepts upper-case hex; Postgres returns
// ids in lower case, and the self checks and accounts.account_id (text)
// compare the string as written.
export const userIdParamSchema = z.object({
    userId: z.string().uuid().transform(value => value.toLowerCase()),
});

// Create user body
export const createUserSchema = z.object({
    email: z.string().email('Email tidak valid'),
    name: z.string().min(1, 'Nama wajib diisi').max(255),
    role: z.enum(ASSIGNABLE_ROLES),
    unitKerjaId: z.string().nullable().optional(),
    jabatan: z.string().max(100).nullable().optional(),
    nip: z.string().max(30).nullable().optional(),
    password: z.string().optional(),
}).refine(value => value.role !== 'admin_unit' || Boolean(value.unitKerjaId?.trim()), {
    message: 'Unit kerja wajib untuk admin unit.', path: ['unitKerjaId'],
}).superRefine((value, ctx) => {
    if (value.password !== undefined) refuseWeakPassword(value.password, value, ctx, ['password']);
});

// Super Admin password reset body. `newPassword` is exempt from the HTML
// input sanitizer, so the stored hash matches what the user will type. The
// service repeats the check against the target's email and name.
export const resetPasswordSchema = z.object({
    newPassword: z.string(),
}).superRefine((value, ctx) => refuseWeakPassword(value.newPassword, {}, ctx, ['newPassword']));

export type ListUsersQuery = z.infer<typeof listUsersSchema>;
export type UpdateUserBody = z.infer<typeof updateUserSchema>;
export type CreateUserBody = z.infer<typeof createUserSchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordSchema>;
