import crypto from 'crypto';
import mongoose from 'mongoose';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { InterBranchSettlement, SETTLEMENT_STATUS, SETTLEMENT_TYPE } from './interBranchSettlement.model.js';
import { Branch } from '../branches/branch.model.js';
import { AppError } from '../../utils/appError.js';
import { USER_ROLES } from '../users/user.model.js';

const CENTRALIZED_PAYMENT_METHODS = new Set(['VNPAY', 'STRIPE', 'BANK_TRANSFER']);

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
   * Chỉ phát sinh khi tiền khách trả đi qua kênh thanh toán tập trung tại HQ (VNPAY/STRIPE/BANK_TRANSFER)
   */
  static async recordOrderSettlement(order) {
    if (!order || !order._id) return null;

    // Chỉ tạo đối soát khi đơn đã thanh toán hoặc hoàn tất
    if (!['PAID', 'COMPLETED'].includes(order.paymentStatus) && order.orderStatus !== 'COMPLETED') {
      return null;
    }

    // Nếu đơn POS tại quầy hoặc thanh toán tiền mặt/COD tại chi nhánh thì chi nhánh tự thu tiền, không tạo phiếu HQ nợ chi nhánh
    if (order.orderType === 'POS_STORE') {
      return null;
    }
    if (!CENTRALIZED_PAYMENT_METHODS.has(String(order.paymentMethod || '').toUpperCase())) {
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
    const settlementType =
      order.fulfillmentMethod === 'CLICK_COLLECT'
        ? SETTLEMENT_TYPE.CLICK_AND_COLLECT_PAYOUT
        : SETTLEMENT_TYPE.CROSS_BRANCH_DISPATCH;

    // Kiểm tra xem đã có bản ghi đối soát cho đơn này chưa
    const existing = await InterBranchSettlement.findOne({ orderId: order._id });
    if (existing) {
      if ([SETTLEMENT_STATUS.SETTLED, SETTLEMENT_STATUS.CANCELLED].includes(existing.status)) {
        return existing;
      }
      existing.type = settlementType;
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
      type: settlementType,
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
   * Tự động hủy phiếu bù trừ đang chờ thanh toán nếu đơn hàng gốc bị hủy hoặc hoàn trả toàn bộ
   */
  static async cancelOrderSettlement(orderId, reason = 'Đơn hàng gốc đã bị hủy hoặc hoàn trả toàn bộ', session = null) {
    if (!orderId) return null;
    const existing = await InterBranchSettlement.findOne({
      orderId,
      status: SETTLEMENT_STATUS.PENDING_CLEARING
    }).session(session);
    if (!existing) return null;

    return InterBranchSettlement.findOneAndUpdate(
      { _id: existing._id, status: SETTLEMENT_STATUS.PENDING_CLEARING },
      {
        $set: {
          status: SETTLEMENT_STATUS.CANCELLED,
          notes: [existing.notes, reason].filter(Boolean).join(' | ')
        }
      },
      { new: true, session }
    );
  }

  /**
   * Hủy hoặc điều chỉnh khoản bù trừ PENDING_CLEARING khi đơn hàng bị trả hàng toàn phần / một phần
   */
  static async cancelOrAdjustOnReturn(order) {
    if (!order || !order._id) return null;
    if (['RETURNED', 'CANCELLED'].includes(order.orderStatus)) {
      return this.cancelOrderSettlement(order._id, `Tự động hủy do đơn ${order.orderCode} đã ${order.orderStatus}`);
    }
    return this.recalculateAfterPartialReturn(
      order,
      `Tự động điều chỉnh sau hoàn trả một phần đơn ${order.orderCode}`
    );
  }

  static async recalculateAfterPartialReturn(order, reason = 'Hoàn trả một phần đơn hàng') {
    if (!order?._id) return null;
    const amounts = this.computeSettlementAmounts(order);
    if (amounts.orderAmount === 0) return this.cancelOrderSettlement(order._id, reason);

    const filter = { orderId: order._id, status: SETTLEMENT_STATUS.PENDING_CLEARING };
    const existing = await InterBranchSettlement.findOne(filter).select('notes').lean();
    if (!existing) return null;
    return InterBranchSettlement.findOneAndUpdate(
      filter,
      { $set: { ...amounts, notes: [existing.notes, reason].filter(Boolean).join(' | ') } },
      { new: true }
    );
  }

  /**
   * Tạo phiếu bù trừ loại CROSS_BRANCH_EXCHANGE khi khách đổi máy tại chi nhánh khác chi nhánh bán gốc
   */
  static async recordCrossBranchExchange(originalOrder, newOrder) {
    if (!originalOrder || !newOrder) return null;
    const sourceBranchId = originalOrder.branchId?._id || originalOrder.branchId;
    const fulfillingBranchId = newOrder.branchId?._id || newOrder.branchId;
    if (!sourceBranchId || !fulfillingBranchId) return null;
    if (sourceBranchId.toString() === fulfillingBranchId.toString()) return null;

    const orderAmount = Number(newOrder.totalAmount) || 0;
    const actualItemsCost = (newOrder.items || []).reduce(
      (sum, it) => sum + Number(it.costPrice || 0) * Number(it.quantity || 1),
      0
    );
    const cogsAmount = actualItemsCost > 0 ? Math.round(actualItemsCost) : Math.round(orderAmount * 0.85);
    const fulfillmentFee = Math.round(orderAmount * 0.03);

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const settlementCode = `STL-${dateStr}-${randomSuffix}`;

    return InterBranchSettlement.create({
      settlementCode,
      type: SETTLEMENT_TYPE.CROSS_BRANCH_EXCHANGE,
      orderId: newOrder._id,
      orderCode: newOrder.orderCode || originalOrder.orderCode,
      sourceBranchId,
      fulfillingBranchId,
      orderAmount,
      cogsAmount,
      fulfillmentFee,
      totalPayableToBranch: cogsAmount + fulfillmentFee,
      status: SETTLEMENT_STATUS.PENDING_CLEARING,
      notes: `Đổi máy chéo chi nhánh từ đơn gốc ${originalOrder.orderCode}`
    });
  }

  /**
   * Lấy danh sách các khoản bù trừ công nợ nội bộ
   */
  static async getSettlements(query = {}, currentUser) {
    const {
      branchId,
      settlementId,
      status,
      type,
      startDate,
      endDate,
      search,
      flaggedOnly,
      page = 1,
      limit = 20
    } = query;

    const filter = {};

    if (settlementId && mongoose.Types.ObjectId.isValid(settlementId)) {
      filter._id = new mongoose.Types.ObjectId(settlementId);
    }

    // Phân quyền Scoping (cast ObjectId để aggregate $match khớp chính xác)
    if (currentUser.role === USER_ROLES.BRANCH_MANAGER || currentUser.role === USER_ROLES.STAFF) {
      const userBranchObjId = mongoose.Types.ObjectId.isValid(currentUser.branchId)
        ? new mongoose.Types.ObjectId(currentUser.branchId)
        : currentUser.branchId;
      filter.$or = [
        { fulfillingBranchId: userBranchObjId },
        { sourceBranchId: userBranchObjId }
      ];
    } else if (currentUser.role === USER_ROLES.SUPER_ADMIN) {
      if (branchId && branchId !== 'ALL') {
        const branchObjId = mongoose.Types.ObjectId.isValid(branchId)
          ? new mongoose.Types.ObjectId(branchId)
          : branchId;
        filter.$or = [
          { fulfillingBranchId: branchObjId },
          { sourceBranchId: branchObjId }
        ];
      }
    }

    if (status && status !== 'ALL') {
      filter.status = status;
    }

    if (flaggedOnly === 'true' || flaggedOnly === true) {
      filter['discrepancyReport.isFlagged'] = true;
    }

    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const searchCond = {
        $or: [
          { settlementCode: regex },
          { orderCode: regex },
          { bankTransferRef: regex },
          { notes: regex }
        ]
      };
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, searchCond];
        delete filter.$or;
      } else {
        Object.assign(filter, searchCond);
      }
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
        .populate('sourceBranchId', 'name branchCode address isHeadquarter')
        .populate('fulfillingBranchId', 'name branchCode address')
        .populate('clearedById', 'fullName email')
        .populate('discrepancyReport.reportedById', 'fullName email')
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
              $sum: {
                $cond: [{ $ne: ['$status', SETTLEMENT_STATUS.CANCELLED] }, '$fulfillmentFee', 0]
              }
            },
            flaggedCount: {
              $sum: {
                $cond: [{ $eq: ['$discrepancyReport.isFlagged', true] }, 1, 0]
              }
            }
          }
        }
      ])
    ]);

    const summary = summaryAgg[0] || {
      totalPendingPayable: 0,
      totalSettled: 0,
      totalFulfillmentFees: 0,
      flaggedCount: 0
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
      const current = await InterBranchSettlement.findById(settlementId).select('status').lean();
      if (!current) {
        throw new AppError('Không tìm thấy phiếu đối soát bù trừ.', 404, 'SETTLEMENT_NOT_FOUND');
      }
      if (current.status === SETTLEMENT_STATUS.CANCELLED) {
        throw new AppError('Không thể duyệt thanh toán cho phiếu bù trừ đã bị hủy.', 400, 'CANNOT_SETTLE_CANCELLED');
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

  /**
   * Kế toán Trụ sở duyệt thanh toán bù trừ hàng loạt nhiều phiếu cùng lúc (1 mã giao dịch FT)
   */
  static async batchSettle(payload, currentUser) {
    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      throw new AppError('Chỉ Kế toán Trụ sở chính (SUPER_ADMIN) mới có quyền duyệt thanh toán hàng loạt.', 403, 'ACCESS_DENIED');
    }

    const docs = await InterBranchSettlement.find({
      _id: { $in: payload.ids }
    });
    if (docs.length === 0) {
      throw new AppError('Không tìm thấy phiếu bù trừ nào hợp lệ.', 404, 'SETTLEMENT_NOT_FOUND');
    }

    const invalid = docs.find((d) => d.status !== SETTLEMENT_STATUS.PENDING_CLEARING);
    if (invalid) {
      throw new AppError(
        `Phiếu ${invalid.settlementCode} không ở trạng thái Chờ thanh toán (${invalid.status}).`,
        400,
        'INVALID_BATCH_STATUS'
      );
    }

    const now = new Date();
    let totalAmount = 0;
    for (const doc of docs) {
      doc.status = SETTLEMENT_STATUS.SETTLED;
      doc.clearedAt = now;
      doc.clearedById = currentUser.id;
      doc.bankTransferRef = payload.bankTransferRef;
      if (payload.notes) doc.notes = payload.notes;
      totalAmount += Number(doc.totalPayableToBranch || 0);
      await doc.save();
    }

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.SETTLEMENT_PAYMENT,
      target: {
        model: 'InterBranchSettlement',
        entityId: docs[0]._id,
        code: `BATCH-${docs.length}`,
        name: `Duyệt trả hàng loạt ${docs.length} phiếu bù trừ`
      },
      context: {
        reason: payload.notes || `Chuyển khoản gộp ${docs.length} phiếu | Mã GD: ${payload.bankTransferRef}`
      },
      changes: {
        after: {
          settledCount: docs.length,
          totalAmount,
          bankTransferRef: payload.bankTransferRef,
          codes: docs.map((d) => d.settlementCode)
        }
      }
    });

    return {
      settledCount: docs.length,
      totalAmount,
      bankTransferRef: payload.bankTransferRef
    };
  }

  /**
   * Chi nhánh phản ánh sai lệch / chưa nhận được tiền sau khi HQ đánh dấu SETTLED
   */
  static async reportDiscrepancy(settlementId, payload, currentUser) {
    const settlement = await InterBranchSettlement.findById(settlementId);
    if (!settlement) {
      throw new AppError('Không tìm thấy phiếu đối soát bù trừ.', 404, 'SETTLEMENT_NOT_FOUND');
    }

    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      const userBranchId = currentUser.branchId?.toString();
      const matchesBranch =
        settlement.fulfillingBranchId?.toString() === userBranchId ||
        settlement.sourceBranchId?.toString() === userBranchId;
      if (!matchesBranch) {
        throw new AppError('Bạn không có quyền báo sai lệch cho phiếu của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    if (settlement.status !== SETTLEMENT_STATUS.SETTLED) {
      throw new AppError('Chỉ có thể phản ánh sai lệch cho phiếu đã đánh dấu Đã bù trừ (SETTLED).', 400, 'INVALID_STATUS_FOR_DISCREPANCY');
    }

    settlement.discrepancyReport = {
      isFlagged: true,
      note: payload.note,
      reportedById: currentUser.id,
      reportedAt: new Date(),
      resolvedAt: null,
      resolutionNote: ''
    };
    await settlement.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.SETTLEMENT_DISCREPANCY_REPORT,
      target: {
        model: 'InterBranchSettlement',
        entityId: settlement._id,
        code: settlement.settlementCode,
        name: `Báo sai lệch đối soát ${settlement.settlementCode}`
      },
      context: { reason: payload.note }
    });

    return settlement;
  }

  /**
   * Kế toán HQ xác nhận đã xử lý xong sai lệch đối soát
   */
  static async resolveDiscrepancy(settlementId, payload, currentUser) {
    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      throw new AppError('Chỉ Kế toán HQ (SUPER_ADMIN) mới có quyền đóng phản ánh sai lệch.', 403, 'ACCESS_DENIED');
    }

    const settlement = await InterBranchSettlement.findById(settlementId);
    if (!settlement) {
      throw new AppError('Không tìm thấy phiếu đối soát bù trừ.', 404, 'SETTLEMENT_NOT_FOUND');
    }

    if (!settlement.discrepancyReport?.isFlagged) {
      throw new AppError('Phiếu này hiện không có phản ánh sai lệch đang mở.', 400, 'NO_ACTIVE_DISCREPANCY');
    }

    settlement.discrepancyReport.isFlagged = false;
    settlement.discrepancyReport.resolvedAt = new Date();
    settlement.discrepancyReport.resolutionNote = payload.resolutionNote;
    await settlement.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.SETTLEMENT_DISCREPANCY_RESOLVE,
      target: {
        model: 'InterBranchSettlement',
        entityId: settlement._id,
        code: settlement.settlementCode,
        name: `Xử lý sai lệch đối soát ${settlement.settlementCode}`
      },
      context: { reason: payload.resolutionNote }
    });

    return settlement;
  }
}
