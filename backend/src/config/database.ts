import { Pool, type PoolConfig } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema';
import { createLogger } from '../utils/logger';

const log = createLogger('DatabasePool');

function boundedInteger(
    value: string | undefined,
    fallback: number,
    minimum: number,
    maximum: number,
    name: string,
): number {
    if (!value?.trim()) return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
        throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
    }
    return parsed;
}

function strictBoolean(
    value: string | undefined,
    fallback: boolean,
    name: string,
): boolean {
    if (value === undefined || value.trim() === '') return fallback;
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    throw new Error(`${name} must be true or false`);
}

/**
 * Wait limits for every connection, in milliseconds (0 switches one off).
 * Without them a slow statement, a row-lock wait or a transaction left open
 * around a hung network call holds one of the few pooled connections until
 * the function ends (maxDuration 300 s), and requests queued behind it fail
 * after the 5 s connect timeout although the database is healthy. A
 * transaction can still shorten a limit with SET LOCAL.
 */
function waitLimitOptions(source: NodeJS.ProcessEnv): string {
    const limit = (name: string, fallback: number) => boundedInteger(source[name], fallback, 0, 600_000, name);
    return [
        `-c statement_timeout=${limit('DB_STATEMENT_TIMEOUT_MS', 60_000)}`,
        `-c lock_timeout=${limit('DB_LOCK_TIMEOUT_MS', 15_000)}`,
        `-c idle_in_transaction_session_timeout=${limit('DB_IDLE_IN_TRANSACTION_TIMEOUT_MS', 120_000)}`,
    ].join(' ');
}

/** Wait limits first, so operator options (PGOPTIONS or the URL) win; UTC last, so nothing overrides it. */
function sessionOptions(source: NodeJS.ProcessEnv, configuredOptions: string | undefined): string {
    return [waitLimitOptions(source), configuredOptions?.trim(), '-c timezone=UTC'].filter(Boolean).join(' ');
}

