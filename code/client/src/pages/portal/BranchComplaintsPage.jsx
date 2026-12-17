import { useState, useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Plus,
  CheckCircle2,
  RefreshCw,
  Wrench,
  Phone,
  User,
  MessageSquareWarning,
  Search,
  Clock,
  ExternalLink,
  ShieldAlert
} from 'lucide-react';
import complaintService from '../../features/complaints/services/complaintService.js';
import DataTablePagination from '../../components/common/DataTablePagination.jsx';

const getErrMsg = (err, fallback = 'Đã xảy ra lỗi.') =>
  err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || fallback;

const SLA_HOURS_BY_SEVERITY = {
  CRITICAL: 4,
  HIGH: 24,
  NORMAL: 48
};

const SEVERITY_META = {
  NORMAL: 'bg-slate-800 text-slate-300 border-slate-700',
  HIGH: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  CRITICAL: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
};

const STATUS_META = {
  OPEN: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  INVESTIGATING: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  RESOLVED: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  CLOSED: 'bg-slate-800 text-slate-400 border-slate-700'
};

const REQUEST_TYPE_META = {
  WARRANTY_REQUEST: {
    label: 'Yêu cầu Bảo hành',
    cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30'
  },
  RETURN_REQUEST: {
    label: 'Yêu cầu Đổi trả',
    cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
  },
  SERVICE_COMPLAINT: {
    label: 'Khiếu nại dịch vụ',
    cls: 'bg-slate-800 text-slate-300 border-slate-700'
  }
};

const computeSlaInfo = (complaint) => {
  const limitHours = SLA_HOURS_BY_SEVERITY[complaint.severity] || 24;
  const createdMs = new Date(complaint.createdAt).getTime();
  const isDone = ['RESOLVED', 'CLOSED'].includes(complaint.status);
  const endMs = isDone && complaint.resolvedAt ? new Date(complaint.resolvedAt).getTime() : Date.now();
  const elapsedHours = Math.max(0, Math.floor((endMs - createdMs) / (1000 * 60 * 60)));
  const breached = !isDone && elapsedHours > limitHours;
  return { limitHours, elapsedHours, breached, isDone };
};

