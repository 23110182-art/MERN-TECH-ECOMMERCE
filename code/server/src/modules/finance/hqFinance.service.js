import crypto from 'crypto';
import mongoose from 'mongoose';
import { BranchExpense, EXPENSE_CATEGORIES, EXPENSE_STATUS } from './branchExpense.model.js';
import { Branch } from '../branches/branch.model.js';
import { Order, ORDER_STATUS, ORDER_TYPES, PAYMENT_STATUS } from '../orders/order.model.js';
import { PosShift, VOUCHER_TYPES } from '../shifts/posShift.model.js';
import { User, USER_ROLES } from '../users/user.model.js';
import {
  ApprovalRequest,
  APPROVAL_TYPES,
  APPROVAL_LEVELS,
  APPROVAL_STATUS,
  APPROVAL_THRESHOLDS
} from '../approvals/approval.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { AppError } from '../../utils/appError.js';

const PNL_REVENUE_MATCH = {
  $or: [
    { orderStatus: { $in: [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED] } },
    {
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED] }
    }
  ]
};

export class HqFinanceService {
  static generateExpenseCode() {
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `EXP-${dateStr}-${rand}`;
  }

  static resolvePeriod(startDate, endDate) {
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);
    const start = startDate ? new Date(startDate) : new Date(end);
    if (!startDate) {
      start.setDate(start.getDate() - 29);
    }
    start.setHours(0, 0, 0, 0);

    const monthKeys = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const endMonth = new Date(end.getFullYear(), end.getMonth(), 1);
    while (cursor <= endMonth) {
      monthKeys.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
      cursor.setMonth(cursor.getMonth() + 1);
    }

