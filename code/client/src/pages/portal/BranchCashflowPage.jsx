import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { Landmark, X, ShieldAlert, ArrowRightLeft } from 'lucide-react';
import axiosClient from '../../services/axiosClient.js';
import branchService from '../../features/branches/services/branchService.js';

const accounts = {
  DRAWER: 'Két thu ngân',
  SAFE: 'Két chi nhánh',
  BANK: 'Ngân hàng',
  GATEWAY: 'Cổng thanh toán (VNPay/Stripe)',
  SHIPPER: 'COD shipper giữ',
  UNSPECIFIED: 'Nguồn chi chưa phân loại',
  EXPENSE_REGISTER: 'Chi phí đã duyệt'
};
const ACCOUNT_POCKET_ORDER = ['DRAWER', 'SAFE', 'BANK', 'GATEWAY', 'SHIPPER', 'UNSPECIFIED'];

const kinds = {
  ORDER_PAYMENT: 'Thanh toán đơn',
  LEGACY_PAYMENT: 'Thanh toán dữ liệu cũ',
  ORDER_REFUND: 'Hoàn tiền',
  ORDER_VOID: 'Hủy hóa đơn',
  POS_VOUCHER: 'Phiếu thu/chi POS',
  POS_DROP_OUT: 'Nộp tiền từ két thu ngân',
  POS_DROP_IN: 'Nhận tiền vào két chi nhánh',
  SAFE_DEPOSIT_OUT: 'Rút két sắt nộp ngân hàng',
  SAFE_DEPOSIT_IN: 'Nhận tiền nộp ngân hàng',
  SETTLEMENT_OUT: 'Chi bù trừ liên chi nhánh',
  SETTLEMENT_IN: 'Nhận bù trừ liên chi nhánh',
  VENDOR_PAYMENT: 'Thanh toán nhà cung cấp',
  APPROVED_EXPENSE: 'Chi phí được duyệt',
  COD_COLLECTED: 'Shipper thu COD',
  COD_REMITTED_OUT: 'Shipper nộp COD',
  COD_REMITTED_IN: 'Chi nhánh nhận COD'
};
const asVnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const asDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const displayAmount = (value) => (value == null ? '—' : asVnd.format(value));
const emptyFilters = { from: '', to: '', account: '', branchId: '', search: '' };
const filterClass =
  'mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none';

