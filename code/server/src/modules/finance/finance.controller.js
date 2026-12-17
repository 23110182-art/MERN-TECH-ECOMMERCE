import { HqFinanceService } from './hqFinance.service.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';

export class FinanceController {
  static getConsolidatedPnl = catchAsync(async (req, res) => {
    const { startDate, endDate, branchId } = req.query;
    const data = await HqFinanceService.getConsolidatedPnl({ startDate, endDate, branchId });
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy báo cáo tài chính hợp nhất & P&L toàn chuỗi thành công',
      data
    });
  });

  static getPnlBranchDetails = catchAsync(async (req, res) => {
    const data = await HqFinanceService.getPnlBranchDetails(req.query);
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy chi tiết P&L chi nhánh thành công',
      data
    });
  });

  static getExpenses = catchAsync(async (req, res) => {
    const data = await HqFinanceService.getExpenses(req.query, req.user);
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy danh sách chi phí vận hành chi nhánh thành công',
      data
    });
  });

  static createExpense = catchAsync(async (req, res) => {
    const data = await HqFinanceService.createExpense(req.body, req.user);
    return sendSuccess(res, {
      statusCode: 201,
      message:
        data.expense.status === 'PENDING_EXECUTIVE'
          ? 'Chi phí vượt hạn mức chi nhánh, đã tự động chuyển lên Phê duyệt Tối cao'
          : 'Ghi nhận chi phí vận hành thành công',
      data
    });
  });

}
