import { createAuthClient } from 'better-auth/react';
import { normalizeApiBaseUrl } from './api-url';

const API_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_URL, window.location.origin);
const AUTH_REQUEST_TIMEOUT_MS = 15_000;

export const authClient = createAuthClient({
    baseURL: API_URL,
    fetchOptions: {
        customFetchImpl: (input, init = {}) => {
            if (init.signal || typeof AbortSignal?.timeout !== 'function') {
                return fetch(input, init);
            }
            return fetch(input, { ...init, signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS) });
        },
    },
});

export default authClient;
