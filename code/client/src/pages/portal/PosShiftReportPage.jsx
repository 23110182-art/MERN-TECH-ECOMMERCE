import React, { useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Coins,
  Filter,
  Calendar,
  Building2,
  Lock,
  Unlock,
  AlertCircle,
  CheckCircle2,
  User,
  Printer,
  Activity,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ShoppingBag,
  ExternalLink,
  Search,
  Banknote,
  ShieldAlert,
  X,
  Clock,
  Receipt
} from 'lucide-react';
import posShiftService from '../../features/pos/services/posShiftService.js';
import { branchService } from '../../features/branches/services/branchService.js';
import DataTablePagination from '../../components/common/DataTablePagination.jsx';
import ShiftHandoverPrintModal from '../../features/pos/components/ShiftHandoverPrintModal.jsx';
import OpexManagementTab from '../../features/finance/components/OpexManagementTab.jsx';

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;

const RESOLUTION_LABELS = {
  CONFIRMED: 'Xác nhận khớp sau kiểm tra',
  DEDUCT_STAFF: 'Khấu trừ vào trách nhiệm thu ngân',
  BRANCH_EXPENSE: 'Hạch toán chi phí/hao hụt chi nhánh',
  FOUND_LATER: 'Đã tìm lại tiền / điều chỉnh bổ sung'
};