export default function BranchCashflowPage() {
  const authUser = useSelector((state) => state.auth?.user);
  const role = authUser?.role;
  const [branches, setBranches] = useState([]);
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);

  // Safe -> Bank deposit modal state
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositForm, setDepositForm] = useState({ branchId: '', amount: '', bankReference: '', note: '' });
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositError, setDepositError] = useState('');

  useEffect(() => {
    let current = true;
    branchService
      .getBranches()
      .then((list) => {
        if (current) setBranches(list || []);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    const load = async () => {
      try {
        const params = Object.fromEntries(Object.entries({ ...filters, page }).filter(([, value]) => value));
        const response = await axiosClient.get('/cashflow', { params });
        if (current) {
          setResult(response.data);
          setError('');
        }
      } catch (cause) {
        if (current) {
          setResult(null);
          setError(cause.response?.data?.message || 'Không thể tải sổ dòng tiền.');
        }
      } finally {
        if (current) setLoading(false);
      }
    };
    load();
    return () => {
      current = false;
    };
  }, [filters, page, refresh]);

  const branchName = (id) => branches.find((branch) => String(branch._id) === String(id))?.name || id || '—';
  const summary = result?.summary;
  const filterInput = (name) => ({
    value: draft[name],
    onChange: (event) => setDraft({ ...draft, [name]: event.target.value })
  });
  const movePage = (nextPage) => {
    setLoading(true);
    setPage(nextPage);
  };

  const openDepositModal = () => {
    const defaultBranchId =
      role === 'SUPER_ADMIN'
        ? filters.branchId || branches.find((b) => !b.isHeadquarter)?._id || branches[0]?._id || ''
        : authUser?.branchId || '';
    setDepositForm({ branchId: defaultBranchId, amount: '', bankReference: '', note: '' });
    setDepositError('');
    setDepositOpen(true);
  };

  const submitDeposit = async (event) => {
    event.preventDefault();
    setDepositBusy(true);
    setDepositError('');
    setNotice('');
    try {
      const payload = {
        amount: Number(depositForm.amount),
        bankReference: depositForm.bankReference.trim(),
        note: depositForm.note.trim()
      };
      if (role === 'SUPER_ADMIN' && depositForm.branchId) {
        payload.branchId = depositForm.branchId;
      }
      const res = await axiosClient.post('/cashflow/deposits', payload);
      const dep = res.data?.deposit;
      setNotice(
        `Đã ghi nhận phiếu nộp két ra ngân hàng ${dep?.depositCode || ''} (${displayAmount(payload.amount)} • Chứng từ ${payload.bankReference.toUpperCase()}).`
      );
      setDepositOpen(false);
      setLoading(true);
      setRefresh((v) => v + 1);
    } catch (err) {
      setDepositError(err?.response?.data?.message || err.message || 'Không thể ghi nhận phiếu nộp ngân hàng.');
    } finally {
      setDepositBusy(false);
    }
  };

  return (
    <div className="space-y-6 text-slate-100">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-white">Dòng tiền chi nhánh</h1>
          <p className="mt-1 text-sm text-slate-400">
            Tra chứng từ thu, chi, nộp COD, nộp két ra ngân hàng và bù trừ liên chi nhánh. Mặc định 7 ngày gần nhất.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openDepositModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer"
          >
            <Landmark className="h-4 w-4" />
            <span>Nộp két ra Ngân hàng (SAFE → BANK)</span>
          </button>
          <Link
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-blue-300 hover:bg-slate-800"
            to="/portal/admin/audit-logs"
          >
            <ShieldAlert className="h-4 w-4" />
            <span>Mở nhật ký kiểm toán</span>
          </Link>
        </div>
      </header>

      <form
        className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:grid-cols-3 xl:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          setLoading(true);
          setFilters({ ...draft });
          setPage(1);
        }}
      >
        <label className="text-xs font-medium text-slate-300">
          Từ ngày
          <input className={filterClass} type="date" {...filterInput('from')} />
        </label>
        <label className="text-xs font-medium text-slate-300">
          Đến ngày
          <input className={filterClass} type="date" {...filterInput('to')} />
        </label>
        <label className="text-xs font-medium text-slate-300">
          Nguồn tiền
          <select className={filterClass} {...filterInput('account')}>
            <option value="">Tất cả nguồn</option>
            {Object.entries(accounts).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {role === 'SUPER_ADMIN' && (
          <label className="text-xs font-medium text-slate-300">
            Chi nhánh
            <select className={filterClass} {...filterInput('branchId')}>
              <option value="">Toàn chuỗi</option>
              {branches.map((branch) => (
                <option key={branch._id} value={branch._id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-xs font-medium text-slate-300">
          Mã chứng từ
          <input className={filterClass} placeholder="Mã đơn, phiếu, vận đơn" {...filterInput('search')} />
        </label>
        <button
          className="self-end rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 cursor-pointer"
          type="submit"
        >
          Xem dòng tiền
        </button>
      </form>

      {loading && <p role="status" className="text-sm text-slate-400">Đang tải chứng từ…</p>}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          {error}{' '}
          <button
            type="button"
            className="underline font-semibold cursor-pointer"
            onClick={() => {
              setLoading(true);
              setRefresh((value) => value + 1);
            }}
          >
            Thử lại
          </button>
        </div>
      )}

      {summary && (
        <div className="space-y-4">
          {/* 4 KPI dòng tiền tổng quan */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Thu từ bên ngoài', summary.receipts, 'text-emerald-400 border-emerald-500/20'],
              ['Chi ra bên ngoài', summary.payments, 'text-rose-400 border-rose-500/20'],
              ['COD chờ nộp đến cuối kỳ', summary.pendingCod, 'text-amber-400 border-amber-500/20'],
              ['Chi phí đã duyệt trong kỳ', summary.approvedExpenses, 'text-indigo-400 border-indigo-500/20']
            ].map(([label, amount, accent]) => (
              <div key={label} className={`rounded-2xl border bg-slate-900 p-4 ${accent}`}>
                <p className="text-xs font-medium text-slate-400">{label}</p>
                <strong className="mt-1.5 block font-mono text-xl font-bold">{displayAmount(amount)}</strong>
              </div>
            ))}
          </div>

          {/* Chi tiết biến động thuần từng túi tiền (summary.accounts) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <ArrowRightLeft className="h-3.5 w-3.5 text-cyan-400" />
              <span>Biến động thuần theo từng nguồn tiền (Kỳ đã chọn)</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {ACCOUNT_POCKET_ORDER.map((accKey) => {
                const netVal = Number(summary.accounts?.[accKey] || 0);
                return (
                  <div
                    key={accKey}
                    className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5"
                  >
                    <p className="text-[11px] text-slate-400 truncate" title={accounts[accKey]}>
                      {accounts[accKey]}
                    </p>
                    <p
                      className={`mt-1 font-mono text-sm font-bold ${
                        netVal > 0 ? 'text-emerald-400' : netVal < 0 ? 'text-rose-400' : 'text-slate-300'
                      }`}
                    >
                      {displayAmount(netVal)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {result && (
        <>
          <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
            <h2 className="border-b border-slate-800 px-4 py-3 text-sm font-bold text-white">
              Chứng từ trong kỳ ({result.total})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    {['Ngày giờ', 'Chi nhánh', 'Chứng từ', 'Nghiệp vụ', 'Nguồn tiền', 'Biến động'].map((label) => (
                      <th key={label} className="p-3">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {result.entries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono text-slate-400 whitespace-nowrap">
                        {asDate.format(new Date(entry.at))}
                      </td>
                      <td className="p-3 text-slate-200">{branchName(entry.branchId)}</td>
                      <td className="p-3">
                        <div className="font-mono font-semibold text-white">{entry.code}</div>
                        {entry.orderCode && <div className="text-[11px] text-slate-400">{entry.orderCode}</div>}
                        {entry.reference && <div className="text-[11px] text-slate-500">{entry.reference}</div>}
                      </td>
                      <td className="p-3 text-slate-200">
                        <div>{kinds[entry.kind] || entry.kind}</div>
                        {entry.transfer && (
                          <span className="mt-0.5 inline-block rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-cyan-300">
                            Điều chuyển nội bộ
                          </span>
                        )}
                        {entry.estimated && <div className="text-[11px] text-slate-500">Suy từ dữ liệu cũ</div>}
                      </td>
                      <td className="p-3 text-slate-300">{accounts[entry.account] || '—'}</td>
                      <td
                        className={`p-3 font-mono font-bold ${
                          entry.amount < 0 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {displayAmount(entry.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.entries.length === 0 && (
                <p className="p-6 text-center text-sm text-slate-400">Không có chứng từ trong phạm vi đã chọn.</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-slate-800 p-3 text-xs text-slate-300">
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => movePage(page - 1)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Trang trước
              </button>
              <span>
                Trang {page} / {Math.max(1, Math.ceil(result.total / 25))}
              </span>
              <button
                type="button"
                disabled={loading || page * 25 >= result.total}
                onClick={() => movePage(page + 1)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 disabled:opacity-40 cursor-pointer"
              >
                Trang sau
              </button>
            </div>
          </section>

          <section className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="mb-3 text-sm font-bold text-white">Đối chiếu ca đã chốt</h2>
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  {['Ca', 'Chi nhánh', 'Dự kiến', 'Thực đếm', 'Chênh lệch'].map((label) => (
                    <th key={label} className="p-2.5">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {result.shiftChecks.map((shift) => (
                  <tr key={shift.id}>
                    <td className="p-2.5 font-mono font-semibold text-white">{shift.shiftCode}</td>
                    <td className="p-2.5 text-slate-300">{branchName(shift.branchId)}</td>
                    <td className="p-2.5 font-mono text-slate-200">{displayAmount(shift.expectedEndingBalance)}</td>
                    <td className="p-2.5 font-mono text-slate-200">{displayAmount(shift.actualEndingBalance)}</td>
                    <td
                      className={`p-2.5 font-mono font-bold ${
                        shift.discrepancy !== 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {displayAmount(shift.discrepancy)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {result.shiftChecks.length === 0 && (
              <p className="p-3 text-xs text-slate-400">Chưa có ca chốt trong kỳ.</p>
            )}
          </section>
        </>
      )}

      {/* Modal Nộp két sắt ra Ngân hàng (SAFE -> BANK) */}
      {depositOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Landmark className="h-5 w-5 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">Nộp tiền từ két sắt ra Ngân hàng</h3>
                  <p className="text-[11px] text-slate-400">Điều chuyển nội bộ SAFE → BANK có chứng từ đối soát</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDepositOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {depositError && (
              <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {depositError}
              </p>
            )}

            <form onSubmit={submitDeposit} className="space-y-3.5">
              {role === 'SUPER_ADMIN' && (
                <label className="block text-xs font-medium text-slate-300">
                  Chi nhánh thực hiện nộp tiền
                  <select
                    required
                    value={depositForm.branchId}
                    onChange={(e) => setDepositForm({ ...depositForm, branchId: e.target.value })}
                    className={filterClass}
                  >
                    <option value="">-- Chọn chi nhánh --</option>
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="block text-xs font-medium text-slate-300">
                Số tiền nộp (₫)
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={depositForm.amount}
                  onChange={(e) => setDepositForm({ ...depositForm, amount: e.target.value })}
                  placeholder="VD: 15000000"
                  className={filterClass}
                />
              </label>

              <label className="block text-xs font-medium text-slate-300">
                Mã giấy nộp tiền / Chứng từ ngân hàng (duy nhất)
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={80}
                  value={depositForm.bankReference}
                  onChange={(e) => setDepositForm({ ...depositForm, bankReference: e.target.value })}
                  placeholder="VD: VCB-20261212-001"
                  className={filterClass}
                />
              </label>

              <label className="block text-xs font-medium text-slate-300">
                Ghi chú (Tùy chọn)
                <textarea
                  rows={2}
                  maxLength={300}
                  value={depositForm.note}
                  onChange={(e) => setDepositForm({ ...depositForm, note: e.target.value })}
                  placeholder="VD: Nộp doanh thu tiền mặt & COD cuối ngày vào TK Vietcombank..."
                  className={filterClass}
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDepositOpen(false)}
                  disabled={depositBusy}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={depositBusy}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {depositBusy ? 'Đang ghi nhận…' : 'Xác nhận nộp ngân hàng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
