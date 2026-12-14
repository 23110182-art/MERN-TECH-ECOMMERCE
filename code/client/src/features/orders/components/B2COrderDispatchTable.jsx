import { useState } from 'react';
import {
  Package,
  Clock,
  MapPin,
  Send,
  Search,
  QrCode,
  Truck,
  Printer,
  CheckCircle2,
  Loader2
} from 'lucide-react';
import DataTablePagination from '../../../components/common/DataTablePagination';

export const B2COrderDispatchTable = ({
  orders = [],
  summary = null,
  loading = false,
  branches = [],
  userRole = 'SUPER_ADMIN',
  activeTab: controlledTab,
  onTabChange,
  searchTerm: controlledSearch,
  onSearchChange,
  branchFilter = 'ALL',
  onBranchFilterChange,
  fulfillmentFilter = 'DELIVERY',
  onFulfillmentFilterChange,
  slaFilter = 'ALL',
  onSlaFilterChange,
  currentPage = 1,
  pageSize = 10,
  totalItems,
  onPageChange,
  onPageSizeChange,
  onSelectOrder,
  onOpenAllocationModal,
  onOpenSerialDrawer,
  onOpenPickPackModal,
  onCompleteOrder
}) => {
  const [localTab, setLocalTab] = useState('ALL');
  const [localSearch, setLocalSearch] = useState('');
  const activeTab = controlledTab ?? localTab;
  const searchTerm = controlledSearch ?? localSearch;

  const handleTabChange = (tab) => {
    if (onTabChange) onTabChange(tab);
    else setLocalTab(tab);
  };

  const handleSearchChange = (val) => {
    if (onSearchChange) onSearchChange(val);
    else setLocalSearch(val);
  };

  const formatVnd = (num) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num || 0);

  const totalAll = summary?.totalAll ?? orders.length;
  const pendingCount = summary?.pendingCount ?? orders.filter((o) => o.status === 'PENDING').length;
  const packingCount =
    summary?.packingCount ?? orders.filter((o) => o.status === 'PROCESSING' || o.status === 'PACKING').length;
  const readyCount =
    summary?.readyCount ??
    orders.filter((o) => ['READY_FOR_SHIPPING', 'READY_FOR_PICKUP', 'SHIPPING'].includes(o.status)).length;
  const urgentSlaCount = orders.filter(
    (o) =>
      o.slaRemaining === 'Quá hạn SLA' ||
      o.slaRemaining?.startsWith('00:1') ||
      o.slaRemaining?.startsWith('00:0')
  ).length;

  const isServerDriven = Boolean(onTabChange || onPageChange);
  const filteredOrders = isServerDriven
    ? orders
    : orders.filter((o) => {
        const matchTab =
          activeTab === 'ALL' ||
          (activeTab === 'PENDING' && o.status === 'PENDING') ||
          (activeTab === 'PACKING' && (o.status === 'PROCESSING' || o.status === 'PACKING')) ||
          (activeTab === 'READY' &&
            ['READY_FOR_SHIPPING', 'READY_FOR_PICKUP', 'SHIPPING'].includes(o.status));

        const matchSearch =
          o.orderCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
          o.customerName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          o.phone?.includes(searchTerm);

        return matchTab && matchSearch;
      });

  return (
    <div className="space-y-4 text-slate-100">
      {/* 3 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900 border border-amber-500/30 flex items-center justify-between shadow-lg">
          <div>
            <p className="text-[11px] font-semibold text-slate-400">Đơn Chờ Phân Bổ</p>
            <p className="text-2xl font-black font-mono text-amber-400 mt-1">{pendingCount}</p>
            <p className="text-[10px] text-slate-500">Đơn giao tận nơi chờ gán chi nhánh</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-900 border border-blue-500/30 flex items-center justify-between shadow-lg">
          <div>
            <p className="text-[11px] font-semibold text-slate-400">Đang Xử Lý Tại Chi Nhánh</p>
            <p className="text-2xl font-black font-mono text-blue-400 mt-1">{packingCount}</p>
            <p className="text-[10px] text-blue-400">Chi nhánh đã nhận và đang soạn xuất</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center">
            <Package className="w-5 h-5" />
          </div>
        </div>

        <div className={`p-4 rounded-2xl bg-slate-900 border flex items-center justify-between shadow-lg ${
          urgentSlaCount > 0 ? 'border-rose-500/40' : 'border-emerald-500/30'
        }`}>
          <div>
            <p className="text-[11px] font-semibold text-slate-400">Đơn Sắp Trễ / Quá Hạn SLA</p>
            <p className={`text-2xl font-black font-mono mt-1 ${urgentSlaCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {urgentSlaCount}
            </p>
            <p className={`text-[10px] ${urgentSlaCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {urgentSlaCount > 0 ? 'Cần ưu tiên điều phối giao ngay' : 'Tất cả đơn đang đúng tiến độ SLA'}
            </p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
            urgentSlaCount > 0 ? 'bg-rose-500/10 text-rose-400' : 'bg-emerald-500/10 text-emerald-400'
          }`}>
            <Truck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Table Container */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        {/* Toolbar & Tabs */}
        <div className="p-4 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-950/60">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => handleTabChange('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'ALL'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Tất cả ({totalAll})
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('PENDING')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'PENDING'
                  ? 'bg-amber-600 text-white shadow-md shadow-amber-500/20'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Chờ xử lý ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('PACKING')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'PACKING'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Đang đóng gói ({packingCount})
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('READY')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'READY'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/20'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Sẵn sàng giao ({readyCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onFulfillmentFilterChange && (
              <select
                value={fulfillmentFilter}
                onChange={(e) => onFulfillmentFilterChange(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 font-semibold cursor-pointer"
              >
                <option value="DELIVERY">Giao tận nhà (Ship)</option>
                <option value="ALL">Tất cả hình thức</option>
                <option value="CLICK_COLLECT">Nhận tại cửa hàng (C&amp;C)</option>
              </select>
            )}

            {onBranchFilterChange && branches.length > 0 && (
              <select
                value={branchFilter}
                onChange={(e) => onBranchFilterChange(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 font-semibold cursor-pointer"
              >
                <option value="ALL">Tất cả chi nhánh</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name || b.branchName}
                  </option>
                ))}
              </select>
            )}

            {onSlaFilterChange && (
              <select
                value={slaFilter}
                onChange={(e) => onSlaFilterChange(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 font-semibold cursor-pointer"
              >
                <option value="ALL">Mọi SLA &amp; Ưu tiên</option>
                <option value="NO_COORDS">
                  Cần kiểm tra khoảng cách ({summary?.unlocatedCount ?? 0})
                </option>
                <option value="OVERDUE">
                  Quá hạn SLA ({summary?.overdueSlaCount ?? 0})
                </option>
              </select>
            )}

            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Tìm mã đơn, tên khách, SĐT..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead>
              <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4">Mã đơn</th>
                <th className="py-3 px-4">Khách hàng</th>
                <th className="py-3 px-4">SLA Giao</th>
                <th className="py-3 px-4">Fulfillment</th>
                <th className="py-3 px-4">Chi nhánh gán</th>
                <th className="py-3 px-4 text-right">Tổng tiền</th>
                <th className="py-3 px-4 text-center">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {loading ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                      <span>Đang tải danh sách đơn hàng B2C...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-500">
                    Không có đơn hàng B2C nào trong danh mục này
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const isOverdue = order.slaRemaining === 'Quá hạn SLA';
                  const isUrgent =
                    isOverdue ||
                    order.slaRemaining?.startsWith('00:1') ||
                    order.slaRemaining?.startsWith('00:0');

                  return (
                    <tr
                      key={order.orderCode}
                      onClick={() => onSelectOrder?.(order)}
                      className="hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-cyan-400">
                        {order.orderCode}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-200">{order.customerName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{order.phone}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className={`font-mono font-bold text-[11px] px-2 py-0.5 rounded ${
                            isUrgent
                              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30 animate-pulse'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {order.slaRemaining || '01:30:00'}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-medium text-[11px]">
                          {order.fulfillmentType || 'Giao 2 giờ'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          <span>{order.assignedBranchName || 'Chưa gán'}</span>
                        </div>
                        {order.fulfillmentMethod !== 'CLICK_COLLECT' &&
                          ['PENDING', 'PROCESSING'].includes(order.status) && (
                            <div className="mt-1">
                              {order.customerCoords ? (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                                  Đã tối ưu vị trí
                                </span>
                              ) : (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  Chưa định vị • Cần kiểm tra ĐC
                                </span>
                              )}
                            </div>
                          )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-100">
                        {formatVnd(order.totalAmount)}
                      </td>

                      <td className="py-3 px-4 text-center">
                        {order.status === 'PENDING' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            Chờ điều phối
                          </span>
                        )}
                        {(order.status === 'PROCESSING' || order.status === 'PACKING') && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                            Đang đóng gói
                          </span>
                        )}
                        {order.status === 'READY_FOR_SHIPPING' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            Sẵn sàng giao
                          </span>
                        )}
                        {order.status === 'READY_FOR_PICKUP' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                            Chờ khách nhận
                          </span>
                        )}
                        {order.status === 'SHIPPING' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            Đang giao hàng
                          </span>
                        )}
                        {order.status === 'COMPLETED' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-500/30">
                            Hoàn tất
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {userRole === 'SUPER_ADMIN' &&
                            order.fulfillmentMethod !== 'CLICK_COLLECT' &&
                            (order.status === 'PENDING' || order.status === 'PROCESSING') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenAllocationModal(order);
                              }}
                              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Phân bổ hoặc chuyển đơn sang chi nhánh khác xử lý"
                            >
                              <Send className="w-3 h-3" />
                              <span>{order.status === 'PENDING' ? 'Phân bổ' : 'Đổi CN'}</span>
                            </button>
                          )}

                          {userRole !== 'SUPER_ADMIN' && (order.status === 'PENDING' || order.status === 'PROCESSING' || order.status === 'PACKING') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenSerialDrawer(order);
                              }}
                              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/60 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <QrCode className="w-3 h-3" />
                              <span>Quét Serial &amp; Đóng gói</span>
                            </button>
                          )}

                          {onOpenPickPackModal && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPickPackModal(order);
                              }}
                              title="In phiếu nhặt hàng Pick & Pack"
                              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Printer className="w-3 h-3 text-cyan-400" />
                              <span className="hidden xl:inline">Pick &amp; Pack</span>
                            </button>
                          )}

                          {['READY_FOR_SHIPPING', 'READY_FOR_PICKUP', 'SHIPPING'].includes(order.status) && onCompleteOrder ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCompleteOrder(order);
                              }}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Giao xong</span>
                            </button>
                          ) : order.status === 'COMPLETED' ? (
                            <span className="text-[11px] text-emerald-400 font-semibold">Hoàn tất</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {onPageChange && (
          <DataTablePagination
            currentPage={currentPage}
            pageSize={pageSize}
            totalItems={totalItems ?? filteredOrders.length}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            variant="dark"
            itemLabel="đơn hàng B2C"
          />
        )}
      </div>
    </div>
  );
};

export default B2COrderDispatchTable;
