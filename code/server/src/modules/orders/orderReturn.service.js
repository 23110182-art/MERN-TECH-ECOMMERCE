import crypto from 'crypto';
import mongoose from 'mongoose';
import { Order, ORDER_STATUS, PAYMENT_STATUS } from './order.model.js';
import { OrderService } from './order.service.js';
import { BranchInventory } from '../inventory/inventory.model.js';
import { Serial, SERIAL_STATUS } from '../serials/serial.model.js';
import { AppError } from '../../utils/appError.js';
import { USER_ROLES } from '../users/user.model.js';
import { PosShiftService } from '../shifts/posShift.service.js';
import { SettlementService } from '../accounting/settlement.service.js';
import { PosShift, SHIFT_STATUS } from '../shifts/posShift.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { APPROVAL_THRESHOLDS, APPROVAL_TYPES } from '../approvals/approval.model.js';
import { ApprovalService } from '../approvals/approval.service.js';
import { Product } from '../products/product.model.js';

export class OrderReturnService {
  /**
   * Xử lý Trả hàng & Hoàn tiền tại quầy (UC-ORD-12 & UC-BM-04)
   * Tự động kiểm tra Serial, hoàn kho (nếu GOOD) hoặc chuyển Serial sang DEFECTIVE (nếu hàng lỗi),
   * cập nhật trạng thái đơn hàng, cập nhật cashRefunds trong Ca POS và ghi Audit Log.
   */
  static async processReturn(orderId, payload, currentUser, options = {}) {
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      throw new AppError('Mã đơn hàng không hợp lệ.', 400, 'INVALID_ORDER_ID');
    }

    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần trả.', 404, 'ORDER_NOT_FOUND');
    }

    // 1. Bảo mật chi nhánh (Cross-branch isolation)
    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      currentUser.branchId &&
      order.branchId.toString() !== currentUser.branchId.toString()
    ) {
      throw new AppError(
        'Bạn không có quyền xử lý trả hàng cho đơn thuộc chi nhánh khác.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    // 2. Chỉ cho phép trả hàng từ đơn COMPLETED hoặc PARTIALLY_RETURNED
    if (![ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED].includes(order.orderStatus)) {
      throw new AppError(
        `Chỉ có thể trả hàng cho đơn đã hoàn tất (COMPLETED). Trạng thái hiện tại: ${order.orderStatus}.`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    const previousStatus = order.orderStatus;
    const previousRefunded = Number(order.refundedAmount || 0);
    const requestedItems = payload.items || [];

    // 3. Validate toàn bộ items & serials trước khi sửa dữ liệu (All-or-nothing pre-flight check)
    const validatedOperations = [];
    const seenOrderItemIds = new Set();
    let totalRefundAmount = 0;

    for (const reqItem of requestedItems) {
      const orderItem = (order.items || []).find((it) => {
        if (reqItem.orderItemId) {
          return it._id.toString() === reqItem.orderItemId.toString();
        }
        return it.productSkuId.toString() === reqItem.productSkuId.toString();
      });

      if (!orderItem) {
        throw new AppError('Sản phẩm yêu cầu trả không tồn tại trong đơn hàng này.', 404, 'ORDER_ITEM_NOT_FOUND');
      }

      const itemKey = orderItem._id.toString();
      if (seenOrderItemIds.has(itemKey)) {
        throw new AppError('Không được gửi trùng lặp cùng một sản phẩm trong một lần trả hàng.', 400, 'DUPLICATE_RETURN_ITEM');
      }
      seenOrderItemIds.add(itemKey);

      const qtyToReturn = Number(reqItem.quantity);
      const alreadyReturnedQty = Number(orderItem.returnedQuantity || 0);
      const remainingQty = Number(orderItem.quantity) - alreadyReturnedQty;

      if (qtyToReturn <= 0 || qtyToReturn > remainingQty) {
        throw new AppError(
          `Số lượng trả cho '${orderItem.productName}' (${qtyToReturn}) vượt quá số lượng còn lại có thể trả (${remainingQty}).`,
          400,
          'RETURN_QUANTITY_EXCEEDED'
        );
      }

      const assignedList = Array.isArray(orderItem.serialsAssigned) ? orderItem.serialsAssigned : [];
      const alreadyReturnedSerialSet = new Set(
        (orderItem.returnedSerials || []).map((s) => s.trim().toUpperCase())
      );
      const activeSerialSet = new Set(
        assignedList.map((s) => s.trim().toUpperCase()).filter((s) => !alreadyReturnedSerialSet.has(s))
      );

      let cleanSerials = [];
      if (activeSerialSet.size > 0) {
        cleanSerials = (reqItem.serialsReturned || []).map((s) => s.trim().toUpperCase()).filter(Boolean);

        if (cleanSerials.length !== qtyToReturn) {
          throw new AppError(
            `Sản phẩm '${orderItem.productName}' quản lý theo Serial. Vui lòng chọn đúng ${qtyToReturn} mã Serial cần trả.`,
            400,
            'RETURN_SERIAL_COUNT_MISMATCH'
          );
        }

        if (new Set(cleanSerials).size !== cleanSerials.length) {
          throw new AppError('Danh sách mã Serial trả lại chứa mã trùng lặp.', 400, 'DUPLICATE_RETURN_SERIAL');
        }

        for (const sn of cleanSerials) {
          if (!activeSerialSet.has(sn)) {
            throw new AppError(
              `Mã Serial '${sn}' không thuộc đơn hàng này hoặc đã được hoàn trả trước đó.`,
              400,
              'INVALID_RETURN_SERIAL'
            );
          }
        }

        const dbSerials = await Serial.find({ serialNumber: { $in: cleanSerials } }).lean();
        if (dbSerials.length !== cleanSerials.length) {
          throw new AppError('Một số mã Serial không tồn tại trong kho dữ liệu.', 404, 'SERIAL_NOT_FOUND');
        }

        for (const dbSer of dbSerials) {
          if (dbSer.status !== SERIAL_STATUS.SOLD) {
            throw new AppError(
              `Mã Serial '${dbSer.serialNumber}' đang ở trạng thái ${dbSer.status} (không thể hoàn trả trực tiếp).`,
              400,
              'SERIAL_NOT_ELIGIBLE_FOR_RETURN'
            );
          }
        }
      }

      const subtotalRefund = Number(orderItem.unitPrice || 0) * qtyToReturn;
      totalRefundAmount += subtotalRefund;

      validatedOperations.push({
        orderItem,
        qtyToReturn,
        condition: reqItem.condition || 'GOOD',
        cleanSerials,
        subtotalRefund
      });
    }

    // Chuẩn hóa hoàn tiền theo tỷ lệ giảm giá & chặn trần không vượt quá (order.totalAmount - previousRefunded)
    const grossItemsTotal = (order.items || []).reduce(
      (sum, it) => sum + Number(it.unitPrice || 0) * Number(it.quantity || 1),
      0
    );
    const orderDiscount = Math.max(0, Number(order.discountAmount || 0));
    if (orderDiscount > 0 && grossItemsTotal > 0) {
      totalRefundAmount = Math.round(
        (totalRefundAmount * Math.max(0, grossItemsTotal - orderDiscount)) / grossItemsTotal
      );
    }
    const maxRemainingRefundable = Math.max(0, Number(order.totalAmount || 0) - previousRefunded);
    totalRefundAmount = Math.min(totalRefundAmount, maxRemainingRefundable);

    if (
      !options.bypassApproval &&
      currentUser?.role === USER_ROLES.STAFF &&
      totalRefundAmount > APPROVAL_THRESHOLDS.HIGH_VALUE_RETURN_VND
    ) {
      throw new AppError(
        `Yêu cầu hoàn tiền ${totalRefundAmount.toLocaleString('vi-VN')} ₫ vượt ngưỡng ${APPROVAL_THRESHOLDS.HIGH_VALUE_RETURN_VND.toLocaleString('vi-VN')} ₫, cần Quản lý Chi nhánh phê duyệt.`,
        403,
        'APPROVAL_REQUIRED'
      );
    }

    const refundMethodPrecheck = payload.refundMethod || 'CASH';
    if (!options.skipShiftRecord && !options.bypassApproval && refundMethodPrecheck === 'CASH' && order.branchId) {
      const openShift = await PosShift.findOne({ branchId: order.branchId, status: SHIFT_STATUS.OPEN }).lean();
      if (!openShift) {
        throw new AppError(
          'Vui lòng mở ca bán hàng trước khi thực hiện hoàn tiền mặt tại quầy.',
          400,
          'SHIFT_NOT_OPEN'
        );
      }
    }

    // 4. Thực thi hoàn kho & cập nhật trạng thái Serial
    const historyItems = [];
    for (const op of validatedOperations) {
      const { orderItem, qtyToReturn, condition, cleanSerials, subtotalRefund } = op;

      orderItem.returnedQuantity = Number(orderItem.returnedQuantity || 0) + qtyToReturn;
      if (cleanSerials.length > 0) {
        orderItem.returnedSerials = [...(orderItem.returnedSerials || []), ...cleanSerials];
      }

      if (condition === 'GOOD') {
        await BranchInventory.findOneAndUpdate(
          { branchId: order.branchId, productSkuId: orderItem.productSkuId },
          {
            $inc: { quantity: qtyToReturn },
            $setOnInsert: { productId: orderItem.productId }
          },
          { upsert: true }
        );

        if (cleanSerials.length > 0) {
          await Serial.updateMany(
            { serialNumber: { $in: cleanSerials } },
            {
              $set: {
                status: SERIAL_STATUS.IN_STOCK,
                branchId: order.branchId,
                orderId: null,
                orderItemId: null,
                soldAt: null,
                warrantyEndDate: null
              }
            }
          );
        }
      } else {
        // DEFECTIVE: Không cộng lại tồn kho bán ngay để tránh bán nhầm hàng lỗi cho khách khác
        if (cleanSerials.length > 0) {
          await Serial.updateMany(
            { serialNumber: { $in: cleanSerials } },
            {
              $set: {
                status: SERIAL_STATUS.DEFECTIVE,
                branchId: order.branchId,
                orderId: null,
                orderItemId: null
              }
            }
          );
        }
      }

      historyItems.push({
        orderItemId: orderItem._id,
        productSkuId: orderItem.productSkuId,
        sku: orderItem.sku,
        productName: orderItem.productName,
        quantity: qtyToReturn,
        unitPrice: orderItem.unitPrice,
        subtotalRefund,
        condition,
        serialsReturned: cleanSerials
      });
    }

    // 5. Cập nhật trạng thái Order & lưu lịch sử trả hàng
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const returnCode = `RTN-${dateStr}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const refundMethod = payload.refundMethod || 'CASH';
    const returnRecord = {
      returnCode,
      returnedAt: now,
      processedById: currentUser?.id || currentUser?._id || null,
      processedByName: currentUser?.fullName || 'Nhân sự TechOne',
      refundMethod,
      refundAmount: totalRefundAmount,
      reason: payload.reason || 'Khách yêu cầu trả hàng tại quầy',
      items: historyItems
    };

    order.refundedAmount = previousRefunded + totalRefundAmount;
    const isFullyReturned = (order.items || []).every(
      (it) => Number(it.returnedQuantity || 0) >= Number(it.quantity || 1)
    );

    order.orderStatus = isFullyReturned ? ORDER_STATUS.RETURNED : ORDER_STATUS.PARTIALLY_RETURNED;
    if (isFullyReturned) {
      order.paymentStatus = PAYMENT_STATUS.REFUNDED;
    }
    order.returnHistory = [...(order.returnHistory || []), returnRecord];

    await order.save();

    if (isFullyReturned) {
      try {
        await SettlementService.cancelOrderSettlement(
          order._id,
          `Hoàn trả toàn bộ đơn (${returnCode})`
        );
      } catch (settleErr) {
        console.warn('Could not cancel order settlement on return:', settleErr.message);
      }
    } else {
      try {
        await SettlementService.recalculateAfterPartialReturn(
          order,
          `Hoàn trả một phần (${returnCode})`
        );
      } catch (settleErr) {
        console.warn('Could not recalculate order settlement on partial return:', settleErr.message);
      }
    }

    // 6. Ghi nhận giảm quỹ tiền mặt vào Ca POS đang mở (nếu hoàn tiền mặt)
    let shiftAdjusted = false;
    if (!options.skipShiftRecord && refundMethod === 'CASH') {
      try {
        const updatedShift = await PosShiftService.recordCashRefund(
          order.branchId,
          currentUser?.id || currentUser?._id,
          totalRefundAmount
        );
        shiftAdjusted = Boolean(updatedShift);
      } catch (err) {
        console.warn('Could not record cash refund to POS shift:', err.message);
      }
    }

    // 7. Ghi Audit Log
    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_RETURN,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Trả hàng đơn ${order.orderCode} (${returnCode})`
      },
      changes: {
        before: { orderStatus: previousStatus, refundedAmount: previousRefunded },
        after: { orderStatus: order.orderStatus, refundedAmount: order.refundedAmount, returnCode },
        diff: { refundAmount: totalRefundAmount }
      },
      context: {
        reason: payload.reason,
        notes: `Hoàn ${totalRefundAmount.toLocaleString('vi-VN')} ₫ (${refundMethod}) | ${historyItems.length} mặt hàng`
      }
    });

    const populated = await Order.findById(order._id)
      .populate('branchId', 'name branchCode address phone')
      .populate('staffId', 'fullName email')
      .populate('customerId', 'fullName email phone')
      .lean();

    return {
      order: populated,
      returnRecord,
      shiftAdjusted
    };
  }

  /**
   * Đổi / Trả hàng trực tiếp trên Tab POS (hạch toán 2 vế trong 1 giao dịch):
   * - Vế 1: Ghi nhận trả hàng trên đơn gốc (PARTIALLY_RETURNED / RETURNED)
   * - Vế 2: Nếu có sản phẩm lấy thêm/đổi mới -> tạo đơn POS mới (COMPLETED + kích hoạt bảo hành)
   * - Két tiền ca POS: chỉ cộng/trừ đúng netDelta = newOrderTotal - totalRefundAmount
   */
  static async processPosExchange(orderId, payload, currentUser, options = {}) {
    const preCheckOrder = await Order.findById(orderId).lean();
    if (!preCheckOrder) {
      throw new AppError('Không tìm thấy đơn hàng cần đổi / trả.', 404, 'ORDER_NOT_FOUND');
    }

    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      currentUser.branchId &&
      preCheckOrder.branchId?.toString() !== currentUser.branchId.toString()
    ) {
      throw new AppError(
        'Bạn không có quyền xử lý đổi / trả cho đơn thuộc chi nhánh khác.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    if (![ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED].includes(preCheckOrder.orderStatus)) {
      throw new AppError(
        `Chỉ có thể đổi / trả hàng cho đơn đã hoàn tất (COMPLETED). Trạng thái hiện tại: ${preCheckOrder.orderStatus}.`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    if (preCheckOrder.branchId) {
      const openShift = await PosShift.findOne({
        branchId: preCheckOrder.branchId,
        status: SHIFT_STATUS.OPEN
      }).lean();
      if (!openShift) {
        throw new AppError(
          'Vui lòng mở ca bán hàng trước khi xử lý Đổi / Trả hàng tại quầy POS.',
          400,
          'SHIFT_NOT_OPEN'
        );
      }
    }

    if (!options.bypassApproval && currentUser?.role === USER_ROLES.STAFF) {
      let estimatedRefund = 0;
      for (const reqIt of payload.returnItems || []) {
        const matchedItem = (preCheckOrder.items || []).find((it) =>
          reqIt.orderItemId
            ? String(it._id) === String(reqIt.orderItemId)
            : String(it.productSkuId) === String(reqIt.productSkuId)
        );
        if (matchedItem) {
          estimatedRefund += Number(matchedItem.unitPrice || 0) * Number(reqIt.quantity || 0);
        }
      }

      const preGrossTotal = (preCheckOrder.items || []).reduce(
        (sum, it) => sum + Number(it.unitPrice || 0) * Number(it.quantity || 1),
        0
      );
      const preDiscount = Math.max(0, Number(preCheckOrder.discountAmount || 0));
      if (preDiscount > 0 && preGrossTotal > 0) {
        estimatedRefund = Math.round(
          (estimatedRefund * Math.max(0, preGrossTotal - preDiscount)) / preGrossTotal
        );
      }
      estimatedRefund = Math.min(
        estimatedRefund,
        Math.max(0, Number(preCheckOrder.totalAmount || 0) - Number(preCheckOrder.refundedAmount || 0))
      );

      let estimatedNewTotal = 0;
      for (const newIt of payload.newItems || []) {
        const prod = await Product.findOne({ 'skus._id': newIt.productSkuId }).select('skus').lean();
        const sku = prod?.skus?.find((s) => String(s._id) === String(newIt.productSkuId));
        if (sku) {
          estimatedNewTotal += Number(sku.salePrice || sku.price || 0) * Number(newIt.quantity || 1);
        }
      }

      const estimatedNetDelta = estimatedNewTotal - estimatedRefund;
      if (estimatedNetDelta < -APPROVAL_THRESHOLDS.HIGH_VALUE_RETURN_VND) {
        const approvalRequest = await ApprovalService.createRequest(
          {
            type: APPROVAL_TYPES.HIGH_VALUE_RETURN,
            targetModel: 'Order',
            targetId: preCheckOrder._id.toString(),
            targetCode: preCheckOrder.orderCode,
            estimatedAmount: Math.abs(estimatedNetDelta),
            reason: payload.reason || 'Hoàn tiền Đổi / Trả giá trị lớn tại POS',
            payload: {
              mode: 'POS_EXCHANGE',
              items: payload.returnItems,
              returnItems: payload.returnItems,
              newItems: payload.newItems || [],
              paymentMethod: payload.paymentMethod || 'CASH',
              reason: payload.reason || 'Đổi / Trả hàng trực tiếp tại quầy POS'
            }
          },
          currentUser
        );
        return {
          approvalPending: true,
          request: approvalRequest,
          estimatedRefund,
          estimatedNewTotal,
          netDelta: estimatedNetDelta
        };
      }
    }

    const paymentMethod = payload.paymentMethod || 'CASH';
    const refundMethod = paymentMethod === 'CASH' ? 'CASH' : 'TRANSFER';

    // Pre-flight validate Vế 2 (newItems) trước khi ghi nhận Vế 1 (processReturn) để tránh lệch trạng thái khi Vế 2 lỗi
    if (Array.isArray(payload.newItems) && payload.newItems.length > 0) {
      const returningGoodQtyBySku = new Map();
      for (const retIt of payload.returnItems || []) {
        if ((retIt.condition || 'GOOD') === 'GOOD' && retIt.productSkuId) {
          const k = String(retIt.productSkuId);
          returningGoodQtyBySku.set(k, (returningGoodQtyBySku.get(k) || 0) + Number(retIt.quantity || 0));
        }
      }

      for (const newIt of payload.newItems) {
        const prod = await Product.findById(newIt.productId).lean();
        if (!prod || !prod.isActive) {
          throw new AppError('Sản phẩm đổi mới không tồn tại hoặc đã ngừng kinh doanh.', 404, 'PRODUCT_NOT_FOUND');
        }
        const sku = prod.skus?.find((s) => String(s._id) === String(newIt.productSkuId));
        if (!sku || !sku.isActive) {
          throw new AppError(`Biến thể SKU của '${prod.name}' không tồn tại.`, 400, 'SKU_NOT_FOUND');
        }

        const reqQty = Number(newIt.quantity || 1);
        const inv = await BranchInventory.findOne({
          branchId: preCheckOrder.branchId,
          productSkuId: newIt.productSkuId
        }).lean();
        const availableQty = Number(inv?.quantity || 0) + (returningGoodQtyBySku.get(String(newIt.productSkuId)) || 0);
        if (availableQty < reqQty) {
          throw new AppError(
            `Tồn kho chi nhánh không đủ cho sản phẩm đổi mới '${prod.name}' (khả dụng: ${availableQty}).`,
            409,
            'PRODUCT_OUT_OF_STOCK'
          );
        }

        const isSerialManaged = prod.isSerialManaged !== false;
        const cleanNewSerials = Array.isArray(newIt.serialsAssigned)
          ? newIt.serialsAssigned.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
          : [];
        if (isSerialManaged && cleanNewSerials.length !== reqQty) {
          throw new AppError(
            `Sản phẩm đổi mới '${prod.name}' quản lý theo Serial, cần gán đủ ${reqQty} mã Serial.`,
            400,
            'SERIAL_COUNT_MISMATCH'
          );
        }
        if (cleanNewSerials.length > 0) {
          if (new Set(cleanNewSerials).size !== cleanNewSerials.length) {
            throw new AppError('Danh sách Serial sản phẩm đổi mới bị trùng lặp.', 400, 'VALIDATION_ERROR');
          }
          const dbSerials = await Serial.find({ serialNumber: { $in: cleanNewSerials } }).lean();
          if (dbSerials.length !== cleanNewSerials.length) {
            throw new AppError('Một số mã Serial sản phẩm đổi mới không tồn tại trong kho.', 400, 'SERIAL_NOT_FOUND');
          }
          for (const s of dbSerials) {
            if (s.branchId?.toString() !== preCheckOrder.branchId?.toString()) {
              throw new AppError(`Mã Serial '${s.serialNumber}' không thuộc chi nhánh này.`, 400, 'CROSS_BRANCH_ACCESS_DENIED');
            }
            if (s.status !== SERIAL_STATUS.IN_STOCK) {
              throw new AppError(`Mã Serial '${s.serialNumber}' không khả dụng (${s.status}).`, 400, 'INVALID_SERIAL_STATUS');
            }
          }
        }
      }
    }

    const returnResult = await this.processReturn(
      orderId,
      {
        items: payload.returnItems,
        refundMethod,
        reason: payload.reason || 'Đổi / Trả hàng trực tiếp tại quầy POS'
      },
      currentUser,
      { skipShiftRecord: true, bypassApproval: true }
    );

    const originalOrder = returnResult.order;
    const totalRefundAmount = Number(returnResult.returnRecord?.refundAmount || 0);

    let newOrder = null;
    if (Array.isArray(payload.newItems) && payload.newItems.length > 0) {
      newOrder = await OrderService.createPosOrder(
        {
          branchId: originalOrder.branchId?._id || originalOrder.branchId,
          items: payload.newItems,
          paymentMethod,
          customerInfo: originalOrder.customerInfo || {}
        },
        currentUser,
        { skipShiftRecord: true, skipShiftCheck: true }
      );
    }

    const newOrderTotal = Number(newOrder?.totalAmount || 0);
    const netDelta = newOrderTotal - totalRefundAmount;
    let shiftAdjusted = false;

    if (paymentMethod === 'CASH' && netDelta !== 0) {
      const branchId = originalOrder.branchId?._id || originalOrder.branchId;
      const staffId = currentUser?.id || currentUser?._id;
      try {
        if (netDelta > 0) {
          const updated = await PosShiftService.recordCashSale(branchId, staffId, netDelta);
          shiftAdjusted = Boolean(updated);
        } else {
          const updated = await PosShiftService.recordCashRefund(branchId, staffId, Math.abs(netDelta));
          shiftAdjusted = Boolean(updated);
        }
      } catch (err) {
        console.warn('Could not record POS exchange net delta to shift:', err.message);
      }
    }

    if (newOrder && String(originalOrder.branchId) !== String(newOrder.branchId)) {
      try {
        await SettlementService.recordCrossBranchExchange(originalOrder, newOrder);
      } catch (settleErr) {
        console.warn('Could not record cross-branch exchange settlement:', settleErr.message);
      }
    }

    return {
      originalOrder,
      newOrder,
      returnRecord: returnResult.returnRecord,
      totalRefundAmount,
      newOrderTotal,
      netDelta,
      shiftAdjusted
    };
  }
}

export default OrderReturnService;