export function buildDatabasePoolConfig(
    source: NodeJS.ProcessEnv = process.env,
): PoolConfig {
    const vercel = Boolean(source.VERCEL);
    const defaultPoolMax = vercel ? 3 : 10;
    const applicationName = (source.DB_APPLICATION_NAME || 'simsa-backend').slice(0, 63);
    const shared: PoolConfig = {
        max: boundedInteger(source.DB_POOL_MAX, defaultPoolMax, 1, 50, 'DB_POOL_MAX'),
        idleTimeoutMillis: boundedInteger(
            source.DB_POOL_IDLE_TIMEOUT_MS,
            vercel ? 10_000 : 30_000,
            1_000,
            300_000,
            'DB_POOL_IDLE_TIMEOUT_MS',
        ),
        connectionTimeoutMillis: boundedInteger(
            source.DB_CONNECT_TIMEOUT_MS,
            5_000,
            1_000,
            60_000,
            'DB_CONNECT_TIMEOUT_MS',
        ),
        ...(source.DB_POOL_MAX_USES?.trim()
            ? { maxUses: boundedInteger(source.DB_POOL_MAX_USES, 7_500, 100, 1_000_000, 'DB_POOL_MAX_USES') }
            : {}),
        ...(source.DB_POOL_MAX_LIFETIME_SECONDS?.trim()
            ? { maxLifetimeSeconds: boundedInteger(source.DB_POOL_MAX_LIFETIME_SECONDS, 1_800, 60, 86_400, 'DB_POOL_MAX_LIFETIME_SECONDS') }
            : {}),
        application_name: applicationName,
        // Drizzle maps timestamp-without-time-zone columns as UTC and writes
        // JavaScript Dates as UTC. Set the session before its first query so
        // PostgreSQL defaultNow() values follow the same convention, regardless
        // of the host/cluster timezone. Preserve other operator startup options.
        options: sessionOptions(source, source.PGOPTIONS),
    };

    const connectionString = source.DATABASE_URL?.trim();
    const tcpHost = source.DB_HOST?.trim();
    const deployedRuntime = source.NODE_ENV === 'production' || Boolean(source.VERCEL);
    const sslEnabled = strictBoolean(source.DB_SSL, false, 'DB_SSL');
    const rejectUnauthorized = strictBoolean(
        source.DB_SSL_REJECT_UNAUTHORIZED,
        true,
        'DB_SSL_REJECT_UNAUTHORIZED',
    );
    if (deployedRuntime && !rejectUnauthorized) {
        throw new Error('DB_SSL_REJECT_UNAUTHORIZED=false is forbidden in a deployed runtime');
    }

    if (connectionString && tcpHost) {
        throw new Error('DATABASE_URL cannot be combined with DB_HOST');
    }
    if (connectionString) {
        // node-postgres lets URL options override the PoolConfig options field.
        // Preserve the last URL options value (its existing precedence), then
        // enforce UTC last so a URL or PGOPTIONS cannot reintroduce clock drift.
        let url: URL;
        try {
            url = new URL(connectionString);
        } catch {
            // ERR_INVALID_URL keeps the whole input (password included) on an
            // enumerable property; startup logs must never receive it.
            throw new Error('DATABASE_URL is not a valid connection URL');
        }
        if (url.searchParams.has('options')) {
            // An empty final URL value falls back to PGOPTIONS in the driver;
            // retain that fallback so read-only and timeout settings survive.
            const configuredOptions = url.searchParams.getAll('options').at(-1) || source.PGOPTIONS;
            url.searchParams.set('options', sessionOptions(source, configuredOptions));
            return { ...shared, connectionString: url.toString() };
        }
        return { ...shared, connectionString };
    }

    const user = source.DB_USER?.trim();
    const database = source.DB_NAME?.trim();
    if (!tcpHost || !user || !database || source.DB_PASSWORD === undefined) {
        throw new Error(
            'Configure DATABASE_URL or DB_HOST with DB_USER, DB_PASSWORD, and DB_NAME',
        );
    }
    const isLoopbackHost = ['localhost', '127.0.0.1', '::1'].includes(tcpHost.toLowerCase());
    if (deployedRuntime && !isLoopbackHost && !sslEnabled) {
        throw new Error('DB_SSL=true is required for non-loopback DB_HOST in a deployed runtime');
    }
    return {
        ...shared,
        host: tcpHost,
        user,
        password: source.DB_PASSWORD,
        database,
        port: boundedInteger(source.DB_PORT, 5432, 1, 65_535, 'DB_PORT'),
        // TCP callers can explicitly enable TLS.
        ssl: sslEnabled
            ? { rejectUnauthorized }
            : undefined,
    };
}

// Use PostgreSQL's native wire protocol so the API and persistent workers work
// with both managed providers (including Neon pooled URLs) and ordinary
// PostgreSQL installations. The previous Neon WebSocket-only pool could not
// connect to the PostgreSQL service used by the documented Docker deployment.
// On Vercel, keep the per-instance pool small and retire idle connections.
const pool = new Pool(buildDatabasePoolConfig());

// Fluid Compute may suspend the instance before a normal idle timer fires.
// Register this module's one shared pool so idle connections close first.
// Checked-out clients keep their existing transaction/session-lock lifetime;
// callers must still release them in finally. Persistent runtimes need no hook.
if (Boolean(process.env.VERCEL)) attachDatabasePool(pool);

// node-postgres emits errors from idle clients on the Pool itself. Keeping an
// error listener prevents a transient database/network interruption from
// becoming an uncaught EventEmitter exception; the failed client is removed by
// pg and subsequent requests can establish a new connection.
pool.on('error', (error) => {
    const databaseError = error as Error & { code?: unknown };
    log.error({
        errorType: databaseError.name,
        errorCode: typeof databaseError.code === 'string' ? databaseError.code : undefined,
        errorMessage: databaseError.message,
    }, 'Idle PostgreSQL client failed and was removed from the pool');
});

// Create drizzle client
export const db = drizzle({ client: pool, schema });

// Export raw pool for queries that need to bypass Drizzle ORM
export { pool };

export type Database = typeof db;

