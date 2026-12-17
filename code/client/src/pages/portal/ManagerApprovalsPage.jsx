import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  AlertTriangle,
  Banknote,
  RotateCcw,
  Ban,
  User,
  Search,
  Building2,
  FileCheck2
} from 'lucide-react';
import approvalService from '../../features/approvals/services/approvalService.js';
import DataTablePagination from '../../components/common/DataTablePagination';

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;

const TYPE_META = {
  HIGH_VALUE_RETURN: {
    label: 'Hoàn tiền / Đổi trả lớn (> 5tr)',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: RotateCcw
  },
  LARGE_CASH_OUT: {
    label: 'Phiếu chi két lớn (> 1tr)',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: Banknote
  },
  VOID_POS_ORDER: {
    label: 'Hủy hóa đơn POS đã hoàn tất',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    icon: Ban
  },
  EXECUTIVE_EXPENSE: {
    label: 'Chi phí OPEX vượt ngưỡng (≥ 5tr)',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    icon: Building2
  },
  EXECUTIVE_HIGH_REFUND: {
    label: 'Hoàn tiền tối cao (> 20tr)',
    badgeClass: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
    icon: RotateCcw
  }
};

const STATUS_META = {
  PENDING: { label: 'Chờ duyệt', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  APPROVED: { label: 'Đã duyệt', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  REJECTED: { label: 'Từ chối', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
  CANCELLED: { label: 'Đã hủy', cls: 'bg-slate-700/60 text-slate-300 border-slate-600' }
};

export const ManagerApprovalsPage = () => {
  const [searchParams] = useSearchParams();
  const authUser = useSelector((state) => state.auth?.user);
  const canReview = ['BRANCH_MANAGER', 'SUPER_ADMIN'].includes(authUser?.role);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';
  const isBranchManager = authUser?.role === 'BRANCH_MANAGER';
  const myUserId = String(authUser?.id || authUser?._id || '');

  const [levelView, setLevelView] = useState(isSuperAdmin || searchParams.get('level') === 'EXECUTIVE' ? 'EXECUTIVE' : 'BRANCH_MANAGER'); // 'BRANCH_MANAGER' | 'EXECUTIVE' | 'ALL'
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);

  const [refreshTick, setRefreshTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const [requests, setRequests] = useState([]);
  const [actionId, setActionId] = useState('');

  const [approveTarget, setApproveTarget] = useState(null);
  const [approveNote, setApproveNote] = useState('');
  const [rejectTarget, setRejectTarget] = useState(null);
  const [reviewNote, setReviewNote] = useState('');
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const requestKey = `${levelView}:${statusFilter}:${typeFilter}:${debouncedSearch}:${currentPage}:${pageSize}:${refreshTick}`;
  const loading = loadedKey !== requestKey;

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    let cancelled = false;
    const params = {
      status: statusFilter,
      type: typeFilter,
      search: debouncedSearch,
      page: currentPage,
      limit: pageSize
    };
    const focusedRequestId = searchParams.get('requestId');
    if (focusedRequestId) params.requestId = focusedRequestId;
    if (isBranchManager || (isSuperAdmin && levelView !== 'ALL')) {
      params.approvalLevel = levelView;
    }

    approvalService
      .getRequests(params)
      .then((data) => {
        if (!cancelled) {
          setRequests(data?.requests || []);
          setTotalItems(Number(data?.pagination?.total || 0));
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setToast({
            type: 'error',
            message: err?.response?.data?.message || err?.message || 'Không thể tải danh sách phê duyệt.'
          });
          setLoadedKey(requestKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [levelView, statusFilter, typeFilter, debouncedSearch, currentPage, pageSize, isBranchManager, isSuperAdmin, requestKey, searchParams]);

  const requestId = searchParams.get('requestId');
  const visibleRequests = requestId
    ? requests.filter((item) => String(item._id) === requestId)
    : requests;

  const handleConfirmApprove = async (e) => {
    e.preventDefault();
    if (!approveTarget) return;
    setActionId(approveTarget._id);
    try {
      await approvalService.approveRequest(
        approveTarget._id,
        approveNote.trim() || 'Quản lý chi nhánh đã phê duyệt'
      );
      showToast('success', `Đã duyệt yêu cầu ${approveTarget.requestCode} và tự động thực thi nghiệp vụ!`);
      setApproveTarget(null);
      setApproveNote('');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      showToast('error', err?.response?.data?.message || err?.message || 'Lỗi khi phê duyệt yêu cầu.');
    } finally {
      setActionId('');
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setActionId(rejectTarget._id);
    try {
      await approvalService.rejectRequest(
        rejectTarget._id,
        reviewNote.trim() || 'Quản lý chi nhánh từ chối phê duyệt'
      );
      showToast('success', `Đã từ chối yêu cầu ${rejectTarget.requestCode}.`);
      setRejectTarget(null);
      setReviewNote('');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      showToast('error', err?.response?.data?.message || err?.message || 'Không thể từ chối yêu cầu.');
    } finally {
      setActionId('');
    }
  };

  const handleCancelRequest = async (reqItem) => {
    setActionId(reqItem._id);
    try {
      await approvalService.cancelRequest(reqItem._id, 'Người gửi tự hủy yêu cầu phê duyệt');
      showToast('success', `Đã hủy yêu cầu ${reqItem.requestCode}.`);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      showToast('error', err?.response?.data?.message || err?.message || 'Không thể hủy yêu cầu.');
    } finally {
      setActionId('');
    }
  };

  const renderPayloadDetails = (reqItem) => {
    const p = reqItem.payload || {};
    if (reqItem.type === 'LARGE_CASH_OUT') {
      return (
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-300 bg-slate-950/60 border border-slate-800/70 rounded-xl px-3 py-2">
          <span>
            Hạng mục chi: <strong className="text-amber-300">{p.category || 'Chi phí vận hành quầy'}</strong>
          </span>
          {p.amount !== undefined && (
            <span>
              Số tiền yêu cầu: <strong className="font-mono text-white">{formatVND(p.amount)}</strong>
            </span>
          )}
        </div>
      );
    }

    if (reqItem.type === 'HIGH_VALUE_RETURN' || reqItem.type === 'EXECUTIVE_HIGH_REFUND') {
      const isExchange = p.mode === 'POS_EXCHANGE';
      const returnList = isExchange ? p.returnItems || [] : p.items || [];
      const newList = isExchange ? p.newItems || [] : [];
      const refundMethod = p.refundMethod || p.paymentMethod || 'CASH';

      return (
        <div className="text-[11px] text-slate-300 bg-slate-950/60 border border-slate-800/70 rounded-xl px-3 py-2 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">
              {isExchange ? 'Nghiệp vụ: Đổi / Trả hàng 2 vế tại quầy' : 'Nghiệp vụ: Hoàn trả hàng tại quầy'}
            </span>
            <span>
              Phương thức hoàn:{' '}
              <strong className="text-cyan-300">
                {refundMethod === 'BANK_TRANSFER' ? 'Chuyển khoản' : 'Tiền mặt tại quầy'}
              </strong>
            </span>
          </div>
          {returnList.length > 0 && (
            <div className="text-slate-400">
              Hàng khách trả:{' '}
              <span className="text-slate-200">
                {returnList
                  .map(
                    (it, idx) =>
                      `${it.sku || it.productName || `Sản phẩm #${idx + 1}`} (Số lượng: ${it.quantity || 1}${
                        it.condition === 'DEFECTIVE' ? ' - Lỗi DEFECTIVE' : ''
                      })`
                  )
                  .join(', ')}
              </span>
            </div>
          )}
          {newList.length > 0 && (
            <div className="text-slate-400">
              Hàng đổi mới:{' '}
              <span className="text-emerald-300">
                {newList
                  .map((it, idx) => `${it.sku || it.productName || `Sản phẩm #${idx + 1}`} (Số lượng: ${it.quantity || 1})`)
                  .join(', ')}
              </span>
            </div>
          )}
        </div>
      );
    }

    if (reqItem.type === 'EXECUTIVE_EXPENSE' && (p.items?.length || p.category)) {
      return (
        <div className="text-[11px] text-slate-300 bg-slate-950/60 border border-slate-800/70 rounded-xl px-3 py-2 space-y-1.5">
          <p className="font-semibold text-slate-200">Các khoản trong phiếu OPEX</p>
          {p.items?.length ? p.items.map((item, index) => (
            <div key={`${item.category}-${index}`} className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-slate-800/70 pt-1.5">
              <span><strong className="text-indigo-300">{item.category}</strong>{item.description ? ` · ${item.description}` : ''}</span>
              <strong className="font-mono text-white">{formatVND(item.amount)}</strong>
            </div>
          )) : <p>Danh mục OPEX: <strong className="text-indigo-300">{p.category}</strong></p>}
        </div>
      );
    }

    return null;
  };

  const renderExecutionResult = (reqItem) => {
    const res = reqItem.executionResult;
    if (reqItem.status !== 'APPROVED' || !res) return null;

    const parts = [];
    if (res.returnCode) parts.push(`Phiếu trả: ${res.returnCode}`);
    if (res.newOrderCode) parts.push(`Đơn đổi mới: ${res.newOrderCode}`);
    if (res.refundAmount !== undefined) parts.push(`Đã hoàn: ${formatVND(res.refundAmount)}`);
    if (res.shiftCode) parts.push(`Ca két: ${res.shiftCode}`);
    if (res.expectedEndingBalance !== undefined) parts.push(`Số dư két sau chi: ${formatVND(res.expectedEndingBalance)}`);
    if (res.orderCode) parts.push(`Đơn đã hủy: ${res.orderCode}`);
    if (res.expenseCode) parts.push(`Phiếu OPEX: ${res.expenseCode}`);

    if (parts.length === 0) return null;

    return (
      <div className="text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded-xl px-3 py-2 flex items-center gap-2">
        <FileCheck2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          <strong>Kết quả thực thi:</strong> {parts.join(' • ')}
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-5 font-sans text-slate-100 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-400 mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>Kiểm Soát Phê Duyệt</span>
          </div>
          <h1 className="text-xl font-black text-white">
            {canReview
              ? isSuperAdmin && levelView === 'EXECUTIVE'
                ? 'Phê Duyệt Cấp Trụ Sở (HQ)'
                : isSuperAdmin
                  ? 'Phê Duyệt Yêu Cầu Toàn Chuỗi'
                  : 'Phê Duyệt Yêu Cầu Chi Nhánh'
              : 'Yêu Cầu Chờ Duyệt'}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {canReview
              ? isSuperAdmin && levelView === 'EXECUTIVE'
                ? 'Danh sách các yêu cầu đã chuyển lên HQ cần Admin phê duyệt.'
                : isSuperAdmin
                  ? 'Theo dõi và xử lý mọi yêu cầu phê duyệt trong hệ thống.'
                  : 'Xác nhận duyệt hoàn tiền lớn, phiếu chi vượt ngưỡng và hủy hóa đơn tại quầy.'
              : 'Theo dõi trạng thái các yêu cầu vượt ngưỡng bạn đã gửi lên Quản lý chi nhánh.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRefreshTick((t) => t + 1)}
          disabled={loading}
          className="self-start sm:self-auto px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {toast && (
        <div
          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/80 border-rose-500/40 text-rose-300'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Level Switcher for Branch Manager */}
      {isBranchManager && (
        <div className="inline-flex bg-slate-900 border border-slate-800 rounded-2xl p-1 gap-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setLevelView('BRANCH_MANAGER');
              setCurrentPage(1);
            }}
            className={`px-3.5 py-1.5 rounded-xl cursor-pointer transition-all ${
              levelView === 'BRANCH_MANAGER' ? 'bg-rose-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Cần Chi nhánh duyệt
          </button>
          <button
            type="button"
            onClick={() => {
              setLevelView('EXECUTIVE');
              setCurrentPage(1);
            }}
            className={`px-3.5 py-1.5 rounded-xl cursor-pointer transition-all ${
              levelView === 'EXECUTIVE' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            Đã gửi lên HQ (Executive)
          </button>
        </div>
      )}

      {isSuperAdmin && (
        <div className="inline-flex flex-wrap bg-slate-900 border border-slate-800 rounded-2xl p-1 gap-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => { setLevelView('EXECUTIVE'); setCurrentPage(1); }}
            className={`px-3.5 py-1.5 rounded-xl cursor-pointer transition-all ${levelView === 'EXECUTIVE' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
          >
            Duyệt tối cao (HQ)
          </button>
          <button
            type="button"
            onClick={() => { setLevelView('ALL'); setCurrentPage(1); }}
            className={`px-3.5 py-1.5 rounded-xl cursor-pointer transition-all ${levelView === 'ALL' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
          >
            Tất cả cấp duyệt
          </button>
        </div>
      )}

      {/* Filters Row: Status Tabs + Type Filter + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="grid grid-cols-5 sm:inline-flex bg-slate-900 border border-slate-800 rounded-2xl p-1 gap-1 w-full md:w-auto">
          {[
            { id: 'PENDING', label: 'Chờ duyệt' },
            { id: 'APPROVED', label: 'Đã duyệt' },
            { id: 'REJECTED', label: 'Từ chối' },
            { id: 'CANCELLED', label: 'Đã hủy' },
            { id: 'ALL', label: 'Tất cả' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setCurrentPage(1);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                statusFilter === tab.id ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">Tất cả loại yêu cầu</option>
            <option value="HIGH_VALUE_RETURN">Hoàn tiền / Đổi trả lớn</option>
            <option value="LARGE_CASH_OUT">Phiếu chi két lớn</option>
            <option value="VOID_POS_ORDER">Hủy hóa đơn POS</option>
            {(isSuperAdmin || levelView === 'EXECUTIVE') && (
              <>
                <option value="EXECUTIVE_EXPENSE">Chi phí OPEX (HQ)</option>
                <option value="EXECUTIVE_HIGH_REFUND">Hoàn tiền tối cao (HQ)</option>
              </>
            )}
          </select>

          <div className="relative sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm mã APR, đơn/ca, người gửi..."
              className="w-full pl-8 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Mobile-First Cards List */}
      <div className="space-y-3">
        {visibleRequests.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-500">
            {loading ? 'Đang tải danh sách yêu cầu...' : 'Không có yêu cầu phê duyệt nào trong mục này.'}
          </div>
        ) : (
          visibleRequests.map((reqItem) => {
            const typeMeta = TYPE_META[reqItem.type] || TYPE_META.VOID_POS_ORDER;
            const statusMeta = STATUS_META[reqItem.status] || STATUS_META.PENDING;
            const TypeIcon = typeMeta.icon;
            const isBusy = actionId === reqItem._id;
            const canApproveThis =
              canReview &&
              reqItem.status === 'PENDING' &&
              (isSuperAdmin || reqItem.approvalLevel !== 'EXECUTIVE');
            const canCancelThis =
              reqItem.status === 'PENDING' &&
              (isSuperAdmin || String(reqItem.requestedBy?.userId || '') === myUserId);

            return (
              <div
                key={reqItem._id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-black text-cyan-400">
                      {reqItem.requestCode}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${typeMeta.badgeClass}`}>
                      <TypeIcon className="w-3 h-3" />
                      {typeMeta.label}
                    </span>
                    {reqItem.approvalLevel === 'EXECUTIVE' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-950/70 text-indigo-300 border border-indigo-500/30">
                        Cấp HQ (Super Admin)
                      </span>
                    )}
                  </div>

                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusMeta.cls}`}>
                    {statusMeta.label}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-950/70 border border-slate-800/80 rounded-xl p-3">
                  <div className="space-y-0.5 text-xs">
                    <p className="text-slate-400">
                      Chứng từ mục tiêu:{' '}
                      <strong className="font-mono text-white">{reqItem.targetCode}</strong>
                      {reqItem.branchId?.name && (
                        <span className="ml-2 text-[11px] text-slate-400">({reqItem.branchId.name})</span>
                      )}
                    </p>
                    <p className="text-slate-400 flex items-center gap-1.5 flex-wrap">
                      <User className="w-3.5 h-3.5 text-blue-400" />
                      <span>Người gửi: {reqItem.requestedBy?.fullName || 'Thu ngân'}</span>
                      <span className="text-slate-600">•</span>
                      <Clock className="w-3 h-3 text-slate-500" />
                      <span className="font-mono text-[11px]">
                        {reqItem.createdAt ? new Date(reqItem.createdAt).toLocaleString('vi-VN') : ''}
                      </span>
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-[10px] uppercase text-slate-500 block font-semibold">Giá trị tác động</span>
                    <span className="text-lg font-black font-mono text-rose-400">
                      {formatVND(reqItem.estimatedAmount)}
                    </span>
                  </div>
                </div>

                {renderPayloadDetails(reqItem)}

                <div className="text-xs text-slate-200">
                  <span className="text-slate-400 font-semibold">Lý do gửi: </span>
                  <span>{reqItem.reason}</span>
                </div>

                {renderExecutionResult(reqItem)}

                {reqItem.status !== 'PENDING' && (
                  <div className="text-[11px] text-slate-400 bg-slate-950/50 rounded-xl px-3 py-2 border border-slate-800/60">
                    {reqItem.status === 'CANCELLED' ? 'Người hủy: ' : 'Người duyệt: '}
                    <strong className="text-slate-200">{reqItem.reviewedBy?.fullName || 'Quản lý'}</strong>
                    {reqItem.reviewNote ? ` • Ghi chú: "${reqItem.reviewNote}"` : ''}
                  </div>
                )}

                {(canApproveThis || canCancelThis) && (
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
                    {canCancelThis && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleCancelRequest(reqItem)}
                        className="py-2 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5 text-rose-400" />
                        <span>Hủy yêu cầu</span>
                      </button>
                    )}

                    {canApproveThis && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectTarget(reqItem);
                            setReviewNote('');
                          }}
                          className="py-2 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Từ chối</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setApproveTarget(reqItem);
                            setApproveNote('Quản lý chi nhánh đã phê duyệt');
                          }}
                          className="py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/25 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isBusy ? 'Đang xử lý...' : 'Duyệt & Thực thi'}</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {totalItems > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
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
            itemLabel="yêu cầu phê duyệt"
          />
        </div>
      )}

      {/* Approve Confirmation Modal */}
      {approveTarget && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setApproveTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Xác nhận Duyệt &amp; Thực thi {approveTarget.requestCode}
            </h3>

            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
              <p className="text-slate-300">
                Chứng từ: <strong className="font-mono text-white">{approveTarget.targetCode}</strong>
              </p>
              <p className="text-slate-300">
                Giá trị tác động:{' '}
                <strong className="font-mono text-rose-400">{formatVND(approveTarget.estimatedAmount)}</strong>
              </p>
              <p className="text-slate-400 italic">Lý do: {approveTarget.reason}</p>
            </div>

            <form onSubmit={handleConfirmApprove} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Ghi chú phê duyệt (tùy chọn):</label>
                <input
                  type="text"
                  value={approveNote}
                  onChange={(e) => setApproveNote(e.target.value)}
                  placeholder="VD: Đã kiểm tra chứng từ & đồng ý chi..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setApproveTarget(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={Boolean(actionId)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {actionId ? 'Đang thực thi...' : 'Xác nhận Duyệt & Thực thi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRejectTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <XCircle className="w-4 h-4 text-rose-400" />
              Từ chối yêu cầu {rejectTarget.requestCode}
            </h3>
            <form onSubmit={handleConfirmReject} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Lý do từ chối gửi lại cho thu ngân:</label>
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="VD: Chưa đủ chứng từ / Cần kiểm tra lại Serial..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-rose-500"
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={Boolean(actionId)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Xác nhận Từ chối
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManagerApprovalsPage;
