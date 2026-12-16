import { Router } from 'express';
import { OrderController } from './order.controller.js';
import {
  posCheckoutSchema,
  b2cCheckoutSchema,
  allocateOrderSchema,
  dispatchOrderSchema,
  trackOrderSchema,
  completeOrderSchema,
  cancelOrderSchema,
  cancelledRefundSchema,
  exchangeOrderSkuSchema,
  returnOrderSchema,
  posExchangeOrderSchema,
  cancelMyOrderSchema,
  updateMyShippingAddressSchema
} from './order.dto.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { protect, optionalProtect } from '../../middlewares/auth.middleware.js';
import { authorize, scopeBranch } from '../../middlewares/rbac.middleware.js';
import { USER_ROLES } from '../users/user.model.js';

const router = Router();

router.patch(
  '/:id/refund-cancelled',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER),
  validateDto(cancelledRefundSchema),
  OrderController.recordCancelledRefund
);

// 1. Luồng thanh toán tại quầy Web POS (STAFF, BRANCH_MANAGER, SUPER_ADMIN)
router.post(
  '/pos/checkout',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  scopeBranch,
  validateDto(posCheckoutSchema),
  OrderController.createPosOrder
);

// 2. Luồng đặt hàng B2C trực tuyến (Khách vãng lai hoặc Khách hàng CUSTOMER)
router.post(
  '/b2c/checkout',
  optionalProtect,
  validateDto(b2cCheckoutSchema),
  OrderController.createB2cOrder
);

// 2.1. Tra cứu tiến trình đơn hàng công khai (Public Order Tracking bằng orderCode + phone)
router.get(
  '/track',
  validateDto(trackOrderSchema, 'query'),
  OrderController.trackOrder
);

// 3. Khách hàng xem lịch sử đơn hàng của mình
router.get(
  '/my-orders',
  protect,
  OrderController.getMyOrders
);

router.get(
  '/my-orders/:id',
  protect,
  OrderController.getMyOrderDetail
);

router.patch(
  '/my-orders/:id/cancel',
  protect,
  validateDto(cancelMyOrderSchema),
  OrderController.cancelMyOrder
);

router.patch(
  '/my-orders/:id/shipping-address',
  protect,
  validateDto(updateMyShippingAddressSchema),
  OrderController.updateMyShippingAddress
);

// 4. Quản lý/Nhân viên POS xem danh sách đơn hàng chi nhánh (scopeBranch)
router.get(
  '/branch',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  scopeBranch,
  OrderController.getBranchOrders
);

// 4.1. API nhẹ cảnh báo đơn B2C Online mới trên Header POS & Portal (UC-OMNI-01)
router.get(
  '/branch/alerts',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  scopeBranch,
  OrderController.getBranchAlerts
);

// 5. Điều phối đơn hàng sang chi nhánh (Chỉ SUPER_ADMIN / HQ)
router.patch(
  '/:id/allocate',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN),
  validateDto(allocateOrderSchema),
  OrderController.allocateOrder
);

// 6. Đóng gói & Gán serials cho đơn hàng B2C dispatch (SUPER_ADMIN, BRANCH_MANAGER, STAFF)
router.patch(
  '/:id/dispatch',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  validateDto(dispatchOrderSchema),
  OrderController.dispatchOrder
);

// 6.0b. Chuyển đơn từ READY_FOR_SHIPPING -> SHIPPING (STAFF, BRANCH_MANAGER, SUPER_ADMIN)
router.patch(
  '/:id/ship',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  OrderController.shipOrder
);

// 6.1. Bàn giao máy & Hoàn tất đơn hàng Click & Collect tại quầy (STAFF, BRANCH_MANAGER, SUPER_ADMIN)
router.patch(
  '/:id/complete',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  validateDto(completeOrderSchema),
  OrderController.completeOrder
);

// 6.2. Hủy đơn giữ hàng và hoàn trả tồn kho (BRANCH_MANAGER, SUPER_ADMIN)
router.patch(
  '/:id/cancel',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER),
  validateDto(cancelOrderSchema),
  OrderController.cancelOrder
);

// 6.3. Đổi SKU tại quầy kèm bù/hoàn tiền chênh lệch (STAFF, BRANCH_MANAGER, SUPER_ADMIN)
router.patch(
  '/:id/exchange-sku',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  validateDto(exchangeOrderSkuSchema),
  OrderController.exchangeSku
);

// 6.4. Xử lý Trả hàng & Hoàn tiền hoàn kho/Serial (UC-ORD-12)
router.post(
  '/:id/return',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  validateDto(returnOrderSchema),
  OrderController.returnOrder
);

// 6.4b. Đổi / Trả hàng trực tiếp trên Tab POS (hạch toán 2 vế + netDelta)
router.post(
  '/:id/pos-exchange',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  validateDto(posExchangeOrderSchema),
  OrderController.posExchangeOrder
);

// 6.5. Lấy dữ liệu Phiếu Nhặt Hàng & Đóng Gói Pick & Pack (UC-OMNI-02)
router.get(
  '/:id/pick-pack',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER, USER_ROLES.STAFF),
  OrderController.getPickPackSlip
);

// 7. Cổng thanh toán VNPay (Sandbox)
router.post(
  '/:id/vnpay-url',
  optionalProtect,
  OrderController.createVnpayPaymentUrl
);

router.get(
  '/vnpay-return',
  OrderController.handleVnpayReturn
);

// 8. Xem chi tiết đơn hàng theo orderCode (Yêu cầu đăng nhập tài khoản / nhân viên)
router.get(
  '/:orderCode',
  protect,
  OrderController.getOrderByCode
);

export default router;
