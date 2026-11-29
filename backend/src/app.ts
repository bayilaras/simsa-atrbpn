import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import * as helmetModule from 'helmet';
const helmet = (helmetModule as any).default || helmetModule;
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { env, validateEnv, cloudPlatformConfig } from './config/env';
import { getPublicAppMetadata } from './config/app-profile.js';
import { isObjectStorageDisabled } from './config/blob-storage.js';
import { createFileStorageAccessMiddleware, createOptionalModuleAccessMiddleware } from './middlewares/file-storage-access.middleware.js';
import { getPublicCapabilities } from './config/public-capabilities.js';
import { srikandiConfig } from './config/srikandi.js';
import { isTrustedOrigin } from './config/trusted-origins';
import { generalLimiter, authLimiter } from './middlewares/rate-limiter.middleware';
import { prepareBetterAuthClientIp } from './middlewares/better-auth-ip.middleware.js';
import { authMiddleware } from './middlewares/auth.middleware';
import { roleMiddleware } from './middlewares/role.middleware';
import { csrfCookieSetter, csrfProtection } from './middlewares/csrf.middleware';
import { sanitizeInput } from './middlewares/sanitize.middleware';
import { AppError, ForbiddenError } from './utils/errors';
import { publicErrorResponse, publicErrorStatus } from './utils/public-error.js';
import { logger } from './utils/logger';

// Import routes
import suratMasukRoutes from './routes/surat-masuk.routes';
import suratKeluarRoutes from './routes/surat-keluar.routes';
import suratTerhapusRoutes from './routes/surat-terhapus.routes';
import arsipRoutes from './routes/arsip.routes';
import uploadRoutes from './routes/upload.routes';
import unitKerjaRoutes from './routes/unit-kerja.routes';
import migrationRoutes from './routes/migration.routes';
import dashboardRoutes from './routes/dashboard.routes';
import { exportRoutes } from './routes/export.routes';
import { notificationRoutes } from './routes/notification.routes';
import userManagementRoutes from './routes/user-management.routes';
import auditLogRoutes from './routes/audit-log.routes';
import klasifikasiRoutes from './routes/klasifikasi.routes';
import jraRoutes from './routes/jra.routes';
import arsipPickerRoutes from './routes/arsip-picker.routes';
import storageLocationRoutes from './routes/storage-location.routes';
import archiveLendingRoutes from './routes/archive-lending.routes';
import dosirRoutes from './routes/dosir.routes';
import { retentionRoutes } from './routes/retention.routes';
import bulkUploadRoutes from './routes/bulk-upload.routes';
import letterPrefillRoutes from './routes/letter-prefill.routes';
import distributionRoutes from './routes/distribution.routes';
import rangkaianRoutes from './routes/rangkaian.routes';
import rangkaianDaftarRoutes from './routes/rangkaian-daftar.routes.js';
import rangkaianPerluDilengkapiRoutes from './routes/rangkaian-perlu-dilengkapi.routes.js';
import rangkaianBerkasRoutes from './routes/rangkaian-berkas.routes';
import { reportRoutes } from './routes/report.routes';
import { settingsRoutes } from './routes/settings.routes';
import searchRoutes from './routes/search.routes';
import penyusutanRoutes from './routes/penyusutan.routes';
import arsipVitalRoutes from './routes/arsip-vital.routes';
import arsipTerjagaRoutes from './routes/arsip-terjaga.routes';
import arsipElektronikRoutes from './routes/arsip-elektronik.routes';
import tunjukSilangRoutes from './routes/tunjuk-silang.routes';
import autentikasiRoutes from './routes/autentikasi.routes';
import layananArsipRoutes from './routes/layanan-arsip.routes';
import supervisionRoutes from './routes/supervision.routes';
import mappingRoutes from './routes/mapping.routes';
import approvalRoutes from './routes/approval.routes';
import googleDriveImportRoutes from './routes/google-drive-import.routes';
import fileImportRoutes from './routes/file-import.routes';
import clientUploadRoutes from './routes/client-upload.routes';
import fileAccessRoutes from './routes/file-access.routes';
import srikandiRoutes from './routes/srikandi.routes';
import recordAccessGrantRoutes from './routes/record-access-grant.routes';
import regulatoryRuleSetRoutes from './routes/regulatory-rule-set.routes';
import retentionGovernanceRoutes from './routes/retention-governance.routes';
import { getReadiness } from './services/readiness.service.js';
import { createHttpObservability } from './middlewares/http-observability.middleware.js';
import operationsRoutes from './routes/operations.routes.js';

