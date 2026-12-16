import { Branch } from '../branches/branch.model.js';
import { BranchInventory } from '../inventory/inventory.model.js';
import { StockTransfer, TRANSFER_STATUS } from '../inventory/stockTransfer.model.js';
import { Order, ORDER_STATUS, PAYMENT_STATUS } from '../orders/order.model.js';
import { PurchaseOrder, PO_STATUS } from '../procurement/purchaseOrder.model.js';
import { Product } from '../products/product.model.js';

const URGENCY_WEIGHT = { CRITICAL: 0, WARNING: 1, PLANNING: 2, HEALTHY: 3 };
const FORECAST_ORDER_STATUSES = [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED];

const clampInteger = (value, fallback, min, max) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
};

const inventoryKey = (branchId, productSkuId) => `${String(branchId)}:${String(productSkuId)}`;

export class HqBiService {
  /**
   * Dự báo bổ sung hàng toàn chuỗi. Tồn ở chi nhánh được giữ lại tới mức mục tiêu
   * của chi nhánh; chỉ phần dư mới bù cho nơi thiếu. PO nháp không được tính là hàng về.
   */
  static async getDemandForecast({ daysWindow = 30, targetCoverDays = 21, leadTimeDays = 14, safetyDays = 7 } = {}) {
    const windowDays = clampInteger(daysWindow, 30, 7, 90);
    const coverDays = clampInteger(targetCoverDays, 21, 7, 90);
    const expectedLeadDays = clampInteger(leadTimeDays, 14, 1, 90);
    const safetyStockDays = clampInteger(safetyDays, 7, 0, 60);

    const now = new Date();
    const startDate = new Date(now);
    startDate.setDate(startDate.getDate() - (windowDays - 1));
    startDate.setHours(0, 0, 0, 0);

    const branches = await Branch.find({ isActive: { $ne: false } })
      .select('_id branchCode name isHeadquarter isWarehouse')
      .lean();
    const branchIds = branches.map((branch) => branch._id);
    const hqBranch = branches.find((branch) => branch.isHeadquarter || branch.isWarehouse || branch.branchCode === 'BR-HQ');
    const sellingBranches = branches.filter((branch) => !branch.isHeadquarter && !branch.isWarehouse && branch.branchCode !== 'BR-HQ');

    if (!branchIds.length) {
      return {
        params: { daysWindow: windowDays, targetCoverDays: coverDays, leadTimeDays: expectedLeadDays, safetyDays: safetyStockDays },
        summary: { totalSkusAnalyzed: 0, criticalCount: 0, warningCount: 0, planningCount: 0, skusNeedingRestock: 0, branchShortageQty: 0 },
        items: []
      };
    }

    const [salesAgg, stockAgg, incomingTransferAgg, incomingPoAgg, products] = await Promise.all([
      Order.aggregate([
        {
          $match: {
            branchId: { $in: branchIds },
            createdAt: { $gte: startDate, $lte: now },
            paymentStatus: PAYMENT_STATUS.PAID,
            orderStatus: { $in: FORECAST_ORDER_STATUSES }
          }
        },
        { $unwind: '$items' },
        {
          $group: {
            _id: { branchId: '$branchId', productSkuId: '$items.productSkuId' },
            soldQty: { $sum: { $max: [0, { $subtract: ['$items.quantity', { $ifNull: ['$items.returnedQuantity', 0] }] }] } }
          }
        }
      ]),
      BranchInventory.aggregate([
        { $match: { branchId: { $in: branchIds } } },
        { $group: { _id: { branchId: '$branchId', productSkuId: '$productSkuId' }, availableStock: { $sum: '$quantity' }, minStock: { $max: '$minStock' }, maxStock: { $max: '$maxStock' } } }
      ]),
      StockTransfer.aggregate([
        { $match: { status: TRANSFER_STATUS.IN_TRANSIT, destinationBranchId: { $in: branchIds } } },
        {
          $project: {
            destinationBranchId: 1,
            lines: {
              $cond: [
                { $gt: [{ $size: { $ifNull: ['$items', []] } }, 0] },
                '$items',
                [{ productSkuId: '$productSkuId', quantity: '$quantity', receivedQuantity: 0 }]
              ]
            }
          }
        },
        { $unwind: '$lines' },
        {
          $group: {
            _id: { branchId: '$destinationBranchId', productSkuId: '$lines.productSkuId' },
            incomingQty: { $sum: { $max: [0, { $subtract: ['$lines.quantity', { $ifNull: ['$lines.receivedQuantity', 0] }] }] } }
          }
        }
      ]),
      hqBranch
        ? PurchaseOrder.aggregate([
            { $match: { status: { $in: [PO_STATUS.ORDERED, PO_STATUS.PARTIALLY_RECEIVED] }, warehouseBranchId: hqBranch._id } },
            { $unwind: '$items' },
            {
              $group: {
                _id: '$items.productSkuId',
                incomingQty: { $sum: { $max: [0, { $subtract: ['$items.orderedQty', { $ifNull: ['$items.receivedQty', 0] }] }] } }
              }
            }
          ])
        : [],
      Product.find({ isActive: true }).select('name brand isSerialManaged skus').lean()
    ]);

    const salesMap = new Map(salesAgg.map((row) => [inventoryKey(row._id.branchId, row._id.productSkuId), Number(row.soldQty || 0)]));
    const stockMap = new Map(stockAgg.map((row) => [inventoryKey(row._id.branchId, row._id.productSkuId), {
      quantity: Number(row.availableStock || 0),
      minStock: Number(row.minStock || 0),
      maxStock: Number(row.maxStock || 0)
    }]));
    const transferMap = new Map(incomingTransferAgg.map((row) => [inventoryKey(row._id.branchId, row._id.productSkuId), Number(row.incomingQty || 0)]));
    const poMap = new Map(incomingPoAgg.map((row) => [String(row._id), Number(row.incomingQty || 0)]));
    const items = [];
    for (const product of products) {
      for (const sku of product.skus || []) {
        if (sku?.isActive === false) continue;

        const productSkuId = String(sku._id);
        const branchBreakdown = sellingBranches.map((branch) => {
          const key = inventoryKey(branch._id, productSkuId);
          const stock = stockMap.get(key) || { quantity: 0, minStock: 0, maxStock: 0 };
          const soldQty = salesMap.get(key) || 0;
          const dailyRunRate = soldQty / windowDays;
          const demandTarget = Math.ceil(dailyRunRate * coverDays);
          const maxStock = stock.maxStock;
          const targetStock = Math.max(stock.minStock, maxStock > 0 ? Math.min(maxStock, demandTarget) : demandTarget);
          const incomingTransferQty = transferMap.get(key) || 0;
          const effectiveStock = stock.quantity + incomingTransferQty;
          return {
            branchId: branch._id,
            branchCode: branch.branchCode,
            branchName: branch.name,
            soldQty,
            currentStock: stock.quantity,
            incomingTransferQty,
            targetStock,
            shortageQty: Math.max(0, targetStock - effectiveStock),
            surplusQty: Math.max(0, effectiveStock - targetStock)
          };
        });

        const soldQty = branchBreakdown.reduce((sum, row) => sum + row.soldQty, 0);
        const dailyRunRate = soldQty / windowDays;
        const branchTargetStock = branchBreakdown.reduce((sum, row) => sum + row.targetStock, 0);
        const branchShortageQty = branchBreakdown.reduce((sum, row) => sum + row.shortageQty, 0);
        const branchSurplusQty = branchBreakdown.reduce((sum, row) => sum + row.surplusQty, 0);
        const hqStock = hqBranch ? stockMap.get(inventoryKey(hqBranch._id, productSkuId))?.quantity || 0 : 0;
        const incomingTransferQty = branchBreakdown.reduce((sum, row) => sum + row.incomingTransferQty, 0);
        const incomingPoQty = poMap.get(productSkuId) || 0;
        const chainOnHand = branches.reduce((sum, branch) => sum + (stockMap.get(inventoryKey(branch._id, productSkuId))?.quantity || 0), 0);
        const hqInventory = hqBranch ? stockMap.get(inventoryKey(hqBranch._id, productSkuId)) : null;
        const targetHqBuffer = Math.max(Number(hqInventory?.minStock || 0), Math.ceil(dailyRunRate * safetyStockDays));
        const targetStock = branchTargetStock + targetHqBuffer;
        const pipelineStock = chainOnHand + incomingTransferQty + incomingPoQty;
        const daysOfCover = dailyRunRate > 0
          ? Math.floor(pipelineStock / dailyRunRate)
          : pipelineStock > 0 ? 999 : 0;
        const recommendedOrderQty = Math.max(0, targetStock - pipelineStock);
        const branchShortageAfterSurplus = Math.max(0, branchShortageQty - branchSurplusQty);

        if (soldQty === 0 && chainOnHand === 0 && incomingTransferQty === 0 && incomingPoQty === 0 && targetStock === 0) continue;

        let urgency = 'HEALTHY';
        if (dailyRunRate > 0 && daysOfCover <= expectedLeadDays) {
          urgency = 'CRITICAL';
        } else if (dailyRunRate > 0 && daysOfCover <= expectedLeadDays + safetyStockDays) {
          urgency = 'WARNING';
        } else if (recommendedOrderQty > 0) {
          urgency = 'PLANNING';
        }

        items.push({
          productId: product._id,
          productName: product.name,
          brand: product.brand,
          isSerialManaged: product.isSerialManaged !== false,
          productSkuId: sku._id,
          sku: sku.sku,
          costPrice: Number(sku.costPrice || 0),
          soldQtyWindow: soldQty,
          dailyRunRate: Number(dailyRunRate.toFixed(2)),
          availableStock: chainOnHand,
          hqStock,
          incomingTransferQty,
          incomingPoQty,
          targetStock,
          daysOfCover,
          branchShortageQty,
          branchSurplusQty,
          branchShortageAfterSurplus,
          branchShortageCount: branchBreakdown.filter((row) => row.shortageQty > 0).length,
          recommendedOrderQty,
          urgency,
          branchBreakdown: branchBreakdown.filter((row) => row.shortageQty > 0 || row.surplusQty > 0)
        });
      }
    }

    items.sort(
      (a, b) => (URGENCY_WEIGHT[a.urgency] ?? 9) - (URGENCY_WEIGHT[b.urgency] ?? 9) ||
        b.recommendedOrderQty - a.recommendedOrderQty || b.branchShortageAfterSurplus - a.branchShortageAfterSurplus
    );

    return {
      params: {
        daysWindow: windowDays,
        targetCoverDays: coverDays,
        leadTimeDays: expectedLeadDays,
        safetyDays: safetyStockDays,
        hqBranchId: hqBranch?._id || null,
        hqBranchName: hqBranch?.name || ''
      },
      summary: {
        totalSkusAnalyzed: items.length,
        criticalCount: items.filter((item) => item.urgency === 'CRITICAL').length,
        warningCount: items.filter((item) => item.urgency === 'WARNING').length,
        planningCount: items.filter((item) => item.urgency === 'PLANNING').length,
        skusNeedingRestock: items.filter((item) => item.recommendedOrderQty > 0).length,
        branchShortageQty: items.reduce((sum, item) => sum + item.branchShortageAfterSurplus, 0)
      },
      items
    };
  }
}
