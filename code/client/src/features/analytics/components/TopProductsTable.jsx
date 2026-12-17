import { Trophy } from 'lucide-react';

export const TopProductsTable = ({ data }) => {
  const topProducts = Array.isArray(data) ? data : [];
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h3 className="font-bold text-sm text-slate-100">Top sản phẩm bán chạy nhất</h3>
          <p className="text-xs text-slate-400 mt-0.5">Doanh thu phân bổ theo số lượng còn lại sau hoàn, đã tính giảm giá và hoàn tiền</p>
        </div>
        <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
          <Trophy className="w-4 h-4" />
        </div>
      </div>

      <div className="divide-y divide-slate-800/60">
        {topProducts.length === 0 && <p className="py-6 text-center text-xs text-slate-500">Chưa có sản phẩm bán trong kỳ đã chọn.</p>}
        {topProducts.map((prod) => (
          <div key={prod.rank} className="py-2.5 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className={`w-5 text-center font-black font-mono text-sm ${prod.color}`}>
                #{prod.rank}
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-200 truncate">{prod.name}</div>
                <div className="text-[11px] font-mono text-slate-400">{prod.sku}</div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="font-mono font-bold text-cyan-400">{prod.revenue}</div>
              <div className="text-[11px] text-slate-400 font-mono">Còn {prod.quantity}</div>
              {prod.returnedQuantity > 0 && <div className="text-[10px] text-amber-300">Đã hoàn {prod.returnedQuantity.toLocaleString('vi-VN')}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default TopProductsTable;
