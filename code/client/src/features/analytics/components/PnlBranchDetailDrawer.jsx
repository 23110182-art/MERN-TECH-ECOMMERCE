import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { hqService } from '../../hq/services/hqService.js';

const SECTIONS = [
  { id: 'REVENUE', label: 'Doanh thu' },
  { id: 'COGS', label: 'Giá vốn' },
  { id: 'OPEX', label: 'Phiếu OPEX' },
  { id: 'POS_OUT', label: 'Chi POS' },
  { id: 'COMMISSION', label: 'Hoa hồng' }
];

const formatMoney = (value) => `${Number(value || 0).toLocaleString('vi-VN')} ₫`;
const formatDate = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

const Metric = ({ label, value }) => (
  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
    <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
    <p className="mt-1 text-sm font-bold text-slate-100">{value}</p>
  </div>
);

const PnlBranchDetailDrawer = ({ branch, period, scopeBranchId, onClose }) => {
  const [section, setSection] = useState('REVENUE');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loadedKey, setLoadedKey] = useState('');
  const pageSize = 15;
  const requestKey = JSON.stringify({
    branchId: branch?.branchId,
    scopeBranchId,
    section,
    startDate: period?.startDate,
    endDate: period?.endDate,
    page
  });
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    let cancelled = false;
    const params = {
      branchId: branch.branchId,
      scopeBranchId,
      section,
      startDate: period?.startDate,
      endDate: period?.endDate,
      page,
      limit: pageSize
    };
    hqService.getPnlBranchDetails(params)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError('');
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.response?.data?.message || err.message || 'Không tải được chi tiết P&L.');
          setLoadedKey(requestKey);
        }
      });
    return () => { cancelled = true; };
  }, [branch.branchId, scopeBranchId, section, period?.startDate, period?.endDate, page, pageSize, requestKey]);

  const rows = data?.rows || [];
  const totalPages = Math.max(1, Math.ceil(Number(data?.total || 0) / pageSize));
  const summaries = [
    ['Doanh thu thuần', formatMoney(branch.netRevenue)],
    ['Giá vốn', formatMoney(branch.cogs)],
    ['Lợi nhuận gộp', formatMoney(branch.grossProfit)],
    ['OPEX', formatMoney(branch.totalOpex)],
    ['Hoa hồng ước tính', formatMoney(branch.estimatedCommission)],
    ['Lợi nhuận ròng ước tính', formatMoney(branch.netProfit)]
  ];

  const renderRows = () => {
    if (loading) return <div className="py-12 text-center text-sm text-slate-500">Đang tải chứng từ…</div>;
    if (error) return <div className="rounded-xl border border-rose-800 bg-rose-950/40 p-4 text-sm text-rose-300">{error}</div>;
    if (!rows.length) return <div className="py-12 text-center text-sm text-slate-500">Không có dữ liệu trong kỳ này.</div>;

    if (section === 'OPEX') return (
      <div className="space-y-3">
        {rows.map((row) => (
          <article key={row.expenseCode} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="font-mono text-xs font-bold text-indigo-300">{row.expenseCode}</p><p className="mt-1 text-[11px] text-slate-500">Tháng {row.monthKey} · tạo {formatDate(row.createdAt)}</p></div>
              <strong className="font-mono text-sm text-white">{formatMoney(row.totalAmount)}</strong>
            </div>
            <div className="mt-3 divide-y divide-slate-800">
              {row.items.map((item, index) => (
                <div key={`${item.category}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-xs">
                  <span className="text-slate-300">{item.category} · {item.description}</span>
                  <strong className="font-mono text-slate-100">{formatMoney(item.amount)}</strong>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    );

    if (section === 'COGS') return (
      <div className="space-y-3">
        {rows.map((row) => (
          <article key={row.orderCode} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex flex-wrap justify-between gap-2"><span className="font-mono text-xs font-bold text-cyan-300">{row.orderCode}</span><strong className="font-mono text-sm text-white">{formatMoney(row.costAmount)}</strong></div>
            <p className="mt-1 text-[11px] text-slate-500">{formatDate(row.date)}</p>
            <div className="mt-2 space-y-1">
              {row.items.map((item, index) => (
                <p key={`${item.sku}-${index}`} className="text-[11px] text-slate-400">
                  {item.productName} ({item.sku}) · SL {item.quantity} × {formatMoney(item.unitCost)} = {formatMoney(item.costAmount)}
                  {item.costSource === 'MISSING_SNAPSHOT' && <span className="ml-1 text-amber-300">(thiếu snapshot giá vốn tại thời điểm bán, chưa tính vào giá vốn)</span>}
                </p>
              ))}
            </div>
          </article>
        ))}
      </div>
    );

    const columns = section === 'REVENUE'
      ? ['orderCode', 'date', 'orderType', 'paymentMethod', 'grossAmount', 'refundedAmount', 'netAmount']
      : section === 'POS_OUT'
        ? ['voucherCode', 'shiftCode', 'date', 'category', 'reason', 'performedByName', 'amount']
        : ['fullName', 'commissionRate', 'branchRevenue', 'commissionAmount'];
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="bg-slate-950 text-[10px] uppercase text-slate-500"><tr>{columns.map((column) => <th key={column} className="px-3 py-2">{({ orderCode: 'Mã đơn', date: 'Thời gian', orderType: 'Kênh', paymentMethod: 'Thanh toán', grossAmount: 'Doanh thu', refundedAmount: 'Hoàn', netAmount: 'Thuần', voucherCode: 'Mã phiếu', shiftCode: 'Ca POS', category: 'Loại chi', reason: 'Diễn giải', performedByName: 'Người tạo', amount: 'Số tiền', fullName: 'Nhân viên', commissionRate: 'Tỷ lệ', branchRevenue: 'Doanh thu NV', commissionAmount: 'Hoa hồng' })[column]}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((row, rowIndex) => (
              <tr key={`${row.orderCode || row.voucherCode || row.staffId}-${rowIndex}`} className="text-slate-300">
                {columns.map((column) => {
                  const value = row[column];
                  const money = ['grossAmount', 'refundedAmount', 'netAmount', 'amount', 'branchRevenue', 'commissionAmount'].includes(column);
                  return <td key={column} className="max-w-64 px-3 py-2.5">{money ? formatMoney(value) : column === 'date' ? formatDate(value) : column === 'commissionRate' ? `${value}%` : value || '—'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[80] flex justify-end bg-black/60" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="flex h-full w-full max-w-4xl flex-col border-l border-slate-800 bg-slate-950 shadow-2xl" aria-label="Chi tiết P&L chi nhánh">
        <header className="flex items-start justify-between gap-4 border-b border-slate-800 p-5">
          <div><p className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">Chi tiết P&amp;L</p><h2 className="mt-1 text-lg font-black text-white">{branch.branchCode} · {branch.branchName}</h2><p className="mt-1 text-xs text-slate-400">Kỳ đang áp dụng: {period?.label || 'Toàn bộ lịch sử'}</p></div>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white" aria-label="Đóng chi tiết"><X className="h-4 w-4" /></button>
        </header>
        <div className="grid grid-cols-2 gap-2 border-b border-slate-800 p-4 sm:grid-cols-3">
          {summaries.map(([label, value]) => <Metric key={label} label={label} value={value} />)}
        </div>
        <nav className="flex gap-2 overflow-x-auto border-b border-slate-800 px-4 py-3">
          {SECTIONS.map((item) => <button key={item.id} type="button" onClick={() => { setSection(item.id); setPage(1); }} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${section === item.id ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-400 hover:text-white'}`}>{item.label}</button>)}
        </nav>
        <main className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold text-slate-100">{SECTIONS.find((item) => item.id === section)?.label} · {Number(data?.total || 0).toLocaleString('vi-VN')} mục</h3><p className="text-[10px] text-slate-500">Chi tiết theo cùng chi nhánh và kỳ với bảng P&amp;L</p></div>
          {renderRows()}
        </main>
        <footer className="flex items-center justify-between border-t border-slate-800 px-4 py-3">
          <span className="text-xs text-slate-500">Trang {page} / {totalPages}</span>
          <div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-slate-700 p-2 text-slate-300 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)} className="rounded-lg border border-slate-700 p-2 text-slate-300 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div>
        </footer>
      </aside>
    </div>
  );
};

export default PnlBranchDetailDrawer;
