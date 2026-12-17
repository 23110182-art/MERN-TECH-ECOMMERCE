import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  X,
  TrendingUp,
  ShoppingBag,
  Coins,
  Wrench,
  Star,
  ExternalLink,
  ShieldAlert
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { analyticsService } from '../services/analyticsService.js';

const formatVND = (val) => `${Number(val || 0).toLocaleString('vi-VN')} ₫`;

export const StaffDetailDrawer = ({
  staffRow,
  range,
  startDate,
  endDate,
  onClose
}) => {
  const [detailTab, setDetailTab] = useState('TREND');
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!staffRow?.staffId) return;
    let active = true;
    setLoading(true);
    setError('');
    analyticsService
      .getBranchStaffDetail(staffRow.staffId, { range, startDate, endDate })
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) {
          setError(
            err?.response?.data?.error?.message ||
              err?.response?.data?.message ||
              err?.message ||
              'Không thể tải chi tiết nhân viên.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [staffRow?.staffId, range, startDate, endDate]);

  if (!staffRow) return null;

  const tabs = [
    { id: 'TREND', label: 'Xu hướng 6 tháng', icon: TrendingUp },
    { id: 'ORDERS', label: `Đơn hàng (${detail?.orders?.length || 0})`, icon: ShoppingBag },
    { id: 'SHIFTS', label: `Ca trực (${detail?.shifts?.length || 0})`, icon: Coins },
    { id: 'WARRANTY', label: `Bảo hành (${detail?.warranties?.length || 0})`, icon: Wrench },
    {
      id: 'REVIEWS',
      label: `Đánh giá & Duyệt (${(detail?.reviews?.length || 0) + (detail?.approvals?.length || 0)})`,
      icon: Star
    }
  ];

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-3xl bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-black text-white">{staffRow.fullName}</h3>
              <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-cyan-300">
                {staffRow.role}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {staffRow.email} • {staffRow.phone} • Doanh số kỳ lọc:{' '}
              <span className="text-emerald-400 font-mono font-bold">{formatVND(staffRow.netRevenue)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 py-2.5 border-b border-slate-800 flex flex-wrap gap-1.5 bg-slate-950/40">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetailTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  detailTab === t.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-800/80 text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {loading ? (
            <div className="py-12 text-center text-slate-400">Đang tải hồ sơ hiệu suất nhân sự...</div>
          ) : error ? (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300">{error}</div>
          ) : detailTab === 'TREND' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Doanh số tháng trước</div>
                  <div className="text-base font-mono font-black text-cyan-300 mt-1">
                    {formatVND(detail?.kpiBenchmark?.lastMonthRevenue)}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Trung bình 3 tháng trước</div>
                  <div className="text-base font-mono font-black text-blue-300 mt-1">
                    {formatVND(detail?.kpiBenchmark?.avg3MonthsRevenue)}
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Gợi ý KPI (+10% tăng trưởng)</div>
                  <div className="text-base font-mono font-black text-emerald-400 mt-1">
                    {formatVND(detail?.kpiBenchmark?.suggested10Pct)}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
                <h4 className="font-bold text-white">Biểu đồ tăng trưởng doanh số 6 tháng gần nhất</h4>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={detail?.history6Months || []} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="staffGrowthGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#06b6d4" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.4} vertical={false} />
                      <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                      <YAxis
                        stroke="#94a3b8"
                        fontSize={11}
                        tickFormatter={(v) => `${Math.round(v / 1000000)}tr`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '0.75rem',
                          fontSize: '11px',
                          color: '#f8fafc'
                        }}
                        formatter={(val) => [formatVND(val), 'Doanh số thuần']}
                      />
                      <Area
                        type="monotone"
                        dataKey="netRevenue"
                        stroke="#06b6d4"
                        strokeWidth={2}
                        fill="url(#staffGrowthGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                  {(detail?.history6Months || []).map((m) => (
                    <div key={m.monthKey} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-300">{m.label}</span>
                        {m.growthPct !== null && (
                          <span
                            className={`font-mono font-bold ${
                              m.growthPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {m.growthPct >= 0 ? '+' : ''}
                            {m.growthPct}%
                          </span>
                        )}
                      </div>
                      <div className="font-mono font-bold text-white mt-0.5">{formatVND(m.netRevenue)}</div>
                      <div className="text-[10px] text-slate-500">{m.ordersCount} đơn hoàn tất</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : detailTab === 'ORDERS' ? (
            <div className="space-y-2">
              {(detail?.orders || []).length === 0 ? (
                <div className="py-10 text-center text-slate-500">Chưa có đơn hàng nào trong khoảng thời gian này.</div>
              ) : (
                detail.orders.map((ord) => (
                  <div
                    key={ord._id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-blue-400">{ord.orderCode}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                          {ord.orderStatus}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400">
                          {ord.paymentMethod}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {ord.customerInfo?.fullName || 'Khách lẻ'} •{' '}
                        {new Date(ord.createdAt).toLocaleString('vi-VN')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono font-bold text-emerald-400">
                        {formatVND(Math.max(0, (ord.totalAmount || 0) - (ord.refundedAmount || 0)))}
                      </span>
                      <Link
                        to={`/portal/branch/orders?search=${encodeURIComponent(ord.orderCode)}`}
                        className="px-2 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 inline-flex items-center gap-1 text-[11px]"
                      >
                        <span>Mở ĐH</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : detailTab === 'SHIFTS' ? (
            <div className="space-y-2">
              {(detail?.shifts || []).length === 0 ? (
                <div className="py-10 text-center text-slate-500">Chưa có ca trực nào trong khoảng thời gian này.</div>
              ) : (
                detail.shifts.map((sh) => {
                  const disc = Number(sh.discrepancy) || 0;
                  return (
                    <div
                      key={sh._id}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-blue-400">{sh.shiftCode}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                            {sh.status}
                          </span>
                          {sh.status === 'CLOSED' && disc !== 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] font-bold">
                              Lệch: {disc > 0 ? '+' : ''}
                              {formatVND(disc)} ({sh.discrepancyResolution?.status === 'RESOLVED' ? 'Đã xử lý' : 'Chờ xử lý'})
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Mở: {new Date(sh.openedAt).toLocaleString('vi-VN')}
                          {sh.closedAt ? ` • Đóng: ${new Date(sh.closedAt).toLocaleString('vi-VN')}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <div className="text-[10px] text-slate-400">Thu tiền mặt</div>
                          <div className="font-mono font-bold text-emerald-400">{formatVND(sh.cashSales)}</div>
                        </div>
                        <Link
                          to={`/portal/shifts?search=${encodeURIComponent(sh.shiftCode)}`}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 text-[11px]"
                        >
                          <span>Két ca</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : detailTab === 'WARRANTY' ? (
            <div className="space-y-2">
              {(detail?.warranties || []).length === 0 ? (
                <div className="py-10 text-center text-slate-500">Chưa tiếp nhận phiếu bảo hành nào trong kỳ này.</div>
              ) : (
                detail.warranties.map((wt) => (
                  <div key={wt._id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-cyan-300">{wt.ticketCode}</span>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">{wt.status}</span>
                        <Link
                          to={`/portal/warranty-reception?search=${encodeURIComponent(wt.ticketCode)}`}
                          className="px-2 py-0.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-300 inline-flex items-center gap-1 text-[10px] font-semibold"
                        >
                          <span>Mở BH</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </Link>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-300">
                      S/N: <span className="font-mono">{wt.serialNumber}</span> • Khách: {wt.customerInfo?.fullName}
                    </div>
                    <div className="text-[11px] text-slate-400">{wt.issueDescription}</div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h4 className="font-bold text-amber-300 mb-2 flex items-center gap-1.5">
                  <Star className="w-4 h-4" />
                  Đánh giá từ khách hàng ({detail?.reviews?.length || 0})
                </h4>
                {(detail?.reviews || []).length === 0 ? (
                  <p className="text-slate-500">Chưa có đánh giá nào trong khoảng thời gian này.</p>
                ) : (
                  <div className="space-y-2">
                    {detail.reviews.map((rv) => (
                      <div key={rv._id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-amber-300">{rv.rating} ★</span>
                          <span className="text-[10px] text-slate-500">
                            {new Date(rv.createdAt).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        <p className="text-slate-300">{rv.comment || 'Khách hàng không để lại bình luận.'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-bold text-cyan-300 mb-2 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  Yêu cầu phê duyệt đặc quyền đã gửi ({detail?.approvals?.length || 0})
                </h4>
                {(detail?.approvals || []).length === 0 ? (
                  <p className="text-slate-500">Không phát sinh yêu cầu phê duyệt đặc quyền trong kỳ này.</p>
                ) : (
                  <div className="space-y-2">
                    {detail.approvals.map((ap) => (
                      <div
                        key={ap._id}
                        className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-blue-400">{ap.requestCode}</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                              {ap.type}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-amber-300">
                              {ap.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">{ap.reason}</p>
                        </div>
                        <span className="font-mono font-bold text-amber-300 shrink-0">
                          {formatVND(ap.estimatedAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StaffDetailDrawer;
