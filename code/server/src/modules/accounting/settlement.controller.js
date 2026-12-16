import { SettlementService } from './settlement.service.js';
import {
  settlePaymentSchema,
  batchSettleSchema,
  reportDiscrepancySchema,
  resolveDiscrepancySchema
} from './settlement.dto.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';

export class SettlementController {
  static getSettlements = catchAsync(async (req, res) => {
    const result = await SettlementService.getSettlements(req.query, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy danh sách đối soát bù trừ liên chi nhánh thành công',
      data: result
    });
  });

  static settlePayment = catchAsync(async (req, res) => {
    const validated = settlePaymentSchema.parse(req.body);
    const settlement = await SettlementService.settlePayment(req.params.id, validated, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Xác nhận thanh toán bù trừ liên chi nhánh thành công',
      data: { settlement }
    });
  });

  static batchSettle = catchAsync(async (req, res) => {
    const validated = batchSettleSchema.parse(req.body);
    const result = await SettlementService.batchSettle(validated, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: `Đã thanh toán bù trừ hàng loạt ${result.settledCount} phiếu thành công`,
      data: result
    });
  });

  static reportDiscrepancy = catchAsync(async (req, res) => {
    const validated = reportDiscrepancySchema.parse(req.body);
    const settlement = await SettlementService.reportDiscrepancy(req.params.id, validated, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã gửi phản ánh sai lệch đối soát tới Kế toán HQ',
      data: { settlement }
    });
  });

  static resolveDiscrepancy = catchAsync(async (req, res) => {
    const validated = resolveDiscrepancySchema.parse(req.body);
    const settlement = await SettlementService.resolveDiscrepancy(req.params.id, validated, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã xác nhận xử lý xong sai lệch đối soát',
      data: { settlement }
    });
  });
}
