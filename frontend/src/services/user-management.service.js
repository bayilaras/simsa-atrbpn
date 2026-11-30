import api from './api';

const userManagementService = {
    /**
     * List all users with filters
     */
    async listUsers(params = {}) {
        const searchParams = new URLSearchParams();
        if (params.search) searchParams.set('search', params.search);
        if (params.role) searchParams.set('role', params.role);
        if (params.unitKerjaId) searchParams.set('unitKerjaId', params.unitKerjaId);
        if (params.isActive !== undefined) searchParams.set('isActive', String(params.isActive));
        if (params.page) searchParams.set('page', String(params.page));
        if (params.limit) searchParams.set('limit', String(params.limit));

        const query = searchParams.toString();
        const response = await api.get(`/api/users${query ? `?${query}` : ''}`);
        return response;
    },

    /**
     * Create a new user (Super Admin only)
     */
    async createUser(data) {
        const response = await api.post('/api/users', data);
        return response;
    },

    /**
     * Get user by ID
     */
    async getUserById(userId) {
        const response = await api.get(`/api/users/${encodeURIComponent(userId)}`);
        return response;
    },

    /**
     * Update user (role, unitKerjaId, isActive)
     */
    async updateUser(userId, data) {
        const response = await api.put(`/api/users/${encodeURIComponent(userId)}`, data);
        return response;
    },

    /**
     * Set a new email+password credential for another user (Super Admin only).
     * The server revokes all of that user's sessions.
     */
    async resetPassword(userId, newPassword) {
        const response = await api.post(`/api/users/${encodeURIComponent(userId)}/password`, { newPassword });
        return response;
    },

    /**
     * Deactivate user (soft delete)
     */
    async deactivateUser(userId) {
        const response = await api.delete(`/api/users/${encodeURIComponent(userId)}`);
        return response;
    },

    /**
     * Get available roles
     */
    async getRoles() {
        const response = await api.get('/api/users/roles');
        return response;
    },

    /**
     * Get available unit kerja for assignment
     */
    async getUnitKerja() {
        const response = await api.get('/api/users/unit-kerja');
        return response;
    },
};

export default userManagementService;
