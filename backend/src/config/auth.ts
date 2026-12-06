import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthMiddleware, APIError, getAuthoritativeSessionFromCtx } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { db } from './database';
import { env } from './env';
import { createLogger } from '../utils/logger.js';
import { installBoundedGoogleOAuthFetch } from '../utils/bounded-oauth-fetch.js';

const authLog = createLogger('BetterAuth');
installBoundedGoogleOAuthFetch();
import { getTrustedOrigins, isTrustedOrigin } from './trusted-origins';
import { hashCredentialPassword, verifyCredentialPassword } from './password-hashing.js';
import { CREDENTIAL_PASSWORD_MAX_LENGTH, CREDENTIAL_PASSWORD_MIN_LENGTH, newPasswordProblem } from './password-policy.js';
import { buildGoogleOAuthConfig } from './google-oauth.js';
import { createRateLimiterStore, usesSharedRateLimits } from './rate-limits.js';
import { betterAuthIpOptions } from '../middlewares/better-auth-ip.middleware.js';
import * as schema from '../db/schema';
import { archiveAccessProvisioningIssue } from '../services/identity-user.service.js';
import { recordAuthEvent, rememberSigningOutUser } from '../services/auth-audit.service.js';
import { bersihkanFotoProfil } from '../utils/foto-profil.js';

const deployedRuntime = usesSharedRateLimits();
const googleConfig = buildGoogleOAuthConfig();

// OAuth is served through the public frontend origin in production. Falling
// back to the backend's Vercel hostname would move the state cookie to a
// different origin and make the Google callback fail, so production must be
// configured explicitly and fails closed when it is not.
function resolveBaseURL(): string {
    const configured = env.BETTER_AUTH_URL;
    if (deployedRuntime) {
        if (!configured || configured.includes('localhost')) {
            throw new Error('BETTER_AUTH_URL must be the public frontend origin in production.');
        }
        let authOrigin: string;
        let frontendOrigin: string;
        try {
            authOrigin = new URL(configured).origin;
            frontendOrigin = new URL(env.FRONTEND_URL).origin;
        } catch {
            throw new Error('BETTER_AUTH_URL and FRONTEND_URL must be valid absolute URLs.');
        }
        if (authOrigin !== frontendOrigin) {
            throw new Error('BETTER_AUTH_URL must match the public FRONTEND_URL origin in production.');
        }
        return authOrigin;
    }
    return (configured || 'http://localhost:3000').replace(/\/+$/, '');
}

type AuthHookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

// A refused Google sign-in returns to the login page, which explains the
// error code. The client also asks for this page (errorCallbackURL); this
// covers errors found before the requested page is known, e.g. an expired
// sign-in state.
function loginPageURL(): string | undefined {
    try {
        return new URL('/login', env.FRONTEND_URL).toString();
    } catch {
        return undefined;
    }
}

// This origin guard is an additional boundary around Better Auth's built-in
// state-cookie, PKCE and CSRF protections.
// A browser always sends Origin (or at least Referer) on a cross-site POST, so rejecting
// untrusted origins blocks login/sign-out CSRF, while origin-less traffic (OAuth redirects,
// server-to-server calls through the proxy) keeps working as before.
async function guardOrigin(ctx: AuthHookContext) {
    const request = ctx.request;
    if (!request) return;

    const method = request.method?.toUpperCase();
    const originHeader = request.headers.get('origin') || request.headers.get('referer');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method || '') && originHeader && !isTrustedOrigin(originHeader)) {
        authLog.warn({ event: 'auth_untrusted_origin_blocked' }, 'Blocked auth request from untrusted origin');
        throw new APIError('FORBIDDEN', { message: 'Invalid origin' });
    }

    // The native auth endpoints sit outside archive authMiddleware. Pending
    // and inactive sessions may inspect their identity or leave, but cannot
    // mutate profiles/accounts through that separate API surface.
    const identityPaths = ['/get-session', '/sign-out', '/ok', '/error'];
    if (identityPaths.includes(ctx.path) || ctx.path.startsWith('/sign-in/') || ctx.path.startsWith('/callback/')) return;
    if (!request.headers.has('cookie')) return;
    const current = await getAuthoritativeSessionFromCtx(ctx);
    if (current && (current.user.isActive === false || archiveAccessProvisioningIssue({
        role: String(current.user.role || 'user'),
        unitKerjaId: typeof current.user.unitKerjaId === 'string' ? current.user.unitKerjaId : null,
    }) !== null)) {
        throw new APIError('FORBIDDEN', { code: 'ACCESS_PENDING', message: 'Akun hanya dapat melihat status akses atau keluar. Hubungi administrator.' });
    }

    // A password the user chooses follows the same rules as one a Super Admin
    // sets. Sign-in is not checked: existing passwords keep working.
    const body: unknown = ctx.body;
    const newPassword = body && typeof body === 'object' ? (body as { newPassword?: unknown }).newPassword : undefined;
    if (ctx.path === '/change-password' && current && typeof newPassword === 'string') {
        const problem = newPasswordProblem(newPassword, current.user);
        if (problem) throw new APIError('BAD_REQUEST', { code: 'PASSWORD_POLICY', message: problem });
    }
}