    return { start, end, monthKeys };
  }

  // ==========================================
  // 1. CHI PHÍ VẬN HÀNH CHI NHÁNH & PHÊ DUYỆT TỐI CAO (UC-HQ-08 & UC-HQ-09)
  // ==========================================
  static async createExpense(dto, currentUser) {
    const items = dto.items;
    const totalAmount = items.reduce((sum, item) => sum + Number(item.amount), 0);
    const categories = new Set(items.map((item) => item.category));
    const category = categories.size === 1 ? items[0].category : EXPENSE_CATEGORIES.MIXED;
    const description = items.length === 1
      ? items[0].description
      : items.map((item) => `${item.category}: ${item.description}`).join(' | ');

    if (
      currentUser.role === USER_ROLES.BRANCH_MANAGER &&
      currentUser.branchId &&
      currentUser.branchId.toString() !== dto.branchId.toString()
    ) {
      throw new AppError(
        'Quản lý chi nhánh chỉ được khai báo chi phí cho chi nhánh của mình.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    const branch = await Branch.findOne({ _id: dto.branchId, isActive: true }).lean();
    if (!branch) {
      throw new AppError('Không tìm thấy chi nhánh.', 404, 'BRANCH_NOT_FOUND');
    }

    const requiresExecutiveApproval =
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      totalAmount >= APPROVAL_THRESHOLDS.EXECUTIVE_EXPENSE_VND;

    const status = requiresExecutiveApproval
      ? EXPENSE_STATUS.PENDING_EXECUTIVE
      : EXPENSE_STATUS.APPROVED;

    const expense = await BranchExpense.create({
      expenseCode: this.generateExpenseCode(),
      branchId: branch._id,
      monthKey: dto.monthKey,
      category,
      items,
      amount: totalAmount,
      description,
      status,
      createdBy: {
        userId: currentUser.id,
        fullName: currentUser.fullName || 'Nhân sự quản lý',
        role: currentUser.role
      },
      ...(status === EXPENSE_STATUS.APPROVED
        ? {
            reviewedBy: {
              userId: currentUser.id,
              fullName: currentUser.fullName || 'Hệ thống'
            },
            reviewedAt: new Date(),
            reviewNote:
              currentUser.role === USER_ROLES.SUPER_ADMIN
                ? 'Tạo & duyệt trực tiếp bởi Quản lý tổng'
                : 'Trong hạn mức tự duyệt chi nhánh'
          }
        : {})
    });

    let approvalRequest = null;
    if (requiresExecutiveApproval) {
      const now = new Date();
      const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
      approvalRequest = await ApprovalRequest.create({
        requestCode: `APR-${dateStr}-${rand}`,
        branchId: branch._id,
        type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
        approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
        status: APPROVAL_STATUS.PENDING,
        requestedBy: {
          userId: currentUser.id,
          fullName: currentUser.fullName || 'Quản lý chi nhánh',
          role: currentUser.role
        },
        targetModel: 'BranchExpense',
        targetId: expense._id,
        targetCode: expense.expenseCode,
        estimatedAmount: totalAmount,
        reason: `Phiếu gồm ${items.length} khoản OPEX: ${items.map((item) => item.category).join(', ')}`,
        payload: {
          category: expense.category,
          items,
          monthKey: expense.monthKey,
          amount: totalAmount
        }
      });
    }

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.EXPENSE_CREATE,
      target: {
        model: 'BranchExpense',
        entityId: expense._id,
        code: expense.expenseCode,
        name: `${branch.branchCode} - OPEX (${items.length} khoản)`
      },
      changes: {
        after: { amount: totalAmount, items, status: expense.status, monthKey: expense.monthKey }
      },
      context: {
        notes: requiresExecutiveApproval
          ? `Tạo chi phí ${expense.expenseCode} vượt hạn mức -> đẩy lên Phê duyệt Tối cao`
          : `Ghi nhận chi phí ${expense.expenseCode}`
      }
    });

    return { expense, approvalRequest };
  }

  static async getExpenses(query = {}, currentUser) {
    const filter = {};
    if (currentUser.role === USER_ROLES.BRANCH_MANAGER) {
      filter.branchId = currentUser.branchId;
    } else if (query.branchId && query.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(query.branchId)) {
      filter.branchId = new mongoose.Types.ObjectId(query.branchId);
    }

    if (query.monthKey) filter.monthKey = query.monthKey;
    if (query.status && query.status !== 'ALL') filter.status = query.status;

    const expenses = await BranchExpense.find(filter)
      .populate('branchId', 'branchCode name')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return { expenses, total: expenses.length };
  }

  // ==========================================
  // 2. HOA HỒNG THEO DOANH THU THUẦN TỪNG NHÂN VIÊN
  // ==========================================
  static async calculateCommissionReport({ startDate, endDate, branchId } = {}) {
    const { start, end } = this.resolvePeriod(startDate, endDate);
    const orderFilter = {
      createdAt: { $gte: start, $lte: end },
      orderStatus: { $in: [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED] },
      paymentStatus: PAYMENT_STATUS.PAID,
      staffId: { $ne: null }
    };
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      orderFilter.branchId = new mongoose.Types.ObjectId(branchId);
    }

    const orders = await Order.find(orderFilter).select('branchId staffId items totalAmount refundedAmount').lean();
    const staffIds = Array.from(new Set(orders.map((o) => String(o.staffId)).filter(Boolean)));

    const [staffUsers, branches] = await Promise.all([
      staffIds.length
        ? User.find({ _id: { $in: staffIds } }).select('fullName email branchId role commissionRate').lean()
        : [],
      Branch.find().select('branchCode name').lean()
    ]);

    const staffMap = new Map(staffUsers.map((u) => [u._id.toString(), u]));
    const branchMap = new Map(branches.map((b) => [b._id.toString(), b]));

    const byStaff = new Map();
    const byStaffBranchRevenue = new Map();

    for (const ord of orders) {
      const sKey = String(ord.staffId);
      const staffUser = staffMap.get(sKey);
      // Không tính hoa hồng bán hàng cho tài khoản SHIPPER
      if (staffUser?.role === USER_ROLES.SHIPPER) continue;

      const keptGross = (ord.items || []).reduce((sum, it) => {
        const keptQty = Math.max(0, Number(it.quantity || 0) - Number(it.returnedQuantity || 0));
        return sum + keptQty * Number(it.unitPrice || 0);
      }, 0);
      const ordNetRev = keptGross > 0
        ? Math.max(0, Number(ord.totalAmount || 0) - Number(ord.refundedAmount || 0))
        : 0;

      const staffRate = Number(staffUser?.commissionRate ?? 0.5);
      const staffRec = byStaff.get(sKey) || {
        staffId: ord.staffId,
        fullName: staffUser?.fullName || 'Nhân viên POS',
        branchCode: branchMap.get(String(ord.branchId))?.branchCode || '',
        ordersCount: 0,
        netRevenue: 0,
        commissionAmount: 0,
        commissionRate: staffRate
      };
      staffRec.ordersCount += 1;
      staffRec.netRevenue += ordNetRev;
      byStaff.set(sKey, staffRec);
      const bKey = String(ord.branchId);
      const staffBranchRevenue = byStaffBranchRevenue.get(sKey) || new Map();
      staffBranchRevenue.set(bKey, (staffBranchRevenue.get(bKey) || 0) + ordNetRev);
      byStaffBranchRevenue.set(sKey, staffBranchRevenue);
    }

    const byBranch = new Map();
    const commissionByStaffBranch = [];
    let totalCommission = 0;
    for (const staffRec of byStaff.values()) {
      staffRec.commissionAmount = Math.round((staffRec.netRevenue * staffRec.commissionRate) / 100);
      totalCommission += staffRec.commissionAmount;
      const branchRevenue = byStaffBranchRevenue.get(String(staffRec.staffId));
      let allocatedCommission = 0;
      const branchEntries = [...(branchRevenue || new Map()).entries()];
      branchEntries.forEach(([branchKey, revenue], index) => {
        const allocation = index === branchEntries.length - 1
          ? staffRec.commissionAmount - allocatedCommission
          : Math.round((staffRec.commissionAmount * revenue) / (staffRec.netRevenue || 1));
        allocatedCommission += allocation;
        byBranch.set(branchKey, (byBranch.get(branchKey) || 0) + allocation);
        commissionByStaffBranch.push({
          staffId: staffRec.staffId,
          branchId: branchKey,
          branchRevenue: revenue,
          commissionAmount: allocation,
          commissionRate: staffRec.commissionRate
        });
      });
    }

    return {
      period: { start, end },
      totalCommission,
      staffCommissions: Array.from(byStaff.values()).sort(
        (a, b) => b.commissionAmount - a.commissionAmount
      ),
      commissionByBranchMap: byBranch,
      commissionByStaffBranch
    };
  }

  // ==========================================
  // 3. HỢP NHẤT TÀI CHÍNH & BÁO CÁO P&L TOÀN CHUỖI (UC-HQ-08)
  // ==========================================
  static async getConsolidatedPnl({ startDate, endDate, branchId } = {}) {
    const hasDateRange = Boolean(startDate || endDate);
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const resolvedPeriod = hasDateRange
      ? this.resolvePeriod(startDate, endDate)
      : { start: null, end: now, monthKeys: [] };
    const { start, end, monthKeys } = resolvedPeriod;

    const branchQuery = {};
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      branchQuery._id = new mongoose.Types.ObjectId(branchId);
    }

    const orderFilter = {
      ...(start || end ? { createdAt: { ...(start ? { $gte: start } : {}), ...(end ? { $lte: end } : {}) } } : {}),
      ...PNL_REVENUE_MATCH,
      ...(branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)
        ? { branchId: new mongoose.Types.ObjectId(branchId) }
        : {})
    };

    const expenseFilter = {
      status: EXPENSE_STATUS.APPROVED,
      monthKey: hasDateRange ? { $in: monthKeys } : { $lte: currentMonthKey },
      ...(branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)
        ? { branchId: new mongoose.Types.ObjectId(branchId) }
        : {})
    };

    const shiftFilter = {
      ...(start || end ? { openedAt: { ...(start ? { $gte: start } : {}), ...(end ? { $lte: end } : {}) } } : {}),
      ...(branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)
        ? { branchId: new mongoose.Types.ObjectId(branchId) }
        : {})
    };

    const [branches, salesAgg, branchCogsAgg, expenses, shifts, commissionReport] = await Promise.all([
      Branch.find(branchQuery).sort({ isHeadquarter: 1, createdAt: 1 }).lean(),
      Order.aggregate([
        { $match: orderFilter },
        { $project: { branchId: 1, orderType: 1, paymentMethod: 1, totalAmount: 1, refundedAmount: 1 } },
        { $addFields: { net: { $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }] } } },
        { $group: { _id: { branchId: '$branchId', orderType: '$orderType', paymentMethod: '$paymentMethod' }, ordersCount: { $sum: 1 }, gross: { $sum: '$totalAmount' }, refund: { $sum: { $ifNull: ['$refundedAmount', 0] } }, net: { $sum: '$net' } } }
      ]),
      Order.aggregate([
        { $match: orderFilter },
        { $unwind: '$items' },
        { $project: { branchId: 1, keptQuantity: { $max: [0, { $subtract: ['$items.quantity', { $ifNull: ['$items.returnedQuantity', 0] }] }] }, unitCost: { $ifNull: ['$items.costPrice', 0] } } },
        { $group: { _id: '$branchId', cogs: { $sum: { $multiply: ['$keptQuantity', '$unitCost'] } }, cogsLines: { $sum: { $cond: [{ $gt: ['$keptQuantity', 0] }, 1, 0] } }, missingCostLines: { $sum: { $cond: [{ $and: [{ $gt: ['$keptQuantity', 0] }, { $lte: ['$unitCost', 0] }] }, 1, 0] } } } }
      ]),
      BranchExpense.find(expenseFilter).select('branchId amount').lean(),
      PosShift.find(shiftFilter).select('branchId cashVouchers').lean(),
      this.calculateCommissionReport({ startDate: start || new Date(0), endDate: end, branchId })
    ]);

    const cogsByBranch = new Map(branchCogsAgg.map((row) => [String(row._id), {
      cogs: Number(row.cogs || 0),
      cogsLines: Number(row.cogsLines || 0),
      missingCostLines: Number(row.missingCostLines || 0)
    }]));

    const expenseByBranch = new Map();
    for (const e of expenses) {
      const key = String(e.branchId);
      expenseByBranch.set(key, (expenseByBranch.get(key) || 0) + Number(e.amount || 0));
    }

    const shiftVoucherOutByBranch = new Map();
    for (const sh of shifts) {
      const key = String(sh.branchId);
      const outSum = (sh.cashVouchers || [])
        .filter((v) => v.type === VOUCHER_TYPES.OUT && v.isOpex !== false)
        .reduce((s, v) => s + Number(v.amount || 0), 0);
      shiftVoucherOutByBranch.set(key, (shiftVoucherOutByBranch.get(key) || 0) + outSum);
    }

    const branchAccum = new Map();
    for (const b of branches) {
      branchAccum.set(String(b._id), {
        branchId: b._id,
        branchCode: b.branchCode,
        branchName: b.name,
        isHeadquarter: Boolean(b.isHeadquarter || b.branchCode === 'BR-HQ'),
        ordersCount: 0,
        grossRevenue: 0,
        refundedAmount: 0,
        netRevenue: 0,
        posRevenue: 0,
        onlineRevenue: 0,
        cogs: 0
      });
    }

    const paymentBreakdown = { CASH: 0, VNPAY: 0, STRIPE: 0 };

    for (const row of salesAgg) {
      const bKey = String(row._id.branchId);
      const acc = branchAccum.get(bKey);
      if (!acc) continue;

      const gross = Number(row.gross || 0);
      const refund = Number(row.refund || 0);
      const net = Number(row.net || 0);

      acc.ordersCount += Number(row.ordersCount || 0);
      acc.grossRevenue += gross;
      acc.refundedAmount += refund;
      acc.netRevenue += net;
      if (row._id.orderType === ORDER_TYPES.POS_STORE) acc.posRevenue += net;
      else acc.onlineRevenue += net;

      const pm = row._id.paymentMethod || 'CASH';
      paymentBreakdown[pm] = (paymentBreakdown[pm] || 0) + net;
    }

    for (const [branchKey, acc] of branchAccum) {
      const cogs = cogsByBranch.get(branchKey);
      acc.cogs = cogs?.cogs || 0;
      acc.cogsLines = cogs?.cogsLines || 0;
      acc.missingCostLines = cogs?.missingCostLines || 0;
    }

    const branchPnl = Array.from(branchAccum.values()).map((b) => {
      const bKey = String(b.branchId);
      const approvedExpenses = expenseByBranch.get(bKey) || 0;
      const posCashOut = shiftVoucherOutByBranch.get(bKey) || 0;
      const totalOpex = approvedExpenses + posCashOut;
      const estimatedCommission = commissionReport.commissionByBranchMap.get(bKey) || 0;
      const grossProfit = b.netRevenue - b.cogs;
      const grossMarginPct = b.netRevenue > 0 ? Math.round((grossProfit / b.netRevenue) * 1000) / 10 : 0;
      const netProfit = grossProfit - totalOpex - estimatedCommission;

      return {
        ...b,
        grossProfit,
        grossMarginPct,
        approvedExpenses,
        posCashOut,
        totalOpex,
        estimatedCommission,
        costSnapshotCoveragePct: b.cogsLines > 0
          ? Math.round(((b.cogsLines - b.missingCostLines) / b.cogsLines) * 1000) / 10
          : null,
        missingCostLines: b.missingCostLines,
        netProfit
      };
    });

    const totals = branchPnl.reduce(
      (acc, r) => ({
        ordersCount: acc.ordersCount + r.ordersCount,
        grossRevenue: acc.grossRevenue + r.grossRevenue,
        refundedAmount: acc.refundedAmount + r.refundedAmount,
        netRevenue: acc.netRevenue + r.netRevenue,
        posRevenue: acc.posRevenue + r.posRevenue,
        onlineRevenue: acc.onlineRevenue + r.onlineRevenue,
        cogs: acc.cogs + r.cogs,
        grossProfit: acc.grossProfit + r.grossProfit,
        totalOpex: acc.totalOpex + r.totalOpex,
        estimatedCommission: acc.estimatedCommission + r.estimatedCommission,
        netProfit: acc.netProfit + r.netProfit
      }),
      {
        ordersCount: 0,
        grossRevenue: 0,
        refundedAmount: 0,
        netRevenue: 0,
        posRevenue: 0,
        onlineRevenue: 0,
        cogs: 0,
        grossProfit: 0,
        totalOpex: 0,
        estimatedCommission: 0,
        netProfit: 0
      }
    );

    totals.grossMarginPct =
      totals.netRevenue > 0 ? Math.round((totals.grossProfit / totals.netRevenue) * 1000) / 10 : 0;

    return {
      period: { start, end, monthKeys, type: hasDateRange ? 'RANGE' : 'ALL_TIME' },
      totals,
      paymentBreakdown,
      branchPnl: branchPnl.sort((a, b) => b.netProfit - a.netProfit)
    };
  }

  static async getPnlBranchDetails({ branchId, scopeBranchId = 'ALL', section, startDate, endDate, page = 1, limit = 20 } = {}) {
    if (!mongoose.Types.ObjectId.isValid(branchId)) {
      throw new AppError('Chi nhánh không hợp lệ.', 400, 'INVALID_BRANCH_ID');
    }
    if (scopeBranchId && scopeBranchId !== 'ALL' && !mongoose.Types.ObjectId.isValid(scopeBranchId)) {
      throw new AppError('Bộ lọc chi nhánh không hợp lệ.', 400, 'INVALID_SCOPE_BRANCH_ID');
    }
    const allowedSections = ['REVENUE', 'COGS', 'OPEX', 'POS_OUT', 'COMMISSION'];
    if (!allowedSections.includes(section)) {
      throw new AppError('Nhóm chi tiết P&L không hợp lệ.', 400, 'INVALID_PNL_DETAIL_SECTION');
    }

    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
    const skip = (safePage - 1) * safeLimit;
    const branchObjectId = new mongoose.Types.ObjectId(branchId);
    const scopeId = scopeBranchId && scopeBranchId !== 'ALL' && mongoose.Types.ObjectId.isValid(scopeBranchId)
      ? new mongoose.Types.ObjectId(scopeBranchId)
      : null;
    const hasDateRange = Boolean(startDate || endDate);
    const period = hasDateRange
      ? this.resolvePeriod(startDate, endDate)
      : { start: null, end: new Date(), monthKeys: [] };
    const dateFilter = {
      ...(period.start ? { $gte: period.start } : {}),
      ...(period.end ? { $lte: period.end } : {})
    };
    const orderFilter = {
      ...(Object.keys(dateFilter).length ? { createdAt: dateFilter } : {}),
      ...PNL_REVENUE_MATCH,
      branchId: branchObjectId
    };

    if (section === 'REVENUE') {
      const [total, orders] = await Promise.all([
        Order.countDocuments(orderFilter),
        Order.find(orderFilter)
          .select('orderCode createdAt orderType paymentMethod orderStatus totalAmount refundedAmount')
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(safeLimit)
          .lean()
      ]);
      return {
        section, page: safePage, limit: safeLimit, total,
        rows: orders.map((order) => ({
          orderCode: order.orderCode,
          date: order.createdAt,
          orderType: order.orderType,
          paymentMethod: order.paymentMethod,
          status: order.orderStatus,
          grossAmount: Number(order.totalAmount || 0),
          refundedAmount: Number(order.refundedAmount || 0),
          netAmount: Math.max(0, Number(order.totalAmount || 0) - Number(order.refundedAmount || 0))
        }))
      };
    }

    if (section === 'COGS') {
      const [total, orders] = await Promise.all([
        Order.countDocuments(orderFilter),
        Order.find(orderFilter)
          .select('orderCode createdAt items')
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(safeLimit)
          .lean()
      ]);
      return {
        section, page: safePage, limit: safeLimit, total,
        rows: orders.map((order) => {
          const items = (order.items || []).map((item) => {
            const quantity = Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));
            const storedCost = Number(item.costPrice || 0);
            const hasCostSnapshot = storedCost > 0;
            const unitCost = hasCostSnapshot ? storedCost : 0;
            return {
              productName: item.productName,
              sku: item.sku,
              quantity,
              unitCost,
              costAmount: quantity * unitCost,
              costSource: hasCostSnapshot ? 'ORDER' : 'MISSING_SNAPSHOT'
            };
          });
          return {
            orderCode: order.orderCode,
            date: order.createdAt,
            costAmount: items.reduce((sum, item) => sum + item.costAmount, 0),
            items
          };
        })
      };
    }

    if (section === 'OPEX') {
      const currentMonthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
      const expenseFilter = {
        branchId: branchObjectId,
        status: EXPENSE_STATUS.APPROVED,
        monthKey: hasDateRange ? { $in: period.monthKeys } : { $lte: currentMonthKey }
      };
      const [total, expenses] = await Promise.all([
        BranchExpense.countDocuments(expenseFilter),
        BranchExpense.find(expenseFilter)
          .sort({ monthKey: -1, createdAt: -1 })
          .skip(skip)
          .limit(safeLimit)
          .lean()
      ]);
      return {
        section, page: safePage, limit: safeLimit, total,
        rows: expenses.map((expense) => ({
          expenseCode: expense.expenseCode,
          monthKey: expense.monthKey,
          createdAt: expense.createdAt,
          status: expense.status,
          totalAmount: Number(expense.amount || 0),
          items: expense.items?.length
            ? expense.items
            : [{ category: expense.category, amount: expense.amount, description: expense.description }]
        }))
      };
    }

    if (section === 'POS_OUT') {
      const shiftMatch = {
        branchId: branchObjectId,
        ...(Object.keys(dateFilter).length ? { openedAt: dateFilter } : {})
      };
      const pipeline = [
        { $match: shiftMatch },
        { $unwind: '$cashVouchers' },
        { $match: { 'cashVouchers.type': VOUCHER_TYPES.OUT, 'cashVouchers.isOpex': { $ne: false } } }
      ];
      const [countRows, voucherRows] = await Promise.all([
        PosShift.aggregate([...pipeline, { $count: 'total' }]),
        PosShift.aggregate([
          ...pipeline,
          { $sort: { 'cashVouchers.performedAt': -1, _id: -1 } },
          { $skip: skip },
          { $limit: safeLimit },
          { $project: {
            shiftCode: 1,
            voucherCode: '$cashVouchers.voucherCode',
            date: '$cashVouchers.performedAt',
            category: '$cashVouchers.category',
            reason: '$cashVouchers.reason',
            amount: '$cashVouchers.amount',
            isOpex: '$cashVouchers.isOpex',
            performedByName: '$cashVouchers.performedByName'
          } }
        ])
      ]);
      return {
        section, page: safePage, limit: safeLimit, total: countRows[0]?.total || 0,
        rows: voucherRows.map((row) => ({ ...row, amount: Number(row.amount || 0) }))
      };
    }

    const commissionReport = await this.calculateCommissionReport({
      startDate: period.start || new Date(0),
      endDate: period.end,
      branchId: scopeId ? scopeId.toString() : 'ALL'
    });
    const staffById = new Map(commissionReport.staffCommissions.map((staff) => [String(staff.staffId), staff]));
    const commissionRows = commissionReport.commissionByStaffBranch
      .filter((row) => row.branchId === String(branchObjectId))
      .map((row) => ({
        staffId: row.staffId,
        fullName: staffById.get(String(row.staffId))?.fullName || 'Nhân viên POS',
        commissionRate: row.commissionRate,
        branchRevenue: row.branchRevenue,
        commissionAmount: row.commissionAmount
      }))
      .sort((a, b) => b.commissionAmount - a.commissionAmount);
    return {
      section, page: safePage, limit: safeLimit, total: commissionRows.length,
      rows: commissionRows.slice(skip, skip + safeLimit)
    };
  }
}
