import { WarrantyTicket, WARRANTY_STATUS } from '../../modules/warranty/warranty.model.js';
import {
  Complaint,
  COMPLAINT_REQUEST_TYPES,
  COMPLAINT_SEVERITY,
  COMPLAINT_STATUS
} from '../../modules/complaints/complaint.model.js';
import { OrderReview } from '../../modules/reviews/orderReview.model.js';
import { Cart } from '../../modules/cart/cart.model.js';
import {
  AuditLog,
  AUDIT_ACTIONS,
  AUDIT_SEVERITY
} from '../../modules/audit/auditLog.model.js';
import { ORDER_STATUS } from '../../modules/orders/order.model.js';
import { Serial, SERIAL_STATUS } from '../../modules/serials/serial.model.js';

const hoursAgo = (h) => new Date(Date.now() - h * 60 * 60 * 1000);
const daysAgo = (d) => {
  const dt = new Date();
  dt.setDate(dt.getDate() - d);
  return dt;
};

export async function seedAftersalesAndAudit({ branches, users, skuIndex, orders }) {
  console.log('🛠️ [Tầng 5] Seeding Warranty, Complaints, Reviews, Cart & Audit Logs...');

  // 1. WarrantyTickets: 4 OPEN tickets (each switches its SOLD serial to WARRANTY -> INV-07) + 1 RETURNED
  const soldSerials = await Serial.find({ status: SERIAL_STATUS.SOLD })
    .populate('productId', 'name')
    .sort({ soldAt: -1 })
    .limit(6);

  if (soldSerials.length < 5) {
    throw new Error(`Cần ít nhất 5 Serial SOLD để seed Bảo hành (hiện có ${soldSerials.length})`);
  }

  const openTicketSpecs = [
    {
      ticketCode: 'WR-Q1-2026-001',
      serialDoc: soldSerials[0],
      branch: branches.q1,
      staff: users.staffQ1,
      status: WARRANTY_STATUS.REPAIRING,
      createdAt: daysAgo(2),
      issueDescription: 'Màn hình nhấp nháy nhẹ khi bật độ sáng thấp',
      quotation: { isUnderWarranty: true, partsCost: 0, laborCost: 0, totalCost: 0 }
    },
    {
      ticketCode: 'WR-Q1-2026-002',
      serialDoc: soldSerials[1],
      branch: branches.q1,
      staff: users.staff2Q1,
      status: WARRANTY_STATUS.QUOTATION_PENDING,
      createdAt: daysAgo(3),
      issueDescription: 'Rơi vỡ mặt kính lưng, cần thay vỏ chính hãng ngoài bảo hành',
      quotation: {
        isUnderWarranty: false,
        partsDescription: 'Cụm nắp lưng kính chính hãng',
        partsCost: 1800000,
        laborCost: 350000,
        totalCost: 2150000
      }
    },
    {
      ticketCode: 'WR-TDUC-2026-003',
      serialDoc: soldSerials[2],
      branch: branches.tduc,
      staff: users.staffTDuc,
      status: WARRANTY_STATUS.DIAGNOSING,
      createdAt: daysAgo(4),
      issueDescription: 'Pin sụt nhanh bất thường sau 2 tháng sử dụng',
      quotation: { isUnderWarranty: true, partsCost: 0, laborCost: 0, totalCost: 0 }
    },
    {
      ticketCode: 'WR-TBINH-2026-004',
      serialDoc: soldSerials[3],
      branch: branches.tbinh,
      staff: users.staffTBinh,
      status: WARRANTY_STATUS.READY_FOR_PICKUP,
      createdAt: daysAgo(5),
      issueDescription: 'Vệ sinh bảo dưỡng quạt tản nhiệt và tra keo tản nhiệt',
      quotation: { isUnderWarranty: true, partsCost: 0, laborCost: 0, totalCost: 0 }
    }
  ];

  const createdTickets = [];
  for (const spec of openTicketSpecs) {
    await Serial.updateOne({ _id: spec.serialDoc._id }, { $set: { status: SERIAL_STATUS.WARRANTY } });
    const tk = await WarrantyTicket.create({
      ticketCode: spec.ticketCode,
      serialNumber: spec.serialDoc.serialNumber,
      productId: spec.serialDoc.productId?._id || spec.serialDoc.productId,
      customerId: users.customer._id,
      customerInfo: {
        fullName: users.customer.fullName,
        phone: users.customer.phone,
        address: users.customer.address
      },
      branchId: spec.branch._id,
      staffId: spec.staff._id,
      issueDescription: spec.issueDescription,
      status: spec.status,
      quotation: spec.quotation,
      createdAt: spec.createdAt,
      updatedAt: spec.createdAt
    });
    createdTickets.push(tk);
  }

  // 5th ticket: RETURNED (serial remains SOLD)
  const returnedTk = await WarrantyTicket.create({
    ticketCode: 'WR-HN-2026-005',
    serialNumber: soldSerials[4].serialNumber,
    productId: soldSerials[4].productId?._id || soldSerials[4].productId,
    customerId: users.cusHN._id,
    customerInfo: {
      fullName: users.cusHN.fullName,
      phone: users.cusHN.phone,
      address: users.cusHN.address
    },
    branchId: branches.hn._id,
    staffId: users.staffHN._id,
    issueDescription: 'Kiểm tra cổng sạc Type-C chập chờn — đã vệ sinh & trả máy',
    status: WARRANTY_STATUS.RETURNED,
    quotation: { isUnderWarranty: true, partsCost: 0, laborCost: 0, totalCost: 0 },
    handover: {
      deliveredAt: daysAgo(1),
      staffId: users.staffHN._id,
      staffName: users.staffHN.fullName,
      paymentMethod: 'NONE',
      paidAmount: 0
    },
    createdAt: daysAgo(6),
    updatedAt: daysAgo(1)
  });
  createdTickets.push(returnedTk);

  // 2. Complaints (4 records: 1 SLA-breached URGENT open, 2 customer requests, 1 RESOLVED)
  const cusCompletedOrder =
    orders.find((o) => String(o.customerId) === String(users.customer._id) && o.orderStatus === ORDER_STATUS.COMPLETED) ||
    orders[0];

  const complaints = await Complaint.create([
    {
      complaintCode: 'CMP-Q1-URGENT-01',
      branchId: branches.q1._id,
      orderId: cusCompletedOrder._id,
      orderCode: cusCompletedOrder.orderCode,
      customerId: users.customer._id,
      requestType: COMPLAINT_REQUEST_TYPES.SERVICE_COMPLAINT,
      customerInfo: { fullName: users.customer.fullName, phone: users.customer.phone },
      severity: COMPLAINT_SEVERITY.CRITICAL,
      status: COMPLAINT_STATUS.OPEN,
      description: 'Hộp sản phẩm có vết rách tem niêm phong khi shipper giao tới, yêu cầu xác minh ngay',
      reportedBy: { userId: users.customer._id, fullName: users.customer.fullName },
      createdAt: hoursAgo(6), // Quá hạn SLA 4h cho mức CRITICAL!
      updatedAt: hoursAgo(6)
    },
    {
      complaintCode: 'CMP-Q1-WARR-02',
      branchId: branches.q1._id,
      orderId: cusCompletedOrder._id,
      orderCode: cusCompletedOrder.orderCode,
      warrantyTicketId: createdTickets[0]._id,
      customerId: users.customer._id,
      requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
      customerInfo: { fullName: users.customer.fullName, phone: users.customer.phone },
      severity: COMPLAINT_SEVERITY.NORMAL,
      status: COMPLAINT_STATUS.INVESTIGATING,
      description: 'Đặt lịch kiểm tra màn hình định kỳ tại phòng kỹ thuật Quận 1',
      reportedBy: { userId: users.customer._id, fullName: users.customer.fullName },
      assignedTo: users.managerQ1._id,
      createdAt: daysAgo(2)
    },
    {
      complaintCode: 'CMP-TDUC-RET-03',
      branchId: branches.tduc._id,
      orderId: cusCompletedOrder._id,
      orderCode: cusCompletedOrder.orderCode,
      customerId: users.customer._id,
      requestType: COMPLAINT_REQUEST_TYPES.RETURN_REQUEST,
      customerInfo: { fullName: users.customer.fullName, phone: users.customer.phone },
      severity: COMPLAINT_SEVERITY.HIGH,
      status: COMPLAINT_STATUS.OPEN,
      description: 'Muốn đổi sang phiên bản màu Titan Tự Nhiên còn nguyên seal',
      reportedBy: { userId: users.customer._id, fullName: users.customer.fullName },
      createdAt: hoursAgo(3)
    },
    {
      complaintCode: 'CMP-HN-RES-04',
      branchId: branches.hn._id,
      customerId: users.cusHN._id,
      requestType: COMPLAINT_REQUEST_TYPES.SERVICE_COMPLAINT,
      customerInfo: { fullName: users.cusHN.fullName, phone: users.cusHN.phone },
      severity: COMPLAINT_SEVERITY.NORMAL,
      status: COMPLAINT_STATUS.RESOLVED,
      description: 'Hỏi bổ sung xuất lại hóa đơn điện tử VAT qua email',
      resolutionNote: 'Đã gửi lại file PDF và XML hóa đơn điện tử cho khách hàng',
      reportedBy: { userId: users.cusHN._id, fullName: users.cusHN.fullName },
      assignedTo: users.managerHN._id,
      resolvedAt: daysAgo(1),
      createdAt: daysAgo(3)
    }
  ]);

  // 3. OrderReviews (3 reviews on COMPLETED orders, incl. 2 for customer@gmail.com and 5★ for staff.q1)
  const cusPosOrder = orders.find((o) => o.orderCode === 'ORD-POS-CUS-OMNI');
  const cusB2cOrders = orders.filter(
    (o) =>
      String(o.customerId) === String(users.customer._id) &&
      o.orderStatus === ORDER_STATUS.COMPLETED &&
      o.orderCode !== 'ORD-POS-CUS-OMNI'
  );
  const otherCompleted = orders.find(
    (o) =>
      String(o.customerId) !== String(users.customer._id) &&
      o.orderStatus === ORDER_STATUS.COMPLETED
  );

  const reviewDocs = [];
  if (cusPosOrder) {
    reviewDocs.push({
      orderId: cusPosOrder._id,
      orderCode: cusPosOrder.orderCode,
      branchId: cusPosOrder.branchId,
      staffId: users.staffQ1._id,
      customerId: users.customer._id,
      rating: 5,
      comment: 'Nhân viên Lê Thu Ngân tư vấn nhiệt tình, quét Serial và bàn giao cực nhanh!'
    });
  }
  if (cusB2cOrders[0]) {
    reviewDocs.push({
      orderId: cusB2cOrders[0]._id,
      orderCode: cusB2cOrders[0].orderCode,
      branchId: cusB2cOrders[0].branchId,
      staffId: null,
      customerId: users.customer._id,
      rating: 5,
      comment: 'Giao hàng đúng hẹn, máy nguyên seal chính hãng 100%.'
    });
  }
  if (otherCompleted) {
    reviewDocs.push({
      orderId: otherCompleted._id,
      orderCode: otherCompleted.orderCode,
      branchId: otherCompleted.branchId,
      staffId: otherCompleted.staffId || null,
      customerId: otherCompleted.customerId,
      rating: 4,
      comment: 'Trải nghiệm mua sắm tốt, không gian showroom sạch đẹp.'
    });
  }
  const reviews = await OrderReview.create(reviewDocs);

  // 4. Customer Cart (1 item at BR-Q1 for customer@gmail.com)
  const cartSku = skuIndex.get('LOGI-MX3S-GRAPHITE');
  const cart = await Cart.create({
    customerId: users.customer._id,
    branchId: branches.q1._id,
    items: [
      {
        productId: cartSku.productId,
        productSkuId: cartSku.productSkuId,
        sku: cartSku.skuCode,
        quantity: 1
      }
    ]
  });

  // 5. AuditLogs (today events covering INFO, WARNING, CRITICAL, FAILURE for all 5 KPI cards)
  const auditLogs = await AuditLog.create([
    {
      actor: {
        userId: users.admin._id,
        fullName: users.admin.fullName,
        email: users.admin.email,
        role: users.admin.role,
        branchId: null,
        branchCode: 'BR-HQ'
      },
      action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
      severity: AUDIT_SEVERITY.INFO,
      target: { model: 'User', documentId: users.admin._id, name: users.admin.fullName },
      context: { ipAddress: '127.0.0.1', notes: 'Đăng nhập nhân sự thành công.' },
      status: 'SUCCESS',
      timestamp: hoursAgo(4)
    },
    {
      actor: {
        userId: users.staffQ1._id,
        fullName: users.staffQ1.fullName,
        email: users.staffQ1.email,
        role: users.staffQ1.role,
        branchId: branches.q1._id,
        branchCode: 'BR-Q1'
      },
      action: AUDIT_ACTIONS.ORDER_POS_CHECKOUT,
      severity: AUDIT_SEVERITY.INFO,
      target: {
        model: 'Order',
        documentId: cusPosOrder?._id || orders[0]._id,
        code: cusPosOrder?.orderCode || orders[0].orderCode,
        name: 'Đơn bán tại quầy Q1'
      },
      context: { ipAddress: '127.0.0.1', notes: 'Thanh toán tiền mặt tại quầy POS Q1' },
      status: 'SUCCESS',
      timestamp: hoursAgo(1)
    },
    {
      actor: {
        userId: users.managerQ1._id,
        fullName: users.managerQ1.fullName,
        email: users.managerQ1.email,
        role: users.managerQ1.role,
        branchId: branches.q1._id,
        branchCode: 'BR-Q1'
      },
      action: AUDIT_ACTIONS.STOCK_ADJUST,
      severity: AUDIT_SEVERITY.WARNING,
      target: { model: 'BranchInventory', code: 'LOGI-G502-HERO', name: 'Kiểm kê định kỳ Q1' },
      changes: { before: { quantity: 12 }, after: { quantity: 12 } },
      context: { ipAddress: '127.0.0.1', reason: 'Kiểm đếm khớp số lượng phụ kiện quầy B' },
      status: 'SUCCESS',
      timestamp: hoursAgo(2.5)
    },
    {
      actor: {
        userId: users.staffTDuc._id,
        fullName: users.staffTDuc.fullName,
        email: users.staffTDuc.email,
        role: users.staffTDuc.role,
        branchId: branches.tduc._id,
        branchCode: 'BR-TDUC'
      },
      action: AUDIT_ACTIONS.POS_SHIFT_CLOSE,
      severity: AUDIT_SEVERITY.WARNING,
      target: { model: 'PosShift', code: 'SHF-CLOSED-TDUC-DISC', name: 'Chốt ca Thủ Đức' },
      changes: { before: { status: 'OPEN' }, after: { status: 'CLOSED', discrepancy: -50000 } },
      context: { ipAddress: '127.0.0.1', reason: 'Thiếu 50.000đ tiền lẻ cuối ca' },
      status: 'SUCCESS',
      timestamp: hoursAgo(2)
    },
    {
      actor: {
        userId: users.admin._id,
        fullName: users.admin.fullName,
        email: users.admin.email,
        role: users.admin.role,
        branchId: null,
        branchCode: 'BR-HQ'
      },
      action: AUDIT_ACTIONS.USER_STATUS_TOGGLE,
      severity: AUDIT_SEVERITY.CRITICAL,
      target: {
        model: 'User',
        documentId: users.staffLocked._id,
        code: users.staffLocked.email,
        name: users.staffLocked.fullName
      },
      changes: { before: { isActive: true }, after: { isActive: false } },
      context: { ipAddress: '127.0.0.1', reason: 'Tạm khóa tài khoản nhân viên nghỉ phép dài hạn' },
      status: 'SUCCESS',
      timestamp: hoursAgo(3)
    },
    {
      actor: {
        userId: null,
        fullName: 'Khách / Chưa xác thực',
        email: 'staff.locked@techstore.com',
        role: 'STAFF',
        branchId: branches.q1._id,
        branchCode: 'BR-Q1'
      },
      action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      severity: AUDIT_SEVERITY.WARNING,
      target: { model: 'User', code: 'staff.locked@techstore.com', name: 'Đăng nhập bị từ chối' },
      context: { ipAddress: '192.168.1.45', notes: 'Tài khoản đã bị khóa hoặc sai mật khẩu' },
      status: 'FAILURE',
      errorMessage: 'Tài khoản đang bị khóa',
      timestamp: hoursAgo(0.5)
    }
  ]);

  console.log(
    `✓ [Tầng 5] ${createdTickets.length} phiếu bảo hành, ${complaints.length} khiếu nại, ${reviews.length} đánh giá, 1 giỏ hàng, ${auditLogs.length} nhật ký kiểm toán.`
  );

  return { warrantyTickets: createdTickets, complaints, reviews, cart, auditLogs };
}
