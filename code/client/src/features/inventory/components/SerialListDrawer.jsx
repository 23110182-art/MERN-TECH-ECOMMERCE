import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  X,
  Hash,
  Search,
  Calendar,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertCircle,
  Copy,
  Check,
  Lock,
  AlertTriangle,
  Receipt,
  ExternalLink
} from 'lucide-react';
import inventoryService from '../services/inventoryService.js';

export const SerialListDrawer = ({ isOpen, onClose, item, branchId }) => {
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [liveSerials, setLiveSerials] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedSerial, setCopiedSerial] = useState('');

  const handleCopySerial = (serialNumber) => {
    navigator.clipboard?.writeText(serialNumber);
    setCopiedSerial(serialNumber);
    setTimeout(() => setCopiedSerial(''), 1500);
  };

  useEffect(() => {
    if (!isOpen || !item) return;

    let ignore = false;
    const fetchSerials = async () => {
      setIsLoading(true);
      try {
        const data = await inventoryService.getSerials({
          productSkuId: item.productSkuId || item._id,
          branchId: branchId || item.branchId,
        });
        if (!ignore) {
          setLiveSerials(data.length > 0 ? data : (item.serials || []));
        }
      } catch {
        if (!ignore) {
          setLiveSerials(item.serials || []);
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    };

    fetchSerials();

    return () => {
      ignore = true;
    };
  }, [isOpen, item, branchId]);

  if (!isOpen || !item) return null;

  const serials = liveSerials;

  const filteredSerials = serials.filter((s) => {
    const kw = search.trim().toLowerCase();
    const orderCode = typeof s.orderId === 'object' ? (s.orderId?.orderCode || '') : '';
    const matchSearch =
      !kw ||
      s.serialNumber.toLowerCase().includes(kw) ||
      orderCode.toLowerCase().includes(kw);
    const matchStatus = filterStatus === 'ALL' || s.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const inStockCount = serials.filter((s) => s.status === 'IN_STOCK').length;
  const reservedCount = serials.filter((s) => s.status === 'RESERVED').length;
  const soldCount = serials.filter((s) => s.status === 'SOLD').length;
  const warrantyCount = serials.filter((s) => s.status === 'WARRANTY').length;
  const defectiveCount = serials.filter((s) => s.status === 'DEFECTIVE').length;

  const toggleStatusFilter = (target) => {
    setFilterStatus((prev) => (prev === target ? 'ALL' : target));
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'IN_STOCK':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Trong kho
          </span>
        );
      case 'RESERVED':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
            <Lock className="w-3 h-3" /> Giữ đơn
          </span>
        );
      case 'SOLD':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700 flex items-center gap-1">
            <Clock className="w-3 h-3" /> Đã bán
          </span>
        );
      case 'WARRANTY':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center gap-1">
            <AlertCircle className="w-3 h-3" /> Bảo hành
          </span>
        );
      case 'DEFECTIVE':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" /> Hàng lỗi
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-300">
            {status}
          </span>
        );
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 overflow-hidden bg-slate-950/70 backdrop-blur-sm animate-in fade-in"
    >
      <div className="absolute inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-md bg-slate-900 border-l border-slate-800 flex flex-col shadow-2xl animate-in slide-in-from-right duration-300 text-slate-100">
          {/* Header */}
          <div className="p-4 border-b border-slate-800 flex items-start justify-between bg-slate-950/60">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
                  <Hash className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-sm text-slate-100">Danh sách Serial / IMEI</h3>
              </div>
              <p className="text-xs text-slate-400 mt-1 line-clamp-1">{item.productName}</p>
              <p className="text-[11px] font-mono text-slate-400">SKU: {item.sku}</p>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Quick stats tabs (bấm lại tab đang chọn để xem Tất cả) */}
          <div className="grid grid-cols-5 gap-1.5 p-3 bg-slate-950 border-b border-slate-800 text-center">
            <button
              type="button"
              onClick={() => toggleStatusFilter('IN_STOCK')}
              className={`p-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                filterStatus === 'IN_STOCK'
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <div className="font-mono font-bold text-sm text-emerald-400">{inStockCount}</div>
              <div className="text-[10px]">Trong kho</div>
            </button>
            <button
              type="button"
              onClick={() => toggleStatusFilter('RESERVED')}
              className={`p-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                filterStatus === 'RESERVED'
                  ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <div className="font-mono font-bold text-sm text-indigo-300">{reservedCount}</div>
              <div className="text-[10px]">Giữ đơn</div>
            </button>
            <button
              type="button"
              onClick={() => toggleStatusFilter('SOLD')}
              className={`p-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                filterStatus === 'SOLD'
                  ? 'bg-slate-700/50 border-slate-600 text-slate-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <div className="font-mono font-bold text-sm text-slate-300">{soldCount}</div>
              <div className="text-[10px]">Đã bán</div>
            </button>
            <button
              type="button"
              onClick={() => toggleStatusFilter('WARRANTY')}
              className={`p-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                filterStatus === 'WARRANTY'
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <div className="font-mono font-bold text-sm text-amber-400">{warrantyCount}</div>
              <div className="text-[10px]">Bảo hành</div>
            </button>
            <button
              type="button"
              onClick={() => toggleStatusFilter('DEFECTIVE')}
              className={`p-1.5 rounded-xl border text-xs transition-all cursor-pointer ${
                filterStatus === 'DEFECTIVE'
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <div className="font-mono font-bold text-sm text-rose-400">{defectiveCount}</div>
              <div className="text-[10px]">Lỗi</div>
            </button>
          </div>

          {/* Search serial */}
          <div className="p-3 border-b border-slate-800 bg-slate-900">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm nhanh mã Serial, IMEI hoặc mã đơn..."
                className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* List of serials */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-400 text-xs">
                <div className="w-5 h-5 border-2 border-cyan-400/30 border-t-cyan-400 rounded-full animate-spin"></div>
                <span>Đang tải danh sách Serial/IMEI...</span>
              </div>
            ) : filteredSerials.length === 0 ? (
              <div className="text-center py-10 text-slate-500 text-xs">
                Không tìm thấy mã Serial/IMEI nào phù hợp
              </div>
            ) : (
              filteredSerials.map((sn) => {
                const ageDays =
                  sn.status === 'IN_STOCK' && sn.createdAt
                    ? Math.max(0, Math.floor((Date.now() - new Date(sn.createdAt).getTime()) / 86400000))
                    : null;
                const orderCode = typeof sn.orderId === 'object' ? sn.orderId?.orderCode : null;
                const orderIdStr = typeof sn.orderId === 'object' ? sn.orderId?._id : sn.orderId;
                const orderStatus = typeof sn.orderId === 'object' ? sn.orderId?.status : null;
                const displayOrderRef = orderCode || (orderIdStr ? `#${String(orderIdStr).slice(-6).toUpperCase()}` : null);

                return (
                  <div
                    key={sn.serialNumber}
                    className="p-3 bg-slate-950 rounded-xl border border-slate-800/80 hover:border-slate-700 transition-all space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-bold text-xs text-cyan-300 tracking-wider truncate">
                          {sn.serialNumber}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopySerial(sn.serialNumber)}
                          title="Copy mã Serial"
                          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer shrink-0"
                        >
                          {copiedSerial === sn.serialNumber ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                      {getStatusBadge(sn.status)}
                    </div>

                    {displayOrderRef && (sn.status === 'SOLD' || sn.status === 'RESERVED' || sn.status === 'WARRANTY') && (
                      <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px]">
                        <span className="flex items-center gap-1.5 text-slate-300 min-w-0">
                          <Receipt className="w-3 h-3 text-indigo-400 shrink-0" />
                          <span className="text-slate-400">Đơn:</span>
                          {orderCode ? (
                            <Link
                              to={`/portal/branch/orders?search=${encodeURIComponent(orderCode)}`}
                              onClick={onClose}
                              title="Mở chi tiết tại Đơn hàng Chi nhánh"
                              className="font-mono font-bold text-indigo-300 hover:text-indigo-200 hover:underline inline-flex items-center gap-1 truncate"
                            >
                              <span className="truncate">{displayOrderRef}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            </Link>
                          ) : (
                            <span className="font-mono font-bold text-indigo-300 truncate">{displayOrderRef}</span>
                          )}
                          {orderStatus && (
                            <span className="text-[10px] text-slate-400 shrink-0">({orderStatus})</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopySerial(orderCode || String(orderIdStr))}
                          title="Copy mã đơn hàng"
                          className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer shrink-0"
                        >
                          {copiedSerial === (orderCode || String(orderIdStr)) ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-900">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        Nhập: {sn.importDate}
                        {ageDays !== null && (
                          <span
                            className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                              ageDays >= 30
                                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            Tồn {ageDays}d
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-1 text-slate-300">
                        <ShieldCheck className="w-3 h-3 text-emerald-400" />
                        BH: {sn.warrantyMonths || 12} tháng
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="p-3 border-t border-slate-800 bg-slate-950 text-right">
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Đóng Drawer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SerialListDrawer;
