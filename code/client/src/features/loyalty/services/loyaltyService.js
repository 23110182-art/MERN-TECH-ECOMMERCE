import axiosClient from '../../../services/axiosClient.js';

export const loyaltyService = {
  async getPublicProgram() {
    const response = await axiosClient.get('/loyalty/program');
    return response.data.program;
  },
  async getWallet(page = 1) {
    const response = await axiosClient.get('/loyalty/wallet', { params: { page } });
    return response.data;
  },
  async redeem(rewardId, requestId) {
    const response = await axiosClient.post('/loyalty/redeem', { rewardId, requestId });
    return response.data.entry;
  },
  async getAdmin() {
    const response = await axiosClient.get('/loyalty/admin');
    return response.data;
  },
  async updateProgram(program) {
    const response = await axiosClient.put('/loyalty/admin/program', program);
    return response.data.program;
  },
  async saveReward(id, reward) {
    const response = id
      ? await axiosClient.put(`/loyalty/admin/rewards/${id}`, reward)
      : await axiosClient.post('/loyalty/admin/rewards', reward);
    return response.data.reward;
  },
  async deleteReward(id) {
    const response = await axiosClient.delete(`/loyalty/admin/rewards/${id}`);
    return response.data;
  },
  async listAccounts(params = {}) {
    const response = await axiosClient.get('/loyalty/admin/accounts', { params });
    return response.data;
  },
  async adjustPoints(customerId, payload) {
    const response = await axiosClient.post(`/loyalty/admin/accounts/${customerId}/adjust`, payload);
    return response.data;
  }
};
