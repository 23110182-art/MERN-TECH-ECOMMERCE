import { Branch } from '../branches/branch.model.js';
import { Order, ORDER_STATUS, PAYMENT_STATUS } from '../orders/order.model.js';
import { TransferRequest, TRANSFER_REQUEST_STATUS } from '../inventory/transferRequest.model.js';
import { ApprovalRequest, APPROVAL_LEVELS, APPROVAL_STATUS } from '../approvals/approval.model.js';
import {
  InterBranchSettlement,
  SETTLEMENT_STATUS
} from '../accounting/interBranchSettlement.model.js';

const REVENUE_MATCH = {
  $or: [
    { orderStatus: { $in: [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED] } },
    {
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED] }
    }
  ]
};

export class HqCommandService {
  static getDateBoundaries(now = new Date()) {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return { now, startOfToday, startOfMonth };
  }

  /** HQ queue: only work awaiting a decision or action from head office. */
  static async getCommandCenter(query = {}) {
    const { now, startOfToday, startOfMonth } = this.getDateBoundaries();
    const pageSize = 10;
    const page = Math.max(1, Number(query.page) || 1);
    const category = String(query.category || 'ALL');
    const offset = (page - 1) * pageSize;
    const getQueuePage = (queueCategory, buildQuery) => {
      if (category !== 'ALL' && category !== queueCategory) return Promise.resolve([]);
      return buildQuery().skip(category === 'ALL' ? 0 : offset).limit(pageSize);
    };
    const branches = await Branch.find({ isActive: true })
      .sort({ isHeadquarter: -1, createdAt: 1 })
      .lean();
    const hqBranchIds = branches
      .filter((branch) => branch.isHeadquarter || branch.isWarehouse || branch.branchCode === 'BR-HQ')
      .map((branch) => branch._id);

    const [todayAgg, mtdAgg, transferRequestDocs, executiveApprovalDocs,
      pendingSettlementDocs, discrepancyDocs, pendingTransferRequests,
      pendingExecutiveApprovals, pendingClearing, unresolvedSettlementDiscrepancies] = await Promise.all([
      Order.aggregate([
        { $match: { createdAt: { $gte: startOfToday, $lte: now }, ...REVENUE_MATCH } },
        { $group: {
          _id: null,
          revenue: { $sum: { $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }] } },
          ordersCount: { $sum: 1 }
        } }
      ]),
      Order.aggregate([
        { $match: { createdAt: { $gte: startOfMonth, $lte: now }, ...REVENUE_MATCH } },
        { $group: {
          _id: '$branchId',
          mtdRevenue: { $sum: { $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }] } },
          mtdOrders: { $sum: 1 }
        } }
      ]),
      getQueuePage('TRANSFER_REQUESTS', () => TransferRequest.find({
        status: TRANSFER_REQUEST_STATUS.PENDING,
        ...(hqBranchIds.length ? { sourceBranchId: { $in: hqBranchIds } } : {})
      }).sort({ createdAt: 1 }).populate('requestingBranchId', 'name branchCode').lean()),
      getQueuePage('EXECUTIVE_APPROVALS', () => ApprovalRequest.find({
        status: APPROVAL_STATUS.PENDING,
        approvalLevel: APPROVAL_LEVELS.EXECUTIVE
      }).sort({ createdAt: 1 }).populate('branchId', 'name branchCode').lean()),
      getQueuePage('SETTLEMENTS', () => InterBranchSettlement.find({
        status: SETTLEMENT_STATUS.PENDING_CLEARING,
        'discrepancyReport.isFlagged': { $ne: true }
      }).sort({ createdAt: 1 })
        .populate('sourceBranchId', 'name branchCode')
        .populate('fulfillingBranchId', 'name branchCode').lean()),
      getQueuePage('SETTLEMENT_DISCREPANCIES', () => InterBranchSettlement.find({
        'discrepancyReport.isFlagged': true,
        'discrepancyReport.resolvedAt': null,
        status: { $ne: SETTLEMENT_STATUS.CANCELLED }
      }).sort({ 'discrepancyReport.reportedAt': 1 })
        .populate('sourceBranchId', 'name branchCode')
        .populate('fulfillingBranchId', 'name branchCode').lean()),
      TransferRequest.countDocuments({ status: TRANSFER_REQUEST_STATUS.PENDING, ...(hqBranchIds.length ? { sourceBranchId: { $in: hqBranchIds } } : {}) }),
      ApprovalRequest.countDocuments({ status: APPROVAL_STATUS.PENDING, approvalLevel: APPROVAL_LEVELS.EXECUTIVE }),
      InterBranchSettlement.countDocuments({ status: SETTLEMENT_STATUS.PENDING_CLEARING, 'discrepancyReport.isFlagged': { $ne: true } }),
      InterBranchSettlement.countDocuments({
        'discrepancyReport.isFlagged': true,
        'discrepancyReport.resolvedAt': null,
        status: { $ne: SETTLEMENT_STATUS.CANCELLED }
      })
    ]);

    const mtdMap = new Map(mtdAgg.map((row) => [String(row._id), row]));
    const retailBranches = branches.filter((branch) => !branch.isHeadquarter && branch.branchCode !== 'BR-HQ');
    const branchSnapshot = retailBranches.map((branch) => {
      const revenue = Number(mtdMap.get(String(branch._id))?.mtdRevenue || 0);
      const target = Number(branch.monthlyRevenueTarget || 0);
      return {
        _id: branch._id,
        branchCode: branch.branchCode,
        name: branch.name,
        region: branch.region || 'KHAC',
        isHeadquarter: Boolean(branch.isHeadquarter || branch.branchCode === 'BR-HQ'),
        monthlyRevenueTarget: target,
        mtdRevenue: revenue,
        mtdOrders: Number(mtdMap.get(String(branch._id))?.mtdOrders || 0),
        mtdProgressPct: target > 0 ? Math.round((revenue / target) * 100) : null
      };
    });

    const queues = [
      {
        id: 'hq-transfer-requests', category: 'TRANSFER_REQUESTS', severity: 'ACTION_REQUIRED',
        title: 'Yêu cầu xin cấp hàng từ kho HQ', count: pendingTransferRequests,
        description: 'Các yêu cầu đang chờ HQ duyệt và điều phối hàng từ kho tổng.',
        actionPath: '/portal/inventory?tab=requests', actionLabel: 'Xem yêu cầu'
      },
      {
        id: 'hq-executive-approvals', category: 'EXECUTIVE_APPROVALS', severity: 'ACTION_REQUIRED',
        title: 'Phê duyệt cấp điều hành', count: pendingExecutiveApprovals,
        description: 'Các yêu cầu có cấp phê duyệt EXECUTIVE đang chờ HQ quyết định.',
        actionPath: '/portal/manager/approvals', actionLabel: 'Mở danh sách duyệt'
      },
      {
        id: 'hq-settlements', category: 'SETTLEMENTS', severity: 'ACTION_REQUIRED',
        title: 'Đối soát chi nhánh với HQ', count: pendingClearing,
        description: 'Các khoản bù trừ đang chờ HQ xác nhận thanh toán cho chi nhánh.',
        actionPath: '/portal/settlements', actionLabel: 'Mở đối soát'
      },
      {
        id: 'hq-settlement-discrepancies', category: 'SETTLEMENT_DISCREPANCIES', severity: 'ACTION_REQUIRED',
        title: 'Chênh lệch đối soát cần HQ giải quyết', count: unresolvedSettlementDiscrepancies,
        description: 'Các báo cáo chênh lệch đã được đánh dấu và chưa ghi nhận giải quyết.',
        actionPath: '/portal/settlements', actionLabel: 'Rà soát đối soát'
      }
    ];

    const activeQueues = queues.filter((queue) => queue.count > 0);
    const totalPendingHqActions = activeQueues.reduce((total, queue) => total + queue.count, 0);
    const nowMs = now.getTime();
    const formatAgeHours = (date) => Math.max(0, Math.floor((nowMs - new Date(date).getTime()) / 3600000));
    const describeTransfer = (request) => ({
      id: String(request._id), reference: request.requestCode,
      branch: request.requestingBranchId?.name || 'Chi nhánh',
      branchCode: request.requestingBranchId?.branchCode || '—',
      summary: `${(request.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0)} sản phẩm · ${(request.items || []).length} SKU`,
      reason: request.reason,
      amount: null, createdAt: request.createdAt, ageHours: formatAgeHours(request.createdAt),
      actionPath: `/portal/inventory?tab=requests&requestId=${request._id}`
    });
    const describeApproval = (request) => ({
      id: String(request._id), reference: request.requestCode,
      branch: request.branchId?.name || 'Chi nhánh',
      branchCode: request.branchId?.branchCode || '—',
      summary: request.type.replaceAll('_', ' '),
      reason: request.reason,
      amount: Number(request.estimatedAmount || 0), createdAt: request.createdAt,
      ageHours: formatAgeHours(request.createdAt),
      actionPath: `/portal/manager/approvals?level=EXECUTIVE&status=PENDING&requestId=${request._id}`
    });
    const describeSettlement = (settlement) => ({
      id: String(settlement._id), reference: settlement.settlementCode,
      branch: settlement.fulfillingBranchId?.name || 'Chi nhánh',
      branchCode: settlement.fulfillingBranchId?.branchCode || '—',
      summary: `Đơn ${settlement.orderCode}`,
      reason: 'Chờ HQ xác nhận khoản thanh toán bù trừ.',
      amount: Number(settlement.totalPayableToBranch || 0), createdAt: settlement.createdAt,
      ageHours: formatAgeHours(settlement.createdAt),
      actionPath: `/portal/settlements?settlementId=${settlement._id}`
    });
    const describeDiscrepancy = (settlement) => ({
      ...describeSettlement(settlement),
      reason: settlement.discrepancyReport?.note || 'Có chênh lệch đối soát cần HQ rà soát.',
      createdAt: settlement.discrepancyReport?.reportedAt || settlement.createdAt,
      ageHours: formatAgeHours(settlement.discrepancyReport?.reportedAt || settlement.createdAt),
      actionPath: `/portal/settlements?settlementId=${settlement._id}`
    });
    activeQueues.forEach((queue) => {
      const docs = {
        'hq-transfer-requests': transferRequestDocs.map(describeTransfer),
        'hq-executive-approvals': executiveApprovalDocs.map(describeApproval),
        'hq-settlements': pendingSettlementDocs.map(describeSettlement),
        'hq-settlement-discrepancies': discrepancyDocs.map(describeDiscrepancy)
      }[queue.id] || [];
      queue.items = docs;
      queue.hasMore = queue.count > docs.length;
      queue.page = category === 'ALL' || category === queue.category ? page : 1;
      queue.pageSize = pageSize;
      queue.totalPages = Math.max(1, Math.ceil(queue.count / pageSize));
    });

    return {
      generatedAt: now.toISOString(),
      summary: {
        activeBranchesCount: branches.length,
        retailBranchesCount: branches.filter((branch) => !branch.isHeadquarter && branch.branchCode !== 'BR-HQ').length,
        todayRevenue: Number(todayAgg[0]?.revenue || 0),
        todayOrdersCount: Number(todayAgg[0]?.ordersCount || 0),
        mtdRevenue: branchSnapshot.reduce((sum, branch) => sum + branch.mtdRevenue, 0),
        pendingHqActions: totalPendingHqActions,
        pendingTransferRequests,
        pendingExecutiveApprovals,
        pendingClearing,
        unresolvedSettlementDiscrepancies
      },
      queues: category === 'ALL' ? activeQueues : activeQueues.filter((queue) => queue.category === category),
      branchSnapshot
    };
  }
}
