import mongoose from 'mongoose';
import { Order, ORDER_STATUS, ORDER_TYPES } from '../orders/order.model.js';
import { PosShift } from '../shifts/posShift.model.js';
import { WarrantyTicket } from '../warranty/warranty.model.js';
import { OrderReview } from '../reviews/orderReview.model.js';
import { ApprovalRequest } from '../approvals/approval.model.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { AppError } from '../../utils/appError.js';

const VALID_RANGES = new Set(['today', '7d', '30d', 'month', 'quarter', 'custom']);

export class StaffAnalyticsService {
  /**
   * Chuẩn hóa khoảng thời gian lọc báo cáo cá nhân
   */
  static resolveDateRange(range = '7d', query = {}) {
    const normalized = VALID_RANGES.has(range) ? range : '7d';
    const endDate = new Date();
    const todayVnStr = endDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const [vnYear, vnMonth] = todayVnStr.split('-').map(Number);
    const pad = (n) => String(n).padStart(2, '0');
    const vnDayStart = (dateStr) => new Date(`${dateStr}T00:00:00.000+07:00`);
    const todayStart = vnDayStart(todayVnStr);

    if (normalized === '7d') {
      return {
        range: normalized,
        startDate: new Date(todayStart.getTime() - 6 * 86400000),
        endDate
      };
    }
    if (normalized === '30d') {
      return {
        range: normalized,
        startDate: new Date(todayStart.getTime() - 29 * 86400000),
        endDate
      };
    }
    if (normalized === 'month') {
      const [yStr, mStr] = String(query.month || '').split('-');
      const year = Number(yStr) || vnYear;
      const monthNum = Math.min(12, Math.max(1, Number(mStr) || vnMonth));
      const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
      return {
        range: normalized,
        startDate: new Date(`${year}-${pad(monthNum)}-01T00:00:00.000+07:00`),
        endDate: new Date(`${year}-${pad(monthNum)}-${pad(lastDay)}T23:59:59.999+07:00`)
      };
    }
    if (normalized === 'quarter') {
      const year = Number(query.year) || vnYear;
      const q = Math.min(4, Math.max(1, Number(query.quarter) || Math.floor((vnMonth - 1) / 3) + 1));
      const startMonth = (q - 1) * 3 + 1;
      const endMonth = q * 3;
      const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
      return {
        range: normalized,
        startDate: new Date(`${year}-${pad(startMonth)}-01T00:00:00.000+07:00`),
        endDate: new Date(`${year}-${pad(endMonth)}-${pad(lastDay)}T23:59:59.999+07:00`)
      };
    }

    if (normalized === 'custom') {
      const start = query.startDate ? new Date(query.startDate) : new Date(todayStart.getTime() - 6 * 86400000);
      let end = query.endDate ? new Date(query.endDate) : new Date();
      if (query.endDate && !String(query.endDate).includes('T') && !Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
      }
      return {
        range: normalized,
        startDate: Number.isNaN(start.getTime()) ? new Date(todayStart.getTime() - 6 * 86400000) : start,
        endDate: Number.isNaN(end.getTime()) ? new Date() : end
      };
    }

    return { range: normalized, startDate: todayStart, endDate };
  }

  /**
   * Thống kê doanh số & giao dịch cá nhân nghiêm ngặt theo staffId === userId (UC-POS-14)
   */
  static async getMyPerformance(userId, rawRange = '7d', query = {}) {
    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      throw new AppError('Không xác định được tài khoản nhân viên.', 401, 'UNAUTHORIZED');
    }

    const { range, startDate, endDate } = this.resolveDateRange(rawRange, query);
    const staffObjectId = new mongoose.Types.ObjectId(userId);

    const completedOrderMatch = {
      staffId: staffObjectId,
      orderStatus: { $in: [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED] },
      createdAt: { $gte: startDate, $lte: endDate }
    };

