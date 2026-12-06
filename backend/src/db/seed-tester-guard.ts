import { allowsLocalRegulatoryBootstrap } from '../config/regulatory-bootstrap.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isLocalHost(host: string): boolean {
    const normalized = host.trim().toLowerCase();
    return LOCAL_HOSTS.has(normalized)
        || normalized.endsWith('.localhost')
        || /^127(\.\d{1,3}){3}$/.test(normalized);
}

/** The database host the backend would connect to, or null when it cannot be read or is ambiguous. */
function databaseHost(source: NodeJS.ProcessEnv): string | null {
    const connectionString = source.DATABASE_URL?.trim();
    if (connectionString) {
        try {
            const url = new URL(connectionString);
            // node-postgres lets a host query parameter override the URL host.
            // Refuse duplicate host parameters or any non-local host override.
            const hostParams = url.searchParams.getAll('host').map((value) => value.trim()).filter(Boolean);
            if (hostParams.length > 1) return null;
            if (hostParams.length === 1) {
                if (url.hostname && !isLocalHost(url.hostname)) return null;
                return hostParams[0];
            }
            return url.hostname || null;
        } catch {
            return null;
        }
    }
    return source.DB_HOST?.trim() || null;
}

/**
 * Why the tester seed must not run, or null when it may. It creates or resets
 * a super_admin, so it runs only in local development against a database on
 * this machine, whatever NODE_ENV says.
 */
export function testerSeedRefusal(source: NodeJS.ProcessEnv = process.env): string | null {
    if (!allowsLocalRegulatoryBootstrap(source)) {
        return 'The tester seed runs only in local development or test (NODE_ENV development/test, not on Vercel).';
    }
    const host = databaseHost(source);
    if (!host || !isLocalHost(host)) {
        return 'The tester seed runs only against a database on this machine (localhost, 127.0.0.1 or ::1).';
    }
    return null;
}