export const BranchComplaintsPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const isManagerOrAdmin = ['BRANCH_MANAGER', 'SUPER_ADMIN'].includes(authUser?.role);

  const [activeTab, setActiveTab] = useState('COMPLAINTS'); // 'COMPLAINTS' | 'WARRANTY'
  const [complaints, setComplaints] = useState([]);
  const [watchlist, setWatchlist] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const [toast, setToast] = useState(null);

  // Filters & Pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Create Modal
  const [showCreate, setShowCreate] = useState(false);
  const [requestType, setRequestType] = useState('SERVICE_COMPLAINT');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderCode, setOrderCode] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [severity, setSeverity] = useState('HIGH');
  const [description, setDescription] = useState('');

  // Resolve Modal
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveStatus, setResolveStatus] = useState('RESOLVED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [compensationNote, setCompensationNote] = useState('');

  const [busy, setBusy] = useState(false);

  const requestKey = `${activeTab}:${refreshTick}`;
  const isLoading = loadedKey !== requestKey;

  const notify = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([complaintService.getComplaints(), complaintService.getWarrantyWatchlist()])
      .then(([cmpList, watchList]) => {
        if (!cancelled) {
          setComplaints(cmpList);
          setWatchlist(watchList);
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setToast({
            type: 'error',
            message: getErrMsg(err, 'Lỗi tải dữ liệu khiếu nại.')
          });
          setLoadedKey(requestKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey]);

  const enrichedComplaints = useMemo(
    () => complaints.map((c) => ({ ...c, sla: computeSlaInfo(c) })),
    [complaints]
  );

  const slaStats = useMemo(() => {
    const activeCount = enrichedComplaints.filter((c) => !c.sla.isDone).length;
    const breachedCount = enrichedComplaints.filter((c) => c.sla.breached).length;
    const attentionWarranty = watchlist.filter((w) => w.needsAttention).length;
    return { activeCount, breachedCount, attentionWarranty };
  }, [enrichedComplaints, watchlist]);

  const filteredComplaints = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedComplaints.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (severityFilter !== 'ALL' && c.severity !== severityFilter) return false;
      if (typeFilter !== 'ALL' && (c.requestType || 'SERVICE_COMPLAINT') !== typeFilter) return false;
      if (q) {
        const hay = `${c.complaintCode} ${c.orderCode} ${c.serialNumber} ${c.customerInfo?.fullName} ${c.customerInfo?.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedComplaints, searchTerm, statusFilter, severityFilter, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredComplaints.length / pageSize));
  const pagedComplaints = filteredComplaints.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await complaintService.createComplaint({
        requestType,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        orderCode: orderCode.trim(),
        serialNumber: serialNumber.trim(),
        severity,
        description: description.trim()
      });
      setShowCreate(false);
      setRequestType('SERVICE_COMPLAINT');
      setCustomerName('');
      setCustomerPhone('');
      setOrderCode('');
      setSerialNumber('');
      setDescription('');
      notify('success', `Đã tiếp nhận khiếu nại ${created?.complaintCode}`);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      notify('error', getErrMsg(err, 'Không thể tạo phiếu khiếu nại.'));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveSubmit = async (e) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setBusy(true);
    try {
      await complaintService.updateComplaint(resolveTarget._id, {
        status: resolveStatus,
        resolutionNote: resolutionNote.trim(),
        compensationNote: compensationNote.trim()
      });
      setResolveTarget(null);
      setResolutionNote('');
      setCompensationNote('');
      notify('success', 'Đã cập nhật phương án xử lý khiếu nại.');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      notify('error', getErrMsg(err, 'Không thể cập nhật.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 font-sans text-slate-100">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-400 mb-1">
            <MessageSquareWarning className="w-4 h-4" />
            <span>Chăm Sóc Khách Hàng &amp; Hậu Mãi</span>
          </div>
          <h1 className="text-xl font-black text-white">
            Khiếu Nại &amp; Hậu Mãi
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Theo dõi thời hạn xử lý khiếu nại (Khẩn cấp 4h • Nghiêm trọng 24h • Thường 48h) và các phiếu bảo hành trễ hẹn
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tạo phiếu khiếu nại</span>
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={isLoading}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* 3 SLA Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 rounded-2xl bg-slate-900 border border-blue-500/30 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400">Ca đang mở / xác minh</p>
            <p className="text-2xl font-black font-mono text-blue-400 mt-1">{slaStats.activeCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Tổng {complaints.length} phiếu đã tiếp nhận</p>
          </div>
          <MessageSquareWarning className="w-6 h-6 text-blue-400" />
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-rose-500/30 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400">Ca trễ hạn SLA</p>
            <p className={`text-2xl font-black font-mono mt-1 ${slaStats.breachedCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {slaStats.breachedCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Cần ưu tiên xử lý ngay lập tức</p>
          </div>
          <ShieldAlert className={`w-6 h-6 ${slaStats.breachedCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`} />
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400">Bảo hành cần gọi khách</p>
            <p className="text-2xl font-black font-mono text-amber-400 mt-1">{slaStats.attentionWarranty}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Trên tổng {watchlist.length} phiếu đang xử lý</p>
          </div>
          <Wrench className="w-6 h-6 text-amber-400" />
        </div>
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

      {/* Tabs */}
      <div className="inline-flex bg-slate-900 border border-slate-800 rounded-2xl p-1 gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('COMPLAINTS')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'COMPLAINTS' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Ca Khiếu Nại ({filteredComplaints.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('WARRANTY')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'WARRANTY' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>Bảo Hành Cần Chú Ý ({watchlist.length})</span>
        </button>
      </div>

      {activeTab === 'COMPLAINTS' ? (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="flex items-center gap-2 bg-slate-950 px-3 py-2 rounded-xl border border-slate-700/80">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Tìm mã phiếu, đơn, số điện thoại, tên..."
                className="bg-transparent text-slate-100 text-xs focus:outline-none w-full"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 cursor-pointer [color-scheme:dark]"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">Tất cả trạng thái</option>
              <option value="OPEN" className="bg-slate-900 text-slate-100">Chờ xử lý (OPEN)</option>
              <option value="INVESTIGATING" className="bg-slate-900 text-slate-100">Đang xác minh (INVESTIGATING)</option>
              <option value="RESOLVED" className="bg-slate-900 text-slate-100">Đã giải quyết (RESOLVED)</option>
              <option value="CLOSED" className="bg-slate-900 text-slate-100">Đã đóng (CLOSED)</option>
            </select>

            <select
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 cursor-pointer [color-scheme:dark]"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">Tất cả mức độ</option>
              <option value="CRITICAL" className="bg-slate-900 text-slate-100">Khẩn cấp (CRITICAL • 4h)</option>
              <option value="HIGH" className="bg-slate-900 text-slate-100">Nghiêm trọng (HIGH • 24h)</option>
              <option value="NORMAL" className="bg-slate-900 text-slate-100">Bình thường (NORMAL • 48h)</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 cursor-pointer [color-scheme:dark]"
            >
              <option value="ALL" className="bg-slate-900 text-slate-100">Mọi loại yêu cầu</option>
              <option value="SERVICE_COMPLAINT" className="bg-slate-900 text-slate-100">Khiếu nại dịch vụ</option>
              <option value="WARRANTY_REQUEST" className="bg-slate-900 text-slate-100">Yêu cầu Bảo hành</option>
              <option value="RETURN_REQUEST" className="bg-slate-900 text-slate-100">Yêu cầu Đổi trả</option>
            </select>
          </div>

          {/* Complaints List */}
          <div className="space-y-3">
            {pagedComplaints.map((c) => (
              <div
                key={c._id}
                className={`bg-slate-900 border rounded-2xl p-4 space-y-2.5 text-xs ${
                  c.sla.breached ? 'border-rose-500/50' : 'border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-cyan-400">{c.complaintCode}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        (REQUEST_TYPE_META[c.requestType] || REQUEST_TYPE_META.SERVICE_COMPLAINT).cls
                      }`}
                    >
                      {(REQUEST_TYPE_META[c.requestType] || REQUEST_TYPE_META.SERVICE_COMPLAINT).label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${SEVERITY_META[c.severity]}`}>
                      {c.severity}
                    </span>
                    {c.sla.breached ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Trễ SLA ({c.sla.elapsedHours}h / {c.sla.limitHours}h)
                      </span>
                    ) : !c.sla.isDone ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-cyan-400" />
                        Mở {c.sla.elapsedHours}h / Hạn {c.sla.limitHours}h
                      </span>
                    ) : null}
                    {c.orderCode && (
                      <Link
                        to={`/portal/branch/orders?search=${encodeURIComponent(c.orderCode)}`}
                        className="font-mono text-[11px] px-2 py-0.5 rounded bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-300 inline-flex items-center gap-1"
                        title="Xem chi tiết đơn hàng"
                      >
                        <span>Đơn: {c.orderCode}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </Link>
                    )}
                    {c.serialNumber && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-purple-300">
                        SN: {c.serialNumber}
                      </span>
                    )}
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_META[c.status]}`}>
                    {c.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="flex items-center gap-1 font-semibold">
                      <User className="w-3.5 h-3.5 text-blue-400" />
                      {c.customerInfo?.fullName}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-slate-400">
                      <Phone className="w-3.5 h-3.5" />
                      {c.customerInfo?.phone}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Tiếp nhận: {new Date(c.createdAt).toLocaleString('vi-VN')}
                  </span>
                </div>

                <p className="text-slate-200 bg-slate-950/70 p-3 rounded-xl border border-slate-800/80">
                  {c.description}
                </p>

                {c.resolutionNote && (
                  <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 space-y-1">
                    <div>
                      <strong>Phương án xử lý:</strong> {c.resolutionNote}
                      {c.compensationNote ? ` • Hỗ trợ thêm: ${c.compensationNote}` : ''}
                    </div>
                    {(c.assignedManagerId?.fullName || c.resolvedAt) && (
                      <div className="text-[10px] text-emerald-300/80">
                        Phụ trách: {c.assignedManagerId?.fullName || 'Quản lý chi nhánh'}
                        {c.resolvedAt ? ` • Lúc: ${new Date(c.resolvedAt).toLocaleString('vi-VN')}` : ''}
                      </div>
                    )}
                  </div>
                )}

                {isManagerOrAdmin && !['RESOLVED', 'CLOSED'].includes(c.status) && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setResolveTarget(c);
                        setResolveStatus(c.status === 'OPEN' ? 'INVESTIGATING' : 'RESOLVED');
                        setResolutionNote(c.resolutionNote || '');
                        setCompensationNote(c.compensationNote || '');
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                    >
                      Xử lý &amp; Cập nhật kết quả
                    </button>
                  </div>
                )}
              </div>
            ))}
            {pagedComplaints.length === 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-500">
                Không có ca khiếu nại nào phù hợp với bộ lọc.
              </div>
            )}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <DataTablePagination
              currentPage={currentPage}
              totalPages={totalPages}
              pageSize={pageSize}
              totalItems={filteredComplaints.length}
              onPageChange={setCurrentPage}
              onPageSizeChange={(newSize) => {
                setPageSize(newSize);
                setCurrentPage(1);
              }}
              variant="dark"
              itemName="phiếu khiếu nại"
            />
          </div>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead>
                <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Mã Phiếu / Serial</th>
                  <th className="py-3 px-4">Thiết bị</th>
                  <th className="py-3 px-4">Khách hàng</th>
                  <th className="py-3 px-4 text-center">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Cảnh báo &amp; Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {watchlist.map((t) => (
                  <tr key={t._id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-mono">
                      <span className="font-bold text-cyan-400 block">{t.ticketCode}</span>
                      <span className="text-[11px] text-slate-500">{t.serialNumber}</span>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-200">{t.productId?.name || 'Thiết bị'}</td>
                    <td className="py-3 px-4">
                      <div>{t.customerInfo?.fullName || 'Khách'}</div>
                      <div className="font-mono text-[11px] text-slate-400">{t.customerInfo?.phone}</div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-200">
                        {t.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-y-1">
                      <div>
                        {t.needsAttention ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300">
                            Cần gọi cập nhật khách
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">Bình thường</span>
                        )}
                      </div>
                      <div>
                        <Link
                          to={`/portal/warranty-reception?search=${encodeURIComponent(t.ticketCode)}`}
                          className="text-[11px] text-cyan-400 hover:underline inline-flex items-center gap-1 font-semibold"
                        >
                          <span>Mở phiếu BH</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
                {watchlist.length === 0 && (
                  <tr>
                    <td colSpan="5" className="py-10 text-center text-slate-500">
                      Không có phiếu bảo hành tồn đọng cần chú ý.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Complaint Modal */}
      {showCreate && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowCreate(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">Tiếp nhận Ca Khiếu nại Mới (Escalation)</h3>
            <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
              <select
                value={requestType}
                onChange={(e) => setRequestType(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
              >
                <option value="SERVICE_COMPLAINT" className="bg-slate-900 text-slate-100">
                  Loại: Khiếu nại dịch vụ (SERVICE_COMPLAINT)
                </option>
                <option value="WARRANTY_REQUEST" className="bg-slate-900 text-slate-100">
                  Loại: Yêu cầu Bảo hành (WARRANTY_REQUEST)
                </option>
                <option value="RETURN_REQUEST" className="bg-slate-900 text-slate-100">
                  Loại: Yêu cầu Đổi trả (RETURN_REQUEST)
                </option>
              </select>

              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Họ tên khách hàng *"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Số điện thoại khách (VD: 0909...) *"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl font-mono text-white"
                />
                <input
                  type="text"
                  value={orderCode}
                  onChange={(e) => setOrderCode(e.target.value)}
                  placeholder="Mã đơn hàng (nếu có)"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl font-mono text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="Serial / IMEI (nếu có)"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl font-mono text-white"
                />
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
                >
                  <option value="NORMAL" className="bg-slate-900 text-slate-100">Bình thường (48h)</option>
                  <option value="HIGH" className="bg-slate-900 text-slate-100">Nghiêm trọng (24h)</option>
                  <option value="CRITICAL" className="bg-slate-900 text-slate-100">Khẩn cấp (4h)</option>
                </select>
              </div>
              <textarea
                rows={3}
                required
                minLength={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả chi tiết phản ánh của khách hàng..."
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                >
                  Gửi Lên Quản Lý
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resolve Modal */}
      {resolveTarget && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setResolveTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">Xử lý khiếu nại {resolveTarget.complaintCode}</h3>
            <form onSubmit={handleResolveSubmit} className="space-y-3 text-xs">
              <select
                value={resolveStatus}
                onChange={(e) => setResolveStatus(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
              >
                <option value="INVESTIGATING" className="bg-slate-900 text-slate-100">
                  Đang xác minh (INVESTIGATING)
                </option>
                <option value="RESOLVED" className="bg-slate-900 text-slate-100">
                  Đã giải quyết thỏa đáng (RESOLVED)
                </option>
                <option value="CLOSED" className="bg-slate-900 text-slate-100">
                  Đóng ca khiếu nại (CLOSED)
                </option>
              </select>
              <textarea
                rows={3}
                required
                minLength={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Kết luận & phương án xử lý cho khách hàng..."
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
              />
              <input
                type="text"
                value={compensationNote}
                onChange={(e) => setCompensationNote(e.target.value)}
                placeholder="Ghi chú hỗ trợ thêm (VD: Miễn phí vệ sinh máy / Dán cường lực...)"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResolveTarget(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                >
                  Lưu Xử Lý
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BranchComplaintsPage;
