import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { buildCloudPlatformConfig } from '../config/cloud-platform.js';
import { usesSharedRateLimits } from '../config/rate-limits.js';
import { isTrustedOrigin } from '../config/trusted-origins.js';

/**
 * CSRF Protection Middleware — Double-Submit Cookie Pattern
 *
 * How it works:
 * 1. On every response, server sets a `csrf-token` cookie with a random token
 * 2. For state-changing requests (POST/PUT/PATCH/DELETE), client must send the
 *    same token value in the `X-CSRF-Token` header
 * 3. Since an attacker cannot read cross-origin cookies, they cannot reproduce
 *    the header value, blocking CSRF attacks
 *
 * Skipped for:
 * - GET, HEAD, OPTIONS requests (safe methods)
 * - Better Auth routes (has own CSRF protection)
 * - Signed Vercel Blob completion callbacks on the exact client-upload endpoint
 */

const CSRF_COOKIE_NAME = 'csrf-token';
const CSRF_HEADER_NAME = 'x-csrf-token';
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

function isCsrfToken(value: unknown): value is string {
    return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

// Generate a cryptographically random token
function generateToken(): string {
    return crypto.randomBytes(32).toString('hex');
}

/**
 * Middleware that sets a CSRF cookie on every response.
 * Must be applied early in the middleware chain.
 */
export function csrfCookieSetter(req: Request, res: Response, next: NextFunction): void {
    // Replace malformed cookies too; otherwise a bad cookie survives refresh.
    if (!isCsrfToken(req.cookies?.[CSRF_COOKIE_NAME])) {
        const token = generateToken();
        const deployedRuntime = usesSharedRateLimits();
        res.cookie(CSRF_COOKIE_NAME, token, {
            httpOnly: false,   // Must be readable by JavaScript
            secure: deployedRuntime,
            sameSite: deployedRuntime ? 'lax' : 'strict',
            path: '/',
            maxAge: 8 * 60 * 60 * 1000, // 8 hours — tighter security for CSRF tokens
        } as any);
    }
    next();
}

/**
 * Middleware that validates CSRF token on state-changing requests.
 * The token in the X-CSRF-Token header must match the csrf-token cookie.
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
    // Skip safe methods
    if (SAFE_METHODS.includes(req.method)) {
        return next();
    }

    // Skip Better Auth routes (handled internally by Better Auth)
    // Middleware is mounted at /api, so path is relative to /api
    if (req.path === '/auth' || req.path.startsWith('/auth/')) {
        return next();
    }

    // The monitor's scanner wake and storage latency probe are authenticated
    // only by its bearer token, never by an ambient browser cookie, so cookie
    // CSRF does not apply.
    if (req.path === '/operations/scanner-wake' || req.path === '/operations/storage-latency') {
        return next();
    }

    const cloudConfig = buildCloudPlatformConfig();
    // Skip only the exact Blob SDK callback/token endpoint. Token generation is
    // session-authenticated and completion callbacks are signature-verified by
    // @vercel/blob. Administrative reconciliation below that path must retain
    // normal CSRF protection.
    if (
        cloudConfig.storageProvider === 'vercel-blob'
        && (req.path === '/client-upload' || req.path === '/client-upload/')
    ) {
        const hasVercelSignature = typeof req.headers['x-vercel-signature'] === 'string'
            && req.headers['x-vercel-signature'].trim().length > 0;
        if (hasVercelSignature) {
            return next();
        }
        // Browser token-generation calls via @vercel/blob/client may not send X-CSRF-Token,
        // so enforce JSON Content-Type + Fetch Metadata / Origin verification when X-CSRF-Token is absent.
        if (!req.headers[CSRF_HEADER_NAME]) {
            const contentType = String(req.headers['content-type'] || '').toLowerCase();
            if (!contentType.includes('application/json')) {
                res.status(415).json({
                    error: 'Unsupported Media Type',
                    message: 'Gunakan application/json.',
                });
                return;
            }
            const originOrReferer = req.headers.origin || req.headers.referer;
            const fetchSite = req.headers['sec-fetch-site'];
            if (
                (fetchSite === 'cross-site' && !isTrustedOrigin(req.headers.origin))
                || (typeof originOrReferer === 'string' && originOrReferer.length > 0 && !isTrustedOrigin(originOrReferer))
            ) {
                res.status(403).json({
                    error: 'CSRF token missing',
                    message: 'Asal permintaan unggah tidak diizinkan.',
                });
                return;
            }
            return next();
        }
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    const headerToken = req.headers[CSRF_HEADER_NAME];

    if (!cookieToken || !headerToken) {
        res.status(403).json({
            error: 'CSRF Validation Failed',
            message: 'Token keamanan halaman tidak ditemukan. Muat ulang halaman, lalu coba lagi.',
        });
        return;
    }

    // Character counts do not imply equal byte lengths (for example Unicode).
    // Reject malformed types/encodings before constructing fixed-length buffers.
    if (!isCsrfToken(cookieToken) || !isCsrfToken(headerToken)) {
        res.status(403).json({
            error: 'CSRF Validation Failed',
            message: 'Token keamanan halaman tidak valid. Muat ulang halaman, lalu coba lagi.',
        });
        return;
    }

    const cookieBytes = Buffer.from(cookieToken, 'ascii');
    const headerBytes = Buffer.from(headerToken, 'ascii');
    const valid = cookieBytes.length === headerBytes.length
        && crypto.timingSafeEqual(cookieBytes, headerBytes);

    if (!valid) {
        res.status(403).json({
            error: 'CSRF Validation Failed',
            message: 'Token keamanan halaman tidak valid. Muat ulang halaman, lalu coba lagi.',
        });
        return;
    }

    next();
}
