import axiosClient from '../../../services/axiosClient.js';

export const orderService = {
  recordCancelledRefund: async (orderId, reference) => {
    const response = await axiosClient.patch(`/orders/${orderId}/refund-cancelled`, { reference });
    return response?.data?.order;
  },

  getMyOrders: async (query = {}) => {
    try {
      const queryString = new URLSearchParams(query).toString();
      const endpoint = `/orders/my-orders${queryString ? `?${queryString}` : '?limit=50'}`;
      const response = await axiosClient.get(endpoint);
      return response?.data?.orders || [];
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[orderService.getMyOrders] Failed fetching live orders:', err?.message);
      }
      throw err;
    }
  },

  getMyOrderDetail: async (id) => {
    try {
      const response = await axiosClient.get(`/orders/my-orders/${id}`);
      return response?.data?.order || null;
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn(`[orderService.getMyOrderDetail] Failed fetching order ${id}:`, err?.message);
      }
      throw err;
    }
  },

  getBranchOrders: async (params = {}) => {
    try {
      const cleanParams = Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'ALL')
      );
      const queryString = new URLSearchParams(cleanParams).toString();
      const endpoint = `/orders/branch${queryString ? `?${queryString}` : ''}`;
      const response = await axiosClient.get(endpoint);
      return response?.data?.orders || [];
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[orderService.getBranchOrders] Failed fetching branch orders:', err?.message);
      }
      throw err;
    }
  },

  getBranchOrdersPaginated: async (params = {}) => {
    const cleanParams = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'ALL')
    );
    const queryString = new URLSearchParams(cleanParams).toString();
    const endpoint = `/orders/branch${queryString ? `?${queryString}` : ''}`;
    const response = await axiosClient.get(endpoint);
    return {
      orders: response?.data?.orders || [],
      summary: response?.data?.summary || null,
      meta: response?.meta || { page: 1, limit: 10, total: 0, totalPages: 1 }
    };
  },

  getOrderById: async (orderId, params = {}) => {
    const orders = await orderService.getBranchOrders({ limit: 200, ...params });
    return (orders || []).find((o) => String(o._id) === String(orderId)) || null;
  },

  createB2cOrder: async (payload) => {
    const response = await axiosClient.post('/orders/b2c/checkout', payload);
    return response?.data?.order || response?.data;
  },

  createVnpayUrl: async (orderId) => {
    const response = await axiosClient.post(`/orders/${orderId}/vnpay-url`);
    return response?.data || response;
  },

  allocateOrder: async (orderId, branchId) => {
    const response = await axiosClient.patch(`/orders/${orderId}/allocate`, { branchId });
    return response?.data?.order || response?.data;
  },

  trackOrderPublic: async (orderCode, phone) => {
    const response = await axiosClient.get('/orders/track', {
      params: { orderCode, phone }
    });
    return response?.data?.order || response?.data;
  },

  dispatchOrder: async (orderId, serials = [], orderStatus = undefined) => {
    const response = await axiosClient.patch(`/orders/${orderId}/dispatch`, {
      serials,
      ...(orderStatus ? { orderStatus } : {}),
    });
    return response?.data?.order || response?.data;
  },

  completeOrder: async (orderId, payload = {}) => {
    const response = await axiosClient.patch(`/orders/${orderId}/complete`, payload);
    return response?.data?.order || response?.data;
  },

  shipOrder: async (orderId) => {
    const response = await axiosClient.patch(`/orders/${orderId}/ship`);
    return response?.data?.order || response?.data;
  },

  cancelMyOrder: async (orderId, reason = '') => {
    const response = await axiosClient.patch(`/orders/my-orders/${orderId}/cancel`, {
      ...(reason ? { reason } : {})
    });
    return response?.data?.order || response?.data;
  },

  updateMyShippingAddress: async (orderId, payload) => {
    const response = await axiosClient.patch(`/orders/my-orders/${orderId}/shipping-address`, payload);
    return response?.data?.order || response?.data;
  },

  cancelOrder: async (orderId, reason) => {
    const response = await axiosClient.patch(`/orders/${orderId}/cancel`, { reason });
    return response?.data?.order || response?.data;
  },

  exchangeSku: async (orderId, payload) => {
    const response = await axiosClient.patch(`/orders/${orderId}/exchange-sku`, payload);
    return response?.data?.data || response?.data;
  },

  returnOrder: async (orderId, payload) => {
    const response = await axiosClient.post(`/orders/${orderId}/return`, payload);
    return response?.data || response;
  },

  posExchangeOrder: async (orderId, payload) => {
    const response = await axiosClient.post(`/orders/${orderId}/pos-exchange`, payload);
    return response?.data?.data || response?.data || response;
  },

  getBranchAlerts: async (params = {}) => {
    const cleanParams = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const queryString = new URLSearchParams(cleanParams).toString();
    const endpoint = `/orders/branch/alerts${queryString ? `?${queryString}` : ''}`;
    const response = await axiosClient.get(endpoint);
    return response?.data || { pendingCount: 0, newCount: 0, processingCount: 0, alerts: [] };
  },

  getPickPackSlip: async (orderId) => {
    const response = await axiosClient.get(`/orders/${orderId}/pick-pack`);
    return response?.data?.order || null;
  }
};
