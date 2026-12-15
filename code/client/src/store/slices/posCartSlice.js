import { createSlice, createSelector } from '@reduxjs/toolkit';

const MAX_POS_TABS = 5;
const getCleanSkuId = (id) => String(id?._id || id || '');

const createEmptyOrder = (id = 'order-1', label = 'Đơn #1', extra = {}) => ({
  id,
  label,
  tabMode: 'SALE', // 'SALE' | 'CLICK_COLLECT' | 'EXCHANGE_RETURN'
  sourceOrderId: null,
  fulfillmentMethod: null,
  prepaidAmount: 0,
  originalPaymentMethod: null,
  returnItems: [],
  items: [],
  customerInfo: {
    fullName: '',
    phone: '',
    address: ''
  },
  discount: 0,
  customerPaid: 0,
  paymentMethod: 'CASH', // CASH | BANK_TRANSFER | VNPAY
  note: '',
  ...extra
});

const getActiveOrder = (state) => {
  if (!Array.isArray(state.orders) || state.orders.length === 0) {
    const fallback = createEmptyOrder('order-1', 'Đơn #1');
    state.orders = [fallback];
    state.activeOrderId = fallback.id;
    state.nextOrderSeq = 2;
    return fallback;
  }
  let active = state.orders.find((o) => o.id === state.activeOrderId);
  if (!active) {
    active = state.orders[0];
    state.activeOrderId = active.id;
  }
  return active;
};

const initialState = {
  orders: [createEmptyOrder('order-1', 'Đơn #1')],
  activeOrderId: 'order-1',
  nextOrderSeq: 2
};

