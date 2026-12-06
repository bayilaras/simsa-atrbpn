import api from './api';

const API_BASE = '/api/regulatory-rule-sets';

const regulatoryRuleSetService = {
    list(params = {}) {
        return api.get(API_BASE, params);
    },

    getActive(instrumentType) {
        return api.get(`${API_BASE}/active/${encodeURIComponent(instrumentType)}`);
    },

    getById(id) {
        return api.get(`${API_BASE}/${encodeURIComponent(id)}`);
    },

    cloneActive(instrumentType, data) {
        return api.post(`${API_BASE}/${encodeURIComponent(instrumentType)}/clone-active`, data);
    },

    validateDraft(id) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/validate`, {});
    },

    importItems(id, items) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/items/import`, { items }, { timeoutMs: 120_000 });
    },

    activate(id) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/activate`, {});
    },

    verifySourceDocument(id, file) {
        const body = new FormData();
        body.append('file', file);
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/source-document/verify`, body);
    },

    verifySourceDocumentFromBlob(id, blobUrl, originalFileName) {
        // Retrieval and PDF inspection may use the full 300s server runtime.
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/source-document/verify-blob`, {
            blobUrl,
            originalFileName,
        }, { timeoutMs: 300_000 });
    },

    async fetchSourceDocument(id, { download = false } = {}) {
        const response = await api.get(
            `${API_BASE}/${encodeURIComponent(id)}/source-document`,
            download ? { download: 1 } : {},
            { responseType: 'response' },
        );
        const disposition = response.headers.get('Content-Disposition') || '';
        const encodedMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
        const plainMatch = disposition.match(/filename="([^"]+)"/i);
        let fileName = plainMatch?.[1] || 'sumber-aturan.pdf';
        if (encodedMatch) {
            try {
                fileName = decodeURIComponent(encodedMatch[1]);
            } catch {
                // Retain the safe ASCII filename from the response header.
            }
        }
        return { blob: await response.blob(), fileName };
    },

    saveCompletenessManifest(id, manifest) {
        return api.put(`${API_BASE}/${encodeURIComponent(id)}/completeness-manifest`, manifest);
    },

    generateImpactReport(id) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/impact-report`, {});
    },

    submit(id, note) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/submit`, { note });
    },

    review(id, note) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/review`, { note });
    },

    approve(id, note) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/approve`, { note });
    },

    returnToDraft(id, note) {
        return api.post(`${API_BASE}/${encodeURIComponent(id)}/return-to-draft`, { note });
    },

    listEvents(id, params = {}) {
        return api.get(`${API_BASE}/${encodeURIComponent(id)}/events`, params);
    },

    verifyEventIntegrity(id) {
        return api.get(`${API_BASE}/${encodeURIComponent(id)}/events/integrity`);
    },
};

export default regulatoryRuleSetService;
