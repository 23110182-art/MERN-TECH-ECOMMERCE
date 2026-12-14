import { Fragment, useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Building2,
  Filter,
  CheckCircle2,
  Clock,
  AlertCircle,
  TrendingUp,
  CreditCard,
  Search,
  ChevronDown,
  ChevronUp,
  X,
  Download,
  Ban,
  ExternalLink,
  AlertTriangle
} from 'lucide-react';
import settlementService from '../../features/accounting/services/settlementService.js';
import { branchService } from '../../features/branches/services/branchService.js';
import DataTablePagination from '../../components/common/DataTablePagination.jsx';

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;

const SETTLEMENT_TYPE_META = {
  CLICK_AND_COLLECT_PAYOUT: {
    label: 'Click & Collect (Lấy tại quầy)',
    cls: 'text-blue-400'
  },
  CROSS_BRANCH_DISPATCH: {
    label: 'Điều phối giao hộ B2C',
    cls: 'text-cyan-400'
  },
  CROSS_BRANCH_EXCHANGE: {
    label: 'Đổi máy chéo chi nhánh',
    cls: 'text-purple-400'
  }
};

export const InterBranchSettlementPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const authUser = useSelector((state) => state.auth?.user);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';

  const [settlements, setSettlements] = useState([]);
  const [summary, setSummary] = useState({
    totalPendingPayable: 0,
    totalSettled: 0,
    totalFulfillmentFees: 0
  });
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters & Pagination
  const [selectedBranchId, setSelectedBranchId] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);

  // Expanded row & Settlement Modal
  const [expandedId, setExpandedId] = useState(null);
  const [selectedForPayout, setSelectedForPayout] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [discrepancyTarget, setDiscrepancyTarget] = useState(null);
  const [discrepancyNote, setDiscrepancyNote] = useState('');
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveNote, setResolveNote] = useState('');
  const [exportingCsv, setExportingCsv] = useState(false);
  const [bankTransferRef, setBankTransferRef] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Load branches
  useEffect(() => {
    const fetchBranches = async () => {
      try {
        const list = await branchService.getAllBranches();
        setBranches(Array.isArray(list) ? list : []);
      } catch {
        setBranches([]);
      }
    };
    fetchBranches();
  }, []);

  const loadSettlements = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {
        page: currentPage,
        limit: pageSize
      };
      const settlementId = searchParams.get('settlementId');
      if (settlementId) params.settlementId = settlementId;
      if (selectedBranchId !== 'ALL') params.branchId = selectedBranchId;
      if (statusFilter === 'FLAGGED') params.flaggedOnly = 'true';
      else if (statusFilter !== 'ALL') params.status = statusFilter;
      if (typeFilter !== 'ALL') params.type = typeFilter;
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      if (searchTerm.trim()) params.search = searchTerm.trim();

      const data = await settlementService.getSettlements(params);
      const nextSettlements = data?.settlements || [];
      setSettlements(nextSettlements);
      const targetId = searchParams.get('settlementId');
      const targetSettlement = targetId && nextSettlements.find((item) => String(item._id) === targetId);
      if (targetSettlement) setExpandedId(targetSettlement._id);
      setSummary(data?.summary || {});
      setTotalItems(data?.pagination?.total || 0);
    } catch (err) {
      setError(err?.response?.data?.error?.message || err?.message || 'Không thể tải danh sách đối soát chuỗi');
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, selectedBranchId, statusFilter, typeFilter, startDate, endDate, searchTerm, searchParams]);

  useEffect(() => {
    loadSettlements();
  }, [loadSettlements]);

  // Reset page on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedBranchId, statusFilter, typeFilter, startDate, endDate, searchTerm]);

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const params = { page: 1, limit: 1000 };
      if (selectedBranchId !== 'ALL') params.branchId = selectedBranchId;
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (typeFilter !== 'ALL') params.type = typeFilter;
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const data = await settlementService.getSettlements(params);
      const exportRows = data?.settlements || settlements;
      if (exportRows.length === 0) return;

      const headers = [
        'Mã phiếu',
        'Ngày tạo',
        'Loại bù trừ',
        'Mã đơn hàng',
        'Đơn vị giữ tiền',
        'Chi nhánh thụ hưởng',
        'Tổng đơn hàng',
        'Giá vốn (COGS)',
        'Hoa hồng 3%',
        'HQ cần chuyển hoàn',
        'Trạng thái',
        'Mã GD ngân hàng',
        'Người duyệt',
        'Ngày duyệt',
        'Sai lệch',
        'Ghi chú'
      ];
      const rows = exportRows.map((item) => [
        item.settlementCode,
        new Date(item.createdAt).toLocaleDateString('vi-VN'),
        SETTLEMENT_TYPE_META[item.type]?.label || item.type,
        item.orderCode,
        `"${String(item.sourceBranchId?.name || 'Trụ sở chính (HQ)').replace(/"/g, '""')}"`,
        `"${String(item.fulfillingBranchId?.name || '').replace(/"/g, '""')}"`,
        item.orderAmount || 0,
        item.cogsAmount || 0,
        item.fulfillmentFee || 0,
        item.totalPayableToBranch || 0,
        item.status,
        `"${String(item.bankTransferRef || '').replace(/"/g, '""')}"`,
        `"${String(item.clearedById?.fullName || '').replace(/"/g, '""')}"`,
        item.clearedAt ? new Date(item.clearedAt).toLocaleString('vi-VN') : '',
        item.discrepancyReport?.isFlagged ? `"Cảnh báo: ${String(item.discrepancyReport.note || '').replace(/"/g, '""')}"` : '',
        `"${String(item.notes || '').replace(/"/g, '""')}"`
      ]);
      const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `doi-soat-bu-tru-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err?.response?.data?.error?.message || err?.message || 'Không thể xuất CSV đối soát');
    } finally {
      setExportingCsv(false);
    }
  };

  const pendingOnPage = settlements.filter((s) => s.status === 'PENDING_CLEARING');
  const allPendingSelected =
    pendingOnPage.length > 0 && pendingOnPage.every((s) => selectedIds.includes(s._id));

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      const pagePendingIds = new Set(pendingOnPage.map((s) => s._id));
      setSelectedIds((prev) => prev.filter((id) => !pagePendingIds.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...pendingOnPage.map((s) => s._id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleConfirmPayout = async (e) => {
    e.preventDefault();
    if (!selectedForPayout) return;
    setIsSubmitting(true);
    setModalError('');
    try {
      await settlementService.settlePayment(selectedForPayout._id, {
        bankTransferRef,
        notes: payoutNotes
      });
      setSelectedForPayout(null);
      setBankTransferRef('');
      setPayoutNotes('');
      loadSettlements();
    } catch (err) {
      setModalError(err?.response?.data?.error?.message || err?.message || 'Không thể duyệt thanh toán bù trừ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBatchPayout = async (e) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setIsSubmitting(true);
    setModalError('');
    try {
      await settlementService.batchSettle({
        ids: selectedIds,
        bankTransferRef,
        notes: payoutNotes
      });
      setShowBatchModal(false);
      setSelectedIds([]);
      setBankTransferRef('');
      setPayoutNotes('');
      loadSettlements();
    } catch (err) {
      setModalError(err?.response?.data?.error?.message || err?.message || 'Không thể duyệt thanh toán hàng loạt');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReportDiscrepancy = async (e) => {
    e.preventDefault();
    if (!discrepancyTarget) return;
    setIsSubmitting(true);
    setModalError('');
    try {
      await settlementService.reportDiscrepancy(discrepancyTarget._id, { note: discrepancyNote.trim() });
      setDiscrepancyTarget(null);
      setDiscrepancyNote('');
      loadSettlements();
    } catch (err) {
      setModalError(err?.response?.data?.error?.message || err?.message || 'Không thể gửi phản ánh sai lệch');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResolveDiscrepancy = async (e) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setIsSubmitting(true);
    setModalError('');
    try {
      await settlementService.resolveDiscrepancy(resolveTarget._id, { resolutionNote: resolveNote.trim() });
      setResolveTarget(null);
      setResolveNote('');
      loadSettlements();
    } catch (err) {
      setModalError(err?.response?.data?.error?.message || err?.message || 'Không thể đóng phản ánh sai lệch');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-blue-400" />
            Đối Soát Liên Chi Nhánh
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Theo dõi và xác nhận bù trừ doanh thu, công nợ giữa các chi nhánh khi nhận tại quầy khác nơi xuất hoặc xuất hàng hộ
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            disabled={settlements.length === 0 || exportingCsv}
            onClick={handleExportCsv}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            {exportingCsv ? 'Đang xuất...' : 'Xuất CSV (Tất cả)'}
          </button>
          <button
            type="button"
            onClick={loadSettlements}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            Làm mới số liệu
          </button>
        </div>
      </div>

      {/* 3 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Tổng tiền cần hoàn trả chi nhánh */}
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl relative overflow-hidden shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase">Trụ sở nợ chi nhánh (Chờ thanh toán)</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center font-bold">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-black font-mono text-amber-400">
              {formatVND(summary.totalPendingPayable)}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-1">Gồm giá vốn hàng bán + Phí dịch vụ showroom</p>
        </div>

        {/* Card 2: Hoa hồng dịch vụ showroom */}
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl relative overflow-hidden shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase">Hoa hồng dịch vụ Showroom (3%)</span>
            <div className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center font-bold">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-black font-mono text-blue-400">
              {formatVND(summary.totalFulfillmentFees)}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-1">Thưởng KPI cho nhân sự showroom bàn giao máy</p>
        </div>

        {/* Card 3: Đã thanh toán bù trừ */}
        <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl relative overflow-hidden shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase">Đã thanh toán bù trừ</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center font-bold">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-black font-mono text-emerald-400">
              {formatVND(summary.totalSettled)}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-1">Kế toán HQ đã chuyển khoản cho các chi nhánh</p>
        </div>

        {/* Card 4: Phiếu sai lệch đang mở */}
        <div className={`p-4 bg-slate-900 border rounded-2xl relative overflow-hidden shadow-xs ${
          (summary.flaggedCount || 0) > 0 ? 'border-rose-500/40' : 'border-slate-800'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-400 uppercase">Phiếu sai lệch đang mở</span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold ${
              (summary.flaggedCount || 0) > 0 ? 'bg-rose-500/15 text-rose-400' : 'bg-slate-800 text-slate-400'
            }`}>
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <span className={`text-2xl font-black font-mono ${
              (summary.flaggedCount || 0) > 0 ? 'text-rose-400' : 'text-slate-300'
            }`}>
              {summary.flaggedCount || 0}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-1">Chi nhánh báo chưa nhận tiền / lệch số</p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm mã phiếu, đơn, mã FT..."
              className="pl-8 pr-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 placeholder-slate-500 w-52 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Branch Filter */}
          {isSuperAdmin && (
            <div className="flex items-center gap-2 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-700 text-xs">
              <Building2 className="w-3.5 h-3.5 text-blue-400" />
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="bg-slate-900 text-slate-100 text-xs [color-scheme:dark] focus:outline-none cursor-pointer"
              >
                <option value="ALL" className="bg-slate-900 text-slate-100">Tất cả chi nhánh</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id} className="bg-slate-900 text-slate-100">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Type Filter */}
          <div className="flex items-center gap-2 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-700 text-xs">
            <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-400" />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-slate-900 text-slate-100 text-xs [color-scheme:dark] focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">Mọi loại bù trừ</option>
              <option value="CLICK_AND_COLLECT_PAYOUT" className="bg-slate-900 text-slate-100">Click &amp; Collect</option>
              <option value="CROSS_BRANCH_DISPATCH" className="bg-slate-900 text-slate-100">Điều phối giao hộ B2C</option>
              <option value="CROSS_BRANCH_EXCHANGE" className="bg-slate-900 text-slate-100">Đổi máy chéo chi nhánh</option>
            </select>
          </div>

          {/* Status Filter */}
          <div className="flex items-center gap-2 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-700 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-900 text-slate-100 text-xs [color-scheme:dark] focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">Tất cả trạng thái đối soát</option>
              <option value="PENDING_CLEARING" className="bg-slate-900 text-slate-100">Chờ đối soát thanh toán</option>
              <option value="SETTLED" className="bg-slate-900 text-slate-100">Đã bù trừ hoàn tất</option>
              <option value="FLAGGED" className="bg-slate-900 text-slate-100">Có sai lệch đang mở</option>
              <option value="CANCELLED" className="bg-slate-900 text-slate-100">Đã hủy (Hoàn/Hủy đơn)</option>
            </select>
          </div>

          {/* Date Range */}
          <div className="flex items-center gap-1.5 text-xs">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark] focus:outline-none focus:border-blue-500"
              title="Từ ngày"
            />
            <span className="text-slate-500">→</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark] focus:outline-none focus:border-blue-500"
              title="Đến ngày"
            />
          </div>

          {(selectedBranchId !== 'ALL' || statusFilter !== 'ALL' || typeFilter !== 'ALL' || startDate || endDate || searchTerm) && (
            <button
              type="button"
              onClick={() => {
                setSelectedBranchId('ALL');
                setStatusFilter('ALL');
                setTypeFilter('ALL');
                setStartDate('');
                setEndDate('');
                setSearchTerm('');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-semibold cursor-pointer"
            >
              Xóa lọc
            </button>
          )}
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2 text-rose-400 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Batch Selection Bar (SUPER_ADMIN) */}
      {isSuperAdmin && selectedIds.length > 0 && (
        <div className="p-3.5 bg-blue-950/50 border border-blue-500/40 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-blue-300">Đã chọn {selectedIds.length} phiếu chờ thanh toán</span>
            <span className="text-slate-400">
              • Tổng tiền:{' '}
              <strong className="font-mono text-amber-400">
                {formatVND(
                  settlements
                    .filter((s) => selectedIds.includes(s._id))
                    .reduce((sum, s) => sum + Number(s.totalPayableToBranch || 0), 0)
                )}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
            >
              Bỏ chọn
            </button>
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setShowBatchModal(true);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Duyệt trả hàng loạt ({selectedIds.length})
            </button>
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950/90 text-slate-400 uppercase tracking-wider text-[11px] font-bold border-b border-slate-800">
              <tr>
                {isSuperAdmin && (
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allPendingSelected}
                      disabled={pendingOnPage.length === 0}
                      onChange={toggleSelectAllPending}
                      className="rounded border-slate-600 bg-slate-900 cursor-pointer"
                      title="Chọn tất cả phiếu chờ thanh toán trên trang"
                    />
                  </th>
                )}
                <th className="py-3 px-4">Mã Phiếu Đối Soát</th>
                <th className="py-3 px-4">Đơn Hàng Gốc</th>
                <th className="py-3 px-4">Kho Xuất Bàn Giao</th>
                <th className="py-3 px-4 text-right">Tổng Đơn Hàng</th>
                <th className="py-3 px-4 text-right">Giá Vốn (COGS)</th>
                <th className="py-3 px-4 text-right">Hoa Hồng (3%)</th>
                <th className="py-3 px-4 text-right">HQ Cần Chuyển Hoàn</th>
                <th className="py-3 px-4 text-center">Trạng Thái</th>
                <th className="py-3 px-4 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={isSuperAdmin ? 10 : 9} className="py-12 text-center text-slate-400 text-xs">
                    Đang tải danh sách đối soát chuỗi...
                  </td>
                </tr>
              ) : settlements.length === 0 ? (
                <tr>
                  <td colSpan={isSuperAdmin ? 10 : 9} className="py-12 text-center text-slate-500 text-xs">
                    Không có khoản đối soát nào phù hợp với bộ lọc.
                  </td>
                </tr>
              ) : (
                settlements.map((item) => {
                  const isSettled = item.status === 'SETTLED';
                  const isCancelled = item.status === 'CANCELLED';
                  const isFlagged = Boolean(item.discrepancyReport?.isFlagged);
                  const isExpanded = String(expandedId) === String(item._id);
                  const typeMeta = SETTLEMENT_TYPE_META[item.type] || {
                    label: item.type,
                    cls: 'text-slate-400'
                  };

                  return (
                    <Fragment key={item._id}>
                      <tr
                        onClick={() => setExpandedId((prev) => (String(prev) === String(item._id) ? null : item._id))}
                        className={`transition-colors cursor-pointer ${
                          isExpanded ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                        }`}
                      >
                      {isSuperAdmin && (
                        <td className="py-3.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          {!isSettled && !isCancelled ? (
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(item._id)}
                              onChange={() => toggleSelectOne(item._id)}
                              className="rounded border-slate-600 bg-slate-900 cursor-pointer"
                            />
                          ) : null}
                        </td>
                      )}
                      <td className="py-3.5 px-4 font-mono font-bold text-blue-400">
                        {item.settlementCode}
                        <div className="text-[10px] text-slate-500 font-normal">
                          {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/portal/branch/orders?search=${encodeURIComponent(item.orderCode)}`)
                          }
                          className="font-mono font-semibold text-slate-200 hover:text-cyan-400 inline-flex items-center gap-1 cursor-pointer"
                          title="Mở đơn hàng gốc tại Đơn Hàng Chi Nhánh"
                        >
                          <span>{item.orderCode}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </button>
                        <div className={`text-[10px] ${typeMeta.cls}`}>{typeMeta.label}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-white">{item.fulfillingBranchId?.name || 'Showroom'}</div>
                        <div className="text-[10px] text-slate-400">
                          Nguồn giữ tiền: {item.sourceBranchId?.name || 'Trụ sở chính (HQ)'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-300">
                        {formatVND(item.orderAmount)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-300">
                        {formatVND(item.cogsAmount)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-blue-400">
                        +{formatVND(item.fulfillmentFee)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-black text-amber-400 text-sm">
                        {formatVND(item.totalPayableToBranch)}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {isSettled ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/80 text-emerald-400 border border-emerald-500/40">
                              <CheckCircle2 className="w-3 h-3" />
                              ĐÃ BÙ TRỪ
                            </span>
                          ) : isCancelled ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-950/80 text-rose-400 border border-rose-500/40">
                              <Ban className="w-3 h-3" />
                              ĐÃ HỦY
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/80 text-amber-400 border border-amber-500/40">
                              <Clock className="w-3 h-3" />
                              CHỜ THANH TOÁN
                            </span>
                          )}
                          {isFlagged && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              Có sai lệch
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!isSettled && !isCancelled && isSuperAdmin ? (
                            <button
                              type="button"
                              onClick={() => setSelectedForPayout(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] transition-colors cursor-pointer inline-flex items-center gap-1"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Duyệt trả</span>
                            </button>
                          ) : isSettled ? (
                            <span className="text-[11px] text-slate-400 font-mono">
                              {item.bankTransferRef || 'Đã tất toán'}
                            </span>
                          ) : null}
                          <span className="p-1.5 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700/80 inline-flex items-center">
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-blue-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                          </span>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-950/80">
                        <td colSpan={isSuperAdmin ? 10 : 9} className="p-0 border-b border-blue-500/30">
                          <div className="p-5 space-y-4 text-xs">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Mã đơn hàng gốc:</span>
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/portal/branch/orders?search=${encodeURIComponent(item.orderCode)}`)}
                                    className="font-mono font-bold text-blue-400 hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>{item.orderCode}</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Đơn vị giữ tiền:</span>
                                  <span className="font-semibold text-slate-200">{item.sourceBranchId?.name || 'Trụ sở chính (HQ)'}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Chi nhánh xuất kho thụ hưởng:</span>
                                  <span className="font-bold text-white">{item.fulfillingBranchId?.name || 'Showroom'}</span>
                                </div>
                                <div className="flex justify-between pt-2 border-t border-slate-800">
                                  <span className="text-slate-400">Tổng giá trị đơn:</span>
                                  <span className="font-mono text-slate-200">{formatVND(item.orderAmount)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Giá vốn hàng bán (COGS):</span>
                                  <span className="font-mono text-slate-200">{formatVND(item.cogsAmount)}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-400">Hoa hồng dịch vụ showroom (3%):</span>
                                  <span className="font-mono text-blue-400">+{formatVND(item.fulfillmentFee)}</span>
                                </div>
                                <div className="flex justify-between pt-2 border-t border-slate-800 text-sm font-bold">
                                  <span className="text-slate-200">HQ cần chuyển hoàn:</span>
                                  <span className="font-mono text-amber-400">{formatVND(item.totalPayableToBranch)}</span>
                                </div>
                              </div>

                              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2 flex flex-col justify-between">
                                <div className="space-y-2">
                                  <div className="flex justify-between">
                                    <span className="text-slate-400">Loại đối soát:</span>
                                    <span className={`font-semibold ${typeMeta.cls}`}>{typeMeta.label}</span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="text-slate-400">Trạng thái:</span>
                                    <span className="font-bold text-white">{item.status}</span>
                                  </div>
                                  {item.bankTransferRef && (
                                    <div className="flex justify-between">
                                      <span className="text-slate-400">Mã giao dịch ngân hàng:</span>
                                      <span className="font-mono text-emerald-400">{item.bankTransferRef}</span>
                                    </div>
                                  )}
                                  {item.clearedById?.fullName && (
                                    <div className="flex justify-between">
                                      <span className="text-slate-400">Người duyệt chi:</span>
                                      <span className="text-slate-200">{item.clearedById.fullName}</span>
                                    </div>
                                  )}
                                  {item.clearedAt && (
                                    <div className="flex justify-between">
                                      <span className="text-slate-400">Thời gian tất toán:</span>
                                      <span className="font-mono text-slate-300">
                                        {new Date(item.clearedAt).toLocaleString('vi-VN')}
                                      </span>
                                    </div>
                                  )}
                                  {item.notes && (
                                    <div className="pt-1">
                                      <span className="text-slate-400 block mb-0.5">Ghi chú:</span>
                                      <p className="text-slate-200 bg-slate-950 p-2.5 rounded-xl border border-slate-800">{item.notes}</p>
                                    </div>
                                  )}
                                  {(item.discrepancyReport?.isFlagged || item.discrepancyReport?.resolvedAt) && (
                                    <div className="pt-2 border-t border-slate-800 space-y-1">
                                      <span className="text-amber-300 font-bold flex items-center gap-1">
                                        <AlertTriangle className="w-3.5 h-3.5" />
                                        {item.discrepancyReport?.isFlagged ? 'Phản ánh sai lệch đang mở:' : 'Lịch sử sai lệch đã xử lý:'}
                                      </span>
                                      <p className="text-slate-200 bg-amber-950/30 border border-amber-500/30 p-2.5 rounded-xl">
                                        {item.discrepancyReport.note}
                                        {item.discrepancyReport.reportedById?.fullName && (
                                          <span className="block text-[10px] text-slate-400 mt-1">
                                            Người báo: {item.discrepancyReport.reportedById.fullName}
                                          </span>
                                        )}
                                      </p>
                                      {item.discrepancyReport.resolutionNote && (
                                        <p className="text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 p-2.5 rounded-xl">
                                          Hướng xử lý HQ: {item.discrepancyReport.resolutionNote}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {(item.status === 'SETTLED' && !item.discrepancyReport?.isFlagged) || (isSuperAdmin && item.discrepancyReport?.isFlagged) ? (
                                  <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
                                    {item.status === 'SETTLED' && !item.discrepancyReport?.isFlagged && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setModalError('');
                                          setDiscrepancyNote('');
                                          setDiscrepancyTarget(item);
                                        }}
                                        className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <AlertTriangle className="w-3.5 h-3.5" />
                                        Báo sai lệch / Chưa nhận tiền
                                      </button>
                                    )}
                                    {isSuperAdmin && item.discrepancyReport?.isFlagged && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setModalError('');
                                          setResolveNote('');
                                          setResolveTarget(item);
                                        }}
                                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                                      >
                                        Xác nhận đã xử lý sai lệch
                                      </button>
                                    )}
                                  </div>
                                ) : null}
                              </div>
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

        {/* Pagination */}
        <DataTablePagination
          currentPage={currentPage}
          pageSize={pageSize}
          totalItems={totalItems}
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setCurrentPage(1);
          }}
          variant="dark"
          itemLabel="khoản đối soát"
        />
      </div>

      {/* Payout Confirmation Modal */}
      {selectedForPayout && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelectedForPayout(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-sm text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-400" />
                Xác Nhận Thanh Toán Bù Trừ
              </h3>
              <button
                onClick={() => setSelectedForPayout(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-400">Chi nhánh thụ hưởng:</span>
                <span className="font-bold text-white">{selectedForPayout.fulfillingBranchId?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Đơn hàng liên quan:</span>
                <span className="font-mono text-blue-400">{selectedForPayout.orderCode}</span>
              </div>
              <div className="flex justify-between border-t border-slate-800 pt-2 text-sm font-bold">
                <span className="text-slate-300">Tổng tiền chuyển hoàn:</span>
                <span className="font-mono text-amber-400 font-black">
                  {formatVND(selectedForPayout.totalPayableToBranch)}
                </span>
              </div>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-[11px]">
                {modalError}
              </div>
            )}

            <form onSubmit={handleConfirmPayout} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Mã tham chiếu ngân hàng (FT/Trace code)
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: VCB-FT261109-123456"
                  value={bankTransferRef}
                  onChange={(e) => setBankTransferRef(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Ghi chú thanh toán
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: Đã bù trừ tiền hàng đợt 1 tháng 11"
                  value={payoutNotes}
                  onChange={(e) => setPayoutNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Đang xử lý...' : 'Xác Nhận Đã Chuyển Khoản Cho Chi Nhánh'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Batch Payout Modal */}
      {showBatchModal && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowBatchModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-sm text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-400" />
                Duyệt Trả Hàng Loạt ({selectedIds.length} phiếu)
              </h3>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-[11px]">
                {modalError}
              </div>
            )}

            <form onSubmit={handleBatchPayout} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Mã tham chiếu chuyển khoản gộp (FT/Trace code)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: VCB-BATCH-20261210"
                  value={bankTransferRef}
                  onChange={(e) => setBankTransferRef(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Ghi chú đợt tất toán</label>
                <input
                  type="text"
                  placeholder="Ví dụ: Bù trừ gộp tuần 2 tháng 12"
                  value={payoutNotes}
                  onChange={(e) => setPayoutNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Đang xử lý...' : `Xác Nhận Thanh Toán ${selectedIds.length} Phiếu`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Report Discrepancy Modal */}
      {discrepancyTarget && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDiscrepancyTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-sm text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Phản Ánh Sai Lệch ({discrepancyTarget.settlementCode})
              </h3>
              <button
                type="button"
                onClick={() => setDiscrepancyTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-[11px]">
                {modalError}
              </div>
            )}
            <form onSubmit={handleReportDiscrepancy} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Mô tả sai lệch (VD: Chưa thấy tiền vào TK chi nhánh / Lệch số tiền):
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={discrepancyNote}
                  onChange={(e) => setDiscrepancyNote(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
                  placeholder="Nhập chi tiết cần Kế toán HQ rà soát..."
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Đang gửi...' : 'Gửi Phản Ánh Tới Kế Toán HQ'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Resolve Discrepancy Modal */}
      {resolveTarget && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setResolveTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-sm text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Xác Nhận Đã Xử Lý Sai Lệch ({resolveTarget.settlementCode})
              </h3>
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {modalError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-400 text-[11px]">
                {modalError}
              </div>
            )}
            <form onSubmit={handleResolveDiscrepancy} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Ghi chú kết quả xử lý / đối soát lại:
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
                  placeholder="VD: Đã chuyển bù phần chênh lệch qua mã FT..."
                />
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Đang lưu...' : 'Đóng Phản Ánh Sai Lệch'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default InterBranchSettlementPage;
