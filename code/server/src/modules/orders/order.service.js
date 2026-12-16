import mongoose from 'mongoose';
import crypto from 'crypto';
import { Order, ORDER_TYPES, FULFILLMENT_METHODS, PAYMENT_STATUS, ORDER_STATUS, PAYMENT_METHODS } from './order.model.js';
import { BranchInventory } from '../inventory/inventory.model.js';
import { Serial, SERIAL_STATUS } from '../serials/serial.model.js';
import { Product } from '../products/product.model.js';
import { Branch } from '../branches/branch.model.js';
import { AppError } from '../../utils/appError.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { VnpayService } from './vnpay.service.js';
import { env } from '../../config/environment.js';
import { withTransactionIfSupported } from '../../config/transaction.js';
import { PosShiftService } from '../shifts/posShift.service.js';
import { PosShift, SHIFT_STATUS } from '../shifts/posShift.model.js';
import { SettlementService } from '../accounting/settlement.service.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { APPROVAL_THRESHOLDS } from '../approvals/approval.model.js';
import { sendOrderConfirmationEmail } from '../../utils/mailer.js';
import { Delivery } from '../delivery/delivery.model.js';
import { PromotionService } from '../promotions/promotion.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { DeliveryService } from '../delivery/delivery.service.js';

function assignSerialsBySku(items, serials) {
  const bySku = Map.groupBy(serials, (entry) => String(entry.productSkuId));
  for (const item of items) {
    const matching = bySku.get(String(item.productSkuId)) || [];
    item.serialsAssigned = matching.splice(0, item.quantity).map((entry) => entry.serialNumber);
  }
  if ([...bySku.values()].some((remaining) => remaining.length)) {
    throw new AppError('Có Serial không thuộc SKU hoặc vượt số lượng của dòng hàng.', 400, 'SERIAL_SKU_MISMATCH');
  }
}

export class OrderService {
  /**
   * Sinh mã đơn hàng chuẩn format: ORD-YYYYMMDD-XXXX
   */
  static generateOrderCode() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();

