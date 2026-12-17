import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Store
} from 'lucide-react';
import { hqService } from '../../features/hq/services/hqService.js';

const formatVnd = (amount) => `${Number(amount || 0).toLocaleString('vi-VN')} ₫`;
const formatUpdatedAt = (value) => value
  ? new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
  : 'Chưa có dữ liệu';

const QUEUE_CONFIG = {
  ACTION_REQUIRED: { label: 'Chờ HQ xử lý', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  NORMAL: { label: 'Theo dõi HQ', className: 'border-slate-700 bg-slate-800 text-slate-300' }
};

export const HqCommandCenterPage = () => {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [queueLoading, setQueueLoading] = useState('');

  const fetchCommandCenter = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      setData(await hqService.getCommandCenter());
    } catch (err) {
      setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải dữ liệu Trung tâm Điều hành HQ.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadQueuePage = async (category, page) => {
    setQueueLoading(category);
    setErrorMsg('');
    try {
      const response = await hqService.getCommandCenter({ category, page });
      const nextQueue = response?.queues?.[0];
      if (nextQueue) {
        setData((current) => ({
          ...current,
          ...response,
          queues: (current?.queues || []).map((queue) => queue.category === category ? nextQueue : queue)
        }));
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải trang hàng đợi.');
    } finally {
      setQueueLoading('');
    }
  };

  useEffect(() => {
    let ignore = false;
    hqService.getCommandCenter()
      .then((result) => {
        if (!ignore) setData(result);
      })
      .catch((err) => {
        if (!ignore) {
          setErrorMsg(err.response?.data?.message || err.message || 'Không thể tải dữ liệu Trung tâm Điều hành HQ.');
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => { ignore = true; };
  }, []);

  const summary = data?.summary || {};
  const queues = data?.queues || [];
  const branchSnapshot = data?.branchSnapshot || [];
  const stats = [
    { label: 'Tổng việc chờ HQ', value: summary.pendingHqActions ?? 0, note: 'Tất cả nhóm công việc', icon: ShieldCheck, color: 'text-amber-300' },
    { label: 'Yêu cầu cấp hàng', value: summary.pendingTransferRequests ?? 0, note: 'Chờ HQ duyệt từ kho tổng', icon: Store, color: 'text-cyan-300' },
    { label: 'Phê duyệt điều hành', value: summary.pendingExecutiveApprovals ?? 0, note: 'Yêu cầu cấp EXECUTIVE', icon: BellRing, color: 'text-violet-300' },
    { label: 'Đối soát cần xử lý', value: (summary.pendingClearing ?? 0) + (summary.unresolvedSettlementDiscrepancies ?? 0), note: 'Chờ thanh toán hoặc xử lý chênh lệch', icon: RefreshCw, color: 'text-emerald-300' }
  ];

  return (
    <div className="space-y-6 font-sans text-slate-100">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300">
            <BellRing className="h-4 w-4" />
            <span>Điều hành và quyết định cấp HQ</span>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Trung Tâm Điều Hành HQ</h1>
          <p className="mt-1 max-w-3xl text-xs text-slate-400">
            Tổng hợp các đầu việc đang chờ trụ sở xử lý: duyệt yêu cầu cấp hàng, phê duyệt chi tiêu và đối soát toàn chuỗi.
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Cập nhật lần cuối: {formatUpdatedAt(data?.generatedAt)}</p>
        </div>
        <button
          type="button"
          onClick={fetchCommandCenter}
          disabled={loading}
          className="flex w-fit cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Đang cập nhật...' : 'Cập nhật dữ liệu'}
        </button>
      </header>

      {errorMsg && <div className="rounded-xl border border-rose-500/40 bg-rose-950/60 p-3.5 text-xs text-rose-200">{errorMsg}</div>}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, note, icon: Icon, color }) => (
          <div key={label} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase text-slate-400">{label}</span>
              <Icon className={`h-4 w-4 ${color}`} />
            </div>
            <div className="mt-2 text-2xl font-black text-white">{value}</div>
            <div className="mt-1 text-[11px] text-slate-500">{note}</div>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Hàng đợi HQ</h2>
            <p className="mt-1 text-xs text-slate-400">Chỉ hiển thị yêu cầu đang chờ quyết định hoặc hành động từ trụ sở.</p>
          </div>
          <span className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-300">{queues.reduce((sum, queue) => sum + queue.count, 0)} việc</span>
        </div>

        {loading && !data ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">Đang tổng hợp hàng đợi HQ...</div>
        ) : queues.length === 0 ? (
          <div className="space-y-2 rounded-2xl border border-emerald-500/30 bg-slate-900 p-8 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
            <div className="text-sm font-bold text-emerald-300">Không có yêu cầu nào đang chờ HQ</div>
            <p className="text-xs text-slate-400">Khi có yêu cầu cần quyết định hoặc đối soát, chúng sẽ xuất hiện tại đây.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {queues.map((queue) => {
              const severity = QUEUE_CONFIG[queue.severity] || QUEUE_CONFIG.NORMAL;
              return (
                <article key={queue.id} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                    <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${severity.className}`}>{severity.label}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{queue.category}</span>
                    </div>
                    <h3 className="text-sm font-bold text-white">{queue.title}</h3>
                    <p className="max-w-2xl text-xs leading-5 text-slate-400">{queue.description}</p>
                    </div>
                    <span className="text-2xl font-black text-white">{queue.count}</span>
                  </div>
                  <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/60">
                    {(queue.items || []).map((item) => (
                      <div key={item.id} className="flex flex-col justify-between gap-3 p-3 md:flex-row md:items-center">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-mono text-xs font-bold text-cyan-300">{item.reference}</span>
                            <span className="text-[11px] text-slate-400">{item.branch} ({item.branchCode})</span>
                            <span className="text-[10px] text-slate-500">Chờ {item.ageHours} giờ</span>
                          </div>
                          <div className="text-xs font-semibold text-slate-200">{item.summary}{item.amount > 0 ? ` · ${formatVnd(item.amount)}` : ''}</div>
                          <p className="line-clamp-2 text-[11px] text-slate-500">{item.reason}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate(item.actionPath)}
                          className="flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-blue-500"
                        >
                          Mở phiếu<ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    {!queue.items?.length && <div className="p-3 text-xs text-slate-500">Không tải được chi tiết phiếu. Vui lòng mở danh sách nghiệp vụ để xem.</div>}
                  </div>
                  {queue.count > queue.pageSize && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-slate-500">Trang {queue.page} / {queue.totalPages} · {queue.count} phiếu · cũ nhất trước</span>
                      <div className="flex gap-2">
                        <button type="button" disabled={queue.page <= 1 || queueLoading === queue.category} onClick={() => loadQueuePage(queue.category, queue.page - 1)} className="rounded-lg border border-slate-700 px-2.5 py-1 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-40">Trước</button>
                        <button type="button" disabled={queue.page >= queue.totalPages || queueLoading === queue.category} onClick={() => loadQueuePage(queue.category, queue.page + 1)} className="rounded-lg border border-slate-700 px-2.5 py-1 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-40">Tiếp</button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2"><Store className="h-4 w-4 text-cyan-400" /><h2 className="text-sm font-bold text-white">Tổng quan doanh thu chi nhánh</h2></div>
          <span className="text-[11px] text-slate-500">Doanh thu tháng so với chỉ tiêu · Hôm nay {formatVnd(summary.todayRevenue)} ({summary.todayOrdersCount ?? 0} đơn)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead><tr className="border-b border-slate-800 bg-slate-950 text-[11px] font-bold uppercase text-slate-400">
              <th className="px-4 py-2.5">Chi nhánh</th><th className="px-4 py-2.5">Khu vực</th><th className="px-4 py-2.5 text-right">Doanh thu tháng</th><th className="px-4 py-2.5 text-right">Chỉ tiêu</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-800/60">
              {branchSnapshot.map((branch) => (
                <tr key={branch._id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5"><div className="font-bold text-white">{branch.name}</div><div className="font-mono text-[10px] text-cyan-400">{branch.branchCode}{branch.isHeadquarter ? ' • HQ' : ''}</div></td>
                  <td className="px-4 py-2.5">{branch.region || 'Khác'}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-400">{formatVnd(branch.mtdRevenue)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{branch.monthlyRevenueTarget > 0 ? <>{formatVnd(branch.monthlyRevenueTarget)} <span className="ml-1 text-slate-400">({branch.mtdProgressPct}%)</span></> : <span className="text-slate-500">Chưa đặt</span>}</td>
                </tr>
              ))}
              {!branchSnapshot.length && <tr><td colSpan="4" className="px-4 py-8 text-center text-slate-500">Chưa có dữ liệu chi nhánh.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default HqCommandCenterPage;
