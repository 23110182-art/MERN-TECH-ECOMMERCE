import { useState, useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';
import {
  Users,
  Trophy,
  UserPlus,
  Search,
  Lock,
  Unlock,
  Edit2,
  RefreshCw,
  TrendingUp,
  ShoppingBag,
  Award,
  CheckCircle2,
  AlertCircle,
  Star,
  Calendar,
  Download
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Legend,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { userService } from '../../features/users/services/userService.js';
import { analyticsService } from '../../features/analytics/services/analyticsService.js';
import { branchService } from '../../features/branches/services/branchService.js';
import UserFormModal from '../../features/users/components/UserFormModal.jsx';
import StaffDetailDrawer from '../../features/analytics/components/StaffDetailDrawer.jsx';

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;
const getErrMsg = (err, fallback = 'Đã xảy ra lỗi.') =>
  err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || fallback;

const PIE_COLORS = ['#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#a855f7', '#ec4899'];

const RANGE_OPTIONS = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày qua' },
  { id: '30d', label: '30 ngày qua' },
  { id: 'month', label: 'Tháng này' },
  { id: 'quarter', label: 'Quý này' },
  { id: 'custom', label: 'Tùy chỉnh' }
];

export const BranchStaffPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';
  const managerBranchId =
    typeof authUser?.branchId === 'object' ? authUser?.branchId?._id || '' : authUser?.branchId || '';

  const [activeTab, setActiveTab] = useState('KPI'); // 'KPI' | 'STAFF'
  const [range, setRange] = useState('7d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState(isSuperAdmin ? '' : managerBranchId);
  const [branches, setBranches] = useState([]);
  const [kpiData, setKpiData] = useState(null);
  const [staffList, setStaffList] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [detailStaff, setDetailStaff] = useState(null);
  const [kpiModalStaff, setKpiModalStaff] = useState(null);
  const [kpiBenchmarkData, setKpiBenchmarkData] = useState(null);
  const [loadingKpiBenchmark, setLoadingKpiBenchmark] = useState(false);
  const [kpiTargetInput, setKpiTargetInput] = useState(0);
  const [commissionRateInput, setCommissionRateInput] = useState(0.5);
  const [savingKpi, setSavingKpi] = useState(false);
  const [kpiError, setKpiError] = useState('');
  const [confirmStatusUser, setConfirmStatusUser] = useState(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [toast, setToast] = useState(null);

  const effectiveBranchId = isSuperAdmin ? selectedBranchId : managerBranchId;
  const requestKey = `${range}:${customStart}:${customEnd}:${effectiveBranchId}:${refreshTick}`;
  const isLoading = loadedKey !== requestKey;

  const notify = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    let active = true;
    branchService
      .getBranches()
      .then((list) => {
        if (active) setBranches(list || []);
      })
      .catch(() => {
        if (active) setBranches([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const userParams = effectiveBranchId ? { branchId: effectiveBranchId, limit: 100 } : { limit: 100 };

    Promise.all([
      analyticsService.getBranchStaffKpi({
        range,
        branchId: effectiveBranchId,
        startDate: customStart,
        endDate: customEnd
      }),
      userService.getUsers(userParams)
    ])
      .then(([kpiRes, usersRes]) => {
        if (!cancelled) {
          setKpiData(kpiRes);
          setStaffList(Array.isArray(usersRes) ? usersRes : []);
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          notify('error', getErrMsg(err, 'Lỗi tải dữ liệu nhân sự.'));
          setLoadedKey(requestKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [range, customStart, customEnd, effectiveBranchId, requestKey]);

  const openKpiModal = (row) => {
    setKpiModalStaff(row);
    setKpiTargetInput(Number(row.monthlyKpiTarget || 0));
    setCommissionRateInput(Number(row.commissionRate ?? 0.5));
    setKpiError('');
    setKpiBenchmarkData(null);
    setLoadingKpiBenchmark(true);
    analyticsService
      .getBranchStaffDetail(row.staffId, { range: 'month' })
      .then((res) => setKpiBenchmarkData(res))
      .catch(() => setKpiBenchmarkData(null))
      .finally(() => setLoadingKpiBenchmark(false));
  };

  const handleCreateUser = async (payload) => {
    await userService.createUser(payload);
    notify('success', 'Đã khởi tạo tài khoản nhân viên mới thành công.');
    setRefreshTick((t) => t + 1);
  };

  const handleUpdateUser = async (id, payload) => {
    await userService.updateUser(id, payload);
    notify('success', 'Đã cập nhật thông tin nhân viên.');
    setRefreshTick((t) => t + 1);
  };

  const handleToggleStatus = async (member) => {
    const nextActive = !member.isActive;
    setTogglingStatus(true);
    try {
      await userService.toggleUserStatus(member._id, nextActive);
      notify(
        'success',
        nextActive
          ? `Đã mở khóa tài khoản ${member.fullName}.`
          : `Đã tạm khóa tài khoản ${member.fullName} và thu hồi phiên đăng nhập.`
      );
      setConfirmStatusUser(null);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      notify('error', getErrMsg(err, 'Không thể thay đổi trạng thái.'));
    } finally {
      setTogglingStatus(false);
    }
  };

  const filteredStaff = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return staffList.filter((u) => {
      const matchRole = ['STAFF', 'SHIPPER', 'BRANCH_MANAGER'].includes(u.role);
      const matchStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && u.isActive) ||
        (statusFilter === 'LOCKED' && !u.isActive);
      const matchSearch =
        !q ||
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.includes(q);
      return matchRole && matchStatus && matchSearch;
    });
  }, [staffList, searchTerm, statusFilter]);

  const summary = kpiData?.summary || {
    totalTeamRevenue: 0,
    totalTeamOrders: 0,
    activeStaffCount: 0,
    totalStaffCount: 0,
    topPerformer: null
  };
  const ranking = kpiData?.ranking || [];

  const handleExportCsv = () => {
    if (!ranking.length) {
      notify('error', 'Không có dữ liệu nhân sự để xuất CSV.');
      return;
    }
    const headers = [
      'Hạng',
      'Họ tên',
      'Email',
      'Vai trò',
      'Trạng thái',
      'Doanh số thuần (VND)',
      'Đơn hoàn tất',
      'Đơn POS',
      'Đơn Online',
      'Giá trị TB (VND)',
      'Số ca trực',
      'Số ca bảo hành',
      'Đánh giá 5 sao',
      'Điểm TB',
      'Tỷ lệ hoàn (%)',
      'Mục tiêu KPI tháng (VND)',
      'Đạt KPI (%)',
      'Tỷ lệ hoa hồng (%)',
      'Hoa hồng dự kiến (VND)'
    ];
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = ranking.map((row) => {
      const target = Number(row.monthlyKpiTarget || 0);
      const netRev = Number(row.netRevenue || 0);
      const rate = Number(row.commissionRate ?? 0.5);
      const kpiPct = target > 0 ? Math.round((netRev / target) * 100) : 0;
      const estComm = Math.round((netRev * rate) / 100);
      const onlineOrders = Math.max(0, (row.completedOrders || 0) - (row.posOrdersCount || 0));
      return [
        row.rank,
        row.fullName,
        row.email,
        row.role,
        row.isActive ? 'Hoạt động' : 'Đã khóa',
        netRev,
        row.completedOrders,
        row.posOrdersCount,
        onlineOrders,
        row.avgOrderValue,
        row.shiftCount,
        row.warrantyCount,
        row.fiveStarReviewsCount,
        row.avgCustomerRating,
        row.returnRate,
        target,
        kpiPct,
        rate,
        estComm
      ].map(escapeCsv).join(',');
    });
    const csvContent = `\uFEFF${headers.map(escapeCsv).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `kpi-nhan-su-${range}-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    notify('success', 'Đã xuất bảng xếp hạng KPI nhân sự ra file CSV.');
  };

  return (
    <div className="space-y-5 font-sans text-slate-100">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-400 mb-1">
            <Users className="w-4 h-4" />
            <span>Quản Trị Đội Ngũ Chi Nhánh</span>
          </div>
          <h1 className="text-xl font-black text-white tracking-tight">
            Nhân Sự &amp; KPI Chi Nhánh
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Theo dõi doanh số, tỷ lệ hoàn hàng của nhân viên và quản lý tài khoản làm việc tại chi nhánh
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && branches.length > 0 && (
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-blue-500 cursor-pointer [color-scheme:dark]"
            >
              <option value="" className="bg-slate-900 text-slate-100">
                Tất cả chi nhánh
              </option>
              {branches
                .filter((b) => !b.isHeadquarter && b.branchCode !== 'BR-HQ')
                .map((b) => (
                  <option key={b._id} value={b._id} className="bg-slate-900 text-slate-100">
                    {b.name} ({b.branchCode})
                  </option>
                ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              setEditingUser(null);
              setShowModal(true);
            }}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-lg shadow-blue-600/20 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Thêm nhân sự (STAFF / SHIPPER)</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={isLoading || ranking.length === 0}
            className="px-3 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 rounded-xl text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={isLoading}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/80 border-rose-500/40 text-rose-300'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Tabs & Time Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="inline-flex bg-slate-900 border border-slate-800 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab('KPI')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'KPI' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Bảng Xếp Hạng KPI</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('STAFF')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'STAFF' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Tài Khoản Nhân Sự ({filteredStaff.length})</span>
          </button>
        </div>

        {activeTab === 'KPI' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap bg-slate-900 border border-slate-800 rounded-xl p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRange(opt.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    range === opt.id ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {activeTab === 'KPI' && range === 'custom' && (
        <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-2xl bg-slate-900 border border-slate-800 text-xs">
          <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-slate-400 font-semibold">Khoảng thời gian tùy chỉnh:</span>
          <input
            type="datetime-local"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="bg-slate-950 text-slate-100 text-xs px-2.5 py-1.5 rounded-xl border border-slate-700 focus:outline-none focus:border-cyan-500 [color-scheme:dark]"
          />
          <span className="text-slate-400">→</span>
          <input
            type="datetime-local"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="bg-slate-950 text-slate-100 text-xs px-2.5 py-1.5 rounded-xl border border-slate-700 focus:outline-none focus:border-cyan-500 [color-scheme:dark]"
          />
        </div>
      )}

      {activeTab === 'KPI' ? (
        <div className="space-y-5">
          {/* Summary KPI Cards (4 cards balanced) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-slate-900 border border-emerald-500/30 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">Tổng doanh số đội ngũ</p>
                <p className="text-xl font-black font-mono text-emerald-400 mt-1">
                  {formatVND(summary.totalTeamRevenue)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {summary.activeStaffCount}/{summary.totalStaffCount || ranking.length} nhân sự đang hoạt động
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900 border border-blue-500/30 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">Tổng đơn hoàn tất</p>
                <p className="text-xl font-black font-mono text-blue-400 mt-1">
                  {summary.totalTeamOrders}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Tính trên tất cả nhân viên chi nhánh</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Top 1 doanh số</p>
                <p className="text-base font-black text-amber-300 mt-1 truncate">
                  {summary.topPerformer?.fullName || 'Chưa có dữ liệu'}
                </p>
                <p className="text-xs font-mono text-amber-400 mt-0.5">
                  {formatVND(summary.topPerformer?.netRevenue || 0)}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900 border border-cyan-500/30 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">Hài lòng 5★ &amp; Hoa hồng</p>
                <p className="text-lg font-black font-mono text-cyan-300 mt-1">
                  {formatVND(summary.totalEstimatedCommission || 0)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {summary.totalTeamFiveStarReviews || 0}/{summary.totalTeamReviews || 0} lượt đánh giá 5★
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
                <Star className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* 2 Charts Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-white">Doanh số thuần vs Mục tiêu KPI</h2>
                <p className="text-xs text-slate-400">So sánh thực đạt so với định mức tháng của từng nhân sự</p>
              </div>
              {ranking.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-slate-500">
                  Chưa có dữ liệu nhân viên tại chi nhánh này.
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={ranking} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.45} vertical={false} />
                      <XAxis dataKey="fullName" stroke="#94a3b8" fontSize={11} tickLine={false} />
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
                          name === 'netRevenue' ? 'Doanh số thuần' : 'Mục tiêu KPI'
                        ]}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: '11px' }}
                        formatter={(val) => (val === 'netRevenue' ? 'Thực đạt' : 'Mục tiêu KPI')}
                      />
                      <Bar dataKey="netRevenue" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="monthlyKpiTarget" fill="#334155" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-white">Tỷ trọng đóng góp doanh số đội ngũ</h2>
                <p className="text-xs text-slate-400">Phần trăm doanh thu từng nhân sự đóng góp vào chi nhánh</p>
              </div>
              {ranking.filter((r) => r.netRevenue > 0).length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-slate-500">
                  Chưa phát sinh doanh thu trong khoảng thời gian đã chọn.
                </div>
              ) : (
                <div className="h-60 w-full flex flex-col sm:flex-row items-center gap-3">
                  <div className="w-full sm:w-1/2 h-48 sm:h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={ranking.filter((r) => r.netRevenue > 0)}
                          dataKey="netRevenue"
                          nameKey="fullName"
                          cx="50%"
                          cy="50%"
                          innerRadius={42}
                          outerRadius={72}
                          paddingAngle={3}
                        >
                          {ranking
                            .filter((r) => r.netRevenue > 0)
                            .map((entry, idx) => (
                              <Cell key={entry.staffId} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                            ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            borderColor: '#334155',
                            borderRadius: '0.75rem',
                            fontSize: '11px',
                            color: '#f8fafc'
                          }}
                          formatter={(val) => formatVND(val)}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="w-full sm:w-1/2 space-y-1.5 text-xs overflow-y-auto max-h-52">
                    {ranking
                      .filter((r) => r.netRevenue > 0)
                      .map((entry, idx) => {
                        const pct =
                          summary.totalTeamRevenue > 0
                            ? ((entry.netRevenue / summary.totalTeamRevenue) * 100).toFixed(1)
                            : '0.0';
                        return (
                          <div key={entry.staffId} className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                              />
                              <span className="truncate text-slate-200 font-medium">{entry.fullName}</span>
                            </div>
                            <span className="font-mono font-bold text-cyan-300 shrink-0">{pct}%</span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Ranking Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold uppercase text-slate-400">
                    <th className="py-3 px-4 w-14 text-center">Hạng</th>
                    <th className="py-3 px-4">Nhân viên</th>
                    <th className="py-3 px-4 text-right">Doanh số thuần</th>
                    <th className="py-3 px-4 text-center">Đơn hoàn tất</th>
                    <th className="py-3 px-4 text-right">Giá trị TB (AOV)</th>
                    <th className="py-3 px-4 text-center">Ca / Bảo hành</th>
                    <th className="py-3 px-4 text-center">Đánh giá 5★ / TB</th>
                    <th className="py-3 px-4 text-center">Tỷ lệ hoàn</th>
                    <th className="py-3 px-4 text-right">KPI / Hoa hồng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {ranking.map((row) => (
                    <tr
                      key={row.staffId}
                      onClick={() => setDetailStaff(row)}
                      title="Bấm để xem hồ sơ chi tiết nhân sự"
                      className="hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 text-center font-mono font-black">
                        <span
                          className={`inline-flex w-6 h-6 items-center justify-center rounded-full text-[11px] ${
                            row.rank === 1
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : row.rank === 2
                              ? 'bg-slate-300/20 text-slate-200 border border-slate-400/40'
                              : row.rank === 3
                              ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.rank}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-100 flex items-center gap-2">
                          <span>{row.fullName}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                            {row.role}
                          </span>
                          {!row.isActive && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                              Đã khóa
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{row.email}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">
                        {formatVND(row.netRevenue)}
                      </td>
                      <td className="py-3 px-4 text-center font-mono">
                        <span className="font-bold text-slate-200">{row.completedOrders}</span>
                        <span className="text-[10px] text-slate-500 block">
                          ({row.posOrdersCount} POS • {Math.max(0, (row.completedOrders || 0) - (row.posOrdersCount || 0))} Online)
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-cyan-300">
                        {formatVND(row.avgOrderValue)}
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-slate-300">
                        {row.shiftCount} ca • {row.warrantyCount} BH
                      </td>
                      <td className="py-3 px-4 text-center font-mono">
                        {row.totalReviewsCount > 0 ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              {row.fiveStarReviewsCount} lượt 5★
                            </span>
                            <span className="block text-[10px] text-slate-400 mt-0.5">
                              TB {row.avgCustomerRating}★ ({row.totalReviewsCount} lượt)
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">Chưa có</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center font-mono">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            row.returnRate > 15
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {row.returnRate}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right min-w-[180px]">
                        {(() => {
                          const target = Number(row.monthlyKpiTarget || 0);
                          const netRev = Number(row.netRevenue || 0);
                          const rate = Number(row.commissionRate ?? 0.5);
                          const kpiPct = target > 0 ? Math.round((netRev / target) * 100) : 0;
                          const estCommission = Math.round((netRev * rate) / 100);
                          const canSetKpi = isSuperAdmin || row.role === 'STAFF';
                          return (
                            <div className="space-y-1">
                              <div className="flex items-center justify-end gap-2 text-[11px] font-mono">
                                <span className="text-indigo-300 font-semibold">
                                  {target > 0 ? formatVND(target) : 'Chưa đặt KPI'}
                                </span>
                                {target > 0 && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      kpiPct >= 100
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : kpiPct >= 50
                                        ? 'bg-blue-500/20 text-blue-300'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {kpiPct}%
                                  </span>
                                )}
                              </div>
                              {target > 0 && (
                                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      kpiPct >= 100
                                        ? 'bg-emerald-500'
                                        : kpiPct >= 50
                                        ? 'bg-blue-500'
                                        : 'bg-amber-500'
                                    }`}
                                    style={{ width: `${Math.min(100, kpiPct)}%` }}
                                  />
                                </div>
                              )}
                                <div className="text-[10px] text-slate-400 flex items-center justify-end gap-1.5">
                                <span>
                                  HH {rate}%:{' '}
                                  <span className="font-mono text-emerald-300 font-semibold">
                                    {formatVND(estCommission)}
                                  </span>
                                </span>
                                <span>•</span>
                                {canSetKpi ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openKpiModal(row);
                                    }}
                                    className="text-cyan-400 hover:underline font-semibold cursor-pointer"
                                  >
                                    Cài KPI
                                  </button>
                                ) : (
                                  <span className="text-slate-500 italic">Chỉ HQ cài</span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  ))}
                  {ranking.length === 0 && (
                    <tr>
                      <td colSpan="9" className="py-10 text-center text-slate-500">
                        Không có nhân viên nào trong chi nhánh.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* TAB 2: Quản lý tài khoản STAFF */
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/60">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm theo tên, email, số điện thoại nhân viên..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {[
                { id: 'ALL', label: 'Tất cả' },
                { id: 'ACTIVE', label: 'Đang hoạt động' },
                { id: 'LOCKED', label: 'Đã khóa' }
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    statusFilter === st.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead>
                <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-3 px-4">Nhân sự</th>
                  <th className="py-3 px-4">Số điện thoại</th>
                  <th className="py-3 px-4">Vai trò</th>
                  <th className="py-3 px-4 text-center">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredStaff.map((member) => {
                  const canManageRow = isSuperAdmin || ['STAFF', 'SHIPPER'].includes(member.role);
                  const matchedRankRow =
                    ranking.find((r) => String(r.staffId) === String(member._id)) || {
                      ...member,
                      staffId: member._id,
                      netRevenue: 0
                    };
                  return (
                    <tr
                      key={member._id}
                      onClick={() => setDetailStaff(matchedRankRow)}
                      title="Bấm để xem hồ sơ chi tiết nhân sự"
                      className="hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-100">{member.fullName}</div>
                        <div className="text-[11px] text-slate-400">{member.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300">{member.phone}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${
                            member.role === 'BRANCH_MANAGER'
                              ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                              : 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                          }`}
                        >
                          {member.role}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                            member.isActive
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          }`}
                        >
                          {member.isActive ? 'Hoạt động' : 'Đã khóa'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        {canManageRow ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUser(member);
                                setShowModal(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit2 className="w-3 h-3 text-blue-400" />
                              <span>Sửa</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmStatusUser(member)}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                member.isActive
                                  ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                                  : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              {member.isActive ? (
                                <>
                                  <Lock className="w-3 h-3" />
                                  <span>Khóa</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3 h-3" />
                                  <span>Mở khóa</span>
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500 italic">Chỉ HQ sửa</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredStaff.length === 0 && (
                  <tr>
                    <td colSpan="5" className="py-10 text-center text-slate-500">
                      Không tìm thấy nhân sự phù hợp.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Set KPI & Commission Rate (Có cơ sở dữ liệu lịch sử 6 tháng) */}
      {kpiModalStaff && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setKpiModalStaff(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingKpi(true);
              setKpiError('');
              try {
                await userService.updateUser(kpiModalStaff.staffId, {
                  monthlyKpiTarget: Math.max(0, Number(kpiTargetInput) || 0),
                  commissionRate: Math.min(100, Math.max(0, Number(commissionRateInput) || 0))
                });
                notify('success', `Đã cập nhật KPI & hoa hồng cho ${kpiModalStaff.fullName}.`);
                setKpiModalStaff(null);
                setRefreshTick((t) => t + 1);
              } catch (err) {
                setKpiError(getErrMsg(err, 'Không thể lưu cấu hình KPI.'));
              } finally {
                setSavingKpi(false);
              }
            }}
            className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-4 text-xs"
          >
            <h3 className="text-sm font-bold text-white">
              Cài đặt KPI &amp; Hoa hồng — {kpiModalStaff.fullName}
            </h3>

            {/* Cơ sở tham chiếu từ lịch sử 6 tháng */}
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-[11px] font-bold text-cyan-300">
                Cơ sở tham chiếu từ lịch sử hiệu suất
              </div>
              {loadingKpiBenchmark ? (
                <div className="text-[11px] text-slate-400">Đang phân tích lịch sử doanh số...</div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">Tháng trước:</span>
                      <span className="font-mono font-bold text-white">
                        {formatVND(kpiBenchmarkData?.kpiBenchmark?.lastMonthRevenue)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Trung bình 3 tháng:</span>
                      <span className="font-mono font-bold text-blue-300">
                        {formatVND(kpiBenchmarkData?.kpiBenchmark?.avg3MonthsRevenue)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        setKpiTargetInput(kpiBenchmarkData?.kpiBenchmark?.avg3MonthsRevenue || 0)
                      }
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold cursor-pointer"
                    >
                      = TB 3 tháng
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setKpiTargetInput(kpiBenchmarkData?.kpiBenchmark?.suggested10Pct || 0)
                      }
                      className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-[10px] font-semibold cursor-pointer"
                    >
                      +10% tháng trước ({formatVND(kpiBenchmarkData?.kpiBenchmark?.suggested10Pct)})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setKpiTargetInput(kpiBenchmarkData?.kpiBenchmark?.suggested15Pct || 0)
                      }
                      className="px-2 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-300 text-[10px] font-semibold cursor-pointer"
                    >
                      +15% TB 3 tháng ({formatVND(kpiBenchmarkData?.kpiBenchmark?.suggested15Pct)})
                    </button>
                  </div>
                </>
              )}
            </div>

            <div>
              <label className="text-slate-400 block mb-1">Mục tiêu Doanh thu Tháng (₫):</label>
              <input
                type="number"
                min="0"
                step="1000000"
                value={kpiTargetInput}
                onChange={(e) => setKpiTargetInput(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Tỷ lệ Hoa hồng (% trên Doanh thu thuần):</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={commissionRateInput}
                onChange={(e) => setCommissionRateInput(e.target.value)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 font-mono focus:outline-none focus:border-blue-500"
              />
              <p className="text-[11px] text-emerald-400 mt-1">
                Nếu đạt 100% KPI mới, hoa hồng dự kiến chi trả:{' '}
                <span className="font-mono font-bold">
                  {formatVND(
                    Math.round(((Number(kpiTargetInput) || 0) * (Number(commissionRateInput) || 0)) / 100)
                  )}
                </span>
              </p>
            </div>
            {kpiError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px]">
                {kpiError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setKpiModalStaff(null)}
                className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingKpi}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {savingKpi ? 'Đang lưu...' : 'Lưu cấu hình'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Confirm Lock / Unlock User */}
      {confirmStatusUser && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfirmStatusUser(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  confirmStatusUser.isActive
                    ? 'bg-rose-500/15 text-rose-400'
                    : 'bg-emerald-500/15 text-emerald-400'
                }`}
              >
                {confirmStatusUser.isActive ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {confirmStatusUser.isActive ? 'Xác nhận khóa tài khoản?' : 'Xác nhận mở khóa tài khoản?'}
                </h3>
                <p className="text-[11px] text-slate-400">{confirmStatusUser.fullName}</p>
              </div>
            </div>
            <p className="text-slate-300 leading-relaxed">
              {confirmStatusUser.isActive
                ? 'Khi khóa, nhân viên sẽ bị đăng xuất ngay lập tức khỏi mọi thiết bị và không thể đăng nhập cho đến khi được mở khóa lại.'
                : 'Tài khoản nhân viên sẽ được kích hoạt lại để tiếp tục đăng nhập và bán hàng tại chi nhánh.'}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmStatusUser(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={togglingStatus}
                onClick={() => handleToggleStatus(confirmStatusUser)}
                className={`px-4 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50 ${
                  confirmStatusUser.isActive
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {togglingStatus
                  ? 'Đang xử lý...'
                  : confirmStatusUser.isActive
                  ? 'Xác nhận khóa'
                  : 'Mở khóa ngay'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawer Chi tiết hiệu suất nhân viên */}
      {detailStaff && (
        <StaffDetailDrawer
          staffRow={detailStaff}
          range={range}
          startDate={customStart}
          endDate={customEnd}
          onClose={() => setDetailStaff(null)}
        />
      )}

      {/* Modal Add / Edit Staff */}
      {showModal && (
        <UserFormModal
          key={editingUser?._id || 'create-branch-staff'}
          isOpen={showModal}
          onClose={() => {
            setShowModal(false);
            setEditingUser(null);
          }}
          branches={branches}
          editingUser={editingUser}
          restrictedToStaff={!isSuperAdmin}
          fixedBranchId={!isSuperAdmin ? managerBranchId : effectiveBranchId}
          onCreateUser={handleCreateUser}
          onUpdateUser={handleUpdateUser}
        />
      )}
    </div>
  );
};

export default BranchStaffPage;
