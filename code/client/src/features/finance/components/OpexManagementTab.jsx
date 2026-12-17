import { useState, useEffect, useCallback } from 'react';
import { Receipt, Plus, Trash2, CheckCircle2, Clock, XCircle, RefreshCw } from 'lucide-react';
import { hqService } from '../../hq/services/hqService.js';

const EXPENSE_CATEGORY_LABELS = {
  RENT: 'Thuê mặt bằng',
  UTILITIES: 'Điện / Nước / Internet',
  PAYROLL: 'Quỹ lương cố định',
  MARKETING: 'Marketing',
  MAINTENANCE: 'Sửa chữa & Bảo trì',
  OTHER: 'Chi phí khác',
  MIXED: 'Nhiều hạng mục'
};

const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;

export const OpexManagementTab = ({ branches = [], authUser }) => {
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';
  const activeBranches = branches.filter((b) => b.isActive !== false);
  const hqBranch = activeBranches.find((b) => b.isHeadquarter || b.branchCode === 'BR-HQ');

  const [selectedBranchId, setSelectedBranchId] = useState(() =>
    isSuperAdmin ? hqBranch?._id || activeBranches[0]?._id || '' : authUser?.branchId || ''
  );
  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const [items, setItems] = useState([{ category: 'RENT', amount: '', description: '' }]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [filterBranchId, setFilterBranchId] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterMonth, setFilterMonth] = useState('');
  const [expenses, setExpenses] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  const resolvedCreateBranchId = isSuperAdmin
    ? selectedBranchId || hqBranch?._id || activeBranches[0]?._id || ''
    : authUser?.branchId || '';

  const loadExpenses = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = {};
      if (isSuperAdmin && filterBranchId !== 'ALL') params.branchId = filterBranchId;
      if (filterStatus !== 'ALL') params.status = filterStatus;
      if (filterMonth) params.monthKey = filterMonth;
      const res = await hqService.getExpenses(params);
      setExpenses(Array.isArray(res?.expenses) ? res.expenses : []);
    } catch {
      setExpenses([]);
    } finally {
      setLoadingList(false);
    }
  }, [isSuperAdmin, filterBranchId, filterStatus, filterMonth]);

  useEffect(() => {
    const timer = setTimeout(() => loadExpenses(), 0);
    return () => clearTimeout(timer);
  }, [loadExpenses]);

  const updateItem = (idx, field, value) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  };

  const addItem = () => {
    setItems((prev) => [...prev, { category: 'OTHER', amount: '', description: '' }]);
  };

  const removeItem = (idx) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const totalDraftAmount = items.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!resolvedCreateBranchId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await hqService.createExpense({
        branchId: resolvedCreateBranchId,
        monthKey,
        items: items.map((it) => ({
          category: it.category,
          amount: Number(it.amount),
          description: it.description.trim()
        }))
      });
      const created = res?.expense || res?.data?.expense;
      setFeedback({
        type: 'success',
        message:
          created?.status === 'PENDING_EXECUTIVE'
            ? `Đã gửi phiếu ${created.expenseCode} (${formatVND(created.amount)}) lên Trung tâm Phê duyệt HQ (chờ Admin duyệt).`
            : `Đã tạo & duyệt phiếu OPEX ${created?.expenseCode || ''} (${formatVND(created?.amount || totalDraftAmount)}).`
      });
      setItems([{ category: 'RENT', amount: '', description: '' }]);
      await loadExpenses();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.response?.data?.message || err.message || 'Không thể tạo phiếu chi phí vận hành.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Create OPEX Form */}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Receipt className="w-4 h-4 text-indigo-400" />
              <span>Khai báo Chi phí Vận hành (OPEX)</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-1">
              {isSuperAdmin
                ? 'Admin có thể tạo & tự duyệt OPEX cho Trụ sở chính (BR-HQ) hoặc từng chi nhánh.'
                : 'Khoản chi dưới 5.000.000 ₫ tự duyệt tại chi nhánh; từ 5.000.000 ₫ trở lên sẽ tự động đẩy lên HQ phê duyệt.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isSuperAdmin && (
              <select
                value={resolvedCreateBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-semibold"
              >
                {activeBranches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.branchCode} • {b.name || b.branchName}
                  </option>
                ))}
              </select>
            )}
            <input
              type="month"
              required
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white [color-scheme:dark]"
            />
          </div>
        </div>

        <div className="space-y-2">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_2fr_auto]"
            >
              <select
                required
                value={item.category}
                onChange={(e) => updateItem(idx, 'category', e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
              >
                <option value="RENT">Thuê mặt bằng</option>
                <option value="UTILITIES">Điện / Nước / Internet</option>
                <option value="PAYROLL">Quỹ lương cố định</option>
                <option value="MARKETING">Marketing</option>
                <option value="MAINTENANCE">Sửa chữa &amp; Bảo trì</option>
                <option value="OTHER">Chi phí khác</option>
              </select>
              <input
                type="number"
                min="1000"
                required
                value={item.amount}
                onChange={(e) => updateItem(idx, 'amount', e.target.value)}
                placeholder="Số tiền (₫)"
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
              />
              <input
                required
                minLength="2"
                maxLength="400"
                value={item.description}
                onChange={(e) => updateItem(idx, 'description', e.target.value)}
                placeholder="Diễn giải / chứng từ khoản chi"
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
              />
              <button
                type="button"
                disabled={items.length === 1}
                onClick={() => removeItem(idx)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa</span>
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={addItem}
            disabled={items.length >= 30}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 px-3 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/10 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm khoản chi</span>
          </button>

          <div className="flex items-center gap-3">
            <span className="text-slate-400">Tổng phiếu:</span>
            <strong className="font-mono text-sm text-white">{formatVND(totalDraftAmount)}</strong>
            {!isSuperAdmin && totalDraftAmount >= 5000000 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Cần HQ duyệt (≥ 5tr)
              </span>
            )}
            <button
              type="submit"
              disabled={saving || !resolvedCreateBranchId}
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Đang lưu...' : isSuperAdmin ? 'Tạo & tự duyệt OPEX' : 'Gửi phiếu OPEX'}
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold ${
              feedback.type === 'success'
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
            }`}
          >
            {feedback.message}
          </div>
        )}
      </form>

      {/* Expenses List */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-950/50">
          <h3 className="text-sm font-bold text-white">Danh sách Phiếu Chi Vận Hành (OPEX)</h3>
          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (
              <select
                value={filterBranchId}
                onChange={(e) => setFilterBranchId(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">Tất cả chi nhánh</option>
                {activeBranches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name || b.branchName}
                  </option>
                ))}
              </select>
            )}
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="ALL">Mọi trạng thái</option>
              <option value="APPROVED">Đã duyệt</option>
              <option value="PENDING_EXECUTIVE">Chờ HQ duyệt</option>
              <option value="REJECTED">Từ chối</option>
            </select>
            <input
              type="month"
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 [color-scheme:dark]"
            />
            <button
              type="button"
              onClick={loadExpenses}
              className="p-2 rounded-xl border border-slate-700 bg-slate-950 text-slate-300 hover:text-white cursor-pointer"
              title="Làm mới"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold uppercase text-slate-400">
              <tr>
                <th className="py-3 px-4">Mã phiếu</th>
                <th className="py-3 px-4">Chi nhánh</th>
                <th className="py-3 px-4">Tháng</th>
                <th className="py-3 px-4">Hạng mục &amp; Diễn giải</th>
                <th className="py-3 px-4 text-right">Số tiền</th>
                <th className="py-3 px-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loadingList ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Đang tải danh sách chi phí...
                  </td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Chưa có phiếu OPEX nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                expenses.map((ex) => (
                  <tr key={ex._id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono font-bold text-cyan-400">{ex.expenseCode}</td>
                    <td className="py-3 px-4">{ex.branchId?.name || ex.branchId?.branchCode || '—'}</td>
                    <td className="py-3 px-4 font-mono">{ex.monthKey}</td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-white">
                        {EXPENSE_CATEGORY_LABELS[ex.category] || ex.category}
                      </span>
                      <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">{ex.description}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-white">{formatVND(ex.amount)}</td>
                    <td className="py-3 px-4">
                      {ex.status === 'APPROVED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" />
                          Đã duyệt
                        </span>
                      ) : ex.status === 'PENDING_EXECUTIVE' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <Clock className="w-3 h-3" />
                          Chờ HQ duyệt
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                          <XCircle className="w-3 h-3" />
                          Từ chối
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default OpexManagementTab;
