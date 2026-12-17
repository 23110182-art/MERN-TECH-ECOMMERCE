import crypto from 'crypto';
import mongoose from 'mongoose';
import { AppError } from '../../utils/appError.js';
import { Branch } from '../branches/branch.model.js';
import { Order, ORDER_TYPES, ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS, FULFILLMENT_METHODS } from '../orders/order.model.js';
import { PosShift, VOUCHER_TYPES } from '../shifts/posShift.model.js';
import { InterBranchSettlement, SETTLEMENT_STATUS } from './interBranchSettlement.model.js';
import { BranchCashDeposit } from './branchCashDeposit.model.js';
import { BranchExpense, EXPENSE_STATUS } from '../finance/branchExpense.model.js';
import { PurchaseOrder } from '../procurement/purchaseOrder.model.js';
import { Delivery } from '../delivery/delivery.model.js';
import { USER_ROLES } from '../users/user.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';

const MONEY_ACCOUNTS = {
  [PAYMENT_METHODS.CASH]: 'DRAWER',
  [PAYMENT_METHODS.VNPAY]: 'GATEWAY',
  [PAYMENT_METHODS.BANK_TRANSFER]: 'BANK',
  [PAYMENT_METHODS.STRIPE]: 'GATEWAY'
};
const GATEWAY_METHODS = [PAYMENT_METHODS.VNPAY, PAYMENT_METHODS.STRIPE];
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function branchScope(branchId, actor) {
  const selected = actor.role === USER_ROLES.SUPER_ADMIN ? branchId : actor.branchId;
  if (!selected && actor.role !== USER_ROLES.SUPER_ADMIN) {
    throw new AppError('Tài khoản chưa được gắn chi nhánh.', 403, 'BRANCH_NOT_ASSIGNED');
  }
  return selected ? new mongoose.Types.ObjectId(String(selected)) : null;
}

function dates({ from, to }) {
  const today = new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10);
  const end = new Date(`${to || today}T23:59:59.999+07:00`);
  const start = from ? new Date(`${from}T00:00:00.000+07:00`) : new Date(end.getTime() - 7 * DAY + 1);
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || start > end || end - start > 93 * DAY) {
    throw new AppError('Hãy chọn khoảng thời gian hợp lệ tối đa 93 ngày.', 400, 'INVALID_CASHFLOW_PERIOD');
  }
  return { $gte: start, $lte: end };
}

