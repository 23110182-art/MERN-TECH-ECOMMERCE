import { useEffect, useMemo, useState } from 'react';
import { X, Search, RotateCcw, RefreshCw, AlertCircle, ArrowRight } from 'lucide-react';
import { orderService } from '../../orders/services/orderService.js';

const formatVnd = (n) => `${Number(n || 0).toLocaleString('vi-VN')} ₫`;

export const PosReturnOrdersModal = ({ isOpen, onClose, branchId, onSelectOrderToTab }) => {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');

  const refreshList = () => {
    if (!branchId) return;
    setLoading(true);
    setErrorMsg('');
    orderService
      .getBranchOrders({ branchId, limit: 150 })
      .then((list) => {
        const eligible = (list || []).filter(
          (o) =>
            ['COMPLETED', 'PARTIALLY_RETURNED'].includes(o.orderStatus) &&
            (o.items || []).some((it) => Number(it.quantity || 1) > Number(it.returnedQuantity || 0))
        );
        setOrders(eligible);
      })
      .catch((err) => {
        setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải danh sách đơn hàng.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!isOpen || !branchId) return;
    let ignore = false;
    orderService
      .getBranchOrders({ branchId, limit: 150 })
      .then((list) => {
        if (ignore) return;
        const eligible = (list || []).filter(
          (o) =>
            ['COMPLETED', 'PARTIALLY_RETURNED'].includes(o.orderStatus) &&
            (o.items || []).some((it) => Number(it.quantity || 1) > Number(it.returnedQuantity || 0))
        );
        setOrders(eligible);
        setSearch('');
        setErrorMsg('');
      })
      .catch((err) => {
        if (!ignore) {
          setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải danh sách đơn hàng.');
        }
      });

    return () => {
      ignore = true;
    };
  }, [isOpen, branchId]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) => {
      const serialMatch = (o.items || []).some((it) =>
        (it.serialsAssigned || []).some((sn) => String(sn).toLowerCase().includes(q))
      );
      return (
        o.orderCode?.toLowerCase().includes(q) ||
        o.customerInfo?.fullName?.toLowerCase().includes(q) ||
        o.customerInfo?.phone?.toLowerCase().includes(q) ||
        serialMatch
      );
    });
  }, [orders, search]);

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm"
    >
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl text-xs flex flex-col max-h-[82vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Chọn Đơn Đổi / Trả Hàng Mở Lên Tab POS</h3>
              <p className="text-[11px] text-slate-400">
                Tìm theo Mã đơn, SĐT, Tên khách hoặc Serial máy để xử lý đổi / trả trực tiếp
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshList}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              title="Làm mới danh sách"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-rose-950/80 border border-rose-500/50 text-rose-200 flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="p-4 border-b border-slate-800 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo mã đơn (ORD-...), SĐT, tên khách hoặc Serial/IMEI..."
              className="w-full pl-8 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {filteredOrders.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              Không tìm thấy đơn hàng đã hoàn tất nào phù hợp.
            </div>
          ) : (
            filteredOrders.map((ord) => {
              const items = Array.isArray(ord.items) ? ord.items : [];
              return (
                <button
                  key={ord._id}
                  type="button"
                  onClick={() => {
                    onSelectOrderToTab?.(ord);
                    onClose();
                  }}
                  className="w-full text-left p-3.5 rounded-2xl border border-slate-800 bg-slate-950 hover:border-amber-500 hover:bg-slate-800/60 transition-all cursor-pointer flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-amber-300 text-xs">{ord.orderCode}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ord.orderStatus === 'PARTIALLY_RETURNED'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {ord.orderStatus === 'PARTIALLY_RETURNED' ? 'Đã trả một phần' : 'Hoàn tất'}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {ord.completedAt
                          ? new Date(ord.completedAt).toLocaleDateString('vi-VN')
                          : new Date(ord.createdAt).toLocaleDateString('vi-VN')}
                      </span>
                    </div>
                    <div className="text-slate-200 font-semibold">
                      {ord.customerInfo?.fullName || 'Khách lẻ tại quầy'} •{' '}
                      <span className="font-mono text-slate-400">{ord.customerInfo?.phone || '—'}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {items.map((it) => `${it.productName} (x${it.quantity})`).join(', ')}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <div className="font-mono font-black text-sm text-blue-400">{formatVnd(ord.totalAmount)}</div>
                    <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400">
                      <span>Mở Đổi / Trả</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default PosReturnOrdersModal;
