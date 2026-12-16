import crypto from 'crypto';
import mongoose from 'mongoose';
import { PosShift, SHIFT_STATUS, VOUCHER_TYPES, NON_OPEX_CASH_OUT_CATEGORIES } from './posShift.model.js';
import { Order, ORDER_STATUS, PAYMENT_METHODS } from '../orders/order.model.js';
import { Branch } from '../branches/branch.model.js';
import { AppError } from '../../utils/appError.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { APPROVAL_THRESHOLDS } from '../approvals/approval.model.js';
import { RosterService } from '../roster/roster.service.js';

export class PosShiftService {
  /**
   * Mở ca thu ngân mới (tự động Check-in lịch ca hôm nay nếu có)
   */
  static async openShift(payload, currentUser, meta = {}) {
    const branchId =
      currentUser.role === USER_ROLES.SUPER_ADMIN
        ? payload.branchId || currentUser.branchId
        : currentUser.branchId;

    if (!branchId) {
      throw new AppError(
        'Không tìm thấy chi nhánh công tác của thu ngân. Vui lòng chọn chi nhánh.',
        400,
        'BRANCH_REQUIRED'
      );
    }

    const branch = await Branch.findById(branchId).lean();
    if (!branch || !branch.isActive) {
      throw new AppError('Chi nhánh không tồn tại hoặc đã tạm dừng hoạt động.', 404, 'BRANCH_NOT_FOUND');
    }

    // Kiểm tra xem thu ngân đã có ca nào đang mở hay chưa
    const existingShift = await PosShift.findOne({
      cashierId: currentUser.id,
      status: SHIFT_STATUS.OPEN
    });

    if (existingShift) {
      return existingShift;
    }

    const openingBalance = Number(payload.openingBalance) || 0;
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const shiftCode = `SHF-${dateStr}-${randomSuffix}`;

    const shift = await PosShift.create({
      shiftCode,
      branchId,
      cashierId: currentUser.id,
      openedAt: now,
      status: SHIFT_STATUS.OPEN,
      openingBalance,
      expectedEndingBalance: openingBalance,
      cashSales: 0,
      cashRefunds: 0,
      cashDrops: [],
      totalOrdersCount: 0
    });

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.POS_SHIFT_OPEN,
      target: {
        model: 'PosShift',
        entityId: shift._id,
        code: shift.shiftCode,
        name: `Ca thu ngân ${shift.shiftCode}`
      },
      changes: {
        after: {
          openingBalance,
          status: SHIFT_STATUS.OPEN
        }
      },
      context: {
        notes: `Mở ca tại chi nhánh ${branch.branchCode || branch.name}`
      }
    });

    await RosterService.autoCheckInTodayShift(currentUser, meta);

    return shift;
  }

  /**
   * Lấy ca hiện tại của thu ngân hoặc chi nhánh
   */
  static async getCurrentShift(currentUser, query = {}) {
    const branchId = query.branchId || currentUser.branchId;

    // Tìm ca mở của chính thu ngân này trước
    let currentShift = await PosShift.findOne({
      cashierId: currentUser.id,
      status: SHIFT_STATUS.OPEN
    })
      .populate('branchId', 'name branchCode address phone')
      .populate('cashierId', 'fullName email phone role');

    // Nếu không thấy và user là quản lý/super admin, tìm ca mở mới nhất của chi nhánh
    if (!currentShift && branchId && [USER_ROLES.BRANCH_MANAGER, USER_ROLES.SUPER_ADMIN].includes(currentUser.role)) {
      currentShift = await PosShift.findOne({
        branchId,
        status: SHIFT_STATUS.OPEN
      })
        .sort({ createdAt: -1 })
        .populate('branchId', 'name branchCode address phone')
        .populate('cashierId', 'fullName email phone role');
    }

    return currentShift;
  }

  /**
   * Tính lại tổng thu/chi nội bộ và số dư tiền mặt lý thuyết trong két (DRY helper)
   */
  static recalculateExpectedBalance(shift) {
    const totalDrops = (shift.cashDrops || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
    const cashInTotal = (shift.cashVouchers || [])
      .filter((v) => v.type === VOUCHER_TYPES.IN)
      .reduce((s, v) => s + (Number(v.amount) || 0), 0);
    const cashOutTotal = (shift.cashVouchers || [])
      .filter((v) => v.type === VOUCHER_TYPES.OUT)
      .reduce((s, v) => s + (Number(v.amount) || 0), 0);

    shift.cashInTotal = cashInTotal;
    shift.cashOutTotal = cashOutTotal;
    shift.expectedEndingBalance =
      Number(shift.openingBalance || 0) +
      Number(shift.cashSales || 0) +
      cashInTotal -
      Number(shift.cashRefunds || 0) -
      cashOutTotal -
      totalDrops;

    return shift.expectedEndingBalance;
  }

  /**
   * Tìm ID ca POS đang mở phù hợp cho thu ngân (tránh ghi nhầm sang ca của thu ngân khác khi chi nhánh có nhiều ca mở đồng thời)
   */
  static async resolveOpenShiftId(branchId, cashierId) {
    if (cashierId) {
      const ownShift = await PosShift.findOne({
        cashierId,
        status: SHIFT_STATUS.OPEN
      }).select('_id').lean();
      if (ownShift) return ownShift._id;
    }

    if (branchId) {
      const openBranchShifts = await PosShift.find({
        branchId,
        status: SHIFT_STATUS.OPEN
      }).select('_id').limit(2).lean();
      if (openBranchShifts.length === 1) {
        return openBranchShifts[0]._id;
      }
    }

    return null;
  }

  /**
   * Tự động ghi nhận giao dịch tiền mặt vào ca đang mở (atomic $inc tránh race condition khi nhiều đơn thanh toán đồng thời)
   */
  static async recordCashSale(branchId, cashierId, amount) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return null;

    const shiftId = await PosShiftService.resolveOpenShiftId(branchId, cashierId);
    if (!shiftId) return null;

    return PosShift.findOneAndUpdate(
      { _id: shiftId, status: SHIFT_STATUS.OPEN },
      {
        $inc: {
          cashSales: amt,
          totalOrdersCount: 1,
          expectedEndingBalance: amt
        }
      },
      { new: true }
    );
  }

  /**
   * Tự động ghi nhận hoàn tiền mặt trả hàng vào ca đang mở (atomic $inc tránh race condition)
   */
  static async recordCashRefund(branchId, cashierId, amount) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return null;

    const shiftId = await PosShiftService.resolveOpenShiftId(branchId, cashierId);
    if (!shiftId) return null;

    return PosShift.findOneAndUpdate(
      { _id: shiftId, status: SHIFT_STATUS.OPEN },
      {
        $inc: {
          cashRefunds: amt,
          expectedEndingBalance: -amt
        }
      },
      { new: true }
    );
  }

  /**
   * Ghi nhận rút tiền mặt nộp két sắt giữa ca (Cash Drop)
   */
  static async recordCashDrop(shiftId, payload, currentUser) {
    const shift = await PosShift.findById(shiftId);
    if (!shift) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SHIFT_NOT_FOUND');
    }

    if (shift.status !== SHIFT_STATUS.OPEN) {
      throw new AppError('Ca làm việc này đã được chốt, không thể thực hiện rút tiền.', 400, 'SHIFT_ALREADY_CLOSED');
    }

    const isOwner = shift.cashierId.toString() === currentUser.id.toString();
    const isManager =
      currentUser.role === USER_ROLES.SUPER_ADMIN ||
      (currentUser.role === USER_ROLES.BRANCH_MANAGER &&
        currentUser.branchId?.toString() === shift.branchId.toString());

    if (!isOwner && !isManager) {
      throw new AppError('Bạn không có quyền rút tiền trên ca làm việc của người khác.', 403, 'ACCESS_DENIED');
    }

    const dropAmount = Number(payload.amount);
    if (dropAmount <= 0) {
      throw new AppError('Số tiền rút phải lớn hơn 0.', 400, 'INVALID_AMOUNT');
    }

    const currentExpected = PosShiftService.recalculateExpectedBalance(shift);
    if (dropAmount > currentExpected) {
      throw new AppError(
        `Số tiền mặt hiện có trong két (${currentExpected.toLocaleString('vi-VN')} ₫) không đủ để rút nộp két ${dropAmount.toLocaleString('vi-VN')} ₫.`,
        400,
        'INSUFFICIENT_DRAWER_CASH'
      );
    }

    shift.cashDrops.push({
      amount: dropAmount,
      reason: payload.reason || 'Nộp két sắt an toàn giữa ca',
      performedAt: new Date(),
      performedById: currentUser.id
    });

    PosShiftService.recalculateExpectedBalance(shift);

    await shift.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.POS_SHIFT_CASH_DROP,
      target: {
        model: 'PosShift',
        entityId: shift._id,
        code: shift.shiftCode,
        name: `Ca thu ngân ${shift.shiftCode}`
      },
      changes: {
        before: { expectedEndingBalance: shift.expectedEndingBalance + dropAmount },
        after: { expectedEndingBalance: shift.expectedEndingBalance, dropAmount },
        diff: { dropAmount: -dropAmount }
      },
      context: {
        reason: payload.reason || 'Nộp két sắt an toàn giữa ca'
      }
    });


    return shift;
  }

  /**
   * Ghi nhận Phiếu Thu / Phiếu Chi tiền mặt nội bộ trong ca POS (UC-POS-10 & UC-BM-04)
   */
  static async recordCashVoucher(shiftId, payload, currentUser, options = {}) {
    const shift = await PosShift.findById(shiftId);
    if (!shift) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SHIFT_NOT_FOUND');
    }

    if (shift.status !== SHIFT_STATUS.OPEN) {
      throw new AppError('Ca làm việc này đã chốt, không thể lập phiếu thu/chi.', 400, 'SHIFT_ALREADY_CLOSED');
    }

    // Chỉ chính thu ngân mở ca, hoặc quản lý cùng chi nhánh / Super Admin mới được lập phiếu
    const isOwner = shift.cashierId.toString() === currentUser.id.toString();
    const isManager =
      currentUser.role === USER_ROLES.SUPER_ADMIN ||
      (currentUser.role === USER_ROLES.BRANCH_MANAGER &&
        currentUser.branchId?.toString() === shift.branchId.toString());

    if (!isOwner && !isManager) {
      throw new AppError('Bạn không có quyền lập phiếu thu/chi cho ca của người khác.', 403, 'ACCESS_DENIED');
    }

    const amount = Number(payload.amount);
    if (
      !options.bypassApproval &&
      currentUser.role === USER_ROLES.STAFF &&
      payload.type === VOUCHER_TYPES.OUT &&
      amount > APPROVAL_THRESHOLDS.LARGE_CASH_OUT_VND
    ) {
      throw new AppError(
        `Phiếu chi vượt ngưỡng ${APPROVAL_THRESHOLDS.LARGE_CASH_OUT_VND.toLocaleString('vi-VN')} ₫ cần gửi Quản lý Chi nhánh phê duyệt.`,
        403,
        'APPROVAL_REQUIRED'
      );
    }
    const currentExpected = PosShiftService.recalculateExpectedBalance(shift);

    if (payload.type === VOUCHER_TYPES.OUT && amount > currentExpected) {
      throw new AppError(
        `Số tiền mặt hiện có trong két (${currentExpected.toLocaleString('vi-VN')} ₫) không đủ để chi ${amount.toLocaleString('vi-VN')} ₫.`,
        400,
        'INSUFFICIENT_DRAWER_CASH'
      );
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const voucherCode = `VCH-${dateStr}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    shift.cashVouchers.push({
      voucherCode,
      type: payload.type,
      category: payload.category || 'Chi phí vận hành quầy',
      isOpex: payload.type === VOUCHER_TYPES.OUT && !NON_OPEX_CASH_OUT_CATEGORIES.includes(payload.category),
      amount,
      reason: payload.reason,
      performedAt: now,
      performedById: currentUser.id,
      performedByName: currentUser.fullName || 'Nhân sự TechOne'
    });

    const newExpected = PosShiftService.recalculateExpectedBalance(shift);
    await shift.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.POS_SHIFT_VOUCHER,
      target: {
        model: 'PosShift',
        entityId: shift._id,
        code: voucherCode,
        name: `${payload.type === VOUCHER_TYPES.IN ? 'Phiếu thu' : 'Phiếu chi'} ${voucherCode} (${shift.shiftCode})`
      },
      changes: {
        before: { expectedEndingBalance: currentExpected },
        after: {
          voucherCode,
          voucherType: payload.type,
          amount,
          expectedEndingBalance: newExpected
        },
        diff: {
          expectedEndingBalance: payload.type === VOUCHER_TYPES.IN ? amount : -amount
        }
      },
      context: {
        reason: payload.reason,
        notes: `Danh mục: ${payload.category || 'Khác'} | Số tiền: ${amount.toLocaleString('vi-VN')} ₫`
      }
    });


    return shift;
  }

  /**
   * Chốt ca thu ngân (Kiểm đếm két tiền và lưu biên bản)
   */
  static async closeShift(shiftId, payload, currentUser) {
    const shift = await PosShift.findById(shiftId);
    if (!shift) {
      throw new AppError('Không tìm thấy ca làm việc cần chốt.', 404, 'SHIFT_NOT_FOUND');
    }

    if (shift.status !== SHIFT_STATUS.OPEN) {
      throw new AppError('Ca làm việc này đã được chốt trước đó.', 400, 'SHIFT_ALREADY_CLOSED');
    }

    // Chỉ chính thu ngân mở ca, hoặc quản lý chi nhánh / Super Admin mới được chốt ca
    const isOwner = shift.cashierId.toString() === currentUser.id.toString();
    const isManager =
      currentUser.role === USER_ROLES.SUPER_ADMIN ||
      (currentUser.role === USER_ROLES.BRANCH_MANAGER &&
        currentUser.branchId?.toString() === shift.branchId.toString());

    if (!isOwner && !isManager) {
      throw new AppError('Bạn không có quyền chốt ca làm việc của người khác.', 403, 'ACCESS_DENIED');
    }

    const actualEndingBalance = Number(payload.actualEndingBalance) || 0;
    const denominations = Array.isArray(payload.denominations) ? payload.denominations : [];
    if (denominations.length > 0) {
      const denomSum = denominations.reduce(
        (s, d) => s + Number(d.denomination || 0) * Number(d.count || 0),
        0
      );
      if (denomSum !== actualEndingBalance) {
        throw new AppError(
          `Tổng tiền kiểm đếm theo mệnh giá (${denomSum.toLocaleString('vi-VN')} ₫) không khớp với số tiền chốt ca (${actualEndingBalance.toLocaleString('vi-VN')} ₫).`,
          400,
          'DENOMINATION_MISMATCH'
        );
      }
    }

    const expected = PosShiftService.recalculateExpectedBalance(shift);
    const discrepancy = actualEndingBalance - expected;

    if (discrepancy !== 0 && (!payload.discrepancyNote || payload.discrepancyNote.trim().length < 3)) {
      throw new AppError(
        'Két tiền có chênh lệch. Vui lòng nhập lý do giải trình tối thiểu 3 ký tự trước khi chốt ca.',
        400,
        'DISCREPANCY_NOTE_REQUIRED'
      );
    }

    shift.expectedEndingBalance = expected;
    shift.actualEndingBalance = actualEndingBalance;
    shift.discrepancy = discrepancy;
    shift.discrepancyNote = (payload.discrepancyNote || '').trim();
    shift.denominations = denominations;
    shift.status = SHIFT_STATUS.CLOSED;
    shift.closedAt = new Date();

    if (isManager) {
      shift.approvedById = currentUser.id;
    }

    await shift.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.POS_SHIFT_CLOSE,
      target: {
        model: 'PosShift',
        entityId: shift._id,
        code: shift.shiftCode,
        name: `Ca thu ngân ${shift.shiftCode}`
      },
      changes: {
        before: { status: SHIFT_STATUS.OPEN },
        after: {
          status: SHIFT_STATUS.CLOSED,
          expectedEndingBalance: expected,
          actualEndingBalance,
          discrepancy: shift.discrepancy
        },
        diff: { discrepancy: shift.discrepancy }
      },
      context: {
        notes: shift.discrepancy !== 0
          ? `Chốt ca lệch ${shift.discrepancy.toLocaleString('vi-VN')} đ: ${shift.discrepancyNote || 'Không có giải trình'}`
          : 'Chốt ca cân đối két tiền thành công'
      }
    });


    return shift;
  }

  /**
   * Lấy lịch sử ca làm việc phục vụ báo cáo đối soát két tiền
   */
  static async getShiftHistory(query = {}, currentUser) {
    const {
      branchId,
      status,
      discrepancyStatus,
      search,
      startDate,
      endDate,
      cashierId,
      page = 1,
      limit = 20
    } = query;

    const filter = {};
    const scopeFilter = {};

    // Phân quyền Scoping
    if (currentUser.role === USER_ROLES.STAFF) {
      filter.cashierId = currentUser.id;
      scopeFilter.cashierId = currentUser.id;
    } else if (currentUser.role === USER_ROLES.BRANCH_MANAGER) {
      filter.branchId = currentUser.branchId;
      scopeFilter.branchId = currentUser.branchId;
      if (cashierId && cashierId !== 'ALL') filter.cashierId = cashierId;
    } else if (currentUser.role === USER_ROLES.SUPER_ADMIN) {
      if (branchId && branchId !== 'ALL') {
        filter.branchId = branchId;
        scopeFilter.branchId = branchId;
      }
      if (cashierId && cashierId !== 'ALL') filter.cashierId = cashierId;
    }

    if (status && status !== 'ALL') {
      filter.status = status;
    }

    if (discrepancyStatus === 'HAS_DISCREPANCY') {
      filter.discrepancy = { $ne: 0 };
    } else if (discrepancyStatus === 'UNRESOLVED') {
      filter.status = SHIFT_STATUS.CLOSED;
      filter.discrepancy = { $ne: 0 };
      filter['discrepancyResolution.status'] = { $ne: 'RESOLVED' };
    } else if (discrepancyStatus === 'RESOLVED') {
      filter.discrepancy = { $ne: 0 };
      filter['discrepancyResolution.status'] = 'RESOLVED';
    }

    if (search && String(search).trim()) {
      const escaped = String(search)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.shiftCode = new RegExp(escaped, 'i');
    }

    if (startDate || endDate) {
      filter.openedAt = {};
      if (startDate) filter.openedAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        if (!String(endDate).includes('T')) {
          end.setHours(23, 59, 59, 999);
        }
        filter.openedAt.$lte = end;
      }
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Number(limit) || 20);
    const skip = (pageNum - 1) * limitNum;

    const [shifts, total, summaryDocs, cashierIds] = await Promise.all([
      PosShift.find(filter)
        .sort({ openedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('branchId', 'name branchCode address')
        .populate('cashierId', 'fullName email phone')
        .populate('approvedById', 'fullName email')
        .lean(),
      PosShift.countDocuments(filter),
      PosShift.find(filter).select('cashSales discrepancy discrepancyResolution.status status').lean(),
      PosShift.distinct('cashierId', scopeFilter)
    ]);

    const cashiers = cashierIds.length
      ? await User.find({ _id: { $in: cashierIds } }).select('_id fullName').sort({ fullName: 1 }).lean()
      : [];

    const summary = summaryDocs.reduce(
      (acc, sh) => {
        acc.totalCashCollected += Number(sh.cashSales) || 0;
        if (Number(sh.discrepancy) !== 0) {
          acc.discrepancyCount += 1;
          acc.totalDiscrepancyAmount += Number(sh.discrepancy) || 0;
          if (sh.status === SHIFT_STATUS.CLOSED && sh.discrepancyResolution?.status !== 'RESOLVED') {
            acc.unresolvedCount += 1;
          }
        }
        return acc;
      },
      { totalCashCollected: 0, discrepancyCount: 0, totalDiscrepancyAmount: 0, unresolvedCount: 0 }
    );

    return {
      shifts,
      summary,
      cashiers,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1
      }
    };
  }

  /**
   * Lấy chi tiết 1 ca thu ngân kèm danh sách đơn hàng, phiếu thu/chi và đối soát chuyển khoản/VNPAY
   */
  static async getShiftDetail(shiftId, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(shiftId)) {
      throw new AppError('Mã ca làm việc không hợp lệ.', 400, 'INVALID_SHIFT_ID');
    }

    const shift = await PosShift.findById(shiftId)
      .populate('branchId', 'name branchCode address')
      .populate('cashierId', 'fullName email phone')
      .populate('approvedById', 'fullName email')
      .lean();

    if (!shift) {
      throw new AppError('Không tìm thấy ca thu ngân.', 404, 'SHIFT_NOT_FOUND');
    }

    const shiftBranchId = String(shift.branchId?._id || shift.branchId || '');
    const shiftCashierId = String(shift.cashierId?._id || shift.cashierId || '');

    if (currentUser.role === USER_ROLES.STAFF && shiftCashierId !== String(currentUser.id)) {
      throw new AppError('Bạn không có quyền xem chi tiết ca của thu ngân khác.', 403, 'FORBIDDEN');
    }
    if (currentUser.role === USER_ROLES.BRANCH_MANAGER && shiftBranchId !== String(currentUser.branchId || '')) {
      throw new AppError('Bạn không có quyền xem ca của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    const openedAt = new Date(shift.openedAt);
    const endWindow = shift.closedAt ? new Date(shift.closedAt) : new Date();
    const orders = await Order.find({
      branchId: shiftBranchId,
      staffId: shiftCashierId,
      $or: [
        { createdAt: { $gte: openedAt, $lte: endWindow } },
        { completedAt: { $gte: openedAt, $lte: endWindow } }
      ]
    })
      .select('orderCode orderType fulfillmentMethod orderStatus paymentMethod paymentStatus totalAmount refundedAmount customerInfo items createdAt completedAt')
      .sort({ createdAt: -1 })
      .lean();

    const bankTransferSummary = { count: 0, totalAmount: 0 };
    const vnpaySummary = { count: 0, totalAmount: 0 };
    const cashOrdersSummary = { count: 0, totalAmount: 0 };

    for (const ord of orders) {
      if (ord.orderStatus === ORDER_STATUS.CANCELLED) continue;
      const net = Math.max(0, Number(ord.totalAmount || 0) - Number(ord.refundedAmount || 0));
      if (ord.paymentMethod === PAYMENT_METHODS.BANK_TRANSFER) {
        bankTransferSummary.count += 1;
        bankTransferSummary.totalAmount += net;
      } else if (ord.paymentMethod === PAYMENT_METHODS.VNPAY) {
        vnpaySummary.count += 1;
        vnpaySummary.totalAmount += net;
      } else {
        cashOrdersSummary.count += 1;
        cashOrdersSummary.totalAmount += net;
      }
    }

    return {
      shift,
      orders,
      bankTransferSummary,
      vnpaySummary,
      cashOrdersSummary
    };
  }

  /**
   * Giám sát két tiền mặt trực tiếp theo thời gian thực & cảnh báo ca lệch tiền (UC-BM-03)
   */
  static async getLiveCashMonitor(query = {}, currentUser) {
    const filter = {};
    if (currentUser.role === USER_ROLES.BRANCH_MANAGER) {
      filter.branchId = currentUser.branchId;
    } else if (currentUser.role === USER_ROLES.SUPER_ADMIN && query.branchId && query.branchId !== 'ALL') {
      filter.branchId = query.branchId;
    }

    const [openShifts, unresolvedShifts] = await Promise.all([
      PosShift.find({ ...filter, status: SHIFT_STATUS.OPEN })
        .sort({ openedAt: -1 })
        .populate('branchId', 'name branchCode')
        .populate('cashierId', 'fullName email phone')
        .lean(),
      PosShift.find({
        ...filter,
        status: SHIFT_STATUS.CLOSED,
        discrepancy: { $ne: 0 },
        'discrepancyResolution.status': { $ne: 'RESOLVED' }
      })
        .sort({ closedAt: -1 })
        .limit(10)
        .populate('branchId', 'name branchCode')
        .populate('cashierId', 'fullName email phone')
        .lean()
    ]);

    const totalLiveCashInDrawers = openShifts.reduce(
      (sum, sh) => sum + (Number(sh.expectedEndingBalance) || 0),
      0
    );

    return {
      openShiftsCount: openShifts.length,
      totalLiveCashInDrawers,
      openShifts,
      unresolvedDiscrepancyCount: unresolvedShifts.length,
      unresolvedShifts
    };
  }

  /**
   * Quản lý chi nhánh lập biên bản xử lý lệch tiền cuối ca (UC-BM-03)
   */
  static async resolveDiscrepancy(shiftId, payload, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(shiftId)) {
      throw new AppError('Mã ca làm việc không hợp lệ.', 400, 'INVALID_SHIFT_ID');
    }

    const shift = await PosShift.findById(shiftId);
    if (!shift) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SHIFT_NOT_FOUND');
    }

    if (
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      shift.branchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError(
        'Bạn không có quyền xử lý lệch ca của chi nhánh khác.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    if (shift.status !== SHIFT_STATUS.CLOSED) {
      throw new AppError('Chỉ có thể lập biên bản xử lý lệch tiền cho ca đã chốt.', 400, 'SHIFT_NOT_CLOSED');
    }

    if (
      shift.cashierId.toString() === currentUser.id.toString() &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN
    ) {
      throw new AppError(
        'Vi phạm kiểm soát kép (Dual-Control): Quản lý không thể tự phê duyệt xử lý lệch két cho ca do chính mình đứng bán.',
        400,
        'DUAL_CONTROL_VIOLATION'
      );
    }

    if (!shift.discrepancy || shift.discrepancy === 0) {
      throw new AppError('Ca làm việc này cân đối (không có chênh lệch két).', 400, 'NO_DISCREPANCY_TO_RESOLVE');
    }

    shift.discrepancyResolution = {
      status: 'RESOLVED',
      resolutionType: payload.resolutionType,
      note: payload.note,
      resolvedById: currentUser.id,
      resolvedByName: currentUser.fullName || 'Quản lý chi nhánh',
      resolvedAt: new Date()
    };

    if (!shift.approvedById) {
      shift.approvedById = currentUser.id;
    }

    await shift.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.POS_SHIFT_DISCREPANCY_RESOLVE,
      target: {
        model: 'PosShift',
        entityId: shift._id,
        code: shift.shiftCode,
        name: `Xử lý lệch ca ${shift.shiftCode}`
      },
      changes: {
        after: {
          discrepancy: shift.discrepancy,
          resolutionType: payload.resolutionType,
          status: 'RESOLVED'
        }
      },
      context: {
        reason: payload.note,
        notes: `Xử lý chênh lệch ${shift.discrepancy.toLocaleString('vi-VN')} ₫ theo hình thức ${payload.resolutionType}`
      }
    });


    return shift;
  }
}
