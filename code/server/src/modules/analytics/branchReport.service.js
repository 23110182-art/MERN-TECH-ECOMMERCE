import mongoose from 'mongoose';
import { Order, ORDER_STATUS, ORDER_TYPES } from '../orders/order.model.js';
import { BranchInventory } from '../inventory/inventory.model.js';
import { Serial, SERIAL_STATUS } from '../serials/serial.model.js';
import { PosShift } from '../shifts/posShift.model.js';
import { WarrantyTicket } from '../warranty/warranty.model.js';
import { BranchExpense, EXPENSE_STATUS } from '../finance/branchExpense.model.js';
import { InterBranchSettlement, SETTLEMENT_STATUS } from '../accounting/interBranchSettlement.model.js';
import { StaffAnalyticsService } from './staffAnalytics.service.js';
import { AppError } from '../../utils/appError.js';

export const BRANCH_REPORT_TYPES = {
  END_OF_DAY: 'END_OF_DAY',
  SALES_PROFIT: 'SALES_PROFIT',
  INVENTORY: 'INVENTORY',
  STAFF_KPI: 'STAFF_KPI',
  FINANCE_CASH: 'FINANCE_CASH'
};

export class BranchReportService {
  static async getBranchReport(targetBranchId = null, query = {}) {
    const reportType = String(query.type || BRANCH_REPORT_TYPES.END_OF_DAY).toUpperCase();
    if (!Object.values(BRANCH_REPORT_TYPES).includes(reportType)) {
      throw new AppError('Loại báo cáo không hợp lệ.', 400, 'INVALID_REPORT_TYPE');
    }

    let branchFilter = {};
    if (targetBranchId) {
      if (!mongoose.Types.ObjectId.isValid(targetBranchId)) {
        throw new AppError('Mã chi nhánh không hợp lệ.', 400, 'INVALID_BRANCH_ID');
      }
      branchFilter = { branchId: new mongoose.Types.ObjectId(targetBranchId) };
    }

    const { range, startDate, endDate } = StaffAnalyticsService.resolveDateRange(
      query.range || 'today',
      query
    );

    if (reportType === BRANCH_REPORT_TYPES.END_OF_DAY) {
      return this.buildEndOfDayReport(branchFilter, range, startDate, endDate);
    }
    if (reportType === BRANCH_REPORT_TYPES.SALES_PROFIT) {
      return this.buildSalesProfitReport(branchFilter, range, startDate, endDate);
    }
    if (reportType === BRANCH_REPORT_TYPES.INVENTORY) {
      return this.buildInventoryReport(branchFilter, range, startDate, endDate);
    }
    if (reportType === BRANCH_REPORT_TYPES.STAFF_KPI) {
      return this.buildStaffKpiReport(targetBranchId, range, query, startDate, endDate);
    }
    return this.buildFinanceCashReport(branchFilter, range, startDate, endDate);
  }

