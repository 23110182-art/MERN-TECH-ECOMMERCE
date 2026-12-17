import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import axiosClient from '../../services/axiosClient.js';
import { branchService } from '../../features/branches/services/branchService.js';

const statusLabels = {
  ASSIGNED: 'Chờ nhận hàng',
  IN_TRANSIT: 'Đang giao',
  FAILED: 'Giao thất bại',
  FINALIZING_DELIVERY: 'Đang xác nhận giao thành công',
  DELIVERED: 'Đã giao',
  FINALIZING_RETURN: 'Đang xác nhận hàng hoàn',
  RETURNED: 'Đã hoàn về cửa hàng'
};

const codLabels = {
  NOT_REQUIRED: 'Không thu COD',
  PENDING: 'Chưa thu từ khách',
  COLLECTED: 'Chờ nộp về chi nhánh',
  REMITTED: 'Đã nộp'
};

const fieldStyle = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white';
const buttonStyle = 'rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-100 hover:border-cyan-500 disabled:cursor-not-allowed disabled:opacity-50';
const primaryStyle = 'rounded-lg bg-cyan-400 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50';
const moneyFormat = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

const actionLabels = {
  assign: 'Phân công giao hàng',
  reassign: 'Đổi người giao hoặc giao lại',
  start: 'Xác nhận đã nhận hàng',
  confirm: 'Xác nhận giao thành công',
  fail: 'Ghi nhận giao thất bại',
  return: 'Xác nhận hàng đã về kho',
  refund: 'Ghi nhận đã hoàn tiền',
  remit: 'Xác nhận đã nộp COD'
};

