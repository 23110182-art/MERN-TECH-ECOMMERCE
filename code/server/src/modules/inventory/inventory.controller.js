import { InventoryService } from './inventory.service.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';

export class InventoryController {
  static getInventoryByBranch = catchAsync(async (req, res) => {
    const branchId = req.scopedBranchId || req.params.branchId;
    const inventories = await InventoryService.getInventoryByBranch(branchId);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy danh sách tồn kho theo chi nhánh thành công',
      data: { inventories }
    });
  });

  static getInventoryBySku = catchAsync(async (req, res) => {
    const { productSkuId } = req.params;
    const availableBranches = await InventoryService.getInventoryBySku(productSkuId);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy danh sách chi nhánh còn hàng thành công',
      data: { availableBranches }
    });
  });

  static adjustStock = catchAsync(async (req, res) => {
    const result = await InventoryService.adjustStock(req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Điều chỉnh tồn kho thành công',
      data: result
    });
  });

  static updateShelfLocation = catchAsync(async (req, res) => {
    const result = await InventoryService.updateShelfLocation(req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Cập nhật vị trí quầy kệ thành công',
      data: result
    });
  });

  static bulkImport = catchAsync(async (req, res) => {
    const result = await InventoryService.bulkImport(req.body, req.user);

    return sendSuccess(res, {
      statusCode: 201,
      message: `Nhập lô thành công ${result.importedSkusCount} SKU (${result.totalUnitsImported} đơn vị)`,
      data: result
    });
  });

  static createTransfer = catchAsync(async (req, res) => {
    const transfer = await InventoryService.createTransfer(req.body, req.user);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Tạo phiếu điều chuyển kho thành công',
      data: { transfer }
    });
  });

  static getTransfers = catchAsync(async (req, res) => {
    const transfers = await InventoryService.getTransfers(req.query, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Lấy danh sách phiếu điều chuyển kho thành công',
      data: { transfers }
    });
  });

  static receiveTransfer = catchAsync(async (req, res) => {
    const transfer = await InventoryService.receiveTransfer(req.params.id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Tiếp nhận nhập kho thành công',
      data: { transfer }
    });
  });

  static dispatchTransfer = catchAsync(async (req, res) => {
    const transfer = await InventoryService.dispatchPendingPickTransfer(req.params.id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã quét mã Serial và xuất kho điều chuyển (IN_TRANSIT)',
      data: { transfer }
    });
  });

  static cancelTransfer = catchAsync(async (req, res) => {
    const transfer = await InventoryService.cancelTransfer(req.params.id, req.body, req.user);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã hủy phiếu điều chuyển và hoàn trả tồn kho',
      data: { transfer }
    });
  });

  static resolveTransferDiscrepancy = catchAsync(async (req, res) => {
    const transfer = await InventoryService.resolveTransferDiscrepancy(
      req.params.id,
      req.body,
      req.user
    );

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Đã xác nhận xử lý sai lệch phiếu điều chuyển',
      data: { transfer }
    });
  });
}
