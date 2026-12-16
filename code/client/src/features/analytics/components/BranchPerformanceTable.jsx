import { useMemo, useState } from 'react';

const STORAGE_KEY = 'admin-branch-performance-columns';

const COLUMNS = [
  { key: 'branchName', label: 'Chi nhánh', defaultVisible: true, align: 'left', text: true },
  { key: 'netRevenue', label: 'Doanh thu thuần', defaultVisible: true, format: 'money' },
  { key: 'cogs', label: 'Giá vốn', defaultVisible: true, format: 'money' },
  { key: 'grossProfit', label: 'Lợi nhuận gộp', defaultVisible: true, format: 'money' },
  { key: 'grossMarginPct', label: 'Biên LN gộp', defaultVisible: true, format: 'percent' },
  { key: 'costSnapshotCoveragePct', label: 'Đủ snapshot giá vốn', format: 'percent' },
  { key: 'totalOpex', label: 'OPEX', defaultVisible: true, format: 'money' },
  { key: 'estimatedCommission', label: 'Hoa hồng (ước tính)', defaultVisible: true, format: 'money' },
  { key: 'netProfit', label: 'Lợi nhuận ròng (ước tính)', defaultVisible: true, format: 'money' },
  { key: 'ordersCount', label: 'Số đơn', format: 'number' },
  { key: 'aovRaw', label: 'AOV', format: 'money' },
  { key: 'growth', label: 'Tăng trưởng', format: 'text' },
  { key: 'returnRate', label: 'Tỷ lệ hoàn', format: 'text' },
  { key: 'targetAchievementPct', label: 'Đạt chỉ tiêu', format: 'text' }
];

const DEFAULT_COLUMNS = COLUMNS.filter((column) => column.defaultVisible).map((column) => column.key);

const getInitialColumns = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(stored)) {
      const valid = stored.filter((key) => COLUMNS.some((column) => column.key === key));
      return valid.length ? valid : DEFAULT_COLUMNS;
    }
  } catch {
    // Use the standard financial columns when browser storage is unavailable.
  }
  return DEFAULT_COLUMNS;
};

const formatMoney = (value) => `${Number(value || 0).toLocaleString('vi-VN')} ₫`;

const readSortValue = (row, key) => {
  const value = row[key];
  if (typeof value === 'number') return value;
  if (key === 'branchName') return String(value || '').toLocaleLowerCase('vi');
  if (typeof value === 'string' && value.includes('%')) {
    return Number(value.replace('%', '').replace(',', '.')) || 0;
  }
  return Number(value) || 0;
};

