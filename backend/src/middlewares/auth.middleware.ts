import { Request, Response, NextFunction } from 'express';
import { createLogger } from '../utils/logger';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';
import { resolveEffectiveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import type { Role } from '../config/permissions.js';
import { forwardSessionCookies, verifyRequestIdentity } from '../services/request-identity.service.js';
import {
    archiveAccessProvisioningIssue,
    findProvisionedIdentityUser,
} from '../services/identity-user.service.js';

const log = createLogger('AuthMiddleware');

export interface AuthRequest extends Request {
    user?: {
        id: string;
        email: string;
        name: string | null;
        role: string;
        unitKerjaId: string | null;
    };
}

export async function authMiddleware(
    req: AuthRequest,
    res: Response,
    next: NextFunction
) {
    try {
        const identity = await verifyRequestIdentity(req);
        forwardSessionCookies(req, res);

        if (!identity) {
            return res.status(401).json({ error: 'Unauthorized: No valid session' });
        }

        const user = identity.fromLiveDatabase && typeof identity.email === 'string'
            ? {
                id: identity.subject,
                email: identity.email,
                name: identity.name ?? null,
                role: identity.role,
                unitKerjaId: identity.unitKerjaId,
                isActive: identity.isActive,
            }
            : await findProvisionedIdentityUser(identity);

        if (!user) {
            return res.status(401).json({ error: 'Unauthorized: User not found' });
        }

        // Deactivating a user does not revoke their Better Auth session, so a
        // soft-deleted account stays authenticated until expiry unless blocked here.
        const { isActive, ...authUser } = user;
        if (isActive === false) {
            return res.status(403).json({
                error: 'Forbidden',
                message: 'Akun Anda telah dinonaktifkan. Hubungi administrator.',
            });
        }

        // New social-login accounts intentionally start with the `user` role while
        // an administrator assigns an organisational role. Authentication alone is
        // not authorisation: fail closed here so a forgotten route-level permission
        // cannot expose records to an unprovisioned account.
        const provisioningIssue = archiveAccessProvisioningIssue(authUser);
        if (provisioningIssue === 'role') {
            return res.status(403).json({
                error: 'Access pending',
                message: 'Akun belum memiliki peran kearsipan. Hubungi administrator.',
            });
        }

        // Staff queries are scoped with unitKerjaId. Letting an unassigned staff
        // account continue would turn a missing filter into an all-unit query in a
        // number of services, so incomplete provisioning must also fail closed.
        if (provisioningIssue === 'unit') {
            return res.status(403).json({
                error: 'Unit kerja required',
                message: 'Akun belum memiliki mandat unit kerja. Hubungi administrator.',
            });
        }

        req.user = {
            ...authUser,
            unitKerjaId: resolveEffectiveUnitKerjaId(
                authUser.role as Role,
                authUser.unitKerjaId,
            ),
        };
        next();
    } catch (error) {
        log.error({ err: error }, 'Auth middleware error');
        if (publicErrorStatus(error) === 503) {
            return res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
        }
        res.status(500).json({
            error: 'Internal server error',
            message: 'Terjadi kesalahan pada server.',
        });
    }
}
