import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Clock,
  TrendingUp,
  AlertTriangle,
  RefreshCw,
  Store,
  Globe,
  ArrowRight,
  ExternalLink,
  FileSpreadsheet
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from 'recharts';
import analyticsService from '../../features/analytics/services/analyticsService.js';
import { branchService } from '../../features/branches/services/branchService.js';
import BranchReportHubTab from '../../features/analytics/components/BranchReportHubTab.jsx';

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;

const DAY_FILTERS = [
  { value: 1, label: 'Hôm nay' },
  { value: 7, label: '7 ngày' },
  { value: 30, label: '30 ngày' },
  { value: 90, label: '90 ngày' }
];

export const BranchAnalyticsPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';
  const myBranchId =
    typeof authUser?.branchId === 'object' ? authUser?.branchId?._id || '' : authUser?.branchId || '';

  const [activeTab, setActiveTab] = useState('BI'); // 'BI' | 'REPORTS'
  const [days, setDays] = useState(30);
  const [velocitySort, setVelocitySort] = useState('UNITS'); // 'UNITS' | 'PROFIT'
  const [selectedBranchId, setSelectedBranchId] = useState(isSuperAdmin ? '' : myBranchId);
  const [branches, setBranches] = useState([]);
  const [data, setData] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const effectiveBranchId = isSuperAdmin ? selectedBranchId : myBranchId;
  const requestKey = `${days}:${effectiveBranchId}:${refreshTick}`;
  const isLoading = loadedKey !== requestKey;

  useEffect(() => {
    let active = true;
    branchService
      .getBranches()
      .then((list) => {
        if (active) setBranches(list || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    analyticsService
      .getBranchStrategy({ days, branchId: effectiveBranchId })
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setErrorMsg('');
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err?.response?.data?.error?.message ||
              err?.response?.data?.message ||
              err?.message ||
              'Lỗi tải dữ liệu chiến lược.'
          );
          setLoadedKey(requestKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [days, effectiveBranchId, requestKey]);

  const omni = data?.omnichannel || {
    totalRevenue: 0,
    posRevenue: 0,
    onlineRevenue: 0,
    posOrders: 0,
    onlineOrders: 0,
    posSharePercent: 0,
    onlineSharePercent: 0
  };
  const peakHours = data?.peakHours || [];
  const dailyTrend = data?.dailyTrend || [];
  const categoryBreakdown = data?.categoryBreakdown || [];
  const salesVelocityRaw = data?.salesVelocity || [];
  const salesVelocity = [...salesVelocityRaw]
    .sort((a, b) =>
      velocitySort === 'PROFIT'
        ? (b.grossProfit || 0) - (a.grossProfit || 0)
        : (b.unitsSold || 0) - (a.unitsSold || 0)
    )
    .slice(0, 12);
  const agingStock = data?.agingStock || [];

  return (
    <div className="space-y-5 font-sans text-slate-100">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-400 mb-1">
            <BarChart3 className="w-4 h-4" />
            <span>Phân Tích &amp; Báo Cáo Vận Hành</span>
          </div>
          <h1 className="text-xl font-black text-white">
            Báo Cáo &amp; Phân Tích Chi Nhánh
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Theo dõi doanh thu tại quầy và online, khung giờ cao điểm, hàng tồn chậm và xuất các mẫu báo cáo chi nhánh
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && branches.length > 0 && (
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 cursor-pointer [color-scheme:dark]"
            >
              <option value="" className="bg-slate-900 text-slate-100">
                Toàn chuỗi
              </option>
              {branches
                .filter((b) => !b.isHeadquarter && b.branchCode !== 'BR-HQ')
                .map((b) => (
                  <option key={b._id} value={b._id} className="bg-slate-900 text-slate-100">
                    {b.name}
                  </option>
                ))}
            </select>
          )}

          {activeTab === 'BI' && (
            <>
              <div className="inline-flex bg-slate-900 border border-slate-800 rounded-xl p-1">
                {DAY_FILTERS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDays(d.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      days === d.value ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                disabled={isLoading}
                className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
                <span>Làm mới</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main 2-Tab Switcher: BI+ vs Report Hub */}
      <div className="inline-flex bg-slate-900 border border-slate-800 rounded-2xl p-1">
        <button
          type="button"
          onClick={() => setActiveTab('BI')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'BI' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Phân Tích Kinh Doanh (BI+)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('REPORTS')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'REPORTS' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Trung Tâm Xuất Báo Cáo (5 Bộ Hồ Sơ)</span>
        </button>
      </div>

      {activeTab === 'REPORTS' ? (
        <BranchReportHubTab
          branchId={effectiveBranchId}
          branchLabel={
            branches.find((b) => String(b._id) === String(effectiveBranchId))?.name ||
            authUser?.branch?.name ||
            'Toàn chuỗi / Chi nhánh'
          }
        />
      ) : (
        <>

      {errorMsg && (
        <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* 5 Strategic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="p-4 rounded-2xl bg-slate-900 border border-emerald-500/30 flex items-center justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs text-slate-400 truncate">Doanh thu đa kênh ({days}d)</p>
              {omni.revenueGrowthPercent !== null && omni.revenueGrowthPercent !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                    omni.revenueGrowthPercent >= 0
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {omni.revenueGrowthPercent >= 0 ? '+' : ''}
                  {omni.revenueGrowthPercent}%
                </span>
              )}
            </div>
            <p className="text-lg font-black font-mono text-emerald-400 mt-1 truncate">{formatVND(omni.totalRevenue)}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{omni.posOrders + omni.onlineOrders} đơn trong kỳ</p>
          </div>
          <TrendingUp className="w-5 h-5 text-emerald-400 shrink-0" />
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-teal-500/30 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Lợi nhuận gộp ({days}d)</p>
            <p className="text-lg font-black font-mono text-teal-300 mt-1 truncate">
              {formatVND(omni.grossProfit || 0)}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Biên lãi gộp: <span className="font-mono font-bold text-teal-300">{omni.grossMarginPercent || 0}%</span>
            </p>
          </div>
          <BarChart3 className="w-5 h-5 text-teal-400 shrink-0" />
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-cyan-500/30 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Tỷ trọng POS vs Online</p>
            <p className="text-base font-black font-mono text-cyan-400 mt-1">
              {omni.posSharePercent}% • {omni.onlineSharePercent}%
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {omni.posOrders} quầy / {omni.onlineOrders} web
            </p>
          </div>
          <div className="flex gap-1 text-cyan-400 shrink-0">
            <Store className="w-4 h-4" />
            <Globe className="w-4 h-4 text-blue-400" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-blue-500/30 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Khung giờ cao điểm</p>
            <p className="text-lg font-black font-mono text-blue-400 mt-1">
              {data?.peakHourSlot?.hourLabel || 'Chưa có'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {data?.peakHourSlot ? `${data.peakHourSlot.totalOrders} đơn trong giờ` : 'Chờ phát sinh'}
            </p>
          </div>
          <Clock className="w-5 h-5 text-blue-400 shrink-0" />
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Tồn kho &gt; 30 ngày</p>
            <p className="text-lg font-black font-mono text-amber-400 mt-1">{agingStock.length} mã SKU</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Cần xả / điều chuyển</p>
          </div>
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
        </div>
      </div>

      {/* 2 Charts: Daily Trend & 24h Peak Hours */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-white">Xu hướng Doanh thu theo ngày (POS vs Online)</h2>
            <p className="text-xs text-slate-400">Biến động doanh thu thuần từng ngày trong kỳ {days} ngày</p>
          </div>
          {dailyTrend.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-500">
              Chưa phát sinh doanh thu trong kỳ đã chọn.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrend} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="posTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="onlineTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.45} vertical={false} />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(v / 1000000)}tr`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '11px',
                      color: '#f8fafc'
                    }}
                    formatter={(val, name) => [
                      formatVND(val),
                      name === 'posRevenue' ? 'Quầy POS' : 'Online B2C'
                    ]}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: '11px' }}
                    formatter={(val) => (val === 'posRevenue' ? 'Quầy POS' : 'Online B2C')}
                  />
                  <Area
                    type="monotone"
                    dataKey="posRevenue"
                    stroke="#06b6d4"
                    strokeWidth={2}
                    fill="url(#posTrendGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="onlineRevenue"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    fill="url(#onlineTrendGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-white">Khung giờ cao điểm 24h (00h – 23h)</h2>
            <p className="text-xs text-slate-400">Số lượng đơn POS &amp; Online theo giờ để tối ưu lịch phân ca</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={peakHours} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.45} vertical={false} />
                <XAxis dataKey="hourLabel" stroke="#94a3b8" fontSize={10} tickLine={false} interval={2} />
                <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '11px',
                    color: '#f8fafc'
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="posOrders" name="Đơn quầy POS" stackId="a" fill="#06b6d4" radius={[0, 0, 0, 0]} />
                <Bar dataKey="onlineOrders" name="Đơn Online B2C" stackId="a" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Category Revenue & Gross Profit Chart */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Cơ cấu Doanh thu &amp; Lợi nhuận gộp theo Danh mục</h2>
            <p className="text-xs text-slate-400">Đánh giá nhóm ngành hàng đóng góp doanh số và biên lãi chủ lực</p>
          </div>
        </div>
        {categoryBreakdown.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-500">
            Chưa phát sinh đơn hàng hoàn tất theo danh mục trong kỳ này.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
            <div className="lg:col-span-2 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryBreakdown} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.45} vertical={false} />
                  <XAxis dataKey="categoryName" stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(v / 1000000)}tr`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '11px',
                      color: '#f8fafc'
                    }}
                    formatter={(val, name) => [
                      formatVND(val),
                      name === 'revenue' ? 'Doanh thu' : 'Lợi nhuận gộp'
                    ]}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: '11px' }}
                    formatter={(val) => (val === 'revenue' ? 'Doanh thu' : 'Lợi nhuận gộp')}
                  />
                  <Bar dataKey="revenue" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="grossProfit" fill="#14b8a6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2 text-xs">
              {categoryBreakdown.map((c) => (
                <div
                  key={c.categoryName}
                  className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-200 truncate">{c.categoryName}</div>
                    <div className="text-[10px] text-slate-400">
                      {c.unitsSold} sản phẩm • Biên lợi nhuận <span className="text-teal-300 font-bold">{c.marginPercent}%</span>
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className="font-bold text-blue-300">{formatVND(c.revenue)}</div>
                    <div className="text-[10px] text-teal-400">Lãi: {formatVND(c.grossProfit)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Velocity & Aging Stock Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Sales Velocity */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Tốc độ bán hàng &amp; Lãi gộp theo SKU</h2>
              <p className="text-xs text-slate-400">Đã trừ hàng trả lại • Tính trên tồn khả dụng thực tế</p>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setVelocitySort('UNITS')}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    velocitySort === 'UNITS' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Theo số lượng
                </button>
                <button
                  type="button"
                  onClick={() => setVelocitySort('PROFIT')}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    velocitySort === 'PROFIT' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Theo Lãi gộp
                </button>
              </div>
              <Link
                to="/portal/inventory?tab=requests"
                className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <span>Xin cấp</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead>
                <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Sản phẩm / SKU</th>
                  <th className="py-3 px-3 text-center">Đã bán / Lãi gộp</th>
                  <th className="py-3 px-3 text-center">Khả dụng</th>
                  <th className="py-3 px-4 text-right">Cảnh báo &amp; Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {salesVelocity.map((v) => (
                  <tr key={v.productSkuId || v.sku} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-bold text-slate-100">{v.productName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {v.sku} • {v.dailyVelocity}/ngày
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono">
                      <div className="font-bold text-emerald-400">{v.unitsSold} SP</div>
                      <div className="text-[10px] text-teal-300">
                        +{formatVND(v.grossProfit || 0)} ({v.marginPercent || 0}%)
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-200">{v.currentStock}</td>
                    <td className="py-2.5 px-4 text-right space-y-1">
                      <div>
                        {v.restockAlert ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                            Cần xin nhập ({v.daysOfSupply ?? 0}d)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                            Đủ ~{v.daysOfSupply ?? '—'} ngày
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-1.5 text-[10px]">
                        <Link
                          to={`/portal/inventory?tab=stock&search=${encodeURIComponent(v.sku || '')}`}
                          className="text-cyan-400 hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>Xem kho</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </Link>
                        {v.restockAlert && (
                          <>
                            <span className="text-slate-600">•</span>
                            <Link to="/portal/inventory?tab=requests" className="text-amber-300 hover:underline font-semibold">
                              Xin nhập ngay
                            </Link>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {salesVelocity.length === 0 && (
                  <tr>
                    <td colSpan="4" className="py-8 text-center text-slate-500">
                      Chưa có dữ liệu bán hàng trong kỳ.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Aging Stock (> 30 days) */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Hàng tồn kho lưu lâu (&gt; 30 ngày)</h2>
              <p className="text-xs text-slate-400">Ưu tiên điều chuyển sang chi nhánh khác hoặc đẩy bán</p>
            </div>
            <Link
              to="/portal/inventory?tab=transfers"
              className="px-2.5 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/30 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
            >
              <span>Điều chuyển kho</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead>
                <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Sản phẩm / SKU</th>
                  <th className="py-3 px-3 text-center">Số lượng tồn lâu</th>
                  <th className="py-3 px-4 text-right">Tuổi tồn &amp; Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {agingStock.map((a) => (
                  <tr key={a.productSkuId || a.sku} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-bold text-slate-100">{a.productName}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {a.sku} {a.sampleSerials?.length ? `• ${a.sampleSerials.join(', ')}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-400">{a.agedQuantity}</td>
                    <td className="py-2.5 px-4 text-right space-y-1">
                      <div className="font-mono font-bold text-rose-400">{a.ageDays} ngày</div>
                      <div className="flex items-center justify-end gap-1.5 text-[10px]">
                        <Link
                          to={`/portal/inventory?tab=stock&search=${encodeURIComponent(a.sku || '')}`}
                          className="text-cyan-400 hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>Xem Serial</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </Link>
                        <span className="text-slate-600">•</span>
                        <Link to="/portal/inventory?tab=transfers" className="text-amber-300 hover:underline font-semibold">
                          Xuất chuyển
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
                {agingStock.length === 0 && (
                  <tr>
                    <td colSpan="3" className="py-8 text-center text-slate-500">
                      Tuyệt vời! Không có hàng tồn kho lưu quá 30 ngày.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
};

export default BranchAnalyticsPage;
