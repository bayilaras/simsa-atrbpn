import api from './api';

function withUnit(path, unitKerjaId) {
    if (!unitKerjaId) return path;
    return `${path}?${new URLSearchParams({ unitKerjaId }).toString()}`;
}

const srikandiService = {
    status(options = {}) {
        return api.get('/api/integrations/srikandi/status', {}, options);
    },

    list(params = {}, options = {}) {
        return api.get('/api/integrations/srikandi/outbox', params, options);
    },

    dispatch(id, unitKerjaId) {
        return api.post(withUnit(`/api/integrations/srikandi/outbox/${encodeURIComponent(id)}/dispatch`, unitKerjaId), {});
    },

    retry(id, unitKerjaId, reason) {
        return api.post(withUnit(`/api/integrations/srikandi/outbox/${encodeURIComponent(id)}/retry`, unitKerjaId), { reason });
    },

    dispatchDue(unitKerjaId, limit = 1) {
        const trimmedUnit = typeof unitKerjaId === 'string' ? unitKerjaId.trim() : '';
        return api.post('/api/integrations/srikandi/dispatch-due', {
            ...(trimmedUnit ? { unitKerjaId: trimmedUnit } : {}),
            limit,
        });
    },
};

export default srikandiService;
