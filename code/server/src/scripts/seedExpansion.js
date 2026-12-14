import mongoose from 'mongoose';
import {
  User,
  BranchInventory,
  Serial,
  SERIAL_STATUS,
  Order,
  ORDER_TYPES,
  FULFILLMENT_METHODS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  ORDER_STATUS,
  WarrantyTicket,
  WARRANTY_STATUS,
  PosShift,
  SHIFT_STATUS,
  VOUCHER_TYPES,
  Stocktake,
  STOCKTAKE_STATUS,
  StockTransfer,
  TRANSFER_STATUS,
  TransferRequest,
  TRANSFER_REQUEST_STATUS,
  RmaOutbound,
  ApprovalRequest,
  APPROVAL_TYPES,
  APPROVAL_LEVELS,
  APPROVAL_STATUS,
  Complaint,
  COMPLAINT_STATUS,
  COMPLAINT_SEVERITY,
  COMPLAINT_REQUEST_TYPES,
  Cart,
  OrderReview,
  WorkSchedule,
  SHIFT_TYPES,
  ATTENDANCE_STATUS,
  SWAP_STATUS,
  Vendor,
  PurchaseOrder,
  PO_STATUS,
  PO_PAYMENT_STATUS,
  BranchExpense,
  EXPENSE_CATEGORIES,
  EXPENSE_STATUS,
  CommissionRule,
  COMMISSION_RULE_TYPES,
  AuditLog,
  AUDIT_ACTIONS,
  AUDIT_SEVERITY
} from '../models/index.js';

function getVnDateStr(offsetDays = 0) {
  const dt = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(dt);
}

/**
 * Đổ đầy đủ dữ liệu mở rộng cho 3 tầng nghiệp vụ:
 * 1) POS Thu ngân & Bán hàng (Ca đang mở, Phiếu thu chi, Đơn POS/B2C đa dạng, Bảo hành đang sửa)
 * 2) Quản lý Chi nhánh (Kiểm kho, Xin cấp hàng, RMA, Khiếu nại, Phê duyệt đặc quyền, Lịch ca & Đổi ca)
 * 3) Quản lý Tổng HQ (NCC & PO, Định mức Min/Max, Dead Stock > 30d, P&L OPEX & Hoa hồng, Báo động đỏ)
 */
