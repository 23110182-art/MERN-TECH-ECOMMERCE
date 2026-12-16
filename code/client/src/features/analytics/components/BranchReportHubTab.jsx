import { useState, useEffect, useCallback } from 'react';
import { useSelector } from 'react-redux';
import {
  FileSpreadsheet,
  Printer,
  Download,
  RefreshCw,
  Calendar,
  FileText,
  TrendingUp,
  Package,
  Users,
  Wallet
} from 'lucide-react';
import analyticsService from '../services/analyticsService.js';
import { hqService } from '../../hq/services/hqService.js';
import DataTablePagination from '../../../components/common/DataTablePagination.jsx';

const REPORT_TEMPLATES = [
  { id: 'END_OF_DAY', label: 'Cuối ngày', icon: FileText, desc: 'Tổng hợp chứng từ, tiền mặt & bảo hành trong ngày' },
  { id: 'SALES_PROFIT', label: 'Bán hàng & Lợi nhuận', icon: TrendingUp, desc: 'Doanh thu thuần, giá vốn & lãi gộp theo SKU' },
  { id: 'INVENTORY', label: 'Hàng hóa & Tồn kho', icon: Package, desc: 'Tồn khả dụng, giá trị vốn & cảnh báo tồn' },
  { id: 'STAFF_KPI', label: 'Nhân viên & KPI', icon: Users, desc: 'Xếp hạng doanh số, đạt KPI % & hoa hồng' },
  { id: 'FINANCE_CASH', label: 'Tài chính & Két tiền', icon: Wallet, desc: 'Dòng tiền ca POS, OPEX & bù trừ chuỗi' }
];

const RANGE_OPTIONS = [
  { id: 'today', label: 'Hôm nay' },
  { id: '7d', label: '7 ngày' },
  { id: '30d', label: '30 ngày' },
  { id: 'month', label: 'Tháng này' },
  { id: 'custom', label: 'Tùy chỉnh' }
];

const TONE_CLASSES = {
  emerald: 'border-emerald-500/30 text-emerald-400',
  cyan: 'border-cyan-500/30 text-cyan-400',
  amber: 'border-amber-500/30 text-amber-400',
  blue: 'border-blue-500/30 text-blue-400'
};

const formatCell = (val, format) => {
  if (val === null || val === undefined || val === '') return '—';
  if (format === 'currency') return `${Number(val || 0).toLocaleString('vi-VN')} ₫`;
  if (format === 'number') return Number(val || 0).toLocaleString('vi-VN');
  if (format === 'percent') return `${Number(val || 0)}%`;
  if (format === 'datetime') return new Date(val).toLocaleString('vi-VN');
  return String(val);
};

