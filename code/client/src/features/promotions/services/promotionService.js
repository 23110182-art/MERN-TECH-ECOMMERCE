import axiosClient from '../../../services/axiosClient.js';

export const promotionService = {
  async campaigns(signal) {
    const response = await axiosClient.get('/promotions/campaigns', { signal });
    return response.data.campaigns;
  },
  async quote(payload, signal) {
    const response = await axiosClient.post('/promotions/quote', payload, { signal });
    return response.data.quote;
  },
  async list(params) {
    const response = await axiosClient.get('/promotions/admin', { params });
    return response.data;
  },
  async save(payload, id) {
    const response = id
      ? await axiosClient.put(`/promotions/admin/${id}`, payload)
      : await axiosClient.post('/promotions/admin', payload);
    return response.data.promotion;
  },
  async usage(id, page = 1) {
    const response = await axiosClient.get(`/promotions/admin/${id}/usage`, { params: { page } });
    return response.data;
  },
  async remove(id) {
    const response = await axiosClient.delete(`/promotions/admin/${id}`);
    return response.data;
  }
};
