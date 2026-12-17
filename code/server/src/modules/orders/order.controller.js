import { OrderService } from './order.service.js';
import { OrderReturnService } from './orderReturn.service.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';

export class OrderController {
  static createPosOrder = catchAsync(async (req, res) => {
    const order = await OrderService.createPosOrder(req.body, req.user);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Thanh toán đơn hàng tại quầy POS thành công',
      data: { order }
    });
  });

  static createB2cOrder = catchAsync(async (req, res) => {
    const order = await OrderService.createB2cOrder(req.body, req.user);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Đặt hàng trực tuyến thành công',
      data: { order }
    });
  });

  static trackOrder = catchAsync(async (req, res) => {
    const { orderCode, phone } = req.query;
    const order = await OrderService.trackOrderPublic(orderCode, phone);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Tra cứu thông tin đơn hàng thành công',
      data: { order }
    });
  });

  static getMyOrders = catchAsync(async (req, res) => {
    const result = await OrderService.getMyOrders(req.user.id, req.query);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy lịch sử đơn hàng cá nhân thành công',
      data: { orders: result.orders },
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages
      }
    });
  });

  static getMyOrderDetail = catchAsync(async (req, res) => {
    const order = await OrderService.getMyOrderDetail(req.params.id, req.user.id);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy chi tiết đơn hàng cá nhân thành công',
      data: { order }
    });
  });

  static cancelMyOrder = catchAsync(async (req, res) => {
    const order = await OrderService.cancelMyOrder(req.params.id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã hủy đơn hàng và hoàn trả tồn kho thành công',
      data: { order }
    });
  });

  static updateMyShippingAddress = catchAsync(async (req, res) => {
    const order = await OrderService.updateMyShippingAddress(req.params.id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã cập nhật địa chỉ giao hàng thành công',
      data: { order }
    });
  });

  static shipOrder = catchAsync(async (req, res) => {
    const order = await OrderService.shipOrder(req.params.id, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã chuyển đơn hàng sang trạng thái Đang giao hàng (SHIPPING)',
      data: { order }
    });
  });

  static getBranchOrders = catchAsync(async (req, res) => {
    const targetBranchId = req.scopedBranchId || req.query.branchId;
    const result = await OrderService.getBranchOrders(targetBranchId, req.query);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy danh sách đơn hàng chi nhánh thành công',
      data: {
        orders: result.orders,
        ...(result.summary ? { summary: result.summary } : {})
      },
      meta: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages
      }
    });
  });

  static getBranchAlerts = catchAsync(async (req, res) => {
    const targetBranchId = req.scopedBranchId || req.query.branchId || null;
    const result = await OrderService.getBranchAlerts(targetBranchId);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy thông báo đơn hàng Online chờ xử lý thành công',
      data: result
    });
  });

  static getPickPackSlip = catchAsync(async (req, res) => {
    const order = await OrderService.getPickPackSlip(req.params.id, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy thông tin phiếu nhặt hàng & đóng gói thành công',
      data: { order }
    });
  });

  static getOrderByCode = catchAsync(async (req, res) => {
    const { orderCode } = req.params;
    const order = await OrderService.getOrderByCode(orderCode, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy chi tiết đơn hàng thành công',
      data: { order }
    });
  });

  static allocateOrder = catchAsync(async (req, res) => {
    const { id } = req.params;
    const { branchId } = req.body;
    const order = await OrderService.allocateOrder(id, branchId, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Điều phối đơn hàng sang chi nhánh thành công',
      data: { order }
    });
  });

  static dispatchOrder = catchAsync(async (req, res) => {
    const { id } = req.params;
    const order = await OrderService.dispatchOrder(id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đóng gói và bàn giao đơn hàng thành công',
      data: { order }
    });
  });

  static completeOrder = catchAsync(async (req, res) => {
    const { id } = req.params;
    const order = await OrderService.completeOrder(id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Bàn giao máy và hoàn tất đơn hàng thành công',
      data: { order }
    });
  });

  static cancelOrder = catchAsync(async (req, res) => {
    const { id } = req.params;
    const order = await OrderService.cancelOrder(id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Hủy đơn hàng và hoàn trả tồn kho thành công',
      data: { order }
    });
  });

  static recordCancelledRefund = catchAsync(async (req, res) => {
    const order = await OrderService.recordCancelledRefund(req.params.id, req.body.reference, req.user);
    return sendSuccess(res, { message: 'Đã lưu chứng từ hoàn tiền.', data: { order } });
  });

  static exchangeSku = catchAsync(async (req, res) => {
    const { id } = req.params;
    const result = await OrderService.exchangeSku(id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đổi SKU tại quầy và điều chỉnh tồn kho thành công',
      data: result
    });
  });

  static returnOrder = catchAsync(async (req, res) => {
    const { id } = req.params;
    const result = await OrderReturnService.processReturn(id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Xử lý trả hàng và hoàn tiền thành công',
      data: result
    });
  });

  static posExchangeOrder = catchAsync(async (req, res) => {
    const { id } = req.params;
    const result = await OrderReturnService.processPosExchange(id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: result?.approvalPending ? 202 : 200,
      message: result?.approvalPending
        ? 'Số tiền hoàn vượt ngưỡng 5.000.000 ₫ — đã gửi yêu cầu chờ Quản lý chi nhánh phê duyệt.'
        : 'Xử lý Đổi / Trả hàng tại quầy POS thành công',
      data: result
    });
  });

  static createVnpayPaymentUrl = catchAsync(async (req, res) => {
    const { id } = req.params;
    const ipAddr =
      req.headers['x-forwarded-for'] ||
      req.connection?.remoteAddress ||
      req.socket?.remoteAddress ||
      '127.0.0.1';

    const paymentUrl = await OrderService.createVnpayPaymentUrl(id, ipAddr);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Tạo URL thanh toán VNPay thành công',
      data: { paymentUrl }
    });
  });

  static handleVnpayReturn = catchAsync(async (req, res) => {
    const redirectUrl = await OrderService.handleVnpayReturn(req.query);
    return res.redirect(redirectUrl);
  });
}