// Every session follows the idle limit in `session` below. With
// rememberMe=false Better Auth would instead issue a fixed one-day session
// that use never extends and idleness never shortens.
function idleLimitedSignIn(ctx: AuthHookContext) {
    const body: unknown = ctx.body;
    if (ctx.path !== '/sign-in/email' || !body || typeof body !== 'object') return;
    if ((body as { rememberMe?: unknown }).rememberMe !== false) return;
    return { context: { body: { ...body, rememberMe: true } } };
}

// Server-side idle limit. The client signs out after 30 minutes without
// activity; the server allows 35 minutes and extends a session in use once
// 5 minutes have passed since its last extension. A session extended up to
// 5 minutes before the user's last action therefore still outlives the
// client's automatic logout, and a session nobody uses (a browser closed
// without signing out) ends 35 minutes after it was last extended.
export const SESSION_EXPIRES_IN_SECONDS = 35 * 60;
export const SESSION_UPDATE_AGE_SECONDS = 5 * 60;
const SESSION_LIFETIME_MS = SESSION_EXPIRES_IN_SECONDS * 1000;
// Clock and processing slack before a session counts as issued under the
// previous, longer lifetime.
const LEGACY_SESSION_SLACK_MS = 60 * 1000;

// Recovery is a Super Admin reset; no reset email exists. The token form of
// the reset callback carries its token in the path, which disabledPaths (exact
// paths) cannot match, so it is refused here by its route.
const DISABLED_ROUTES = ['/reset-password/:token', '/delete-user/callback', '/update-session'];

function guardSocialRequestParams(ctx: AuthHookContext) {
    if (ctx.path !== '/sign-in/social' || !ctx.body || typeof ctx.body !== 'object') return;
    const { scopes, additionalParams } = ctx.body as Record<string, unknown>;
    if (scopes !== undefined || additionalParams !== undefined) {
        throw new APIError('BAD_REQUEST', { message: 'Parameter OAuth tambahan tidak diizinkan.' });
    }
}

function forceRevokeOtherSessionsOnPasswordChange(ctx: AuthHookContext) {
    const body: unknown = ctx.body;
    if (ctx.path !== '/change-password' || !body || typeof body !== 'object') return;
    if ((body as { revokeOtherSessions?: unknown }).revokeOtherSessions === true) return;
    return { context: { body: { ...body, revokeOtherSessions: true } } };
}

const beforeAuthRequest = createAuthMiddleware(async (ctx) => {
    if (DISABLED_ROUTES.includes(ctx.path)) throw new APIError('NOT_FOUND');
    await guardOrigin(ctx);
    guardSocialRequestParams(ctx);
    await rememberSigningOutUser(ctx);
    return forceRevokeOtherSessionsOnPasswordChange(ctx) ?? idleLimitedSignIn(ctx);
});

/**
 * Sessions issued before the idle limit last up to 24 hours. Better Auth only
 * moves a session's updated_at when it is used (sign-in or extension), so
 * updated_at is the latest moment the session is known to have been used; the
 * old 4-hour extension interval means it can lag behind actual use. A session
 * not known to be used within the idle limit ends now (an active user signs
 * in once more); one used within it is cut to the idle limit and then slides
 * like any new session.
 */
