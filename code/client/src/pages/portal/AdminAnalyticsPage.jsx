import { useState, useEffect, useCallback } from 'react';
import {
  BarChart3,
  Calendar,
  Store,
} from 'lucide-react';
import RevenueChart from '../../features/analytics/components/RevenueChart';
import BranchPerformanceTable from '../../features/analytics/components/BranchPerformanceTable.jsx';
import PnlBranchDetailDrawer from '../../features/analytics/components/PnlBranchDetailDrawer.jsx';
import ChannelBreakdownPie from '../../features/analytics/components/ChannelBreakdownPie';
import TopProductsTable from '../../features/analytics/components/TopProductsTable';
import { branchService } from '../../features/branches/services/branchService.js';
import {
  analyticsService,
  emptyAnalyticsOverview
} from '../../features/analytics/services/analyticsService.js';
import { hqService } from '../../features/hq/services/hqService.js';

const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const monthRange = (startMonth, endMonth = startMonth) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startMonth || '') || !/^\d{4}-(0[1-9]|1[0-2])$/.test(endMonth || '') || startMonth > endMonth) return null;
  const [startYear, startMonthNumber] = startMonth.split('-').map(Number);
  const [endYear, endMonthNumber] = endMonth.split('-').map(Number);
  const lastDay = new Date(endYear, endMonthNumber, 0).getDate();
  return {
    startDate: `${startYear}-${String(startMonthNumber).padStart(2, '0')}-01`,
    endDate: `${endYear}-${String(endMonthNumber).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    label: startMonth === endMonth ? startMonth : `${startMonth} → ${endMonth}`
  };
};

const resolvePeriod = ({ type, month, quarter, year, startMonth, endMonth }) => {
  if (type === 'ALL') return { label: 'Toàn bộ lịch sử' };
  if (type === 'MONTH') return monthRange(month);
  if (type === 'QUARTER' && /^[1-4]$/.test(String(quarter)) && /^\d{4}$/.test(String(year))) {
    const firstMonth = String((Number(quarter) - 1) * 3 + 1).padStart(2, '0');
    const lastMonth = String(Number(firstMonth) + 2).padStart(2, '0');
    const prefix = String(year);
    return { ...monthRange(`${prefix}-${firstMonth}`, `${prefix}-${lastMonth}`), label: `Quý ${quarter}/${year}` };
  }
  if (type === 'YEAR' && /^\d{4}$/.test(String(year))) return { ...monthRange(`${year}-01`, `${year}-12`), label: `Năm ${year}` };
  if (type === 'QUARTER' || type === 'YEAR') return null;
  return monthRange(startMonth, endMonth);
};

export const AdminAnalyticsPage = () => {
  const [selectedBranch, setSelectedBranch] = useState('ALL');
  const [periodType, setPeriodType] = useState('MONTH');
  const [periodMonth, setPeriodMonth] = useState(currentMonthKey);
  const [periodQuarter, setPeriodQuarter] = useState(String(Math.floor(new Date().getMonth() / 3) + 1));
  const [periodYear, setPeriodYear] = useState(String(new Date().getFullYear()));
  const [customStartMonth, setCustomStartMonth] = useState(currentMonthKey);
  const [customEndMonth, setCustomEndMonth] = useState(currentMonthKey);
  const [appliedPeriodLabel, setAppliedPeriodLabel] = useState(currentMonthKey);
  const [appliedPeriod, setAppliedPeriod] = useState(() => monthRange(currentMonthKey()) || { label: 'Tháng hiện tại' });
  const [branches, setBranches] = useState([]);
  const [analyticsData, setAnalyticsData] = useState(emptyAnalyticsOverview);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [pnlData, setPnlData] = useState(null);
  const [selectedPnlBranch, setSelectedPnlBranch] = useState(null);

  const loadReports = useCallback(async ({ branchId = selectedBranch, period = { label: 'Toàn bộ lịch sử' } } = {}) => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const params = {
        branchId,
        startDate: period.startDate,
        endDate: period.endDate
      };
      const [overview, pnl] = await Promise.all([
        analyticsService.getOverview(params),
        hqService.getConsolidatedPnl(params)
      ]);
      setAnalyticsData(overview);
      setPnlData(pnl);
      setAppliedPeriodLabel(period.label || 'Toàn bộ lịch sử');
      setAppliedPeriod(period);
    } catch (err) {
      setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải dữ liệu phân tích.');
      setAnalyticsData(emptyAnalyticsOverview);
      setPnlData(null);
    } finally {
      setIsLoading(false);
    }
  }, [selectedBranch]);

  useEffect(() => {
    let ignore = false;
    branchService.getBranches().then((list) => {
      if (!ignore && list) {
        setBranches(list);
      }
    }).catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    let ignore = false;
    const period = resolvePeriod({
      type: periodType,
      month: periodMonth,
      quarter: periodQuarter,
      year: periodYear,
      startMonth: customStartMonth,
      endMonth: customEndMonth
    });
    if (!period) {
      Promise.resolve().then(() => {
        if (!ignore) setErrorMsg('Tháng bắt đầu phải nhỏ hơn hoặc bằng tháng kết thúc.');
      });
      return () => {
        ignore = true;
      };
    }
    Promise.resolve().then(() => {
      if (!ignore) {
        loadReports({ branchId: selectedBranch, period });
      }
    });
    return () => {
      ignore = true;
    };
  }, [periodType, periodMonth, periodQuarter, periodYear, customStartMonth, customEndMonth, selectedBranch, loadReports]);

  const retailBranches = branches.filter(
    (branch) => branch.isActive !== false && !branch.isHeadquarter && branch.branchCode !== 'BR-HQ'
  );

  const operationalRowsByBranch = new Map((analyticsData.branchPerformance || []).map((row) => [String(row.branchId), row]));
  const branchPerformanceRows = (pnlData?.branchPnl || [])
    .filter((row) => !row.isHeadquarter && row.branchCode !== 'BR-HQ')
    .map((row) => {
    const operational = operationalRowsByBranch.get(String(row.branchId)) || {};
    return {
      ...row,
      growth: operational.growth,
      returnOrderRate: operational.returnOrderRate,
      refundValueRate: operational.refundValueRate,
      cancelRate: operational.cancelRate,
      targetAchievementPct: operational.targetAchievementPct,
      aovRaw: operational.aovRaw,
      ordersCount: operational.ordersRaw ?? row.ordersCount
    };
  });

  const pnlTotals = pnlData?.totals || {};
  const summaryMetrics = [
    { label: 'Doanh thu thuần', value: pnlTotals.netRevenue },
    { label: 'Lợi nhuận gộp', value: pnlTotals.grossProfit },
    { label: 'OPEX + Hoa hồng', value: Number(pnlTotals.totalOpex || 0) + Number(pnlTotals.estimatedCommission || 0) },
    { label: 'Lợi nhuận ròng (ước tính)', value: pnlTotals.netProfit }
  ];

  return (
    <div className="space-y-5 select-none font-sans text-slate-100">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-400 uppercase tracking-wider mb-1">
            <BarChart3 className="w-4 h-4" />
            <span>Báo Cáo Tài Chính Toàn Chuỗi</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 mt-0.5">
            <h1 className="text-xl font-black text-slate-100 tracking-tight">
              Báo Cáo Doanh Thu &amp; Lãi Lỗ
            </h1>
            <span className="px-2.5 py-0.5 bg-amber-500/15 text-amber-300 border border-amber-500/30 rounded-full text-[11px] font-bold">
              Dữ liệu thực tế • P&amp;L ước tính
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Theo dõi doanh thu, giá vốn, chi phí vận hành và lợi nhuận theo từng chi nhánh hoặc toàn chuỗi
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-500/50 text-rose-300 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      <>
          {/* Filter Bar */}
          <div className="p-3 bg-slate-900 border border-slate-800 rounded-2xl flex flex-wrap items-center gap-2.5 text-xs">
            <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select value={periodType} onChange={(e) => setPeriodType(e.target.value)} className="rounded-md bg-slate-950 px-2 py-1 text-slate-200 focus:outline-none [color-scheme:dark]">
                <option className="bg-slate-900 text-slate-200" value="ALL">Toàn bộ lịch sử</option>
                <option className="bg-slate-900 text-slate-200" value="MONTH">Tháng</option>
                <option className="bg-slate-900 text-slate-200" value="QUARTER">Quý</option>
                <option className="bg-slate-900 text-slate-200" value="YEAR">Năm</option>
                <option className="bg-slate-900 text-slate-200" value="CUSTOM">Khoảng tháng</option>
              </select>
              {periodType === 'MONTH' && <input type="month" value={periodMonth} onChange={(e) => setPeriodMonth(e.target.value)} className="rounded-md bg-slate-950 px-2 py-1 text-slate-200 [color-scheme:dark]" />}
              {periodType === 'QUARTER' && (
                <>
                  <select value={periodQuarter} onChange={(e) => setPeriodQuarter(e.target.value)} className="rounded-md bg-slate-950 px-2 py-1 text-slate-200 [color-scheme:dark]">
                    <option className="bg-slate-900 text-slate-200" value="1">Quý 1</option><option className="bg-slate-900 text-slate-200" value="2">Quý 2</option><option className="bg-slate-900 text-slate-200" value="3">Quý 3</option><option className="bg-slate-900 text-slate-200" value="4">Quý 4</option>
                  </select>
                  <input type="number" min="2000" max="2100" value={periodYear} onChange={(e) => setPeriodYear(e.target.value)} className="w-20 rounded-md bg-slate-950 px-2 py-1 text-slate-200 [color-scheme:dark]" />
                </>
              )}
              {periodType === 'YEAR' && <input type="number" min="2000" max="2100" value={periodYear} onChange={(e) => setPeriodYear(e.target.value)} className="w-20 rounded-md bg-slate-950 px-2 py-1 text-slate-200 [color-scheme:dark]" />}
              {periodType === 'CUSTOM' && (
                <>
                  <input type="month" aria-label="Tháng bắt đầu" value={customStartMonth} onChange={(e) => setCustomStartMonth(e.target.value)} className="rounded-md bg-slate-950 px-2 py-1 text-slate-200 [color-scheme:dark]" />
                  <span className="text-slate-500">đến</span>
                  <input type="month" aria-label="Tháng kết thúc" value={customEndMonth} onChange={(e) => setCustomEndMonth(e.target.value)} className="rounded-md bg-slate-950 px-2 py-1 text-slate-200 [color-scheme:dark]" />
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700">
              <Store className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="rounded-md bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:outline-none cursor-pointer [color-scheme:dark]"
              >
                <option value="ALL" className="bg-slate-900">
                  Chi nhánh: Toàn chuỗi ({retailBranches.length > 0 ? `${retailBranches.length} điểm` : 'Tất cả'})
                </option>
                {retailBranches.map((b) => (
                  <option key={b._id} value={b._id} className="bg-slate-900">
                    {b.branchName || b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {summaryMetrics.map((metric) => (
              <div key={metric.label} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                <div className="text-[11px] uppercase text-slate-400">{metric.label}</div>
                <div className="mt-1 text-xl font-black text-white">{isLoading || !pnlData ? '—' : `${Number(metric.value || 0).toLocaleString('vi-VN')} ₫`}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-12">
              <RevenueChart data={analyticsData.revenueOverTime} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5">
              <ChannelBreakdownPie data={analyticsData.channelData} />
            </div>
            <div className="lg:col-span-7">
              <TopProductsTable data={analyticsData.topProducts} />
            </div>
          </div>

          <BranchPerformanceTable
            rows={branchPerformanceRows}
            periodLabel={appliedPeriodLabel}
            growthLabel={appliedPeriodLabel === 'Toàn bộ lịch sử' ? 'Tăng trưởng 30 ngày' : 'Tăng trưởng kỳ'}
            loading={isLoading || !pnlData}
            onSelectRow={setSelectedPnlBranch}
          />
          <p className="text-[11px] text-slate-500">P&L dùng OPEX đã duyệt và phiếu OUT POS được phân loại là chi phí; không ghi lại cùng khoản chi ở cả hai nguồn.</p>
      </>

      {selectedPnlBranch && (
        <PnlBranchDetailDrawer
          branch={selectedPnlBranch}
          period={appliedPeriod}
          scopeBranchId={selectedBranch}
          onClose={() => setSelectedPnlBranch(null)}
        />
      )}
    </div>
  );
};

export default AdminAnalyticsPage;
