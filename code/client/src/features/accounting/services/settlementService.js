import axiosClient from '../../../services/axiosClient.js';

export const settlementService = {
  // Lấy danh sách bù trừ đối soát liên chi nhánh
  getSettlements: async (params = {}) => {
    const res = await axiosClient.get('/settlements', { params });
    return res?.data || { settlements: [], pagination: {} };
  },

  // Super Admin xác nhận thanh toán bù trừ cho chi nhánh
  settlePayment: async (settlementId, data = {}) => {
    const res = await axiosClient.post(`/settlements/${settlementId}/settle`, data);
    return res?.data?.settlement || res?.settlement || null;
  },

  // Super Admin duyệt thanh toán bù trừ hàng loạt
  batchSettle: async (data = {}) => {
    const res = await axiosClient.post('/settlements/batch-settle', data);
    return res?.data || null;
  },

  // Chi nhánh báo sai lệch sau khi HQ đánh dấu đã bù trừ
  reportDiscrepancy: async (settlementId, data = {}) => {
    const res = await axiosClient.post(`/settlements/${settlementId}/report-discrepancy`, data);
    return res?.data?.settlement || null;
  },

  // Super Admin xác nhận đã xử lý sai lệch đối soát
  resolveDiscrepancy: async (settlementId, data = {}) => {
    const res = await axiosClient.patch(`/settlements/${settlementId}/resolve-discrepancy`, data);
    return res?.data?.settlement || null;
  }
};

export default settlementService;
