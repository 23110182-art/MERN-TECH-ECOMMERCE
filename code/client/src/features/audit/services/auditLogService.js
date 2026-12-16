import apiClient from '../../../services/api';

export const auditLogService = {
  getLogs: async (params = {}) => {
    const res = await apiClient.get('/audit-logs', { params });
    return res?.data || { logs: [], pagination: {} };
  },

  getStats: async () => {
    const res = await apiClient.get('/audit-logs/stats');
    return res?.data || {};
  },

  getLogById: async (id) => {
    try {
      const res = await apiClient.get(`/audit-logs/${id}`);
      return res?.data || null;
    } catch {
      return null;
    }
  },

  getEntityTimeline: async (model, entityId) => {
    try {
      const res = await apiClient.get(`/audit-logs/entity/${model}/${entityId}`);
      return res?.data?.timeline || [];
    } catch {
      return [];
    }
  }
};

export default auditLogService;