async function limitLegacySession(ctx: AuthHookContext) {
    if (ctx.path !== '/get-session') return;
    const returned = ctx.context.returned as { session?: { token?: string; expiresAt?: Date | string; updatedAt?: Date | string } } | null | undefined;
    const session = returned?.session;
    if (!session?.token || !session.expiresAt || !session.updatedAt) return;
    const now = Date.now();
    if (new Date(session.expiresAt).getTime() <= now + SESSION_LIFETIME_MS + LEGACY_SESSION_SLACK_MS) return;
    if (!(now - new Date(session.updatedAt).getTime() <= SESSION_LIFETIME_MS)) {
        await ctx.context.internalAdapter.deleteSession(session.token);
        deleteSessionCookie(ctx);
        return ctx.json(null);
    }
    const expiresAt = new Date(now + SESSION_LIFETIME_MS);
    await ctx.context.internalAdapter.updateSession(session.token, { expiresAt });
    return ctx.json({ ...returned, session: { ...session, expiresAt } });
}

// Sign-ins (email and Google), failed email sign-ins, sign-outs and changes
// of one's own password reach the Audit Log.
const afterAuthRequest = createAuthMiddleware(async (ctx) => {
    await recordAuthEvent(ctx);
    return limitLegacySession(ctx);
});

