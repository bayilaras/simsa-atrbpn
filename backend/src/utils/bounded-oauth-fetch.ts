const GOOGLE_OAUTH_HOSTS = new Set([
    'oauth2.googleapis.com',
    'www.googleapis.com',
]);
const GOOGLE_OAUTH_TIMEOUT_MS = 10_000;
const GOOGLE_OAUTH_MAX_RESPONSE_BYTES = 256 * 1024;

let installed = false;

function isGoogleOAuthUrl(input: Parameters<typeof fetch>[0]): boolean {
    try {
        const raw = typeof input === 'string'
            ? input
            : input instanceof URL
                ? input.toString()
                : input.url;
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:') return false;
        if (parsed.hostname === 'oauth2.googleapis.com') return true;
        return parsed.hostname === 'www.googleapis.com' && parsed.pathname.startsWith('/oauth2/');
    } catch {
        return false;
    }
}

export function createBoundedGoogleOAuthFetch(baseFetch: typeof fetch): typeof fetch {
    return async (input, init) => {
        if (!isGoogleOAuthUrl(input)) {
            return baseFetch(input, init);
        }

        const controller = new AbortController();
        const timer = setTimeout(() => {
            controller.abort(new Error('Google OAuth upstream request timed out'));
        }, GOOGLE_OAUTH_TIMEOUT_MS);
        timer.unref?.();

        const externalSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        const signal = externalSignal
            ? AbortSignal.any([externalSignal, controller.signal])
            : controller.signal;

        try {
            const response = await baseFetch(input, { ...init, signal });
            const declaredLength = response.headers.get('content-length');
            if (declaredLength !== null) {
                const parsedLength = Number(declaredLength);
                if (Number.isFinite(parsedLength) && parsedLength > GOOGLE_OAUTH_MAX_RESPONSE_BYTES) {
                    controller.abort();
                    void response.body?.cancel().catch(() => undefined);
                    throw new Error('Google OAuth upstream response exceeded size limit');
                }
            }
            if (!response.body) return response;

            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let totalBytes = 0;
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    totalBytes += value.byteLength;
                    if (totalBytes > GOOGLE_OAUTH_MAX_RESPONSE_BYTES) {
                        controller.abort();
                        void reader.cancel().catch(() => undefined);
                        throw new Error('Google OAuth upstream response exceeded size limit');
                    }
                    chunks.push(value);
                }
            } finally {
                reader.releaseLock();
            }

            const body = Buffer.concat(chunks, totalBytes);
            const headers = new Headers(response.headers);
            headers.delete('content-encoding');
            headers.delete('content-length');
            return new Response(body, {
                status: response.status,
                statusText: response.statusText,
                headers,
            });
        } finally {
            clearTimeout(timer);
        }
    };
}

export function installBoundedGoogleOAuthFetch(): void {
    if (installed || typeof globalThis.fetch !== 'function') return;
    installed = true;
    globalThis.fetch = createBoundedGoogleOAuthFetch(globalThis.fetch.bind(globalThis));
}
