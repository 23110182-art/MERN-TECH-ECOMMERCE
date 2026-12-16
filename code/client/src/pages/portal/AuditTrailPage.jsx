import { Fragment, useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import {
  ShieldAlert,
  Search,
  Filter,
  RefreshCw,
  Download,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  SlidersHorizontal,
  Coins,
  FileText,
  Calendar,
  X,
  ChevronDown,
  ChevronUp,
  User,
  Globe,
  Store
} from 'lucide-react';
import auditLogService from '../../features/audit/services/auditLogService.js';
import branchService from '../../features/branches/services/branchService.js';
import DataTablePagination from '../../components/common/DataTablePagination.jsx';

const ACTION_LABELS = {
  ALL: 'Tất cả hành vi',
  STOCK_ADJUST: 'Điều chỉnh tồn kho',
  TRANSFER_CREATE: 'Tạo phiếu chuyển kho',
  TRANSFER_RECEIVE: 'Nhập hàng chuyển kho',
  TRANSFER_CANCEL: 'Hủy phiếu chuyển kho',
  TRANSFER_DISCREPANCY_RESOLVE: 'Xử lý lệch phiếu chuyển kho',
  STOCKTAKE_COMPLETE: 'Hoàn tất kiểm kê',
  TRANSFER_REQUEST_CREATE: 'Tạo yêu cầu cấp hàng',
  TRANSFER_REQUEST_APPROVE: 'Duyệt yêu cầu cấp hàng',
  RMA_OUTBOUND_CREATE: 'Tạo phiếu gửi bảo hành nhà cung cấp',
  RMA_OUTBOUND_COMPLETE: 'Hoàn tất gửi bảo hành nhà cung cấp',
  SERIAL_MARK_DEFECTIVE: 'Đánh dấu Serial lỗi',
  POS_SHIFT_OPEN: 'Mở ca thu ngân',
  POS_SHIFT_CASH_DROP: 'Rút tiền nộp két',
  POS_SHIFT_VOUCHER: 'Phiếu Thu/Chi két ca POS',
  POS_SHIFT_CLOSE: 'Chốt ca kiểm đếm két',
  POS_SHIFT_DISCREPANCY_RESOLVE: 'Xử lý lệch két POS',
  APPROVAL_REQUEST_CREATE: 'Tạo yêu cầu phê duyệt',
  APPROVAL_REQUEST_APPROVE: 'Duyệt yêu cầu',
  APPROVAL_REQUEST_REJECT: 'Từ chối yêu cầu',
  APPROVAL_REQUEST_CANCEL: 'Hủy yêu cầu phê duyệt',
  ORDER_POS_CHECKOUT: 'Thanh toán tại quầy',
  ORDER_ONLINE_CREATE: 'Tạo đơn online',
  ORDER_PAYMENT_UPDATE: 'Cập nhật thanh toán online',
  ORDER_DISPATCH: 'Đóng gói đơn hàng',
  ORDER_COMPLETE: 'Hoàn tất bàn giao',
  ORDER_CANCEL: 'Hủy đơn hàng',
  ORDER_VOID: 'Hủy giao dịch đơn hàng',
  ORDER_RETURN: 'Trả hàng & Hoàn tiền',
  ORDER_EXCHANGE_SKU: 'Đổi SKU tại quầy',
  DELIVERY_ASSIGN: 'Phân công giao hàng',
  DELIVERY_START: 'Bắt đầu giao hàng',
  DELIVERY_FAIL: 'Giao hàng thất bại / Thu hồi',
  DELIVERY_CONFIRM: 'Xác nhận giao thành công',
  DELIVERY_RETURN: 'Nhận hàng hoàn về',
  DELIVERY_COD_REMIT: 'Đối soát COD',
  SETTLEMENT_PAYMENT: 'Thanh toán đối soát chuỗi',
  CASHFLOW_SAFE_DEPOSIT: 'Nộp két sắt ra ngân hàng',
  PROMOTION_CREATE: 'Tạo ưu đãi',
  PROMOTION_UPDATE: 'Cập nhật ưu đãi',
  PROMOTION_DELETE: 'Xóa ưu đãi nháp',
  LOYALTY_PROGRAM_UPDATE: 'Cập nhật chính sách điểm',
  LOYALTY_REWARD_UPSERT: 'Cập nhật phần thưởng',
  LOYALTY_MANUAL_ADJUST: 'Điều chỉnh điểm thủ công',
  LOYALTY_VOUCHER_SUSPEND: 'Thu hồi / Mở khóa mã đổi điểm',
  APPROVAL_APPROVE: 'Phê duyệt yêu cầu',
  APPROVAL_REJECT: 'Từ chối yêu cầu',
  STOCKTAKE_APPLY: 'Cân bằng kiểm kho',
  RMA_CREATE: 'Tạo phiếu RMA',
  RMA_UPDATE: 'Cập nhật phiếu RMA',
  COMPLAINT_CREATE: 'Tạo khiếu nại',
  COMPLAINT_UPDATE: 'Xử lý khiếu nại',
  ROSTER_ASSIGN: 'Phân công lịch ca',
  PO_CREATE: 'Tạo phiếu đặt hàng nhà cung cấp',
  PO_RECEIVE: 'Nhận hàng từ nhà cung cấp',
  PO_PAYMENT: 'Thanh toán nhà cung cấp',
  VENDOR_CREATE: 'Tạo nhà cung cấp',
  EXPENSE_CREATE: 'Tạo phiếu OPEX',
  EXPENSE_REVIEW: 'Duyệt phiếu OPEX',
  COMMISSION_RULE_CHANGE: 'Thay đổi quy tắc hoa hồng',
  USER_ROLE_CHANGE: 'Thay đổi quyền nhân sự',
  USER_STATUS_TOGGLE: 'Khóa / Mở tài khoản',
  AUTH_LOGIN_FAILED: 'Đăng nhập thất bại',
  API_MUTATION: 'Thao tác cập nhật qua API',
  ORDER_ALLOCATE: 'Phân bổ đơn hàng',
  SETTLEMENT_DISCREPANCY_REPORT: 'Báo cáo lệch đối soát',
  SETTLEMENT_DISCREPANCY_RESOLVE: 'Xử lý lệch đối soát',
  COMPLAINT_RESOLVE: 'Giải quyết khiếu nại',
  ROSTER_SWAP_REVIEW: 'Duyệt đổi ca',
  ROSTER_PROXY_CHECKIN: 'Chấm công hộ vào ca',
  ROSTER_PROXY_CHECKOUT: 'Chấm công hộ ra ca',
  ROSTER_MARK_ABSENT: 'Đánh dấu nhân viên vắng',
  ROSTER_REMOVE: 'Gỡ nhân viên khỏi lịch ca',
  BRANCH_CREATE: 'Tạo chi nhánh',
  BRANCH_UPDATE: 'Cập nhật chi nhánh',
  PRODUCT_PRICE_CHANGE: 'Thay đổi giá sản phẩm',
  VENDOR_UPSERT: 'Tạo / cập nhật nhà cung cấp',
  VENDOR_PAYMENT: 'Thanh toán nhà cung cấp',
  INVENTORY_THRESHOLD_UPDATE: 'Cập nhật ngưỡng tồn kho',
  DEAD_STOCK_REBALANCE: 'Điều phối hàng tồn lâu',
  AUTH_LOGIN_SUCCESS: 'Đăng nhập thành công (nhân sự)'
};

export const AuditTrailPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({
    totalToday: 0,
    criticalToday: 0,
    stockAdjustmentsToday: 0,
    shiftDiscrepanciesToday: 0
  });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [statsError, setStatsError] = useState('');
  const [branches, setBranches] = useState([]);

  // Filters state
  const [selectedAction, setSelectedAction] = useState('ALL');
  const [selectedSeverity, setSelectedSeverity] = useState('ALL');
  const [selectedBranchId, setSelectedBranchId] = useState('ALL');
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  // Expanded row detail
  const [expandedLogId, setExpandedLogId] = useState(null);

  // Load branches for filter
  useEffect(() => {
    branchService.getBranches().then((list) => {
      if (Array.isArray(list)) setBranches(list);
    }).catch(() => {});
  }, []);

  // Fetch stats
  const fetchStats = useCallback(async () => {
    try {
      const data = await auditLogService.getStats();
      if (data) setStats(data);
      setStatsError('');
    } catch (err) {
      setStatsError(err.response?.data?.message || err.message || 'Không tải được thống kê kiểm toán.');
    }
  }, []);

  // Fetch logs with active filters & pagination
  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setLogsError('');
    try {
      const params = {
        page: currentPage,
        limit: pageSize
      };
      if (selectedAction !== 'ALL') params.action = selectedAction;
      if (selectedSeverity !== 'ALL') params.severity = selectedSeverity;
      if (selectedBranchId !== 'ALL') params.branchId = selectedBranchId;
      if (search.trim()) params.search = search.trim();
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const res = await auditLogService.getLogs(params);
      const safeLogs = Array.isArray(res?.logs) ? res.logs : [];
      setLogs(safeLogs);
      setTotalItems(res?.pagination?.total || safeLogs.length);
      setTotalPages(res?.pagination?.totalPages || 1);
    } catch (err) {
      setLogs([]);
      setTotalItems(0);
      setTotalPages(1);
      setLogsError(err.response?.data?.message || err.message || 'Không tải được nhật ký kiểm toán.');
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, selectedAction, selectedSeverity, selectedBranchId, search, startDate, endDate]);

  useEffect(() => {
    const timer = setTimeout(() => fetchStats(), 0);
    return () => clearTimeout(timer);
  }, [fetchStats]);

  useEffect(() => {
    const delay = search.trim() ? 300 : 0;
    const timer = setTimeout(() => fetchLogs(), delay);
    return () => clearTimeout(timer);
  }, [fetchLogs, search]);

  // Reset page when filters change
  const handleFilterAction = (val) => {
    setSelectedAction(val);
    setCurrentPage(1);
  };

  const handleFilterSeverity = (val) => {
    setSelectedSeverity(val);
    setCurrentPage(1);
  };

  const handleFilterBranch = (val) => {
    setSelectedBranchId(val);
    setCurrentPage(1);
  };

  const handleSearchChange = (e) => {
    setSearch(e.target.value);
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setSelectedAction('ALL');
    setSelectedSeverity('ALL');
    setSelectedBranchId('ALL');
    setSearch('');
    setStartDate('');
    setEndDate('');
    setCurrentPage(1);
  };

  const handleExportCsv = async () => {
    if (totalItems === 0 || exporting) return;
    setExporting(true);
    try {
      const pageLimit = 100;
      const filters = {};
      if (selectedAction !== 'ALL') filters.action = selectedAction;
      if (selectedSeverity !== 'ALL') filters.severity = selectedSeverity;
      if (isSuperAdmin && selectedBranchId !== 'ALL') filters.branchId = selectedBranchId;
      if (search.trim()) filters.search = search.trim();
      if (startDate) filters.startDate = startDate;
      if (endDate) filters.endDate = endDate;

      const firstPage = await auditLogService.getLogs({ ...filters, page: 1, limit: pageLimit });
      const pageCount = firstPage?.pagination?.totalPages || 1;
      const exportLogs = [...(firstPage?.logs || [])];
      for (let firstPageInBatch = 2; firstPageInBatch <= pageCount; firstPageInBatch += 10) {
        const pages = Array.from(
          { length: Math.min(10, pageCount - firstPageInBatch + 1) },
          (_, index) => firstPageInBatch + index
        );
        const results = await Promise.all(pages.map((page) => auditLogService.getLogs({ ...filters, page, limit: pageLimit })));
        results.forEach((result) => exportLogs.push(...(result?.logs || [])));
      }

      const headers = ['Thời gian', 'Nhân sự', 'Email', 'Vai trò', 'Chi nhánh', 'Hành động', 'Mức độ', 'Đối tượng', 'Lý do / Ghi chú', 'IP'];
      const csvCell = (value) => {
        const text = String(value ?? '').replace(/\r?\n/g, ' ');
        const safeText = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      };
      const rows = exportLogs.map((l) => [
        new Date(l.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
        l.actor?.fullName,
        l.actor?.email,
        l.actor?.role,
        l.actor?.branchCode,
        l.action,
        l.severity,
        l.target?.name || l.target?.code,
        l.context?.reason || l.context?.notes,
        l.context?.ipAddress
      ].map(csvCell));
      const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows.map((row) => row.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nhat-ky-kiem-toan-techone-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (err) {
      setLogsError(err.response?.data?.message || err.message || 'Không thể xuất báo cáo CSV.');
    } finally {
      setExporting(false);
    }
  };

  const getSeverityBadge = (sev) => {
    if (sev === 'CRITICAL') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center gap-1 w-fit">
          <AlertOctagon className="w-3 h-3" />
          <span>CRITICAL</span>
        </span>
      );
    }
    if (sev === 'WARNING') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1 w-fit">
          <AlertTriangle className="w-3 h-3" />
          <span>WARNING</span>
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30 flex items-center gap-1 w-fit">
        <CheckCircle2 className="w-3 h-3" />
        <span>INFO</span>
      </span>
    );
  };

  return (
    <div className="space-y-5 select-none font-sans text-slate-100">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-400 uppercase tracking-wider mb-1">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <span>An Ninh &amp; Giám Sát Tuân Thủ</span>
          </div>
          <h1 className="text-xl font-black text-slate-100 tracking-tight">
            Nhật Ký Hệ Thống &amp; Kiểm Toán
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Tra cứu lịch sử các thao tác nhạy cảm về tiền mặt, điều chỉnh kho, chuyển hàng và phân quyền trên toàn chuỗi
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              fetchStats();
              fetchLogs();
            }}
            disabled={loading || exporting}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-400 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={totalItems === 0 || loading || exporting}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-lg shadow-rose-600/20 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Đang xuất CSV…' : `Xuất CSV (${totalItems} bản ghi đang lọc)`}</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="p-4 rounded-2xl bg-slate-900 border border-blue-500/20 shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 tracking-wider">HOẠT ĐỘNG HÔM NAY</span>
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-blue-400">
            {stats.totalToday ?? 0}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Sự kiện nhạy cảm được ghi nhận</p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-rose-500/20 shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 tracking-wider">CẢNH BÁO RỦI RO CAO</span>
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center">
              <AlertOctagon className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-rose-400">
            {stats.criticalToday || 0}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Cần kiểm tra đối soát ngay lập tức</p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-rose-500/20 shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 tracking-wider">LỖI &amp; ĐĂNG NHẬP SAI</span>
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-rose-400">
            {stats.failedToday || 0}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Thao tác thất bại hoặc sai mật khẩu</p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/20 shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 tracking-wider">ĐIỀU CHỈNH TỒN KHO</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-amber-400">
            {stats.stockAdjustmentsToday || 0}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Lệnh tăng / giảm tồn thực tế</p>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-orange-500/20 shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-slate-400 tracking-wider">LỆCH KÉT TIỀN CA POS</span>
            <div className="w-8 h-8 rounded-xl bg-orange-500/10 text-orange-400 flex items-center justify-center">
              <Coins className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-orange-400">
            {stats.shiftDiscrepanciesToday || 0}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 truncate">Ca phát sinh chênh lệch tiền mặt</p>
        </div>
      </div>

      {/* Main Table Container */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl space-y-0">
        {/* Toolbar & Filter Rows */}
        <div className="p-4 border-b border-slate-800 bg-slate-950/60 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="relative w-full sm:w-72 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={handleSearchChange}
                placeholder="Tìm theo Tên nhân sự, Mã phiếu, SKU, IP..."
                className="w-full pl-10 pr-8 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500 font-medium"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setCurrentPage(1);
                  }}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Dropdowns */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Branch Filter (Chỉ mở cho SUPER_ADMIN; BRANCH_MANAGER tự động khóa chi nhánh) */}
              {isSuperAdmin && (
                <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700 text-xs">
                  <Store className="w-3.5 h-3.5 text-blue-400" />
                  <span className="text-slate-400">Chi nhánh:</span>
                  <select
                    value={selectedBranchId}
                    onChange={(e) => handleFilterBranch(e.target.value)}
                    className="bg-transparent text-slate-200 text-xs focus:outline-none cursor-pointer font-semibold"
                  >
                    <option value="ALL" className="bg-slate-900">Tất cả chi nhánh</option>
                    {branches.map((b) => (
                      <option key={b._id} value={b._id} className="bg-slate-900">
                        {b.branchName || b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Action Filter */}
              <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700 text-xs">
                <Filter className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-slate-400">Hành vi:</span>
                <select
                  value={selectedAction}
                  onChange={(e) => handleFilterAction(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none cursor-pointer font-semibold max-w-[140px] truncate"
                >
                  {Object.entries(ACTION_LABELS).map(([k, v]) => (
                    <option key={k} value={k} className="bg-slate-900">
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {/* Severity Filter */}
              <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700 text-xs">
                <AlertOctagon className="w-3.5 h-3.5 text-rose-400" />
                <span className="text-slate-400">Mức độ:</span>
                <select
                  value={selectedSeverity}
                  onChange={(e) => handleFilterSeverity(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none cursor-pointer font-semibold"
                >
                  <option value="ALL" className="bg-slate-900">Tất cả mức độ</option>
                  <option value="CRITICAL" className="bg-slate-900 text-rose-400">CRITICAL (Nghiêm trọng)</option>
                  <option value="WARNING" className="bg-slate-900 text-amber-300">WARNING (Cảnh báo)</option>
                  <option value="INFO" className="bg-slate-900 text-blue-300">INFO (Thông thường)</option>
                </select>
              </div>

              {/* Date Filters */}
              <div className="flex items-center gap-1 bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-700 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="bg-transparent text-slate-200 text-[11px] focus:outline-none [color-scheme:dark]"
                />
                <span className="text-slate-500">→</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="bg-transparent text-slate-200 text-[11px] focus:outline-none [color-scheme:dark]"
                />
              </div>

              {(selectedAction !== 'ALL' || selectedSeverity !== 'ALL' || selectedBranchId !== 'ALL' || search || startDate || endDate) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Đặt lại
                </button>
              )}
            </div>
          </div>
        </div>

        {(logsError || statsError) && (
          <div role="alert" className="mx-4 mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {logsError || statsError}
          </div>
        )}

        {/* Audit Log Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs text-slate-300">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/90 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Nhân sự thực hiện</th>
                <th className="py-3 px-3">Hành vi (Action)</th>
                <th className="py-3 px-3">Mức độ</th>
                <th className="py-3 px-4">Đối tượng tác động</th>
                <th className="py-3 px-4">Giải trình / Ghi chú</th>
                <th className="py-3 px-4 text-center">Biến động (Diff)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-500">
                    <div className="w-6 h-6 border-2 border-rose-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
                    Đang nạp nhật ký kiểm toán hệ thống...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-500">
                    <ShieldAlert className="w-8 h-8 mx-auto mb-2 text-slate-600" />
                    Không tìm thấy bản ghi nhật ký kiểm toán nào khớp bộ lọc
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const dateStr = new Date(log.timestamp).toLocaleString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    day: '2-digit',
                    month: '2-digit'
                  });
                  const isExpanded = expandedLogId === log._id;
                  const before = log.changes?.before || null;
                  const after = log.changes?.after || null;
                  const diff = log.changes?.diff || null;

                  return (
                    <Fragment key={log._id}>
                      <tr
                        onClick={() => setExpandedLogId((prev) => (prev === log._id ? null : log._id))}
                        className={`cursor-pointer transition-colors ${
                          isExpanded ? 'bg-slate-800/70' : 'hover:bg-slate-850/60'
                        }`}
                      >
                        {/* Timestamp */}
                        <td className="py-3 px-4 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                          {dateStr}
                        </td>

                        {/* Actor */}
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-100 text-xs">
                            {log.actor?.fullName || 'Hệ thống'}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono">{log.actor?.email || 'N/A'}</span>
                            {log.actor?.branchCode && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-800 text-cyan-300 text-[10px] font-mono">
                                {log.actor.branchCode}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Action */}
                        <td className="py-3 px-3">
                          <span className="font-mono font-bold text-[11px] text-slate-200">
                            {log.action}
                          </span>
                        </td>

                        {/* Severity */}
                        <td className="py-3 px-3">
                          {getSeverityBadge(log.severity)}
                        </td>

                        {/* Target */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-200 truncate max-w-[200px]" title={log.target?.name || log.target?.code}>
                            {log.target?.name || log.target?.code || log.target?.model}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {log.target?.model} {log.target?.code ? `• ${log.target.code}` : ''}
                          </div>
                        </td>

                        {/* Context / Notes */}
                        <td className="py-3 px-4 text-slate-300 max-w-[240px]">
                          <p className="truncate text-xs" title={log.context?.reason || log.context?.notes || '—'}>
                            {log.context?.reason || log.context?.notes || '—'}
                          </p>
                          <span className="text-[10px] text-slate-500 font-mono">
                            IP: {log.context?.ipAddress || '127.0.0.1'}
                          </span>
                        </td>

                        {/* Expand indicator */}
                        <td className="py-3 px-4 text-center">
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700/80 text-[11px] font-semibold">
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-blue-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-950/80">
                          <td colSpan={7} className="p-0 border-b border-blue-500/30">
                            <div className="p-5 space-y-4 text-xs text-slate-300">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-slate-400 font-semibold text-[11px] uppercase tracking-wider">
                                    <User className="w-3.5 h-3.5 text-blue-400" />
                                    <span>Nhân sự thực hiện</span>
                                  </div>
                                  <div className="font-bold text-slate-100 text-sm">{log.actor?.fullName || 'Hệ thống'}</div>
                                  <div className="text-slate-400 font-mono text-[11px]">{log.actor?.email || 'N/A'}</div>
                                  <div className="flex items-center gap-2 pt-1 text-[11px]">
                                    <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-bold">
                                      {log.actor?.role || 'SYSTEM'}
                                    </span>
                                    {log.actor?.branchCode && (
                                      <span className="px-2 py-0.5 rounded-md bg-blue-950 border border-blue-800 text-blue-300 font-mono">
                                        {log.actor.branchCode}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-slate-400 font-semibold text-[11px] uppercase tracking-wider">
                                    <Globe className="w-3.5 h-3.5 text-emerald-400" />
                                    <span>Đối tượng tác động &amp; Thiết bị</span>
                                  </div>
                                  <div className="font-bold text-slate-100 truncate">
                                    {log.target?.name || log.target?.code || log.target?.model}
                                  </div>
                                  <div className="text-slate-400 font-mono text-[11px]">
                                    Model: <strong className="text-slate-200">{log.target?.model}</strong> • Code:{' '}
                                    <strong className="text-cyan-300">{log.target?.code || '—'}</strong>
                                  </div>
                                  <div className="text-slate-400 text-[11px] pt-1 truncate">
                                    IP: <strong className="text-slate-300 font-mono">{log.context?.ipAddress || '127.0.0.1'}</strong>
                                    {log.context?.userAgent && ` • ${log.context.userAgent}`}
                                  </div>
                                </div>
                              </div>

                              {(log.context?.reason || log.context?.notes || log.errorMessage) && (
                                <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-1">
                                  <div className="flex items-center gap-1.5 text-slate-400 font-semibold text-[11px] uppercase tracking-wider">
                                    <FileText className="w-3.5 h-3.5 text-amber-400" />
                                    <span>Giải trình / Lý do &amp; Ghi chú</span>
                                  </div>
                                  {log.context?.reason && (
                                    <p className="text-slate-200 font-medium">
                                      <strong>Lý do:</strong> {log.context.reason}
                                    </p>
                                  )}
                                  {log.context?.notes && (
                                    <p className="text-slate-400">
                                      <strong>Ghi chú:</strong> {log.context.notes}
                                    </p>
                                  )}
                                  {log.errorMessage && (
                                    <p className="text-rose-400 font-mono">
                                      <strong>Lỗi:</strong> {log.errorMessage}
                                    </p>
                                  )}
                                </div>
                              )}

                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                                    Biến động dữ liệu (Trước &amp; Sau)
                                  </h4>
                                  <span className="text-[11px] text-slate-500 font-mono">ID: {log._id}</span>
                                </div>

                                {diff || before || after ? (
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                    <div className="p-3.5 rounded-2xl bg-rose-950/20 border border-rose-500/30 space-y-2">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-rose-300 uppercase">
                                        <span>Trước khi thay đổi</span>
                                        <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                                      </div>
                                      <pre className="font-mono text-[11px] text-rose-200 whitespace-pre-wrap overflow-x-auto bg-slate-950/60 p-3 rounded-xl border border-rose-500/20 max-h-48">
                                        {before ? JSON.stringify(before, null, 2) : '(Không có trạng thái trước)'}
                                      </pre>
                                    </div>

                                    <div className="p-3.5 rounded-2xl bg-emerald-950/20 border border-emerald-500/30 space-y-2">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-emerald-300 uppercase">
                                        <span>Sau khi thay đổi</span>
                                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                      </div>
                                      <pre className="font-mono text-[11px] text-emerald-200 whitespace-pre-wrap overflow-x-auto bg-slate-950/60 p-3 rounded-xl border border-emerald-500/20 max-h-48">
                                        {after ? JSON.stringify(after, null, 2) : '(Không có trạng thái sau)'}
                                      </pre>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="p-4 text-center text-slate-500 bg-slate-900/70 rounded-2xl border border-slate-800">
                                    Không ghi nhận thay đổi dữ liệu chi tiết
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <DataTablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[10, 20, 50, 100]}
          variant="dark"
          itemName="bản ghi kiểm toán"
        />
      </div>
    </div>
  );
};

export default AuditTrailPage;