    const [kpiAgg, dailyChartAgg, categoryAgg, shiftCount, warrantyCount, recentOrders, reviewAgg, returnAgg, staffProfile] = await Promise.all([
      Order.aggregate([
        { $match: completedOrderMatch },
        {
          $project: {
            orderType: 1,
            netRevenue: {
              $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }]
            }
          }
        },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: '$netRevenue' },
            completedOrders: { $sum: 1 },
            posOrdersCount: {
              $sum: { $cond: [{ $eq: ['$orderType', ORDER_TYPES.POS_STORE] }, 1, 0] }
            }
          }
        }
      ]),
      Order.aggregate([
        { $match: completedOrderMatch },
        {
          $project: {
            dayKey: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$createdAt',
                timezone: 'Asia/Ho_Chi_Minh'
              }
            },
            label: {
              $dateToString: {
                format: '%d/%m',
                date: '$createdAt',
                timezone: 'Asia/Ho_Chi_Minh'
              }
            },
            netRevenue: {
              $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }]
            }
          }
        },
        {
          $group: {
            _id: '$dayKey',
            day: { $first: '$label' },
            revenue: { $sum: '$netRevenue' },
            ordersCount: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } }
      ]),
      Order.aggregate([
        { $match: completedOrderMatch },
        { $unwind: '$items' },
        {
          $lookup: {
            from: 'products',
            localField: 'items.productId',
            foreignField: '_id',
            as: 'productDoc'
          }
        },
        {
          $lookup: {
            from: 'categories',
            localField: 'productDoc.categoryId',
            foreignField: '_id',
            as: 'categoryDoc'
          }
        },
        {
          $project: {
            categoryName: {
              $ifNull: [{ $arrayElemAt: ['$categoryDoc.name', 0] }, 'Sản phẩm công nghệ']
            },
            itemRevenue: {
              $multiply: [
                { $ifNull: ['$items.unitPrice', 0] },
                {
                  $max: [
                    0,
                    { $subtract: [{ $ifNull: ['$items.quantity', 1] }, { $ifNull: ['$items.returnedQuantity', 0] }] }
                  ]
                }
              ]
            },
            itemQty: {
              $max: [
                0,
                { $subtract: [{ $ifNull: ['$items.quantity', 1] }, { $ifNull: ['$items.returnedQuantity', 0] }] }
              ]
            }
          }
        },
        {
          $group: {
            _id: '$categoryName',
            revenue: { $sum: '$itemRevenue' },
            units: { $sum: '$itemQty' }
          }
        },
        { $sort: { revenue: -1 } },
        { $limit: 5 }
      ]),
      PosShift.countDocuments({
        cashierId: staffObjectId,
        openedAt: { $gte: startDate, $lte: endDate }
      }),
      WarrantyTicket.countDocuments({
        staffId: staffObjectId,
        createdAt: { $gte: startDate, $lte: endDate }
      }),
      Order.find({
        staffId: staffObjectId,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('orderCode orderType orderStatus paymentMethod paymentStatus totalAmount refundedAmount customerInfo items.productName items.quantity createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      OrderReview.aggregate([
        {
          $match: {
            staffId: staffObjectId,
            createdAt: { $gte: startDate, $lte: endDate }
          }
        },
        {
          $group: {
            _id: null,
            totalReviewsCount: { $sum: 1 },
            fiveStarReviewsCount: { $sum: { $cond: [{ $eq: ['$rating', 5] }, 1, 0] } },
            avgRating: { $avg: '$rating' }
          }
        }
      ]),
      Order.aggregate([
        {
          $match: {
            staffId: staffObjectId,
            createdAt: { $gte: startDate, $lte: endDate },
            $or: [
              { orderStatus: { $in: [ORDER_STATUS.PARTIALLY_RETURNED, ORDER_STATUS.RETURNED] } },
              { refundedAmount: { $gt: 0 } }
            ]
          }
        },
        {
          $group: {
            _id: null,
            returnedOrdersCount: { $sum: 1 },
            returnedAmount: { $sum: { $ifNull: ['$refundedAmount', 0] } }
          }
        }
      ]),
      User.findById(staffObjectId).select('monthlyKpiTarget commissionRate').lean()
    ]);

    const kpiRaw = kpiAgg[0] || {
      totalRevenue: 0,
      completedOrders: 0,
      posOrdersCount: 0
    };
    const avgOrderValue =
      kpiRaw.completedOrders > 0 ? Math.round(kpiRaw.totalRevenue / kpiRaw.completedOrders) : 0;

    const totalCategoryRev = categoryAgg.reduce((sum, c) => sum + (c.revenue || 0), 0);
    const categoryBreakdown = categoryAgg.map((c) => ({
      name: c._id,
      revenue: c.revenue,
      units: c.units,
      percentage: totalCategoryRev > 0 ? Math.round((c.revenue / totalCategoryRev) * 100) : 0
    }));

    const reviewRaw = reviewAgg[0] || {
      totalReviewsCount: 0,
      fiveStarReviewsCount: 0,
      avgRating: 0
    };
    const avgCustomerRating =
      reviewRaw.totalReviewsCount > 0 ? Number(Number(reviewRaw.avgRating || 0).toFixed(1)) : 0;

    const returnRaw = returnAgg[0] || { returnedOrdersCount: 0, returnedAmount: 0 };
    const monthlyKpiTarget = Number(staffProfile?.monthlyKpiTarget || 0);
    const commissionRate = Number(staffProfile?.commissionRate ?? 0.5);
    const kpiAchievementPercent =
      monthlyKpiTarget > 0 ? Number(((kpiRaw.totalRevenue / monthlyKpiTarget) * 100).toFixed(1)) : 0;
    const estimatedCommission = Math.round(kpiRaw.totalRevenue * (commissionRate / 100));

    return {
      range,
      period: { startDate, endDate },
      kpis: {
        totalRevenue: kpiRaw.totalRevenue,
        completedOrders: kpiRaw.completedOrders,
        posOrdersCount: kpiRaw.posOrdersCount,
        avgOrderValue,
        shiftCount,
        warrantyCount,
        returnedOrdersCount: returnRaw.returnedOrdersCount,
        returnedAmount: returnRaw.returnedAmount,
        monthlyKpiTarget,
        commissionRate,
        kpiAchievementPercent,
        estimatedCommission,
        totalReviewsCount: reviewRaw.totalReviewsCount,
        fiveStarReviewsCount: reviewRaw.fiveStarReviewsCount,
        avgCustomerRating
      },
      dailyChart: dailyChartAgg.map((d) => ({
        day: d.day,
        revenue: d.revenue,
        ordersCount: d.ordersCount
      })),
      categoryBreakdown,
      recentOrders
    };
  }

  /**
   * Bảng xếp hạng KPI hiệu suất nhân sự theo chi nhánh (UC-BM-02)
   */
  static async getBranchStaffKpi(targetBranchId = null, rawRange = '7d', query = {}) {
    const { range, startDate, endDate } = this.resolveDateRange(rawRange, query);

    const staffFilter = {
      role: { $in: [USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER] }
    };
    if (targetBranchId) {
      if (!mongoose.Types.ObjectId.isValid(targetBranchId)) {
        throw new AppError('Mã chi nhánh không hợp lệ.', 400, 'INVALID_BRANCH_ID');
      }
      staffFilter.branchId = new mongoose.Types.ObjectId(targetBranchId);
    }

    const staffList = await User.find(staffFilter)
      .select('fullName email phone role isActive branchId monthlyKpiTarget commissionRate')
      .populate('branchId', 'name branchCode')
      .lean();

    if (!staffList.length) {
      return {
        range,
        period: { startDate, endDate },
        summary: {
          totalTeamRevenue: 0,
          totalTeamOrders: 0,
          activeStaffCount: 0,
          topPerformer: null
        },
        ranking: []
      };
    }

    const staffIds = staffList.map((u) => u._id);

    const [orderStatsAgg, shiftStatsAgg, warrantyStatsAgg, reviewStatsAgg] = await Promise.all([
      Order.aggregate([
        {
          $match: {
            staffId: { $in: staffIds },
            createdAt: { $gte: startDate, $lte: endDate },
            orderStatus: {
              $in: [
                ORDER_STATUS.COMPLETED,
                ORDER_STATUS.PARTIALLY_RETURNED,
                ORDER_STATUS.RETURNED
              ]
            }
          }
        },
        {
          $project: {
            staffId: 1,
            orderType: 1,
            orderStatus: 1,
            netRevenue: {
              $cond: [
                { $in: ['$orderStatus', [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED]] },
                { $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }] },
                0
              ]
            }
          }
        },
        {
          $group: {
            _id: '$staffId',
            netRevenue: { $sum: '$netRevenue' },
            completedOrders: {
              $sum: {
                $cond: [
                  { $in: ['$orderStatus', [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED]] },
                  1,
                  0
                ]
              }
            },
            posOrdersCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$orderType', ORDER_TYPES.POS_STORE] },
                      { $in: ['$orderStatus', [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED]] }
                    ]
                  },
                  1,
                  0
                ]
              }
            },
            returnedOrdersCount: {
              $sum: {
                $cond: [
                  { $in: ['$orderStatus', [ORDER_STATUS.PARTIALLY_RETURNED, ORDER_STATUS.RETURNED]] },
                  1,
                  0
                ]
              }
            },
            totalHandledOrders: { $sum: 1 }
          }
        }
      ]),
      PosShift.aggregate([
        {
          $match: {
            cashierId: { $in: staffIds },
            openedAt: { $gte: startDate, $lte: endDate }
          }
        },
        { $group: { _id: '$cashierId', shiftCount: { $sum: 1 } } }
      ]),
      WarrantyTicket.aggregate([
        {
          $match: {
            staffId: { $in: staffIds },
            createdAt: { $gte: startDate, $lte: endDate }
          }
        },
        { $group: { _id: '$staffId', warrantyCount: { $sum: 1 } } }
      ]),
      OrderReview.aggregate([
        {
          $match: {
            staffId: { $in: staffIds },
            createdAt: { $gte: startDate, $lte: endDate }
          }
        },
        {
          $group: {
            _id: '$staffId',
            totalReviewsCount: { $sum: 1 },
            fiveStarReviewsCount: { $sum: { $cond: [{ $eq: ['$rating', 5] }, 1, 0] } },
            ratingSum: { $sum: '$rating' }
          }
        }
      ])
    ]);

    const orderMap = new Map(orderStatsAgg.map((o) => [o._id.toString(), o]));
    const shiftMap = new Map(shiftStatsAgg.map((s) => [s._id.toString(), s.shiftCount]));
    const warrantyMap = new Map(warrantyStatsAgg.map((w) => [w._id.toString(), w.warrantyCount]));
    const reviewMap = new Map(reviewStatsAgg.map((r) => [r._id.toString(), r]));

    const ranking = staffList
      .map((member) => {
        const key = member._id.toString();
        const oStat = orderMap.get(key) || {
          netRevenue: 0,
          completedOrders: 0,
          posOrdersCount: 0,
          returnedOrdersCount: 0,
          totalHandledOrders: 0
        };
        const avgOrderValue =
          oStat.completedOrders > 0 ? Math.round(oStat.netRevenue / oStat.completedOrders) : 0;
        const returnRate =
          oStat.totalHandledOrders > 0
            ? Number(((oStat.returnedOrdersCount / oStat.totalHandledOrders) * 100).toFixed(1))
            : 0;

        const rStat = reviewMap.get(key) || {
          totalReviewsCount: 0,
          fiveStarReviewsCount: 0,
          ratingSum: 0
        };
        const avgCustomerRating =
          rStat.totalReviewsCount > 0
            ? Number((rStat.ratingSum / rStat.totalReviewsCount).toFixed(1))
            : 0;

        return {
          staffId: member._id,
          fullName: member.fullName,
          email: member.email,
          phone: member.phone,
          role: member.role,
          isActive: member.isActive,
          branchName: member.branchId?.name || 'Chi nhánh',
          netRevenue: oStat.netRevenue,
          completedOrders: oStat.completedOrders,
          posOrdersCount: oStat.posOrdersCount,
          returnedOrdersCount: oStat.returnedOrdersCount,
          avgOrderValue,
          returnRate,
          shiftCount: shiftMap.get(key) || 0,
          warrantyCount: warrantyMap.get(key) || 0,
          totalReviewsCount: rStat.totalReviewsCount,
          fiveStarReviewsCount: rStat.fiveStarReviewsCount,
          avgCustomerRating,
          monthlyKpiTarget: Number(member.monthlyKpiTarget || 0),
          commissionRate: Number(member.commissionRate ?? 0.5)
        };
      })
      .sort((a, b) => b.netRevenue - a.netRevenue || b.completedOrders - a.completedOrders)
      .map((row, index) => ({ ...row, rank: index + 1 }));

    const totalTeamRevenue = ranking.reduce((sum, r) => sum + r.netRevenue, 0);
    const totalTeamOrders = ranking.reduce((sum, r) => sum + r.completedOrders, 0);
    const totalTeamReviews = ranking.reduce((sum, r) => sum + r.totalReviewsCount, 0);
    const totalTeamFiveStarReviews = ranking.reduce((sum, r) => sum + r.fiveStarReviewsCount, 0);
    const totalEstimatedCommission = ranking.reduce(
      (sum, r) => sum + Math.round((Number(r.netRevenue || 0) * Number(r.commissionRate ?? 0.5)) / 100),
      0
    );
    const activeStaffCount = staffList.filter((s) => s.isActive).length;

    return {
      range,
      period: { startDate, endDate },
      summary: {
        totalTeamRevenue,
        totalTeamOrders,
        totalTeamReviews,
        totalTeamFiveStarReviews,
        totalEstimatedCommission,
        activeStaffCount,
        totalStaffCount: staffList.length,
        topPerformer: ranking[0] || null
      },
      ranking
    };
  }

  /**
   * Hồ sơ chi tiết hiệu suất 1 nhân viên: xu hướng 6 tháng + drill-down đơn hàng, ca trực, bảo hành, đánh giá, phê duyệt
   */
  static async getBranchStaffDetail(staffId, rawRange = '7d', query = {}, currentUser = null) {
    if (!staffId || !mongoose.Types.ObjectId.isValid(staffId)) {
      throw new AppError('Mã nhân viên không hợp lệ.', 400, 'INVALID_STAFF_ID');
    }

    const staff = await User.findById(staffId)
      .select('fullName email phone role isActive branchId monthlyKpiTarget commissionRate')
      .populate('branchId', 'name branchCode')
      .lean();

    if (!staff || ![USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER].includes(staff.role)) {
      throw new AppError('Không tìm thấy nhân sự thuộc chi nhánh.', 404, 'STAFF_NOT_FOUND');
    }

    if (currentUser?.role === USER_ROLES.BRANCH_MANAGER) {
      const managerBranchId = currentUser.branchId?._id?.toString() || currentUser.branchId?.toString();
      const targetBranchId = staff.branchId?._id?.toString() || staff.branchId?.toString();
      if (!managerBranchId || targetBranchId !== managerBranchId) {
        throw new AppError('Bạn không có quyền xem chi tiết nhân sự chi nhánh khác.', 403, 'CROSS_BRANCH_FORBIDDEN');
      }
    }

    const { range, startDate, endDate } = this.resolveDateRange(rawRange, query);
    const staffObjectId = new mongoose.Types.ObjectId(staffId);

    // Tạo danh sách 6 tháng gần nhất theo Asia/Ho_Chi_Minh
    const nowVnStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const [curY, curM] = nowVnStr.split('-').map(Number);
    const monthsMeta = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(curY, curM - 1 - i, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const monthKey = `${y}-${String(m).padStart(2, '0')}`;
      monthsMeta.push({ monthKey, label: `T${m}/${String(y).slice(-2)}` });
    }
    const sixMonthsStart = new Date(`${monthsMeta[0].monthKey}-01T00:00:00.000+07:00`);

    const [monthlyAgg, orders, shifts, warranties, reviews, approvals] = await Promise.all([
      Order.aggregate([
        {
          $match: {
            staffId: staffObjectId,
            orderStatus: { $in: [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED] },
            createdAt: { $gte: sixMonthsStart }
          }
        },
        {
          $project: {
            monthKey: {
              $dateToString: {
                format: '%Y-%m',
                date: '$createdAt',
                timezone: 'Asia/Ho_Chi_Minh'
              }
            },
            netRevenue: {
              $max: [0, { $subtract: ['$totalAmount', { $ifNull: ['$refundedAmount', 0] }] }]
            }
          }
        },
        {
          $group: {
            _id: '$monthKey',
            netRevenue: { $sum: '$netRevenue' },
            ordersCount: { $sum: 1 }
          }
        }
      ]),
      Order.find({
        staffId: staffObjectId,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('orderCode orderType orderStatus paymentMethod totalAmount refundedAmount customerInfo.fullName createdAt')
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
      PosShift.find({
        cashierId: staffObjectId,
        openedAt: { $gte: startDate, $lte: endDate }
      })
        .select('shiftCode status openingBalance cashSales expectedEndingBalance actualEndingBalance discrepancy discrepancyResolution.status openedAt closedAt')
        .sort({ openedAt: -1 })
        .limit(25)
        .lean(),
      WarrantyTicket.find({
        staffId: staffObjectId,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('ticketCode serialNumber status customerInfo.fullName issueDescription createdAt')
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
      OrderReview.find({
        staffId: staffObjectId,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('rating comment orderCode createdAt')
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
      ApprovalRequest.find({
        'requestedBy.userId': staffObjectId,
        createdAt: { $gte: startDate, $lte: endDate }
      })
        .select('requestCode type status estimatedAmount targetCode reason createdAt')
        .sort({ createdAt: -1 })
        .limit(25)
        .lean()
    ]);

    const monthlyMap = new Map(monthlyAgg.map((m) => [m._id, m]));
    const history6Months = monthsMeta.map((meta, idx) => {
      const found = monthlyMap.get(meta.monthKey) || { netRevenue: 0, ordersCount: 0 };
      const prev = idx > 0 ? monthlyMap.get(monthsMeta[idx - 1].monthKey)?.netRevenue || 0 : 0;
      const growthPct = prev > 0 ? Number((((found.netRevenue - prev) / prev) * 100).toFixed(1)) : null;
      return {
        monthKey: meta.monthKey,
        label: meta.label,
        netRevenue: found.netRevenue,
        ordersCount: found.ordersCount,
        growthPct
      };
    });

    const prev3 = history6Months.slice(2, 5); // 3 tháng trước tháng hiện tại
    const avg3MonthsRevenue = prev3.length
      ? Math.round(prev3.reduce((s, x) => s + x.netRevenue, 0) / prev3.length)
      : 0;
    const lastMonthRevenue = history6Months[4]?.netRevenue || 0;
    const baseForSuggestion = lastMonthRevenue > 0 ? lastMonthRevenue : avg3MonthsRevenue;

    return {
      range,
      period: { startDate, endDate },
      staff,
      history6Months,
      kpiBenchmark: {
        lastMonthRevenue,
        avg3MonthsRevenue,
        suggested10Pct: Math.round(baseForSuggestion * 1.1),
        suggested15Pct: Math.round(avg3MonthsRevenue * 1.15)
      },
      orders,
      shifts,
      warranties,
      reviews,
      approvals
    };
  }
}

export default StaffAnalyticsService;