export const PosShiftReportPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';
  const isManagerOrAdmin = ['BRANCH_MANAGER', 'SUPER_ADMIN'].includes(authUser?.role);
  const [activeSection, setActiveSection] = useState('SHIFTS');
  const [renderNow] = useState(() => Date.now());

  const [shifts, setShifts] = useState([]);
  const [summary, setSummary] = useState({
    totalCashCollected: 0,
    discrepancyCount: 0,
    totalDiscrepancyAmount: 0,
    unresolvedCount: 0
  });
  const [cashiers, setCashiers] = useState([]);
  const [monitorData, setMonitorData] = useState(null);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Discrepancy resolution state (inline + modal)
  const [resolutionType, setResolutionType] = useState('CONFIRMED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [resolveModalShift, setResolveModalShift] = useState(null);

  // Manager Force Close Shift Modal
  const [closeModalShift, setCloseModalShift] = useState(null);
  const [closeActualBalance, setCloseActualBalance] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [closingShift, setClosingShift] = useState(false);
  const [closeError, setCloseError] = useState('');

  // Filters & Pagination
  const [searchParams] = useSearchParams();
  const initialSearch = searchParams.get('search') || '';
  const [selectedBranchId, setSelectedBranchId] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [discrepancyFilter, setDiscrepancyFilter] = useState('ALL');
  const [cashierFilter, setCashierFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Accordion Detail & Print Modals
  const [expandedShiftId, setExpandedShiftId] = useState(null);
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [shiftDetail, setShiftDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [printShift, setPrintShift] = useState(null);

  // Debounce searchInput -> searchQuery
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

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

  const loadShifts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {
        page: currentPage,
        limit: pageSize
      };
      if (selectedBranchId !== 'ALL') params.branchId = selectedBranchId;
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (discrepancyFilter !== 'ALL') params.discrepancyStatus = discrepancyFilter;
      if (cashierFilter !== 'ALL') params.cashierId = cashierFilter;
      if (searchQuery) params.search = searchQuery;
      if (dateFrom) params.startDate = dateFrom;
      if (dateTo) params.endDate = dateTo;

      const data = await posShiftService.getShiftHistory(params);
      setShifts(data?.shifts || []);
      if (data?.summary) setSummary(data.summary);
      if (Array.isArray(data?.cashiers)) setCashiers(data.cashiers);
      setTotalItems(data?.pagination?.total || 0);
      setTotalPages(data?.pagination?.totalPages || 1);

      if (isManagerOrAdmin) {
        const monParams = selectedBranchId !== 'ALL' ? { branchId: selectedBranchId } : {};
        const mon = await posShiftService.getLiveCashMonitor(monParams).catch(() => null);
        setMonitorData(mon);
      }
    } catch (err) {
      setError(err?.response?.data?.error?.message || err?.message || 'Không thể tải lịch sử ca thu ngân');
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    pageSize,
    selectedBranchId,
    statusFilter,
    discrepancyFilter,
    cashierFilter,
    searchQuery,
    dateFrom,
    dateTo,
    isManagerOrAdmin
  ]);

  const toggleExpandShift = async (shift) => {
    const targetId = shift?._id;
    if (!targetId) return;
    if (String(expandedShiftId) === String(targetId)) {
      setExpandedShiftId(null);
      setShiftDetail(null);
      return;
    }
    setExpandedShiftId(targetId);
    setExpandedOrderId(null);
    setResolutionType('CONFIRMED');
    setResolutionNote('');
    setResolveError('');
    setShiftDetail(null);
    setLoadingDetail(true);
    try {
      const detail = await posShiftService.getShiftDetail(targetId);
      setShiftDetail(detail);
    } catch {
      setShiftDetail({
        shift,
        orders: [],
        bankTransferSummary: { count: 0, totalAmount: 0 },
        vnpaySummary: { count: 0, totalAmount: 0 },
        cashOrdersSummary: { count: 0, totalAmount: 0 }
      });
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => loadShifts(), 0);
    return () => clearTimeout(timer);
  }, [loadShifts]);

  // Reset page when filter changes
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setCurrentPage(1);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedBranchId, statusFilter, discrepancyFilter, cashierFilter]);

  const handleResolveDiscrepancy = async (shiftId, e) => {
    e.preventDefault();
    setResolveError('');
    if (!resolutionNote || resolutionNote.trim().length < 3) {
      setResolveError('Vui lòng nhập ghi chú đối soát tối thiểu 3 ký tự.');
      return;
    }
    setResolving(true);
    try {
      await posShiftService.resolveDiscrepancy(shiftId, {
        resolutionType,
        note: resolutionNote.trim()
      });
      setResolutionNote('');
      setResolveModalShift(null);
      await loadShifts();
      if (expandedShiftId && String(expandedShiftId) === String(shiftId)) {
        const refreshed = await posShiftService.getShiftDetail(shiftId).catch(() => null);
        if (refreshed) setShiftDetail(refreshed);
      }
    } catch (err) {
      setResolveError(
        err?.response?.data?.error?.message || err?.message || 'Không thể lưu biên bản xử lý chênh lệch.'
      );
    } finally {
      setResolving(false);
    }
  };

  const openForceCloseModal = (shift) => {
    setCloseModalShift(shift);
    setCloseActualBalance(String(Number(shift.expectedEndingBalance) || 0));
    setCloseNote('');
    setCloseError('');
  };

  const handleForceCloseShift = async (e) => {
    e.preventDefault();
    if (!closeModalShift) return;
    setCloseError('');
    const actualNum = Number(closeActualBalance);
    if (Number.isNaN(actualNum) || actualNum < 0) {
      setCloseError('Số tiền kiểm đếm thực tế không hợp lệ.');
      return;
    }
    const expected = Number(closeModalShift.expectedEndingBalance) || 0;
    if (actualNum !== expected && (!closeNote || closeNote.trim().length < 3)) {
      setCloseError('Két tiền có chênh lệch, vui lòng nhập giải trình tối thiểu 3 ký tự.');
      return;
    }
    setClosingShift(true);
    try {
      await posShiftService.closeShift(closeModalShift._id, {
        actualEndingBalance: actualNum,
        discrepancyNote: closeNote.trim()
      });
      setCloseModalShift(null);
      await loadShifts();
    } catch (err) {
      setCloseError(err?.response?.data?.error?.message || err?.message || 'Không thể chốt ca hộ thu ngân.');
    } finally {
      setClosingShift(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2.5">
            <Coins className="w-5 h-5 text-amber-400" />
            {isManagerOrAdmin ? 'Ca, Quỹ & Chi Phí (OPEX)' : 'Ca Thu Ngân & Quỹ Tiền'}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {isManagerOrAdmin
              ? 'Theo dõi dòng tiền mặt tại quầy, đối soát chốt ca thu ngân và quản lý phiếu chi vận hành (OPEX) của chi nhánh'
              : 'Theo dõi dòng tiền mặt tại từng quầy thu ngân, phát hiện chênh lệch quỹ và đối soát kiểm đếm ca chốt'}
          </p>
        </div>

        {/* Top Quick Stats (Tổng toàn bộ theo bộ lọc) */}
        <div className="flex items-center gap-3">
          <div className="px-3.5 py-2 rounded-2xl bg-slate-900 border border-slate-800 text-right">
            <span className="text-[10px] text-slate-400 block font-semibold uppercase">Tiền mặt thu tại quầy</span>
            <span className="font-mono font-black text-emerald-400 text-sm">
              {formatVND(summary.totalCashCollected)}
            </span>
          </div>
          <div className="px-3.5 py-2 rounded-2xl bg-slate-900 border border-slate-800 text-right">
            <span className="text-[10px] text-slate-400 block font-semibold uppercase">Ca có lệch két</span>
            <span
              className={`font-mono font-black text-sm ${summary.discrepancyCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}
            >
              {summary.discrepancyCount} ca
            </span>
          </div>
        </div>
      </div>

      {isManagerOrAdmin && (
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
          <button
            type="button"
            onClick={() => setActiveSection('SHIFTS')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-all ${
              activeSection === 'SHIFTS'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Ca &amp; Két Tiền Thu Ngân</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('OPEX')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-all ${
              activeSection === 'OPEX'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Chi Phí Vận Hành (OPEX)</span>
          </button>
        </div>
      )}

      {isManagerOrAdmin && activeSection === 'OPEX' ? (
        <OpexManagementTab branches={branches} authUser={authUser} />
      ) : (
        <>
      {/* Live Cash Monitor Banner */}
      {isManagerOrAdmin && monitorData && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-slate-900 border border-emerald-500/30 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-semibold text-emerald-300 uppercase flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                Két tiền đang mở (Live)
              </span>
              <p className="text-xl font-black font-mono text-emerald-400 mt-1">
                {formatVND(monitorData.totalLiveCashInDrawers)}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {monitorData.openShiftsCount} ca đang hoạt động tại quầy
              </p>
            </div>
            <Unlock className="w-6 h-6 text-emerald-400/70" />
          </div>

          <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold text-amber-300 uppercase flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                Ca lệch tiền chưa lập biên bản xử lý
              </span>
              <p className="text-sm font-bold text-white mt-1">
                {monitorData.unresolvedDiscrepancyCount > 0
                  ? `${monitorData.unresolvedDiscrepancyCount} ca đóng quỹ có chênh lệch cần Quản lý xác nhận`
                  : 'Tất cả ca có chênh lệch đều đã được đối soát xong'}
              </p>
            </div>
            {monitorData.unresolvedShifts?.[0] && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDiscrepancyFilter('UNRESOLVED');
                    setStatusFilter('CLOSED');
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Lọc tất cả
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResolveModalShift(monitorData.unresolvedShifts[0]);
                    setResolutionType('CONFIRMED');
                    setResolutionNote('');
                    setResolveError('');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Xử lý ca {monitorData.unresolvedShifts[0].shiftCode}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-3 shadow-xs">
        {/* Hàng 1: Các bộ lọc chính giãn đều chiều ngang */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            isSuperAdmin ? 'lg:grid-cols-5' : isManagerOrAdmin && cashiers.length > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
          } gap-2.5`}
        >
          {/* Search shiftCode */}
          <div className="flex items-center gap-2 bg-slate-950 px-3 py-2 rounded-xl border border-slate-700/80 text-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm mã ca (SHF-...)"
              className="bg-transparent text-slate-100 text-xs focus:outline-none w-full"
            />
          </div>

          {/* Branch Filter (Super Admin) */}
          {isSuperAdmin && (
            <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 rounded-xl border border-slate-700 text-xs">
              <Building2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full bg-slate-900 text-slate-100 text-xs focus:outline-none cursor-pointer [color-scheme:dark]"
              >
                <option value="ALL" className="bg-slate-900 text-slate-100">
                  Tất cả chi nhánh
                </option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id} className="bg-slate-900 text-slate-100">
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Cashier Filter */}
          {isManagerOrAdmin && cashiers.length > 0 && (
            <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 rounded-xl border border-slate-700 text-xs">
              <User className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <select
                value={cashierFilter}
                onChange={(e) => setCashierFilter(e.target.value)}
                className="w-full bg-slate-900 text-slate-100 text-xs focus:outline-none cursor-pointer [color-scheme:dark]"
              >
                <option value="ALL" className="bg-slate-900 text-slate-100">
                  Tất cả thu ngân
                </option>
                {cashiers.map((c) => (
                  <option key={c._id} value={c._id} className="bg-slate-900 text-slate-100">
                    {c.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Status Filter */}
          <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 rounded-xl border border-slate-700 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full bg-slate-900 text-slate-100 text-xs focus:outline-none cursor-pointer [color-scheme:dark]"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">
                Tất cả trạng thái
              </option>
              <option value="OPEN" className="bg-slate-900 text-slate-100">
                Đang mở ca
              </option>
              <option value="CLOSED" className="bg-slate-900 text-slate-100">
                Đã chốt ca
              </option>
            </select>
          </div>

          {/* Discrepancy Filter */}
          <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 rounded-xl border border-slate-700 text-xs">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              value={discrepancyFilter}
              onChange={(e) => setDiscrepancyFilter(e.target.value)}
              className="w-full bg-slate-900 text-slate-100 text-xs focus:outline-none cursor-pointer [color-scheme:dark]"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">
                Mọi đối soát két
              </option>
              <option value="HAS_DISCREPANCY" className="bg-slate-900 text-slate-100">
                Có chênh lệch két
              </option>
              <option value="UNRESOLVED" className="bg-slate-900 text-slate-100">
                Lệch chưa xử lý
              </option>
              <option value="RESOLVED" className="bg-slate-900 text-slate-100">
                Lệch đã lập biên bản
              </option>
            </select>
          </div>
        </div>

        {/* Hàng 2: Chọn khoảng thời gian & nút thao tác cân 2 đầu */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2 bg-slate-950/70 px-3 py-1.5 rounded-xl border border-slate-800 text-xs">
            <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <input
              type="datetime-local"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-slate-900 text-slate-100 text-xs px-2 py-1 rounded-lg border border-slate-700/80 focus:outline-none focus:border-blue-500 [color-scheme:dark]"
              title="Từ thời điểm"
            />
            <span className="text-slate-400">→</span>
            <input
              type="datetime-local"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-slate-900 text-slate-100 text-xs px-2 py-1 rounded-lg border border-slate-700/80 focus:outline-none focus:border-blue-500 [color-scheme:dark]"
              title="Đến thời điểm"
            />
            <div className="flex items-center gap-1.5 pl-1 border-l border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const pad = (n) => String(n).padStart(2, '0');
                  const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
                  setDateFrom(`${ymd}T00:00`);
                  setDateTo(`${ymd}T23:59`);
                  setCurrentPage(1);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
              >
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
                  const toLocal = (d) => {
                    const pad = (n) => String(n).padStart(2, '0');
                    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                  };
                  setDateFrom(toLocal(start));
                  setDateTo(toLocal(now));
                  setCurrentPage(1);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold cursor-pointer"
              >
                7 ngày
              </button>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 rounded-lg text-rose-400 hover:bg-rose-500/10 text-[11px] font-semibold cursor-pointer"
                >
                  Xóa ngày
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(searchInput || statusFilter !== 'ALL' || discrepancyFilter !== 'ALL' || cashierFilter !== 'ALL' || selectedBranchId !== 'ALL' || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSelectedBranchId('ALL');
                  setCashierFilter('ALL');
                  setStatusFilter('ALL');
                  setDiscrepancyFilter('ALL');
                  setDateFrom('');
                  setDateTo('');
                  setCurrentPage(1);
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Đặt lại
              </button>
            )}
            <button
              type="button"
              onClick={loadShifts}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 text-xs font-semibold transition-colors cursor-pointer"
            >
              Làm mới
            </button>
          </div>
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-rose-400 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Data Table */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950/90 text-slate-400 uppercase tracking-wider text-[11px] font-bold border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Mã Ca Trực</th>
                <th className="py-3 px-4">Chi Nhánh &amp; Thu Ngân</th>
                <th className="py-3 px-4">Thời Gian Ca</th>
                <th className="py-3 px-4 text-right">Tiền Đầu Ca</th>
                <th className="py-3 px-4 text-right">Thu Tiền Mặt</th>
                <th className="py-3 px-4 text-right">Đã Rút Nộp</th>
                <th className="py-3 px-4 text-right">Đếm Thực Tế</th>
                <th className="py-3 px-4 text-center">Chênh Lệch Quỹ</th>
                <th className="py-3 px-4 text-center">Trạng Thái</th>
                <th className="py-3 px-4 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400 text-xs">
                    Đang tải danh sách ca thu ngân...
                  </td>
                </tr>
              ) : shifts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500 text-xs">
                    Không có ca làm việc nào phù hợp với bộ lọc.
                  </td>
                </tr>
              ) : (
                shifts.map((shift) => {
                  const isOpen = shift.status === 'OPEN';
                  const discrepancy = Number(shift.discrepancy) || 0;
                  const isResolved = shift.discrepancyResolution?.status === 'RESOLVED';
                  const totalDrops = (shift.cashDrops || []).reduce(
                    (s, d) => s + (Number(d.amount) || 0),
                    0
                  );
                  const openHours = isOpen
                    ? Math.floor((renderNow - new Date(shift.openedAt).getTime()) / (1000 * 60 * 60))
                    : 0;
                  const isOverdueOpen = isOpen && openHours >= 12;

                  const isExpanded = String(expandedShiftId) === String(shift._id);

                  return (
                    <React.Fragment key={shift._id}>
                      <tr
                        onClick={() => toggleExpandShift(shift)}
                        className={`cursor-pointer transition-colors ${isExpanded ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'}`}
                      >
                        <td className="py-3.5 px-4 font-mono font-bold text-blue-400">
                          <div>{shift.shiftCode}</div>
                          {isOverdueOpen && (
                            <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-sans text-amber-300">
                              <Clock className="w-2.5 h-2.5" />
                              Mở {openHours}h
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-white">{shift.branchId?.name || 'Showroom'}</div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                            <User className="w-3 h-3 text-slate-500" />
                            <span>{shift.cashierId?.fullName || 'Thu ngân'}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="text-[11px] text-slate-300">
                            Mở: {new Date(shift.openedAt).toLocaleString('vi-VN')}
                          </div>
                          {shift.closedAt && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Đóng: {new Date(shift.closedAt).toLocaleString('vi-VN')}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-slate-300">
                          {formatVND(shift.openingBalance)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-400">
                          +{formatVND(shift.cashSales)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-amber-400">
                          {totalDrops > 0 ? `-${formatVND(totalDrops)}` : '0 ₫'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-white">
                          {isOpen ? (
                            <span className="text-slate-400 font-normal italic">Đang hoạt động</span>
                          ) : (
                            formatVND(shift.actualEndingBalance)
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {isOpen ? (
                            <span className="text-slate-400">—</span>
                          ) : discrepancy === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/80 text-emerald-400 border border-emerald-500/40">
                              <CheckCircle2 className="w-3 h-3" />
                              CÂN KHỚP
                            </span>
                          ) : (
                            <div className="inline-flex flex-col items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                  discrepancy > 0
                                    ? 'bg-amber-950/80 text-amber-400 border border-amber-500/40'
                                    : 'bg-rose-950/80 text-rose-400 border border-rose-500/40'
                                }`}
                              >
                                {discrepancy > 0 ? '+' : ''}
                                {formatVND(discrepancy)}
                              </span>
                              <span
                                className={`text-[9px] font-bold uppercase ${
                                  isResolved ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {isResolved ? 'Đã xử lý' : 'Chờ biên bản'}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          {isOpen ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-950/80 text-blue-400 border border-blue-500/40">
                              <Unlock className="w-3 h-3" />
                              ĐANG MỞ
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                              <Lock className="w-3 h-3" />
                              ĐÃ CHỐT
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isOpen && isManagerOrAdmin && (
                              <button
                                type="button"
                                onClick={() => openForceCloseModal(shift)}
                                className="px-2.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 text-amber-300 border border-amber-500/30 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                title="Quản lý chốt ca hộ thu ngân"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Chốt hộ</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setPrintShift(shift)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700/80 inline-flex items-center transition-colors cursor-pointer"
                              title="In biên bản bàn giao ca"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <span className="p-1.5 rounded-lg bg-slate-800/80 text-slate-300 border border-slate-700/80 inline-flex items-center">
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-blue-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                            </span>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-950/80">
                          <td colSpan={10} className="p-0 border-b border-blue-500/30">
                            <div className="p-5 space-y-4">
                              {loadingDetail ? (
                                <div className="py-6 text-center text-slate-400">
                                  Đang tải chi tiết đơn hàng &amp; đối soát ca...
                                </div>
                              ) : (
                                <>
                                  {/* 1. Cash Drawer vs Bank Transfer/VNPAY Summary */}
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                                      <h4 className="font-bold text-emerald-300 flex items-center gap-1.5 text-xs">
                                        <Coins className="w-4 h-4" />
                                        Đối Soát Két Tiền Mặt
                                      </h4>
                                      <div className="space-y-1.5 text-xs">
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">Quỹ đầu ca:</span>
                                          <span className="font-mono text-white">{formatVND(shift.openingBalance)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">Thu bán hàng tiền mặt:</span>
                                          <span className="font-mono text-emerald-400">+{formatVND(shift.cashSales)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">Thu nội bộ (Cash In):</span>
                                          <span className="font-mono text-emerald-300">+{formatVND(shift.cashInTotal)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">Chi nội bộ (Cash Out):</span>
                                          <span className="font-mono text-rose-400">-{formatVND(shift.cashOutTotal)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">Hoàn trả tiền mặt:</span>
                                          <span className="font-mono text-rose-400">-{formatVND(shift.cashRefunds)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">Nộp két an toàn:</span>
                                          <span className="font-mono text-amber-400">-{formatVND(totalDrops)}</span>
                                        </div>
                                        <div className="flex justify-between pt-2 border-t border-slate-800 font-bold">
                                          <span className="text-slate-200">Lý thuyết két mặt:</span>
                                          <span className="font-mono text-blue-400">
                                            {formatVND(shift.expectedEndingBalance)}
                                          </span>
                                        </div>
                                        {!isOpen && (
                                          <div className="flex justify-between font-bold">
                                            <span className="text-slate-200">Kiểm đếm thực tế (Chênh lệch):</span>
                                            <span
                                              className={`font-mono ${discrepancy === 0 ? 'text-emerald-400' : 'text-amber-400'}`}
                                            >
                                              {formatVND(shift.actualEndingBalance)} ({discrepancy >= 0 ? '+' : ''}
                                              {formatVND(discrepancy)})
                                            </span>
                                          </div>
                                        )}
                                        {shift.discrepancyNote && (
                                          <div className="pt-2 border-t border-slate-800/80 text-[11px] text-amber-200">
                                            <span className="text-slate-400">Giải trình lúc chốt ca: </span>
                                            {shift.discrepancyNote}
                                          </div>
                                        )}
                                      </div>

                                      {/* Bảng mệnh giá tiền kiểm đếm */}
                                      {Array.isArray(shift.denominations) && shift.denominations.length > 0 && (
                                        <div className="pt-3 border-t border-slate-800 space-y-1.5">
                                          <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                                            <Banknote className="w-3.5 h-3.5 text-emerald-400" />
                                            Bảng kê mệnh giá tiền thực đếm
                                          </div>
                                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                                            {shift.denominations
                                              .filter((d) => Number(d.count) > 0)
                                              .map((d, idx) => (
                                                <div
                                                  key={idx}
                                                  className="flex items-center justify-between px-2 py-1 rounded bg-slate-950 border border-slate-800 font-mono"
                                                >
                                                  <span className="text-slate-400">
                                                    {Number(d.denomination).toLocaleString('vi-VN')}
                                                  </span>
                                                  <span className="text-emerald-300 font-bold">×{d.count}</span>
                                                </div>
                                              ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>

                                    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                                      <h4 className="font-bold text-cyan-300 flex items-center gap-1.5 text-xs">
                                        <CreditCard className="w-4 h-4" />
                                        Doanh Thu Phi Tiền Mặt (Không vào két mặt)
                                      </h4>
                                      <div className="space-y-1.5 text-xs">
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">
                                            Chuyển khoản VietQR ({shiftDetail?.bankTransferSummary?.count || 0} đơn):
                                          </span>
                                          <span className="font-mono font-bold text-cyan-300">
                                            {formatVND(shiftDetail?.bankTransferSummary?.totalAmount || 0)}
                                          </span>
                                        </div>
                                        <div className="flex justify-between">
                                          <span className="text-slate-400">
                                            VNPAY QR ({shiftDetail?.vnpaySummary?.count || 0} đơn):
                                          </span>
                                          <span className="font-mono font-bold text-blue-300">
                                            {formatVND(shiftDetail?.vnpaySummary?.totalAmount || 0)}
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-800">
                                          * Tiền chuyển khoản / VNPAY đi thẳng vào tài khoản công ty nên không làm lệch tiền
                                          mặt trong két ca.
                                        </p>
                                      </div>
                                    </div>
                                  </div>

                                  {/* 1B. Biên bản Đối Soát & Xử Lý Chênh Lệch Quỹ (Tách riêng biệt) */}
                                  {!isOpen && discrepancy !== 0 && (
                                    <div
                                      className={`rounded-2xl border p-4 space-y-3 ${
                                        isResolved
                                          ? 'border-emerald-500/30 bg-emerald-950/15'
                                          : 'border-amber-500/30 bg-amber-950/15'
                                      }`}
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h4
                                          className={`font-bold flex items-center gap-1.5 text-xs ${
                                            isResolved ? 'text-emerald-400' : 'text-amber-300'
                                          }`}
                                        >
                                          {isResolved ? (
                                            <CheckCircle2 className="w-4 h-4" />
                                          ) : (
                                            <ShieldAlert className="w-4 h-4" />
                                          )}
                                          Biên Bản Đối Soát &amp; Xử Lý Chênh Lệch Quỹ Cuối Ca
                                        </h4>
                                        <span
                                          className={`font-mono font-bold text-xs px-2.5 py-0.5 rounded-full border ${
                                            discrepancy > 0
                                              ? 'bg-amber-950/80 text-amber-300 border-amber-500/40'
                                              : 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                                          }`}
                                        >
                                          Chênh lệch: {discrepancy > 0 ? '+' : ''}
                                          {formatVND(discrepancy)}
                                        </span>
                                      </div>

                                      {isResolved ? (
                                        <div className="p-3 rounded-xl bg-slate-950/70 border border-emerald-500/30 space-y-1 text-xs">
                                          <div>
                                            <span className="text-slate-400">Hình thức xử lý: </span>
                                            <span className="text-emerald-300 font-semibold">
                                              {RESOLUTION_LABELS[shift.discrepancyResolution?.resolutionType] ||
                                                shift.discrepancyResolution?.resolutionType}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-slate-400">Ghi chú biên bản: </span>
                                            <span className="text-slate-200">{shift.discrepancyResolution?.note}</span>
                                          </div>
                                          <div className="text-[11px] text-slate-400">
                                            Người duyệt: {shift.discrepancyResolution?.resolvedByName || 'Quản lý'} •{' '}
                                            {shift.discrepancyResolution?.resolvedAt
                                              ? new Date(shift.discrepancyResolution.resolvedAt).toLocaleString('vi-VN')
                                              : ''}
                                          </div>
                                        </div>
                                      ) : isManagerOrAdmin ? (
                                        <form
                                          onSubmit={(e) => handleResolveDiscrepancy(shift._id, e)}
                                          className="space-y-2.5"
                                        >
                                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                            <select
                                              value={resolutionType}
                                              onChange={(e) => setResolutionType(e.target.value)}
                                              className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
                                            >
                                              <option value="CONFIRMED" className="bg-slate-900 text-slate-100">
                                                Xác nhận khớp / Sai số cho phép sau kiểm tra
                                              </option>
                                              <option value="DEDUCT_STAFF" className="bg-slate-900 text-slate-100">
                                                Quy trách nhiệm / Khấu trừ thu ngân
                                              </option>
                                              <option value="BRANCH_EXPENSE" className="bg-slate-900 text-slate-100">
                                                Hạch toán chi phí / hao hụt chi nhánh
                                              </option>
                                              <option value="FOUND_LATER" className="bg-slate-900 text-slate-100">
                                                Đã tìm lại tiền / Điều chỉnh bổ sung
                                              </option>
                                            </select>
                                            <div className="md:col-span-2 flex gap-2">
                                              <input
                                                type="text"
                                                required
                                                minLength={3}
                                                value={resolutionNote}
                                                onChange={(e) => setResolutionNote(e.target.value)}
                                                placeholder="Nhập ghi chú biên bản đối soát (tối thiểu 3 ký tự)..."
                                                className="flex-1 px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100"
                                              />
                                              <button
                                                type="submit"
                                                disabled={resolving}
                                                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs cursor-pointer disabled:opacity-50 shrink-0"
                                              >
                                                {resolving ? 'Đang lưu...' : 'Lưu biên bản'}
                                              </button>
                                            </div>
                                          </div>
                                          {resolveError && (
                                            <div className="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 px-3 py-2 rounded-xl">
                                              {resolveError}
                                            </div>
                                          )}
                                        </form>
                                      ) : null}
                                    </div>
                                  )}

                                  {/* 2. Cash Vouchers & Drops */}
                                  {(Array.isArray(shift.cashVouchers) && shift.cashVouchers.length > 0) ||
                                  (Array.isArray(shift.cashDrops) && shift.cashDrops.length > 0) ? (
                                    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
                                      <h4 className="font-bold text-slate-200 text-xs">
                                        Phiếu Thu / Chi nội bộ &amp; Nộp két an toàn
                                      </h4>
                                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                        {(shift.cashVouchers || []).map((v, i) => (
                                          <div
                                            key={v._id || `v-${i}`}
                                            className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950 border border-slate-800"
                                          >
                                            <div className="min-w-0">
                                              <span
                                                className={`font-bold mr-1.5 ${v.type === 'IN' ? 'text-emerald-400' : 'text-rose-400'}`}
                                              >
                                                [{v.type === 'IN' ? 'THU' : 'CHI'}]
                                              </span>
                                              <span className="text-slate-200">{v.reason}</span>
                                            </div>
                                            <span
                                              className={`font-mono font-bold shrink-0 ${v.type === 'IN' ? 'text-emerald-400' : 'text-rose-400'}`}
                                            >
                                              {v.type === 'IN' ? '+' : '-'}
                                              {formatVND(v.amount)}
                                            </span>
                                          </div>
                                        ))}
                                        {(shift.cashDrops || []).map((d, i) => (
                                          <div
                                            key={d._id || `d-${i}`}
                                            className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950 border border-slate-800"
                                          >
                                            <div className="min-w-0">
                                              <span className="font-bold mr-1.5 text-amber-400">[NỘP KÉT]</span>
                                              <span className="text-slate-200">{d.reason || 'Nộp két an toàn'}</span>
                                            </div>
                                            <span className="font-mono font-bold shrink-0 text-amber-400">
                                              -{formatVND(d.amount)}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ) : null}

                                  {/* 3. Orders in Shift */}
                                  <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                                    <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs font-bold text-slate-200">
                                      <span className="flex items-center gap-1.5">
                                        <ShoppingBag className="w-3.5 h-3.5 text-blue-400" />
                                        Đơn hàng phát sinh trong ca ({(shiftDetail?.orders || []).length})
                                      </span>
                                    </div>
                                    {(shiftDetail?.orders || []).length === 0 ? (
                                      <div className="p-4 text-center text-slate-500 text-xs">
                                        Chưa có đơn hàng nào phát sinh trong khung giờ ca này.
                                      </div>
                                    ) : (
                                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
                                        {(shiftDetail?.orders || []).map((ord) => {
                                          const isOrdExpanded = String(expandedOrderId) === String(ord._id);
                                          const ordItems = Array.isArray(ord.items) ? ord.items : [];
                                          return (
                                            <div key={ord._id} className="bg-slate-900/30">
                                              <div
                                                onClick={() =>
                                                  setExpandedOrderId((prev) =>
                                                    String(prev) === String(ord._id) ? null : ord._id
                                                  )
                                                }
                                                className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer hover:bg-slate-800/40 transition-colors"
                                              >
                                                <div className="min-w-0 flex items-center gap-2">
                                                  {isOrdExpanded ? (
                                                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                  ) : (
                                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                  )}
                                                  <span className="font-mono font-bold text-blue-400">{ord.orderCode}</span>
                                                  <span className="text-slate-300 truncate">
                                                    {ord.customerInfo?.fullName || 'Khách lẻ'}
                                                  </span>
                                                  <span className="text-slate-500 font-mono text-[10px] shrink-0">
                                                    {new Date(ord.createdAt).toLocaleTimeString('vi-VN')}
                                                  </span>
                                                </div>
                                                <div className="flex items-center gap-2 shrink-0">
                                                  <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300">
                                                    {ord.paymentMethod}
                                                  </span>
                                                  <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                                                    {ord.orderStatus}
                                                  </span>
                                                  <span className="font-mono font-bold text-emerald-400">
                                                    {formatVND(ord.totalAmount)}
                                                  </span>
                                                  <Link
                                                    to={`/portal/branch/orders?search=${encodeURIComponent(ord.orderCode)}`}
                                                    onClick={(e) => e.stopPropagation()}
                                                    title="Mở đơn hàng này ở Quản lý Đơn hàng Chi nhánh"
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-[10px] font-semibold text-blue-300"
                                                  >
                                                    <span>Chi tiết ĐH</span>
                                                    <ExternalLink className="w-2.5 h-2.5" />
                                                  </Link>
                                                </div>
                                              </div>

                                              {isOrdExpanded && (
                                                <div className="px-8 pb-3 pt-1 bg-slate-950/70 border-t border-slate-800/60 space-y-1.5 text-[11px]">
                                                  {ordItems.map((it, idx) => (
                                                    <div key={it._id || idx} className="flex items-start justify-between gap-3 py-1">
                                                      <div className="min-w-0">
                                                        <span className="font-semibold text-slate-200">{it.productName}</span>
                                                        <span className="text-slate-500 font-mono ml-2">
                                                          ({it.sku}) × {it.quantity}
                                                        </span>
                                                        {Array.isArray(it.serialsAssigned) &&
                                                          it.serialsAssigned.length > 0 && (
                                                            <div className="text-[10px] font-mono text-cyan-300 mt-0.5">
                                                              S/N: {it.serialsAssigned.join(', ')}
                                                            </div>
                                                          )}
                                                      </div>
                                                      <span className="font-mono text-slate-300 shrink-0">
                                                        {formatVND(it.subtotal || (it.unitPrice || 0) * (it.quantity || 1))}
                                                      </span>
                                                    </div>
                                                  ))}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <DataTablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalItems={totalItems}
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setCurrentPage(1);
          }}
          variant="dark"
          itemName="ca thu ngân"
        />
      </div>

      {/* Quick Discrepancy Resolution Modal (from Live Monitor Banner) */}
      {resolveModalShift && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setResolveModalShift(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-black text-white">
                <AlertCircle className="w-4 h-4 text-amber-400" />
                Xử lý chênh lệch ca {resolveModalShift.shiftCode}
              </div>
              <button
                type="button"
                onClick={() => setResolveModalShift(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => handleResolveDiscrepancy(resolveModalShift._id, e)} className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Thu ngân:</span>
                  <span className="text-white font-semibold">{resolveModalShift.cashierId?.fullName || 'Thu ngân'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Lý thuyết két:</span>
                  <span className="font-mono text-slate-200">{formatVND(resolveModalShift.expectedEndingBalance)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Thực đếm chốt ca:</span>
                  <span className="font-mono text-white">{formatVND(resolveModalShift.actualEndingBalance)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-800 font-bold">
                  <span className="text-slate-300">Chênh lệch:</span>
                  <span className="font-mono text-rose-400">
                    {Number(resolveModalShift.discrepancy) > 0 ? '+' : ''}
                    {formatVND(resolveModalShift.discrepancy)}
                  </span>
                </div>
                {resolveModalShift.discrepancyNote && (
                  <div className="text-[11px] text-amber-200 pt-1">
                    Giải trình thu ngân: {resolveModalShift.discrepancyNote}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Hình thức xử lý</label>
                <select
                  value={resolutionType}
                  onChange={(e) => setResolutionType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
                >
                  <option value="CONFIRMED" className="bg-slate-900 text-slate-100">
                    Xác nhận khớp / Sai số cho phép sau kiểm tra
                  </option>
                  <option value="DEDUCT_STAFF" className="bg-slate-900 text-slate-100">
                    Quy trách nhiệm / Khấu trừ thu ngân
                  </option>
                  <option value="BRANCH_EXPENSE" className="bg-slate-900 text-slate-100">
                    Hạch toán chi phí / hao hụt chi nhánh
                  </option>
                  <option value="FOUND_LATER" className="bg-slate-900 text-slate-100">
                    Đã tìm lại tiền / Điều chỉnh bổ sung
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Biên bản ghi chú</label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Nhập lý do xác nhận / đối soát..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100"
                />
              </div>

              {resolveError && (
                <div className="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 px-3 py-2 rounded-xl">
                  {resolveError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResolveModalShift(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={resolving}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {resolving ? 'Đang lưu...' : 'Lưu biên bản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manager Force Close Open Shift Modal */}
      {closeModalShift && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCloseModalShift(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-black text-white">
                <Lock className="w-4 h-4 text-amber-400" />
                Chốt ca hộ thu ngân — {closeModalShift.shiftCode}
              </div>
              <button
                type="button"
                onClick={() => setCloseModalShift(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleForceCloseShift} className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Thu ngân mở ca:</span>
                  <span className="text-white font-semibold">{closeModalShift.cashierId?.fullName || 'Thu ngân'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Tiền mặt lý thuyết trong két:</span>
                  <span className="font-mono font-bold text-emerald-400">
                    {formatVND(closeModalShift.expectedEndingBalance)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  Số tiền thực tế kiểm đếm (VNĐ)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={closeActualBalance}
                  onChange={(e) => setCloseActualBalance(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  Ghi chú bàn giao / giải trình (bắt buộc nếu có lệch)
                </label>
                <textarea
                  rows={2}
                  value={closeNote}
                  onChange={(e) => setCloseNote(e.target.value)}
                  placeholder="Ví dụ: Thu ngân hết ca về trước, Quản lý kiểm đếm và chốt hộ..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100"
                />
              </div>

              {closeError && (
                <div className="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/30 px-3 py-2 rounded-xl">
                  {closeError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCloseModalShift(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={closingShift}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {closingShift ? 'Đang chốt ca...' : 'Xác nhận chốt ca hộ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Handover Print Modal */}
      <ShiftHandoverPrintModal
        isOpen={Boolean(printShift)}
        onClose={() => setPrintShift(null)}
        shift={printShift}
      />
        </>
      )}
    </div>
  );
};

export default PosShiftReportPage;
