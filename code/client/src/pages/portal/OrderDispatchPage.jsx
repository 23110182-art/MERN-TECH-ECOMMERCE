import { useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import {
  Truck,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  MapPin,
  Phone,
  User,
  Package,
  CreditCard,
  Send,
  Printer
} from 'lucide-react';
import B2COrderDispatchTable from '../../features/orders/components/B2COrderDispatchTable';
import BranchAllocationModal from '../../features/orders/components/BranchAllocationModal';
import OrderSerialAssignDrawer from '../../features/orders/components/OrderSerialAssignDrawer';
import PickPackSlipModal from '../../features/orders/components/PickPackSlipModal';
import { orderService } from '../../features/orders/services/orderService.js';
import branchService from '../../features/branches/services/branchService.js';
import inventoryService from '../../features/inventory/services/inventoryService.js';
import { extractBranchCoordinates, calculateDistanceKm } from '../../features/branches/utils/geoUtils.js';

function computeSlaRemaining(order) {
  if (['COMPLETED', 'CANCELLED', 'RETURNED'].includes(order.orderStatus)) {
    return 'Đã kết thúc';
  }
  if (['READY_FOR_SHIPPING', 'READY_FOR_PICKUP', 'SHIPPING'].includes(order.orderStatus)) {
    return 'Đã đóng gói';
  }
  const createdMs = order.createdAt ? new Date(order.createdAt).getTime() : Date.now();
  const deadlineMs = createdMs + 2 * 60 * 60 * 1000;
  const diffMs = deadlineMs - Date.now();
  if (diffMs <= 0) return 'Quá hạn SLA';
  const totalSec = Math.floor(diffMs / 1000);
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const OrderDispatchPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState(null);
  const [branches, setBranches] = useState([]);
  const [candidateBranches, setCandidateBranches] = useState([]);
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [fulfillmentFilter, setFulfillmentFilter] = useState('DELIVERY');
  const [slaFilter, setSlaFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [allocationOrder, setAllocationOrder] = useState(null);
  const [serialAssignOrder, setSerialAssignOrder] = useState(null);
  const [pickPackOrder, setPickPackOrder] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);

  const fetchLiveOrders = useCallback(async () => {
    try {
      setLoading(true);
      const statusParam =
        activeTab === 'PENDING'
          ? 'PENDING'
          : activeTab === 'PACKING'
            ? 'PROCESSING,PACKING'
            : activeTab === 'READY'
              ? 'READY_FOR_SHIPPING,READY_FOR_PICKUP,SHIPPING'
              : undefined;

      const [res, branchList] = await Promise.all([
        orderService.getBranchOrdersPaginated({
          orderType: 'B2C_ONLINE',
          excludeStatuses: 'COMPLETED,CANCELLED,RETURNED',
          includeSummary: 'true',
          page: currentPage,
          limit: pageSize,
          ...(branchFilter !== 'ALL' ? { branchId: branchFilter } : {}),
          ...(fulfillmentFilter !== 'ALL' ? { fulfillmentMethod: fulfillmentFilter } : {}),
          ...(statusParam ? { orderStatus: statusParam } : {}),
          ...(slaFilter === 'OVERDUE' || slaFilter === 'NO_COORDS' ? { slaFilter } : {}),
          ...(searchTerm.trim() ? { search: searchTerm.trim() } : {})
        }),
        branchService.getBranches()
      ]);

      const retailBranches = (branchList || []).filter(
        (b) => b.isActive !== false && !b.isHeadquarter && b.branchCode !== 'BR-HQ'
      );
      setBranches(retailBranches.length > 0 ? retailBranches : (branchList || []).filter((b) => b.isActive !== false));
      setSummary(res.summary || null);
      setTotalItems(Number(res.meta?.total || 0));

      const mapped = (res.orders || [])
        .filter((o) => !['COMPLETED', 'CANCELLED', 'RETURNED'].includes(o.orderStatus))
        .map((o) => {
          const rawItems = Array.isArray(o.items) ? o.items : [];
          const totalQty = rawItems.reduce((sum, it) => sum + Number(it.quantity || 1), 0) || 1;
          const allSerials = rawItems.flatMap((it) => it.serialsAssigned || []);
          const firstItem = rawItems[0] || {};
          const summaryName =
            rawItems.length > 1
              ? `${firstItem.productName || 'Thiết bị'} (+${rawItems.length - 1} SP khác)`
              : firstItem.productName || 'Thiết bị công nghệ';

          return {
            _id: o._id,
            orderCode: o.orderCode || o._id,
            customerName: o.shippingAddress?.fullName || o.customerInfo?.fullName || 'Khách Hàng',
            phone: o.shippingAddress?.phone || o.customerInfo?.phone || '',
            shippingAddress: o.shippingAddress?.address || o.customerInfo?.address || 'Tại chi nhánh',
            customerCoords:
              typeof o.customerInfo?.lat === 'number' && typeof o.customerInfo?.lng === 'number'
                ? { lat: o.customerInfo.lat, lng: o.customerInfo.lng }
                : null,
            paymentMethod: o.paymentMethod || 'COD',
            paymentStatus: o.paymentStatus || 'PENDING',
            createdAt: o.createdAt,
            slaRemaining: computeSlaRemaining(o),
            fulfillmentMethod: o.fulfillmentMethod || 'DELIVERY',
            fulfillmentType:
              o.orderType === 'POS_STORE'
                ? 'Tại quầy'
                : o.fulfillmentMethod === 'CLICK_COLLECT'
                  ? 'Click & Collect (Tại quầy)'
                  : 'Giao tận nhà (Shipper)',
            totalAmount: o.totalAmount || 0,
            status: o.orderStatus || 'PENDING',
            branchId: o.branchId?._id || o.branchId || '',
            assignedBranchName: o.branchId?.name || o.branchId?.branchName || 'Chưa phân bổ',
            items: rawItems,
            productId: firstItem.productId || '',
            productSkuId: firstItem.productSkuId || '',
            productName: summaryName,
            sku: firstItem.sku || '',
            quantity: totalQty,
            serials: allSerials
          };
        });
      setOrders(mapped);
    } catch (err) {
      setOrders([]);
      setTotalItems(0);
      setToastMsg({
        type: 'error',
        message: 'Không thể tải danh sách đơn hàng B2C: ' + (err.response?.data?.message || err.message)
      });
    } finally {
      setLoading(false);
    }
  }, [activeTab, branchFilter, fulfillmentFilter, currentPage, pageSize, searchTerm, slaFilter]);

  useEffect(() => {
    if (!allocationOrder) return;
    let ignore = false;

    const loadStockForOrder = async () => {
      const rawItems = Array.isArray(allocationOrder.items) && allocationOrder.items.length > 0
        ? allocationOrder.items
        : allocationOrder.productSkuId
          ? [{ productSkuId: allocationOrder.productSkuId, quantity: allocationOrder.quantity || 1, sku: allocationOrder.sku }]
          : [];

      const requiredBySku = new Map();
      for (const it of rawItems) {
        if (!it.productSkuId) continue;
        const key = String(it.productSkuId);
        const prev = requiredBySku.get(key) || { skuId: key, sku: it.sku || '', quantity: 0 };
        prev.quantity += Number(it.quantity || 1);
        requiredBySku.set(key, prev);
      }

      const skuEntries = Array.from(requiredBySku.values());
      if (skuEntries.length === 0) {
        setCandidateBranches(branches);
        return;
      }

      try {
        const stockLists = await Promise.all(
          skuEntries.map((entry) =>
            inventoryService.getBranchesWithSkuStock(entry.skuId).catch(() => [])
          )
        );
        if (!ignore) {
          const skuStockMaps = skuEntries.map((entry, idx) => ({
            ...entry,
            map: new Map((stockLists[idx] || []).map((s) => [String(s.branchId), Number(s.quantity || 0)]))
          }));

          const branchLoads = summary?.branchLoads || {};
          const custCoords = allocationOrder.customerCoords;
          const enriched = branches.map((b) => {
            const bKey = String(b._id);
            let minAvailable = Infinity;
            let hasEnoughStock = true;
            const missingSkus = [];

            for (const entry of skuStockMaps) {
              const qty = entry.map.get(bKey) || 0;
              if (qty < minAvailable) minAvailable = qty;
              if (qty < entry.quantity) {
                hasEnoughStock = false;
                missingSkus.push(`${entry.sku || 'SKU'} (cần ${entry.quantity}, còn ${qty})`);
              }
            }

            const bCoords = extractBranchCoordinates(b);
            const distanceKm =
              custCoords && bCoords
                ? calculateDistanceKm(custCoords.lat, custCoords.lng, bCoords.lat, bCoords.lng)
                : null;

            return {
              ...b,
              stockAvailable: minAvailable === Infinity ? 0 : minAvailable,
              hasEnoughStock,
              missingSkus,
              distanceKm,
              activeOrdersCount: Number(branchLoads[bKey] || 0)
            };
          });
          enriched.sort((a, b) => {
            if (a.hasEnoughStock !== b.hasEnoughStock) return Number(b.hasEnoughStock) - Number(a.hasEnoughStock);
            if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
            return a.activeOrdersCount - b.activeOrdersCount;
          });
          setCandidateBranches(enriched);
        }
      } catch {
        if (!ignore) setCandidateBranches(branches);
      }
    };

    loadStockForOrder();
    return () => {
      ignore = true;
    };
  }, [allocationOrder, branches, summary?.branchLoads]);

  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      if (isMounted) {
        await fetchLiveOrders();
      }
    };
    init();
    return () => {
      isMounted = false;
    };
  }, [fetchLiveOrders]);

  const handleConfirmAllocation = async (orderCode, branch) => {
    try {
      const target = orders.find((o) => o.orderCode === orderCode);
      if (target?._id) {
        await orderService.allocateOrder(target._id, branch._id || branch.id);
      }
      setAllocationOrder(null);
      await fetchLiveOrders();
      setToastMsg({
        type: 'success',
        message: `Đã điều phối đơn hàng ${orderCode} sang ${branch.name} thành công!`
      });
    } catch (err) {
      setToastMsg({
        type: 'error',
        message: 'Lỗi điều phối: ' + (err.response?.data?.message || err.message)
      });
    } finally {
      setTimeout(() => setToastMsg(null), 3500);
    }
  };

  const handleCompletePacking = async (orderCode, serials) => {
    try {
      const target = orders.find((o) => o.orderCode === orderCode);
      if (target?._id) {
        await orderService.dispatchOrder(target._id, serials);
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.orderCode === orderCode
            ? { ...o, status: 'READY_FOR_SHIPPING', serials }
            : o
        )
      );
      setSerialAssignOrder(null);
      setToastMsg({
        type: 'success',
        message: `Đã gán ${serials.length} Serial và hoàn tất đóng gói đơn ${orderCode}! Sẵn sàng giao shipper.`
      });
    } catch (err) {
      setToastMsg({
        type: 'error',
        message: 'Lỗi đóng gói: ' + (err.response?.data?.message || err.message)
      });
    } finally {
      setTimeout(() => setToastMsg(null), 3500);
    }
  };

  const handleCompleteDelivery = async (order) => {
    if (!order?._id) return;
    if (!window.confirm(`Xác nhận đã giao / bàn giao thành công đơn ${order.orderCode}?`)) return;
    try {
      await orderService.completeOrder(order._id);
      await fetchLiveOrders();
      setToastMsg({
        type: 'success',
        message: `Đã hoàn tất đơn hàng ${order.orderCode} thành công!`
      });
    } catch (err) {
      setToastMsg({
        type: 'error',
        message: 'Lỗi xác nhận giao hàng: ' + (err.response?.data?.error?.message || err.response?.data?.message || err.message)
      });
    } finally {
      setTimeout(() => setToastMsg(null), 3500);
    }
  };

  return (
    <div className="space-y-5 select-none font-sans text-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-400 uppercase tracking-wider mb-1">
            <Truck className="w-4 h-4" />
            <span>Điều Phối Giao Hàng Toàn Chuỗi</span>
          </div>
          <h1 className="text-xl font-black text-slate-100 tracking-tight">
            Điều Phối Đơn Online
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Tự động gợi ý chi nhánh gần địa chỉ giao hàng và đủ tồn kho nhất để phân bổ đơn giao tận nơi
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await fetchLiveOrders();
              setToastMsg({ type: 'success', message: 'Dữ liệu đơn hàng B2C đã được đồng bộ mới nhất!' });
              setTimeout(() => setToastMsg(null), 3000);
            }}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-blue-400" />
            <span>Làm mới danh sách</span>
          </button>
        </div>
      </div>

      {toastMsg && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between animate-in fade-in ${
            toastMsg.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
              : 'bg-rose-950/80 border-rose-500/50 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400" />
            )}
            <span>{toastMsg.message}</span>
          </div>
          <button onClick={() => setToastMsg(null)} className="opacity-70 hover:opacity-100">✕</button>
        </div>
      )}

      <B2COrderDispatchTable
        orders={orders}
        summary={summary}
        loading={loading}
        branches={branches}
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          setCurrentPage(1);
        }}
        searchTerm={searchTerm}
        onSearchChange={(val) => {
          setSearchTerm(val);
          setCurrentPage(1);
        }}
        branchFilter={branchFilter}
        onBranchFilterChange={(val) => {
          setBranchFilter(val);
          setCurrentPage(1);
        }}
        fulfillmentFilter={fulfillmentFilter}
        onFulfillmentFilterChange={(val) => {
          setFulfillmentFilter(val);
          setCurrentPage(1);
        }}
        slaFilter={slaFilter}
        onSlaFilterChange={(val) => {
          setSlaFilter(val);
          setCurrentPage(1);
        }}
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={setCurrentPage}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setCurrentPage(1);
        }}
        userRole={authUser?.role}
        onSelectOrder={(order) => setSelectedOrder(order)}
        onOpenAllocationModal={(order) => setAllocationOrder(order)}
        onOpenSerialDrawer={(order) => setSerialAssignOrder(order)}
        onOpenPickPackModal={(order) => setPickPackOrder(order)}
        onCompleteOrder={handleCompleteDelivery}
      />

      <BranchAllocationModal
        isOpen={Boolean(allocationOrder)}
        onClose={() => setAllocationOrder(null)}
        order={allocationOrder}
        branches={candidateBranches.length > 0 ? candidateBranches : branches}
        onConfirmAllocation={handleConfirmAllocation}
      />

      <PickPackSlipModal
        isOpen={Boolean(pickPackOrder)}
        onClose={() => setPickPackOrder(null)}
        order={pickPackOrder}
      />

      <OrderSerialAssignDrawer
        isOpen={Boolean(serialAssignOrder)}
        onClose={() => setSerialAssignOrder(null)}
        order={serialAssignOrder}
        onCompletePacking={handleCompletePacking}
      />

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelectedOrder(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden text-slate-100 max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
              <div>
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  <Package className="w-4 h-4 text-blue-400" />
                  <span>Chi tiết đơn hàng #{selectedOrder.orderCode}</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Tạo lúc: {selectedOrder.createdAt ? new Date(selectedOrder.createdAt).toLocaleString('vi-VN') : '—'} • SLA: {selectedOrder.slaRemaining}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Thông tin khách hàng &amp; Địa chỉ giao</p>
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-blue-400" />
                    <span>{selectedOrder.customerName}</span>
                  </p>
                  <p className="text-slate-300 font-mono flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{selectedOrder.phone || '—'}</span>
                  </p>
                  <p className="text-slate-300 flex items-start gap-1.5 leading-relaxed">
                    <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                    <span>{selectedOrder.shippingAddress}</span>
                  </p>
                  {selectedOrder.customerCoords && (
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono">
                      Đã có tọa độ: {selectedOrder.customerCoords.lat.toFixed(4)}, {selectedOrder.customerCoords.lng.toFixed(4)}
                    </span>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Điều phối &amp; Thanh toán</p>
                  <p className="text-slate-300">
                    Hình thức: <strong className="text-white">{selectedOrder.fulfillmentType}</strong>
                  </p>
                  <p className="text-slate-300">
                    Chi nhánh gán: <strong className="text-cyan-300">{selectedOrder.assignedBranchName}</strong>
                  </p>
                  <p className="text-slate-300 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {selectedOrder.paymentMethod} •{' '}
                      <strong className={selectedOrder.paymentStatus === 'PAID' ? 'text-emerald-400' : 'text-amber-300'}>
                        {selectedOrder.paymentStatus}
                      </strong>
                    </span>
                  </p>
                  <p className="text-slate-300">
                    Tổng tiền:{' '}
                    <strong className="text-white font-mono">
                      {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedOrder.totalAmount || 0)}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-950 border-b border-slate-800 text-[11px] font-bold text-slate-300">
                  Danh sách sản phẩm ({selectedOrder.items?.length || 0} dòng)
                </div>
                <div className="divide-y divide-slate-800/70">
                  {(selectedOrder.items || []).map((it, idx) => (
                    <div key={`${it.productSkuId || idx}`} className="p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{it.productName}</p>
                        <p className="text-[11px] text-slate-400 font-mono">SKU: {it.sku} • SL: x{it.quantity}</p>
                        {Array.isArray(it.serialsAssigned) && it.serialsAssigned.length > 0 && (
                          <p className="text-[10px] text-cyan-300 font-mono mt-0.5">
                            Serial: {it.serialsAssigned.join(', ')}
                          </p>
                        )}
                      </div>
                      <div className="text-right font-mono font-bold text-slate-200 shrink-0">
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                          it.subtotal ?? (it.unitPrice || 0) * (it.quantity || 1)
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = selectedOrder;
                  setSelectedOrder(null);
                  setPickPackOrder(target);
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-cyan-400" />
                <span>In Pick &amp; Pack</span>
              </button>
              {authUser?.role === 'SUPER_ADMIN' &&
                selectedOrder.fulfillmentMethod !== 'CLICK_COLLECT' &&
                ['PENDING', 'PROCESSING'].includes(selectedOrder.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedOrder;
                      setSelectedOrder(null);
                      setAllocationOrder(target);
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Phân bổ / Đổi CN</span>
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderDispatchPage;