const renderValue = (row, column) => {
  const value = row[column.key];
  if (column.key === 'branchName') return `${row.branchCode ? `${row.branchCode} · ` : ''}${value || 'Chi nhánh'}`;
  if (value === null || value === undefined || value === '') return '—';
  if (column.format === 'money') return formatMoney(value);
  if (column.format === 'number') return Number(value || 0).toLocaleString('vi-VN');
  if (column.format === 'percent') return `${Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
  return value;
};

export const BranchPerformanceTable = ({ rows = [], periodLabel, loading = false, onSelectRow }) => {
  const [visibleKeys, setVisibleKeys] = useState(getInitialColumns);
  const [sortKey, setSortKey] = useState('netProfit');
  const [sortDirection, setSortDirection] = useState('desc');
  const visibleColumns = COLUMNS.filter((column) => visibleKeys.includes(column.key));

  const sortedRows = useMemo(() => [...rows].sort((left, right) => {
    const a = readSortValue(left, sortKey);
    const b = readSortValue(right, sortKey);
    if (typeof a === 'string' || typeof b === 'string') {
      return sortDirection === 'asc' ? String(a).localeCompare(String(b), 'vi') : String(b).localeCompare(String(a), 'vi');
    }
    return sortDirection === 'asc' ? a - b : b - a;
  }), [rows, sortKey, sortDirection]);

  const toggleColumn = (key) => {
    setVisibleKeys((current) => {
      const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // The current session still keeps the chosen columns in component state.
      }
      return next;
    });
  };

  const resetColumns = () => {
    setVisibleKeys(DEFAULT_COLUMNS);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_COLUMNS));
    } catch {
      // Keep the default set for the current session when storage is unavailable.
    }
  };

  const handleSort = (key) => {
    if (key === sortKey) setSortDirection((current) => current === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setSortDirection(key === 'branchName' ? 'asc' : 'desc');
    }
  };

  const exportCsv = () => {
    if (!sortedRows.length) return;
    const csvRows = [
      visibleColumns.map((column) => column.label),
      ...sortedRows.map((row) => visibleColumns.map((column) => renderValue(row, column)))
    ];
    const csv = `\uFEFF${csvRows.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'phan-tich-hieu-qua-chi-nhanh.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="relative rounded-2xl border border-slate-800 bg-slate-900 shadow-xl">
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-slate-800 bg-slate-950/60 p-4">
        <div>
          <h3 className="text-sm font-bold text-slate-100">Phân tích hiệu quả chi nhánh</h3>
          <p className="mt-1 text-xs text-slate-400">Kỳ: {periodLabel}. Xếp hạng mặc định theo lợi nhuận ròng ước tính.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <details className="relative z-30">
            <summary className="cursor-pointer list-none rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200">
              Tùy chỉnh cột ({visibleKeys.length})
            </summary>
            <div className="absolute right-0 z-50 mt-2 grid max-h-64 min-w-56 gap-2 overflow-y-auto overscroll-contain rounded-xl border border-slate-700 bg-slate-950 p-3 shadow-2xl">
              {COLUMNS.map((column) => (
                <label key={column.key} className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={visibleKeys.includes(column.key)} onChange={() => toggleColumn(column.key)} />
                  {column.label}
                </label>
              ))}
            </div>
          </details>
          <button type="button" onClick={resetColumns} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white">Mặc định</button>
          <button type="button" onClick={exportCsv} disabled={!rows.length} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Xuất CSV</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-max text-left text-xs text-slate-300">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950 text-[11px] uppercase text-slate-400">
              <th className="px-3 py-3 text-center">Hạng</th>
              {visibleColumns.map((column) => (
                <th key={column.key} className={`${column.align === 'left' ? 'text-left' : 'text-right'} px-3 py-3`}>
                  <button type="button" onClick={() => handleSort(column.key)} className="font-bold hover:text-white">
                    {column.label}{sortKey === column.key ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {loading ? (
              <tr><td colSpan={visibleColumns.length + 1} className="px-4 py-10 text-center text-slate-500">Đang tải số liệu…</td></tr>
            ) : sortedRows.length ? sortedRows.map((row, index) => (
              <tr
                key={row.branchId}
                role={onSelectRow ? 'button' : undefined}
                tabIndex={onSelectRow ? 0 : undefined}
                onClick={onSelectRow ? () => onSelectRow(row) : undefined}
                onKeyDown={onSelectRow ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelectRow(row);
                  }
                } : undefined}
                title={onSelectRow ? 'Bấm để xem chi tiết P&L chi nhánh' : undefined}
                className={onSelectRow ? 'cursor-pointer hover:bg-slate-800/60 focus:bg-slate-800/60 focus:outline-none' : 'hover:bg-slate-800/40'}
              >
                <td className="px-3 py-3 text-center font-mono font-bold text-cyan-300">{String(index + 1).padStart(2, '0')}</td>
                {visibleColumns.map((column) => (
                  <td key={column.key} className={`${column.align === 'left' || column.key === 'branchName' ? 'text-left' : 'text-right'} px-3 py-3 ${column.key === 'branchName' ? 'font-semibold text-white' : 'font-mono'} ${column.key === 'netProfit' ? (Number(row.netProfit) < 0 ? 'text-rose-300' : 'text-emerald-300') : ''}`}>
                    {renderValue(row, column)}
                  </td>
                ))}
              </tr>
            )) : (
              <tr><td colSpan={visibleColumns.length + 1} className="px-4 py-10 text-center text-slate-500">Không có dữ liệu trong kỳ đã chọn.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="rounded-b-2xl border-t border-slate-800 px-4 py-3 text-[11px] text-amber-300/90">
        Lợi nhuận ròng, giá vốn và hoa hồng hiện là số ước tính theo dữ liệu ghi nhận; dùng để phân tích, chưa thay thế báo cáo kế toán đã đối soát.
      </p>
    </section>
  );
};

export default BranchPerformanceTable;
