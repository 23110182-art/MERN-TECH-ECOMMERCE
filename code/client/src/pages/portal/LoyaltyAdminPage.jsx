import { useEffect, useState } from 'react';
import {
  Gift,
  SlidersHorizontal,
  Users,
  Trash2,
  Search,
  Coins,
  AlertTriangle,
  PlusCircle,
  X
} from 'lucide-react';
import { loyaltyService } from '../../features/loyalty/services/loyaltyService.js';

const EMPTY_REWARD = {
  name: '',
  description: '',
  pointsCost: 100,
  discountAmount: 20000,
  minOrderAmount: 100000,
  validityDays: 30,
  enabled: true
};

const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50';
const buttonClass =
  'rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer transition-colors';
const vnd = (value) => `${Number(value ?? 0).toLocaleString('vi-VN')} ₫`;
const num = (value) => Number(value ?? 0).toLocaleString('vi-VN');

export default function LoyaltyAdminPage() {
  const [activeTab, setActiveTab] = useState('policy');
  const [program, setProgram] = useState(null);
  const [rewards, setRewards] = useState([]);
  const [draft, setDraft] = useState(EMPTY_REWARD);
  const [editingId, setEditingId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Customer accounts tab state
  const [accountsData, setAccountsData] = useState({
    accounts: [],
    summary: {
      totalOutstandingPoints: 0,
      totalNegativePoints: 0,
      negativeAccountsCount: 0,
      totalAccounts: 0
    },
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }
  });
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountSearch, setAccountSearch] = useState('');
  const [negativeOnly, setNegativeOnly] = useState(false);
  const [accountPage, setAccountPage] = useState(1);
  const [accountsRefresh, setAccountsRefresh] = useState(0);

  // Adjust points modal state
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  useEffect(() => {
    let active = true;
    loyaltyService
      .getAdmin()
      .then((data) => {
        if (!active) return;
        setProgram(data.program);
        setRewards(data.rewards);
      })
      .catch((err) => {
        if (active) setError(err?.response?.data?.message || err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'accounts') return undefined;
    let active = true;
    loyaltyService
      .listAccounts({
        search: accountSearch.trim() || undefined,
        negativeOnly: negativeOnly ? 'true' : undefined,
        page: accountPage,
        limit: 20
      })
      .then((data) => {
        if (active) setAccountsData(data);
      })
      .catch((err) => {
        if (active) setError(err?.response?.data?.message || err.message);
      })
      .finally(() => {
        if (active) setAccountsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, accountSearch, negativeOnly, accountPage, accountsRefresh]);

  const saveProgram = async (event) => {
    event.preventDefault();
    setBusy('program');
    setError('');
    setNotice('');
    try {
      const result = await loyaltyService.updateProgram({
        enabled: program.enabled,
        spendPerPoint: Number(program.spendPerPoint),
        minOrderAmount: Number(program.minOrderAmount)
      });
      setProgram(result);
      setNotice('Đã lưu chính sách tích điểm.');
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    } finally {
      setBusy('');
    }
  };

  const editReward = (reward) => {
    const { name, description, pointsCost, discountAmount, minOrderAmount, validityDays, enabled } = reward;
    setEditingId(reward._id);
    setDraft({ name, description: description || '', pointsCost, discountAmount, minOrderAmount, validityDays, enabled });
  };

  const resetReward = () => {
    setEditingId('');
    setDraft(EMPTY_REWARD);
  };

  const saveReward = async (event) => {
    event.preventDefault();
    setBusy('reward');
    setError('');
    setNotice('');
    try {
      const result = await loyaltyService.saveReward(editingId, {
        ...draft,
        pointsCost: Number(draft.pointsCost),
        discountAmount: Number(draft.discountAmount),
        minOrderAmount: Number(draft.minOrderAmount),
        validityDays: Number(draft.validityDays)
      });
      setRewards((current) =>
        editingId
          ? current.map((reward) => (reward._id === editingId ? result : reward))
          : [result, ...current]
      );
      resetReward();
      setNotice('Đã lưu phần thưởng.');
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    } finally {
      setBusy('');
    }
  };

  const removeReward = async (reward) => {
    if (!window.confirm(`Xóa phần thưởng "${reward.name}"? (Chỉ xóa được nếu chưa có khách đổi điểm)`)) {
      return;
    }
    setBusy(`delete-${reward._id}`);
    setError('');
    setNotice('');
    try {
      await loyaltyService.deleteReward(reward._id);
      setRewards((current) => current.filter((item) => item._id !== reward._id));
      if (editingId === reward._id) resetReward();
      setNotice(`Đã xóa phần thưởng "${reward.name}".`);
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    } finally {
      setBusy('');
    }
  };

  const openAdjustModal = (account) => {
    setAdjustTarget(account);
    setAdjustDelta('');
    setAdjustReason('');
    setError('');
    setNotice('');
  };

  const submitAdjustPoints = async (event) => {
    event.preventDefault();
    if (!adjustTarget) return;
    const parsedDelta = Number(adjustDelta);
    if (!Number.isInteger(parsedDelta) || parsedDelta === 0) {
      setError('Số điểm điều chỉnh phải là số nguyên khác 0.');
      return;
    }
    if (adjustReason.trim().length < 3) {
      setError('Vui lòng nhập lý do điều chỉnh (tối thiểu 3 ký tự).');
      return;
    }
    setBusy('adjust');
    setError('');
    setNotice('');
    try {
      const res = await loyaltyService.adjustPoints(adjustTarget.customerId, {
        points: parsedDelta,
        reason: adjustReason.trim()
      });
      setNotice(
        `Đã điều chỉnh ${parsedDelta > 0 ? `+${num(parsedDelta)}` : num(parsedDelta)} điểm cho ${adjustTarget.fullName} (Số dư mới: ${num(res.balanceAfter)} điểm).`
      );
      setAdjustTarget(null);
      setAccountsLoading(true);
      setAccountsRefresh((v) => v + 1);
    } catch (err) {
      setError(err?.response?.data?.message || err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-6 p-4 text-slate-100 lg:p-6">
      <header className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Chương trình tích điểm</h1>
          <p className="mt-1 text-sm text-slate-400">
            Quản lý chính sách cộng điểm, danh mục phần thưởng và giám sát ví điểm thành viên (POS &amp; Online).
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('policy')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'policy'
                ? 'bg-blue-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal size={15} />
            Chính sách &amp; Phần thưởng
          </button>
          <button
            type="button"
            onClick={() => {
              setAccountsLoading(true);
              setActiveTab('accounts');
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'accounts'
                ? 'bg-blue-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users size={15} />
            Ví điểm khách hàng
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {notice}
        </p>
      )}

      {activeTab === 'policy' && (
        <>
          {!program && !error && <p role="status" className="text-sm text-slate-400">Đang tải chính sách…</p>}
          {program && (
            <>
              <form onSubmit={saveProgram} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                  <SlidersHorizontal size={19} aria-hidden="true" className="text-blue-400" /> Chính sách cộng điểm
                </h2>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={program.enabled}
                    disabled={Boolean(busy)}
                    onChange={(event) => setProgram({ ...program, enabled: event.target.checked })}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-blue-600"
                  />
                  Bật chương trình tích điểm &amp; đổi thưởng
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-medium text-slate-300">
                    <span>Chi tiêu để được 1 điểm (₫)</span>
                    <input
                      type="number"
                      min="1"
                      max="1000000000"
                      required
                      className={inputClass}
                      value={program.spendPerPoint}
                      disabled={Boolean(busy)}
                      onChange={(event) => setProgram({ ...program, spendPerPoint: event.target.value })}
                    />
                  </label>
                  <label className="space-y-1.5 text-sm font-medium text-slate-300">
                    <span>Tiền đơn tối thiểu để tích điểm (₫)</span>
                    <input
                      type="number"
                      min="0"
                      max="1000000000"
                      required
                      className={inputClass}
                      value={program.minOrderAmount}
                      disabled={Boolean(busy)}
                      onChange={(event) => setProgram({ ...program, minOrderAmount: event.target.value })}
                    />
                  </label>
                </div>
                <p className="text-xs text-slate-400">
                  Đơn đã cộng điểm vẫn giữ tỷ lệ tại thời điểm hoàn tất khi phát sinh hoàn trả. Khi trả hàng làm thiếu điểm, hệ thống tự động thu hồi voucher chưa dùng hoặc khấu trừ giá trị ưu đãi tương ứng vào tiền hoàn.
                </p>
                <button type="submit" disabled={Boolean(busy)} className={buttonClass}>
                  {busy === 'program' ? 'Đang lưu…' : 'Lưu chính sách'}
                </button>
              </form>

              <section className="grid items-start gap-5 lg:grid-cols-2">
                <form onSubmit={saveReward} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
                    <Gift size={19} aria-hidden="true" className="text-amber-400" />{' '}
                    {editingId ? 'Sửa phần thưởng' : 'Tạo phần thưởng mới'}
                  </h2>
                  <label className="block space-y-1 text-sm font-medium text-slate-300">
                    <span>Tên phần thưởng</span>
                    <input
                      required
                      maxLength={100}
                      className={inputClass}
                      value={draft.name}
                      disabled={Boolean(busy)}
                      placeholder="VD: Phiếu giảm 50.000đ đơn Online"
                      onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    />
                  </label>
                  <label className="block space-y-1 text-sm font-medium text-slate-300">
                    <span>Mô tả</span>
                    <textarea
                      maxLength={500}
                      rows={2}
                      className={inputClass}
                      value={draft.description}
                      disabled={Boolean(busy)}
                      onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      ['pointsCost', 'Điểm cần để đổi', 1, 100000000],
                      ['discountAmount', 'Giá trị phiếu (₫)', 1, 1000000000],
                      ['minOrderAmount', 'Tiền đơn tối thiểu (₫)', 0, 1000000000],
                      ['validityDays', 'Số ngày hiệu lực sau khi đổi', 1, 365]
                    ].map(([key, label, min, max]) => (
                      <label key={key} className="space-y-1 text-sm font-medium text-slate-300">
                        <span>{label}</span>
                        <input
                          type="number"
                          min={min}
                          max={max}
                          required
                          className={inputClass}
                          value={draft[key]}
                          disabled={Boolean(busy)}
                          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      disabled={Boolean(busy)}
                      onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-blue-600"
                    />
                    Cho phép khách đổi
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" disabled={Boolean(busy)} className={buttonClass}>
                      {busy === 'reward' ? 'Đang lưu…' : 'Lưu phần thưởng'}
                    </button>
                    {editingId && (
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700 cursor-pointer"
                        onClick={resetReward}
                      >
                        Hủy sửa
                      </button>
                    )}
                  </div>
                </form>

                <div className="space-y-3">
                  <h2 className="text-lg font-semibold text-white">Danh sách phần thưởng ({rewards.length})</h2>
                  {rewards.length === 0 && <p className="text-sm text-slate-400">Chưa có phần thưởng.</p>}
                  <ul className="space-y-3">
                    {rewards.map((reward) => (
                      <li
                        key={reward._id}
                        className="flex items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-white">{reward.name}</p>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                reward.enabled
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {reward.enabled ? 'Đang mở' : 'Đang ẩn'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-400">
                            {num(reward.pointsCost)} điểm · Giảm {vnd(reward.discountAmount)}
                            {reward.minOrderAmount > 0 ? ` · Đơn từ ${vnd(reward.minOrderAmount)}` : ''}
                            {' '}· Hạn {reward.validityDays} ngày
                          </p>
                          {reward.description && (
                            <p className="mt-1 text-xs text-slate-500">{reward.description}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                            onClick={() => editReward(reward)}
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            title="Xóa phần thưởng chưa có lịch sử đổi"
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
                            onClick={() => removeReward(reward)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {activeTab === 'accounts' && (
        <section className="space-y-5">
          {/* KPI Summary */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <p className="text-xs font-medium text-slate-400">Tổng số ví thành viên</p>
              <p className="mt-2 font-mono text-2xl font-bold text-white">
                {num(accountsData.summary.totalAccounts)}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-emerald-300">Tổng điểm đang lưu hành</p>
                <Coins className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-emerald-400">
                {num(accountsData.summary.totalOutstandingPoints)}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-500/20 bg-amber-950/20 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-amber-300">Ví đang âm điểm</p>
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-amber-400">
                {num(accountsData.summary.negativeAccountsCount)}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/20 bg-rose-950/20 p-4">
              <p className="text-xs font-medium text-rose-300">Tổng nợ điểm âm</p>
              <p className="mt-2 font-mono text-2xl font-bold text-rose-400">
                {num(accountsData.summary.totalNegativePoints)}
              </p>
            </div>
          </div>

          {/* Search & Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={accountSearch}
                onChange={(e) => {
                  setAccountSearch(e.target.value);
                  setAccountPage(1);
                }}
                placeholder="Tìm theo tên, SĐT hoặc email khách..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={negativeOnly}
                onChange={(e) => {
                  setNegativeOnly(e.target.checked);
                  setAccountPage(1);
                }}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-amber-500"
              />
              Chỉ hiển thị tài khoản âm điểm
            </label>
          </div>

          {/* Accounts Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Khách hàng</th>
                  <th className="px-4 py-3">Liên hệ</th>
                  <th className="px-4 py-3 text-right">Số dư điểm</th>
                  <th className="px-4 py-3 text-right">Số giao dịch</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {accountsLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      Đang tải danh sách ví điểm…
                    </td>
                  </tr>
                ) : accountsData.accounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      Không tìm thấy ví điểm phù hợp.
                    </td>
                  </tr>
                ) : (
                  accountsData.accounts.map((acc) => (
                    <tr key={acc.customerId} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold text-white">{acc.fullName}</td>
                      <td className="px-4 py-3 text-slate-300">
                        <div>{acc.phone || '—'}</div>
                        <div className="text-[11px] text-slate-500">{acc.email || ''}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold">
                        <span
                          className={
                            acc.balance < 0
                              ? 'text-rose-400'
                              : acc.balance > 0
                              ? 'text-emerald-400'
                              : 'text-slate-300'
                          }
                        >
                          {num(acc.balance)} điểm
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-400">
                        {num(acc.entriesCount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openAdjustModal(acc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-500/20 cursor-pointer"
                        >
                          <PlusCircle size={13} />
                          Điều chỉnh điểm
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {accountsData.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-400">
              <button
                type="button"
                disabled={accountPage <= 1}
                onClick={() => setAccountPage((p) => p - 1)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Trang trước
              </button>
              <span>
                Trang {accountsData.pagination.page} / {accountsData.pagination.totalPages} ({num(accountsData.pagination.total)} ví)
              </span>
              <button
                type="button"
                disabled={accountPage >= accountsData.pagination.totalPages}
                onClick={() => setAccountPage((p) => p + 1)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
      )}

      {/* Modal điều chỉnh điểm thủ công */}
      {adjustTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">Điều chỉnh điểm thành viên</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {adjustTarget.fullName} ({adjustTarget.phone || adjustTarget.email}) • Hiện có:{' '}
                  <strong className="font-mono text-emerald-400">{num(adjustTarget.balance)} điểm</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={submitAdjustPoints} className="space-y-4">
              <label className="block space-y-1 text-xs font-medium text-slate-300">
                <span>Số điểm thay đổi (+ để cộng thêm, - để trừ bớt)</span>
                <input
                  type="number"
                  step="1"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  placeholder="VD: 50 hoặc -20"
                  className={inputClass}
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-300">
                <span>Lý do điều chỉnh (Ghi nhận vào Audit Log)</span>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={300}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="VD: Cộng điểm bồi hoàn CSKH / Bù trừ sai sót giao dịch..."
                  className={inputClass}
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  disabled={busy === 'adjust'}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy === 'adjust'}
                  className={buttonClass}
                >
                  {busy === 'adjust' ? 'Đang xử lý…' : 'Xác nhận điều chỉnh'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
