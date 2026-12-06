import api from './api';
import { getDraftSessionId } from '@/lib/memory-drafts';
import { UNIT_KERJA_CHANGED_EVENT, mintaSegarkanUnitKerja } from '@/lib/unit-kerja-events';

const API_BASE = '/api/settings';
export const PREFERENCES_CHANGED_EVENT = 'simsa-preferences-changed';
export { UNIT_KERJA_CHANGED_EVENT };

// The plain unit list is the same for every user, and many pages and hooks
// request it on mount. One request is shared for five minutes within an app
// session; sign-out and session expiry start a new session (memory-drafts),
// and creating or editing a unit drops it. Filtered requests such as
// { editable: true } are never cached, and a failed request is not reused.
const UNIT_KERJA_CACHE_MS = 5 * 60 * 1000;
let unitKerjaCache = null;

function clearUnitKerjaCache() {
    unitKerjaCache = null;
}

function getAllUnitKerja(params = {}) {
    if (params && Object.keys(params).length > 0) return api.get(`${API_BASE}/unit-kerja`, params);
    const session = getDraftSessionId();
    if (unitKerjaCache?.session === session && unitKerjaCache.expiresAt > Date.now()) {
        return unitKerjaCache.promise;
    }
    const promise = api.get(`${API_BASE}/unit-kerja`, {});
    const entry = { session, expiresAt: Date.now() + UNIT_KERJA_CACHE_MS, promise };
    unitKerjaCache = entry;
    promise.catch(() => {
        if (unitKerjaCache === entry) clearUnitKerjaCache();
    });
    return promise;
}

async function changeUnitKerja(request) {
    try {
        const result = await request();
        clearUnitKerjaCache();
        mintaSegarkanUnitKerja();
        return result;
    } catch (error) {
        clearUnitKerjaCache();
        throw error;
    }
}

// The header and the notification hook both read preferences when the app
// shell mounts. Callers within ten seconds share one request (in flight or
// just answered); saving preferences, a failed request, and a new app session
// (sign-out, session expiry) drop it.
const PREFERENCES_CACHE_MS = 10 * 1000;
let preferencesCache = null;

function getPreferences() {
    const session = getDraftSessionId();
    if (preferencesCache?.session === session && preferencesCache.expiresAt > Date.now()) {
        return preferencesCache.promise;
    }
    const promise = api.get(`${API_BASE}/preferences`);
    const entry = { session, expiresAt: Date.now() + PREFERENCES_CACHE_MS, promise };
    preferencesCache = entry;
    promise.catch(() => {
        if (preferencesCache === entry) preferencesCache = null;
    });
    return promise;
}

// The API rejects any key it does not accept, while the GET response also
// carries read-only fields such as updatedAt.
const EDITABLE_PREFERENCE_KEYS = ['theme', 'language', 'notificationsEnabled', 'emailNotifications'];

function pickEditablePreferences(data) {
    return Object.fromEntries(
        EDITABLE_PREFERENCE_KEYS
            .filter((key) => data?.[key] !== undefined)
            .map((key) => [key, data[key]]),
    );
}

export const settingsService = {
    // Profile
    getProfile: () => api.get(`${API_BASE}/profile`),
    updateProfile: (data) => api.put(`${API_BASE}/profile`, data),

    // Unit Kerja
    getAllUnitKerja,
    getUnitKerja: (id) => api.get(`${API_BASE}/unit-kerja/${encodeURIComponent(id)}`),
    updateUnitKerja: (id, data) => changeUnitKerja(() => api.put(`${API_BASE}/unit-kerja/${encodeURIComponent(id)}`, data)),
    createUnitKerja: (data) => changeUnitKerja(() => api.post(`${API_BASE}/unit-kerja`, data)),

    // Surat Templates
    getSuratTemplates: (unitKerjaId) => api.get(`${API_BASE}/surat-templates`, { unitKerjaId }),
    updateSuratTemplates: (unitKerjaId, data) => api.put(`${API_BASE}/surat-templates`, {
        ...data,
        unitKerjaId,
    }),

    // Preferences
    getPreferences,
    updatePreferences: async (data) => {
        preferencesCache = null;
        const preferences = await api.put(`${API_BASE}/preferences`, pickEditablePreferences(data));
        preferencesCache = null;
        window.dispatchEvent(new CustomEvent(PREFERENCES_CHANGED_EVENT, { detail: preferences }));
        return preferences;
    },
};

export default settingsService;