export const posCartSlice = createSlice({
  name: 'posCart',
  initialState,
  reducers: {
    createOrderTab: (state) => {
      if (state.orders.length >= MAX_POS_TABS) return;
      const seq = state.nextOrderSeq || state.orders.length + 1;
      const newOrder = createEmptyOrder(`order-${seq}`, `Đơn #${seq}`);
      state.orders.push(newOrder);
      state.activeOrderId = newOrder.id;
      state.nextOrderSeq = seq + 1;
    },
    switchOrderTab: (state, action) => {
      const targetId = action.payload;
      if (state.orders.some((o) => o.id === targetId)) {
        state.activeOrderId = targetId;
      }
    },
    loadPickupOrderAsTab: (state, action) => {
      const { order, enrichedItems } = action.payload || {};
      if (!order?._id) return;

      const existing = state.orders.find((o) => String(o.sourceOrderId) === String(order._id));
      if (existing) {
        state.activeOrderId = existing.id;
        return;
      }

      const tabId = `pickup-${order._id}`;
      const prepaidAmount = order.paymentStatus === 'PAID' ? Number(order.totalAmount || 0) : 0;
      const normalizedItems = Array.isArray(enrichedItems)
        ? enrichedItems.map((it) => ({
            productId: getCleanSkuId(it.productId || it._id),
            productSkuId: getCleanSkuId(it.productSkuId || it.skuId || it._id),
            baseName: it.baseName || it.name || it.productName || 'Sản phẩm',
            name: it.name || it.productName || 'Sản phẩm',
            sku: it.sku || it.skuCode || 'SKU-GEN',
            optionLabel: it.optionLabel || '',
            optionValues: Array.isArray(it.optionValues) ? it.optionValues : [],
            brand: it.brand || '',
            category: it.category || '',
            unit: it.unit || 'Cái',
            attributes: Array.isArray(it.attributes) ? it.attributes : [],
            price: Number(it.price ?? it.unitPrice ?? 0),
            quantity: Math.max(1, Number(it.quantity || 1)),
            hasSerial: Boolean(it.hasSerial ?? it.trackSerial),
            serialsAssigned: Array.isArray(it.serialsAssigned) ? it.serialsAssigned : [],
            image: it.image || '',
            availableSerials: Array.isArray(it.availableSerials) ? it.availableSerials : []
          }))
        : [];
      const newOrder = createEmptyOrder(tabId, `C&C • ${order.orderCode}`, {
        tabMode: 'CLICK_COLLECT',
        sourceOrderId: order._id,
        fulfillmentMethod: order.fulfillmentMethod || 'CLICK_COLLECT',
        prepaidAmount,
        originalPaymentMethod: order.paymentMethod || 'CASH',
        discount: Math.max(0, Number(order.discountAmount || 0)),
        hasOrderPromotion: Boolean(order.promotion?.promotionId || order.promotion?.name),
        items: normalizedItems,
        customerInfo: {
          fullName: order.customerInfo?.fullName || '',
          phone: order.customerInfo?.phone || '',
          address: order.customerInfo?.address || ''
        },
        paymentMethod: order.paymentMethod === 'VNPAY' ? 'VNPAY' : 'CASH',
        customerPaid: prepaidAmount > 0 ? 0 : Number(order.totalAmount || 0)
      });

      // Nếu tab hiện tại hoàn toàn trống và chưa gắn sourceOrderId thì thay thế luôn cho gọn
      const current = getActiveOrder(state);
      if (current && !current.sourceOrderId && (current.items || []).length === 0 && state.orders.length === 1) {
        state.orders[0] = newOrder;
      } else {
        if (state.orders.length >= MAX_POS_TABS) {
          state.orders.shift();
        }
        state.orders.push(newOrder);
      }
      state.activeOrderId = newOrder.id;
    },
    loadExchangeOrderAsTab: (state, action) => {
      const { order } = action.payload || {};
      if (!order?._id) return;

      const existing = state.orders.find(
        (o) => String(o.sourceOrderId) === String(order._id) && o.tabMode === 'EXCHANGE_RETURN'
      );
      if (existing) {
        state.activeOrderId = existing.id;
        return;
      }

      const tabId = `exchange-${order._id}`;
      const orderItems = order.items || [];
      const lineGross = (line) => Number(line.unitPrice || 0) * Number(line.quantity || 1);
      const grossOrder = orderItems.reduce((sum, line) => sum + lineGross(line), 0);
      const manualDiscount = Math.max(0, Number(order.discountAmount || 0) - Number(order.promotion?.amount || 0));
      let precedingGross = 0;

      const returnItems = orderItems
        .map((it) => {
          const totalQty = Number(it.quantity || 1);
          const alreadyReturned = Number(it.returnedQuantity || 0);
          const maxReturnQty = Math.max(0, totalQty - alreadyReturned);
          const gross = lineGross(it);
          const allocatedManual = grossOrder
            ? Math.round(manualDiscount * (precedingGross + gross) / grossOrder) -
              Math.round(manualDiscount * precedingGross / grossOrder)
            : 0;
          precedingGross += gross;
          const lineDiscount = Number(it.promotionDiscountAmount || 0) + allocatedManual;
          const netLineTotal = Math.max(0, gross - lineDiscount);

          const returnedSerialSet = new Set(
            (it.returnedSerials || []).map((s) => String(s).trim().toUpperCase())
          );
          const availableReturnSerials = (it.serialsAssigned || [])
            .map((s) => String(s).trim().toUpperCase())
            .filter((s) => s && !returnedSerialSet.has(s));

          return {
            orderItemId: String(it._id || ''),
            productId: getCleanSkuId(it.productId),
            productSkuId: getCleanSkuId(it.productSkuId),
            productName: it.productName || 'Sản phẩm',
            sku: it.sku || '',
            unitPrice: Number(it.unitPrice || 0),
            originalQty: totalQty,
            alreadyReturned,
            netLineTotal,
            maxReturnQty,
            returnQty: 0,
            condition: 'GOOD',
            availableReturnSerials,
            serialsReturned: []
          };
        })
        .filter((it) => it.maxReturnQty > 0);

      const maxRemainingRefundable = Math.max(
        0,
        Number(order.totalAmount || 0) - Number(order.refundedAmount || 0)
      );

      const newOrder = createEmptyOrder(tabId, `Đổi/Trả • ${order.orderCode}`, {
        tabMode: 'EXCHANGE_RETURN',
        sourceOrderId: order._id,
        fulfillmentMethod: order.fulfillmentMethod || null,
        prepaidAmount: 0,
        maxRemainingRefundable,
        originalPaymentMethod: order.paymentMethod || 'CASH',
        returnItems,
        items: [],
        customerInfo: {
          fullName: order.customerInfo?.fullName || '',
          phone: order.customerInfo?.phone || '',
          address: order.customerInfo?.address || ''
        },
        paymentMethod: 'CASH',
        customerPaid: 0
      });

      const current = getActiveOrder(state);
      if (current && !current.sourceOrderId && (current.items || []).length === 0 && state.orders.length === 1) {
        state.orders[0] = newOrder;
      } else {
        if (state.orders.length >= MAX_POS_TABS) {
          state.orders.shift();
        }
        state.orders.push(newOrder);
      }
      state.activeOrderId = newOrder.id;
    },
    setReturnItemQty: (state, action) => {
      const order = getActiveOrder(state);
      const { orderItemId, productSkuId, quantity } = action.payload || {};
      const item = (order.returnItems || []).find(
        (it) =>
          (orderItemId && it.orderItemId === String(orderItemId)) ||
          it.productSkuId === getCleanSkuId(productSkuId)
      );
      if (!item) return;
      const nextQty = Math.max(0, Math.min(item.maxReturnQty, Number(quantity) || 0));
      item.returnQty = nextQty;
      if (item.serialsReturned.length > nextQty) {
        item.serialsReturned = item.serialsReturned.slice(0, nextQty);
      }
    },
    setReturnItemCondition: (state, action) => {
      const order = getActiveOrder(state);
      const { orderItemId, productSkuId, condition } = action.payload || {};
      const item = (order.returnItems || []).find(
        (it) =>
          (orderItemId && it.orderItemId === String(orderItemId)) ||
          it.productSkuId === getCleanSkuId(productSkuId)
      );
      if (!item) return;
      item.condition = condition === 'DEFECTIVE' ? 'DEFECTIVE' : 'GOOD';
    },
    toggleReturnSerial: (state, action) => {
      const order = getActiveOrder(state);
      const { orderItemId, productSkuId, serialNumber } = action.payload || {};
      const item = (order.returnItems || []).find(
        (it) =>
          (orderItemId && it.orderItemId === String(orderItemId)) ||
          it.productSkuId === getCleanSkuId(productSkuId)
      );
      if (!item || !serialNumber) return;
      const clean = String(serialNumber).trim().toUpperCase();
      const idx = item.serialsReturned.indexOf(clean);
      if (idx >= 0) {
        item.serialsReturned.splice(idx, 1);
      } else if (item.serialsReturned.length < item.maxReturnQty) {
        item.serialsReturned.push(clean);
      }
      item.returnQty = item.serialsReturned.length;
    },
    closeOrderTab: (state, action) => {
      const targetId = action.payload;
      const idx = state.orders.findIndex((o) => o.id === targetId);
      if (idx === -1) return;

      state.orders.splice(idx, 1);
      if (state.orders.length === 0) {
        const fresh = createEmptyOrder('order-1', 'Đơn #1');
        state.orders.push(fresh);
        state.activeOrderId = fresh.id;
        state.nextOrderSeq = 2;
        return;
      }
      if (state.activeOrderId === targetId) {
        const nextIdx = Math.max(0, idx - 1);
        state.activeOrderId = state.orders[nextIdx].id;
      }
    },
    addItem: (state, action) => {
      const order = getActiveOrder(state);
      const p = action.payload;
      const skuId = getCleanSkuId(p.productSkuId || p.skuId || p._id);
      const existing = order.items.find((i) => getCleanSkuId(i.productSkuId) === skuId);

      if (existing) {
        existing.quantity += 1;
        if (p.serialNumber && !existing.serialsAssigned.includes(p.serialNumber)) {
          existing.serialsAssigned.push(p.serialNumber);
        }
      } else {
        order.items.push({
          productId: p.productId || p._id,
          productSkuId: skuId,
          baseName: p.baseName || p.name || p.productName,
          name: p.name || p.productName,
          sku: p.sku || p.skuCode || 'SKU-GEN',
          optionLabel: p.optionLabel || '',
          optionValues: Array.isArray(p.optionValues) ? p.optionValues : [],
          brand: p.brand || '',
          category: p.category || '',
          unit: p.unit || 'Cái',
          attributes: Array.isArray(p.attributes) ? p.attributes : [],
          price: p.price || 0,
          quantity: p.quantity || 1,
          hasSerial: Boolean(p.hasSerial),
          serialsAssigned: p.serialsAssigned || (p.serialNumber ? [p.serialNumber] : []),
          image: p.image || '',
          availableSerials: Array.isArray(p.availableSerials) ? p.availableSerials : []
        });
      }
    },
    addToPosCart: (state, action) => {
      posCartSlice.caseReducers.addItem(state, action);
    },
    updateQuantity: (state, action) => {
      const order = getActiveOrder(state);
      const { productSkuId, quantity } = action.payload;
      const targetSkuId = getCleanSkuId(productSkuId);
      const item = order.items.find((i) => getCleanSkuId(i.productSkuId) === targetSkuId);
      if (item) {
        if (quantity <= 0) {
          order.items = order.items.filter((i) => getCleanSkuId(i.productSkuId) !== targetSkuId);
        } else {
          item.quantity = quantity;
          if (!Array.isArray(item.serialsAssigned)) {
            item.serialsAssigned = [];
          } else if (item.serialsAssigned.length > quantity) {
            item.serialsAssigned = item.serialsAssigned.slice(0, quantity);
          }
        }
      }
    },
    updatePosItemQuantity: (state, action) => {
      posCartSlice.caseReducers.updateQuantity(state, action);
    },
    removeItem: (state, action) => {
      const order = getActiveOrder(state);
      const targetSkuId = getCleanSkuId(action.payload);
      order.items = order.items.filter((i) => getCleanSkuId(i.productSkuId) !== targetSkuId);
    },
    removePosItem: (state, action) => {
      posCartSlice.caseReducers.removeItem(state, action);
    },
    assignSerials: (state, action) => {
      const order = getActiveOrder(state);
      const { productSkuId, serials } = action.payload;
      const targetSkuId = getCleanSkuId(productSkuId);
      const item = order.items.find((i) => getCleanSkuId(i.productSkuId) === targetSkuId);
      if (item && Array.isArray(serials)) {
        item.serialsAssigned = serials;
      }
    },
    assignSerialToItem: (state, action) => {
      const order = getActiveOrder(state);
      const { productSkuId, serialNumber } = action.payload;
      const targetSkuId = getCleanSkuId(productSkuId);
      const item = order.items.find((i) => getCleanSkuId(i.productSkuId) === targetSkuId);
      if (item && serialNumber && !item.serialsAssigned.includes(serialNumber)) {
        if (item.serialsAssigned.length < item.quantity) {
          item.serialsAssigned.push(serialNumber);
        }
      }
    },
    removeSerial: (state, action) => {
      const order = getActiveOrder(state);
      const { productSkuId, serialNumber } = action.payload;
      const targetSkuId = getCleanSkuId(productSkuId);
      const item = order.items.find((i) => getCleanSkuId(i.productSkuId) === targetSkuId);
      if (item) {
        item.serialsAssigned = item.serialsAssigned.filter((s) => s !== serialNumber);
      }
    },
    removeSerialFromItem: (state, action) => {
      posCartSlice.caseReducers.removeSerial(state, action);
    },
    switchItemSku: (state, action) => {
      const order = getActiveOrder(state);
      const { oldSkuId, newSkuItem } = action.payload || {};
      const oldId = getCleanSkuId(oldSkuId);
      const newId = getCleanSkuId(newSkuItem?.productSkuId || newSkuItem?.skuId || newSkuItem?._id);
      if (!oldId || !newId || oldId === newId) return;

      const oldIdx = order.items.findIndex((i) => getCleanSkuId(i.productSkuId) === oldId);
      if (oldIdx === -1) return;
      const oldItem = order.items[oldIdx];

      const targetIdx = order.items.findIndex((i) => getCleanSkuId(i.productSkuId) === newId);
      if (targetIdx !== -1) {
        order.items[targetIdx].quantity += oldItem.quantity;
        order.items.splice(oldIdx, 1);
      } else {
        order.items[oldIdx] = {
          ...oldItem,
          productSkuId: newId,
          name: newSkuItem.name || oldItem.name,
          sku: newSkuItem.sku || newSkuItem.skuCode || oldItem.sku,
          optionLabel: newSkuItem.optionLabel ?? oldItem.optionLabel,
          optionValues: Array.isArray(newSkuItem.optionValues) ? newSkuItem.optionValues : oldItem.optionValues,
          price: Number(newSkuItem.price ?? oldItem.price),
          hasSerial: Boolean(newSkuItem.hasSerial ?? oldItem.hasSerial),
          image: newSkuItem.image || oldItem.image,
          availableSerials: Array.isArray(newSkuItem.availableSerials) ? newSkuItem.availableSerials : [],
          serialsAssigned: []
        };
      }
    },
    setCustomerInfo: (state, action) => {
      const order = getActiveOrder(state);
      order.customerInfo = { ...order.customerInfo, ...action.payload };
    },
    setDiscount: (state, action) => {
      const order = getActiveOrder(state);
      const subtotal = order.items.reduce((sum, item) => sum + (item.price || 0) * (item.quantity || 1), 0);
      const raw = Math.max(0, Number(action.payload) || 0);
      order.discount = subtotal > 0 ? Math.min(subtotal, raw) : raw;
    },
    setCustomerPaid: (state, action) => {
      const order = getActiveOrder(state);
      order.customerPaid = Math.max(0, Number(action.payload) || 0);
    },
    setPaymentMethod: (state, action) => {
      const order = getActiveOrder(state);
      order.paymentMethod = action.payload;
    },
    setNote: (state, action) => {
      const order = getActiveOrder(state);
      order.note = action.payload;
    },
    clearCart: (state) => {
      const order = getActiveOrder(state);
      order.items = [];
      order.discount = 0;
      order.customerPaid = 0;
      order.customerInfo = { fullName: '', phone: '', address: '' };
      order.note = '';
      order.paymentMethod = 'CASH';
      order.tabMode = 'SALE';
      order.sourceOrderId = null;
      order.fulfillmentMethod = null;
      order.prepaidAmount = 0;
      order.originalPaymentMethod = null;
      order.returnItems = [];
      if (String(order.id).startsWith('pickup-') || String(order.id).startsWith('exchange-')) {
        order.label = 'Đơn #1';
      }
    },
    resetPosCart: (state) => {
      posCartSlice.caseReducers.clearCart(state);
    }
  }
});