export const BranchReportHubTab = ({ branchId = '', branchLabel = 'Chi nhánh' }) => {
  const authUser = useSelector((state) => state.auth?.user);
  const canCreateOpex = authUser?.role === 'BRANCH_MANAGER';
  const [reportType, setReportType] = useState('END_OF_DAY');
  const [range, setRange] = useState('today');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [opexForm, setOpexForm] = useState(() => ({
    monthKey: new Date().toISOString().slice(0, 7),
    items: [{ category: 'RENT', amount: '', description: '' }]
  }));
  const [opexSaving, setOpexSaving] = useState(false);
  const [opexMessage, setOpexMessage] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const updateOpexItem = (index, field, value) => {
    setOpexForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item)
    }));
  };

  const addOpexItem = () => {
    setOpexForm((current) => ({ ...current, items: [...current.items, { category: 'OTHER', amount: '', description: '' }] }));
  };

  const removeOpexItem = (index) => {
    setOpexForm((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }));
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await analyticsService.getBranchReport({
        type: reportType,
        range,
        branchId,
        startDate: customStart,
        endDate: customEnd
      });
      setReport(data);
      setCurrentPage(1);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          err?.message ||
          'Không thể tải dữ liệu báo cáo.'
      );
    } finally {
      setLoading(false);
    }
  }, [reportType, range, branchId, customStart, customEnd]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const rows = report?.rows || [];
  const columns = report?.columns || [];
  const cards = report?.cards || [];
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const pagedRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleExportCsv = () => {
    if (!rows.length || !columns.length) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headerLine = columns.map((c) => esc(c.label)).join(',');
    const bodyLines = rows.map((row) =>
      columns
        .map((c) => {
          const raw = row[c.key];
          if (c.format === 'datetime' && raw) return esc(new Date(raw).toLocaleString('vi-VN'));
          return esc(raw);
        })
        .join(',')
    );
    const csv = `\uFEFF${headerLine}\n${bodyLines.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-${reportType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    if (!report) return;
    const win = window.open('', '_blank', 'width=1024,height=768');
    if (!win) return;
    const periodText =
      reportType === 'INVENTORY'
        ? `Thời điểm chụp tồn: ${new Date(report.generatedAt).toLocaleString('vi-VN')}`
        : `Kỳ báo cáo: ${new Date(report.period.startDate).toLocaleString('vi-VN')} → ${new Date(report.period.endDate).toLocaleString('vi-VN')}`;

    const cardsHtml = cards
      .map(
        (c) => `
        <div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;">
          <div style="font-size:11px;color:#475569;margin-bottom:4px;">${c.label}</div>
          <div style="font-size:15px;font-weight:700;color:#0f172a;">${formatCell(c.value, c.format)}</div>
          ${c.subtext ? `<div style="font-size:10px;color:#64748b;margin-top:2px;">${c.subtext}</div>` : ''}
        </div>`
      )
      .join('');

    const thHtml = columns
      .map(
        (c) =>
          `<th style="border:1px solid #cbd5e1;padding:7px 8px;background:#f1f5f9;font-size:11px;text-align:${c.align || 'left'};">${c.label}</th>`
      )
      .join('');
    const trHtml = rows
      .map(
        (r) =>
          `<tr>${columns
            .map(
              (c) =>
                `<td style="border:1px solid #e2e8f0;padding:6px 8px;font-size:11px;text-align:${c.align || 'left'};">${formatCell(r[c.key], c.format)}</td>`
            )
            .join('')}</tr>`
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>${report.title}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px;">
            <div>
              <div style="font-size:12px;font-weight:700;color:#2563eb;">TECHONE OMNICHANNEL RETAIL</div>
              <h1 style="margin:4px 0;font-size:20px;">${report.title}</h1>
              <div style="font-size:12px;color:#475569;">Đơn vị: ${branchLabel} • ${periodText}</div>
            </div>
            <div style="text-align:right;font-size:11px;color:#64748b;">
              Ngày xuất: ${new Date().toLocaleString('vi-VN')}<br/>
              Số dòng: ${rows.length}
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px;">${cardsHtml}</div>
          <table style="width:100%;border-collapse:collapse;">
            <thead><tr>${thHtml}</tr></thead>
            <tbody>${trHtml}</tbody>
          </table>
          <div style="display:flex;justify-content:space-between;margin-top:28px;font-size:12px;text-align:center;">
            <div style="width:200px;"><strong>Người lập biểu</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
            <div style="width:200px;"><strong>Quản lý Chi nhánh</strong><br/><br/><br/>(Ký, đóng dấu xác nhận)</div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const handleCreateOpex = async (event) => {
    event.preventDefault();
    setOpexSaving(true);
    setOpexMessage('');
    setError('');
    try {
      const result = await hqService.createExpense({
        branchId,
        monthKey: opexForm.monthKey,
        items: opexForm.items.map((item) => ({
          category: item.category,
          amount: Number(item.amount),
          description: item.description.trim()
        }))
      });
      const expense = result?.expense || result?.data?.expense;
      setOpexMessage(expense?.status === 'PENDING_EXECUTIVE'
        ? 'Phiếu đã gửi lên HQ để duyệt (từ 5.000.000 ₫).'
        : 'Đã ghi nhận phiếu OPEX.');
      setOpexForm((current) => ({ ...current, items: [{ category: 'RENT', amount: '', description: '' }] }));
      await loadReport();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Không thể tạo phiếu OPEX.');
    } finally {
      setOpexSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 5 Template Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {REPORT_TEMPLATES.map((tpl) => {
          const Icon = tpl.icon;
          const active = reportType === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => setReportType(tpl.id)}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                active
                  ? 'bg-blue-600/20 border-blue-500 text-white shadow-md shadow-blue-600/15'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-xs">
                <Icon className={`w-4 h-4 ${active ? 'text-cyan-300' : 'text-slate-400'}`} />
                <span>{tpl.label}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{tpl.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Period & Export Controls */}
      <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {reportType === 'INVENTORY' ? (
            <span className="text-xs text-cyan-300 font-semibold inline-flex items-center gap-1.5">
              <Package className="w-4 h-4" />
              Ảnh chụp tồn kho theo thời điểm hiện tại
            </span>
          ) : (
            <>
              <div className="inline-flex flex-wrap bg-slate-950 border border-slate-800 rounded-xl p-1">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRange(opt.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      range === opt.id ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {range === 'custom' && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                  <input
                    type="datetime-local"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="bg-slate-950 text-slate-100 text-xs px-2.5 py-1 rounded-xl border border-slate-700 [color-scheme:dark]"
                  />
                  <span className="text-slate-400">→</span>
                  <input
                    type="datetime-local"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="bg-slate-950 text-slate-100 text-xs px-2.5 py-1 rounded-xl border border-slate-700 [color-scheme:dark]"
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadReport}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || rows.length === 0}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={loading || !report}
            className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>In / Xuất PDF</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-300">{error}</div>
      )}

      {reportType === 'FINANCE_CASH' && canCreateOpex && (
        <form onSubmit={handleCreateOpex} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <div>
            <h3 className="text-sm font-bold text-white">Ghi nhận chi phí vận hành (OPEX)</h3>
            <p className="mt-1 text-[11px] text-slate-400">Chỉ nhập các khoản chưa được ghi nhận bằng phiếu chi POS. Ngưỡng duyệt HQ xét trên tổng phiếu.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-400">Tháng hạch toán</label>
            <input type="month" required value={opexForm.monthKey} onChange={(e) => setOpexForm((current) => ({ ...current, monthKey: e.target.value }))} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white [color-scheme:dark]" />
          </div>
          <div className="space-y-2">
            {opexForm.items.map((item, index) => (
              <div key={index} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_2fr_auto]">
                <select required value={item.category} onChange={(e) => updateOpexItem(index, 'category', e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white">
                  <option value="RENT">Thuê mặt bằng</option><option value="UTILITIES">Điện / Nước / Internet</option><option value="PAYROLL">Quỹ lương cố định</option><option value="MARKETING">Marketing chi nhánh</option><option value="MAINTENANCE">Sửa chữa &amp; Bảo trì</option><option value="OTHER">Chi phí khác</option>
                </select>
                <input type="number" min="1000" required value={item.amount} onChange={(e) => updateOpexItem(index, 'amount', e.target.value)} placeholder="Số tiền (₫)" className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white" />
                <input required minLength="2" maxLength="400" value={item.description} onChange={(e) => updateOpexItem(index, 'description', e.target.value)} placeholder="Diễn giải / chứng từ khoản chi" className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white" />
                <button type="button" disabled={opexForm.items.length === 1} onClick={() => removeOpexItem(index)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 disabled:opacity-40">Xóa dòng</button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={addOpexItem} disabled={opexForm.items.length >= 30} className="rounded-lg border border-blue-500/40 px-3 py-2 text-xs font-semibold text-blue-300 disabled:opacity-40">+ Thêm khoản chi</button>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">Tổng phiếu</span>
              <strong className="font-mono text-sm text-white">{opexForm.items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0).toLocaleString('vi-VN')} ₫</strong>
              <button type="submit" disabled={opexSaving || !branchId} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{opexSaving ? 'Đang lưu...' : 'Gửi phiếu OPEX'}</button>
            </div>
          </div>
          {opexMessage && <p className="text-xs text-emerald-300">{opexMessage}</p>}
        </form>
      )}

      {/* Summary Cards */}
      {cards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {cards.map((c, idx) => (
            <div
              key={idx}
              className={`p-4 rounded-2xl bg-slate-900 border ${TONE_CLASSES[c.tone] || 'border-slate-800 text-white'}`}
            >
              <p className="text-xs text-slate-400">{c.label}</p>
              <p className="text-xl font-black font-mono mt-1">{formatCell(c.value, c.format)}</p>
              {c.subtext && <p className="text-[11px] text-slate-500 mt-0.5">{c.subtext}</p>}
            </div>
          ))}
        </div>
      )}

      {/* Preview Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>{report?.title || 'Dữ liệu xem trước'}</span>
          </div>
          <span className="text-xs text-slate-400">{rows.length} dòng dữ liệu</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold uppercase text-slate-400">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`py-3 px-4 ${
                      col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                    }`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="py-10 text-center text-slate-400">
                    Đang tổng hợp dữ liệu báo cáo...
                  </td>
                </tr>
              ) : pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="py-10 text-center text-slate-500">
                    Không có dữ liệu phát sinh trong kỳ báo cáo đã chọn.
                  </td>
                </tr>
              ) : (
                pagedRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-800/30">
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`py-2.5 px-4 ${
                          col.align === 'right'
                            ? 'text-right font-mono font-semibold text-slate-100'
                            : col.align === 'center'
                            ? 'text-center'
                            : col.format === 'mono'
                            ? 'font-mono text-blue-300 font-semibold'
                            : 'text-slate-200'
                        }`}
                      >
                        {col.format === 'badge' ? (
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-200">
                            {formatCell(row[col.key], 'text')}
                          </span>
                        ) : (
                          formatCell(row[col.key], col.format)
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <DataTablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalItems={rows.length}
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setCurrentPage(1);
          }}
          variant="dark"
          itemName="dòng báo cáo"
        />
      </div>
    </div>
  );
};

export default BranchReportHubTab;