export async function createSafeDeposit(payload, actor) {
  const targetBranchId = branchScope(payload.branchId, actor);
  if (!targetBranchId) {
    throw new AppError('Vui lòng chọn chi nhánh thực hiện nộp két ra ngân hàng.', 400, 'BRANCH_REQUIRED');
  }

  const branch = await Branch.findById(targetBranchId).select('branchCode name isActive').lean();
  if (!branch) {
    throw new AppError('Không tìm thấy chi nhánh.', 404, 'BRANCH_NOT_FOUND');
  }

  const now = new Date();
  const depositedAt = payload.depositedAt ? new Date(payload.depositedAt) : now;
  const dateStr = new Date(depositedAt.getTime() + 7 * HOUR).toISOString().slice(0, 10).replace(/-/g, '');
  const depositCode = `DEP-${dateStr}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  let deposit;
  try {
    deposit = await BranchCashDeposit.create({
      depositCode,
      branchId: targetBranchId,
      amount: Number(payload.amount),
      bankReference: payload.bankReference.trim().toUpperCase(),
      note: (payload.note || '').trim(),
      depositedAt,
      performedById: actor.id || actor._id,
      performedByName: actor.fullName || 'Quản lý chi nhánh'
    });
  } catch (err) {
    if (err.code === 11000) {
      throw new AppError(
        'Mã chứng từ nộp ngân hàng (bankReference) này đã được ghi nhận tại chi nhánh.',
        409,
        'DUPLICATE_BANK_REFERENCE'
      );
    }
    throw err;
  }

  await AuditLogService.record({
    actor: { ...actor, branchId: targetBranchId, branchCode: branch.branchCode || actor.branchCode },
    action: AUDIT_ACTIONS.CASHFLOW_SAFE_DEPOSIT,
    target: {
      model: 'BranchCashDeposit',
      entityId: deposit._id,
      code: deposit.depositCode,
      name: `Nộp két sắt ra ngân hàng (${branch.branchCode || branch.name})`
    },
    changes: {
      after: {
        branchId: targetBranchId,
        amount: deposit.amount,
        bankReference: deposit.bankReference,
        depositedAt: deposit.depositedAt
      }
    },
    context: {
      reason: deposit.note || 'Nộp tiền mặt két sắt chi nhánh vào tài khoản ngân hàng'
    }
  });

  return deposit;
}

export async function getBranchCashflow(query, actor) {
  const branchId = branchScope(query.branchId, actor);
  const branchFilter = branchId ? { branchId } : {};
  const period = dates(query);

  // Xác định Trụ sở chính (HQ) để hạch toán đúng dòng tiền cổng thanh toán Online (VNPay/Stripe) vào HQ (1A)
  const hqBranch = await Branch.findOne({ isHeadquarter: true }).select('_id').lean();
  const hqBranchId = hqBranch?._id || null;
  const isViewingHq = Boolean(branchId && hqBranchId && String(branchId) === String(hqBranchId));

  const orderTimeCriteria = {
    $or: [
      { 'paymentEntries.at': period },
      { 'returnHistory.returnedAt': period },
      { createdAt: period },
      { completedAt: period },
      { cancelledAt: period }
    ]
  };
  const orderQuery = isViewingHq
    ? {
        $and: [
          orderTimeCriteria,
          {
            $or: [
              { branchId },
              { orderType: ORDER_TYPES.B2C_ONLINE, paymentMethod: { $in: GATEWAY_METHODS } },
              { orderType: ORDER_TYPES.B2C_ONLINE, 'paymentEntries.method': { $in: GATEWAY_METHODS } }
            ]
          }
        ]
      }
    : { ...branchFilter, ...orderTimeCriteria };

  const [orders, shifts, settlements, deposits, expenses, purchases, deliveries] = await Promise.all([
    Order.find(orderQuery)
      .select('branchId orderCode orderType orderStatus fulfillmentMethod paymentMethod paymentStatus paymentEntries totalAmount returnHistory refundedAmount completedAt cancelledAt createdAt staffId')
      .lean(),
    PosShift.find({
      ...branchFilter,
      $or: [{ openedAt: period }, { closedAt: period }, { 'cashDrops.performedAt': period }, { 'cashVouchers.performedAt': period }]
    }).select('branchId shiftCode closedAt expectedEndingBalance actualEndingBalance discrepancy cashDrops cashVouchers').lean(),
    InterBranchSettlement.find({
      status: SETTLEMENT_STATUS.SETTLED,
      clearedAt: period,
      ...(branchId && { $or: [{ sourceBranchId: branchId }, { fulfillingBranchId: branchId }] })
    }).lean(),
    BranchCashDeposit.find({
      ...branchFilter,
      depositedAt: period
    }).lean(),
    BranchExpense.find({ ...branchFilter, status: EXPENSE_STATUS.APPROVED, $or: [{ reviewedAt: period }, { reviewedAt: null, createdAt: period }] }).lean(),
    PurchaseOrder.find({ ...(branchId && { warehouseBranchId: branchId }), 'payments.paidAt': period })
      .select('warehouseBranchId poCode payments').lean(),
    Delivery.find({
      ...branchFilter,
      $or: [
        { deliveredAt: period },
        { codRemittedAt: period },
        { deliveredAt: { $lte: period.$lte }, codCollected: { $gt: 0 }, $or: [{ codRemittedAt: null }, { codRemittedAt: { $gt: period.$lte } }] }
      ]
    }).select('branchId orderCode orderId shipperId trackingCode codCollected deliveredAt codRemitted codRemittedAt codRemittedBy codReference codStatus').lean()
  ]);

  const entries = [];
  const add = (doc, { kind, account, amount, at, code, actorId = null, reference = '', orderCode = '', transfer = false, sourceId = doc._id, key, estimated = false }) => {
    const amountVnd = Number(amount);
    if (!Number.isFinite(amountVnd) || !amountVnd || !at || at < period.$gte || at > period.$lte ||
        (branchId && String(doc.branchId) !== String(branchId))) return;
    entries.push({
      id: `${sourceId}:${kind}:${key ?? entries.length}`,
      branchId: doc.branchId,
      sourceId,
      kind,
      account,
      amount: amountVnd,
      at,
      code,
      actorId,
      reference,
      orderCode,
      transfer,
      estimated
    });
  };

  // Helper xác định chi nhánh giữ tiền cổng thanh toán (VNPay/Stripe của đơn B2C -> HQ nếu có HQ)
  const resolveOrderMoneyOwner = (order, method) => {
    if (
      hqBranchId &&
      order.orderType === ORDER_TYPES.B2C_ONLINE &&
      MONEY_ACCOUNTS[method] === 'GATEWAY'
    ) {
      return { ...order, branchId: hqBranchId };
    }
    return order;
  };

  for (const order of orders) {
    const entriesInOrder = order.paymentEntries || [];
    for (const payment of entriesInOrder) {
      const ownerDoc = resolveOrderMoneyOwner(order, payment.method);
      add(ownerDoc, {
        kind: payment.amount < 0 ? 'ORDER_REFUND' : 'ORDER_PAYMENT',
        account: MONEY_ACCOUNTS[payment.method],
        amount: payment.amount,
        at: payment.at,
        code: order.orderCode,
        actorId: payment.actorId,
        reference: payment.reference,
        key: payment._id
      });
    }
    const deliveredCash = order.fulfillmentMethod === FULFILLMENT_METHODS.DELIVERY &&
      order.orderType === ORDER_TYPES.B2C_ONLINE && order.paymentMethod === PAYMENT_METHODS.CASH;
    if (!entriesInOrder.length && !deliveredCash &&
        [PAYMENT_STATUS.PAID, PAYMENT_STATUS.REFUNDED].includes(order.paymentStatus)) {
      const ownerDoc = resolveOrderMoneyOwner(order, order.paymentMethod);
      add(ownerDoc, {
        kind: 'LEGACY_PAYMENT',
        account: MONEY_ACCOUNTS[order.paymentMethod],
        amount: order.totalAmount,
        at: order.completedAt || order.createdAt,
        code: order.orderCode,
        actorId: order.staffId,
        estimated: true
      });
    }
    for (const refund of order.returnHistory || []) {
      add(order, { kind: 'ORDER_REFUND', account: refund.refundMethod === 'CASH' ? 'DRAWER' : 'BANK', amount: -refund.refundAmount, at: refund.returnedAt, code: refund.returnCode, actorId: refund.processedById, reference: order.orderCode, key: refund._id });
    }
    if (order.orderStatus === ORDER_STATUS.CANCELLED && order.paymentStatus === PAYMENT_STATUS.REFUNDED &&
        !order.returnHistory?.length && !entriesInOrder.some((entry) => entry.amount < 0)) {
      const ownerDoc = resolveOrderMoneyOwner(order, order.paymentMethod);
      add(ownerDoc, { kind: 'ORDER_VOID', account: MONEY_ACCOUNTS[order.paymentMethod], amount: -order.refundedAmount, at: order.cancelledAt, code: order.orderCode, actorId: order.staffId });
    }
  }

  for (const shift of shifts) {
    for (const voucher of shift.cashVouchers || []) {
      add(shift, { kind: 'POS_VOUCHER', account: 'DRAWER', amount: voucher.type === VOUCHER_TYPES.IN ? voucher.amount : -voucher.amount, at: voucher.performedAt, code: voucher.voucherCode, actorId: voucher.performedById, reference: shift.shiftCode, key: voucher._id });
    }
    for (const drop of shift.cashDrops || []) {
      const base = { at: drop.performedAt, code: shift.shiftCode, actorId: drop.performedById, transfer: true, key: drop._id };
      add(shift, { ...base, kind: 'POS_DROP_OUT', account: 'DRAWER', amount: -drop.amount });
      add(shift, { ...base, kind: 'POS_DROP_IN', account: 'SAFE', amount: drop.amount });
    }
  }

  for (const deposit of deposits) {
    const base = {
      at: deposit.depositedAt,
      code: deposit.depositCode,
      actorId: deposit.performedById,
      reference: deposit.bankReference,
      transfer: true,
      key: deposit._id
    };
    add(deposit, { ...base, kind: 'SAFE_DEPOSIT_OUT', account: 'SAFE', amount: -deposit.amount });
    add(deposit, { ...base, kind: 'SAFE_DEPOSIT_IN', account: 'BANK', amount: deposit.amount });
  }

  for (const settlement of settlements) {
    const base = {
      account: 'BANK',
      at: settlement.clearedAt,
      code: settlement.settlementCode,
      actorId: settlement.clearedById,
      reference: settlement.bankTransferRef,
      transfer: true
    };
    add({ ...settlement, branchId: settlement.sourceBranchId }, { ...base, kind: 'SETTLEMENT_OUT', amount: -settlement.totalPayableToBranch });
    add({ ...settlement, branchId: settlement.fulfillingBranchId }, { ...base, kind: 'SETTLEMENT_IN', amount: settlement.totalPayableToBranch });
  }
  for (const purchase of purchases) {
    (purchase.payments || []).forEach((payment, index) => {
      add({ ...purchase, branchId: purchase.warehouseBranchId }, { kind: 'VENDOR_PAYMENT', account: 'UNSPECIFIED', amount: -payment.amount, at: payment.paidAt, code: purchase.poCode, actorId: payment.paidById, key: index });
    });
  }
  for (const expense of expenses) {
    add(expense, { kind: 'APPROVED_EXPENSE', account: 'EXPENSE_REGISTER', amount: -expense.amount, at: expense.reviewedAt || expense.createdAt, code: expense.expenseCode, actorId: expense.reviewedBy?.userId || expense.createdBy?.userId });
  }
  for (const delivery of deliveries) {
    add(delivery, { kind: 'COD_COLLECTED', account: 'SHIPPER', amount: delivery.codCollected, at: delivery.deliveredAt, code: delivery.trackingCode, reference: delivery.orderCode, actorId: delivery.shipperId });
    const base = { amount: delivery.codRemitted, at: delivery.codRemittedAt, code: delivery.trackingCode, reference: delivery.codReference, orderCode: delivery.orderCode, actorId: delivery.codRemittedBy, transfer: true };
    add(delivery, { ...base, kind: 'COD_REMITTED_OUT', account: 'SHIPPER', amount: -base.amount });
    add(delivery, { ...base, kind: 'COD_REMITTED_IN', account: 'SAFE' });
  }

  const filtered = entries.filter((entry) => (!query.account || entry.account === query.account) &&
    (!query.search || [entry.code, entry.reference, entry.orderCode].some((field) => field?.toLowerCase().includes(query.search.toLowerCase()))));
  filtered.sort((first, second) => second.at - first.at || first.id.localeCompare(second.id));
  const summary = filtered.reduce((result, entry) => {
    if (entry.account === 'EXPENSE_REGISTER') {
      result.approvedExpenses += -entry.amount;
    } else if (!entry.transfer) {
      result.receipts += Math.max(entry.amount, 0);
      result.payments += Math.max(-entry.amount, 0);
    }
    result.accounts[entry.account] = (result.accounts[entry.account] || 0) + entry.amount;
    return result;
  }, { receipts: 0, payments: 0, approvedExpenses: 0, accounts: {} });

  const pendingCod = query.account && query.account !== 'SHIPPER'
    ? 0
    : deliveries.reduce((sum, delivery) => {
        if (query.search) {
          const q = query.search.toLowerCase();
          const matched = [delivery.trackingCode, delivery.orderCode, delivery.codReference]
            .some((field) => field?.toLowerCase().includes(q));
          if (!matched) return sum;
        }
        return sum + (delivery.deliveredAt <= period.$lte && (!delivery.codRemittedAt || delivery.codRemittedAt > period.$lte)
          ? Number(delivery.codCollected || 0)
          : 0);
      }, 0);

  const offset = (query.page - 1) * query.limit;
  return {
    entries: filtered.slice(offset, offset + query.limit),
    total: filtered.length,
    summary: { ...summary, pendingCod },
    shiftChecks: shifts.filter((shift) => shift.closedAt && shift.closedAt >= period.$gte && shift.closedAt <= period.$lte)
      .map(({ _id, branchId: shiftBranch, shiftCode, closedAt, expectedEndingBalance, actualEndingBalance, discrepancy }) => ({
        id: _id, branchId: shiftBranch, shiftCode, closedAt, expectedEndingBalance, actualEndingBalance, discrepancy
      }))
  };
}