    return `ORD-${year}${month}${day}-${randomSuffix}`;
  }

  static async syncCompletedBenefits(order) {
    if (order.promotion?.promotionId) await PromotionService.commit(order._id);
    await this.syncLoyalty(order);
  }

  static async syncLoyalty(order) {
    try {
      await LoyaltyService.syncOrder(order);
    } catch (error) {
      console.error('[Loyalty] Chưa đồng bộ điểm của đơn', order.orderCode, error.message);
    }
  }

  static async persistCheckout(data, quote, serialNumbers = []) {
    const save = async (session = null) => {
      const order = new Order(data);
      const { branchId, items } = order;
      const deducted = [];
      try {
        if (quote.applied) {
          await PromotionService.reserve({
            quote,
            orderId: order._id,
            customerId: order.customerId,
            phone: order.customerInfo?.phone,
            session
          });
        }

        for (const item of items) {
          const result = await BranchInventory.updateOne(
            { branchId, productSkuId: item.productSkuId, quantity: { $gte: item.quantity } },
            { $inc: { quantity: -item.quantity } },
            { session }
          );
          if (result.modifiedCount !== 1) {
            throw new AppError(`Sản phẩm '${item.productName}' (${item.sku}) không đủ tồn tại chi nhánh.`, 409, 'PRODUCT_OUT_OF_STOCK');
          }
          deducted.push(item);
        }

        if (serialNumbers.length > 0) {
          const soldAt = order.completedAt;
          const warrantyEndDate = new Date(soldAt);
          warrantyEndDate.setFullYear(warrantyEndDate.getFullYear() + 1);
          const result = await Serial.updateMany(
            { branchId, serialNumber: { $in: serialNumbers }, status: SERIAL_STATUS.IN_STOCK },
            { $set: { status: SERIAL_STATUS.SOLD, soldAt, warrantyEndDate, orderId: order._id } },
            { session }
          );
          if (result.modifiedCount !== serialNumbers.length) {
            throw new AppError('Một hoặc nhiều Serial vừa được sử dụng. Vui lòng kiểm tra lại.', 409, 'INVALID_SERIAL_STATUS');
          }
        }

        await order.save({ session });
        if (quote.applied && order.orderType === ORDER_TYPES.POS_STORE) {
          await PromotionService.commit(order._id, session);
        }
      } catch (error) {
        if (!session) await Promise.all([
          ...deducted.map((item) => BranchInventory.updateOne(
            { branchId, productSkuId: item.productSkuId },
            { $inc: { quantity: item.quantity } }
          )),
          ...(serialNumbers.length ? [Serial.updateMany(
            { orderId: order._id },
            { $set: { status: SERIAL_STATUS.IN_STOCK, soldAt: null, warrantyEndDate: null, orderId: null } }
          )] : [])
        ]);
        throw error;
      }
      return order;
    };
    return quote.applied ? withTransactionIfSupported(save) : save();
  }

  /**
   * Luồng thanh toán tại quầy Web POS (POS Checkout)
   * Quyền: STAFF, BRANCH_MANAGER, SUPER_ADMIN
   * Thực thi: Xác thực Serial -> Trừ tồn kho Atomic -> Chuyển Serial sang SOLD & kích hoạt BH -> Tạo Order
   */
  static async createPosOrder(payload, currentUser, options = {}) {
    let branchId = payload.branchId;

    if (currentUser.role === USER_ROLES.STAFF || currentUser.role === USER_ROLES.BRANCH_MANAGER) {
      if (!currentUser.branchId) {
        throw new AppError('Nhân sự chưa được gắn với chi nhánh nào.', 403, 'BRANCH_NOT_ASSIGNED');
      }
      branchId = currentUser.branchId.toString();
    }

    if (!branchId) {
      throw new AppError('Chi nhánh bán hàng (branchId) là bắt buộc.', 400, 'VALIDATION_ERROR');
    }

    // Xác thực chi nhánh tồn tại
    const branch = await Branch.findById(branchId).lean();
    if (!branch || !branch.isActive) {
      throw new AppError('Chi nhánh không tồn tại hoặc đã tạm dừng hoạt động.', 404, 'BRANCH_NOT_FOUND');
    }

    if (!options.skipShiftCheck) {
      const openShift = await PosShift.findOne({ branchId, status: SHIFT_STATUS.OPEN }).lean();
      if (!openShift) {
        throw new AppError('Vui lòng mở ca bán hàng trước khi thực hiện thanh toán tại quầy POS.', 400, 'SHIFT_NOT_OPEN');
      }
    }

    const enrichedItems = [];
    const allAssignedSerials = [];
    let calculatedTotal = 0;

    // 1. Kiểm tra tính hợp lệ của từng Item và Serial/IMEI trước khi trừ kho
    for (const item of payload.items) {
      const product = await Product.findById(item.productId).lean();
      if (!product || !product.isActive) {
        throw new AppError('Không tìm thấy sản phẩm hoặc sản phẩm đã ngừng kinh doanh.', 404, 'PRODUCT_NOT_FOUND');
      }

      const sku = product.skus?.find((s) => s._id.toString() === item.productSkuId.toString());
      if (!sku || !sku.isActive) {
        throw new AppError('Biến thể SKU không tồn tại hoặc đã ngừng kinh doanh.', 400, 'SKU_NOT_FOUND');
      }

      const unitPrice = sku.salePrice > 0 ? sku.salePrice : sku.price;
      const subtotal = unitPrice * item.quantity;
      calculatedTotal += subtotal;

      const cleanSerials = (item.serialsAssigned || []).map((s) => s.trim().toUpperCase());

      // Nghiệp vụ E2: Bắt buộc gán đủ Serial nếu sản phẩm có quản lý Serial/IMEI
      const isSerialManaged = sku.isSerialManaged ?? product.isSerialManaged ?? true;
      if (isSerialManaged) {
        if (!cleanSerials || cleanSerials.length !== item.quantity) {
          throw new AppError(
            `Sản phẩm '${product.name}' (${sku.sku}) yêu cầu quản lý Serial/IMEI. Số lượng Serial gán (${cleanSerials.length}) không khớp với số lượng mua (${item.quantity}).`,
            400,
            'SERIAL_COUNT_MISMATCH'
          );
        }
      }

      if (cleanSerials.length > 0) {
        // Kiểm tra trùng lặp nội bộ trong danh sách serial
        if (new Set(cleanSerials).size !== cleanSerials.length) {
          throw new AppError('Danh sách Serial/IMEI chứa mã trùng lặp.', 400, 'VALIDATION_ERROR');
        }

        // Truy vấn collection serials kiểm tra tính khả dụng
        const foundSerials = await Serial.find({ serialNumber: { $in: cleanSerials } }).lean();

        if (foundSerials.length !== cleanSerials.length) {
          throw new AppError('Một số mã Serial/IMEI không tồn tại trên hệ thống.', 400, 'SERIAL_NOT_FOUND');
        }

        for (const s of foundSerials) {
          if (s.status !== SERIAL_STATUS.IN_STOCK) {
            throw new AppError(
              `Mã Serial/IMEI '${s.serialNumber}' không ở trạng thái khả dụng để bán (Hiện tại: ${s.status}).`,
              400,
              'INVALID_SERIAL_STATUS'
            );
          }

          if (s.branchId.toString() !== branchId.toString()) {
            throw new AppError(
              `Mã Serial/IMEI '${s.serialNumber}' thuộc chi nhánh khác, không được phép xuất bán tại quầy này.`,
              400,
              'CROSS_BRANCH_ACCESS_DENIED'
            );
          }
          if (String(s.productSkuId) !== String(sku._id)) {
            throw new AppError('Serial không thuộc SKU đang bán.', 400, 'SERIAL_SKU_MISMATCH');
          }
        }

        allAssignedSerials.push(...cleanSerials);
      }

      enrichedItems.push({
        productId: product._id,
        productSkuId: sku._id,
        categoryId: product.categoryId,
        productName: product.name,
        sku: sku.sku,
        quantity: item.quantity,
        unitPrice,
        costPrice: Math.max(0, Number(sku.costPrice || 0)),
        subtotal,
        serialsAssigned: cleanSerials
      });
    }

    const rawDiscount = Number(payload.discountAmount || 0);
    if (rawDiscount < 0 || rawDiscount > calculatedTotal) {
      throw new AppError('Số tiền giảm giá vượt quá tổng giá trị đơn hàng', 400, 'INVALID_DISCOUNT');
    }
    if (currentUser.role === USER_ROLES.STAFF) {
      const maxStaffDiscount = Math.min(500000, Math.floor(calculatedTotal * 0.05));
      if (rawDiscount > maxStaffDiscount) {
        throw new AppError(
          `Thu ngân chỉ được giảm giá tối đa ${maxStaffDiscount.toLocaleString('vi-VN')}đ (5% hoặc 500.000đ)`,
          403,
          'DISCOUNT_LIMIT_EXCEEDED'
        );
      }
    }

    let linkedCustomerId = null;
    const rawPhone = payload.customerInfo?.phone?.trim();
    if (rawPhone) {
      const phoneVariants = OrderService.buildPhoneVariants(rawPhone);
      if (phoneVariants.length > 0) {
        const matchedCustomer = await User.findOne({ phone: { $in: phoneVariants }, role: USER_ROLES.CUSTOMER }).select('_id').lean();
        if (matchedCustomer) {
          linkedCustomerId = matchedCustomer._id;
        }
      }
    }
    let orderCode;
    let isCodeUnique = false;
    while (!isCodeUnique) {
      orderCode = this.generateOrderCode();
      const existing = await Order.findOne({ orderCode }).lean();
      if (!existing) isCodeUnique = true;
    }

    if (new Set(allAssignedSerials).size !== allAssignedSerials.length) {
      throw new AppError('Một Serial chỉ được gán cho một dòng hàng.', 400, 'VALIDATION_ERROR');
    }
    const quote = options.skipAutoPromotions
      ? {
          branchId,
          subtotal: calculatedTotal,
          discountAmount: 0,
          totalAmount: calculatedTotal,
          lineDiscounts: enrichedItems.map(() => 0),
          applied: null
        }
      : await PromotionService.quote({
          items: enrichedItems,
          branchId,
          channel: 'POS',
          couponCode: payload.couponCode,
          customerId: linkedCustomerId,
          phone: rawPhone,
          allowPrivateRewards: false
        });
    if (rawDiscount && quote.applied) {
      throw new AppError('Đơn đang có ưu đãi. Hãy bỏ chiết khấu nhập tay trước khi thanh toán.', 400, 'DISCOUNT_COMBINATION_NOT_ALLOWED');
    }
    const finalTotal = Math.max(0, quote.totalAmount - rawDiscount);
    if (payload.expectedTotal != null && payload.expectedTotal !== finalTotal) {
      throw new AppError('Giá hoặc ưu đãi đã thay đổi. Vui lòng kiểm tra lại tổng tiền.', 409, 'PRICE_CHANGED');
    }
    const now = new Date();
    const method = payload.paymentMethod || PAYMENT_METHODS.CASH;
    const actorId = currentUser.id || currentUser._id;
    const order = await this.persistCheckout({
      orderCode,
      orderType: ORDER_TYPES.POS_STORE,
      branchId,
      staffId: actorId,
      customerId: linkedCustomerId,
      discountAmount: rawDiscount + quote.discountAmount,
      promotion: quote.applied,
      customerInfo: payload.customerInfo || {},
      items: enrichedItems.map((item, index) => ({ ...item, promotionDiscountAmount: quote.lineDiscounts[index] || 0 })),
      totalAmount: finalTotal,
      paymentMethod: method,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: now,
      paymentEntries: [{ amount: finalTotal, method, at: now, actorId }]
    }, quote, allAssignedSerials);

    if (!options.skipShiftRecord && order.paymentMethod === PAYMENT_METHODS.CASH) {
      try {
        await PosShiftService.recordCashSale(branchId, currentUser.id || currentUser._id, finalTotal);
      } catch (shiftErr) {
        console.warn('Could not record cash sale to POS shift:', shiftErr.message);
      }
    }

    await this.syncLoyalty(order);

    await AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_POS_CHECKOUT,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Đơn bán POS ${order.orderCode}`
      },
      changes: {
        after: {
          totalAmount: order.totalAmount,
          paymentMethod: order.paymentMethod,
          itemsCount: order.items?.length || 0,
          status: order.orderStatus
        }
      },
      context: {
        notes: `Bán hàng tại quầy chi nhánh: ${order.totalAmount?.toLocaleString('vi-VN')} đ`
      }
    });

    return order;
  }

  static async getDeliveryBranches({ branchId, items, shippingAddress }) {
    const requiredBySku = new Map();
    for (const item of items) {
      const skuId = String(item.productSkuId);
      requiredBySku.set(skuId, (requiredBySku.get(skuId) || 0) + item.quantity);
    }

    const activeBranches = await Branch.find({ isActive: true })
      .sort({ isHeadquarter: 1, createdAt: 1 })
      .lean();

    if (activeBranches.length === 0) {
      throw new AppError('Hiện không có chi nhánh nào đang hoạt động.', 404, 'BRANCH_NOT_FOUND');
    }

    const retailBranches = activeBranches.filter((b) => !b.isHeadquarter && b.branchCode !== 'BR-HQ');
    const hqBranches = activeBranches.filter((b) => b.isHeadquarter || b.branchCode === 'BR-HQ');
    const hasShippingCoords =
      typeof shippingAddress?.lat === 'number' &&
      typeof shippingAddress?.lng === 'number' &&
      Number.isFinite(shippingAddress.lat) &&
      Number.isFinite(shippingAddress.lng);

    const calcHaversineKm = (lat1, lng1, lat2, lng2) => {
      const toRad = (deg) => (deg * Math.PI) / 180;
      const R = 6371;
      const dLat = toRad(lat2 - lat1);
      const dLng = toRad(lng2 - lng1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    let orderedRetail;
    if (hasShippingCoords) {
      orderedRetail = [...retailBranches].sort((a, b) => {
        const aCoords = a.location?.coordinates;
        const bCoords = b.location?.coordinates;
        const aDist =
          Array.isArray(aCoords) && aCoords.length >= 2
            ? calcHaversineKm(shippingAddress.lat, shippingAddress.lng, Number(aCoords[1]), Number(aCoords[0]))
            : Infinity;
        const bDist =
          Array.isArray(bCoords) && bCoords.length >= 2
            ? calcHaversineKm(shippingAddress.lat, shippingAddress.lng, Number(bCoords[1]), Number(bCoords[0]))
            : Infinity;
        return aDist - bDist;
      });
    } else {
      const preferredBranch = branchId
        ? retailBranches.find((b) => b._id.toString() === branchId.toString())
        : null;
      orderedRetail = [
        ...(preferredBranch ? [preferredBranch] : []),
        ...retailBranches.filter((b) => !preferredBranch || b._id.toString() !== preferredBranch._id.toString())
      ];
    }

    const orderedCandidates = [...orderedRetail, ...hqBranches];

    const skuObjectIds = Array.from(requiredBySku.keys()).map((id) => new mongoose.Types.ObjectId(id));
    const invRows = await BranchInventory.find({
      branchId: { $in: orderedCandidates.map((b) => b._id) },
      productSkuId: { $in: skuObjectIds }
    })
      .select('branchId productSkuId quantity')
      .lean();

    const invByBranch = new Map();
    for (const row of invRows) {
      const bKey = row.branchId.toString();
      if (!invByBranch.has(bKey)) invByBranch.set(bKey, new Map());
      invByBranch.get(bKey).set(row.productSkuId.toString(), Number(row.quantity || 0));
    }

    return orderedCandidates.filter((b) => {
      const branchStock = invByBranch.get(b._id.toString());
      if (!branchStock) return false;
      for (const [skuKey, reqQty] of requiredBySku.entries()) {
        if ((branchStock.get(skuKey) || 0) < reqQty) return false;
      }
      return true;
    });
  }

  /**
   * Luồng Đặt hàng B2C trực tuyến (B2C Checkout)
   * Quyền: CUSTOMER hoặc Khách vãng lai
   * Thực thi: Atomic Virtual Holding (giữ tồn kho) -> Khởi tạo Order PENDING
   */
  static async createB2cOrder(payload, currentUser) {
    const { branchId, items, shippingAddress, paymentMethod, fulfillmentMethod = FULFILLMENT_METHODS.DELIVERY } = payload;

    // 1. Validate sản phẩm & biến thể SKU trước
    const enrichedItems = [];

    for (const item of items) {
      const product = await Product.findById(item.productId).lean();
      if (!product || !product.isActive) {
        throw new AppError('Không tìm thấy sản phẩm hoặc sản phẩm đã ngừng kinh doanh.', 404, 'PRODUCT_NOT_FOUND');
      }
      const sku = product.skus?.find((candidate) => candidate._id.toString() === item.productSkuId.toString());
      if (!sku || !sku.isActive) {
        throw new AppError('Biến thể SKU không tồn tại hoặc đã ngừng kinh doanh.', 400, 'SKU_NOT_FOUND');
      }
      const unitPrice = sku.salePrice > 0 ? sku.salePrice : sku.price;
      enrichedItems.push({
        productId: product._id,
        productSkuId: sku._id,
        categoryId: product.categoryId,
        productName: product.name,
        sku: sku.sku,
        quantity: item.quantity,
        unitPrice,
        costPrice: Math.max(0, Number(sku.costPrice || 0)),
        subtotal: unitPrice * item.quantity,
        serialsAssigned: []
      });
    }

    let candidates;
    if (fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT) {
      const branch = await Branch.findById(branchId).lean();
      if (!branch || !branch.isActive || branch.isHeadquarter || branch.branchCode === 'BR-HQ') {
        throw new AppError('Chi nhánh nhận đơn không tồn tại hoặc đã tạm dừng hoạt động.', 404, 'BRANCH_NOT_FOUND');
      }
      candidates = [branch];
    } else {
      candidates = await this.getDeliveryBranches({ branchId, items: enrichedItems, shippingAddress });
    }
    if (candidates.length === 0) {
      throw new AppError('Một số sản phẩm trong giỏ hàng hiện không đủ tồn kho trên toàn hệ thống.', 409, 'PRODUCT_OUT_OF_STOCK');
    }

    const customerId = currentUser?.role === USER_ROLES.CUSTOMER ? currentUser.id || currentUser._id : null;

    let orderCode;
    let isCodeUnique = false;
    while (!isCodeUnique) {
      orderCode = this.generateOrderCode();
      const existing = await Order.findOne({ orderCode }).lean();
      if (!existing) isCodeUnique = true;
    }

    let order;
    let stockError;
    let quoteError;
    for (const candidate of candidates) {
      let quote;
      try {
        quote = await PromotionService.quote({
          items: enrichedItems,
          branchId: candidate._id,
          channel: 'ONLINE',
          couponCode: payload.couponCode,
          customerId,
          phone: shippingAddress.phone
        });
      } catch (err) {
        if (err.errorCode !== 'COUPON_NOT_APPLICABLE') throw err;
        quoteError ??= err;
        continue;
      }
      if (payload.expectedTotal != null && payload.expectedTotal !== quote.totalAmount) {
        quoteError ??= new AppError('Giá hoặc ưu đãi đã thay đổi. Vui lòng kiểm tra lại tổng tiền.', 409, 'PRICE_CHANGED');
        continue;
      }
      try {
        order = await this.persistCheckout({
          orderCode,
          orderType: ORDER_TYPES.B2C_ONLINE,
          fulfillmentMethod,
          branchId: candidate._id,
          customerId,
          customerInfo: {
            fullName: shippingAddress.fullName,
            phone: shippingAddress.phone,
            address: shippingAddress.address,
            lat: typeof shippingAddress?.lat === 'number' ? shippingAddress.lat : null,
            lng: typeof shippingAddress?.lng === 'number' ? shippingAddress.lng : null
          },
          items: enrichedItems.map((item, index) => ({ ...item, promotionDiscountAmount: quote.lineDiscounts[index] || 0 })),
          promotion: quote.applied,
          discountAmount: quote.discountAmount,
          totalAmount: quote.totalAmount,
          paymentMethod,
          paymentStatus: quote.totalAmount === 0 ? PAYMENT_STATUS.PAID : PAYMENT_STATUS.PENDING,
          holdExpiresAt: paymentMethod === PAYMENT_METHODS.VNPAY && quote.totalAmount > 0
            ? new Date(Date.now() + 30 * 60 * 1000)
            : null,
          orderStatus: ORDER_STATUS.PENDING
        }, quote);
        break;
      } catch (err) {
        if (err.errorCode !== 'PRODUCT_OUT_OF_STOCK') throw err;
        stockError = err;
      }
    }
    if (!order) throw stockError ?? quoteError;

    await AuditLogService.record({
      actor: { ...currentUser, branchId: order.branchId },
      action: AUDIT_ACTIONS.ORDER_ONLINE_CREATE,
      target: { model: 'Order', entityId: order._id, code: order.orderCode },
      changes: { after: { totalAmount: order.totalAmount, promotion: order.promotion, paymentMethod } }
    });

    // Cache tọa độ geocode vào Sổ địa chỉ của khách hàng (nếu khớp địa chỉ chưa có tọa độ)
    const customerUserId = customerId;
    if (
      customerUserId &&
      typeof shippingAddress?.lat === 'number' &&
      typeof shippingAddress?.lng === 'number' &&
      shippingAddress?.address
    ) {
      User.updateOne(
        {
          _id: customerUserId,
          addresses: {
            $elemMatch: {
              address: shippingAddress.address.trim(),
              $or: [{ lat: null }, { lat: { $exists: false } }]
            }
          }
        },
        {
          $set: {
            'addresses.$.lat': shippingAddress.lat,
            'addresses.$.lng': shippingAddress.lng
          }
        }
      ).catch(() => {});
    }

    // Gửi email xác nhận đơn hàng bất đồng bộ (không block luồng đặt hàng)
    (async () => {
      try {
        let recipientEmail = shippingAddress?.email?.trim() || '';
        if (!recipientEmail && customerUserId) {
          const cus = await User.findById(customerUserId).select('email').lean();
          recipientEmail = cus?.email || '';
        }
        if (recipientEmail) {
          const resolvedBranch = await Branch.findById(order.branchId).select('name address').lean();
          await sendOrderConfirmationEmail({
            to: recipientEmail,
            order,
            branch: resolvedBranch
          });
        }
      } catch {
        // ignore mail errors
      }
    })();

    return order;
  }

  /**
   * Khách hàng xem lịch sử đơn hàng của mình
   */
  static buildPhoneVariants(rawPhone) {
    const cleaned = String(rawPhone || '').replace(/[\s.-]/g, '').trim();
    if (!cleaned) return [];

    const variants = new Set([cleaned]);
    if (cleaned.startsWith('0') && cleaned.length >= 9) {
      const tail = cleaned.slice(1);
      variants.add(`+84${tail}`);
      variants.add(`84${tail}`);
    } else if (cleaned.startsWith('+84') && cleaned.length >= 11) {
      const tail = cleaned.slice(3);
      variants.add(`0${tail}`);
      variants.add(`84${tail}`);
    } else if (cleaned.startsWith('84') && cleaned.length >= 10) {
      const tail = cleaned.slice(2);
      variants.add(`0${tail}`);
      variants.add(`+84${tail}`);
    }

    return Array.from(variants);
  }

  static async buildCustomerOwnershipFilter(customerId) {
    const ownerConditions = [{ customerId }];
    if (customerId && mongoose.Types.ObjectId.isValid(customerId)) {
      const user = await User.findById(customerId).select('phone').lean();
      const phoneVariants = OrderService.buildPhoneVariants(user?.phone);
      if (phoneVariants.length > 0) {
        ownerConditions.push({ 'customerInfo.phone': { $in: phoneVariants } });
      }
    }

    return ownerConditions.length === 1 ? ownerConditions[0] : { $or: ownerConditions };
  }

  static async getMyOrders(customerId, query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const ownerFilter = await OrderService.buildCustomerOwnershipFilter(customerId);
    const filter = { ...ownerFilter };
    if (query.orderType && Object.values(ORDER_TYPES).includes(query.orderType)) {
      filter.orderType = query.orderType;
    }
    if (query.fulfillmentMethod) {
      filter.fulfillmentMethod = query.fulfillmentMethod;
    }
    if (query.orderStatus && Object.values(ORDER_STATUS).includes(query.orderStatus)) {
      filter.orderStatus = query.orderStatus;
    }
    const total = await Order.countDocuments(filter);
    const orders = await Order.find(filter)
      .populate('branchId', 'name branchCode address phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const allSerialNumbers = Array.from(
      new Set(
        orders.flatMap((ord) =>
          (ord.items || []).flatMap((it) =>
            Array.isArray(it.serialsAssigned) ? it.serialsAssigned : []
          )
        )
      )
    );

    const serialWarrantyMap = new Map();
    if (allSerialNumbers.length > 0) {
      const serialDocs = await Serial.find({ serialNumber: { $in: allSerialNumbers } })
        .select('serialNumber status soldAt warrantyEndDate')
        .lean();
      for (const s of serialDocs) {
        serialWarrantyMap.set(s.serialNumber, {
          status: s.status,
          soldAt: s.soldAt || null,
          warrantyEndDate: s.warrantyEndDate || null
        });
      }
    }

    const enrichedOrders = orders.map((ord) => {
      const serialWarranties = {};
      for (const it of ord.items || []) {
        for (const sn of it.serialsAssigned || []) {
          if (serialWarrantyMap.has(sn)) {
            serialWarranties[sn] = serialWarrantyMap.get(sn);
          }
        }
      }
      return {
        ...ord,
        serialWarranties
      };
    });

    return {
      orders: enrichedOrders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  /**
   * Khách hàng xem chi tiết 1 đơn hàng của mình kèm mảng items.serialsAssigned
   */
  static async getMyOrderDetail(orderIdOrCode, customerId) {
    if (!orderIdOrCode) {
      throw new AppError('Mã đơn hàng hoặc ID không được để trống.', 400, 'VALIDATION_ERROR');
    }

    const ownerFilter = await OrderService.buildCustomerOwnershipFilter(customerId);
    const isMongoId = mongoose.Types.ObjectId.isValid(orderIdOrCode);
    const idOrCodeFilter = isMongoId
      ? { $or: [{ _id: orderIdOrCode }, { orderCode: orderIdOrCode.toUpperCase() }] }
      : { orderCode: orderIdOrCode.toUpperCase() };

    const order = await Order.findOne({ $and: [ownerFilter, idOrCodeFilter] })
      .populate('branchId', 'name branchCode address phone')
      .lean();

    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng của bạn.', 404, 'ORDER_NOT_FOUND');
    }

    const delivery = await DeliveryService.getPublicStatus(order._id);
    return { ...order, delivery };
  }

  /**
   * Quản lý/Thu ngân xem danh sách đơn hàng chi nhánh
   * scopeBranch middleware bảo đảm STAFF/BRANCH_MANAGER chỉ thấy chi nhánh mình
   */
  static async getBranchOrders(targetBranchId, query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const filter = {};
    if (targetBranchId) {
      filter.branchId = targetBranchId;
    }
    if (query.orderStatus && query.orderStatus !== 'ALL') {
      const statuses = String(query.orderStatus)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (statuses.length > 1) {
        filter.orderStatus = { $in: statuses };
      } else if (statuses.length === 1) {
        filter.orderStatus = statuses[0];
      }
    } else if (query.excludeStatuses) {
      const excluded = String(query.excludeStatuses)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (excluded.length > 0) {
        filter.orderStatus = { $nin: excluded };
      }
    }
    if (query.orderType) {
      filter.orderType = query.orderType;
    }
    if (query.fulfillmentMethod && query.fulfillmentMethod !== 'ALL') {
      filter.fulfillmentMethod = query.fulfillmentMethod;
    }
    const andConditions = [];
    if (query.slaFilter === 'OVERDUE') {
      const slaCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000);
      filter.createdAt = { $lte: slaCutoff };
      if (!query.orderStatus || query.orderStatus === 'ALL') {
        filter.orderStatus = { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING, ORDER_STATUS.PACKING] };
      }
    } else if (query.slaFilter === 'NO_COORDS') {
      filter.fulfillmentMethod = FULFILLMENT_METHODS.DELIVERY;
      if (!query.orderStatus || query.orderStatus === 'ALL') {
        filter.orderStatus = { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING] };
      }
      andConditions.push({
        $or: [{ 'customerInfo.lat': null }, { 'customerInfo.lat': { $exists: false } }]
      });
    }
    if (query.search && String(query.search).trim()) {
      const q = String(query.search).trim();
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      andConditions.push({
        $or: [
          { orderCode: regex },
          { 'customerInfo.fullName': regex },
          { 'customerInfo.phone': regex }
        ]
      });
    }
    if (andConditions.length === 1) {
      filter.$or = andConditions[0].$or;
    } else if (andConditions.length > 1) {
      filter.$and = andConditions;
    }

    const total = await Order.countDocuments(filter);
    const orders = await Order.find(filter)
      .populate('branchId', 'name branchCode address')
      .populate('staffId', 'fullName email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    let summary = null;
    if (query.includeSummary === 'true') {
      const summaryExcluded = query.excludeStatuses
        ? String(query.excludeStatuses)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED];
      const summaryBase = {
        ...(targetBranchId ? { branchId: targetBranchId } : {}),
        ...(query.orderType ? { orderType: query.orderType } : {}),
        ...(query.fulfillmentMethod && query.fulfillmentMethod !== 'ALL'
          ? { fulfillmentMethod: query.fulfillmentMethod }
          : {}),
        orderStatus: { $nin: summaryExcluded }
      };
      const slaCutoff = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const [
        totalAll,
        pendingCount,
        packingCount,
        readyCount,
        needSerialCount,
        clickCollectReadyCount,
        overdueSlaCount,
        unlocatedCount,
        branchLoadAgg
      ] = await Promise.all([
        Order.countDocuments(summaryBase),
        Order.countDocuments({ ...summaryBase, orderStatus: ORDER_STATUS.PENDING }),
        Order.countDocuments({
          ...summaryBase,
          orderStatus: { $in: [ORDER_STATUS.PROCESSING, ORDER_STATUS.PACKING] }
        }),
        Order.countDocuments({
          ...summaryBase,
          orderStatus: { $in: [ORDER_STATUS.READY_FOR_SHIPPING, ORDER_STATUS.READY_FOR_PICKUP, ORDER_STATUS.SHIPPING] }
        }),
        Order.countDocuments({
          ...summaryBase,
          orderStatus: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING, ORDER_STATUS.PACKING] },
          $or: [
            { 'items.serialsAssigned': { $exists: false } },
            { 'items.serialsAssigned': { $size: 0 } }
          ]
        }),
        Order.countDocuments({
          ...summaryBase,
          fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
          orderStatus: { $ne: ORDER_STATUS.COMPLETED }
        }),
        Order.countDocuments({
          ...summaryBase,
          orderStatus: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING, ORDER_STATUS.PACKING] },
          createdAt: { $lte: slaCutoff }
        }),
        Order.countDocuments({
          ...summaryBase,
          fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
          orderStatus: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING] },
          $or: [{ 'customerInfo.lat': null }, { 'customerInfo.lat': { $exists: false } }]
        }),
        Order.aggregate([
          {
            $match: {
              orderType: ORDER_TYPES.B2C_ONLINE,
              orderStatus: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING, ORDER_STATUS.PACKING] }
            }
          },
          { $group: { _id: '$branchId', count: { $sum: 1 } } }
        ])
      ]);
      const branchLoads = {};
      for (const row of branchLoadAgg || []) {
        if (row?._id) branchLoads[String(row._id)] = Number(row.count || 0);
      }
      summary = {
        totalAll,
        pendingCount,
        packingCount,
        readyCount,
        needSerialCount,
        clickCollectReadyCount,
        overdueSlaCount,
        unlocatedCount,
        branchLoads
      };
    }

    return {
      orders,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      ...(summary ? { summary } : {})
    };
  }

  /**
   * API nhẹ lấy cảnh báo đơn B2C Online mới/đang xử lý tại chi nhánh (UC-OMNI-01)
   */
  static async getBranchAlerts(targetBranchId) {
    const baseFilter = {
      orderType: ORDER_TYPES.B2C_ONLINE,
      orderStatus: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING] }
    };

    if (targetBranchId) {
      baseFilter.branchId = targetBranchId;
    }

    const [pendingCount, newCount, processingCount, alerts] = await Promise.all([
      Order.countDocuments(baseFilter),
      Order.countDocuments({ ...baseFilter, orderStatus: ORDER_STATUS.PENDING }),
      Order.countDocuments({ ...baseFilter, orderStatus: ORDER_STATUS.PROCESSING }),
      Order.find(baseFilter)
        .select('orderCode orderStatus paymentStatus paymentMethod totalAmount customerInfo branchId items.productName items.quantity items.sku createdAt')
        .populate('branchId', 'name branchCode')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean()
    ]);

    return {
      pendingCount,
      newCount,
      processingCount,
      alerts
    };
  }

  /**
   * Lấy dữ liệu in Phiếu Nhặt Hàng & Đóng Gói kèm vị trí quầy kệ (UC-OMNI-02)
   */
  static async getPickPackSlip(orderId, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      throw new AppError('Mã ID đơn hàng không hợp lệ.', 400, 'INVALID_ID');
    }

    const order = await Order.findById(orderId)
      .populate('branchId', 'name branchCode address phone')
      .populate('staffId', 'fullName phone')
      .lean();

    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng yêu cầu.', 404, 'ORDER_NOT_FOUND');
    }

    if (currentUser && (currentUser.role === USER_ROLES.STAFF || currentUser.role === USER_ROLES.BRANCH_MANAGER)) {
      const orderBranchId = order.branchId?._id?.toString() || order.branchId?.toString();
      if (orderBranchId !== currentUser.branchId?.toString()) {
        throw new AppError('Bạn không có quyền truy cập phiếu nhặt hàng của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    const branchObjId = order.branchId?._id || order.branchId;
    const skuIds = (order.items || []).map((it) => it.productSkuId).filter(Boolean);

    let shelfMap = new Map();
    if (branchObjId && skuIds.length > 0) {
      const inventories = await BranchInventory.find({
        branchId: branchObjId,
        productSkuId: { $in: skuIds }
      })
        .select('productSkuId shelfLocation quantity')
        .lean();

      shelfMap = new Map(inventories.map((inv) => [inv.productSkuId.toString(), inv]));
    }

    const items = (order.items || []).map((item) => {
      const inv = item.productSkuId ? shelfMap.get(item.productSkuId.toString()) : null;
      return {
        ...item,
        shelfLocation: inv?.shelfLocation || 'Quầy / Kho chung',
        branchStock: typeof inv?.quantity === 'number' ? inv.quantity : null
      };
    });

    return {
      ...order,
      items
    };
  }

  /**
   * Xem chi tiết đơn hàng qua orderCode kèm kiểm soát quyền truy cập
   */
  static async getOrderByCode(orderCode, currentUser) {
    if (!orderCode) {
      throw new AppError('Mã đơn hàng không được để trống.', 400, 'VALIDATION_ERROR');
    }

    const order = await Order.findOne({ orderCode: orderCode.trim().toUpperCase() })
      .populate('branchId', 'name branchCode address phone')
      .populate('staffId', 'fullName email phone')
      .lean();

    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng yêu cầu.', 404, 'ORDER_NOT_FOUND');
    }

    if (currentUser) {
      if (currentUser.role === USER_ROLES.CUSTOMER) {
        if (order.customerId && order.customerId.toString() !== currentUser.id.toString()) {
          throw new AppError('Bạn không có quyền xem đơn hàng này.', 403, 'FORBIDDEN');
        }
      } else if (currentUser.role === USER_ROLES.SHIPPER) {
        const canView = await DeliveryService.canShipperViewOrder(order._id, currentUser);
        if (!canView) {
          throw new AppError('Shipper chỉ được xem đơn hàng đang được phân công giao cho mình.', 403, 'FORBIDDEN');
        }
      } else if (currentUser.role === USER_ROLES.STAFF || currentUser.role === USER_ROLES.BRANCH_MANAGER) {
        const orderBranchId = order.branchId?._id?.toString() || order.branchId?.toString();
        if (orderBranchId !== currentUser.branchId?.toString()) {
          throw new AppError('Bạn không có quyền xem đơn hàng của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
        }
      }
    }

    return order;
  }

  /**
   * Điều phối / Phân bổ đơn hàng B2C sang chi nhánh xử lý
   * Quyền: SUPER_ADMIN, BRANCH_MANAGER
   * Thực thi: Nếu đổi chi nhánh xử lý, kiểm tra & chuyển giữ tồn kho từ chi nhánh cũ sang chi nhánh mới
   */
/**
   * Tra cứu đơn hàng công khai (Public Order Tracking)
   * Không yêu cầu đăng nhập, bảo mật bằng cặp khóa: orderCode + phone
   */
  static async trackOrderPublic(orderCode, phone) {
    if (!orderCode || !phone) {
      throw new AppError('Vui lòng cung cấp mã đơn hàng và số điện thoại đặt hàng.', 400, 'VALIDATION_ERROR');
    }

    const cleanOrderCode = orderCode.trim().toUpperCase();
    const cleanPhone = phone.trim().replace(/\s+/g, '');
    const standardInputPhone = cleanPhone.startsWith('+84') ? '0' + cleanPhone.substring(3) : cleanPhone;

    const order = await Order.findOne({ orderCode: cleanOrderCode })
      .populate('branchId', 'name branchCode address phone')
      .lean();

    if (!order) {
      throw new AppError('Không tìm thấy thông tin đơn hàng với mã và số điện thoại đã cung cấp.', 404, 'ORDER_NOT_FOUND');
    }

    const orderPhone = (order.customerInfo?.phone || '').trim().replace(/\s+/g, '');
    const standardOrderPhone = orderPhone.startsWith('+84') ? '0' + orderPhone.substring(3) : orderPhone;

    if (standardOrderPhone !== standardInputPhone) {
      throw new AppError('Số điện thoại không khớp với thông tin đơn hàng đã đặt.', 404, 'ORDER_NOT_FOUND');
    }

    const rawPhone = order.customerInfo?.phone || '';
    const maskedPhone =
      rawPhone.length >= 10
        ? `${rawPhone.substring(0, 3)}****${rawPhone.slice(-3)}`
        : rawPhone;

    return {
      orderCode: order.orderCode,
      orderType: order.orderType,
      orderStatus: order.orderStatus,
      fulfillmentMethod: order.fulfillmentMethod,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      delivery: await DeliveryService.getPublicStatus(order._id),
      totalAmount: order.totalAmount,
      customerInfo: {
        fullName: order.customerInfo?.fullName || 'Khách hàng',
        phone: maskedPhone,
        address: order.customerInfo?.address || ''
      },
      branch: order.branchId
        ? {
            name: order.branchId.name,
            branchCode: order.branchId.branchCode,
            address: order.branchId.address,
            phone: order.branchId.phone
          }
        : null,
      items: (order.items || []).map((it) => ({
        productId: it.productId,
        productSkuId: it.productSkuId,
        productName: it.productName,
        sku: it.sku,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        subtotal: it.subtotal,
        serialsAssigned: Array.isArray(it.serialsAssigned) ? it.serialsAssigned : []
      })),
      completedAt: order.completedAt || null,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt
    };
  }

  static async allocateOrder(orderId, branchId, currentUser) {
    if (currentUser && currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      throw new AppError('Chỉ Trụ sở chính (SUPER_ADMIN) mới có quyền điều phối đơn sang chi nhánh khác.', 403, 'ACCESS_DENIED');
    }
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần điều phối.', 404, 'ORDER_NOT_FOUND');
    }
    if (![ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING].includes(order.orderStatus) ||
        await DeliveryService.hasActiveForOrder(order._id)) {
      throw new AppError('Chỉ điều phối đơn đang chờ xử lý và chưa giao vận.', 409, 'INVALID_ORDER_STATUS');
    }
    if (order.promotion && String(branchId) !== String(order.branchId)) {
      throw new AppError('Đơn đã giữ ưu đãi tại chi nhánh. Hãy xử lý tại chi nhánh ban đầu.', 409, 'PROMOTION_BRANCH_LOCKED');
    }
    if (order.fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT) {
      throw new AppError(
        'Đơn nhận tại cửa hàng (Click & Collect) do khách hàng tự chọn chi nhánh nên không thể điều phối sang chi nhánh khác.',
        400,
        'CLICK_COLLECT_ALLOCATION_FORBIDDEN'
      );
    }

    const branch = await Branch.findById(branchId).lean();
    if (!branch || !branch.isActive) {
      throw new AppError('Chi nhánh điều phối không tồn tại hoặc đã tạm dừng hoạt động.', 404, 'BRANCH_NOT_FOUND');
    }

    const oldBranchId = order.branchId?.toString();
    const newBranchId = branchId.toString();

    if (oldBranchId && oldBranchId !== newBranchId && Array.isArray(order.items) && order.items.length > 0) {
      const deductedNew = [];
      try {
        for (const item of order.items) {
          const targetInv = await BranchInventory.findOne({
            branchId: newBranchId,
            productSkuId: item.productSkuId
          }).lean();

          if (!targetInv) {
            throw new AppError(
              `Sản phẩm '${item.productName}' (${item.sku}) chưa có tồn kho tại chi nhánh điều phối mới.`,
              409,
              'PRODUCT_OUT_OF_STOCK'
            );
          }

          const updateRes = await BranchInventory.updateOne(
            {
              branchId: newBranchId,
              productSkuId: item.productSkuId,
              quantity: { $gte: item.quantity }
            },
            { $inc: { quantity: -item.quantity } }
          );

          if (updateRes.modifiedCount === 0) {
            throw new AppError(
              `Sản phẩm '${item.productName}' (${item.sku}) không đủ tồn kho tại chi nhánh điều phối mới.`,
              409,
              'PRODUCT_OUT_OF_STOCK'
            );
          }
          deductedNew.push({ branchId: newBranchId, productSkuId: item.productSkuId, quantity: item.quantity });
        }

        // Hoàn trả tồn kho cho chi nhánh cũ (nếu có bản ghi BranchInventory tại chi nhánh cũ)
        for (const item of order.items) {
          await BranchInventory.updateOne(
            { branchId: oldBranchId, productSkuId: item.productSkuId },
            { $inc: { quantity: item.quantity } }
          );
        }
      } catch (err) {
        for (const d of deductedNew) {
          await BranchInventory.updateOne(
            { branchId: d.branchId, productSkuId: d.productSkuId },
            { $inc: { quantity: d.quantity } }
          );
        }
        throw err;
      }
    }

    order.branchId = branchId;
    order.orderStatus = ORDER_STATUS.PROCESSING;
    await order.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_ALLOCATE,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: 'Điều phối đơn ' + order.orderCode + ' sang ' + branch.name
      },
      changes: {
        before: { branchId: oldBranchId || null },
        after: { branchId: newBranchId, orderStatus: order.orderStatus }
      }
    });

    return order;
  }

  /**
   * Đóng gói & Gán serials cho đơn B2C dispatch
   * Giữ Serial cho đơn hàng. Bảo hành bắt đầu khi hoàn tất bàn giao.
   * Quyền: SUPER_ADMIN, BRANCH_MANAGER, STAFF
   */
  static async dispatchOrder(orderId, payload, currentUser) {
    const { serials, orderStatus } = payload;
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần đóng gói.', 404, 'ORDER_NOT_FOUND');
    }

    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      const orderBranchId = order.branchId?.toString();
      if (orderBranchId && orderBranchId !== currentUser.branchId?.toString()) {
        throw new AppError('Bạn không có quyền đóng gói đơn hàng thuộc chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    if (![ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING].includes(order.orderStatus)) {
      throw new AppError(
        `Chỉ có thể đóng gói đơn hàng ở trạng thái PENDING hoặc PROCESSING (hiện tại: ${order.orderStatus}).`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    const readyStatus = order.fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT
      ? ORDER_STATUS.READY_FOR_PICKUP
      : ORDER_STATUS.READY_FOR_SHIPPING;
    if (orderStatus && orderStatus !== readyStatus) {
      throw new AppError(
        'Trạng thái đóng gói phải phù hợp với phương thức nhận hàng của đơn.',
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    if (Array.isArray(serials) && serials.length > 0) {
      const cleanSerials = serials.map((s) => String(s).trim().toUpperCase()).filter(Boolean);

      if (new Set(cleanSerials).size !== cleanSerials.length) {
        throw new AppError('Danh sách Serial gán vào đơn chứa mã trùng lặp.', 400, 'VALIDATION_ERROR');
      }

      const foundSerials = await Serial.find({ serialNumber: { $in: cleanSerials } }).lean();
      if (foundSerials.length !== cleanSerials.length) {
        throw new AppError('Một số mã Serial/IMEI không tồn tại trong hệ thống kho.', 400, 'SERIAL_NOT_FOUND');
      }

      const orderBranchId = order.branchId?.toString();
      for (const s of foundSerials) {
        if (s.status !== SERIAL_STATUS.IN_STOCK) {
          throw new AppError(
            `Mã Serial '${s.serialNumber}' không ở trạng thái khả dụng trong kho (Trạng thái: ${s.status}).`,
            400,
            'INVALID_SERIAL_STATUS'
          );
        }
        if (orderBranchId && s.branchId?.toString() !== orderBranchId) {
          throw new AppError(
            `Mã Serial '${s.serialNumber}' không thuộc kho của chi nhánh được giao xử lý đơn hàng này.`,
            400,
            'CROSS_BRANCH_ACCESS_DENIED'
          );
        }
      }

      assignSerialsBySku(order.items, foundSerials);

      // Kiểm tra mọi dòng quản lý theo Serial đã được gán đủ Serial trước khi giữ chỗ
      const dispatchProducts = await Product.find({
        _id: { $in: order.items.map((it) => it.productId).filter(Boolean) }
      }).select('_id isSerialManaged skus._id skus.isSerialManaged').lean();
      const dispatchProdMap = new Map(dispatchProducts.map((p) => [String(p._id), p]));
      for (const item of order.items) {
        const prod = dispatchProdMap.get(String(item.productId));
        const sku = prod?.skus?.find((s) => String(s._id) === String(item.productSkuId));
        const requiresSerial = sku?.isSerialManaged ?? prod?.isSerialManaged ?? true;
        if (requiresSerial && (item.serialsAssigned?.length || 0) !== Number(item.quantity || 1)) {
          throw new AppError(
            `Sản phẩm '${item.productName}' quản lý theo Serial, cần gán đủ ${item.quantity} mã Serial trước khi đóng gói.`,
            400,
            'SERIAL_COUNT_MISMATCH'
          );
        }
      }

      // Giữ Serial ở trạng thái RESERVED cho đơn hàng; bảo hành chỉ kích hoạt khi COMPLETED
      await Serial.updateMany(
        { serialNumber: { $in: cleanSerials } },
        {
          $set: {
            status: SERIAL_STATUS.RESERVED,
            orderId: order._id
          }
        }
      );
    } else {
      const dispatchProducts = await Product.find({
        _id: { $in: order.items.map((it) => it.productId).filter(Boolean) }
      }).select('_id isSerialManaged skus._id skus.isSerialManaged').lean();
      const dispatchProdMap = new Map(dispatchProducts.map((p) => [String(p._id), p]));
      for (const item of order.items) {
        const prod = dispatchProdMap.get(String(item.productId));
        const sku = prod?.skus?.find((s) => String(s._id) === String(item.productSkuId));
        const requiresSerial = sku?.isSerialManaged ?? prod?.isSerialManaged ?? true;
        if (requiresSerial && (item.serialsAssigned?.length || 0) !== Number(item.quantity || 1)) {
          throw new AppError(
            `Sản phẩm '${item.productName}' quản lý theo Serial, cần gán đủ ${item.quantity} mã Serial trước khi đóng gói.`,
            400,
            'SERIAL_COUNT_MISMATCH'
          );
        }
      }
    }

    const previousStatus = order.orderStatus;
    order.orderStatus = readyStatus;
    await order.save();
    await AuditLogService.record({
      actor: { ...currentUser, branchId: order.branchId },
      action: AUDIT_ACTIONS.ORDER_DISPATCH,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Đóng gói / bàn giao vận chuyển ${order.orderCode}`
      },
      changes: {
        before: { orderStatus: previousStatus },
        after: {
          orderStatus: order.orderStatus,
          assignedSerialCount: (order.items || []).reduce((sum, item) => sum + (item.serialsAssigned || []).length, 0)
        }
      },
      context: { notes: `Đơn được chuẩn bị giao theo phương thức ${order.fulfillmentMethod || 'N/A'}.` }
    });

    return order;
  }

  /**
   * Tạo URL thanh toán VNPay Sandbox cho đơn hàng
   */
  /**
   * Bàn giao máy và hoàn tất đơn hàng Click & Collect tại quầy
   * Quyền: SUPER_ADMIN, BRANCH_MANAGER, STAFF
   */
  static async applyCounterItemEdits(order, nextItemsPayload) {
    const branchId = order.branchId;
    const oldSerials = (order.items || []).flatMap((it) => it.serialsAssigned || []);
    const oldQtyMap = new Map();
    (order.items || []).forEach((it) => {
      const k = String(it.productSkuId);
      oldQtyMap.set(k, (oldQtyMap.get(k) || 0) + Number(it.quantity || 1));
    });

    const newQtyMap = new Map();
    const enrichedItems = [];
    const newSerialsAll = [];
    let calculatedTotal = 0;

    for (const item of nextItemsPayload) {
      const product = await Product.findById(item.productId).lean();
      if (!product || !product.isActive) {
        throw new AppError('Sản phẩm không tồn tại hoặc đã ngừng kinh doanh.', 404, 'PRODUCT_NOT_FOUND');
      }
      const sku = product.skus?.find((s) => s._id.toString() === item.productSkuId.toString());
      if (!sku || !sku.isActive) {
        throw new AppError(`Biến thể SKU của '${product.name}' không tồn tại.`, 400, 'SKU_NOT_FOUND');
      }

      const isSerialManaged = product.isSerialManaged !== false;
      const cleanSerials = Array.isArray(item.serialsAssigned)
        ? item.serialsAssigned.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
        : [];

      if (isSerialManaged && cleanSerials.length !== item.quantity) {
        throw new AppError(
          `Sản phẩm '${product.name}' quản lý theo Serial, cần đủ ${item.quantity} mã Serial.`,
          400,
          'SERIAL_COUNT_MISMATCH'
        );
      }

      if (cleanSerials.length > 0) {
        if (new Set(cleanSerials).size !== cleanSerials.length) {
        throw new AppError('Danh sách Serial gán vào đơn chứa mã trùng lặp.', 400, 'VALIDATION_ERROR');
      }
      const foundSerials = await Serial.find({ serialNumber: { $in: cleanSerials } });
        if (foundSerials.length !== cleanSerials.length) {
          throw new AppError('Một số mã Serial/IMEI không tồn tại trong kho.', 400, 'SERIAL_NOT_FOUND');
        }
        for (const s of foundSerials) {
          const belongsToThisOrder = s.orderId?.toString() === order._id.toString();
          if (!belongsToThisOrder && (s.status !== SERIAL_STATUS.IN_STOCK || s.branchId.toString() !== branchId.toString())) {
            throw new AppError(`Mã Serial '${s.serialNumber}' không khả dụng tại chi nhánh này.`, 400, 'INVALID_SERIAL_STATUS');
          }
        }
        newSerialsAll.push(...cleanSerials);
      }

      const skuKey = String(sku._id);
      newQtyMap.set(skuKey, (newQtyMap.get(skuKey) || 0) + Number(item.quantity || 1));

      const unitPrice = sku.salePrice || sku.price || 0;
      const subtotal = unitPrice * Number(item.quantity || 1);
      calculatedTotal += subtotal;

      enrichedItems.push({
        productId: product._id,
        productSkuId: sku._id,
        productName: product.name,
        sku: sku.sku,
        quantity: Number(item.quantity || 1),
        unitPrice,
        costPrice: Math.max(0, Number(sku.costPrice || 0)),
        subtotal,
        serialsAssigned: cleanSerials
      });
    }

    // Đối trừ chênh lệch tồn kho (trừ thêm nếu tăng, hoàn lại nếu giảm/bỏ)
    const allSkuKeys = new Set([...oldQtyMap.keys(), ...newQtyMap.keys()]);
    const extraDeducted = [];
    try {
      for (const skuKey of allSkuKeys) {
        const delta = (newQtyMap.get(skuKey) || 0) - (oldQtyMap.get(skuKey) || 0);
        if (delta > 0) {
          const updatedInv = await BranchInventory.findOneAndUpdate(
            { branchId, productSkuId: skuKey, quantity: { $gte: delta } },
            { $inc: { quantity: -delta } },
            { new: true }
          );
          if (!updatedInv) {
            throw new AppError('Tồn kho chi nhánh không đủ cho sản phẩm vừa thêm/tăng số lượng.', 409, 'PRODUCT_OUT_OF_STOCK');
          }
          extraDeducted.push({ branchId, productSkuId: skuKey, quantity: delta });
        }
      }
      for (const skuKey of allSkuKeys) {
        const delta = (newQtyMap.get(skuKey) || 0) - (oldQtyMap.get(skuKey) || 0);
        if (delta < 0) {
          await BranchInventory.updateOne(
            { branchId, productSkuId: skuKey },
            { $inc: { quantity: Math.abs(delta) } }
          );
        }
      }
    } catch (err) {
      for (const d of extraDeducted) {
        await BranchInventory.updateOne(
          { branchId: d.branchId, productSkuId: d.productSkuId },
          { $inc: { quantity: d.quantity } }
        );
      }
      throw err;
    }

    // Nhả Serial cũ không còn nằm trong đơn mới
    const newSerialSet = new Set(newSerialsAll);
    const removedSerials = oldSerials.filter((sn) => !newSerialSet.has(String(sn).toUpperCase()));
    if (removedSerials.length > 0) {
      await Serial.updateMany(
        { serialNumber: { $in: removedSerials } },
        { $set: { status: SERIAL_STATUS.IN_STOCK, soldAt: null, warrantyEndDate: null, orderId: null } }
      );
    }

    order.items = enrichedItems;
    order.totalAmount = calculatedTotal;
  }

  static async completeOrder(orderId, payload = {}, currentUser, options = {}) {
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần bàn giao.', 404, 'ORDER_NOT_FOUND');
    }

    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      const orderBranchId = order.branchId?.toString();
      if (orderBranchId && orderBranchId !== currentUser.branchId?.toString()) {
        throw new AppError('Bạn không có quyền bàn giao đơn hàng thuộc chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    if (order.orderStatus === ORDER_STATUS.COMPLETED) {
      throw new AppError('Đơn hàng đã được hoàn tất trước đó.', 400, 'ORDER_ALREADY_COMPLETED');
    }

    if (order.orderStatus === ORDER_STATUS.CANCELLED) {
      throw new AppError('Không thể hoàn tất đơn hàng đã bị hủy.', 400, 'ORDER_ALREADY_CANCELLED');
    }

    if (!options.delivery && order.orderType === ORDER_TYPES.B2C_ONLINE &&
        order.fulfillmentMethod === FULFILLMENT_METHODS.DELIVERY) {
      throw new AppError('Vui lòng hoàn tất đơn trên màn hình giao hàng.', 409, 'DELIVERY_IN_PROGRESS');
    }
    if (order.paymentMethod === PAYMENT_METHODS.VNPAY && order.paymentStatus !== PAYMENT_STATUS.PAID) {
      throw new AppError('Vui lòng chờ ghi nhận thanh toán VNPay trước khi bàn giao.', 409, 'ORDER_PAYMENT_PENDING');
    }

    if (order.fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT && order.branchId) {
      const openShift = await PosShift.findOne({ branchId: order.branchId, status: SHIFT_STATUS.OPEN }).lean();
      if (!openShift) {
        throw new AppError('Vui lòng mở ca bán hàng trước khi bàn giao đơn Click & Collect tại quầy.', 400, 'SHIFT_NOT_OPEN');
      }
    }

    const previousStatus = order.orderStatus;
    const previousPaymentStatus = order.paymentStatus;
    const previousTotal = Number(order.totalAmount || 0);
    const wasPaidOnline = order.paymentStatus === PAYMENT_STATUS.PAID;
    let { serials, items: nextItemsPayload } = payload;
    const { paymentMethod } = payload;
    if (order.promotion && nextItemsPayload?.length) {
      const sameItems = order.items.length === nextItemsPayload.length && order.items.every((item, index) => {
        const next = nextItemsPayload[index];
        return String(item.productSkuId) === String(next.productSkuId) && item.quantity === next.quantity;
      });
      if (!sameItems) {
        throw new AppError('Đơn có ưu đãi giữ nguyên mặt hàng đã đặt. Hãy bán hàng mua thêm trên hóa đơn riêng.', 409, 'PROMOTION_ITEMS_LOCKED');
      }
      serials = nextItemsPayload.flatMap((item) => item.serialsAssigned || []);
      nextItemsPayload = undefined;
    }
    if (
      wasPaidOnline &&
      currentUser?.role === USER_ROLES.STAFF &&
      Array.isArray(nextItemsPayload) &&
      nextItemsPayload.length > 0
    ) {
      let estimatedNewTotal = 0;
      for (const nextIt of nextItemsPayload) {
        const p = await Product.findById(nextIt.productId).select('skus').lean();
        const s = p?.skus?.find((sk) => sk._id.toString() === String(nextIt.productSkuId));
        if (s) {
          estimatedNewTotal += Number(s.salePrice || s.price || 0) * Number(nextIt.quantity || 1);
        }
      }
      const estimatedDelta = estimatedNewTotal - previousTotal;
      if (estimatedDelta < -APPROVAL_THRESHOLDS.HIGH_VALUE_RETURN_VND) {
        throw new AppError(
          `Số tiền hoàn chênh lệch ${Math.abs(estimatedDelta).toLocaleString('vi-VN')} ₫ vượt ngưỡng ${APPROVAL_THRESHOLDS.HIGH_VALUE_RETURN_VND.toLocaleString('vi-VN')} ₫, cần Quản lý Chi nhánh phê duyệt.`,
          403,
          'APPROVAL_REQUIRED'
        );
      }
    }
    if (Array.isArray(nextItemsPayload) && nextItemsPayload.length > 0) {
      await this.applyCounterItemEdits(order, nextItemsPayload);
    } else if (Array.isArray(serials) && serials.length > 0) {
      const cleanSerials = serials.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
      if (new Set(cleanSerials).size !== cleanSerials.length) {
        throw new AppError('Danh sách Serial gán vào đơn chứa mã trùng lặp.', 400, 'VALIDATION_ERROR');
      }
      const foundSerials = await Serial.find({ serialNumber: { $in: cleanSerials } });

      if (foundSerials.length !== cleanSerials.length) {
        throw new AppError('Một số mã Serial/IMEI không tồn tại trong hệ thống kho.', 400, 'SERIAL_NOT_FOUND');
      }

      for (const s of foundSerials) {
        if (order.branchId && s.branchId?.toString() !== order.branchId.toString()) {
          throw new AppError(
            `Mã Serial '${s.serialNumber}' không thuộc kho của chi nhánh xử lý đơn hàng.`,
            400,
            'CROSS_BRANCH_ACCESS_DENIED'
          );
        }
        if (s.status !== SERIAL_STATUS.IN_STOCK && s.orderId?.toString() !== order._id.toString()) {
          throw new AppError(`Mã Serial '${s.serialNumber}' không khả dụng để xuất bán.`, 400, 'INVALID_SERIAL_STATUS');
        }
      }

      assignSerialsBySku(order.items, foundSerials);
    }

    const itemProdIds = (order.items || []).map((it) => it.productId).filter(Boolean);
    const itemProdDocs = await Product.find({ _id: { $in: itemProdIds } }).select('_id isSerialManaged skus._id skus.isSerialManaged name').lean();
    const itemProdMap = new Map(itemProdDocs.map((pr) => [String(pr._id), pr]));
    for (const item of order.items || []) {
      const prod = itemProdMap.get(String(item.productId));
      const sku = prod?.skus?.find(({ _id }) => String(_id) === String(item.productSkuId));
      const isSerialManaged = sku?.isSerialManaged ?? prod?.isSerialManaged ?? true;
      const assignedLen = Array.isArray(item.serialsAssigned) ? item.serialsAssigned.length : 0;
      const reqQty = Number(item.quantity || 1);
      if (isSerialManaged && assignedLen !== reqQty) {
        throw new AppError(
          `Sản phẩm '${item.productName || prod?.name || ''}' quản lý theo Serial, cần gán đủ ${reqQty} mã Serial trước khi bàn giao.`,
          400,
          'SERIAL_COUNT_MISMATCH'
        );
      }
    }

    const allAssignedSerials = (order.items || []).flatMap((it) => it.serialsAssigned || []);
    if (allAssignedSerials.length > 0) {
      const now = new Date();
      const warrantyEndDate = new Date(now);
      warrantyEndDate.setFullYear(warrantyEndDate.getFullYear() + 1);

      await Serial.updateMany(
        { serialNumber: { $in: allAssignedSerials } },
        {
          $set: {
            status: SERIAL_STATUS.SOLD,
            soldAt: now,
            warrantyEndDate,
            orderId: order._id
          }
        }
      );
    }

    const prepaidAmount = wasPaidOnline ? previousTotal : 0;
    const netDelta = Number(order.totalAmount || 0) - prepaidAmount;
    order.orderStatus = ORDER_STATUS.COMPLETED;
    order.paymentStatus = PAYMENT_STATUS.PAID;
    if (paymentMethod) {
      order.paymentMethod = paymentMethod;
    }
    if (!options.delivery) {
      order.staffId = currentUser.id || currentUser._id;
    }
    order.completedAt = new Date();
    if (!options.delivery && netDelta !== 0) {
      order.paymentEntries.push({
        amount: netDelta,
        at: order.completedAt,
        method: order.paymentMethod,
        actorId: currentUser.id || currentUser._id
      });
    }
    await order.save();

    if (!options.delivery && order.paymentMethod === PAYMENT_METHODS.CASH && netDelta !== 0) {
      try {
        if (netDelta > 0) {
          await PosShiftService.recordCashSale(
            order.branchId,
            currentUser.id || currentUser._id,
            netDelta
          );
        } else {
          await PosShiftService.recordCashRefund(
            order.branchId,
            currentUser.id || currentUser._id,
            Math.abs(netDelta)
          );
        }
      } catch (shiftErr) {
        console.warn('Could not record pickup cash delta to POS shift:', shiftErr.message);
      }
    }

    if (wasPaidOnline && order.paymentEntries.some((entry) => entry.method === PAYMENT_METHODS.VNPAY && entry.amount > 0)) {
      try {
        await SettlementService.recordOrderSettlement(order);
      } catch (settleErr) {
        console.warn('Could not record order settlement:', settleErr.message);
      }
    }
    await this.syncCompletedBenefits(order);
    await AuditLogService.record({
      actor: { ...currentUser, branchId: order.branchId },
      action: AUDIT_ACTIONS.ORDER_COMPLETE,
      target: { model: 'Order', entityId: order._id, code: order.orderCode },
      changes: {
        before: { orderStatus: previousStatus, paymentStatus: previousPaymentStatus },
        after: { orderStatus: order.orderStatus, totalAmount: order.totalAmount, paymentStatus: order.paymentStatus }
      },
      context: { notes: "Chênh lệch thanh toán: " + netDelta }
    });

    const populated = await Order.findById(order._id)
      .populate('branchId', 'name branchCode address phone')
      .populate('staffId', 'fullName email phone')
      .lean();

    return populated || order;
  }

  /**
   * Hủy đơn giữ hàng Click & Collect / B2C và tự động hoàn trả tồn kho & Serial
   * Quyền: SUPER_ADMIN, BRANCH_MANAGER
   */
  static async cancelOrder(orderId, payload, currentUser, options = {}) {
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần hủy.', 404, 'ORDER_NOT_FOUND');
    }

    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      const orderBranchId = order.branchId?.toString();
      if (orderBranchId && orderBranchId !== currentUser.branchId?.toString()) {
        throw new AppError('Bạn không có quyền hủy đơn hàng thuộc chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    if ([ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED, ORDER_STATUS.RETURNED].includes(order.orderStatus)) {
      throw new AppError('Không thể hủy đơn hàng đã hoàn tất bàn giao.', 400, 'CANNOT_CANCEL_COMPLETED_ORDER');
    }

    if (order.orderStatus === ORDER_STATUS.CANCELLED) {
      throw new AppError('Đơn hàng này đã bị hủy trước đó.', 400, 'ORDER_ALREADY_CANCELLED');
    }
    if (!options.deliveryReturn && await DeliveryService.hasActiveForOrder(order._id)) {
      throw new AppError('Vui lòng xác nhận hoàn hàng ở màn hình giao hàng.', 409, 'DELIVERY_IN_PROGRESS');
    }

    const operation = (session) => this.cancelReservedOrder({
      _id: order._id,
      branchId: order.branchId,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      updatedAt: order.updatedAt
    }, {
      reason: payload.reason || 'Khách không đến nhận hoặc yêu cầu hủy',
      cancelledAt: new Date(),
      actor: currentUser,
      deliveryReturn: Boolean(options.deliveryReturn),
      damagedReturn: Boolean(options.damagedReturn),
      session
    });
    const cancelled = await withTransactionIfSupported(operation);
    if (!cancelled) {
      throw new AppError('Đơn hàng vừa thay đổi. Vui lòng tải lại trước khi hủy.', 409, 'ORDER_CHANGED');
    }
    return cancelled;
  }

  static async cancelReservedOrder(filter, { reason, cancelledAt, actor, deliveryReturn = false, damagedReturn = false, session }) {
    if (!deliveryReturn && filter._id && await DeliveryService.hasActiveForOrder(filter._id, session)) {
      throw new AppError('Vui lòng xác nhận hoàn hàng ở màn hình giao hàng.', 409, 'DELIVERY_IN_PROGRESS');
    }
    const previous = await Order.findOneAndUpdate(filter, {
      $set: {
        orderStatus: ORDER_STATUS.CANCELLED,
        cancellationReason: reason,
        cancelledBy: actor?.id || actor?._id || null,
        cancelledAt
      }
    }, { session });
    if (!previous) return null;
    if (!damagedReturn) {
      for (const item of previous.items) {
        await BranchInventory.updateOne(
          { branchId: previous.branchId, productSkuId: item.productSkuId },
          { $inc: { quantity: item.quantity } },
          { session }
        );
      }
      await Serial.updateMany(
        { orderId: previous._id, branchId: previous.branchId, status: SERIAL_STATUS.RESERVED },
        { $set: { status: SERIAL_STATUS.IN_STOCK, soldAt: null, warrantyEndDate: null, orderId: null, orderItemId: null } },
        { session }
      );
    } else {
      await Serial.updateMany(
        { orderId: previous._id, branchId: previous.branchId, status: SERIAL_STATUS.RESERVED },
        { $set: { status: SERIAL_STATUS.DEFECTIVE, soldAt: null, warrantyEndDate: null, orderId: null, orderItemId: null } },
        { session }
      );
    }
    if (previous.promotion?.promotionId) await PromotionService.release(previous._id, session);
    await SettlementService.cancelOrderSettlement(previous._id, reason, session);
    await AuditLogService.record({
      actor: { ...actor, branchId: previous.branchId },
      action: AUDIT_ACTIONS.ORDER_CANCEL,
      target: { model: 'Order', entityId: previous._id, code: previous.orderCode },
      changes: { before: { orderStatus: previous.orderStatus }, after: { orderStatus: ORDER_STATUS.CANCELLED, damagedReturn } },
      context: {
        reason,
        notes: damagedReturn
          ? 'Hàng hoàn hư hỏng: chuyển Serial sang kho DEFECTIVE, không cộng tồn bán'
          : 'Hoàn lại tồn kho và giải phóng Serial đang giữ'
      },
      session
    });
    return Order.findById(previous._id).session(session);
  }

  static async recordCancelledRefund(orderId, reference, actor) {
    const scope = {
      _id: orderId,
      orderType: ORDER_TYPES.B2C_ONLINE,
      ...(actor.role !== USER_ROLES.SUPER_ADMIN && { branchId: actor.branchId })
    };
    if (actor.role !== USER_ROLES.SUPER_ADMIN && !actor.branchId) {
      throw new AppError('Tài khoản chưa được gắn chi nhánh.', 403, 'BRANCH_NOT_ASSIGNED');
    }
    const order = await Order.findOne(scope);
    if (!order) throw new AppError('Không tìm thấy đơn cần hoàn tiền.', 404, 'ORDER_NOT_FOUND');
    const wasRecorded = () => Order.findOne({
      ...scope, paymentStatus: PAYMENT_STATUS.REFUNDED,
      paymentEntries: { $elemMatch: { amount: { $lt: 0 }, reference } }
    });
    if (order.paymentStatus === PAYMENT_STATUS.REFUNDED) {
      const recorded = await wasRecorded();
      if (recorded) return recorded;
    }
    if (order.orderStatus !== ORDER_STATUS.CANCELLED || order.paymentStatus !== PAYMENT_STATUS.PAID ||
        order.paymentMethod === PAYMENT_METHODS.CASH || order.totalAmount <= 0) {
      throw new AppError('Chỉ xác nhận hoàn tiền cho đơn online đã trả trước và đã hủy.', 409, 'REFUND_NOT_ELIGIBLE');
    }
    const at = new Date();
    const actorId = actor.id || actor._id;
    const entries = order.paymentEntries.some((payment) => payment.amount > 0) ? [] : [
      { amount: order.totalAmount, method: order.paymentMethod, at: order.createdAt }
    ];
    entries.push({ amount: -order.totalAmount, method: PAYMENT_METHODS.BANK_TRANSFER, at, reference, actorId });
    const updated = await withTransactionIfSupported(async (session) => {
      const refund = await Order.findOneAndUpdate(
        { ...scope, orderStatus: ORDER_STATUS.CANCELLED, paymentStatus: PAYMENT_STATUS.PAID },
        { $set: { paymentStatus: PAYMENT_STATUS.REFUNDED, refundedAmount: order.totalAmount }, $push: { paymentEntries: { $each: entries } } },
        { new: true, session }
      );
      if (refund) await AuditLogService.record({
        actor: { ...actor, branchId: order.branchId },
        action: AUDIT_ACTIONS.ORDER_RETURN,
        target: { model: 'Order', entityId: order._id, code: order.orderCode },
        changes: {
          before: { paymentStatus: PAYMENT_STATUS.PAID },
          after: { paymentStatus: refund.paymentStatus, amount: order.totalAmount, reference }
        },
        session
      });
      return refund;
    });
    if (!updated) {
      const recorded = await wasRecorded();
      if (recorded) return recorded;
      throw new AppError('Khoản hoàn đã được xác nhận bởi thao tác khác.', 409, 'REFUND_ALREADY_RECORDED');
    }
    return updated;
  }

  /**
   * Chuyển trạng thái đơn giao tận nơi từ READY_FOR_SHIPPING -> SHIPPING
   * Quyền: STAFF, BRANCH_MANAGER, SUPER_ADMIN
   */
  static async shipOrder(orderId, currentUser) {
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng.', 404, 'ORDER_NOT_FOUND');
    }

    if (currentUser.role !== USER_ROLES.SUPER_ADMIN) {
      const orderBranchId = order.branchId?.toString();
      if (orderBranchId && orderBranchId !== currentUser.branchId?.toString()) {
        throw new AppError('Bạn không có quyền thao tác đơn hàng thuộc chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    if (order.fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT) {
      throw new AppError('Đơn nhận tại cửa hàng không dùng trạng thái đang giao (SHIPPING).', 400, 'INVALID_FULFILLMENT_METHOD');
    }

    if (order.orderStatus !== ORDER_STATUS.READY_FOR_SHIPPING) {
      throw new AppError(
        `Chỉ có thể chuyển sang Đang giao khi đơn ở trạng thái READY_FOR_SHIPPING (hiện tại: ${order.orderStatus}).`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    const shipment = await Delivery.findOne({ orderId: order._id, branchId: order.branchId }).select('_id').lean();
    if (!shipment) {
      throw new AppError('Đơn hàng chưa được phân công giao vận.', 409, 'DELIVERY_ASSIGNMENT_REQUIRED');
    }
    await DeliveryService.start(shipment._id, currentUser);
    return Order.findById(order._id);
  }

  /**
   * Khách hàng đã đăng nhập tự hủy đơn khi đơn còn ở trạng thái PENDING
   */
  static async cancelMyOrder(orderId, payload = {}, currentUser) {
    const ownerFilter = await OrderService.buildCustomerOwnershipFilter(currentUser.id);
    const order = await Order.findOne({ $and: [{ _id: orderId }, ownerFilter] });
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng của bạn.', 404, 'ORDER_NOT_FOUND');
    }
    if (order.orderStatus !== ORDER_STATUS.PENDING) {
      throw new AppError(
        'Chỉ có thể tự hủy đơn khi đơn đang ở trạng thái Chờ xử lý (PENDING). Vui lòng liên hệ chi nhánh để được hỗ trợ.',
        400,
        'CANNOT_CANCEL_NON_PENDING_ORDER'
      );
    }
    const reason = payload.reason || 'Khách hàng chủ động hủy đơn trên hệ thống';
    const paidOnline = order.paymentStatus === PAYMENT_STATUS.PAID && order.paymentMethod !== PAYMENT_METHODS.CASH;
    const cancelled = await withTransactionIfSupported((session) => this.cancelReservedOrder({
      _id: order._id,
      orderStatus: ORDER_STATUS.PENDING,
      updatedAt: order.updatedAt,
      $and: [ownerFilter]
    }, {
      reason: paidOnline ? reason + ' (Đã thanh toán trực tuyến — chờ kế toán hoàn tiền)' : reason,
      cancelledAt: new Date(),
      actor: currentUser,
      session
    }));
    if (!cancelled) {
      throw new AppError('Đơn hàng vừa thay đổi. Vui lòng tải lại trước khi hủy.', 409, 'ORDER_CHANGED');
    }
    return cancelled;
  }

  /**
   * Khách hàng đã đăng nhập đổi địa chỉ giao hàng khi đơn DELIVERY còn PENDING hoặc PROCESSING
   */
  static async updateMyShippingAddress(orderId, payload, currentUser) {
    const ownerFilter = await OrderService.buildCustomerOwnershipFilter(currentUser.id);
    const order = await Order.findOne({ $and: [{ _id: orderId }, ownerFilter] });
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng của bạn.', 404, 'ORDER_NOT_FOUND');
    }

    if (order.fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT) {
      throw new AppError('Đơn nhận tại cửa hàng (Click & Collect) không hỗ trợ đổi địa chỉ giao hàng.', 400, 'INVALID_FULFILLMENT_METHOD');
    }

    if (![ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING].includes(order.orderStatus)) {
      throw new AppError(
        'Chỉ có thể đổi địa chỉ giao hàng khi đơn chưa xuất kho (PENDING hoặc PROCESSING).',
        400,
        'CANNOT_UPDATE_SHIPPING_ADDRESS'
      );
    }

    order.shippingAddress = {
      fullName: payload.fullName,
      phone: payload.phone,
      address: payload.address,
      lat: typeof payload.lat === 'number' ? payload.lat : null,
      lng: typeof payload.lng === 'number' ? payload.lng : null
    };
    order.customerInfo = {
      ...(order.customerInfo || {}),
      fullName: payload.fullName,
      phone: payload.phone,
      address: payload.address
    };

    await order.save();
    return order;
  }

  /**
   * Hủy hóa đơn POS đã COMPLETED (Chỉ thực thi qua Quản lý duyệt hoặc Admin/Manager trực tiếp) (UC-BM-04)
   */
  static async voidCompletedPosOrder(orderId, payload, currentUser, options = {}) {
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần hủy.', 404, 'ORDER_NOT_FOUND');
    }

    if (
      !options.bypassApproval &&
      (!currentUser || ![USER_ROLES.BRANCH_MANAGER, USER_ROLES.SUPER_ADMIN].includes(currentUser.role))
    ) {
      throw new AppError(
        'Hủy hóa đơn POS đã hoàn tất bắt buộc phải có Quản lý Chi nhánh phê duyệt.',
        403,
        'APPROVAL_REQUIRED'
      );
    }

    if (currentUser?.role === USER_ROLES.BRANCH_MANAGER) {
      const orderBranchId = order.branchId?.toString();
      if (orderBranchId && orderBranchId !== currentUser.branchId?.toString()) {
        throw new AppError('Bạn không có quyền hủy hóa đơn của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    if (order.orderType !== ORDER_TYPES.POS_STORE) {
      throw new AppError('Chỉ áp dụng hủy hóa đơn POS cho đơn bán tại quầy.', 400, 'INVALID_ORDER_TYPE');
    }

    if (order.orderStatus !== ORDER_STATUS.COMPLETED) {
      throw new AppError(
        `Chỉ có thể hủy hóa đơn POS đang ở trạng thái COMPLETED (hiện tại: ${order.orderStatus}).`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    for (const item of order.items || []) {
      await BranchInventory.updateOne(
        { branchId: order.branchId, productSkuId: item.productSkuId },
        { $inc: { quantity: item.quantity } }
      );
    }

    const allAssignedSerials = (order.items || []).flatMap((it) => it.serialsAssigned || []);
    if (allAssignedSerials.length > 0) {
      await Serial.updateMany(
        { serialNumber: { $in: allAssignedSerials } },
        {
          $set: {
            status: SERIAL_STATUS.IN_STOCK,
            soldAt: null,
            warrantyEndDate: null,
            orderId: null,
            orderItemId: null
          }
        }
      );
    }

    let shiftAdjusted = false;
    if (order.paymentMethod === PAYMENT_METHODS.CASH && order.totalAmount > 0) {
      const actorId = currentUser?.id || currentUser?._id || order.staffId;
      const updatedShift = await PosShiftService.recordCashRefund(
        order.branchId,
        actorId,
        Number(order.totalAmount)
      );
      shiftAdjusted = Boolean(updatedShift);
    }

    order.orderStatus = ORDER_STATUS.CANCELLED;
    order.paymentStatus = PAYMENT_STATUS.REFUNDED;
    order.refundedAmount = Number(order.totalAmount || 0);
    order.cancellationReason = payload.reason || 'Hủy hóa đơn POS đã hoàn tất theo phê duyệt Quản lý';
    order.cancelledBy = currentUser?.id || currentUser?._id || null;
    order.cancelledAt = new Date();
    await order.save();
    if (order.promotion?.promotionId) {
      await PromotionService.releaseVoided(order._id);
    }
    await this.syncLoyalty(order);

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_VOID,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Hủy hóa đơn POS ${order.orderCode}`
      },
      changes: {
        before: { orderStatus: ORDER_STATUS.COMPLETED, paymentStatus: PAYMENT_STATUS.PAID },
        after: {
          orderStatus: ORDER_STATUS.CANCELLED,
          paymentStatus: PAYMENT_STATUS.REFUNDED,
          refundedAmount: order.refundedAmount
        }
      },
      context: {
        reason: order.cancellationReason,
        notes: `Hoàn kho ${order.items?.length || 0} dòng sản phẩm & ${allAssignedSerials.length} Serial${shiftAdjusted ? ' | Đã trừ quỹ tiền mặt ca POS' : ''}`
      }
    });

    return { order, shiftAdjusted };
  }

  /**
   * Đổi SKU / Đổi máy tại quầy cho đơn hàng Click & Collect hoặc đơn chi nhánh
   * Quyền: STAFF, BRANCH_MANAGER, SUPER_ADMIN
   */
  static async exchangeSku(orderId, payload, currentUser) {
    const { oldProductSkuId, newProductSkuId, newSerialNumber, paymentMethod = 'CASH', note } = payload;
    if (currentUser?.role !== USER_ROLES.SUPER_ADMIN) {
      const targetOrd = await Order.findById(orderId).select('branchId').lean();
      const orderBranchId = targetOrd?.branchId?.toString();
      if (orderBranchId && orderBranchId !== currentUser?.branchId?.toString()) {
        throw new AppError('Bạn không có quyền đổi SKU cho đơn hàng thuộc chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
      }
    }

    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần đổi SKU.', 404, 'ORDER_NOT_FOUND');
    }
    if (order.promotion || await DeliveryService.hasActiveForOrder(order._id)) {
      throw new AppError('Đơn có ưu đãi hoặc đang giao vận cần xử lý qua luồng đổi/trả.', 409, 'ORDER_ITEMS_LOCKED');
    }

    if ([ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED, ORDER_STATUS.PARTIALLY_RETURNED].includes(order.orderStatus)) {
      throw new AppError(
        `Không thể đổi SKU cho đơn hàng ở trạng thái ${order.orderStatus}.`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }

    // 1. Kiểm tra item cũ trong đơn
    const itemIndex = (order.items || []).findIndex(
      (it) => it.productSkuId.toString() === oldProductSkuId.toString()
    );
    if (itemIndex === -1) {
      throw new AppError('SKU cũ không tồn tại trong đơn hàng này.', 404, 'OLD_SKU_NOT_IN_ORDER');
    }
    const oldItem = order.items[itemIndex];

    // 2. Tìm sản phẩm và SKU mới
    const targetProduct = await Product.findOne({ 'skus._id': newProductSkuId }).lean();
    if (!targetProduct) {
      throw new AppError('Không tìm thấy sản phẩm chứa SKU mới yêu cầu.', 404, 'TARGET_SKU_NOT_FOUND');
    }
    const targetSku = targetProduct.skus.find((s) => s._id.toString() === newProductSkuId.toString());
    if (!targetSku) {
      throw new AppError('Không tìm thấy SKU mới trong hệ thống.', 404, 'TARGET_SKU_NOT_FOUND');
    }

    // 3. Kiểm tra tồn kho SKU mới tại chi nhánh
    const branchId = order.branchId;
    if (!branchId) {
      throw new AppError('Đơn hàng chưa được gắn với chi nhánh cụ thể.', 400, 'ORDER_NO_BRANCH');
    }

    // 3. Pre-flight validate mã Serial mới (nếu có) trước khi thay đổi tồn kho
    let newSerials = [];
    let serialDocToReserve = null;
    if (newSerialNumber && newSerialNumber.trim()) {
      const cleanSerial = newSerialNumber.trim().toUpperCase();
      serialDocToReserve = await Serial.findOne({
        serialNumber: cleanSerial,
        productSkuId: newProductSkuId,
        branchId
      });
      if (!serialDocToReserve) {
        throw new AppError(
          `Mã Serial/IMEI ${cleanSerial} không tồn tại hoặc không thuộc chi nhánh này.`,
          400,
          'INVALID_SERIAL'
        );
      }
      if (serialDocToReserve.status !== SERIAL_STATUS.IN_STOCK) {
        throw new AppError(
          `Mã Serial ${cleanSerial} đang ở trạng thái ${serialDocToReserve.status}, không thể gán.`,
          400,
          'SERIAL_NOT_AVAILABLE'
        );
      }
      newSerials = [cleanSerial];
    }

    // 4. Trừ tồn kho Atomic SKU mới trước khi hoàn kho/Serial cũ
    const updatedNewInv = await BranchInventory.findOneAndUpdate(
      { branchId, productSkuId: newProductSkuId, quantity: { $gte: oldItem.quantity } },
      { $inc: { quantity: -oldItem.quantity } },
      { new: true }
    );
    if (!updatedNewInv) {
      const curInv = await BranchInventory.findOne({ branchId, productSkuId: newProductSkuId }).lean();
      throw new AppError(
        `Chi nhánh hiện không đủ tồn kho SKU mới (${targetSku.sku}). Số lượng tồn khả dụng: ${curInv?.quantity || 0}.`,
        400,
        'INSUFFICIENT_STOCK'
      );
    }

    // 5. Hoàn trả tồn kho và Serial của SKU cũ
    await BranchInventory.updateOne(
      { branchId, productSkuId: oldItem.productSkuId },
      { $inc: { quantity: oldItem.quantity } }
    );

    if (oldItem.serialsAssigned && oldItem.serialsAssigned.length > 0) {
      await Serial.updateMany(
        { serialNumber: { $in: oldItem.serialsAssigned } },
        {
          $set: {
            status: SERIAL_STATUS.IN_STOCK,
            orderId: null,
            orderItemId: null,
            soldAt: null,
            warrantyEndDate: null
          }
        }
      );
    }

    // 6. Giữ Serial mới ở trạng thái RESERVED cho đơn hàng
    if (serialDocToReserve) {
      await Serial.updateOne(
        { _id: serialDocToReserve._id },
        {
          $set: {
            status: SERIAL_STATUS.RESERVED,
            orderId: order._id,
            orderItemId: oldItem._id
          }
        }
      );
    }

    // 7. Tính toán chênh lệch giá
    const oldTotal = Number(oldItem.unitPrice || 0) * Number(oldItem.quantity || 1);
    const newUnitPrice = Number(targetSku.salePrice || targetSku.price || 0);
    const newTotal = newUnitPrice * Number(oldItem.quantity || 1);
    const priceDifference = newTotal - oldTotal;
    const oldTotalAmount = Number(order.totalAmount || 0);

    // Chuẩn hóa phương thức thanh toán chênh lệch cho paymentEntries & PosShift
    const normalizeExchangeMethod = (method) => {
      if (method === PAYMENT_METHODS.CASH) return PAYMENT_METHODS.CASH;
      if (method === PAYMENT_METHODS.VNPAY) return PAYMENT_METHODS.VNPAY;
      if (method === PAYMENT_METHODS.STRIPE) return PAYMENT_METHODS.STRIPE;
      if (['TRANSFER', 'CARD', PAYMENT_METHODS.BANK_TRANSFER].includes(method)) {
        return PAYMENT_METHODS.BANK_TRANSFER;
      }
      return PAYMENT_METHODS.CASH;
    };
    const resolvedMethod = priceDifference !== 0 ? normalizeExchangeMethod(paymentMethod) : 'NONE';

    // 8. Cập nhật order.items
    order.items[itemIndex] = {
      productId: targetProduct._id,
      productSkuId: targetSku._id,
      productName: `${targetProduct.name} - ${targetSku.sku}`,
      sku: targetSku.sku,
      quantity: oldItem.quantity,
      unitPrice: newUnitPrice,
      costPrice: Math.max(0, Number(targetSku.costPrice || 0)),
      subtotal: newTotal,
      serialsAssigned: newSerials
    };

    order.totalAmount = Math.max(0, oldTotalAmount + priceDifference);

    // 9. Ghi vết lịch sử đổi SKU & dòng tiền thu bù / hoàn chênh lệch
    if (!order.exchangeHistory) order.exchangeHistory = [];
    order.exchangeHistory.push({
      exchangedAt: new Date(),
      exchangedBy: currentUser?.id || currentUser?._id,
      oldProductSkuId: oldItem.productSkuId,
      oldSku: oldItem.sku,
      oldProductName: oldItem.productName,
      newProductSkuId: targetSku._id,
      newSku: targetSku.sku,
      newProductName: `${targetProduct.name} - ${targetSku.sku}`,
      oldUnitPrice: oldItem.unitPrice,
      newUnitPrice,
      priceDifference,
      paymentMethod: resolvedMethod,
      note: note || 'Đổi SKU theo yêu cầu của khách tại quầy'
    });

    if (priceDifference !== 0) {
      if (!order.paymentEntries) order.paymentEntries = [];
      order.paymentEntries.push({
        method: resolvedMethod,
        amount: priceDifference,
        at: new Date(),
        actorId: currentUser?.id || currentUser?._id || null,
        reference: `EXCHANGE:${oldItem.sku}->${targetSku.sku}`
      });
    }

    await order.save();

    if (priceDifference !== 0 && resolvedMethod === PAYMENT_METHODS.CASH) {
      try {
        if (priceDifference > 0) {
          await PosShiftService.recordCashSale(order.branchId, currentUser?.id || currentUser?._id, priceDifference);
        } else {
          await PosShiftService.recordCashRefund(order.branchId, currentUser?.id || currentUser?._id, Math.abs(priceDifference));
        }
      } catch (shiftErr) {
        console.warn('[OrderService.exchangeSku] Không thể cập nhật ca thu ngân POS:', shiftErr.message);
      }
    }

    await AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_EXCHANGE_SKU,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Đổi SKU đơn ${order.orderCode}`
      },
      changes: {
        before: {
          sku: oldItem.sku,
          unitPrice: oldItem.unitPrice,
          totalAmount: oldTotalAmount
        },
        after: {
          sku: targetSku.sku,
          unitPrice: newUnitPrice,
          totalAmount: order.totalAmount,
          priceDifference,
          paymentMethod: resolvedMethod
        }
      },
      context: {
        reason: note || 'Đổi SKU theo yêu cầu của khách tại quầy'
      }
    });

    const populated = await Order.findById(order._id)
      .populate('branchId', 'name branchCode address phone')
      .populate('staffId', 'fullName email')
      .populate('exchangeHistory.exchangedBy', 'fullName email')
      .lean();

    return {
      order: populated || order,
      priceDifference,
      actionRequired: priceDifference > 0 ? 'COLLECT_MORE' : priceDifference < 0 ? 'REFUND_CUSTOMER' : 'EQUAL_EXCHANGE'
    };
  }

  static async createVnpayPaymentUrl(orderId, ipAddr) {
    const order = await Order.findById(orderId);
    if (!order) {
      throw new AppError('Không tìm thấy đơn hàng cần thanh toán.', 404, 'ORDER_NOT_FOUND');
    }

    if (order.paymentStatus === PAYMENT_STATUS.PAID) {
      throw new AppError('Đơn hàng này đã được thanh toán hoàn tất trước đó.', 400, 'ORDER_ALREADY_PAID');
    }
    if (order.paymentMethod !== PAYMENT_METHODS.VNPAY || order.orderStatus === ORDER_STATUS.CANCELLED ||
        (order.holdExpiresAt && order.holdExpiresAt <= new Date())) {
      throw new AppError('Đơn này không còn chờ thanh toán VNPay.', 409, 'ORDER_PAYMENT_CLOSED');
    }

    const paymentUrl = VnpayService.createPaymentUrl(order, ipAddr);
    return paymentUrl;
  }

  static async expireUnpaidCheckouts(now = new Date()) {
    const eligible = {
      orderType: ORDER_TYPES.B2C_ONLINE,
      orderStatus: { $in: [ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING, ORDER_STATUS.READY_FOR_PICKUP, ORDER_STATUS.READY_FOR_SHIPPING] },
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: { $in: [PAYMENT_STATUS.PENDING, PAYMENT_STATUS.FAILED] },
      holdExpiresAt: { $type: 'date', $lte: now }
    };
    const candidates = await Order.find(eligible).sort({ holdExpiresAt: 1 }).limit(50).select('_id').lean();
    for (const { _id } of candidates) {
      await withTransactionIfSupported((session) => this.cancelReservedOrder({ ...eligible, _id }, {
        reason: 'Hết thời gian giữ hàng chờ thanh toán VNPay',
        cancelledAt: now,
        session
      }));
    }
  }

  /**
   * Xử lý callback return từ cổng VNPay sau khi khách thực hiện thanh toán
   */
  static async handleVnpayReturn(queryParams) {
    const verification = VnpayService.verifyReturnUrl(queryParams);
    const resultUrl = (params) => `${env.CLIENT_URL}/checkout/success?${new URLSearchParams(params)}`;

    if (!verification.isValid || !verification.orderCode) {
      return resultUrl({ error: 'invalid_payment_result' });
    }

    const order = await Order.findOne({ orderCode: verification.orderCode });
    if (!order || order.paymentMethod !== PAYMENT_METHODS.VNPAY) {
      return resultUrl({ error: 'order_not_found' });
    }

    if (verification.isSuccess && (verification.amount !== order.totalAmount || !verification.transactionNo)) {
      return resultUrl({ orderCode: order.orderCode, error: 'payment_amount_mismatch' });
    }
    const pending = {
      _id: order._id,
      orderStatus: order.orderStatus,
      paymentStatus: { $in: [PAYMENT_STATUS.PENDING, PAYMENT_STATUS.FAILED] }
    };
    if ([
      ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING,
      ORDER_STATUS.READY_FOR_PICKUP, ORDER_STATUS.READY_FOR_SHIPPING, ORDER_STATUS.CANCELLED
    ].includes(order.orderStatus)) {
      const updated = verification.isSuccess
        ? await Order.findOneAndUpdate(pending, {
          $set: {
            paymentStatus: PAYMENT_STATUS.PAID,
            orderStatus: order.orderStatus === ORDER_STATUS.PENDING ? ORDER_STATUS.PROCESSING : order.orderStatus
          },
          $push: { paymentEntries: {
            amount: verification.amount,
            method: PAYMENT_METHODS.VNPAY,
            at: new Date(),
            reference: verification.transactionNo
          } }
        }, { new: true })
        : await Order.findOneAndUpdate(pending, { $set: { paymentStatus: PAYMENT_STATUS.FAILED } }, { new: true });

      if (updated) {
        if (verification.isSuccess && updated.promotion?.promotionId && updated.orderStatus !== ORDER_STATUS.CANCELLED) {
          await PromotionService.commit(updated._id);
        }
        await AuditLogService.record({
          actor: { branchId: order.branchId },
          action: AUDIT_ACTIONS.ORDER_PAYMENT_UPDATE,
          target: { model: 'Order', entityId: order._id, code: order.orderCode },
          changes: { after: { paymentStatus: updated.paymentStatus, amount: verification.amount, reference: verification.transactionNo } }
        });
      }
    }
    const payment = await Order.findById(order._id).select('paymentStatus orderStatus').lean();
    if (payment?.orderStatus === ORDER_STATUS.CANCELLED || payment?.paymentStatus === PAYMENT_STATUS.REFUNDED) {
      return resultUrl({ orderCode: order.orderCode, error: 'payment_needs_review' });
    }
    return resultUrl({
      orderCode: order.orderCode,
      vnp_ResponseCode: payment?.paymentStatus === PAYMENT_STATUS.PAID ? '00' : verification.responseCode || '99',
      vnp_TransactionNo: verification.transactionNo,
      vnp_BankCode: verification.bankCode,
      vnp_Amount: verification.amount
    });
  }
}
