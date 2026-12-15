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
import { PosShiftService } from '../shifts/posShift.service.js';
import { PosShift, SHIFT_STATUS } from '../shifts/posShift.model.js';
import { SettlementService } from '../accounting/settlement.service.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { APPROVAL_THRESHOLDS } from '../approvals/approval.model.js';
import { sendOrderConfirmationEmail } from '../../utils/mailer.js';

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
        }

        allAssignedSerials.push(...cleanSerials);
      }

      enrichedItems.push({
        productId: product._id,
        productSkuId: sku._id,
        productName: product.name,
        sku: sku.sku,
        quantity: item.quantity,
        unitPrice,
        costPrice: Math.max(0, Number(sku.costPrice || 0)),
        subtotal,
        serialsAssigned: cleanSerials
      });
    }

    // 2. Trừ tồn kho Atomic cho toàn bộ Items (Chống Race Condition & Overselling)
    const deductedItems = [];
    try {
      for (const item of enrichedItems) {
        const updateRes = await BranchInventory.updateOne(
          {
            branchId,
            productSkuId: item.productSkuId,
            quantity: { $gte: item.quantity }
          },
          {
            $inc: { quantity: -item.quantity }
          }
        );

        if (updateRes.modifiedCount === 0) {
          throw new AppError(
            `Sản phẩm '${item.productName}' (${item.sku}) không đủ số lượng tồn kho tại chi nhánh.`,
            409,
            'PRODUCT_OUT_OF_STOCK'
          );
        }

        deductedItems.push({ branchId, productSkuId: item.productSkuId, quantity: item.quantity });
      }
    } catch (err) {
      // Rollback hoàn trả lại số lượng nếu có 1 sản phẩm bị thiếu hàng
      for (const d of deductedItems) {
        await BranchInventory.updateOne(
          { branchId: d.branchId, productSkuId: d.productSkuId },
          { $inc: { quantity: d.quantity } }
        );
      }
      throw err;
    }

    // 3. Khởi tạo mã đơn và tạo bản ghi Order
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
    const finalTotal = Math.max(0, calculatedTotal - rawDiscount);
    calculatedTotal = finalTotal;

    let linkedCustomerId = null;
    const rawPhone = payload.customerInfo?.phone?.trim();
    if (rawPhone) {
      const phoneVariants = OrderService.buildPhoneVariants(rawPhone);
      if (phoneVariants.length > 0) {
        const matchedCustomer = await User.findOne({ phone: { $in: phoneVariants } }).select('_id').lean();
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

    const order = await Order.create({
      orderCode,
      orderType: ORDER_TYPES.POS_STORE,
      branchId,
      staffId: currentUser.id || currentUser._id,
      customerId: linkedCustomerId,
      discountAmount: rawDiscount,
      customerInfo: payload.customerInfo || {},
      items: enrichedItems,
      totalAmount: calculatedTotal,
      paymentMethod: payload.paymentMethod || PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED
    });

    // 4. Cập nhật vòng đời Serial sang SOLD và kích hoạt bảo hành 12 tháng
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

    if (!options.skipShiftRecord && order.paymentMethod === PAYMENT_METHODS.CASH) {
      try {
        await PosShiftService.recordCashSale(branchId, currentUser.id || currentUser._id, finalTotal);
      } catch (shiftErr) {
        console.warn('Could not record cash sale to POS shift:', shiftErr.message);
      }
    }

    AuditLogService.record({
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

  /**
   * Luồng Đặt hàng B2C trực tuyến (B2C Checkout)
   * Quyền: CUSTOMER hoặc Khách vãng lai
   * Thực thi: Atomic Virtual Holding (giữ tồn kho) -> Khởi tạo Order PENDING
   */
  static async createB2cOrder(payload, currentUser) {
    const { branchId, items, shippingAddress, paymentMethod, fulfillmentMethod = FULFILLMENT_METHODS.DELIVERY } = payload;

    // 1. Validate sản phẩm & biến thể SKU trước
    const enrichedItems = [];
    let calculatedTotal = 0;
    const requiredBySku = new Map();

    for (const item of items) {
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

      const skuKey = sku._id.toString();
      requiredBySku.set(skuKey, (requiredBySku.get(skuKey) || 0) + Number(item.quantity || 1));

      enrichedItems.push({
        productId: product._id,
        productSkuId: sku._id,
        productName: product.name,
        sku: sku.sku,
        quantity: item.quantity,
        unitPrice,
        costPrice: Math.max(0, Number(sku.costPrice || 0)),
        subtotal,
        serialsAssigned: []
      });
    }

    // 2. Xác định danh sách chi nhánh ứng viên & trừ tồn kho Atomic
    let resolvedBranchId = branchId;

    const tryDeductAtBranch = async (targetBranchId) => {
      const deductedItems = [];
      try {
        for (const item of enrichedItems) {
          const updateRes = await BranchInventory.updateOne(
            {
              branchId: targetBranchId,
              productSkuId: item.productSkuId,
              quantity: { $gte: item.quantity }
            },
            {
              $inc: { quantity: -item.quantity }
            }
          );

          if (updateRes.modifiedCount === 0) {
            throw new AppError(
              `Sản phẩm '${item.productName}' vừa có người đặt hết tại chi nhánh đã chọn.`,
              409,
              'PRODUCT_OUT_OF_STOCK'
            );
          }

          deductedItems.push({
            branchId: targetBranchId,
            productSkuId: item.productSkuId,
            quantity: item.quantity
          });
        }
        return true;
      } catch (err) {
        for (const d of deductedItems) {
          await BranchInventory.updateOne(
            { branchId: d.branchId, productSkuId: d.productSkuId },
            { $inc: { quantity: d.quantity } }
          );
        }
        throw err;
      }
    };

    if (fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT) {
      const branch = await Branch.findById(branchId).lean();
      if (!branch || !branch.isActive) {
        throw new AppError('Chi nhánh nhận đơn không tồn tại hoặc đã tạm dừng hoạt động.', 404, 'BRANCH_NOT_FOUND');
      }
      await tryDeductAtBranch(branch._id);
      resolvedBranchId = branch._id;
    } else {
      // DELIVERY: Tự động định tuyến ngầm tới chi nhánh đang hoạt động & đủ tồn kho toàn bộ giỏ hàng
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

      const qualifyingCandidates = orderedCandidates.filter((b) => {
        const branchStock = invByBranch.get(b._id.toString());
        if (!branchStock) return false;
        for (const [skuKey, reqQty] of requiredBySku.entries()) {
          if ((branchStock.get(skuKey) || 0) < reqQty) return false;
        }
        return true;
      });

      let allocated = false;
      for (const candidate of qualifyingCandidates) {
        try {
          await tryDeductAtBranch(candidate._id);
          resolvedBranchId = candidate._id;
          allocated = true;
          break;
        } catch (err) {
          if (err?.errorCode !== 'PRODUCT_OUT_OF_STOCK' && err?.statusCode !== 409) {
            throw err;
          }
        }
      }

      if (!allocated) {
        throw new AppError(
          'Một số sản phẩm trong giỏ hàng hiện không đủ tồn kho trên toàn hệ thống.',
          409,
          'PRODUCT_OUT_OF_STOCK'
        );
      }
    }

    let orderCode;
    let isCodeUnique = false;
    while (!isCodeUnique) {
      orderCode = this.generateOrderCode();
      const existing = await Order.findOne({ orderCode }).lean();
      if (!existing) isCodeUnique = true;
    }

    const order = await Order.create({
      orderCode,
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod,
      branchId: resolvedBranchId,
      customerId: currentUser?.id || currentUser?._id || null,
      customerInfo: {
        fullName: shippingAddress.fullName,
        phone: shippingAddress.phone,
        address: shippingAddress.address,
        lat: typeof shippingAddress?.lat === 'number' ? shippingAddress.lat : null,
        lng: typeof shippingAddress?.lng === 'number' ? shippingAddress.lng : null
      },
      items: enrichedItems,
      totalAmount: calculatedTotal,
      paymentMethod,
      paymentStatus: PAYMENT_STATUS.PENDING,
      orderStatus: ORDER_STATUS.PENDING
    });

    // Cache tọa độ geocode vào Sổ địa chỉ của khách hàng (nếu khớp địa chỉ chưa có tọa độ)
    const customerUserId = currentUser?.id || currentUser?._id;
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
          const resolvedBranch = resolvedBranchId
            ? await Branch.findById(resolvedBranchId).select('name address').lean()
            : null;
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

    return order;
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
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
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
    if (![ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING].includes(order.orderStatus)) {
      throw new AppError('Chỉ có thể điều phối đơn hàng đang ở trạng thái PENDING hoặc PROCESSING.', 400, 'INVALID_ORDER_STATUS');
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
   * Kích hoạt bảo hành điện tử (e-warranty) cho serials gán vào đơn
   * Quyền: SUPER_ADMIN, BRANCH_MANAGER, STAFF
   */
  static async dispatchOrder(orderId, payload, currentUser) {
    const { serials, orderStatus } = payload;
    const preCheckOrder = await Order.findById(orderId).select('orderStatus').lean();
    if (preCheckOrder && ![ORDER_STATUS.PENDING, ORDER_STATUS.PROCESSING].includes(preCheckOrder.orderStatus)) {
      throw new AppError(
        `Chỉ có thể đóng gói đơn hàng ở trạng thái PENDING hoặc PROCESSING (hiện tại: ${preCheckOrder.orderStatus}).`,
        400,
        'INVALID_ORDER_STATUS'
      );
    }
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

      // Gán serials vào các items theo đúng productSkuId hoặc phân bổ tuần tự theo quantity
      if (order.items && order.items.length > 0) {
        const serialBySkuMap = new Map();
        for (const s of foundSerials) {
          const skuKey = s.productSkuId?.toString();
          if (!serialBySkuMap.has(skuKey)) {
            serialBySkuMap.set(skuKey, []);
          }
          serialBySkuMap.get(skuKey).push(s.serialNumber);
        }

        let offset = 0;
        for (const item of order.items) {
          const skuKey = item.productSkuId?.toString();
          const matchedForSku = serialBySkuMap.get(skuKey) || [];
          if (matchedForSku.length > 0) {
            item.serialsAssigned = matchedForSku.splice(0, item.quantity || 1);
          } else {
            item.serialsAssigned = cleanSerials.slice(offset, offset + (item.quantity || 1));
            offset += item.quantity || 1;
          }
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
    }

    order.orderStatus = orderStatus || (order.fulfillmentMethod === FULFILLMENT_METHODS.CLICK_COLLECT ? ORDER_STATUS.READY_FOR_PICKUP : ORDER_STATUS.READY_FOR_SHIPPING);
    await order.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_DISPATCH,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Đóng gói / bàn giao vận chuyển ${order.orderCode}`
      },
      changes: {
        before: { orderStatus: preCheckOrder?.orderStatus || ORDER_STATUS.PENDING },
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

  static async completeOrder(orderId, payload = {}, currentUser) {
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
    const { serials, paymentMethod, items: nextItemsPayload } = payload;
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

      let offset = 0;
      for (const item of order.items) {
        item.serialsAssigned = cleanSerials.slice(offset, offset + (item.quantity || 1));
        offset += item.quantity || 1;
      }
    }

    const itemProdIds = (order.items || []).map((it) => it.productId).filter(Boolean);
    const itemProdDocs = await Product.find({ _id: { $in: itemProdIds } }).select("_id isSerialManaged name").lean();
    const itemProdMap = new Map(itemProdDocs.map((pr) => [String(pr._id), pr]));
    for (const item of order.items || []) {
      const prod = itemProdMap.get(String(item.productId));
      const isSerialManaged = prod ? prod.isSerialManaged !== false : true;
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
    order.staffId = currentUser.id || currentUser._id;
    order.completedAt = new Date();
    await order.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_COMPLETE,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Hoàn tất bàn giao ${order.orderCode}`
      },
      changes: {
        before: { orderStatus: previousStatus, paymentStatus: previousPaymentStatus },
        after: {
          orderStatus: order.orderStatus,
          paymentStatus: order.paymentStatus,
          totalAmount: order.totalAmount,
          paymentMethod: order.paymentMethod
        }
      },
      context: {
        notes: `Hoàn tất bàn giao đơn hàng; số tiền thu thêm/hoàn tại quầy: ${netDelta}.`
      }
    });

    if (order.paymentMethod === PAYMENT_METHODS.CASH && netDelta !== 0) {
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

    try {
      await SettlementService.recordOrderSettlement(order);
    } catch (settleErr) {
      console.warn('Could not record order settlement:', settleErr.message);
    }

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
  static async cancelOrder(orderId, payload, currentUser) {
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

    if (order.orderStatus === ORDER_STATUS.COMPLETED) {
      throw new AppError('Không thể hủy đơn hàng đã hoàn tất bàn giao.', 400, 'CANNOT_CANCEL_COMPLETED_ORDER');
    }

    if (order.orderStatus === ORDER_STATUS.CANCELLED) {
      throw new AppError('Đơn hàng này đã bị hủy trước đó.', 400, 'ORDER_ALREADY_CANCELLED');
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
            orderId: null
          }
        }
      );
    }

    order.orderStatus = ORDER_STATUS.CANCELLED;
    order.cancellationReason = payload.reason || 'Khách không đến nhận hoặc yêu cầu hủy';
    order.cancelledBy = currentUser.id || currentUser._id;
    order.cancelledAt = new Date();
    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_CANCEL,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Đơn hàng ${order.orderCode}`
      },
      changes: {
        before: { orderStatus: ORDER_STATUS.PENDING },
        after: { orderStatus: ORDER_STATUS.CANCELLED }
      },
      context: {
        reason: order.cancellationReason,
        notes: 'Hủy đơn hàng và hoàn lại tồn kho/Serial'
      }
    });
    await order.save();

    try {
      await SettlementService.cancelOrderSettlement(order._id, `Hủy đơn hàng (${order.orderCode})`);
    } catch (settleErr) {
      console.warn('Could not cancel order settlement:', settleErr.message);
    }

    return order;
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

    order.orderStatus = ORDER_STATUS.SHIPPING;
    await order.save();
    return order;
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

    // Hoàn lại số lượng giữ chỗ (Virtual Holding) về kho chi nhánh
    for (const item of order.items || []) {
      await BranchInventory.updateOne(
        { branchId: order.branchId, productSkuId: item.productSkuId },
        { $inc: { quantity: item.quantity } }
      );
    }

    const baseReason = payload.reason || 'Khách hàng chủ động hủy đơn trên hệ thống';
    const paidOnlineNote =
      order.paymentStatus === PAYMENT_STATUS.PAID && order.paymentMethod !== PAYMENT_METHODS.CASH
        ? ' (Đã thanh toán trực tuyến — chờ kế toán hoàn tiền)'
        : '';

    order.orderStatus = ORDER_STATUS.CANCELLED;
    order.cancellationReason = `${baseReason}${paidOnlineNote}`;
    order.cancelledBy = currentUser.id || currentUser._id;
    order.cancelledAt = new Date();
    await order.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ORDER_CANCEL,
      target: {
        model: 'Order',
        entityId: order._id,
        code: order.orderCode,
        name: `Khách tự hủy đơn ${order.orderCode}`
      },
      changes: {
        before: { orderStatus: ORDER_STATUS.PENDING },
        after: { orderStatus: ORDER_STATUS.CANCELLED }
      },
      context: {
        reason: order.cancellationReason,
        notes: 'Khách hàng tự hủy đơn PENDING và hoàn trả giữ chỗ tồn kho'
      }
    });

    return order;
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

    order.totalAmount = Math.max(0, Number(order.totalAmount || 0) + priceDifference);

    // 9. Ghi vết lịch sử đổi SKU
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
      paymentMethod,
      note: note || 'Đổi SKU theo yêu cầu của khách tại quầy'
    });

    await order.save();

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

    const paymentUrl = VnpayService.createPaymentUrl(order, ipAddr);
    return paymentUrl;
  }

  /**
   * Xử lý callback return từ cổng VNPay sau khi khách thực hiện thanh toán
   */
  static async handleVnpayReturn(queryParams) {
    const verification = VnpayService.verifyReturnUrl(queryParams);

    if (!verification.orderCode) {
      return `${env.CLIENT_URL}/checkout/success?error=invalid_order`;
    }

    const order = await Order.findOne({ orderCode: verification.orderCode });
    if (!order) {
      return `${env.CLIENT_URL}/checkout/success?orderCode=${verification.orderCode}&error=order_not_found`;
    }

    if (verification.isSuccess) {
      order.paymentStatus = PAYMENT_STATUS.PAID;
      order.paymentMethod = PAYMENT_METHODS.VNPAY;
      if (order.orderStatus === ORDER_STATUS.PENDING) {
        order.orderStatus = ORDER_STATUS.PROCESSING;
      }
      await order.save();

      return `${env.CLIENT_URL}/checkout/success?orderCode=${order.orderCode}&vnp_ResponseCode=00&vnp_TransactionNo=${verification.transactionNo}&vnp_BankCode=${verification.bankCode}&vnp_Amount=${verification.amount}`;
    } else {
      order.paymentStatus = PAYMENT_STATUS.FAILED;
      await order.save();

      return `${env.CLIENT_URL}/checkout/success?orderCode=${order.orderCode}&vnp_ResponseCode=${verification.responseCode || '99'}&vnp_TransactionNo=${verification.transactionNo}`;
    }
  }
}