function ActionForm({ action, row, shippers, onClose, onSave, busy, error }) {
  const [form, setForm] = useState({ reason: '', shipperId: '', amount: '', reference: '', serials: '', condition: 'INTACT', confirmedCheck: false });
  const assign = ['assign', 'reassign'].includes(action);
  const cod = ['confirm', 'remit'].includes(action);
  const hasReason = ['reassign', 'fail', 'return'].includes(action);
  const due = action === 'remit' ? row.codCollected : row.codExpected;
  const requiredSerials = row.items?.flatMap((item) => item.serialsAssigned || []) || [];
  const branchShippers = shippers.filter((shipper) => String(shipper.branchId) === String(row.branchId));
  const edit = (field) => (e) => setForm((current) => ({ ...current, [field]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    const body = {};
    if (hasReason) body.reason = form.reason;
    if (assign) {
      body.orderId = row.orderId || row._id;
      body.shipperId = form.shipperId;
    }
    if (action === 'confirm') body.codCollected = due ? Number(form.amount) : 0;
    if (action === 'remit') {
      body.amount = Number(form.amount);
      body.reference = form.reference;
    }
    if (action === 'refund') body.reference = form.reference;
    if (action === 'return') {
      body.serials = form.serials.split(/[\s,;]+/).filter(Boolean);
      body.condition = form.condition;
    }
    onSave(body);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/80 p-4" role="presentation">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="delivery-action-title"
        className="w-full max-w-md space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-xl">
        <h2 id="delivery-action-title" className="text-lg font-semibold text-white">{actionLabels[action]}</h2>
        <p className="text-sm text-slate-400">Đơn {row.orderCode}</p>
        {assign && (
          <label className="block text-sm text-slate-200">Shipper của chi nhánh
            <select required value={form.shipperId} onChange={edit('shipperId')} className={fieldStyle}>
              <option value="">Chọn người giao</option>
              {branchShippers.map((shipper) => <option key={shipper._id} value={shipper._id}>{shipper.fullName}</option>)}
            </select>
            {!branchShippers.length && <span className="mt-2 block text-amber-300">Chi nhánh chưa có shipper đang hoạt động.</span>}
          </label>
        )}
        {hasReason && (
          <label className="block text-sm text-slate-200">Lý do
            <textarea required minLength={3} maxLength={300} rows={2} value={form.reason} onChange={edit('reason')} className={fieldStyle} />
          </label>
        )}
        {cod && (due > 0 ? (
          <label className="block text-sm text-slate-200">
            {action === 'remit' ? 'Số tiền thực nhận' : 'Số tiền đã thu từ khách'} · {moneyFormat.format(due)}
            <input required type="number" min={0} step={1} inputMode="numeric" value={form.amount} onChange={edit('amount')} className={fieldStyle} />
          </label>
        ) : <p className="text-sm text-slate-300">Đơn này không thu COD.</p>)}
        {['remit', 'refund'].includes(action) && (
          <label className="block text-sm text-slate-200">{action === 'remit' ? 'Mã phiếu nộp' : 'Mã giao dịch hoàn tiền'}
            <input required minLength={3} maxLength={100} value={form.reference} onChange={edit('reference')} className={fieldStyle} />
            {action === 'refund' && <span className="mt-1 block text-slate-400">Chỉ ghi nhận sau khi đã thực hiện hoàn tiền cho khách.</span>}
          </label>
        )}
        {action === 'return' && requiredSerials.length > 0 && (
          <label className="block text-sm text-slate-200">Quét hoặc nhập {requiredSerials.length} Serial đã nhận
            <textarea required rows={3} value={form.serials} onChange={edit('serials')} className={fieldStyle} />
            <span className="mt-1 block text-slate-400">Xuống dòng hoặc dùng dấu cách giữa các mã.</span>
          </label>
        )}
        {action === 'return' && (
          <div className="space-y-3 rounded-lg border border-slate-700 p-3">
            <label className="block text-sm text-slate-200">Tình trạng hàng hoàn nhận lại
              <select value={form.condition} onChange={edit('condition')} className={fieldStyle}>
                <option value="INTACT">Nguyên vẹn — Nhập lại tồn kho bán (IN_STOCK)</option>
                <option value="DAMAGED">Hư hỏng / Lỗi — Chuyển kho lỗi (DEFECTIVE), không cộng tồn bán</option>
              </select>
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input required type="checkbox" checked={form.confirmedCheck} className="mt-1 accent-cyan-400"
                onChange={(e) => setForm((current) => ({ ...current, confirmedCheck: e.target.checked }))} />
              <span>Tôi đã kiểm đủ số lượng, đối chiếu đúng Serial và xác nhận tình trạng hàng hoàn như đã chọn.</span>
            </label>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={buttonStyle}>Đóng</button>
          <button disabled={busy} className={primaryStyle}>{busy ? 'Đang lưu…' : 'Xác nhận'}</button>
        </div>
      </form>
    </div>
  );
}

function deliveryActions(row, isShipper, canRemit) {
  if (isShipper) {
    if (row.status === 'ASSIGNED') return ['start'];
    if (row.status === 'IN_TRANSIT') return ['confirm', 'fail'];
    if (row.status === 'FINALIZING_DELIVERY') return ['confirm'];
    return [];
  }
  if (row.status === 'ASSIGNED') return ['reassign'];
  if (row.status === 'IN_TRANSIT' && canRemit) return ['fail'];
  if (row.status === 'FAILED') return ['reassign', 'return'];
  if (row.status === 'FINALIZING_RETURN') return ['return'];
  if (row.status === 'DELIVERED' && row.codStatus === 'COLLECTED' && canRemit) return ['remit'];
  if (row.status === 'RETURNED' && row.paymentStatus === 'PAID' && row.paymentMethod !== 'CASH' && canRemit) return ['refund'];
  return [];
}

function DeliveryCard({ row, ready, isShipper, canRemit, onAction }) {
  const recipient = row.recipient || row.customerInfo;
  const actions = ready ? ['assign'] : deliveryActions(row, isShipper, canRemit);
  return (
    <article className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-white">{row.orderCode}</h2>
          {row.trackingCode && <p className="break-all text-xs text-slate-400">{row.trackingCode}</p>}
        </div>
        <span className="rounded-md bg-cyan-400/10 px-2 py-1 text-xs font-semibold text-cyan-200">
          {ready ? 'Chờ phân công' : statusLabels[row.status]}
        </span>
      </header>
      {recipient && (
        <div className="space-y-1 text-sm text-slate-200">
          <p>{recipient.fullName}</p>
          {recipient.phone && <a className="block text-cyan-300 underline" href={'tel:' + recipient.phone}>{recipient.phone}</a>}
          <p className="text-slate-300">{recipient.address}</p>
        </div>
      )}
      <ul className="space-y-1 text-sm text-slate-300">
        {row.items?.map((item, index) => (
          <li key={item.sku + '-' + index}>
            {item.productName} × {item.quantity}
            {item.serialsAssigned?.length > 0 && <span className="block break-all text-xs text-slate-400">Serial {item.serialsAssigned.join(', ')}</span>}
          </li>
        ))}
      </ul>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {row.shipperId?.fullName && <div><dt className="inline text-slate-400">Shipper </dt><dd className="inline text-white">{row.shipperId.fullName}</dd></div>}
        {!ready && <div><dt className="inline text-slate-400">COD </dt><dd className="inline text-white">{moneyFormat.format(row.codExpected)} · {codLabels[row.codStatus]}</dd></div>}
        {ready && row.paymentMethod === 'CASH' && row.paymentStatus !== 'PAID' && <div><dt className="inline text-slate-400">COD dự kiến </dt><dd className="inline text-white">{moneyFormat.format(row.totalAmount)}</dd></div>}
        {row.codReference && <div><dt className="inline text-slate-400">Phiếu nộp </dt><dd className="inline text-white">{row.codReference}</dd></div>}
      </dl>
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map((action, index) => (
            <button key={action} type="button" className={index === 0 ? primaryStyle : buttonStyle} onClick={() => onAction(action, row)}>
              {actionLabels[action]}
            </button>
          ))}
        </div>
      )}
      {row.history?.length > 0 && (
        <details className="text-sm text-slate-300">
          <summary className="cursor-pointer text-slate-200">Lịch sử giao hàng ({row.attemptCount || 0} lần nhận hàng)</summary>
          <ol className="mt-2 space-y-1">
            {[...row.history].reverse().map((entry, index) => (
              <li key={entry.at + index}>
                <time dateTime={entry.at}>{dateFormat.format(new Date(entry.at))}</time> · {statusLabels[entry.status]}
                {entry.reason && <span className="block text-slate-400">{entry.reason}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}

export default function DeliveryPage() {
  const role = useSelector((state) => state.auth.user?.role);
  const isHq = role === 'SUPER_ADMIN';
  const isShipper = role === 'SHIPPER';
  const canRemit = ['SUPER_ADMIN', 'BRANCH_MANAGER'].includes(role);
  const [tab, setTab] = useState('jobs');
  const [status, setStatus] = useState('');
  const [codStatus, setCodStatus] = useState('');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState({ rows: [], totalPages: 1, shippers: [] });
  const [feedback, setFeedback] = useState({ tone: '', text: '' });
  const [loadState, setLoadState] = useState({ key: '', pending: true });
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const filterKey = [tab, status, codStatus, branchId, page, revision].join(':');
  const loading = loadState.key !== filterKey || loadState.pending;

  useEffect(() => {
    if (!isHq) return;
    let disposed = false;
    branchService.getBranches().then((result) => {
      if (!disposed) setBranches(result);
    });
    return () => { disposed = true; };
  }, [isHq]);

  useEffect(() => {
    let disposed = false;
    const params = { page, limit: 12 };
    if (tab === 'jobs' && status) params.status = status;
    if (tab === 'jobs' && codStatus) params.codStatus = codStatus;
    if (tab === 'cod') params.codStatus = 'COLLECTED';
    if (branchId) params.branchId = branchId;
    const endpoint = tab === 'ready' ? '/deliveries/ready-orders' : '/deliveries';
    const shippersRequest = isShipper ? Promise.resolve(null) : axiosClient.get('/deliveries/shippers', {
      params: branchId ? { branchId } : {}
    });
    Promise.all([axiosClient.get(endpoint, { params }), shippersRequest])
      .then(([response, shippersResponse]) => {
        if (disposed) return;
        setResult({
          rows: response.data.orders || response.data.deliveries,
          totalPages: response.data.pagination.totalPages,
          shippers: shippersResponse?.data?.shippers || []
        });
      }).catch((err) => {
        if (disposed) return;
        setResult({ rows: [], totalPages: 1, shippers: [] });
        setFeedback({ tone: 'error', text: err.message || 'Không tải được danh sách giao hàng.' });
      }).finally(() => {
        if (!disposed) setLoadState({ key: filterKey, pending: false });
      });
    return () => { disposed = true; };
  }, [tab, status, codStatus, branchId, page, isShipper, filterKey]);

  const changeTab = (next) => {
    setTab(next);
    setPage(1);
    setFeedback({ tone: '', text: '' });
  };
  const reload = () => setRevision((value) => value + 1);
  const save = async (body) => {
    const { action, row } = selected;
    setBusy(true);
    setActionError('');
    try {
      if (['assign', 'reassign'].includes(action)) await axiosClient.post('/deliveries/assign', body);
      else if (action === 'refund') await axiosClient.patch('/orders/' + row.orderId + '/refund-cancelled', body);
      else await axiosClient.patch('/deliveries/' + row._id + '/' + action, body);
      setFeedback({ tone: 'success', text: 'Đã lưu cập nhật vận đơn.' });
      setSelected(null);
      reload();
    } catch (err) {
      setActionError(err.message || 'Không thể cập nhật vận đơn.');
    } finally {
      setBusy(false);
    }
  };
  const tabs = isShipper
    ? [['jobs', 'Đơn của tôi'], ['cod', 'COD chờ nộp']]
    : [['jobs', 'Vận đơn'], ['ready', 'Chờ phân công'], ['cod', 'COD chờ nộp']];

  return (
    <section className="mx-auto max-w-6xl space-y-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-white">{isShipper ? 'Đơn giao của tôi' : 'Điều phối giao hàng'}</h1>
        <button type="button" disabled={loading} onClick={reload} className={buttonStyle}>Tải lại</button>
      </header>
      <div className="flex flex-wrap items-end gap-2">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => changeTab(id)} className={tab === id ? primaryStyle : buttonStyle}>
            {label}
          </button>
        ))}
        {isHq && (
          <label className="text-sm text-slate-200">Chi nhánh
            <select value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }} className={fieldStyle}>
              <option value="">Tất cả chi nhánh</option>
              {branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}
            </select>
          </label>
        )}
        {tab === 'jobs' && (
          <div className="ml-auto flex flex-wrap gap-2">
            <label className="text-sm text-slate-200">Trạng thái COD
              <select value={codStatus} onChange={(e) => { setCodStatus(e.target.value); setPage(1); }} className={fieldStyle}>
                <option value="">Tất cả COD</option>
                {Object.entries(codLabels).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm text-slate-200">Trạng thái vận đơn
              <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={fieldStyle}>
                <option value="">Tất cả</option>
                {Object.entries(statusLabels).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>
      {feedback.text && (
        <p role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={feedback.tone === 'error' ? 'text-sm text-red-300' : 'text-sm text-emerald-300'}>{feedback.text}</p>
      )}
      {loading ? <p role="status" className="text-slate-300">Đang tải vận đơn…</p> : (
        <>
          {!result.rows.length && <p className="rounded-xl border border-slate-800 p-5 text-slate-300">Không có đơn phù hợp.</p>}
          <div className="grid gap-4 lg:grid-cols-2">
            {result.rows.map((row) => (
              <DeliveryCard key={row._id} row={row} ready={tab === 'ready'} isShipper={isShipper} canRemit={canRemit}
                onAction={(action, selectedRow) => { setActionError(''); setSelected({ action, row: selectedRow }); }} />
            ))}
          </div>
          {result.totalPages > 1 && (
            <nav className="flex items-center gap-2 text-slate-200" aria-label="Trang vận đơn">
              <button className={buttonStyle} disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</button>
              <span>Trang {page} / {result.totalPages}</span>
              <button className={buttonStyle} disabled={page >= result.totalPages} onClick={() => setPage(page + 1)}>Sau</button>
            </nav>
          )}
        </>
      )}
      {selected && <ActionForm action={selected.action} row={selected.row} shippers={result.shippers} busy={busy} error={actionError}
        onClose={() => setSelected(null)} onSave={save} />}
    </section>
  );
}