export const {
  createOrderTab,
  switchOrderTab,
  loadPickupOrderAsTab,
  loadExchangeOrderAsTab,
  setReturnItemQty,
  setReturnItemCondition,
  toggleReturnSerial,
  closeOrderTab,
  addItem,
  addToPosCart,
  updateQuantity,
  updatePosItemQuantity,
  removeItem,
  removePosItem,
  assignSerials,
  assignSerialToItem,
  removeSerial,
  removeSerialFromItem,
  switchItemSku,
  setCustomerInfo,
  setDiscount,
  setCustomerPaid,
  setPaymentMethod,
  setNote,
  clearCart,
  resetPosCart
} = posCartSlice.actions;

// Selectors
export const selectPosOrders = (state) => state.posCart?.orders || [];
export const selectActiveOrderId = (state) => state.posCart?.activeOrderId || 'order-1';

export const selectPosCart = createSelector([(state) => state.posCart], (posCart) => {
  const orders = posCart?.orders || [];
  return orders.find((o) => o.id === posCart?.activeOrderId) || orders[0] || createEmptyOrder('order-1', 'Đơn #1');
});

export const selectPosCartTotals = createSelector([selectPosCart], (posCart) => {
  const { items = [], returnItems = [], discount = 0, customerPaid = 0, prepaidAmount = 0, maxRemainingRefundable } = posCart;
  const subtotal = items.reduce((sum, item) => sum + (item.price || 0) * (item.quantity || 1), 0);
  const effectiveDiscount = Math.min(subtotal, Math.max(0, discount || 0));
  const tax = 0;
  const total = Math.max(0, subtotal - effectiveDiscount);
  const prepaid = Math.max(0, Number(prepaidAmount || 0));
  const rawReturnCredit = (returnItems || []).reduce((sum, it) => {
    const qty = Number(it.returnQty || 0);
    if (qty <= 0) return sum;
    if (it.netLineTotal != null && it.originalQty > 0) {
      const prev = Number(it.alreadyReturned || 0);
      const lineRefund =
        Math.round((it.netLineTotal * (prev + qty)) / it.originalQty) -
        Math.round((it.netLineTotal * prev) / it.originalQty);
      return sum + Math.max(0, lineRefund);
    }
    return sum + Number(it.unitPrice || 0) * qty;
  }, 0);
  const returnCredit =
    maxRemainingRefundable != null ? Math.min(rawReturnCredit, maxRemainingRefundable) : rawReturnCredit;
  const amountDue = total - prepaid - returnCredit;
  const change = customerPaid > 0 && amountDue > 0 ? customerPaid - amountDue : 0;

  return {
    subtotal,
    discount: effectiveDiscount,
    tax,
    total,
    prepaidAmount: prepaid,
    returnCredit,
    amountDue,
    customerPaid,
    change
  };
});

export const selectMissingSerialsCount = createSelector([selectPosCart], (posCart) => {
  return (posCart?.items || []).reduce((count, item) => {
    if (item.hasSerial) {
      const assigned = item.serialsAssigned?.length || 0;
      if (assigned < item.quantity) {
        return count + (item.quantity - assigned);
      }
    }
    return count;
  }, 0);
});

export default posCartSlice.reducer;
