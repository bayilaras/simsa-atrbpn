// API Configuration
import { clearOfflineStorage } from '../lib/offline-storage';
import { API_BASE_URL } from '../lib/api-url';
import { alamatMasukSetelahSesiDitolak, catatKontakServer, ingatHalamanKembali } from '../lib/sesi-masuk';
import { gabungPesanValidasi } from '../lib/pesan-galat';

// Cadangan bila server tidak mengirim pesan; tidak menampilkan kode HTTP.
function pesanStatusHttp(status) {
    if (status === 404) return 'Data atau alamat yang diminta tidak ditemukan.';
    if (status === 409) return 'Data sudah berubah. Muat ulang halaman, lalu coba lagi.';
    if (status === 413) return 'Ukuran data melebihi batas yang diizinkan.';
    return 'Permintaan tidak dapat diproses. Periksa isian Anda, lalu coba lagi.';
}

export { API_BASE_URL };

// Read a cookie value by name
function getCookie(name) {
    if (typeof document === 'undefined') return null;
    const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    if (!match) return null;
    try {
        return decodeURIComponent(match[2]);
    } catch {
        return null;
    }
}

function getCsrfCookieToken() {
    const token = getCookie('csrf-token');
    return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

// Generic API client with auth support, global error handling, CSRF protection, and retry logic
const STATE_CHANGING_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
const SAFE_METHODS = ['GET', 'HEAD'];
export const DEFAULT_API_TIMEOUT_MS = 30_000;
export const FILE_API_TIMEOUT_MS = 120_000;
const MAX_API_TIMEOUT_MS = 300_000;

function timeoutError(timeoutMs, mutationOutcomeUnknown = false) {
    const error = new Error(mutationOutcomeUnknown
        ? 'Waktu tunggu permintaan habis. Hasil penyimpanan belum dapat dipastikan. Periksa data terbaru sebelum mengulangi tindakan.'
        : 'Waktu tunggu permintaan habis. Periksa koneksi Anda dan coba lagi.');
    error.name = 'TimeoutError';
    error.code = 'REQUEST_TIMEOUT';
    error.timeoutMs = timeoutMs;
    error.mutationOutcomeUnknown = mutationOutcomeUnknown;
    return error;
}

function createRequestScope(timeoutMs, parentSignal, unknownOutcome = () => false) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_API_TIMEOUT_MS) {
        throw new TypeError(`timeoutMs harus antara 1 dan ${MAX_API_TIMEOUT_MS}.`);
    }
    const controller = new AbortController();
    const abortFromParent = () => controller.abort(parentSignal.reason);
    let timer;
    const dispose = () => {
        clearTimeout(timer);
        parentSignal?.removeEventListener('abort', abortFromParent);
    };
    if (parentSignal?.aborted) abortFromParent();
    else {
        parentSignal?.addEventListener('abort', abortFromParent, { once: true });
        timer = setTimeout(() => controller.abort(timeoutError(timeoutMs, unknownOutcome())), timeoutMs);
    }
    controller.signal.addEventListener('abort', dispose, { once: true });
    return {
        signal: controller.signal,
        abort: reason => controller.abort(reason),
        dispose,
        run(operation) {
            controller.signal.throwIfAborted();
            // Response parsers may not honor a signal. Racing every awaited
            // stage also bounds those promises, while fetch
            // receives the signal to terminate the actual network operation.
            return new Promise((resolve, reject) => {
                const abort = () => reject(controller.signal.reason);
                controller.signal.addEventListener('abort', abort, { once: true });
                try {
                    Promise.resolve(operation()).then(resolve, reject)
                        .finally(() => controller.signal.removeEventListener('abort', abort));
                } catch (error) {
                    controller.signal.removeEventListener('abort', abort);
                    reject(error);
                }
            });
        },
    };
}

function retryDelay(milliseconds, signal) {
    return new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(signal.reason); };
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, milliseconds);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
    });
}

