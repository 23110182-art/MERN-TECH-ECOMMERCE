import { useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import {
  RefreshCw,
  Download,
  Store,
  MapPin,
  X,
  Layers,
  ArrowLeftRight,
  PackagePlus,
  Barcode,
  Wrench
} from 'lucide-react';
import inventoryService from '../../features/inventory/services/inventoryService';
import branchService from '../../features/branches/services/branchService';
import BranchStockKpiCards from '../../features/inventory/components/BranchStockKpiCards';
import BranchStockTable from '../../features/inventory/components/BranchStockTable';
import SerialListDrawer from '../../features/inventory/components/SerialListDrawer';
import StockAdjustModal from '../../features/inventory/components/StockAdjustModal';
import StockTransferPage from './StockTransferPage';
import BranchStocktakePage from './BranchStocktakePage';

const INVENTORY_HUB_TABS = [
  { key: 'stock', label: 'Tồn kho & Quầy kệ', icon: Layers },
  { key: 'transfers', label: 'Điều chuyển kho', icon: ArrowLeftRight },
  { key: 'requests', label: 'Đề xuất cấp hàng', icon: PackagePlus },
  { key: 'stocktakes', label: 'Kiểm kho định kỳ', icon: Barcode },
  { key: 'rma', label: 'Hàng lỗi & RMA', icon: Wrench }
];

export const BranchInventoryPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeHubTab = INVENTORY_HUB_TABS.some((t) => t.key === rawTab) ? rawTab : 'stock';
  const handleSelectHubTab = (tabKey) => {
    setSearchParams({ tab: tabKey });
  };
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [transferBranchScope, setTransferBranchScope] = useState('ALL');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [, setSearch] = useState('');
  const [category, setCategory] = useState('TẤT CẢ');
  const [status, setStatus] = useState('ALL');

  // Modals state
  const [activeSerialItem, setActiveSerialItem] = useState(null);
  const [activeAdjustItem, setActiveAdjustItem] = useState(null);
  const [activeShelfItem, setActiveShelfItem] = useState(null);
  const [shelfInput, setShelfInput] = useState('');
  const [savingShelf, setSavingShelf] = useState(false);
  const [shelfError, setShelfError] = useState('');
  const [toastMsg, setToastMsg] = useState(null);

  // Fetch branches on mount
  useEffect(() => {
    let ignore = false;
    branchService.getBranches().then((list) => {
      if (!ignore && list && list.length > 0) {
        const sortedList = [...list].sort((a, b) => {
          const aHq = Boolean(a.isHeadquarter || a.branchCode === 'BR-HQ');
          const bHq = Boolean(b.isHeadquarter || b.branchCode === 'BR-HQ');
          return Number(bHq) - Number(aHq);
        });
        setBranches(sortedList);
        const hqBranch = sortedList.find((b) => b.isHeadquarter || b.branchCode === 'BR-HQ');
        const defaultBranchId =
          authUser?.branchId && sortedList.some((b) => b._id === authUser.branchId)
            ? authUser.branchId
            : hqBranch?._id || sortedList[0]._id;
        setSelectedBranchId(defaultBranchId);
      } else if (!ignore) {
        setLoading(false);
      }
    }).catch(() => {
      if (!ignore) setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [authUser?.branchId]);

  const selectedBranch = branches.find((b) => b._id === selectedBranchId) || null;
  const canAdjustSelectedBranch =
    (authUser?.role === 'BRANCH_MANAGER' && String(authUser?.branchId) === String(selectedBranchId)) ||
    (authUser?.role === 'SUPER_ADMIN' &&
      Boolean(selectedBranch?.isHeadquarter || selectedBranch?.branchCode === 'BR-HQ'));

  const safeItems = Array.isArray(items) ? items : [];

  const handleExportCsv = () => {
    if (!safeItems || safeItems.length === 0) return;
    const headers = ['SKU', 'Tên sản phẩm', 'Danh mục', 'Vị trí kệ', 'Tồn thực tế', 'Tồn khả dụng', 'Số Serial'];
    const rows = safeItems.map((it) => [
      `"${it.sku || ''}"`,
      `"${String(it.productName || '').replace(/"/g, '""')}"`,
      `"${it.category || ''}"`,
      `"${it.shelfLocation || ''}"`,
      it.quantityPhysical || 0,
      it.quantityAvailable || 0,
      it.serials?.length || 0
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kiem-ke-kho-${selectedBranch?.branchCode || 'branch'}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const fetchInventory = useCallback(async () => {
    if (!selectedBranchId) return;
    setLoading(true);
    try {
      const data = await inventoryService.getBranchInventory(selectedBranchId);
      setItems(Array.isArray(data) ? data : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    if (!selectedBranchId) return;
    let active = true;

    const loadInventory = async () => {
      try {
        const data = await inventoryService.getBranchInventory(selectedBranchId);
        if (active) {
          setItems(Array.isArray(data) ? data : []);
        }
      } catch {
        if (active) setItems([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadInventory();

    return () => {
      active = false;
    };
  }, [selectedBranchId]);

  const handleAdjustSubmit = async (payload) => {
    const res = await inventoryService.adjustStock({
      ...payload,
      branchId: selectedBranchId,
    });
    setToastMsg({
      type: 'success',
      message: res?.message || 'Cập nhật điều chỉnh tồn kho thành công!',
    });
    setTimeout(() => setToastMsg(null), 4000);
    fetchInventory();
  };

  const handleShelfSubmit = async (e) => {
    e.preventDefault();
    const clean = shelfInput.trim();
    if (!clean) {
      setShelfError('Vui lòng nhập vị trí quầy kệ');
      return;
    }
    setSavingShelf(true);
    setShelfError('');
    try {
      await inventoryService.updateShelfLocation({
        branchId: selectedBranchId,
        productSkuId: activeShelfItem.productSkuId,
        shelfLocation: clean,
      });
      setToastMsg({
        type: 'success',
        message: `Đã cập nhật vị trí kệ "${clean}" cho SKU ${activeShelfItem.sku}`,
      });
      setTimeout(() => setToastMsg(null), 4000);
      setActiveShelfItem(null);
      fetchInventory();
    } catch (err) {
      setShelfError(err?.response?.data?.message || err?.message || 'Không thể cập nhật vị trí kệ.');
    } finally {
      setSavingShelf(false);
    }
  };

  return (
    <div className="space-y-5 select-none font-sans text-slate-100">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-400 uppercase tracking-wider mb-1">
            <Store className="w-4 h-4" />
            <span>Kho Chi Nhánh:</span>
            {branches.length > 0 && (
              authUser?.role === 'SUPER_ADMIN' ? (
                <select
                  value={activeHubTab === 'transfers' ? transferBranchScope : selectedBranchId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (activeHubTab === 'transfers') {
                      setTransferBranchScope(val);
                      if (val !== 'ALL') {
                        setSelectedBranchId(val);
                      }
                    } else {
                      setSelectedBranchId(val);
                      setTransferBranchScope(val);
                    }
                  }}
                  className="bg-slate-800 text-slate-200 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer hover:bg-slate-700 transition-colors"
                >
                  {activeHubTab === 'transfers' && (
                    <option value="ALL">Tất cả chi nhánh (Toàn chuỗi)</option>
                  )}
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.branchName || b.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="bg-slate-800/80 text-cyan-300 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold normal-case">
                  {selectedBranch?.branchName || selectedBranch?.name || authUser?.branch?.name || 'Chi nhánh trực thuộc'}
                </span>
              )
            )}
          </div>
          <h1 className="text-xl font-black text-slate-100 tracking-tight">
            Tồn Kho Chi Nhánh
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Theo dõi tồn kho tại cửa hàng, vị trí quầy kệ, điều chuyển hàng, xin cấp hàng từ kho tổng, kiểm kê và trả hàng lỗi
          </p>
        </div>

        {/* Action buttons (only shown on Tồn kho tab) */}
        {activeHubTab === 'stock' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchInventory}
              disabled={loading}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-blue-400 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={safeItems.length === 0}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-lg shadow-blue-600/20 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CSV Kiểm Kê</span>
            </button>
          </div>
        )}
      </div>

      {/* Unified 5-Tab Warehouse Hub Navigation */}
      <div className="flex flex-wrap gap-1.5 bg-slate-900 border border-slate-800 rounded-2xl p-1.5">
        {INVENTORY_HUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeHubTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => handleSelectHubTab(tab.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeHubTab === 'transfers' && (
        <StockTransferPage
          embedded
          externalBranchId={
            authUser?.role === 'SUPER_ADMIN' ? transferBranchScope : authUser?.branchId
          }
        />
      )}
      {activeHubTab === 'requests' && <BranchStocktakePage embedded forcedTab="REQUESTS" />}
      {activeHubTab === 'stocktakes' && <BranchStocktakePage embedded forcedTab="STOCKTAKE" />}
      {activeHubTab === 'rma' && <BranchStocktakePage embedded forcedTab="RMA" />}

      {activeHubTab === 'stock' && (
        <>

      {/* Notification Toast */}
      {toastMsg && (
        <div className="p-3 bg-emerald-950/80 border border-emerald-500/50 rounded-xl text-xs font-semibold text-emerald-300 flex items-center justify-between animate-in fade-in">
          <span>{toastMsg.message}</span>
          <button onClick={() => setToastMsg(null)} className="opacity-70 hover:opacity-100">✕</button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <BranchStockKpiCards items={safeItems} />

      {/* Branch Stock Table */}
      <BranchStockTable
        items={safeItems}
        loading={loading}
        canAdjust={canAdjustSelectedBranch}
        initialSearch={searchParams.get('search') || ''}
        onOpenSerials={(item) => setActiveSerialItem(item)}
        onOpenAdjust={(item) => setActiveAdjustItem(item)}
        onOpenShelfEdit={(item) => {
          setActiveShelfItem(item);
          setShelfInput(item.shelfLocation || '');
          setShelfError('');
        }}
        onSearch={setSearch}
        onFilterCategory={setCategory}
        onFilterStatus={setStatus}
        selectedCategory={category}
        selectedStatus={status}
      />

      {/* Serial Drawer */}
      <SerialListDrawer
        isOpen={Boolean(activeSerialItem)}
        onClose={() => setActiveSerialItem(null)}
        item={activeSerialItem}
        branchId={selectedBranchId}
      />

      {/* Stock Adjust Modal */}
      <StockAdjustModal
        isOpen={Boolean(activeAdjustItem)}
        onClose={() => setActiveAdjustItem(null)}
        item={activeAdjustItem}
        onSubmit={handleAdjustSubmit}
      />

      {/* Shelf Location Modal */}
      {activeShelfItem && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setActiveShelfItem(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden text-slate-100">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-blue-400" />
                <div>
                  <h3 className="font-bold text-sm text-white">Cập nhật Vị trí Quầy Kệ</h3>
                  <p className="text-[11px] text-slate-400 truncate max-w-xs">
                    {activeShelfItem.productName} ({activeShelfItem.sku})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveShelfItem(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleShelfSubmit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="font-semibold text-slate-300 block mb-1.5">
                  Vị trí lưu trữ tại cửa hàng:
                </label>
                <input
                  type="text"
                  value={shelfInput}
                  onChange={(e) => setShelfInput(e.target.value)}
                  placeholder="VD: Tủ kính A-01, Kệ B-02, Kho sau C-03..."
                  maxLength={60}
                  autoFocus
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 font-mono focus:outline-none focus:border-blue-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['Tủ kính A-01', 'Kệ trưng bày B-01', 'Kho sau C-01', 'Kệ phụ kiện D-01'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setShelfInput(preset)}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {shelfError && (
                <p className="text-rose-400 text-[11px] font-semibold">{shelfError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveShelfItem(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingShelf}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingShelf ? 'Đang lưu...' : 'Lưu vị trí kệ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

export default BranchInventoryPage;
