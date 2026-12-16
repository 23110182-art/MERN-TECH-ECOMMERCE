import axiosClient from '../../../services/axiosClient.js';

export const hqService = {
  async getCommandCenter(params = {}) {
    const response = await axiosClient.get('/hq/command-center', { params });
    return response?.data || response;
  },

  async getThresholds(params = {}) {
    const response = await axiosClient.get('/hq/supply-chain/thresholds', { params });
    return response?.data || response;
  },

  async updateThresholds(items) {
    const response = await axiosClient.patch('/hq/supply-chain/thresholds', { items });
    return response?.data || response;
  },

  async getReplenishmentSuggestions() {
    const response = await axiosClient.get('/hq/supply-chain/replenishment-suggestions');
    return response?.data || response;
  },

  async executeAutoReplenishment(payload) {
    const response = await axiosClient.post('/hq/supply-chain/replenish', payload);
    return response?.data || response;
  },

  async executeBatchReplenishment(payload) {
    const response = await axiosClient.post('/hq/supply-chain/replenish-batch', payload);
    return response?.data || response;
  },

  async getDeadStockSuggestions(agedDays = 30) {
    const response = await axiosClient.get('/hq/supply-chain/dead-stock-suggestions', {
      params: { agedDays }
    });
    return response?.data || response;
  },

  async executeDeadStockRebalance(payload) {
    const response = await axiosClient.post('/hq/supply-chain/rebalance', payload);
    return response?.data || response;
  },

  async getConsolidatedPnl(params = {}) {
    const response = await axiosClient.get('/hq/finance/pnl', { params });
    return response?.data || response;
  },

  async getPnlBranchDetails(params = {}) {
    const response = await axiosClient.get('/hq/finance/pnl/branch-details', { params });
    return response?.data || response;
  },

  async getExpenses(params = {}) {
    const response = await axiosClient.get('/hq/finance/expenses', { params });
    return response?.data || response;
  },

  async createExpense(payload) {
    const response = await axiosClient.post('/hq/finance/expenses', payload);
    return response?.data || response;
  },

  async getDemandForecast(params = {}) {
    const response = await axiosClient.get('/hq/bi/demand-forecast', { params });
    return response?.data || response;
  }
};

export default hqService;