// Vercel imports app.ts directly and never executes index.ts. Validate the
// production environment during module cold-start as well, while unit tests
// and local development retain their existing lightweight import behavior.
const deployedRuntime = env.NODE_ENV === 'production'
    || Boolean(process.env.VERCEL);
if (deployedRuntime) {
    validateEnv();
}

const app = express();
const publicAppMetadata = getPublicAppMetadata(env.APP_PROFILE, srikandiConfig.enabled);

// Run before CORS, auth, and parsers so rejected requests can also be traced.
app.use(createHttpObservability());

// Trust first proxy (Vercel's load balancer) for X-Forwarded-For headers
// Required for express-rate-limit to correctly identify users behind a proxy
app.set('trust proxy', 1);

// CORS - must be before everything
app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps or curl requests)
        if (!origin) return callback(null, true);

        if (isTrustedOrigin(origin)) {
            return callback(null, true);
        }

        return callback(new ForbiddenError('Origin tidak diizinkan oleh kebijakan CORS.'));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'Accept',
        'X-CSRF-Token',
    ],
    exposedHeaders: ['Retry-After', 'X-Request-ID'],
    credentials: true,
}));

// Security Headers with Helmet.js
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"], // Allow inline styles for React
            scriptSrc: ["'self'"],
            imgSrc: ["'self'", "data:", "https:", "blob:"],
            connectSrc: ["'self'", env.FRONTEND_URL],
            fontSrc: ["'self'", "data:"],
            objectSrc: ["'none'"],
            mediaSrc: ["'self'"],
            frameSrc: ["'none'"],
            formAction: ["'self'"],       // Prevent form submissions to external origins
            baseUri: ["'self'"],          // Prevent base tag hijacking
            upgradeInsecureRequests: [],   // Force HTTPS for all resources
        },
    },
    hsts: {
        maxAge: 31536000, // 1 year
        includeSubDomains: true,
        preload: true
    },
    frameguard: {
        action: 'deny' // Prevent clickjacking
    },
    noSniff: true, // Prevent MIME type sniffing
    xssFilter: true, // Enable XSS filter
    referrerPolicy: {
        policy: 'strict-origin-when-cross-origin'
    }
}));

// Workaround for Express 5's read-only req.query
// Some libraries (like Better Auth) try to modify req.query which is read-only in Express 5
// This middleware makes req.query writable by redefining the property
app.use((req: Request, res: Response, next: NextFunction) => {
    const originalQuery = { ...req.query };
    Object.defineProperty(req, 'query', {
        value: originalQuery,
        writable: true,
        configurable: true,
        enumerable: true,
    });
    next();
});

// Cookie parser — needed EARLY for CSRF double-submit cookie pattern
app.use(cookieParser());

// CSRF cookie setter — set token cookie on all /api responses (must be before route handlers)
app.use('/api', csrfCookieSetter);

// Record data must not stay in the browser's HTTP cache after logout on a
// shared workstation. A route that needs another policy sets its own header.
app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    next();
});

// Liveness deliberately answers only whether this process can serve HTTP. It
// must not be coupled to a dependency outage or the orchestrator would restart
// a healthy API in a loop. Readiness below performs live dependency probes.
app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
        status: 'alive',
        timestamp: new Date().toISOString(),
        application: publicAppMetadata,
    });
});

async function readinessHandler(_req: Request, res: Response) {
    const readiness = await getReadiness();
    res.status(readiness.status === 'not_ready' ? 503 : 200).json({
        ...readiness,
        application: publicAppMetadata,
        version: process.env.npm_package_version || '1.0.0',
        uptime: Math.floor(process.uptime()),
    });
}

app.get('/ready', readinessHandler);
app.get('/api/health', readinessHandler);

// Bounded public feature contract. No identifiers, credentials or dependency
// diagnostics are exposed, and stale responses cannot enable a feature.
app.get('/api/capabilities', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicCapabilities());
});

// Apply rate limiting to auth endpoints BEFORE Better Auth handler
// This protects against brute force login attempts. For POST
// /sign-in/email the limiter reads the JSON body to count failures per account.
// When it reads the stream itself, Better Auth receives that same string
// unchanged; a body a hosting layer already parsed reaches both as one object.
app.use('/api/auth', authLimiter);

