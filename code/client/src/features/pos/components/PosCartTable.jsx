import { Trash2, Plus, Minus, Hash, AlertCircle, ShoppingCart, RotateCcw } from 'lucide-react';
import { usePosDisplayPrefs } from '../utils/posDisplayConfig.js';
import PosDisplayOptionsButton from './PosDisplayOptionsButton.jsx';

export const PosCartTable = ({
  items = [],
  tabMode = 'SALE',
  returnItems = [],
  productVariantsMap = {},
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onOpenSerialModal,
  onRemoveSerial,
  onSwitchSku,
  onSetReturnQty,
  onSetReturnCondition,
  onToggleReturnSerial
}) => {
  const { prefs } = usePosDisplayPrefs();
  const formatPrice = (p) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(p || 0);

  if (items.length === 0 && tabMode !== 'EXCHANGE_RETURN') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-900/40 select-none">
        <div className="w-16 h-16 rounded-full bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-slate-500 mb-3">
          <ShoppingCart className="w-8 h-8" />
        </div>
        <p className="font-semibold text-slate-300 text-sm">Giỏ hàng đang trống</p>
        <p className="text-xs text-slate-500 max-w-xs mt-1">
          Quét mã vạch [F2] hoặc chạm chọn sản phẩm từ danh mục bên trái để thêm vào đơn
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-900/60">
      {/* Header toolbar */}
      <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-400 bg-slate-900">
        <span className="font-medium">
          Danh sách mặt hàng ({items.reduce((sum, it) => sum + it.quantity, 0)})
        </span>
        <div className="flex items-center gap-2">
          <PosDisplayOptionsButton label="Hiển thị" />
          <button
            type="button"
            onClick={onClearCart}
            className="text-rose-400 hover:text-rose-300 flex items-center gap-1 font-medium transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa giỏ</span>
          </button>
        </div>
      </div>

      {/* Cart items list */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
        {tabMode === 'EXCHANGE_RETURN' && (
          <div className="p-3 bg-amber-950/20 border-b border-amber-500/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Hàng khách trả lại từ đơn gốc</span>
              </div>
              <span className="text-[10px] text-amber-400/80">
                Chọn sản phẩm/Serial trả, bên dưới thêm máy mới nếu đổi
              </span>
            </div>

            {returnItems.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">Đơn hàng này không còn sản phẩm nào đủ điều kiện trả.</p>
            ) : (
              <div className="space-y-2">
                {returnItems.map((ret) => {
                  const hasSerialList = Array.isArray(ret.availableReturnSerials) && ret.availableReturnSerials.length > 0;
                  return (
                    <div
                      key={ret.orderItemId || ret.productSkuId}
                      className={`p-2.5 rounded-xl border transition-colors ${
                        ret.returnQty > 0
                          ? 'bg-slate-900/90 border-amber-500/50'
                          : 'bg-slate-950/60 border-slate-800/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-200 truncate">{ret.productName}</div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {ret.sku} • {formatPrice(ret.unitPrice)} • Tối đa: {ret.maxReturnQty}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <select
                            value={ret.condition || 'GOOD'}
                            onChange={(e) =>
                              onSetReturnCondition?.({
                                orderItemId: ret.orderItemId,
                                productSkuId: ret.productSkuId,
                                condition: e.target.value
                              })
                            }
                            className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-slate-200 focus:outline-none focus:border-amber-500"
                          >
                            <option value="GOOD">Nguyên vẹn (IN_STOCK)</option>
                            <option value="DEFECTIVE">Lỗi (DEFECTIVE)</option>
                          </select>

                          {!hasSerialList && (
                            <div className="flex items-center bg-slate-950 border border-slate-700 rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onSetReturnQty?.({
                                    orderItemId: ret.orderItemId,
                                    productSkuId: ret.productSkuId,
                                    quantity: Math.max(0, (ret.returnQty || 0) - 1)
                                  })
                                }
                                className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-7 text-center text-xs font-mono font-bold text-amber-300">
                                {ret.returnQty || 0}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onSetReturnQty?.({
                                    orderItemId: ret.orderItemId,
                                    productSkuId: ret.productSkuId,
                                    quantity: Math.min(ret.maxReturnQty, (ret.returnQty || 0) + 1)
                                  })
                                }
                                className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {hasSerialList && (
                        <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap gap-1.5">
                          {ret.availableReturnSerials.map((sn) => {
                            const checked = (ret.serialsReturned || []).includes(sn);
                            return (
                              <button
                                key={sn}
                                type="button"
                                onClick={() =>
                                  onToggleReturnSerial?.({
                                    orderItemId: ret.orderItemId,
                                    productSkuId: ret.productSkuId,
                                    serialNumber: sn
                                  })
                                }
                                className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold cursor-pointer transition-colors ${
                                  checked
                                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {checked ? `✓ ${sn}` : sn}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tabMode === 'EXCHANGE_RETURN' && items.length === 0 && (
          <div className="p-6 text-center text-xs text-slate-500">
            Chưa chọn sản phẩm lấy thêm / đổi mới. Chạm sản phẩm ở danh mục bên trái nếu khách muốn đổi sang máy khác, hoặc bấm Hoàn tất để trả hàng &amp; hoàn tiền.
          </div>
        )}

        {items.map((item, idx) => {
          const serials = item.serialsAssigned || [];
          const isMissingSerials = item.hasSerial && serials.length < item.quantity;
          const lineTotal = (item.price || 0) * (item.quantity || 1);

          return (
            <div key={`${item.productId}-${item.productSkuId}`} className="p-3 hover:bg-slate-850/50 transition-colors">
              <div className="flex items-start justify-between gap-3">
                {/* Product Name & SKU */}
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <span className="w-5 h-5 rounded bg-slate-800 text-slate-400 text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-slate-200 line-clamp-1 leading-snug">
                      {item.baseName || item.name}
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span className="text-[11px] font-mono text-cyan-300">{item.sku}</span>
                      {prefs.showSerialBadge && (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-slate-800 text-slate-300 font-semibold">
                          {item.hasSerial ? 'Serial' : 'SL'}
                        </span>
                      )}
                      {prefs.showUnit && item.unit && (
                        <span className="text-[10px] text-slate-400">• ĐVT: {item.unit}</span>
                      )}
                    </div>
                    {prefs.showVariantAttrs &&
                      (Array.isArray(item.optionValues) && item.optionValues.length > 0 ? (
                        <p className="text-[10px] text-slate-300 mt-0.5">
                          {item.optionValues.map((ov) => `${ov.optionName}: ${ov.value}`).join(' • ')}
                        </p>
                      ) : item.optionLabel ? (
                        <p className="text-[10px] text-slate-300 mt-0.5">{item.optionLabel}</p>
                      ) : null)}
                    {prefs.showBrandCategory && (item.brand || item.category) && (
                      <p className="text-[10px] text-blue-300/90 mt-0.5">
                        {[item.brand, item.category].filter(Boolean).join(' • ')}
                      </p>
                    )}
                    {prefs.showSpecs && Array.isArray(item.attributes) && item.attributes.length > 0 && (
                      <p className="text-[10px] text-slate-400 line-clamp-2 break-words mt-0.5">
                        {item.attributes.slice(0, 3).map((a) => `${a.key}: ${a.value}`).join(' | ')}
                      </p>
                    )}
                    {(() => {
                      const variants = productVariantsMap[String(item.productId)] || [];
                      const selectableVariants = variants.filter(
                        (v) => Number(v.stock || 0) > 0 || String(v.skuId) === String(item.productSkuId)
                      );
                      if (!onSwitchSku || selectableVariants.length <= 1) return null;
                      return (
                        <select
                          value={String(item.productSkuId)}
                          onChange={(e) => {
                            const nextVariant = selectableVariants.find(
                              (v) => String(v.skuId) === String(e.target.value)
                            );
                            if (nextVariant) onSwitchSku(item.productSkuId, nextVariant);
                          }}
                          title="Đổi nhanh biến thể SKU"
                          className="mt-1 max-w-full bg-slate-950 border border-slate-700/80 rounded-md px-1.5 py-0.5 text-[10px] font-mono text-cyan-300 focus:outline-none focus:border-blue-500 cursor-pointer"
                        >
                          {selectableVariants.map((v) => (
                            <option key={v.skuId} value={String(v.skuId)} className="bg-slate-900 text-slate-100">
                              Đổi: {v.optionLabel ? `${v.optionLabel} (${v.sku})` : v.sku} • Kho: {v.stock}
                            </option>
                          ))}
                        </select>
                      );
                    })()}
                    <div className="text-xs font-mono font-semibold text-slate-300 mt-1">
                      {formatPrice(item.price)}
                    </div>
                  </div>
                </div>

                {/* Quantity Controls */}
                <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateQuantity(item.productSkuId, item.quantity - 1)}
                    disabled={item.quantity <= 1}
                    className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min="1"
                    value={item.quantity}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!isNaN(val) && val >= 1) {
                        onUpdateQuantity(item.productSkuId, val);
                      }
                    }}
                    className="w-9 text-center bg-transparent text-xs font-bold text-slate-100 focus:outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => onUpdateQuantity(item.productSkuId, item.quantity + 1)}
                    className="w-6 h-6 flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                {/* Line Total */}
                <div className="text-right shrink-0 min-w-[90px]">
                  <div className="text-xs font-bold font-mono text-blue-400">
                    {formatPrice(lineTotal)}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.productSkuId)}
                    className="text-slate-500 hover:text-rose-400 p-1 transition-colors mt-1"
                    title="Xóa sản phẩm"
                  >
                    <Trash2 className="w-3.5 h-3.5 ml-auto" />
                  </button>
                </div>
              </div>

              {/* Serial Management Area (nếu thiết bị yêu cầu quản lý Serial) */}
              {item.hasSerial && (
                <div className="mt-2.5 pt-2 border-t border-slate-800/60 bg-slate-950/40 -mx-3 -mb-3 p-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                      <Hash className="w-3 h-3 text-cyan-400" />
                      Serial / IMEI:
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenSerialModal(item)}
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded cursor-pointer transition-colors flex items-center gap-1 ${
                        isMissingSerials
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse'
                          : 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                      }`}
                    >
                      {isMissingSerials ? (
                        <>
                          <AlertCircle className="w-3 h-3" />
                          Gán Serial ({serials.length}/{item.quantity})
                        </>
                      ) : (
                        `Đủ Serial (${serials.length}/${item.quantity}) • Sửa`
                      )}
                    </button>
                  </div>

                  {/* Serial chips */}
                  {serials.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {serials.map((sn) => (
                        <span
                          key={sn}
                          className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-800/60 text-cyan-300 font-mono text-[10px] flex items-center gap-1"
                        >
                          {sn}
                          <button
                            type="button"
                            onClick={() => onRemoveSerial(item.productSkuId, sn)}
                            className="text-cyan-400 hover:text-rose-400 ml-0.5"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] text-amber-400/90 italic">
                      ⚠️ Bắt buộc gán mã Serial trước khi bấm thanh toán
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PosCartTable;