  static async buildEndOfDayReport(branchFilter, range, startDate, endDate) {
    const [orders, shifts, warranties] = await Promise.all([
      Order.find({
        ...branchFilter,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('orderCode orderType orderStatus paymentMethod totalAmount refundedAmount customerInfo.fullName createdAt')
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
      PosShift.find({
        ...branchFilter,
        openedAt: { $gte: startDate, $lte: endDate }
      })
        .select('shiftCode status cashSales cashInTotal cashOutTotal cashRefunds cashDrops discrepancy openedAt')
        .sort({ openedAt: -1 })
        .lean(),
      WarrantyTicket.find({
        ...branchFilter,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('ticketCode serialNumber status customerInfo.fullName createdAt')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean()
    ]);

    const activeOrders = orders.filter((o) =>
      [
        ORDER_STATUS.COMPLETED,
        ORDER_STATUS.PARTIALLY_RETURNED,
        ORDER_STATUS.PROCESSING,
        ORDER_STATUS.READY_FOR_SHIPPING
      ].includes(o.orderStatus)
    );
    const totalRevenue = activeOrders.reduce(
      (s, o) => s + Math.max(0, (Number(o.totalAmount) || 0) - (Number(o.refundedAmount) || 0)),
      0
    );
    const posCount = activeOrders.filter((o) => o.orderType === ORDER_TYPES.POS_STORE).length;
    const onlineCount = activeOrders.filter((o) => o.orderType === ORDER_TYPES.B2C_ONLINE).length;
    const returnedOrCancelled = orders.filter((o) =>
      [ORDER_STATUS.RETURNED, ORDER_STATUS.PARTIALLY_RETURNED, ORDER_STATUS.CANCELLED].includes(o.orderStatus)
    ).length;
    const totalCashSales = shifts.reduce((s, sh) => s + (Number(sh.cashSales) || 0), 0);
    const totalCashOut = shifts.reduce(
      (s, sh) =>
        s +
        (Number(sh.cashOutTotal) || 0) +
        (Number(sh.cashRefunds) || 0) +
        (sh.cashDrops || []).reduce((ds, d) => ds + (Number(d.amount) || 0), 0),
      0
    );

    const rows = [
      ...orders.map((o) => ({
        time: o.createdAt,
        docCode: o.orderCode,
        docType: o.orderType === ORDER_TYPES.POS_STORE ? 'Đơn POS' : 'Đơn Online',
        detail: `${o.customerInfo?.fullName || 'Khách lẻ'} (${o.paymentMethod})`,
        status: o.orderStatus,
        amount:
          o.orderStatus === ORDER_STATUS.CANCELLED
            ? 0
            : Math.max(0, (Number(o.totalAmount) || 0) - (Number(o.refundedAmount) || 0))
      })),
      ...warranties.map((w) => ({
        time: w.createdAt,
        docCode: w.ticketCode,
        docType: 'Phiếu Bảo Hành',
        detail: `${w.customerInfo?.fullName || 'Khách hàng'} • S/N: ${w.serialNumber}`,
        status: w.status,
        amount: 0
      }))
    ].sort((a, b) => new Date(b.time) - new Date(a.time));

    return {
      reportType: BRANCH_REPORT_TYPES.END_OF_DAY,
      title: 'Báo Cáo Tổng Hợp Cuối Ngày',
      range,
      period: { startDate, endDate },
      generatedAt: new Date(),
      cards: [
        {
          label: 'Tổng doanh thu thuần',
          value: totalRevenue,
          format: 'currency',
          tone: 'emerald',
          subtext: `${posCount} đơn POS • ${onlineCount} đơn Online`
        },
        {
          label: 'Thu tiền mặt tại quầy',
          value: totalCashSales,
          format: 'currency',
          tone: 'cyan',
          subtext: `${shifts.length} ca làm việc`
        },
        {
          label: 'Chi két & Nộp két',
          value: totalCashOut,
          format: 'currency',
          tone: 'amber',
          subtext: 'Gồm chi nội bộ, hoàn mặt & nộp két'
        },
        {
          label: 'Hoàn/Hủy & Bảo hành',
          value: `${returnedOrCancelled} / ${warranties.length}`,
          format: 'text',
          tone: 'blue',
          subtext: 'Đơn hoàn-hủy / Phiếu bảo hành tiếp nhận'
        }
      ],
      columns: [
        { key: 'time', label: 'Thời gian', align: 'left', format: 'datetime' },
        { key: 'docCode', label: 'Mã chứng từ', align: 'left', format: 'mono' },
        { key: 'docType', label: 'Phân loại', align: 'left', format: 'text' },
        { key: 'detail', label: 'Nội dung / Khách hàng', align: 'left', format: 'text' },
        { key: 'status', label: 'Trạng thái', align: 'center', format: 'badge' },
        { key: 'amount', label: 'Giá trị ghi nhận', align: 'right', format: 'currency' }
      ],
      rows
    };
  }

  static async buildSalesProfitReport(branchFilter, range, startDate, endDate) {
    const orders = await Order.find({
      ...branchFilter,
      createdAt: { $gte: startDate, $lte: endDate },
      orderStatus: { $in: [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED] }
    })
      .select('orderType discountAmount totalAmount refundedAmount items')
      .lean();

    const skuMap = new Map();
    let totalNetRevenue = 0;
    let totalCost = 0;
    let posRevenue = 0;
    let onlineRevenue = 0;

    for (const ord of orders) {
      const ordNet = Math.max(0, (Number(ord.totalAmount) || 0) - (Number(ord.refundedAmount) || 0));
      totalNetRevenue += ordNet;
      if (ord.orderType === ORDER_TYPES.POS_STORE) posRevenue += ordNet;
      else onlineRevenue += ordNet;

      const channel = ord.orderType === ORDER_TYPES.POS_STORE ? 'POS' : 'Online';
      for (const it of ord.items || []) {
        const netQty = Math.max(0, (Number(it.quantity) || 1) - (Number(it.returnedQuantity) || 0));
        if (netQty <= 0) continue;
        const unitPrice = Number(it.unitPrice) || 0;
        const costPrice = Number(it.costPrice) || Math.round(unitPrice * 0.78);
        const itemRevenue = unitPrice * netQty;
        const itemCost = costPrice * netQty;
        totalCost += itemCost;

        const key = `${it.sku || it.productSkuId}:${channel}`;
        const prev = skuMap.get(key) || {
          productName: it.productName,
          sku: it.sku || 'SKU',
          channel,
          netQty: 0,
          revenue: 0,
          cost: 0
        };
        prev.netQty += netQty;
        prev.revenue += itemRevenue;
        prev.cost += itemCost;
        skuMap.set(key, prev);
      }
    }

    const grossProfit = totalNetRevenue - totalCost;
    const marginPct = totalNetRevenue > 0 ? Number(((grossProfit / totalNetRevenue) * 100).toFixed(1)) : 0;

    const rows = Array.from(skuMap.values())
      .map((r) => ({
        ...r,
        profit: r.revenue - r.cost,
        marginPct: r.revenue > 0 ? Number((((r.revenue - r.cost) / r.revenue) * 100).toFixed(1)) : 0
      }))
      .sort((a, b) => b.revenue - a.revenue);

    return {
      reportType: BRANCH_REPORT_TYPES.SALES_PROFIT,
      title: 'Báo Cáo Bán Hàng & Lợi Nhuận Gộp',
      range,
      period: { startDate, endDate },
      generatedAt: new Date(),
      cards: [
        {
          label: 'Doanh thu thuần',
          value: totalNetRevenue,
          format: 'currency',
          tone: 'emerald',
          subtext: `POS: ${posRevenue.toLocaleString('vi-VN')} ₫`
        },
        {
          label: 'Tổng giá vốn (COGS)',
          value: totalCost,
          format: 'currency',
          tone: 'amber',
          subtext: `Online: ${onlineRevenue.toLocaleString('vi-VN')} ₫`
        },
        {
          label: 'Lợi nhuận gộp',
          value: grossProfit,
          format: 'currency',
          tone: 'cyan',
          subtext: 'Doanh thu thuần - Giá vốn'
        },
        {
          label: 'Biên lợi nhuận gộp',
          value: `${marginPct}%`,
          format: 'text',
          tone: 'blue',
          subtext: `${orders.length} đơn hoàn tất`
        }
      ],
      columns: [
        { key: 'productName', label: 'Sản phẩm', align: 'left', format: 'text' },
        { key: 'sku', label: 'Mã SKU', align: 'left', format: 'mono' },
        { key: 'channel', label: 'Kênh bán', align: 'center', format: 'badge' },
        { key: 'netQty', label: 'SL thuần', align: 'center', format: 'number' },
        { key: 'revenue', label: 'Doanh thu hàng', align: 'right', format: 'currency' },
        { key: 'cost', label: 'Giá vốn', align: 'right', format: 'currency' },
        { key: 'profit', label: 'Lợi nhuận gộp', align: 'right', format: 'currency' },
        { key: 'marginPct', label: 'Biên LN %', align: 'right', format: 'percent' }
      ],
      rows
    };
  }

  static async buildInventoryReport(branchFilter, range, startDate, endDate) {
    const [inventories, defectiveCount, warrantyCount] = await Promise.all([
      BranchInventory.find(branchFilter)
        .populate('productId', 'name skus')
        .lean(),
      Serial.countDocuments({ ...branchFilter, status: SERIAL_STATUS.DEFECTIVE }),
      Serial.countDocuments({ ...branchFilter, status: SERIAL_STATUS.WARRANTY })
    ]);

    let totalPhysical = 0;
    let totalReserved = 0;
    let totalAvailable = 0;
    let totalStockValue = 0;
    let lowStockCount = 0;

    const rows = inventories
      .map((inv) => {
        const prod = inv.productId;
        const skuObj = prod?.skus?.find((s) => s._id.toString() === inv.productSkuId.toString());
        const physical = Number(inv.quantity) || 0;
        const reserved = Number(inv.reservedQuantity) || 0;
        const available = Math.max(0, physical - reserved);
        const minStock = Number(inv.minStock) || 3;
        const costPrice = Number(skuObj?.costPrice) || Math.round((Number(skuObj?.salePrice) || 0) * 0.78);
        const stockValue = physical * costPrice;

        totalPhysical += physical;
        totalReserved += reserved;
        totalAvailable += available;
        totalStockValue += stockValue;
        if (available <= minStock) lowStockCount += 1;

        const stockStatus = available === 0 ? 'Hết hàng' : available <= minStock ? 'Sắp hết' : 'Đủ hàng';

        return {
          productName: prod?.name || 'Sản phẩm',
          sku: skuObj?.sku || 'SKU',
          shelfLocation: inv.shelfLocation || '—',
          physical,
          reserved,
          available,
          costPrice,
          stockValue,
          stockStatus
        };
      })
      .sort((a, b) => b.stockValue - a.stockValue);

    return {
      reportType: BRANCH_REPORT_TYPES.INVENTORY,
      title: 'Báo Cáo Hàng Hóa & Định Giá Tồn Kho',
      range,
      period: { startDate, endDate },
      generatedAt: new Date(),
      cards: [
        {
          label: 'Tổng giá trị tồn kho (Giá vốn)',
          value: totalStockValue,
          format: 'currency',
          tone: 'emerald',
          subtext: `${inventories.length} mã SKU đang quản lý`
        },
        {
          label: 'Tồn khả dụng / Thực tế',
          value: `${totalAvailable} / ${totalPhysical}`,
          format: 'text',
          tone: 'cyan',
          subtext: `Đang giữ chỗ (Reserved): ${totalReserved}`
        },
        {
          label: 'Cảnh báo sắp hết / hết',
          value: `${lowStockCount} SKU`,
          format: 'text',
          tone: 'amber',
          subtext: 'Dưới định mức tối thiểu'
        },
        {
          label: 'Hàng lỗi / Bảo hành',
          value: `${defectiveCount} / ${warrantyCount}`,
          format: 'text',
          tone: 'blue',
          subtext: 'DEFECTIVE / WARRANTY Serial'
        }
      ],
      columns: [
        { key: 'productName', label: 'Sản phẩm', align: 'left', format: 'text' },
        { key: 'sku', label: 'Mã SKU', align: 'left', format: 'mono' },
        { key: 'shelfLocation', label: 'Vị trí kệ', align: 'center', format: 'mono' },
        { key: 'physical', label: 'Thực tế', align: 'center', format: 'number' },
        { key: 'reserved', label: 'Giữ chỗ', align: 'center', format: 'number' },
        { key: 'available', label: 'Khả dụng', align: 'center', format: 'number' },
        { key: 'costPrice', label: 'Giá vốn', align: 'right', format: 'currency' },
        { key: 'stockValue', label: 'Thành tiền tồn', align: 'right', format: 'currency' },
        { key: 'stockStatus', label: 'Trạng thái', align: 'center', format: 'badge' }
      ],
      rows
    };
  }

  static async buildStaffKpiReport(targetBranchId, range, query, startDate, endDate) {
    const kpiReport = await StaffAnalyticsService.getBranchStaffKpi(targetBranchId, range, query);
    const { summary, ranking } = kpiReport;

    const rows = ranking.map((r) => {
      const target = Number(r.monthlyKpiTarget || 0);
      const rate = Number(r.commissionRate ?? 0.5);
      const kpiPct = target > 0 ? Math.round((r.netRevenue / target) * 100) : 0;
      const estCommission = Math.round((r.netRevenue * rate) / 100);
      return {
        rank: r.rank,
        fullName: r.fullName,
        role: r.role,
        netRevenue: r.netRevenue,
        completedOrders: r.completedOrders,
        posOrdersCount: r.posOrdersCount,
        shiftCount: r.shiftCount,
        warrantyCount: r.warrantyCount,
        avgCustomerRating: r.totalReviewsCount > 0 ? `${r.avgCustomerRating}★ (${r.fiveStarReviewsCount} 5★)` : '—',
        returnRate: r.returnRate,
        monthlyKpiTarget: target,
        kpiPct,
        commissionRate: rate,
        estCommission
      };
    });

    return {
      reportType: BRANCH_REPORT_TYPES.STAFF_KPI,
      title: 'Báo Cáo Hiệu Suất & Hoa Hồng Nhân Viên',
      range,
      period: { startDate, endDate },
      generatedAt: new Date(),
      cards: [
        {
          label: 'Tổng doanh số đội ngũ',
          value: summary.totalTeamRevenue,
          format: 'currency',
          tone: 'emerald',
          subtext: `${summary.activeStaffCount}/${summary.totalStaffCount} nhân sự hoạt động`
        },
        {
          label: 'Tổng đơn hoàn tất',
          value: summary.totalTeamOrders,
          format: 'number',
          tone: 'blue',
          subtext: 'POS + Online chi nhánh'
        },
        {
          label: 'Tổng hoa hồng dự kiến',
          value: summary.totalEstimatedCommission || 0,
          format: 'currency',
          tone: 'cyan',
          subtext: 'Theo tỷ lệ % cá nhân'
        },
        {
          label: 'Top 1 doanh số',
          value: summary.topPerformer?.fullName || '—',
          format: 'text',
          tone: 'amber',
          subtext: summary.topPerformer ? `${Number(summary.topPerformer.netRevenue).toLocaleString('vi-VN')} ₫` : ''
        }
      ],
      columns: [
        { key: 'rank', label: 'Hạng', align: 'center', format: 'number' },
        { key: 'fullName', label: 'Nhân viên', align: 'left', format: 'text' },
        { key: 'netRevenue', label: 'Doanh số thuần', align: 'right', format: 'currency' },
        { key: 'completedOrders', label: 'Đơn hoàn tất', align: 'center', format: 'number' },
        { key: 'shiftCount', label: 'Ca trực', align: 'center', format: 'number' },
        { key: 'warrantyCount', label: 'Bảo hành', align: 'center', format: 'number' },
        { key: 'avgCustomerRating', label: 'Đánh giá', align: 'center', format: 'text' },
        { key: 'kpiPct', label: 'Đạt KPI %', align: 'right', format: 'percent' },
        { key: 'estCommission', label: 'Hoa hồng dự kiến', align: 'right', format: 'currency' }
      ],
      rows
    };
  }

  static async buildFinanceCashReport(branchFilter, range, startDate, endDate) {
    const settlementMatch = branchFilter.branchId
      ? { fulfillingBranchId: branchFilter.branchId }
      : {};

    const [shifts, expenses, settlements] = await Promise.all([
      PosShift.find({
        ...branchFilter,
        openedAt: { $gte: startDate, $lte: endDate }
      })
        .populate('cashierId', 'fullName')
        .sort({ openedAt: -1 })
        .lean(),
      BranchExpense.find({
        ...branchFilter,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .sort({ createdAt: -1 })
        .lean(),
      InterBranchSettlement.find({
        ...settlementMatch,
        createdAt: { $gte: startDate, $lte: endDate }
      }).lean()
    ]);

    const totalCashIn = shifts.reduce(
      (s, sh) => s + (Number(sh.cashSales) || 0) + (Number(sh.cashInTotal) || 0),
      0
    );
    const totalCashOutAndDrops = shifts.reduce(
      (s, sh) =>
        s +
        (Number(sh.cashOutTotal) || 0) +
        (Number(sh.cashRefunds) || 0) +
        (sh.cashDrops || []).reduce((ds, d) => ds + (Number(d.amount) || 0), 0),
      0
    );
    const totalDiscrepancy = shifts.reduce((s, sh) => s + (Number(sh.discrepancy) || 0), 0);
    const totalOpex = expenses
      .filter((e) => e.status === EXPENSE_STATUS.APPROVED)
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const pendingSettlement = settlements
      .filter((st) => st.status === SETTLEMENT_STATUS.PENDING_CLEARING)
      .reduce((s, st) => s + (Number(st.totalPayableToBranch) || 0), 0);

    const rows = [
      ...shifts.map((sh) => ({
        time: sh.openedAt,
        code: sh.shiftCode,
        category: 'Ca Thu Ngân POS',
        actor: sh.cashierId?.fullName || 'Thu ngân',
        status: sh.discrepancy !== 0 ? `${sh.status} (Lệch ${sh.discrepancy})` : sh.status,
        amount: (Number(sh.cashSales) || 0) + (Number(sh.cashInTotal) || 0),
        note: sh.discrepancyNote || 'Thu tiền mặt trong ca'
      })),
      ...expenses.flatMap((ex) => {
        const items = ex.items?.length
          ? ex.items
          : [{ category: ex.category, amount: ex.amount, description: ex.description }];
        return items.map((item, index) => ({
          time: ex.createdAt,
          code: items.length > 1 ? `${ex.expenseCode}-${String(index + 1).padStart(2, '0')}` : ex.expenseCode,
          category: `OPEX • ${item.category}`,
          actor: ex.createdBy?.fullName || 'Quản lý',
          status: ex.status,
          amount: -(Number(item.amount) || 0),
          note: item.description
        }));
      })
    ].sort((a, b) => new Date(b.time) - new Date(a.time));

    return {
      reportType: BRANCH_REPORT_TYPES.FINANCE_CASH,
      title: 'Báo Cáo Tài Chính, Két Tiền & OPEX Chi Nhánh',
      range,
      period: { startDate, endDate },
      generatedAt: new Date(),
      cards: [
        {
          label: 'Thu tiền mặt két ca',
          value: totalCashIn,
          format: 'currency',
          tone: 'emerald',
          subtext: `Chi/hoàn/nộp két: ${totalCashOutAndDrops.toLocaleString('vi-VN')} ₫`
        },
        {
          label: 'Tổng chênh lệch két',
          value: totalDiscrepancy,
          format: 'currency',
          tone: totalDiscrepancy === 0 ? 'cyan' : 'amber',
          subtext: `Trên ${shifts.length} ca làm việc`
        },
        {
          label: 'Chi phí vận hành (OPEX)',
          value: totalOpex,
          format: 'currency',
          tone: 'amber',
          subtext: `${expenses.length} phiếu chi phí`
        },
        {
          label: 'HQ chờ bù trừ chuỗi',
          value: pendingSettlement,
          format: 'currency',
          tone: 'blue',
          subtext: `${settlements.length} chứng từ bù trừ trong kỳ`
        }
      ],
      columns: [
        { key: 'time', label: 'Thời gian', align: 'left', format: 'datetime' },
        { key: 'code', label: 'Mã chứng từ', align: 'left', format: 'mono' },
        { key: 'category', label: 'Khoản mục', align: 'left', format: 'text' },
        { key: 'actor', label: 'Người thực hiện', align: 'left', format: 'text' },
        { key: 'status', label: 'Trạng thái', align: 'center', format: 'badge' },
        { key: 'amount', label: 'Dòng tiền (+/-)', align: 'right', format: 'currency' },
        { key: 'note', label: 'Diễn giải', align: 'left', format: 'text' }
      ],
      rows
    };
  }
}

export default BranchReportService;