// Explicit OPTIONS preflight handler for auth routes
// Better Auth's toNodeHandler may bypass Express cors() middleware on preflight requests
// This ensures CORS headers are always returned for OPTIONS requests to /api/auth/*
app.options('/api/auth/*splat', (req: Request, res: Response) => {
    const origin = req.headers.origin;
    if (isTrustedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin!);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Accept, X-CSRF-Token',
    );
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
});

// Better Auth handler - Express v5 uses /*splat pattern
// MUST be before express.json(): Better Auth reads the raw request itself,
// except a sign-in body authLimiter (or the hosting layer) already read.
// Documentation: https://www.better-auth.com/docs/integrations/express
// Handle both patterns for compatibility
let betterAuthHandlerPromise: Promise<(req: Request, res: Response) => Promise<void>> | null = null;
async function getBetterAuthHandler() {
    if (!betterAuthHandlerPromise) {
        betterAuthHandlerPromise = Promise.all([
            import('better-auth/node'),
            import('./config/auth.js'),
        ]).then(([betterAuthNode, authConfig]) => betterAuthNode.toNodeHandler(authConfig.auth));
    }
    return betterAuthHandlerPromise;
}
const wrappedAuthHandler = async (req: Request, res: Response, next: NextFunction) => {
    // Ensure CORS headers are set for auth responses since toNodeHandler may bypass Express cors()
    const origin = req.headers.origin;
    const defaultOrigin = env.FRONTEND_URL.replace(/\/$/, '');
    if (!origin || isTrustedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || defaultOrigin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    try {
        prepareBetterAuthClientIp(req);
        const authHandler = await getBetterAuthHandler();
        await authHandler(req, res);
    } catch (error: any) {
        if (res.headersSent) return next(error);
        logger.error({ event: 'http_auth_handler_failed', requestId: res.locals.requestId }, 'Authentication handler failed');
        res.status(500).json({
            error: 'Authentication Error',
            message: 'Terjadi kesalahan pada proses autentikasi.',
            requestId: res.locals.requestId,
        });
    }
};

// Sign-out also drops HTTP cache entries an earlier client version or another
// session left for this origin. Auth handlers keep headers already set here.
app.post('/api/auth/sign-out', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Clear-Site-Data', '"cache"');
    next();
});

app.all('/api/auth/*splat', wrappedAuthHandler);
app.all('/api/auth/:path', wrappedAuthHandler);
app.all('/api/auth/:path/:subpath', wrappedAuthHandler);

app.use('/api', createOptionalModuleAccessMiddleware());

// CSRF Protection — validate token on state-changing requests
// Applies to /api routes only (excludes auth routes which have their own CSRF)
// Note: cookieParser and csrfCookieSetter are applied earlier (before health check)
// CSRF and the general rate limit read only cookies, headers and the session,
// so they run before the body is read: a request that will be refused, or
// that is over its quota, never makes this instance parse and sanitize a
// multi-megabyte body.
app.use('/api', csrfProtection);

// Apply general rate limiting to all API routes
app.use('/api', generalLimiter);

// Body parsing - AFTER Better Auth handler, CSRF and the general rate limit
app.use(express.json({ limit: '10mb' }));  // Limit body size to prevent DoS
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Input sanitization — strip HTML tags and encode dangerous characters
app.use(sanitizeInput);

// Defense in depth: hiding file controls in the UI is not authorization.
// Reject file operations before any domain router or upload parser runs.
app.use('/api', createFileStorageAccessMiddleware(isObjectStorageDisabled()));

// Response compression - compress all responses
app.use(compression({
    filter: (req: Request, res: Response) => {
        if (req.headers['x-no-compression']) {
            return false;
        }
        return compression.filter(req, res);
    },
    level: 6 // Compression level (0-9, 6 is default balance)
}));

// The legacy endpoint used to redirect callers to a public object URL, bypassing
// record-level authorization and download auditing. It is intentionally retired;
// clients must use the unit-scoped /api/files routes below.
app.get('/api/drive-file/:fileId', authMiddleware as any, (_req: Request, res: Response) => {
    res.status(410).json({
        error: 'Legacy file proxy retired',
        message: 'Gunakan endpoint akses berkas terkendali.',
    });
});