export const auth = betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: resolveBaseURL(),
    basePath: '/api/auth',
    database: drizzleAdapter(db, {
        provider: 'pg',
        usePlural: true,
    }),
    emailAndPassword: {
        enabled: true,
        minPasswordLength: CREDENTIAL_PASSWORD_MIN_LENGTH,
        maxPasswordLength: CREDENTIAL_PASSWORD_MAX_LENGTH,
        password: {
            // Write only Better Auth's current scrypt format while retaining a
            // verification path for credential rows created by older bcrypt
            // seed/provisioning scripts.
            hash: hashCredentialPassword,
            verify: verifyCredentialPassword,
        },
        // Production accounts are provisioned by an administrator. Existing
        // credential accounts may still sign in, but the public sign-up endpoint
        // cannot create unmanaged government-system users.
        disableSignUp: true,
        autoSignIn: true,
    },
    // Do not register an OAuth provider when the operator explicitly disabled
    // it. Startup validates the opt-out; stale credentials cannot re-enable it.
    socialProviders: googleConfig.enabled ? {
        google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            // Opt-in permits identity creation only. Role/unit assignment is
            // forced to pending below and remains administrator-controlled.
            disableImplicitSignUp: !googleConfig.pendingSignupEnabled,
            disableSignUp: !googleConfig.pendingSignupEnabled,
        },
    } : {},
    account: {
        encryptOAuthTokens: true,
        accountLinking: {
            enabled: true,
            // A passwordless account is provisioned by a SIMSA administrator
            // with an unverified local email. Permit linking only when the
            // provider itself returns the same verified email. Existing role
            // and unit assignments are never replaced during linking.
            requireLocalEmailVerified: false,
            allowDifferentEmails: false,
        },
    },
    trustedOrigins: getTrustedOrigins(),
    onAPIError: {
        errorURL: loginPageURL(),
    },
    // The application never calls these endpoints over HTTP. Password checks
    // have no dedicated burst rule, and recovery is a Super Admin reset, not
    // a reset email (see DISABLED_ROUTES for the token form). The client uses
    // only get-session, sign-in, sign-up, sign-out, list-accounts and
    // change-password; profile edits go through PUT /api/settings/profile.
    disabledPaths: [
        '/verify-password', '/request-password-reset', '/reset-password', '/reset-password/:token',
        '/update-user', '/change-email', '/delete-user', '/link-social', '/unlink-account',
        '/list-sessions', '/revoke-session', '/revoke-sessions', '/revoke-other-sessions',
        '/send-verification-email', '/verify-email', '/refresh-token', '/get-access-token', '/account-info',
    ],
    // Better Auth's per-endpoint burst policies share atomic counters too.
    // Express separately enforces the longer login-attempt window at admission.
    // The sign-in bursts are counted per network, so an office NAT gets room
    // for several colleagues signing in at the same time.
    rateLimit: {
        enabled: deployedRuntime,
        customStorage: createRateLimiterStore('better-auth'),
        customRules: {
            '/sign-in/email': { window: 10, max: 10 },
            '/sign-in/social': { window: 10, max: 10 },
        },
    },
    // Idle limit (see SESSION_EXPIRES_IN_SECONDS). Each request through
    // authMiddleware also renews the cookie of an extended session. The cookie
    // cache stays off, so every check reads the session row and an expired
    // or revoked session is refused at once.
    session: {
        expiresIn: SESSION_EXPIRES_IN_SECONDS,
        updateAge: SESSION_UPDATE_AGE_SECONDS,
    },
    user: {
        validateUserInfo: async ({ user, source }) => {
            if (source.method !== 'oauth') return;
            if (source.oauth?.providerId !== 'google' || user.emailVerified !== true) {
                return { error: 'GOOGLE_EMAIL_VERIFICATION_REQUIRED', errorDescription: 'Gunakan identitas Google dengan email terverifikasi.' };
            }
            if (source.action === 'create-user' && !googleConfig.pendingSignupEnabled) {
                return { error: 'GOOGLE_SIGNUP_DISABLED', errorDescription: 'Minta administrator memprovisikan akun Anda.' };
            }
        },
        additionalFields: {
            role: {
                type: 'string',
                defaultValue: 'user',
                required: false,
                // Role assignment is exclusively handled by the protected admin
                // user-management API. Without this flag Better Auth accepts the
                // additional field from sign-up/update-user payloads, allowing a
                // client to request `super_admin` for itself.
                input: false,
            },
            unitKerjaId: {
                type: 'string',
                required: false,
                input: false,
            },
            isActive: {
                type: 'boolean',
                defaultValue: true,
                required: false,
                // Keep the session UI aligned with the fresh database check in
                // authMiddleware. Account activation remains administrator-only.
                input: false,
            },
        },
    },
    hooks: {
        before: beforeAuthRequest,
        after: afterAuthRequest,
    },
    databaseHooks: {
        user: {
            create: {
                // Applies only to new Better Auth rows. Administrator-provided
                // accounts use the protected domain API; linking never runs it.
                before: async (user) => ({
                    data: { ...user, image: bersihkanFotoProfil(user.image), role: 'user', unitKerjaId: null, isActive: true },
                }),
            },
            update: {
                // Better Auth's own update-user endpoint accepts `image` too.
                // Keep it to the same rule as PUT /api/settings/profile.
                before: async (user) => ('image' in user
                    ? { data: { ...user, image: bersihkanFotoProfil(user.image) } }
                    : undefined),
            },
        },
        session: {
            create: {
                before: async (session, context) => {
                    const user = await context?.context.internalAdapter.findUserById(session.userId);
                    return Boolean(user && (user as typeof user & { isActive?: boolean }).isActive !== false);
                },
            },
        },
    },
    advanced: {
        ipAddress: betterAuthIpOptions,
        useSecureCookies: deployedRuntime,
        // Keep the library's state/CSRF validation enabled. Production must use
        // a same-site custom frontend/API domain; weakening OAuth state checking
        // to accommodate separate *.vercel.app hosts is not acceptable here.
        disableCSRFCheck: false,
        defaultCookieAttributes: deployedRuntime
            ? {
                // Production is intentionally constrained to a same-site custom
                // frontend/API domain. Lax preserves top-level OAuth callbacks
                // while refusing cross-site subresource requests.
                sameSite: 'lax' as const,
                secure: true,
            }
            : {},
        crossSubDomainCookies: env.COOKIE_DOMAIN
            ? { enabled: true, domain: env.COOKIE_DOMAIN }
            : undefined,
        database: {
            generateId: 'uuid', // Use UUID for PostgreSQL
            joins: true,
        },
    },
    logger: {
        level: deployedRuntime ? 'error' : 'debug',
        log(level, _message, ...args) {
            const errorArg = args.find((arg) => arg instanceof Error);
            const payload = {
                event: 'better_auth_log',
                ...(errorArg ? { err: errorArg } : {}),
            };
            if (level === 'error') authLog.error(payload, 'Better Auth internal error');
            else if (level === 'warn') authLog.warn(payload, 'Better Auth warning');
            else if (level === 'info') authLog.info(payload, 'Better Auth event');
            else authLog.debug(payload, 'Better Auth debug event');
        },
    },
});

export type Session = typeof auth.$Infer.Session;
export type User = typeof auth.$Infer.Session.user;