// Raw responses remain lazy: callers can inspect headers and apply their own
// byte limits. The original request deadline continues through stream reads and
// body methods instead of ending as soon as the response headers arrive.
function boundedResponse(response, scope) {
    const methods = new Set(['blob', 'json', 'text', 'arrayBuffer', 'formData']);
    const body = response.body;
    const wrappedBody = body?.getReader ? new Proxy(body, {
        get(target, key) {
            if (key === 'getReader') return (...args) => {
                const reader = target.getReader(...args);
                let cancellation;
                const cancel = (...cancelArgs) => {
                    if (!cancellation) {
                        try { cancellation = Promise.resolve(reader.cancel(...cancelArgs)); }
                        catch (error) { cancellation = Promise.reject(error); }
                        cancellation.catch(() => {});
                    }
                    return cancellation;
                };
                return new Proxy(reader, {
                    get(readerTarget, readerKey) {
                        if (readerKey === 'read') return async (...readArgs) => {
                            try {
                                const result = await scope.run(() => readerTarget.read(...readArgs));
                                if (result.done) scope.dispose();
                                return result;
                            } catch (error) {
                                // Do not await a broken transport's cancellation.
                                cancel(error);
                                scope.abort(error);
                                throw error;
                            }
                        };
                        if (readerKey === 'cancel') return async (...cancelArgs) => {
                            const result = cancel(...cancelArgs);
                            try { return await scope.run(() => result); }
                            finally { scope.dispose(); }
                        };
                        const value = Reflect.get(readerTarget, readerKey, readerTarget);
                        return typeof value === 'function' ? value.bind(readerTarget) : value;
                    },
                });
            };
            if (key === 'cancel') return async (...args) => {
                const result = Promise.resolve().then(() => target.cancel(...args));
                result.catch(() => {});
                try { return await scope.run(() => result); }
                finally { scope.dispose(); }
            };
            const value = Reflect.get(target, key, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    }) : body;
    return new Proxy(response, {
        get(target, key) {
            if (key === 'body') return wrappedBody;
            if (methods.has(key)) return (...args) => scope.run(() => target[key](...args)).finally(scope.dispose);
            const value = Reflect.get(target, key, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}
function createApiError(message, response, body = {}) {
    const error = new Error(message);
    error.status = response.status;
    if (typeof body?.code === 'string' && body.code) {
        error.code = body.code;
    }
    const headerRetryAfter = response.headers?.get?.('Retry-After');
    const numericHeaderRetry = headerRetryAfter != null && headerRetryAfter !== '' ? Number(headerRetryAfter) : NaN;
    if (Number.isFinite(body?.retryAfterSeconds) && body.retryAfterSeconds >= 0) {
        error.retryAfterSeconds = body.retryAfterSeconds;
    } else if (Number.isFinite(numericHeaderRetry) && numericHeaderRetry >= 0) {
        error.retryAfterSeconds = numericHeaderRetry;
    }
    error.details = body.details;
    error.data = body;
    // A number of existing consumers were originally written against Axios.
    // Keep its error shape available while exposing the simpler Error fields.
    error.response = {
        status: response.status,
        data: body,
        headers: response.headers,
    };
    return error;
}

export class ApiClient {
    constructor(baseUrl) {
        this.baseUrl = baseUrl;
        this._maxRetries = 1;
        this._retryDelayMs = 1000;
        this._csrfFetchPromise = null;
    }

    /**
     * Ensure a CSRF cookie exists before state-changing requests.
     * Auth routes bypass the CSRF cookie setter, so the cookie may not exist
     * if the user has only made auth calls so far. Every other /api response
     * sets it; /api/capabilities is static, unlike the readiness probe at
     * /api/health, which checks the database and Blob storage.
     */
    async _ensureCsrfToken() {
        if (getCsrfCookieToken()) return;

        // Avoid duplicate fetches if multiple requests happen concurrently
        if (!this._csrfFetchPromise) {
            const bootstrap = createRequestScope(DEFAULT_API_TIMEOUT_MS);
            this._csrfFetchPromise = bootstrap.run(() => fetch(`${this.baseUrl}/api/capabilities`, {
                method: 'GET',
                credentials: 'include',
                signal: bootstrap.signal,
            }))
                .catch(error => { if (bootstrap.signal.aborted) throw error; })
                .finally(() => { bootstrap.dispose(); this._csrfFetchPromise = null; });
        }
        await this._csrfFetchPromise;
    }

    async request(endpoint, options = {}, retryCount = 0) {
        const method = (options.method || 'GET').toUpperCase();
        const fileOperation = ['response', 'blob', 'arrayBuffer'].includes(options.responseType)
            || options.body instanceof FormData;
        let dispatched = false;
        const scope = createRequestScope(options.timeoutMs ?? (fileOperation ? FILE_API_TIMEOUT_MS : DEFAULT_API_TIMEOUT_MS),
            options.signal, () => dispatched && STATE_CHANGING_METHODS.includes(method));
        let bodyOwnedByCaller = false;
        try {
            const result = await this._request(endpoint, options, retryCount, scope, () => { dispatched = true; });
            if (options.responseType === 'response') {
                const response = boundedResponse(result, scope);
                bodyOwnedByCaller = true;
                return response;
            }
            return result;
        } finally {
            if (!bodyOwnedByCaller) scope.dispose();
        }
    }

    async _request(endpoint, options, retryCount, scope, onDispatch) {
        scope.signal.throwIfAborted();
        options.signal?.throwIfAborted();
        const url = `${this.baseUrl}${endpoint}`;
        const method = (options.method || 'GET').toUpperCase();
        const responseType = options.responseType || 'json';

        if (STATE_CHANGING_METHODS.includes(method)) {
            await scope.run(() => this._ensureCsrfToken());
        }

        // Read CSRF token from cookie and include in header
        const csrfToken = getCsrfCookieToken();

        const config = {
            ...options,
            signal: scope.signal,
            credentials: 'include', // Important for cookies/sessions
            // Record data must not stay in the browser's HTTP cache after
            // logout on a shared workstation (the API also sends no-store).
            // Reference catalogs may opt into 'no-cache': the browser keeps a
            // copy but revalidates it on every request (ETag -> 304).
            cache: options.cache === 'no-cache' ? 'no-cache' : 'no-store',
            headers: {
                'Content-Type': 'application/json',
                ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
                ...options.headers,
            },
        };
        // responseType is an ApiClient option, not part of the Fetch API.
        delete config.responseType;
        delete config.timeoutMs;

        if (options.body && typeof options.body === 'object') {
            config.body = JSON.stringify(options.body);
        }

        // For FormData, remove Content-Type so browser sets multipart boundary
        if (options.body instanceof FormData) {
            delete config.headers['Content-Type'];
            config.body = options.body;
        }

        let response;
        try {
            response = await scope.run(() => { onDispatch(); return fetch(url, config); });
        } catch (error) {
            // Cancellation is intentional, not a network outage. In particular,
            // never retry a document fetch after its viewer has been closed.
            if (scope.signal.aborted || error?.name === 'AbortError') throw error;
            // Network error (offline, DNS failure, etc.) — retry once.
            // Only safe/idempotent methods may be retried: a dropped connection can
            // happen after the server already processed a mutation, so re-sending a
            // POST/PUT/PATCH/DELETE would duplicate it.
            if (SAFE_METHODS.includes(method) && retryCount < this._maxRetries) {
                // Kata pencarian di kueri tidak ikut tercatat di konsol.
                console.warn(`[API] Network error on ${String(endpoint).split('?')[0]}, retrying in ${this._retryDelayMs}ms...`);
                await scope.run(() => retryDelay(this._retryDelayMs, scope.signal));
                return this._request(endpoint, options, retryCount + 1, scope, onDispatch);
            }
            const networkError = new Error(STATE_CHANGING_METHODS.includes(method)
                ? 'Koneksi terputus. Hasil penyimpanan belum dapat dipastikan. Periksa data terbaru sebelum mengulangi tindakan.'
                : 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.');
            networkError.code = 'NETWORK_ERROR';
            networkError.mutationOutcomeUnknown = STATE_CHANGING_METHODS.includes(method);
            throw networkError;
        }

        // Handle specific HTTP status codes globally
        if (!response.ok) {
            const errorBody = await scope.run(() => response.json().catch(() => ({})));

            // 401 Unauthorized — session expired or invalid
            if (response.status === 401) {
                console.warn('[API] Session expired — redirecting to login');
                // The login page explains a session that ended for lack of use.
                const loginUrl = alamatMasukSetelahSesiDitolak();
                // The same user returns to this page after signing in again; it
                // is kept in this tab's sessionStorage, never in the login URL.
                ingatHalamanKembali(window.location.pathname + window.location.search);
                // Purge legacy offline data before handing the workstation to a
                // subsequent user. This also covers server-side session expiry.
                try {
                    await scope.run(() => clearOfflineStorage());
                } finally {
                    window.location.href = loginUrl;
                }
                throw createApiError('Sesi telah berakhir. Silakan login kembali.', response, errorBody);
            }

            // 429 Too Many Requests — rate limited
            if (response.status === 429) {
                const retryAfter = response.headers.get('Retry-After')
                    ?? (Number.isFinite(errorBody?.retryAfterSeconds) ? String(errorBody.retryAfterSeconds) : null);
                const waitMsg = retryAfter ? ` Coba lagi setelah ${retryAfter} detik.` : ' Coba lagi nanti.';
                const rawServerMsg = typeof errorBody?.message === 'string' ? errorBody.message.trim() : '';
                const isGenericEnglishLimit = /^too many requests\b/i.test(rawServerMsg);
                const serverMsg = rawServerMsg && !isGenericEnglishLimit
                    ? rawServerMsg
                    : `Terlalu banyak permintaan.${waitMsg}`;
                throw createApiError(serverMsg, response, errorBody);
            }

            // 403 Forbidden
            if (response.status === 403) {
                throw createApiError(
                    errorBody.message || errorBody.error || 'Anda tidak memiliki izin untuk mengakses sumber ini.',
                    response,
                    errorBody,
                );
            }

            // 500+ Server Error
            if (response.status >= 500) {
                const serverMsg = errorBody.message || errorBody.error || '';
                throw createApiError(
                    serverMsg || 'Terjadi kesalahan pada server. Silakan coba lagi nanti.',
                    response,
                    errorBody,
                );
            }

            // Other errors. Preserve structured validation details so forms can
            // show actionable item-level feedback returned by the API; the
            // message itself names those fields for callers that only show text.
            const arrayErrors = Array.isArray(errorBody?.errors)
                ? errorBody.errors
                    .map((item) => (typeof item === 'string' ? item : item?.message))
                    .filter((item) => typeof item === 'string' && item.trim())
                    .join('; ')
                : '';
            throw createApiError(
                gabungPesanValidasi(errorBody.message || errorBody.error || arrayErrors, errorBody.details)
                    || pesanStatusHttp(response.status),
                response,
                errorBody,
            );
        }

        catatKontakServer();

        // File consumers sometimes need Content-Disposition or a bounded stream.
        // Return it only after applying the same auth/error handling as JSON.
        if (responseType === 'response') return response;
        if (responseType === 'blob') return scope.run(() => response.blob());
        if (responseType === 'arrayBuffer') return scope.run(() => response.arrayBuffer());
        if (responseType === 'text') return scope.run(() => response.text());
        if (response.status === 204) return null;
        try {
            return await scope.run(() => response.json());
        } catch (error) {
            if (scope.signal.aborted || error?.name === 'AbortError') throw error;
            // Jawaban 200 yang bukan JSON, mis. halaman masuk proxy jaringan
            // kantor: pengguna mendapat penjelasan, bukan pesan SyntaxError.
            const bukanJson = new Error('Server mengirim jawaban yang tidak dapat dibaca. Periksa koneksi jaringan (misalnya halaman masuk proxy atau Wi-Fi), lalu muat ulang halaman.', { cause: error });
            bukanJson.code = 'INVALID_RESPONSE';
            bukanJson.status = response.status;
            throw bukanJson;
        }
    }

    get(endpoint, params = {}, options = {}) {
        // Filter out undefined, null, and empty string values to prevent sending them as string literals
        const filteredParams = Object.fromEntries(
            Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
        );
        const query = new URLSearchParams(filteredParams).toString();
        const url = query ? `${endpoint}?${query}` : endpoint;
        return this.request(url, { ...options, method: 'GET' });
    }

    post(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'POST', body });
    }

    put(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'PUT', body });
    }

    patch(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'PATCH', body });
    }

    delete(endpoint, body, options = {}) {
        return this.request(endpoint, { ...options, method: 'DELETE', body });
    }
}

export const api = new ApiClient(API_BASE_URL);
export default api;
