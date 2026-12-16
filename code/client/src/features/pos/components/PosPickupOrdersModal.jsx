import { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  PackageCheck,
  RefreshCw,
  AlertCircle,
  ArrowRight
} from 'lucide-react';
import { orderService } from '../../orders/services/orderService.js';

const formatVnd = (n) => `${Number(n || 0).toLocaleString('vi-VN')} ₫`;

const STATUS_LABEL = {
  PENDING: 'Chờ xử lý',
  PROCESSING: 'Đang chuẩn bị',
  READY_FOR_PICKUP: 'Chờ khách lấy',
  READY_FOR_SHIPPING: 'Sẵn sàng giao'
};

export const PosPickupOrdersModal = ({
  isOpen,
  onClose,
  branchId,
  onSelectOrderToTab
}) => {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const refreshList = () => {
    if (!branchId) return;
    setLoading(true);
    setErrorMsg('');
    orderService
      .getBranchOrders({
        branchId,
        orderType: 'B2C_ONLINE',
        fulfillmentMethod: 'CLICK_COLLECT',
        limit: 100
      })
      .then((list) => {
        const activeList = (list || []).filter(
          (o) => !['COMPLETED', 'CANCELLED', 'RETURNED', 'PARTIALLY_RETURNED'].includes(o.orderStatus)
        );
        setOrders(activeList);
      })
      .catch((err) => {
        setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải danh sách đơn Click & Collect.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!isOpen || !branchId) return;
    let ignore = false;
    orderService
      .getBranchOrders({
        branchId,
        orderType: 'B2C_ONLINE',
        fulfillmentMethod: 'CLICK_COLLECT',
        limit: 100
      })
      .then((list) => {
        if (ignore) return;
        const activeList = (list || []).filter(
          (o) => !['COMPLETED', 'CANCELLED', 'RETURNED', 'PARTIALLY_RETURNED'].includes(o.orderStatus)
        );
        setOrders(activeList);
        setSearch('');
        setErrorMsg('');
      })
      .catch((err) => {
        if (!ignore) {
          setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải danh sách đơn Click & Collect.');
        }
      });

    return () => {
      ignore = true;
    };
  }, [isOpen, branchId]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderCode?.toLowerCase().includes(q) ||
        o.customerInfo?.fullName?.toLowerCase().includes(q) ||
        o.customerInfo?.phone?.toLowerCase().includes(q)
    );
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
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
              <PackageCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Chọn Đơn Click &amp; Collect Mở Lên Tab POS</h3>
              <p className="text-[11px] text-slate-400">
                Chọn đơn để nạp vào Tab POS — tự do đổi biến thể, mua thêm phụ kiện, quét Serial &amp; thanh toán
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
              placeholder="Tìm nhanh theo mã đơn (ORD-...), SĐT hoặc tên khách..."
              className="w-full pl-8 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {filteredOrders.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              Không có đơn Click &amp; Collect nào đang chờ nhận tại chi nhánh.
            </div>
          ) : (
            filteredOrders.map((ord) => {
              const items = Array.isArray(ord.items) ? ord.items : [];
              const waitsForVnpay = ord.paymentMethod === 'VNPAY' && ord.paymentStatus !== 'PAID';
              return (
                <button
                  key={ord._id}
                  type="button"
                  disabled={waitsForVnpay}
                  onClick={() => {
                    onSelectOrderToTab?.(ord);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-950 p-3.5 text-left enabled:cursor-pointer enabled:hover:border-cyan-500 disabled:opacity-70"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-cyan-300 text-xs">{ord.orderCode}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ord.paymentStatus === 'PAID'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {ord.paymentStatus === 'PAID' ? 'Đã thanh toán' : waitsForVnpay ? 'Chờ xác nhận VNPay' : 'Thu tại quầy'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-300">
                        {STATUS_LABEL[ord.orderStatus] || ord.orderStatus}
                      </span>
                    </div>
                    <div className="text-slate-200 font-semibold">
                      {ord.customerInfo?.fullName || 'Khách hàng'} •{' '}
                      <span className="font-mono text-slate-400">{ord.customerInfo?.phone}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {items.map((it) => `${it.productName} (x${it.quantity})`).join(', ')}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <div className="font-mono font-black text-sm text-blue-400">{formatVnd(ord.totalAmount)}</div>
                    <div className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-400">
                      <span>{waitsForVnpay ? 'Chưa thể bàn giao' : 'Mở lên POS'}</span>
                      {!waitsForVnpay && <ArrowRight className="w-3.5 h-3.5" />}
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

export default PosPickupOrdersModal;