export async function seedExpansionData({
  branches: { branchHQ, branchQ1, branchTDuc },
  users: { adminUser, managerQ1User, staffQ1User, staff2Q1User, staffTDucUser, customerUser },
  categories: { catGamingGear },
  pMap,
  skuIds: { p1Sku1Id, p4Sku1Id, p6Sku1Id, p21Sku1Id },
  posOrder
}) {
  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const daysAgo = (d) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

  // ----------------------------------------------------
  // 1. Định mức Min/Max cho Auto-Replenishment & Dead Stock Rebalance
  // ----------------------------------------------------
  // BR-TDUC có IP16PM = 2 < minStock = 5 (trong khi BR-HQ có 5) -> Gợi ý cấp hàng Min/Max
  await BranchInventory.updateOne(
    { branchId: branchTDuc._id, productSkuId: p6Sku1Id },
    { $set: { minStock: 5, maxStock: 8 } }
  );
  await BranchInventory.updateOne(
    { branchId: branchQ1._id, productSkuId: p6Sku1Id },
    { $set: { minStock: 3, maxStock: 6 } }
  );
  // BR-TDUC hết ThinkPad X1 Carbon (quantity: 0, minStock: 2) trong khi BR-Q1 đang tồn 2 máy > 40 ngày
  await BranchInventory.updateOne(
    { branchId: branchTDuc._id, productId: pMap['lenovo-thinkpad-x1-carbon-gen-12']._id, productSkuId: p4Sku1Id },
    { $set: { quantity: 0, minStock: 2, maxStock: 4 } },
    { upsert: true }
  );
  await BranchInventory.updateOne(
    { branchId: branchQ1._id, productSkuId: p4Sku1Id },
    { $set: { minStock: 1, maxStock: 3 } }
  );

  // Làm già ngày tạo của 2 Serial ThinkPad X1 Carbon tại Q1 > 42 ngày -> kích hoạt Dead Stock Balancing & Red Alert
  await Serial.collection.updateMany(
    {
      branchId: branchQ1._id,
      productSkuId: p4Sku1Id,
      status: SERIAL_STATUS.IN_STOCK
    },
    { $set: { createdAt: daysAgo(42), updatedAt: daysAgo(42) } }
  );

  // Thêm 1 Serial lỗi DEFECTIVE để test xuất RMA Outbound tại Q1
  await Serial.create({
    serialNumber: 'DEF-IP16-Q1-001',
    productId: pMap['iphone-16-pro-max']._id,
    productSkuId: p6Sku1Id,
    branchId: branchQ1._id,
    status: SERIAL_STATUS.DEFECTIVE
  });

  // ----------------------------------------------------
  // 2. Đơn hàng đa kênh & nhiều kỳ để BI + Store Ranking + Demand Forecast ra số thật
  // ----------------------------------------------------
  const ip16Sku = pMap['iphone-16-pro-max'].skus.find((s) => String(s._id) === String(p6Sku1Id));
  const mbpSku = pMap['macbook-pro-16-m3-max'].skus.find((s) => String(s._id) === String(p1Sku1Id));
  const g502Sku = pMap['chuot-logitech-g502-hero'].skus.find((s) => String(s._id) === String(p21Sku1Id));

  // Đơn kỳ trước (38 ngày trước) để tính Growth % thật
  await Order.collection.insertOne({
    orderCode: 'ORD-POS-PREV-001',
    orderType: ORDER_TYPES.POS_STORE,
    branchId: branchQ1._id,
    staffId: staffQ1User._id,
    customerInfo: { fullName: 'Nguyễn Minh Quân', phone: '0911223344', address: 'Quận 1, TP.HCM' },
    items: [
      {
        _id: new mongoose.Types.ObjectId(),
        productId: pMap['iphone-16-pro-max']._id,
        productSkuId: p6Sku1Id,
        productName: pMap['iphone-16-pro-max'].name,
        sku: ip16Sku.sku,
        quantity: 2,
        unitPrice: ip16Sku.salePrice,
        costPrice: ip16Sku.costPrice,
        subtotal: ip16Sku.salePrice * 2,
        serialsAssigned: []
      }
    ],
    totalAmount: ip16Sku.salePrice * 2,
    refundedAmount: 0,
    paymentMethod: PAYMENT_METHODS.CASH,
    paymentStatus: PAYMENT_STATUS.PAID,
    orderStatus: ORDER_STATUS.COMPLETED,
    createdAt: daysAgo(38),
    updatedAt: daysAgo(38)
  });

  // Cập nhật KPI & hoa hồng mẫu cho đội ngũ Q1 + thêm đơn lịch sử 1-3 tháng trước để biểu đồ xu hướng 6 tháng có dữ liệu đầy đủ
  await User.updateOne(
    { _id: staffQ1User._id },
    { $set: { monthlyKpiTarget: 120000000, commissionRate: 0.8 } }
  );
  await User.updateOne(
    { _id: staff2Q1User._id },
    { $set: { monthlyKpiTarget: 80000000, commissionRate: 0.5 } }
  );
  await User.create({
    fullName: 'Phạm Minh Khôi (Tạm khóa)',
    email: 'staff3.q1@techstore.com',
    phone: '0909888333',
    passwordHash: '123456',
    role: 'STAFF',
    branchId: branchQ1._id,
    isActive: false,
    monthlyKpiTarget: 60000000,
    commissionRate: 0.5
  });

  // Đơn POS gần đây cho Nhân viên 2 Q1 + Đơn B2C đang giữ chỗ (PENDING) + Đơn hoàn tại Thủ Đức
  const recentOrders = await Order.create([
    {
      orderCode: 'ORD-POS-Q1-HIST-M1',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Trần Hữu Nghĩa (Tháng -1)', phone: '0908991101', address: 'Quận 1, TP.HCM' },
      items: [
        {
          productId: pMap['macbook-pro-16-m3-max']._id,
          productSkuId: p1Sku1Id,
          productName: pMap['macbook-pro-16-m3-max'].name,
          sku: mbpSku.sku,
          quantity: 1,
          unitPrice: mbpSku.salePrice,
          costPrice: mbpSku.costPrice,
          subtotal: mbpSku.salePrice
        }
      ],
      totalAmount: mbpSku.salePrice,
      paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(35),
      createdAt: daysAgo(35)
    },
    {
      orderCode: 'ORD-POS-Q1-HIST-M2',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Nguyễn Bảo Ngọc (Tháng -2)', phone: '0908991102', address: 'Quận 1, TP.HCM' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 2,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice * 2
        }
      ],
      totalAmount: ip16Sku.salePrice * 2,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(65),
      createdAt: daysAgo(65)
    },
    {
      orderCode: 'ORD-POS-Q1-HIST-M3',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Lý Gia Bảo (Tháng -3)', phone: '0908991103', address: 'Quận 1, TP.HCM' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(95),
      createdAt: daysAgo(95)
    },
    {
      orderCode: 'ORD-POS-Q1-S2-HIST',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerInfo: { fullName: 'Đặng Minh Thư (Tháng -1)', phone: '0908991104', address: 'Quận 1, TP.HCM' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(35),
      createdAt: daysAgo(35)
    },
    {
      orderCode: 'ORD-POS-Q1-002',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerInfo: { fullName: 'Lê Hoàng Anh', phone: '0908112233', address: 'Quận 3, TP.HCM' },
      items: [
        {
          productId: pMap['macbook-pro-16-m3-max']._id,
          productSkuId: p1Sku1Id,
          productName: pMap['macbook-pro-16-m3-max'].name,
          sku: mbpSku.sku,
          quantity: 1,
          unitPrice: mbpSku.salePrice,
          costPrice: mbpSku.costPrice,
          subtotal: mbpSku.salePrice,
          serialsAssigned: ['MBA-M4-SOLD-VALID']
        },
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 4,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice * 4,
          serialsAssigned: []
        }
      ],
      totalAmount: mbpSku.salePrice + g502Sku.salePrice * 4,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(2)
    },
    {
      orderCode: 'ORD-B2C-Q1-PICKUP',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
      branchId: branchQ1._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: 'Nhận tại cửa hàng Quận 1'
      },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: []
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PENDING,
      orderStatus: ORDER_STATUS.PROCESSING
    },
    {
      orderCode: 'ORD-B2C-Q1-PICKUP-PAID',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
      branchId: branchQ1._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: 'Trần Minh Tuấn (Click & Collect)',
        phone: '0908111222',
        address: 'Nhận tại cửa hàng Quận 1'
      },
      items: [
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 1,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice,
          serialsAssigned: []
        }
      ],
      totalAmount: g502Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.READY_FOR_PICKUP
    },
    {
      orderCode: 'ORD-POS-TD-OK01',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchTDuc._id,
      staffId: staffTDucUser._id,
      customerInfo: { fullName: 'Phạm Hữu Nghĩa', phone: '0977665544', address: 'Thủ Đức' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 3,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice * 3,
          serialsAssigned: ['TD-IP16-SOLD-01', 'TD-IP16-SOLD-02', 'TD-IP16-SOLD-03']
        }
      ],
      totalAmount: ip16Sku.salePrice * 3,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(3),
      createdAt: daysAgo(3)
    },
    {
      orderCode: 'ORD-POS-TD-RET01',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchTDuc._id,
      staffId: staffTDucUser._id,
      customerInfo: { fullName: 'Trương Tấn Đạt', phone: '0988776655', address: 'Thủ Đức' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          returnedQuantity: 1,
          serialsAssigned: ['TD-IP16-RET-01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      refundedAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.REFUNDED,
      orderStatus: ORDER_STATUS.RETURNED
    },
    {
      orderCode: 'ORD-POS-Q1-DISCOUNT-01',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: 'Quầy Q1'
      },
      items: [
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 2,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice * 2,
          serialsAssigned: []
        }
      ],
      discountAmount: 200000,
      totalAmount: Math.max(0, g502Sku.salePrice * 2 - 200000),
      paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(2),
      createdAt: daysAgo(2)
    }
  ]);

  const tdOrders = await Order.find({
    orderCode: { $in: ['ORD-POS-TD-OK01', 'ORD-POS-TD-RET01'] }
  }).select('_id orderCode').lean();
  const tdOkOrder = tdOrders.find((o) => o.orderCode === 'ORD-POS-TD-OK01');
  const tdRetOrder = tdOrders.find((o) => o.orderCode === 'ORD-POS-TD-RET01');

  await Serial.insertMany([
    {
      serialNumber: 'TD-IP16-SOLD-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      branchId: branchTDuc._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(3),
      warrantyEndDate: new Date(daysAgo(3).getTime() + 365 * 24 * 60 * 60 * 1000),
      orderId: tdOkOrder?._id || null
    },
    {
      serialNumber: 'TD-IP16-SOLD-02',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      branchId: branchTDuc._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(3),
      warrantyEndDate: new Date(daysAgo(3).getTime() + 365 * 24 * 60 * 60 * 1000),
      orderId: tdOkOrder?._id || null
    },
    {
      serialNumber: 'TD-IP16-SOLD-03',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      branchId: branchTDuc._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(3),
      warrantyEndDate: new Date(daysAgo(3).getTime() + 365 * 24 * 60 * 60 * 1000),
      orderId: tdOkOrder?._id || null
    },
    {
      serialNumber: 'TD-IP16-RET-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      branchId: branchTDuc._id,
      status: SERIAL_STATUS.IN_STOCK,
      orderId: tdRetOrder?._id || null
    }
  ]);

  // ----------------------------------------------------
  // 3. Ca POS đang MỞ (OPEN) tại Q1 (kèm phiếu thu chi) + Bảo hành đang sửa
  // ----------------------------------------------------
  const activeShiftQ1 = await PosShift.create({
    shiftCode: 'SHF-TODAY-Q1-OPEN',
    branchId: branchQ1._id,
    cashierId: staffQ1User._id,
    openedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
    status: SHIFT_STATUS.OPEN,
    openingBalance: 2000000,
    cashSales: g502Sku.salePrice * 2,
    cashInTotal: 500000,
    cashOutTotal: 250000,
    cashVouchers: [
      {
        voucherCode: 'VCH-IN-001',
        type: VOUCHER_TYPES.IN,
        category: 'Nạp tiền lẻ bổ sung',
        amount: 500000,
        reason: 'Bổ sung tiền thối đầu ca sáng',
        performedById: staffQ1User._id,
        performedByName: staffQ1User.fullName
      },
      {
        voucherCode: 'VCH-OUT-001',
        type: VOUCHER_TYPES.OUT,
        category: 'Văn phòng phẩm quầy',
        amount: 250000,
        reason: 'Mua 5 cuộn giấy in bill nhiệt POS',
        performedById: staffQ1User._id,
        performedByName: staffQ1User.fullName
      }
    ],
    expectedEndingBalance: 2000000 + g502Sku.salePrice * 2 + 500000 - 250000,
    totalOrdersCount: 3
  });

  // Bổ sung các ca mẫu tại Q1: Ca mở quá 12h (Chốt hộ), Ca lệch thiếu UNRESOLVED (có mệnh giá), Ca lệch dư RESOLVED, Ca của Quản lý (test Dual-Control)
  await PosShift.create([
    {
      shiftCode: 'SHF-Q1-OPEN-OVERDUE',
      branchId: branchQ1._id,
      cashierId: staff2Q1User._id,
      openedAt: new Date(now.getTime() - 15 * 60 * 60 * 1000),
      status: SHIFT_STATUS.OPEN,
      openingBalance: 1500000,
      cashSales: 3200000,
      cashDrops: [
        {
          amount: 2000000,
          reason: 'Nộp két sắt cuối ca tối',
          performedAt: new Date(now.getTime() - 6 * 60 * 60 * 1000),
          performedById: staff2Q1User._id
        }
      ],
      expectedEndingBalance: 2700000,
      totalOrdersCount: 2
    },
    {
      shiftCode: 'SHF-Q1-DISC-UNRES',
      branchId: branchQ1._id,
      cashierId: staffQ1User._id,
      openedAt: daysAgo(1),
      closedAt: new Date(daysAgo(1).getTime() + 8 * 60 * 60 * 1000),
      status: SHIFT_STATUS.CLOSED,
      openingBalance: 2000000,
      cashSales: 12000000,
      cashRefunds: 500000,
      expectedEndingBalance: 13500000,
      actualEndingBalance: 13350000,
      discrepancy: -150000,
      discrepancyNote: 'Thiếu 150.000đ, nghi ngờ thối nhầm tờ 200k thành 50k giờ cao điểm',
      denominations: [
        { denomination: 500000, count: 20 },
        { denomination: 200000, count: 12 },
        { denomination: 100000, count: 8 },
        { denomination: 50000, count: 3 }
      ],
      discrepancyResolution: { status: 'UNRESOLVED' },
      totalOrdersCount: 5
    },
    {
      shiftCode: 'SHF-Q1-DISC-RES01',
      branchId: branchQ1._id,
      cashierId: staff2Q1User._id,
      openedAt: daysAgo(2),
      closedAt: new Date(daysAgo(2).getTime() + 8 * 60 * 60 * 1000),
      status: SHIFT_STATUS.CLOSED,
      openingBalance: 2000000,
      cashSales: 8000000,
      expectedEndingBalance: 10000000,
      actualEndingBalance: 10100000,
      discrepancy: 100000,
      discrepancyNote: 'Dư 100.000đ trong ngăn tiền lẻ khi kiểm đếm cuối ca',
      denominations: [
        { denomination: 500000, count: 16 },
        { denomination: 200000, count: 8 },
        { denomination: 100000, count: 5 }
      ],
      approvedById: managerQ1User._id,
      discrepancyResolution: {
        status: 'RESOLVED',
        resolutionType: 'CONFIRMED',
        note: 'Đã kiểm tra camera quầy 2, xác nhận khớp sau đối soát tiền thừa khách để lại',
        resolvedById: managerQ1User._id,
        resolvedByName: managerQ1User.fullName,
        resolvedAt: daysAgo(1)
      },
      totalOrdersCount: 4
    },
    {
      shiftCode: 'SHF-Q1-MGR-DUAL',
      branchId: branchQ1._id,
      cashierId: managerQ1User._id,
      openedAt: daysAgo(3),
      closedAt: new Date(daysAgo(3).getTime() + 6 * 60 * 60 * 1000),
      status: SHIFT_STATUS.CLOSED,
      openingBalance: 1000000,
      cashSales: 4000000,
      expectedEndingBalance: 5000000,
      actualEndingBalance: 4950000,
      discrepancy: -50000,
      discrepancyNote: 'Quản lý đứng quầy hỗ trợ giờ trưa, thiếu 50.000đ tiền thối',
      denominations: [
        { denomination: 500000, count: 9 },
        { denomination: 200000, count: 2 },
        { denomination: 50000, count: 1 }
      ],
      discrepancyResolution: { status: 'UNRESOLVED' },
      totalOrdersCount: 2
    }
  ]);

  await Serial.create({
    serialNumber: 'WAR-REPAIR-MBP-Q1',
    productId: pMap['macbook-pro-16-m3-max']._id,
    productSkuId: p1Sku1Id,
    branchId: branchQ1._id,
    status: SERIAL_STATUS.WARRANTY,
    soldAt: daysAgo(45),
    warrantyEndDate: new Date(now.getTime() + 320 * 24 * 60 * 60 * 1000)
  });

  const activeWarranty = await WarrantyTicket.create({
    ticketCode: 'BH-Q1-TODAY-002',
    branchId: branchQ1._id,
    staffId: staffQ1User._id,
    serialNumber: 'WAR-REPAIR-MBP-Q1',
    productId: pMap['macbook-pro-16-m3-max']._id,
    productSkuId: p1Sku1Id,
    customerInfo: {
      fullName: 'Lê Hoàng Anh',
      phone: '0908112233',
      address: 'Quận 3, TP.HCM'
    },
    issueDescription: 'Loa bên phải hơi rè khi mở âm lượng trên 80%',
    appearanceCondition: 'Máy đẹp 99%, không cấn móp',
    accessories: ['Thân máy MacBook', 'Sạc MagSafe 140W'],
    status: WARRANTY_STATUS.REPAIRING,
    estimatedReturnDate: getVnDateStr(3)
  });

  // Bộ Serial & Phiếu Bảo Hành mẫu cho Thu ngân Q1 (Online Queue, Hết hạn BH, Có phí CASH -> PosShift, Từ chối 0₫, DIAGNOSING & Màn hình)
  const daysFromNow = (d) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000);
  const monitorProd = pMap['man-hinh-dell-ultrasharp-u2724d'];
  const monitorSkuId = monitorProd?.skus?.[0]?._id || p6Sku1Id;
  await Serial.insertMany([
    {
      serialNumber: 'WAR-MON-SOLD-Q1',
      productId: monitorProd ? monitorProd._id : pMap['iphone-16-pro-max']._id,
      productSkuId: monitorSkuId,
      branchId: branchQ1._id,
      orderId: posOrder?._id || null,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(20),
      warrantyEndDate: daysFromNow(345)
    },
    {
      serialNumber: 'WAR-DIAG-MON-Q1',
      productId: monitorProd ? monitorProd._id : pMap['iphone-16-pro-max']._id,
      productSkuId: monitorSkuId,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.WARRANTY,
      soldAt: daysAgo(90),
      warrantyEndDate: daysFromNow(275)
    },
    {
      serialNumber: 'WAR-ONLINE-IP16-Q1',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(65),
      warrantyEndDate: daysFromNow(300)
    },
    {
      serialNumber: 'WAR-EXPIRED-IP16-Q1',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.WARRANTY,
      soldAt: daysAgo(425),
      warrantyEndDate: daysAgo(60)
    },
    {
      serialNumber: 'WAR-PAID-MBP-Q1',
      productId: pMap['macbook-pro-16-m3-max']._id,
      productSkuId: p1Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.WARRANTY,
      soldAt: daysAgo(395),
      warrantyEndDate: daysAgo(30)
    },
    {
      serialNumber: 'WAR-REJECT-IP16-Q1',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.WARRANTY,
      soldAt: daysAgo(455),
      warrantyEndDate: daysAgo(90)
    }
  ]);

  await Complaint.create({
    complaintCode: 'CMP-Q1-WAR-ONLINE-01',
    branchId: branchQ1._id,
    customerId: customerUser._id,
    requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
    serialNumber: 'WAR-ONLINE-IP16-Q1',
    customerInfo: {
      fullName: customerUser.fullName,
      phone: customerUser.phone
    },
    severity: COMPLAINT_SEVERITY.NORMAL,
    status: COMPLAINT_STATUS.OPEN,
    description: 'Màn hình thỉnh thoảng bị nhấp nháy nhẹ ở độ sáng thấp, đặt lịch mang máy ra CN Quận 1 kiểm tra',
    reportedBy: {
      userId: customerUser._id,
      fullName: customerUser.fullName
    }
  });

  await WarrantyTicket.create([
    {
      ticketCode: 'RMA-Q1-EXPIRED-01',
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      serialNumber: 'WAR-EXPIRED-IP16-Q1',
      productId: pMap['iphone-16-pro-max']._id,
      customerInfo: {
        fullName: 'Phạm Minh Tuấn',
        phone: '0909123456',
        address: 'Quận 1, TP.HCM'
      },
      issueDescription: 'Pin tụt nhanh dưới 75%, máy hết hạn bảo hành chính hãng',
      appearanceCondition: 'Viền trầy nhẹ, còn nguyên tem ốc',
      accessories: ['Thân máy'],
      status: WARRANTY_STATUS.RECEIVED,
      estimatedReturnDate: getVnDateStr(3)
    },
    {
      ticketCode: 'RMA-Q1-READY-01',
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      serialNumber: 'WAR-PAID-MBP-Q1',
      productId: pMap['macbook-pro-16-m3-max']._id,
      customerInfo: {
        fullName: 'Nguyễn Bảo Ngọc',
        phone: '0918223344',
        address: 'Quận Bình Thạnh, TP.HCM'
      },
      issueDescription: 'Sọc màn hình do va đập ngoài bảo hành',
      appearanceCondition: 'Cấn nhẹ góc màn hình bên trái',
      accessories: ['Thân máy MacBook', 'Túi chống sốc'],
      diagnosis: {
        serviceCenterName: 'TTBH Apple Care HCM',
        technicianNotes: 'Lỗi sọc màn hình do va đập ngoài bảo hành',
        diagnosedAt: daysAgo(2),
        diagnosedBy: managerQ1User._id
      },
      quotation: {
        isUnderWarranty: false,
        partsDescription: 'Cụm màn hình Liquid Retina',
        partsCost: 1200000,
        laborCost: 300000,
        totalCost: 1500000
      },
      customerApproval: {
        status: 'APPROVED',
        approvedVia: 'ONLINE',
        note: 'Khách hàng đồng ý báo giá thay màn hình',
        decidedAt: daysAgo(1)
      },
      resolution: {
        repairNotes: 'Đã thay màn hình chính hãng, test TrueTone & cảm biến OK',
        partsReplaced: ['Màn hình Liquid Retina'],
        repairedBy: managerQ1User._id,
        completedAt: daysAgo(0)
      },
      status: WARRANTY_STATUS.READY_FOR_PICKUP,
      estimatedReturnDate: getVnDateStr(0)
    },
    {
      ticketCode: 'RMA-Q1-REJECT-01',
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      serialNumber: 'WAR-REJECT-IP16-Q1',
      productId: pMap['iphone-16-pro-max']._id,
      customerInfo: {
        fullName: 'Trần Quốc Huy',
        phone: '0933445566',
        address: 'Quận 7, TP.HCM'
      },
      issueDescription: 'Sập nguồn đột ngột khi mở camera',
      appearanceCondition: 'Khay SIM có dấu hiệu ẩm nhẹ',
      accessories: ['Thân máy'],
      diagnosis: {
        serviceCenterName: 'Phòng Kỹ thuật Chi nhánh Q1',
        technicianNotes: 'Hỏng IC nguồn do vào nước',
        diagnosedAt: daysAgo(1),
        diagnosedBy: managerQ1User._id
      },
      quotation: {
        isUnderWarranty: false,
        partsDescription: 'Pin & IC nguồn',
        partsCost: 900000,
        laborCost: 300000,
        totalCost: 1200000
      },
      customerApproval: {
        status: 'REJECTED',
        approvedVia: 'PHONE',
        note: 'Khách thấy phí cao, xin nhận lại máy nguyên trạng',
        decidedAt: daysAgo(0)
      },
      status: WARRANTY_STATUS.REPAIR_REJECTED,
      estimatedReturnDate: getVnDateStr(1)
    },
    {
      ticketCode: 'RMA-Q1-DIAG-01',
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      serialNumber: 'WAR-DIAG-MON-Q1',
      productId: monitorProd ? monitorProd._id : pMap['iphone-16-pro-max']._id,
      customerInfo: {
        fullName: 'Đỗ Hoàng Nam',
        phone: '0977889900',
        address: 'Quận Phú Nhuận, TP.HCM'
      },
      issueDescription: 'Màn hình chớp tắt cổng USB-C khi xuất hình 2K 120Hz',
      appearanceCondition: 'Mặt lưng và chân đế đẹp, không trầy xước',
      powerStatus: 'Chập chờn / Lúc được lúc không',
      sealStatus: 'Tem nguyên vẹn, không dấu hiệu ẩm/nước',
      accessories: ['Thân màn hình', 'Dây nguồn', 'Cáp USB-C zin'],
      diagnosis: {
        serviceCenterName: 'TTBH Dell Việt Nam',
        sentToTechAt: daysAgo(1),
        sentBy: staffQ1User._id
      },
      status: WARRANTY_STATUS.DIAGNOSING,
      estimatedReturnDate: getVnDateStr(4)
    }
  ]);

  // ----------------------------------------------------
  // 4. Nghiệp vụ Quản lý Chi nhánh (TransferRequest, RMA, Complaints, Roster; Stocktake tạo ở cuối sau khi đủ Serial/Tồn kho)
  // ----------------------------------------------------
  await TransferRequest.create([
    {
      requestCode: 'REQ-TDUC-HQ-001',
      requestingBranchId: branchTDuc._id,
      sourceBranchId: branchHQ._id,
      requestedBy: { userId: staffTDucUser._id, fullName: staffTDucUser.fullName },
      items: [
        {
          productId: pMap['macbook-pro-16-m3-max']._id,
          productSkuId: p1Sku1Id,
          sku: mbpSku.sku,
          productName: pMap['macbook-pro-16-m3-max'].name,
          quantity: 2
        }
      ],
      reason: 'Khách doanh nghiệp Thủ Đức đặt cọc 2 máy MacBook M3 Max',
      status: TRANSFER_REQUEST_STATUS.PENDING
    },
    {
      requestCode: 'REQ-TDUC-Q1-002',
      requestingBranchId: branchTDuc._id,
      sourceBranchId: branchQ1._id,
      requestedBy: { userId: staffTDucUser._id, fullName: staffTDucUser.fullName },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          quantity: 1
        },
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          sku: g502Sku.sku,
          productName: pMap['chuot-logitech-g502-hero'].name,
          quantity: 2
        }
      ],
      reason: 'Thủ Đức hết iPhone 16 Pro Max & Chuột G502, xin Q1 hỗ trợ gấp (Test duyệt 1 chạm)',
      status: TRANSFER_REQUEST_STATUS.PENDING
    },
    {
      requestCode: 'REQ-Q1-HQ-003',
      requestingBranchId: branchQ1._id,
      sourceBranchId: branchHQ._id,
      requestedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName },
      items: [
        {
          productId: pMap['macbook-pro-16-m3-max']._id,
          productSkuId: p1Sku1Id,
          sku: mbpSku.sku,
          productName: pMap['macbook-pro-16-m3-max'].name,
          quantity: 2
        }
      ],
      reason: 'Bổ sung trưng bày MacBook Pro 16 M3 Max tại Flagship Q1 (Test Hủy yêu cầu)',
      status: TRANSFER_REQUEST_STATUS.PENDING
    }
  ]);

  await RmaOutbound.create({
    rmaCode: 'RMA-Q1-261110-01',
    branchId: branchQ1._id,
    createdBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName },
    destinationType: 'BRAND_SERVICE',
    destinationName: 'TTBH Apple Care Việt Nam - Q1',
    trackingNumber: 'APPLE-RMA-9981',
    reason: 'Xuất bảo hành hãng lỗi màn hình sọc xanh',
    items: [
      {
        serialNumber: 'DEF-IP16-Q1-001',
        productId: pMap['iphone-16-pro-max']._id,
        productSkuId: p6Sku1Id,
        sku: ip16Sku.sku,
        productName: pMap['iphone-16-pro-max'].name
      }
    ]
  });

  await Complaint.create([
    {
      complaintCode: 'CMP-Q1-OPEN-001',
      branchId: branchQ1._id,
      orderId: recentOrders[0]._id,
      orderCode: recentOrders[0].orderCode,
      warrantyTicketId: activeWarranty._id,
      customerInfo: { fullName: 'Lê Hoàng Anh', phone: '0908112233' },
      severity: COMPLAINT_SEVERITY.HIGH,
      status: COMPLAINT_STATUS.OPEN,
      description: 'Khách phản ánh chờ bảo hành MacBook lâu hơn cam kết ban đầu',
      reportedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName }
    },
    {
      complaintCode: 'CMP-Q1-DONE-002',
      branchId: branchQ1._id,
      orderId: posOrder._id,
      orderCode: posOrder.orderCode,
      customerInfo: { fullName: 'Trần Văn Khang', phone: '0912345678' },
      severity: COMPLAINT_SEVERITY.NORMAL,
      status: COMPLAINT_STATUS.RESOLVED,
      description: 'Khách hỏi lại chính sách vệ sinh laptop miễn phí định kỳ',
      reportedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName },
      assignedManagerId: managerQ1User._id,
      resolutionNote: 'Quản lý Q1 đã gọi điện giải thích và tặng lượt vệ sinh máy miễn phí',
      compensationNote: 'Miễn phí vệ sinh + tra keo tản nhiệt 1 lần',
      resolvedAt: daysAgo(1)
    },
    {
      complaintCode: 'CMP-Q1-CRIT-SLA',
      branchId: branchQ1._id,
      orderId: posOrder._id,
      orderCode: posOrder.orderCode,
      serialNumber: 'ROG-SOLD-EXPIRED',
      requestType: COMPLAINT_REQUEST_TYPES.SERVICE_COMPLAINT,
      customerInfo: { fullName: 'Trần Minh Quang (Trễ SLA)', phone: '0909555666' },
      severity: COMPLAINT_SEVERITY.CRITICAL,
      status: COMPLAINT_STATUS.OPEN,
      description: 'Khách phản ánh máy bị tắt nguồn đột ngột ngay sau khi nhận từ quầy, yêu cầu Quản lý gọi lại gấp',
      reportedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName },
      createdAt: new Date(now.getTime() - 8 * 60 * 60 * 1000)
    },
    {
      complaintCode: 'CMP-Q1-INV-003',
      branchId: branchQ1._id,
      orderId: recentOrders[0]._id,
      orderCode: recentOrders[0].orderCode,
      requestType: COMPLAINT_REQUEST_TYPES.RETURN_REQUEST,
      customerInfo: { fullName: 'Lê Thảo Vy', phone: '0909333444' },
      severity: COMPLAINT_SEVERITY.HIGH,
      status: COMPLAINT_STATUS.INVESTIGATING,
      description: 'Khách yêu cầu đổi sang bản dung lượng cao hơn sau 2 ngày sử dụng',
      reportedBy: { userId: staff2Q1User._id, fullName: staff2Q1User.fullName },
      assignedManagerId: managerQ1User._id,
      resolutionNote: 'Đang kiểm tra tình trạng ngoại quan và đối chiếu chính sách thu cũ đổi mới',
      createdAt: new Date(now.getTime() - 5 * 60 * 60 * 1000)
    }
  ]);

  const yesterdayStr = getVnDateStr(-1);
  const todayStr = getVnDateStr(0);
  const tomorrowStr = getVnDateStr(1);
  const dayPlus2Str = getVnDateStr(2);
  const dayPlus3Str = getVnDateStr(3);

  await WorkSchedule.create([
    {
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      dateStr: yesterdayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.LATE,
      actualCheckInAt: daysAgo(1),
      actualCheckOutAt: new Date(daysAgo(1).getTime() + 6 * 60 * 60 * 1000),
      checkInMeta: { lat: 10.7726, lng: 106.6918, distanceMeters: 15, ip: '127.0.0.1' },
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      dateStr: yesterdayStr,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.COMPLETED,
      actualCheckInAt: daysAgo(1),
      actualCheckOutAt: new Date(daysAgo(1).getTime() + 8 * 60 * 60 * 1000),
      checkInMeta: { lat: 10.7725, lng: 106.6917, distanceMeters: 8, ip: '127.0.0.1' },
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.CHECKED_IN,
      actualCheckInAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      checkInMeta: { lat: 10.7725, lng: 106.6917, distanceMeters: 12, ip: '127.0.0.1' },
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      dateStr: tomorrowStr,
      shiftType: SHIFT_TYPES.SPLIT,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id,
      swapRequest: {
        status: SWAP_STATUS.PENDING,
        requestedNote: 'Xin đổi ca gãy ngày mai cho Nguyễn Bảo do bận việc gia đình',
        targetStaffId: staff2Q1User._id
      }
    },
    {
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      dateStr: dayPlus2Str,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      dateStr: dayPlus2Str,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      dateStr: dayPlus3Str,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      dateStr: dayPlus3Str,
      shiftType: SHIFT_TYPES.CUSTOM,
      customStartTime: '17:00',
      customEndTime: '21:00',
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      dateStr: yesterdayStr,
      shiftType: SHIFT_TYPES.CUSTOM,
      customStartTime: '09:00',
      customEndTime: '13:00',
      attendanceStatus: ATTENDANCE_STATUS.ABSENT,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchTDuc._id,
      staffId: staffTDucUser._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    },
    {
      branchId: branchTDuc._id,
      staffId: staffTDucUser._id,
      dateStr: tomorrowStr,
      shiftType: SHIFT_TYPES.SPLIT,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: managerQ1User._id
    }
  ]);

  // ----------------------------------------------------
  // 5. HQ Procurement (Vendors & Purchase Orders) + Finance (Expenses, Executive Approval, Commissions)
  // ----------------------------------------------------
  const [vendorFpt, vendorApple] = await Vendor.create([
    {
      vendorCode: 'NPP-SYNNEX-FPT',
      name: 'Công ty Phân Phối Synnex FPT',
      taxCode: '0102938475',
      contactName: 'Anh Nam Kinh Doanh',
      phone: '02873008888',
      email: 'b2b@synnexfpt.com',
      address: 'Khu Công Nghệ Cao, TP. Thủ Đức, TP.HCM',
      paymentTermDays: 30,
      totalPurchased: 250000000,
      totalPaid: 150000000,
      outstandingDebt: 100000000,
      isActive: true
    },
    {
      vendorCode: 'NPP-APPLE-VN',
      name: 'Apple Authorized Distributor Vietnam',
      taxCode: '0309988776',
      contactName: 'Chị Hương Key Account',
      phone: '02838239999',
      email: 'orders@apple-dist.vn',
      address: 'Quận 1, TP.HCM',
      paymentTermDays: 45,
      totalPurchased: 0,
      totalPaid: 0,
      outstandingDebt: 0,
      isActive: true
    }
  ]);

  await PurchaseOrder.create([
    {
      poCode: 'PO-20261105-001',
      vendorId: vendorFpt._id,
      warehouseBranchId: branchHQ._id,
      status: PO_STATUS.RECEIVED,
      paymentStatus: PO_PAYMENT_STATUS.PARTIAL,
      totalAmount: 250000000,
      paidAmount: 150000000,
      notes: 'Nhập lô iPhone 16 Pro Max đợt đầu tháng',
      createdBy: { userId: adminUser._id, fullName: adminUser.fullName },
      receivedBy: { userId: adminUser._id, fullName: adminUser.fullName },
      receivedAt: daysAgo(5),
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          isSerialManaged: true,
          orderedQty: 10,
          receivedQty: 10,
          unitCost: 25000000,
          subtotal: 250000000,
          serials: []
        }
      ],
      payments: [
        {
          amount: 150000000,
          note: 'Thanh toán đợt 1 (60%)',
          paidAt: daysAgo(3),
          paidById: adminUser._id,
          paidByName: adminUser.fullName
        }
      ]
    },
    {
      poCode: 'PO-20261111-002',
      vendorId: vendorApple._id,
      warehouseBranchId: branchHQ._id,
      status: PO_STATUS.ORDERED,
      paymentStatus: PO_PAYMENT_STATUS.UNPAID,
      totalAmount: 3 * 67000000,
      paidAmount: 0,
      notes: 'Đơn đặt bổ sung MacBook Pro 16 M3 Max về Kho HQ (sẵn sàng bấm Nhận hàng)',
      createdBy: { userId: adminUser._id, fullName: adminUser.fullName },
      items: [
        {
          productId: pMap['macbook-pro-16-m3-max']._id,
          productSkuId: p1Sku1Id,
          sku: mbpSku.sku,
          productName: pMap['macbook-pro-16-m3-max'].name,
          isSerialManaged: true,
          orderedQty: 3,
          receivedQty: 0,
          unitCost: 67000000,
          subtotal: 3 * 67000000,
          serials: []
        }
      ]
    }
  ]);

  const [, , pendingTdExpense] = await BranchExpense.create([
    {
      expenseCode: 'EXP-Q1-RENT-01',
      branchId: branchQ1._id,
      monthKey,
      category: EXPENSE_CATEGORIES.RENT,
      amount: 22000000,
      description: 'Thuê mặt bằng Flagship Q1 tháng hiện tại',
      status: EXPENSE_STATUS.APPROVED,
      createdBy: { userId: adminUser._id, fullName: adminUser.fullName, role: adminUser.role },
      reviewedBy: { userId: adminUser._id, fullName: adminUser.fullName },
      reviewedAt: daysAgo(2)
    },
    {
      expenseCode: 'EXP-Q1-UTIL-02',
      branchId: branchQ1._id,
      monthKey,
      category: EXPENSE_CATEGORIES.UTILITIES,
      amount: 3500000,
      description: 'Tiền điện, điều hòa & internet cáp quang Q1',
      status: EXPENSE_STATUS.APPROVED,
      createdBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName, role: managerQ1User.role },
      reviewedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName },
      reviewedAt: daysAgo(1)
    },
    {
      expenseCode: 'EXP-TD-RENT-03',
      branchId: branchTDuc._id,
      monthKey,
      category: EXPENSE_CATEGORIES.RENT,
      amount: 15000000,
      description: 'Đề xuất thanh toán thuê mặt bằng Thủ Đức tháng hiện tại (>= 5tr chờ CEO duyệt)',
      status: EXPENSE_STATUS.PENDING_EXECUTIVE,
      createdBy: { userId: staffTDucUser._id, fullName: staffTDucUser.fullName, role: 'BRANCH_MANAGER' }
    }
  ]);

  await ApprovalRequest.create([
    {
      requestCode: 'APR-BM-Q1-001',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.LARGE_CASH_OUT,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'PosShift',
      targetId: activeShiftQ1._id,
      targetCode: activeShiftQ1.shiftCode,
      estimatedAmount: 1800000,
      reason: 'Chi tiền mặt gấp mua thêm tủ kính trưng bày phụ kiện quầy Q1',
      payload: { category: 'Trang thiết bị quầy', amount: 1800000 }
    },
    {
      requestCode: 'APR-HQ-EXEC-001',
      branchId: branchTDuc._id,
      type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
      approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: staffTDucUser._id, fullName: 'Võ Minh Trưởng Shop Thủ Đức', role: 'BRANCH_MANAGER' },
      targetModel: 'BranchExpense',
      targetId: pendingTdExpense._id,
      targetCode: pendingTdExpense.expenseCode,
      estimatedAmount: 15000000,
      reason: pendingTdExpense.description,
      payload: { category: EXPENSE_CATEGORIES.RENT, monthKey, amount: 15000000 }
    }
  ]);

  await CommissionRule.create([
    {
      name: 'Hoa hồng mặc định bán máy toàn chuỗi',
      categoryId: null,
      ruleType: COMMISSION_RULE_TYPES.FIXED_PER_UNIT,
      value: 150000,
      isActive: true,
      updatedBy: { userId: adminUser._id, fullName: adminUser.fullName }
    },
    {
      name: 'Hoa hồng Phụ kiện & Gaming Gear 10%',
      categoryId: catGamingGear._id,
      ruleType: COMMISSION_RULE_TYPES.PERCENT_OF_REVENUE,
      value: 10,
      isActive: true,
      updatedBy: { userId: adminUser._id, fullName: adminUser.fullName }
    }
  ]);

  await AuditLog.create([
    {
      actor: {
        userId: adminUser._id,
        fullName: adminUser.fullName,
        email: adminUser.email,
        role: adminUser.role,
        branchId: null,
        branchCode: 'BR-HQ'
      },
      action: AUDIT_ACTIONS.PO_RECEIVE,
      severity: AUDIT_SEVERITY.INFO,
      target: {
        model: 'PurchaseOrder',
        code: 'PO-20261105-001',
        name: 'Nhận kho PO-20261105-001'
      },
      changes: {
        after: { status: PO_STATUS.RECEIVED, totalAmount: 250000000 }
      },
      context: { ipAddress: '127.0.0.1', notes: 'Nhập lô 10 iPhone 16 Pro Max từ Synnex FPT vào Kho HQ' },
      timestamp: daysAgo(5)
    },
    {
      actor: {
        userId: adminUser._id,
        fullName: adminUser.fullName,
        email: adminUser.email,
        role: adminUser.role,
        branchId: null,
        branchCode: 'BR-HQ'
      },
      action: AUDIT_ACTIONS.COMMISSION_RULE_CHANGE,
      severity: AUDIT_SEVERITY.WARNING,
      target: {
        model: 'CommissionRule',
        code: 'COMM-GLOBAL',
        name: 'Hoa hồng mặc định 150k/máy & Phụ kiện 10%'
      },
      changes: { after: { fixedPerUnit: 150000, accessoriesPct: 10 } },
      context: { ipAddress: '127.0.0.1', notes: 'Thiết lập chính sách hoa hồng toàn chuỗi' },
      timestamp: daysAgo(2)
    }
  ]);

  // ----------------------------------------------------
  // 6. Customer Omnichannel (Gói 1-4): POS Phone Sync + Hybrid Cart + Reviews + Support Requests
  // ----------------------------------------------------
  const [posOmniOrder, b2cCusDoneOrder] = await Order.create([
    {
      orderCode: 'ORD-POS-CUS-OMNI',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerId: null,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: '+84909000005',
        address: 'Mua trực tiếp tại Showroom Quận 1'
      },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-OMNI-POS-001']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(3),
      createdAt: daysAgo(3)
    },
    {
      orderCode: 'ORD-B2C-CUS-DONE',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: '45 Võ Văn Ngân, TP. Thủ Đức, TP.HCM'
      },
      items: [
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 1,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice,
          serialsAssigned: []
        }
      ],
      totalAmount: g502Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(3)
    }
  ]);

  await Serial.create({
    serialNumber: 'IP16PM-OMNI-POS-001',
    productId: pMap['iphone-16-pro-max']._id,
    productSkuId: p6Sku1Id,
    branchId: branchQ1._id,
    orderId: posOmniOrder._id,
    status: SERIAL_STATUS.SOLD,
    soldAt: daysAgo(1)
  });

  // Giỏ hàng đồng bộ sẵn trên DB cho customer@gmail.com (Hybrid Cart Gói 1)
  await Cart.create({
    customerId: customerUser._id,
    selectedBranchId: branchQ1._id,
    items: [
      {
        productId: pMap['chuot-logitech-g502-hero']._id,
        productSkuId: p21Sku1Id,
        quantity: 1
      }
    ]
  });

  // Đánh giá 5 sao mẫu nối thẳng KPI nhân sự Q1 (Gói 3)
  await OrderReview.create([
    {
      orderId: b2cCusDoneOrder._id,
      orderCode: b2cCusDoneOrder.orderCode,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerId: customerUser._id,
      rating: 5,
      tags: ['Tư vấn nhiệt tình', 'Thanh toán nhanh gọn'],
      comment: 'Chuột Logitech nhận nhanh tại quầy, bạn nhân viên hỗ trợ rất chu đáo!'
    },
    {
      orderId: posOrder._id,
      orderCode: posOrder.orderCode,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerId: customerUser._id,
      rating: 5,
      tags: ['Máy nguyên seal', 'Tư vấn nhiệt tình'],
      comment: 'Mua máy trực tiếp tại quầy Q1 trải nghiệm rất hài lòng.'
    }
  ]);

  // Yêu cầu Bảo hành / Đổi trả tự phục vụ từ Khách hàng (Gói 4)
  await Complaint.create([
    {
      complaintCode: 'CMP-CUS-WAR-001',
      branchId: branchQ1._id,
      orderId: posOmniOrder._id,
      orderCode: posOmniOrder.orderCode,
      customerId: customerUser._id,
      requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
      serialNumber: 'IP16PM-OMNI-POS-001',
      customerInfo: { fullName: customerUser.fullName, phone: customerUser.phone },
      severity: COMPLAINT_SEVERITY.NORMAL,
      status: COMPLAINT_STATUS.RESOLVED,
      description: 'Cổng sạc Type-C đôi lúc nhận cáp chậm, nhờ kỹ thuật kiểm tra vệ sinh chân sạc',
      reportedBy: { userId: customerUser._id, fullName: customerUser.fullName },
      assignedManagerId: managerQ1User._id,
      resolutionNote: 'Kỹ thuật Q1 đã vệ sinh chân sạc Type-C và kiểm tra dòng sạc đạt chuẩn 27W',
      compensationNote: 'Tặng cường lực chính hãng & miễn phí kiểm tra định kỳ',
      resolvedAt: daysAgo(0)
    },
    {
      complaintCode: 'CMP-CUS-RET-002',
      branchId: branchQ1._id,
      orderId: b2cCusDoneOrder._id,
      orderCode: b2cCusDoneOrder.orderCode,
      customerId: customerUser._id,
      requestType: COMPLAINT_REQUEST_TYPES.RETURN_REQUEST,
      serialNumber: '',
      customerInfo: { fullName: customerUser.fullName, phone: customerUser.phone },
      severity: COMPLAINT_SEVERITY.HIGH,
      status: COMPLAINT_STATUS.OPEN,
      description: 'Nút cuộn chuột hơi rít sau 2 ngày sử dụng, muốn đổi sang sản phẩm mới cùng mẫu',
      reportedBy: { userId: customerUser._id, fullName: customerUser.fullName }
    }
  ]);

  // ----------------------------------------------------
  // 6. Dữ liệu bổ sung chuyên sâu để test toàn bộ luồng Thu ngân (STAFF)
  // ----------------------------------------------------
  const thirtyMinsAgo = new Date(now.getTime() - 30 * 60 * 1000);
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const fortyFiveMinsAgo = new Date(now.getTime() - 45 * 60 * 1000);
  const twentyMinsAgo = new Date(now.getTime() - 20 * 60 * 1000);

  // Serial dự phòng IN_STOCK + 1 Serial SOLD + 1 Serial RESERVED (Click & Collect) tại BR-Q1
  await Serial.create([
    {
      serialNumber: 'IP16PM-Q1-TEST-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK
    },
    {
      serialNumber: 'IP16PM-Q1-TEST-02',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK
    },
    {
      serialNumber: 'IP16PM-Q1-TEST-03',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK
    },
    {
      serialNumber: 'IP16PM-Q1-SOLD-QR01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: fortyFiveMinsAgo,
      warrantyEndDate: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000)
    },
    {
      serialNumber: 'IP16PM-Q1-CC-RESV01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.RESERVED
    }
  ]);

  // Đảm bảo tồn kho G502 & IP16PM tại Q1 đủ lớn để thu ngân test thêm/đổi sản phẩm
  await BranchInventory.updateOne(
    { branchId: branchQ1._id, productSkuId: p6Sku1Id },
    { $inc: { quantity: 3 } }
  );

  // Đơn hàng trong ca activeShiftQ1 (Tiền mặt + VietQR + VNPAY) + Đơn Click & Collect PAID có Serial RESERVED + Đơn trả 1 phần
  const [shiftCashOrder, shiftQrOrder, shiftVnpayOrder, ccPaidSerialOrder, partialReturnOrder] = await Order.create([
    {
      orderCode: 'ORD-POS-Q1-SHIFT-CASH',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Nguyễn Văn Minh (Test Đổi/Trả <= 5tr)', phone: '0912345111', address: 'Quầy Q1' },
      items: [
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 2,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice * 2,
          serialsAssigned: []
        }
      ],
      totalAmount: g502Sku.salePrice * 2,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: oneHourAgo,
      createdAt: oneHourAgo
    },
    {
      orderCode: 'ORD-POS-Q1-SHIFT-QR',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Trần Thị Lan (Test Hoàn > 5tr & VietQR)', phone: '0912345222', address: 'Quầy Q1' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-Q1-SOLD-QR01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: fortyFiveMinsAgo,
      createdAt: fortyFiveMinsAgo
    },
    {
      orderCode: 'ORD-POS-Q1-SHIFT-VNPAY',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Lê Hoàng Nam (VNPAY trong ca)', phone: '0912345333', address: 'Quầy Q1' },
      items: [
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 1,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice,
          serialsAssigned: []
        }
      ],
      totalAmount: g502Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: twentyMinsAgo,
      createdAt: twentyMinsAgo
    },
    {
      orderCode: 'ORD-B2C-Q1-CC-PAID-SR',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
      branchId: branchQ1._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: 'Phạm Quốc Bảo (C&C Đã Trả Online + Có Serial)',
        phone: '0908222333',
        address: 'Nhận tại cửa hàng Quận 1'
      },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-Q1-CC-RESV01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.READY_FOR_PICKUP
    },
    {
      orderCode: 'ORD-POS-Q1-PARTIAL-RET',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Đỗ Hải Yến (Đã trả 1/2)', phone: '0912345444', address: 'Quầy Q1' },
      items: [
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 2,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice * 2,
          returnedQuantity: 1,
          serialsAssigned: []
        }
      ],
      totalAmount: g502Sku.salePrice * 2,
      refundedAmount: g502Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PARTIALLY_RETURNED,
      completedAt: daysAgo(2),
      createdAt: daysAgo(2),
      returnHistory: [
        {
          returnCode: 'RTN-SEED-Q1-001',
          returnedAt: daysAgo(1),
          processedById: staffQ1User._id,
          processedByName: staffQ1User.fullName,
          refundMethod: 'CASH',
          refundAmount: g502Sku.salePrice,
          reason: 'Khách mua dư 1 chuột, trả lại 1 cái',
          items: [
            {
              productSkuId: p21Sku1Id,
              sku: g502Sku.sku,
              productName: pMap['chuot-logitech-g502-hero'].name,
              quantity: 1,
              unitPrice: g502Sku.salePrice,
              subtotalRefund: g502Sku.salePrice,
              condition: 'GOOD',
              serialsReturned: []
            }
          ]
        }
      ]
    }
  ]);

  // Gắn orderId cho Serial SOLD & RESERVED vừa tạo
  await Serial.updateOne({ serialNumber: 'IP16PM-Q1-SOLD-QR01' }, { $set: { orderId: shiftQrOrder._id } });
  await Serial.updateOne({ serialNumber: 'IP16PM-Q1-CC-RESV01' }, { $set: { orderId: ccPaidSerialOrder._id } });

  // Bổ sung đầy đủ các trạng thái đơn hàng Q1 để Quản lý chi nhánh test lọc, hủy đơn, giao hàng, hoàn trả & SLA
  const threeHoursAgo = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const readyShipSerial = await Serial.create({
    serialNumber: 'IP16PM-Q1-SHIP-RESV02',
    productId: pMap['iphone-16-pro-max']._id,
    productSkuId: p6Sku1Id,
    branchId: branchQ1._id,
    status: SERIAL_STATUS.RESERVED,
    warrantyMonths: 12
  });

  const [b2cPendingSlaOrder, b2cProcessingNoSerialOrder, b2cReadyShipOrder, ccCancelledOrder, posReturnedOrder] =
    await Order.create([
      {
        orderCode: 'ORD-B2C-Q1-PENDING-SLA',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
        branchId: branchQ1._id,
        customerId: customerUser._id,
        customerInfo: { fullName: 'Võ Minh Tuấn (Chờ xử lý - Quá SLA)', phone: '0908111222', address: 'Quận 1, TP.HCM' },
        shippingAddress: { fullName: 'Võ Minh Tuấn (Chờ xử lý - Quá SLA)', phone: '0908111222', address: '120 Pasteur, Quận 1, TP.HCM' },
        items: [
          {
            productId: pMap['iphone-16-pro-max']._id,
            productSkuId: p6Sku1Id,
            productName: pMap['iphone-16-pro-max'].name,
            sku: ip16Sku.sku,
            quantity: 1,
            unitPrice: ip16Sku.salePrice,
            costPrice: ip16Sku.costPrice,
            subtotal: ip16Sku.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: ip16Sku.salePrice,
        paymentMethod: PAYMENT_METHODS.VNPAY,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.PENDING,
        createdAt: threeHoursAgo
      },
      {
        orderCode: 'ORD-B2C-Q1-PROC-NOSR',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
        branchId: branchQ1._id,
        staffId: staff2Q1User._id,
        customerId: customerUser._id,
        customerInfo: { fullName: 'Ngô Thanh Hà (Đang đóng gói - Thiếu Serial)', phone: '0908333444', address: 'Quận 3, TP.HCM' },
        shippingAddress: { fullName: 'Ngô Thanh Hà (Đang đóng gói - Thiếu Serial)', phone: '0908333444', address: '45 Võ Văn Tần, Quận 3, TP.HCM' },
        items: [
          {
            productId: pMap['iphone-16-pro-max']._id,
            productSkuId: p6Sku1Id,
            productName: pMap['iphone-16-pro-max'].name,
            sku: ip16Sku.sku,
            quantity: 1,
            unitPrice: ip16Sku.salePrice,
            costPrice: ip16Sku.costPrice,
            subtotal: ip16Sku.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: ip16Sku.salePrice,
        paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.PROCESSING,
        createdAt: fortyFiveMinsAgo
      },
      {
        orderCode: 'ORD-B2C-Q1-READY-SHIP',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
        branchId: branchQ1._id,
        staffId: staff2Q1User._id,
        customerId: customerUser._id,
        customerInfo: { fullName: 'Bùi Anh Khoa (Sẵn sàng giao Shipper)', phone: '0908555666', address: 'Quận 1, TP.HCM' },
        shippingAddress: { fullName: 'Bùi Anh Khoa (Sẵn sàng giao Shipper)', phone: '0908555666', address: '88 Đồng Khởi, Quận 1, TP.HCM' },
        items: [
          {
            productId: pMap['iphone-16-pro-max']._id,
            productSkuId: p6Sku1Id,
            productName: pMap['iphone-16-pro-max'].name,
            sku: ip16Sku.sku,
            quantity: 1,
            unitPrice: ip16Sku.salePrice,
            costPrice: ip16Sku.costPrice,
            subtotal: ip16Sku.salePrice,
            serialsAssigned: [readyShipSerial.serialNumber]
          }
        ],
        totalAmount: ip16Sku.salePrice,
        paymentMethod: PAYMENT_METHODS.VNPAY,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.READY_FOR_SHIPPING,
        createdAt: oneHourAgo
      },
      {
        orderCode: 'ORD-CC-Q1-CANCELLED',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchQ1._id,
        staffId: managerQ1User._id,
        customerId: customerUser._id,
        customerInfo: { fullName: 'Đặng Hữu Phước (Đã hủy giữ hàng)', phone: '0908777888', address: 'Nhận tại cửa hàng Q1' },
        items: [
          {
            productId: pMap['chuot-logitech-g502-hero']._id,
            productSkuId: p21Sku1Id,
            productName: pMap['chuot-logitech-g502-hero'].name,
            sku: g502Sku.sku,
            quantity: 1,
            unitPrice: g502Sku.salePrice,
            costPrice: g502Sku.costPrice,
            subtotal: g502Sku.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: g502Sku.salePrice,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PENDING,
        orderStatus: ORDER_STATUS.CANCELLED,
        cancellationReason: 'Khách quá hạn giữ hàng không đến nhận (No-show)',
        cancelledBy: managerQ1User._id,
        cancelledAt: daysAgo(1),
        createdAt: daysAgo(2)
      },
      {
        orderCode: 'ORD-POS-Q1-RETURNED',
        orderType: ORDER_TYPES.POS_STORE,
        branchId: branchQ1._id,
        staffId: staff2Q1User._id,
        customerInfo: { fullName: 'Lý Thu Thảo (Đã trả hàng toàn bộ)', phone: '0908999000', address: 'Quầy Q1' },
        items: [
          {
            productId: pMap['chuot-logitech-g502-hero']._id,
            productSkuId: p21Sku1Id,
            productName: pMap['chuot-logitech-g502-hero'].name,
            sku: g502Sku.sku,
            quantity: 1,
            unitPrice: g502Sku.salePrice,
            costPrice: g502Sku.costPrice,
            subtotal: g502Sku.salePrice,
            returnedQuantity: 1,
            serialsAssigned: []
          }
        ],
        totalAmount: g502Sku.salePrice,
        refundedAmount: g502Sku.salePrice,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.REFUNDED,
        orderStatus: ORDER_STATUS.RETURNED,
        completedAt: daysAgo(3),
        createdAt: daysAgo(3)
      }
    ]);

  await Serial.updateOne({ _id: readyShipSerial._id }, { $set: { orderId: b2cReadyShipOrder._id } });
  void b2cPendingSlaOrder;
  void b2cProcessingNoSerialOrder;
  void ccCancelledOrder;
  void posReturnedOrder;

  // Tạo 2 đơn POS + 2 Serial SOLD tại Q1 để các phiếu phê duyệt PENDING (HIGH_VALUE_RETURN & VOID_POS_ORDER) có thể bấm Duyệt & Thực thi thật
  const [approvalReturnOrder, approvalVoidOrder] = await Order.create([
    {
      orderCode: 'ORD-POS-RET-Q1-99',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Nguyễn Minh Tuấn (Test Hoàn Tiền > 5tr)', phone: '0909111222', address: 'Quầy Q1' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-Q1-RET-TEST01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: twentyMinsAgo,
      createdAt: twentyMinsAgo
    },
    {
      orderCode: 'ORD-POS-VOID-Q1-99',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerInfo: { fullName: 'Lê Thảo Vy (Test Hủy Hóa Đơn POS)', phone: '0909333444', address: 'Quầy Q1' },
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-Q1-VOID-TEST01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: twentyMinsAgo,
      createdAt: twentyMinsAgo
    }
  ]);

  await Serial.insertMany([
    {
      serialNumber: 'IP16PM-Q1-RET-TEST01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      orderId: approvalReturnOrder._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: twentyMinsAgo
    },
    {
      serialNumber: 'IP16PM-Q1-VOID-TEST01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      orderId: approvalVoidOrder._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: twentyMinsAgo
    }
  ]);

  // Bộ dữ liệu Phê duyệt đặc quyền đầy đủ mọi trạng thái & cấp duyệt cho Quản lý Chi nhánh Q1
  await ApprovalRequest.create([
    {
      requestCode: 'APR-Q1-RET-PEND-01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.HIGH_VALUE_RETURN,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'Order',
      targetId: approvalReturnOrder._id,
      targetCode: approvalReturnOrder.orderCode,
      estimatedAmount: ip16Sku.salePrice,
      reason: 'Khách đổi ý muốn hoàn trả máy nguyên seal vừa mua tại quầy (chờ Quản lý duyệt)',
      payload: {
        refundMethod: 'BANK_TRANSFER',
        items: [
          {
            productSkuId: p6Sku1Id,
            sku: ip16Sku.sku,
            productName: pMap['iphone-16-pro-max'].name,
            quantity: 1,
            unitPrice: ip16Sku.salePrice,
            serials: ['IP16PM-Q1-RET-TEST01']
          }
        ]
      }
    },
    {
      requestCode: 'APR-Q1-VOID-PEND-01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.VOID_POS_ORDER,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'Order',
      targetId: approvalVoidOrder._id,
      targetCode: approvalVoidOrder.orderCode,
      estimatedAmount: ip16Sku.salePrice,
      reason: 'Thu ngân xuất nhầm mã khách hàng trên hóa đơn POS, xin hủy để xuất lại hóa đơn mới',
      payload: {
        orderCode: approvalVoidOrder.orderCode,
        totalAmount: ip16Sku.salePrice,
        paymentMethod: PAYMENT_METHODS.BANK_TRANSFER
      }
    },
    {
      requestCode: 'APR-STF-Q1-OK01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.LARGE_CASH_OUT,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.APPROVED,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'PosShift',
      targetId: activeShiftQ1._id,
      targetCode: activeShiftQ1.shiftCode,
      estimatedAmount: 1200000,
      reason: 'Chi tiền mặt mua dây cáp HDMI & túi đựng máy cho quầy Q1',
      payload: { category: 'Vật tư đóng gói', amount: 1200000 },
      reviewedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName, role: managerQ1User.role },
      reviewedAt: thirtyMinsAgo,
      reviewNote: 'Đã duyệt chi, lưu hóa đơn đỏ cuối ca',
      executionResult: {
        shiftCode: activeShiftQ1.shiftCode,
        expectedEndingBalance: activeShiftQ1.expectedEndingBalance
      }
    },
    {
      requestCode: 'APR-Q1-RET-DONE-01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.HIGH_VALUE_RETURN,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.APPROVED,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'Order',
      targetId: shiftQrOrder._id,
      targetCode: shiftQrOrder.orderCode,
      estimatedAmount: 8500000,
      reason: 'Hoàn trả sản phẩm lỗi kỹ thuật trong 7 ngày đầu (đã kiểm tra nguyên vẹn)',
      payload: {
        refundMethod: 'BANK_TRANSFER',
        items: [
          {
            productSkuId: p6Sku1Id,
            sku: ip16Sku.sku,
            productName: pMap['iphone-16-pro-max'].name,
            quantity: 1
          }
        ]
      },
      reviewedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName, role: managerQ1User.role },
      reviewedAt: thirtyMinsAgo,
      reviewNote: 'Đã xác nhận tình trạng máy và hoàn tiền chuyển khoản cho khách',
      executionResult: {
        returnCode: 'RTN-20261209-Q101',
        orderCode: shiftQrOrder.orderCode
      }
    },
    {
      requestCode: 'APR-STF-Q1-REJ02',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.VOID_POS_ORDER,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.REJECTED,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'Order',
      targetId: shiftVnpayOrder._id,
      targetCode: shiftVnpayOrder.orderCode,
      estimatedAmount: shiftVnpayOrder.totalAmount,
      reason: 'Khách báo nhầm phương thức thanh toán sau khi đã quét VNPAY',
      reviewedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName, role: managerQ1User.role },
      reviewedAt: thirtyMinsAgo,
      reviewNote: 'Tiền VNPAY đã vào hệ thống, không thể hủy ngang đơn'
    },
    {
      requestCode: 'APR-Q1-VOID-CANC-01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.VOID_POS_ORDER,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.CANCELLED,
      requestedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      targetModel: 'Order',
      targetId: shiftQrOrder._id,
      targetCode: shiftQrOrder.orderCode,
      estimatedAmount: shiftQrOrder.totalAmount,
      reason: 'Khách yêu cầu hủy hóa đơn để đổi sang thanh toán trả góp',
      reviewedBy: { userId: staffQ1User._id, fullName: staffQ1User.fullName, role: staffQ1User.role },
      reviewedAt: thirtyMinsAgo,
      reviewNote: 'Khách đồng ý giữ nguyên thanh toán QR, thu ngân tự hủy yêu cầu'
    },
    {
      requestCode: 'APR-Q1-EXEC-OPEX-01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
      approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName, role: managerQ1User.role },
      targetModel: 'BranchExpense',
      targetId: new mongoose.Types.ObjectId(),
      targetCode: 'OPEX-Q1-202612-01',
      estimatedAmount: 12500000,
      reason: 'Đề xuất chi phí tổ chức booth trải nghiệm sản phẩm mới tại Flagship Quận 1 (>= 5tr chờ HQ duyệt)',
      payload: {
        category: EXPENSE_CATEGORIES.MARKETING,
        monthKey,
        amount: 12500000
      }
    },
    {
      requestCode: 'APR-Q1-EXEC-RET-01',
      branchId: branchQ1._id,
      type: APPROVAL_TYPES.EXECUTIVE_HIGH_REFUND,
      approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
      status: APPROVAL_STATUS.APPROVED,
      requestedBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName, role: managerQ1User.role },
      targetModel: 'Order',
      targetId: shiftVnpayOrder._id,
      targetCode: shiftVnpayOrder.orderCode,
      estimatedAmount: 34990000,
      reason: 'Đề xuất hoàn tiền đơn laptop cao cấp > 20 triệu do lỗi phần cứng từ nhà sản xuất',
      payload: {
        refundMethod: 'BANK_TRANSFER',
        items: [
          {
            sku: 'ROG-G16-16GB-GRY',
            productName: 'Laptop ASUS ROG Strix G16',
            quantity: 1
          }
        ]
      },
      reviewedBy: { userId: adminUser._id, fullName: adminUser.fullName, role: adminUser.role },
      reviewedAt: thirtyMinsAgo,
      reviewNote: 'HQ đã xác nhận biên bản kỹ thuật và duyệt hoàn tiền',
      executionResult: {
        returnCode: 'RTN-HQ-20261201-01',
        orderCode: shiftVnpayOrder.orderCode
      }
    }
  ]);

  // Dữ liệu mẫu Điều chuyển kho (Multi-SKU Inbound Q1, Bulk 10-Serial Inbound, Completed có sai lệch chưa/đã xử lý, Cancelled Outbound)
  const bulkTransferSerialNumbers = Array.from(
    { length: 10 },
    (_, i) => `TRF-BULK-IP16-${String(i + 1).padStart(2, '0')}`
  );

  await Serial.insertMany([
    {
      serialNumber: 'TRF-HQ-IP16-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchHQ._id,
      status: SERIAL_STATUS.TRANSIT
    },
    {
      serialNumber: 'TRF-HQ-IP16-02',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchHQ._id,
      status: SERIAL_STATUS.TRANSIT
    },
    ...bulkTransferSerialNumbers.map((sn) => ({
      serialNumber: sn,
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchHQ._id,
      status: SERIAL_STATUS.TRANSIT
    })),
    {
      serialNumber: 'TRF-TD-IP16-DONE-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK
    },
    {
      serialNumber: 'TRF-TD-IP16-DEF-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchTDuc._id,
      status: SERIAL_STATUS.DEFECTIVE
    },
    {
      serialNumber: 'TRF-RES-IP16-OK-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK
    },
    {
      serialNumber: 'TRF-RES-IP16-DEF-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchTDuc._id,
      status: SERIAL_STATUS.DEFECTIVE
    },
    {
      serialNumber: 'TRF-Q1-IP16-CANC-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK
    }
  ]);

  await StockTransfer.create([
    {
      transferCode: 'TRF-HQ-Q1-MULTI-01',
      sourceBranchId: branchHQ._id,
      destinationBranchId: branchQ1._id,
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          quantity: 2,
          serialNumbers: ['TRF-HQ-IP16-01', 'TRF-HQ-IP16-02']
        },
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          sku: g502Sku.sku,
          productName: pMap['chuot-logitech-g502-hero'].name,
          quantity: 3,
          serialNumbers: []
        }
      ],
      carrierInfo: {
        carrierName: 'Xe tải nội bộ TechOne',
        driverName: 'Lê Văn Hùng',
        driverPhone: '0909333888',
        trackingNumber: 'TO-HQ-Q1-01'
      },
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      productName: pMap['iphone-16-pro-max'].name,
      quantity: 5,
      serialNumbers: ['TRF-HQ-IP16-01', 'TRF-HQ-IP16-02'],
      status: TRANSFER_STATUS.IN_TRANSIT,
      createdById: adminUser._id,
      notes: 'Bổ sung hàng Multi-SKU từ Tổng kho HQ về Quận 1 (Test quét nhận hàng & biên bản thiếu)'
    },
    {
      transferCode: 'TRF-TD-Q1-DONE-01',
      sourceBranchId: branchTDuc._id,
      destinationBranchId: branchQ1._id,
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          quantity: 2,
          serialNumbers: ['TRF-TD-IP16-DONE-01', 'TRF-TD-IP16-DEF-01'],
          receivedQuantity: 1,
          receivedSerials: ['TRF-TD-IP16-DONE-01'],
          discrepancyCount: 1,
          discrepancyReason: 'Thiếu 1 máy khi mở niêm phong kiện hàng'
        }
      ],
      carrierInfo: {
        carrierName: 'Giao hàng nội bộ TechOne',
        driverName: 'Trần Văn B',
        driverPhone: '0909777666'
      },
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      productName: pMap['iphone-16-pro-max'].name,
      quantity: 2,
      serialNumbers: ['TRF-TD-IP16-DONE-01', 'TRF-TD-IP16-DEF-01'],
      hasDiscrepancy: true,
      discrepancyReport: 'Thiếu 1 máy TRF-TD-IP16-DEF-01 khi mở niêm phong tại Q1',
      status: TRANSFER_STATUS.COMPLETED,
      createdById: staffTDucUser._id,
      receivedById: managerQ1User._id,
      receivedAt: daysAgo(1),
      notes: 'Chuyển hoàn máy từ Thủ Đức về Q1'
    },
    {
      transferCode: 'TRF-Q1-TD-CANCEL-01',
      sourceBranchId: branchQ1._id,
      destinationBranchId: branchTDuc._id,
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          quantity: 1,
          serialNumbers: ['TRF-Q1-IP16-CANC-01']
        }
      ],
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      productName: pMap['iphone-16-pro-max'].name,
      quantity: 1,
      serialNumbers: ['TRF-Q1-IP16-CANC-01'],
      status: TRANSFER_STATUS.CANCELLED,
      createdById: managerQ1User._id,
      cancelledById: managerQ1User._id,
      cancelledAt: daysAgo(2),
      cancelReason: 'Tạo nhầm chi nhánh nhận, đã hoàn kho về Q1',
      notes: 'Phiếu mẫu đã hủy'
    },
    {
      transferCode: 'TRF-HQ-Q1-BULK-01',
      sourceBranchId: branchHQ._id,
      destinationBranchId: branchQ1._id,
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          quantity: 10,
          serialNumbers: bulkTransferSerialNumbers
        },
        {
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          sku: g502Sku.sku,
          productName: pMap['chuot-logitech-g502-hero'].name,
          quantity: 5,
          serialNumbers: []
        }
      ],
      carrierInfo: {
        carrierName: 'Xe tải lớn TechOne Logistics',
        driverName: 'Phạm Quốc Bảo',
        driverPhone: '0909555111',
        trackingNumber: 'TO-BULK-Q1-10'
      },
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      productName: pMap['iphone-16-pro-max'].name,
      quantity: 15,
      serialNumbers: bulkTransferSerialNumbers,
      status: TRANSFER_STATUS.IN_TRANSIT,
      createdById: adminUser._id,
      notes: 'Lô hàng số lượng lớn (10 Serial + 5 Chuột) để test thu gọn Serial & kiểm đếm lưới 3 cột'
    },
    {
      transferCode: 'TRF-TD-Q1-RES-01',
      sourceBranchId: branchTDuc._id,
      destinationBranchId: branchQ1._id,
      items: [
        {
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          sku: ip16Sku.sku,
          productName: pMap['iphone-16-pro-max'].name,
          quantity: 2,
          serialNumbers: ['TRF-RES-IP16-OK-01', 'TRF-RES-IP16-DEF-01'],
          receivedQuantity: 1,
          receivedSerials: ['TRF-RES-IP16-OK-01'],
          discrepancyCount: 1,
          discrepancyReason: '1 máy bị móp hộp khi vận chuyển'
        }
      ],
      carrierInfo: {
        carrierName: 'Giao hàng nội bộ TechOne',
        driverName: 'Nguyễn Văn Tài',
        driverPhone: '0909888222'
      },
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      sku: ip16Sku.sku,
      productName: pMap['iphone-16-pro-max'].name,
      quantity: 2,
      serialNumbers: ['TRF-RES-IP16-OK-01', 'TRF-RES-IP16-DEF-01'],
      hasDiscrepancy: true,
      discrepancyReport: '1 máy TRF-RES-IP16-DEF-01 móp hộp khi nhận tại Q1',
      discrepancyResolved: true,
      discrepancyResolutionNote: 'HQ đã xác nhận thu hồi máy lỗi về kho tổng và đối soát xong',
      discrepancyResolvedById: adminUser._id,
      discrepancyResolvedAt: daysAgo(1),
      status: TRANSFER_STATUS.COMPLETED,
      createdById: staffTDucUser._id,
      receivedById: managerQ1User._id,
      receivedAt: daysAgo(2),
      notes: 'Phiếu mẫu sai lệch đã xử lý đối soát xong'
    }
  ]);

  // Tạo phiên kiểm kho mẫu STK-Q1-INPROG-01 từ dữ liệu thật 100% của Chi nhánh Q1 (Serial IN_STOCK + Hàng số lượng)
  const [realQ1Serials, realQ1QtyInventories] = await Promise.all([
    Serial.find({ branchId: branchQ1._id, status: SERIAL_STATUS.IN_STOCK })
      .populate('productId', 'name skus')
      .sort({ createdAt: -1 })
      .lean(),
    BranchInventory.find({ branchId: branchQ1._id, quantity: { $gt: 0 } })
      .populate('productId', 'name skus isSerialManaged')
      .lean()
  ]);

  const realExpectedSerials = realQ1Serials.map((sn) => {
    const prod = sn.productId;
    const skuObj = prod?.skus?.find((s) => s._id.toString() === sn.productSkuId.toString());
    return {
      serialNumber: sn.serialNumber,
      productId: prod?._id || sn.productId,
      productSkuId: sn.productSkuId,
      sku: skuObj?.sku || '',
      productName: prod?.name || 'Sản phẩm công nghệ'
    };
  });

  const realScannedSerials = realExpectedSerials.slice(0, 2).map((s) => s.serialNumber);
  const realMissingSerials = realExpectedSerials.slice(2).map((s) => s.serialNumber);

  const realQuantityItems = realQ1QtyInventories
    .filter((inv) => inv.productId && inv.productId.isSerialManaged === false)
    .map((inv, idx) => {
      const prod = inv.productId;
      const skuObj = prod?.skus?.find((s) => s._id.toString() === inv.productSkuId.toString());
      const expectedQty = Number(inv.quantity || 0);
      const countedQty = idx === 0 ? expectedQty : 0;
      return {
        productId: prod._id,
        productSkuId: inv.productSkuId,
        sku: skuObj?.sku || '',
        productName: prod.name || 'Sản phẩm số lượng',
        expectedQuantity: expectedQty,
        countedQuantity: countedQty,
        variance: countedQty - expectedQty
      };
    });

  await Stocktake.create({
    stocktakeCode: 'STK-Q1-INPROG-01',
    branchId: branchQ1._id,
    createdBy: { userId: managerQ1User._id, fullName: managerQ1User.fullName },
    status: STOCKTAKE_STATUS.IN_PROGRESS,
    note: 'Kiểm kho định kỳ toàn kho Q1 (Serial + Hàng số lượng từ dữ liệu thật)',
    expectedSerials: realExpectedSerials,
    quantityItems: realQuantityItems,
    scannedSerials: realScannedSerials,
    missingSerials: realMissingSerials,
    surplusSerials: [],
    summary: {
      expectedCount: realExpectedSerials.length,
      scannedCount: realScannedSerials.length,
      matchedCount: realScannedSerials.length,
      missingCount: realMissingSerials.length,
      surplusCount: 0,
      quantitySkuCount: realQuantityItems.length,
      quantityExpectedTotal: realQuantityItems.reduce((s, it) => s + it.expectedQuantity, 0),
      quantityCountedTotal: realQuantityItems.reduce((s, it) => s + it.countedQuantity, 0),
      quantityDiscrepancyCount: realQuantityItems.filter((it) => it.countedQuantity !== it.expectedQuantity).length
    }
  });

  // ----------------------------------------------------
  // 7. Dữ liệu bổ sung bao phủ toàn bộ luồng Khách hàng (Customer & Storefront)
  // ----------------------------------------------------
  const cusUnrevItemId = new mongoose.Types.ObjectId();
  const cusShipItemId = new mongoose.Types.ObjectId();
  const cusPartRetItem1Id = new mongoose.Types.ObjectId();
  const cusPartRetItem2Id = new mongoose.Types.ObjectId();
  const cusRetItemId = new mongoose.Types.ObjectId();

  const [cusUnrevOrder, cusShipOrder, cusPartRetOrder, cusRetOrder] = await Order.create([
    {
      orderCode: 'ORD-B2C-CUS-UNREV-01',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: '45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM'
      },
      shippingAddress: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: '45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM'
      },
      items: [
        {
          _id: cusUnrevItemId,
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-CUS-UNREVIEWED-01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED,
      completedAt: daysAgo(2),
      createdAt: daysAgo(2)
    },
    {
      orderCode: 'ORD-B2C-CUS-SHIP-01',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: '123 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1, TP.HCM'
      },
      shippingAddress: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: '123 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1, TP.HCM'
      },
      items: [
        {
          _id: cusShipItemId,
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-CUS-SHIPPING-01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.SHIPPING,
      createdAt: daysAgo(1)
    },
    {
      orderCode: 'ORD-B2C-CUS-PARTRET-01',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
      branchId: branchQ1._id,
      staffId: staffQ1User._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: '45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM'
      },
      items: [
        {
          _id: cusPartRetItem1Id,
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          serialsAssigned: ['IP16PM-CUS-PARTRET-01']
        },
        {
          _id: cusPartRetItem2Id,
          productId: pMap['chuot-logitech-g502-hero']._id,
          productSkuId: p21Sku1Id,
          productName: pMap['chuot-logitech-g502-hero'].name,
          sku: g502Sku.sku,
          quantity: 1,
          unitPrice: g502Sku.salePrice,
          costPrice: g502Sku.costPrice,
          subtotal: g502Sku.salePrice,
          returnedQuantity: 1,
          serialsAssigned: []
        }
      ],
      totalAmount: ip16Sku.salePrice + g502Sku.salePrice,
      refundedAmount: g502Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PARTIALLY_RETURNED,
      completedAt: daysAgo(4),
      createdAt: daysAgo(4)
    },
    {
      orderCode: 'ORD-B2C-CUS-RET-01',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
      branchId: branchQ1._id,
      staffId: staff2Q1User._id,
      customerId: customerUser._id,
      customerInfo: {
        fullName: customerUser.fullName,
        phone: customerUser.phone,
        address: 'Nhận tại cửa hàng Quận 1'
      },
      items: [
        {
          _id: cusRetItemId,
          productId: pMap['iphone-16-pro-max']._id,
          productSkuId: p6Sku1Id,
          productName: pMap['iphone-16-pro-max'].name,
          sku: ip16Sku.sku,
          quantity: 1,
          unitPrice: ip16Sku.salePrice,
          costPrice: ip16Sku.costPrice,
          subtotal: ip16Sku.salePrice,
          returnedQuantity: 1,
          serialsAssigned: ['IP16PM-CUS-RET-01']
        }
      ],
      totalAmount: ip16Sku.salePrice,
      refundedAmount: ip16Sku.salePrice,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.REFUNDED,
      orderStatus: ORDER_STATUS.RETURNED,
      completedAt: daysAgo(6),
      createdAt: daysAgo(6)
    }
  ]);

  await Serial.create([
    {
      serialNumber: 'IP16PM-CUS-UNREVIEWED-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      orderId: cusUnrevOrder._id,
      orderItemId: cusUnrevItemId,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(2)
    },
    {
      serialNumber: 'IP16PM-CUS-SHIPPING-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      orderId: cusShipOrder._id,
      orderItemId: cusShipItemId,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(1)
    },
    {
      serialNumber: 'IP16PM-CUS-PARTRET-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      orderId: cusPartRetOrder._id,
      orderItemId: cusPartRetItem1Id,
      status: SERIAL_STATUS.SOLD,
      soldAt: daysAgo(4)
    },
    {
      serialNumber: 'IP16PM-CUS-RET-01',
      productId: pMap['iphone-16-pro-max']._id,
      productSkuId: p6Sku1Id,
      branchId: branchQ1._id,
      orderId: cusRetOrder._id,
      orderItemId: cusRetItemId,
      status: SERIAL_STATUS.DEFECTIVE,
      soldAt: daysAgo(5)
    }
  ]);

  await OrderReview.create({
    orderId: posOmniOrder._id,
    orderCode: posOmniOrder.orderCode,
    branchId: branchQ1._id,
    staffId: staffQ1User._id,
    customerId: customerUser._id,
    rating: 4,
    tags: ['Máy nguyên seal', 'Chi nhánh sạch đẹp'],
    comment: 'iPhone 16 Pro Max nguyên seal, nhận máy nhanh tại Showroom Q1.'
  });

  void shiftCashOrder;
  void partialReturnOrder;
}
