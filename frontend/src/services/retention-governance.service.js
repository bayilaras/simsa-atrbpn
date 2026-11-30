import api from './api';

const BASE = '/api/retention-governance';

const retentionGovernanceService = {
    listAppraisals(params = {}) {
        return api.get(`${BASE}/appraisals`, params);
    },
    getAppraisal(id) {
        return api.get(`${BASE}/appraisals/${encodeURIComponent(id)}`);
    },
    createAppraisal(data) {
        return api.post(`${BASE}/appraisals`, data);
    },
    addEvidence(id, data) {
        return api.post(`${BASE}/appraisals/${encodeURIComponent(id)}/evidence`, data);
    },
    submitAppraisal(id) {
        return api.post(`${BASE}/appraisals/${encodeURIComponent(id)}/submit`, {});
    },
    approveAppraisal(id, reason) {
        return api.post(`${BASE}/appraisals/${encodeURIComponent(id)}/approve`, { reason });
    },
    rejectAppraisal(id, reason) {
        return api.post(`${BASE}/appraisals/${encodeURIComponent(id)}/reject`, { reason });
    },
    listRetentionEvents(params = {}) {
        return api.get(`${BASE}/retention-events`, params);
    },
    listArchiveRetentionEvents(arsipId) {
        return api.get(`${BASE}/archives/${encodeURIComponent(arsipId)}/retention-events`);
    },
    createRetentionEvent(data) {
        return api.post(`${BASE}/retention-events`, data);
    },
    verifyRetentionEvent(id, data) {
        return api.post(`${BASE}/retention-events/${encodeURIComponent(id)}/verify`, data);
    },
    listPermanentTransfers(params = {}) {
        return api.get(`${BASE}/permanent-transfers`, params);
    },
    getPermanentTransfer(id) {
        return api.get(`${BASE}/permanent-transfers/${encodeURIComponent(id)}`);
    },
    createPermanentTransfer(data) {
        return api.post(`${BASE}/permanent-transfers`, data);
    },
    recordHandover(id, data) {
        return api.post(`${BASE}/permanent-transfers/${encodeURIComponent(id)}/handover`, data);
    },
    recordAcknowledgement(id, data) {
        return api.post(`${BASE}/permanent-transfers/${encodeURIComponent(id)}/acknowledge`, data);
    },
    requestPermanentTransferCancellation(id, reason) {
        return api.post(`${BASE}/permanent-transfers/${encodeURIComponent(id)}/cancellations`, { reason });
    },
    reviewPermanentTransferCancellation(id, requestId, data) {
        return api.post(
            `${BASE}/permanent-transfers/${encodeURIComponent(id)}/cancellations/${encodeURIComponent(requestId)}/review`,
            data,
        );
    },
};

export default retentionGovernanceService;