// Blob storage diagnostic — test connectivity
import { blobStorageService } from './services/blob-storage.service';
app.get('/api/blob-test', authMiddleware as any, roleMiddleware(['super_admin']) as any, async (req: Request, res: Response) => {
    try {
        await blobStorageService.probeConnectivity();
        res.json({
            success: true,
            message: 'Private object storage is reachable',
            provider: cloudPlatformConfig.storageProvider,
        });
    } catch (error: any) {
        logger.error({ err: error }, 'Blob storage test failed');
        res.status(503).json({
            success: false,
            error: 'Private object storage is unavailable',
            message: 'Penyimpanan berkas sementara tidak tersedia. Silakan coba lagi.',
            provider: cloudPlatformConfig.storageProvider,
        });
    }
});

// API Routes
app.use('/api/surat-masuk', suratMasukRoutes);
app.use('/api/surat-keluar', suratKeluarRoutes);
app.use('/api/surat-terhapus', suratTerhapusRoutes); // Super Admin: daftar surat terhapus dan pemulihannya
app.use('/api/arsip', arsipRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/unit-kerja', unitKerjaRoutes);

app.use('/api/migration', migrationRoutes);
app.use('/api/approval', approvalRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/users', userManagementRoutes);
app.use('/api/audit-log', auditLogRoutes);
app.use('/api/klasifikasi', klasifikasiRoutes);
app.use('/api/jra', jraRoutes);
app.use('/api/regulatory-rule-sets', regulatoryRuleSetRoutes);
app.use('/api/retention-governance', retentionGovernanceRoutes);
app.use('/api/arsip-picker', arsipPickerRoutes);
app.use('/api/storage-locations', storageLocationRoutes);
app.use('/api/archive-lending', archiveLendingRoutes);
app.use('/api/dosir', dosirRoutes);
app.use('/api/retention', retentionRoutes);
app.use('/api/bulk-upload', bulkUploadRoutes);
app.use('/api/letter-prefill', letterPrefillRoutes); // Letter forms: fields read from the text of the chosen PDF
app.use('/api/distributions', distributionRoutes);
app.use('/api/rangkaian', rangkaianDaftarRoutes);  // P4 Task 6: hanya GET / (auth per-route)
app.use('/api/rangkaian', rangkaianPerluDilengkapiRoutes); // P4 Task 18 (D7), auth per-route; sebelum router berkas P5 dan router utama
app.use('/api/rangkaian', rangkaianBerkasRoutes); // P5 Task 8: /data-lama/*, /:id/koreksi-berkas, /koreksi-berkas/:koreksiId/putuskan (auth per-route); mount tepat sebelum router utama P2/P3. Router P4 dipasang tepat sebelumnya.
app.use('/api/rangkaian', rangkaianRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/penyusutan', penyusutanRoutes);
app.use('/api/arsip-vital', arsipVitalRoutes);
app.use('/api/arsip-terjaga', arsipTerjagaRoutes);
app.use('/api/arsip-elektronik', arsipElektronikRoutes);
app.use('/api/tunjuk-silang', tunjukSilangRoutes);
app.use('/api/autentikasi', autentikasiRoutes);
app.use('/api/layanan-arsip', layananArsipRoutes);
app.use('/api/supervision', supervisionRoutes);
app.use('/api/mapping', mappingRoutes);
app.use('/api/operations', operationsRoutes);
app.use('/api/import/berkas', fileImportRoutes); // CSV/XLSX metadata import with the Sheets mapping
app.use('/api/import', googleDriveImportRoutes); // Public Google Sheets metadata import
app.use('/api/client-upload', clientUploadRoutes); // Private Vercel Blob direct-upload tokens and completion callbacks
app.use('/api/files', fileAccessRoutes); // Authenticated, unit-scoped private file streaming
app.use('/api/integrations/srikandi', srikandiRoutes);
app.use('/api/record-access-grants', recordAccessGrantRoutes); // Purpose-bound, time-limited need-to-know workflow

// 404 handler
app.use((req: Request, res: Response) => {
    res.status(404).json({ success: false, error: 'Not Found', message: 'Alamat yang diminta tidak ditemukan.', path: req.path });
});

// Request body errors raised by body-parser that are the client's, by type.
// Their public messages never echo the submitted data.
const BODY_PARSER_ERRORS = new Map<string, { status: number; error: string; message: string; code: string }>([
    ['entity.parse.failed', { status: 400, error: 'Bad Request', message: 'Format JSON tidak valid.', code: 'VALIDATION_ERROR' }],
    ['entity.too.large', { status: 413, error: 'Payload Too Large', message: 'Ukuran data melebihi batas yang diizinkan.', code: 'PAYLOAD_TOO_LARGE' }],
    ['request.aborted', { status: 400, error: 'Bad Request', message: 'Data permintaan tidak diterima lengkap.', code: 'VALIDATION_ERROR' }],
    ['request.size.invalid', { status: 400, error: 'Bad Request', message: 'Data permintaan tidak diterima lengkap.', code: 'VALIDATION_ERROR' }],
    ['charset.unsupported', { status: 415, error: 'Unsupported Media Type', message: 'Pengodean karakter data tidak didukung.', code: 'UNSUPPORTED_MEDIA_TYPE' }],
    ['encoding.unsupported', { status: 415, error: 'Unsupported Media Type', message: 'Kompresi data tidak didukung.', code: 'UNSUPPORTED_MEDIA_TYPE' }],
]);

// Global error handler — handles custom AppError instances and unexpected errors
export function globalErrorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
    if (res.headersSent) return next(err);
    const requestId = res.locals?.requestId;
    const parserError = err as Error & { type?: string; status?: number };
    const bodyError = typeof parserError.type === 'string' ? BODY_PARSER_ERRORS.get(parserError.type) : undefined;
    if (bodyError && parserError.status === bodyError.status) {
        res.status(bodyError.status).json({
            success: false,
            error: bodyError.error,
            message: bodyError.message,
            code: bodyError.code,
            requestId,
        });
        return;
    }
    // Custom application errors carry their own status code
    if (err instanceof AppError && publicErrorStatus(err) < 500) {
        res.status(publicErrorStatus(err)).json(publicErrorResponse(err, requestId));
        return;
    }

    // Unexpected errors
    // Exception messages can contain SQL values, signed URLs or credentials.
    // The entry keeps what leads to a cause without them: the error through
    // the logger's serializer (type and an allow-listed code such as the
    // SQLSTATE), the route pattern (no ids or query) and the source line.
    const source = sourceLine(err);
    logger.error({
        event: 'http_unhandled_error',
        requestId,
        ...(err !== null && typeof err === 'object' ? { err } : {}),
        route: routePattern(req),
        ...(source ? { source } : {}),
    }, 'Unhandled error');
    res.status(publicErrorStatus(err)).json(publicErrorResponse(err, requestId));
}

const HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/**
 * "GET /api/surat-masuk/:id": the mount and the route as declared, never the
 * requested values. Express has reset req.baseUrl by the time an error leaves
 * a router, so the mount is the request path minus the segments the declared
 * route consumed; every mount in this file is static. Anything that still
 * looks like a value is dropped.
 */
function routePattern(req: Request): string {
    const method = HTTP_METHODS.has(req.method) ? req.method : 'OTHER';
    const routePath = req.route?.path;
    if (typeof routePath !== 'string' || !/^[\w/:.-]{1,160}$/.test(routePath)) return method;
    const requested = (req.originalUrl || '').split('?')[0].replace(/\/+$/, '').split('/');
    const consumed = routePath.replace(/\/+$/, '').split('/').length - 1;
    const mount = requested.slice(0, Math.max(1, requested.length - consumed)).join('/');
    const looksLikeValue = /\d{4,}|[0-9a-f]{8}-[0-9a-f]{4}/i.test(mount) || !/^[\w/-]{0,120}$/.test(mount);
    const declared = `${looksLikeValue ? '' : mount}${routePath === '/' && mount ? '' : routePath}`;
    return `${method} ${declared || '/'}`;
}

/** The first application frame as "services/arsip.service.ts:836" (or its bundled file); no message. */
function sourceLine(err: unknown): string | undefined {
    const stack = err instanceof Error && typeof err.stack === 'string' ? err.stack : '';
    for (const line of stack.split('\n').slice(1, 30)) {
        if (line.includes('node_modules')) continue;
        const frame = /[/\\](?:src|dist-vercel|dist)[/\\]([\w.\\/-]{1,160}\.(?:ts|js|mjs)):(\d{1,7}):\d+\)?\s*$/.exec(line);
        if (frame) return `${frame[1].replaceAll('\\', '/')}:${frame[2]}`;
    }
    return undefined;
}

app.use(globalErrorHandler);

export default app;
