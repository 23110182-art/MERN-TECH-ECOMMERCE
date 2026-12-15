import crypto from 'crypto';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { InterBranchSettlement, SETTLEMENT_STATUS, SETTLEMENT_TYPE } from './interBranchSettlement.model.js';
import { Branch } from '../branches/branch.model.js';
import { AppError } from '../../utils/appError.js';
import { USER_ROLES } from '../users/user.model.js';

export class SettlementService {
  /**
   * Tính toán doanh thu giữ lại, giá vốn thực (COGS từ costPrice của SKU, fallback 85% nếu chưa khai báo) và phí vận hành 3%
   */
  static computeSettlementAmounts(order) {
    const grossReturned = (order.returnHistory || []).reduce(
      (sum, entry) => sum + Number(entry.grossRefundAmount ?? entry.refundAmount ?? 0),
      0
    );
    const returnedAmount = grossReturned > 0 ? grossReturned : Number(order.refundedAmount || 0);
    const orderAmount = Math.max(0, Number(order.totalAmount || 0) - returnedAmount);

    const realCogs = (order.items || []).reduce((sum, item) => {
      const keptQty = Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));
      return sum + keptQty * Math.max(0, Number(item.costPrice || 0));
    }, 0);

    const cogsAmount = realCogs > 0 ? Math.min(Math.round(realCogs), orderAmount) : Math.round(orderAmount * 0.85);
    const fulfillmentFee = Math.round(orderAmount * 0.03);
    const totalPayableToBranch = cogsAmount + fulfillmentFee;

    return { orderAmount, cogsAmount, fulfillmentFee, totalPayableToBranch };
  }

  /**
   * Tự động tạo bản ghi bù trừ nội bộ khi đơn hàng Online / Click & Collect hoàn tất
   */
  static async recordOrderSettlement(order) {
    if (!order || !order._id) return null;

    // Chỉ tạo đối soát khi đơn đã thanh toán hoặc hoàn tất
    if (!['PAID', 'COMPLETED'].includes(order.paymentStatus) && order.orderStatus !== 'COMPLETED') {
      return null;
    }

    // Nếu đơn POS tại quầy và do chính chi nhánh đó thu tiền mặt thì không cần đối soát liên chi nhánh
    if (order.orderType === 'POS_STORE') {
      return null;
    }

    // Xác định Trụ sở chính (HQ) là nơi giữ tiền thanh toán online
    const hqBranch = await Branch.findOne({ isHeadquarter: true }).lean();
    const sourceBranchId = hqBranch ? hqBranch._id : order.branchId;
    const fulfillingBranchId = order.branchId;

    if (!fulfillingBranchId) return null;

    // Nếu chi nhánh xuất hàng chính là Trụ sở chính thì không phát sinh bù trừ chéo
    if (sourceBranchId && sourceBranchId.toString() === fulfillingBranchId.toString()) {
      return null;
    }

    const amounts = SettlementService.computeSettlementAmounts(order);

    // Kiểm tra xem đã có bản ghi đối soát cho đơn này chưa
    const existing = await InterBranchSettlement.findOne({ orderId: order._id });
    if (existing) {
      if (existing.status === SETTLEMENT_STATUS.SETTLED) return existing;
      existing.orderAmount = amounts.orderAmount;
      existing.cogsAmount = amounts.cogsAmount;
      existing.fulfillmentFee = amounts.fulfillmentFee;
      existing.totalPayableToBranch = amounts.totalPayableToBranch;
      await existing.save();
      return existing;
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const settlementCode = `STL-${dateStr}-${randomSuffix}`;

    const settlement = await InterBranchSettlement.create({
      settlementCode,
      type: SETTLEMENT_TYPE.CLICK_AND_COLLECT_PAYOUT,
      orderId: order._id,
      orderCode: order.orderCode,
      sourceBranchId,
      fulfillingBranchId,
      ...amounts,
      status: SETTLEMENT_STATUS.PENDING_CLEARING
    });

    return settlement;
  }

  /**
   * Hủy hoặc điều chỉnh khoản bù trừ PENDING_CLEARING khi đơn hàng bị trả hàng toàn phần / một phần
   */
  static async cancelOrAdjustOnReturn(order) {
    if (!order || !order._id) return null;
    const existing = await InterBranchSettlement.findOne({ orderId: order._id });
    if (!existing || existing.status !== SETTLEMENT_STATUS.PENDING_CLEARING) {
      return existing;
    }

    if (['RETURNED', 'CANCELLED'].includes(order.orderStatus)) {
      existing.status = SETTLEMENT_STATUS.CANCELLED;
      existing.notes = [existing.notes, `Tự động hủy do đơn ${order.orderCode} đã ${order.orderStatus}`]
        .filter(Boolean)
        .join(' | ');
      await existing.save();
      return existing;
    }

    const amounts = SettlementService.computeSettlementAmounts(order);
    existing.orderAmount = amounts.orderAmount;
    existing.cogsAmount = amounts.cogsAmount;
    existing.fulfillmentFee = amounts.fulfillmentFee;
    existing.totalPayableToBranch = amounts.totalPayableToBranch;
    existing.notes = [existing.notes, `Tự động điều chỉnh sau hoàn trả một phần đơn ${order.orderCode}`]
      .filter(Boolean)
      .join(' | ');
    await existing.save();
    return existing;
  }

  /**
   * Lấy danh sách các khoản bù trừ công nợ nội bộ
   */
  static async getSettlements(query = {}, currentUser) {
    const {
      branchId,
      status,
      type,
      startDate,
      endDate,
      page = 1,
      limit = 20
    } = query;

    const filter = {};

    // Phân quyền Scoping
    if (currentUser.role === USER_ROLES.BRANCH_MANAGER || currentUser.role === USER_ROLES.STAFF) {
      const userBranchId = currentUser.branchId;
      filter.$or = [
        { fulfillingBranchId: userBranchId },
        { sourceBranchId: userBranchId }
      ];
    } else if (currentUser.role === USER_ROLES.SUPER_ADMIN) {
      if (branchId && branchId !== 'ALL') {
        filter.$or = [
          { fulfillingBranchId: branchId },
          { sourceBranchId: branchId }
        ];
      }
    }

    if (status && status !== 'ALL') {
      filter.status = status;
    }

    if (type && type !== 'ALL') {
      filter.type = type;
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.max(1, Number(limit) || 20);
    const skip = (pageNum - 1) * limitNum;

    const [settlements, total, summaryAgg] = await Promise.all([
      InterBranchSettlement.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('sourceBranchId', 'name code address isHeadquarter')
        .populate('fulfillingBranchId', 'name code address')
        .populate('clearedById', 'fullName email')
        .lean(),
      InterBranchSettlement.countDocuments(filter),
      InterBranchSettlement.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalPendingPayable: {
              $sum: {
                $cond: [{ $eq: ['$status', SETTLEMENT_STATUS.PENDING_CLEARING] }, '$totalPayableToBranch', 0]
              }
            },
            totalSettled: {
              $sum: {
                $cond: [{ $eq: ['$status', SETTLEMENT_STATUS.SETTLED] }, '$totalPayableToBranch', 0]
              }
            },
            totalFulfillmentFees: {
              $sum: '$fulfillmentFee'
            }
          }
        }
      ])
    ]);

    const summary = summaryAgg[0] || {
      totalPendingPayable: 0,
      totalSettled: 0,
      totalFulfillmentFees: 0
    };

    return {
      settlements,
      summary,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1
      }
    };
  }

  /**
   * Kế toán Trụ sở xác nhận thanh toán bù trừ tiền cho Chi nhánh
   */
  static async settlePayment(settlementId, payload, currentUser) {
    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      throw new AppError('Chỉ Kế toán Trụ sở chính (SUPER_ADMIN) mới có quyền duyệt thanh toán bù trừ.', 403, 'ACCESS_DENIED');
    }

    const update = {
      status: SETTLEMENT_STATUS.SETTLED,
      clearedAt: new Date(),
      clearedById: currentUser.id,
      bankTransferRef: payload.bankTransferRef || ''
    };
    if (payload.notes) update.notes = payload.notes;

    const settlement = await InterBranchSettlement.findOneAndUpdate(
      { _id: settlementId, status: SETTLEMENT_STATUS.PENDING_CLEARING },
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!settlement) {
      if (!(await InterBranchSettlement.exists({ _id: settlementId }))) {
        throw new AppError('Không tìm thấy phiếu đối soát bù trừ.', 404, 'SETTLEMENT_NOT_FOUND');
      }
      throw new AppError('Khoản bù trừ này đã được thanh toán trước đó.', 400, 'ALREADY_SETTLED');
    }

    await AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.SETTLEMENT_PAYMENT,
      target: {
        model: 'InterBranchSettlement',
        entityId: settlement._id,
        code: settlement.settlementCode
      },
      changes: {
        before: { status: SETTLEMENT_STATUS.PENDING_CLEARING },
        after: {
          status: settlement.status,
          orderCode: settlement.orderCode,
          amount: settlement.totalPayableToBranch,
          sourceBranchId: settlement.sourceBranchId,
          fulfillingBranchId: settlement.fulfillingBranchId,
          bankTransferRef: settlement.bankTransferRef
        }
      }
    });

    return settlement;
  }
}
