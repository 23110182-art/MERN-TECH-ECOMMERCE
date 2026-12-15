import { useEffect, useState } from 'react';
import DataTablePagination from '../../components/common/DataTablePagination.jsx';
import PromotionEditor from '../../features/promotions/components/PromotionEditor.jsx';
import { promotionService } from '../../features/promotions/services/promotionService.js';

const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const dateTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const secondaryButton = 'rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-100 hover:bg-slate-800 disabled:opacity-50';
const usageLabels = { RESERVED: 'Đang giữ lượt', COMMITTED: 'Đã sử dụng', RELEASED: 'Đã nhả lượt' };

function statusLabel(promotion) {
  if (promotion.status === 'DRAFT') return 'Bản nháp';
  if (promotion.status === 'PAUSED') return 'Tạm dừng';
  if (Date.now() < new Date(promotion.startsAt).getTime()) return 'Đã lên lịch';
  if (Date.now() >= new Date(promotion.endsAt).getTime()) return 'Đã kết thúc';
  if (promotion.maxUses !== null && promotion.usedCount >= promotion.maxUses) return 'Hết lượt';
  return 'Đang chạy';
}

function Pagination({ page, total, limit, onPageChange }) {
  return <DataTablePagination currentPage={page} totalPages={Math.max(1, Math.ceil(total / limit))}
    totalItems={total} pageSize={limit} onPageChange={onPageChange} />;
}

function PromotionUsage({ promotion, onClose }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const current = result?.page === page ? result : null;
  useEffect(() => {
    let active = true;
    promotionService.usage(promotion._id, page)
      .then((data) => { if (active) setResult({ page, data }); })
      .catch((error) => { if (active) setResult({ page, error: error.message }); });
    return () => { active = false; };
  }, [promotion._id, page]);
  const data = current?.data;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Lượt sử dụng · {promotion.name}</h2>
        <button type="button" className={secondaryButton} onClick={onClose}>Đóng</button>
      </div>
      {!current && <p role="status" className="text-sm text-slate-400">Đang tải lịch sử…</p>}
      {current?.error && <p role="alert" className="text-sm text-rose-300">{current.error}</p>}
      {data && data.redemptions.length === 0 && <p className="text-sm text-slate-400">Chưa có lượt sử dụng.</p>}
      {data && data.redemptions.length > 0 && (
        <>
          <ul className="flex flex-wrap gap-3 text-sm">
            {data.totals.map((total) => <li key={total._id} className="rounded-lg bg-slate-800 p-3">
              {usageLabels[total._id]} · {total.count} lượt · {money.format(total.amount)}
            </li>)}
          </ul>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-slate-400">
                <tr><th className="p-2">Đơn hàng</th><th className="p-2">Chi nhánh</th><th className="p-2">Mức giảm</th>
                  <th className="p-2">Trạng thái</th><th className="p-2">Ghi nhận</th></tr>
              </thead>
              <tbody>
                {data.redemptions.map((item) => (
                  <tr key={item._id} className="border-t border-slate-800">
                    <td className="p-2">{item.orderId?.orderCode || '—'}</td>
                    <td className="p-2">{item.branchId?.name || '—'}</td>
                    <td className="p-2">{money.format(item.amount)}</td>
                    <td className="p-2">{usageLabels[item.status]}</td>
                    <td className="p-2">{dateTime.format(new Date(item.updatedAt))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} total={data.total} limit={data.limit} onPageChange={setPage} />
        </>
      )}
    </section>
  );
}

export default function AdminPromotionsPage() {
  const [trigger, setTrigger] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState(null);
  const [usage, setUsage] = useState(null);
  const [notice, setNotice] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const requestKey = `${trigger}:${page}:${refresh}`;

  const handleDeleteDraft = async (promotion) => {
    if (!window.confirm(`Xóa bản nháp ưu đãi "${promotion.name}"?`)) return;
    setDeleteError('');
    try {
      await promotionService.remove(promotion._id);
      setNotice(`Đã xóa bản nháp ${promotion.name}.`);
      setRefresh((value) => value + 1);
    } catch (err) {
      setDeleteError(err.message || 'Không xóa được bản nháp ưu đãi.');
    }
  };
  const current = result?.requestKey === requestKey ? result : null;

  useEffect(() => {
    let active = true;
    promotionService.list({ page, trigger: trigger || undefined })
      .then((data) => { if (active) setResult({ requestKey, data }); })
      .catch((error) => { if (active) setResult({ requestKey, error: error.message }); });
    return () => { active = false; };
  }, [page, trigger, requestKey]);

  return (
    <main className="space-y-5 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Mã giảm giá và chương trình khuyến mãi</h1>
        <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white" onClick={() => {
          setUsage(null);
          setEditor({});
        }}>Tạo ưu đãi</button>
      </div>
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
      {deleteError && <p role="alert" className="text-sm text-rose-300">{deleteError}</p>}
      {editor && (
        <PromotionEditor
          key={editor.promotion?._id || 'new'}
          promotion={editor.promotion}
          onClose={() => setEditor(null)}
          onSaved={(saved) => {
            setNotice(`Đã lưu ${saved.name}.`);
            setEditor(null);
            setRefresh((value) => value + 1);
          }}
        />
      )}
      {usage && <PromotionUsage key={usage._id} promotion={usage} onClose={() => setUsage(null)} />}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <label className="flex items-center gap-2 text-sm">
            <span>Cách áp dụng</span>
            <select className="rounded-lg border border-slate-700 bg-slate-950 p-2" value={trigger} onChange={(event) => {
              setTrigger(event.target.value);
              setPage(1);
            }}>
              <option value="">Tất cả</option>
              <option value="CODE">Nhập mã</option>
              <option value="AUTOMATIC">Tự động</option>
            </select>
          </label>
          <button type="button" className={secondaryButton} onClick={() => setRefresh((value) => value + 1)}>Tải lại</button>
        </div>
        {!current && <p role="status" className="p-4 text-sm text-slate-400">Đang tải ưu đãi…</p>}
        {current?.error && <p role="alert" className="p-4 text-sm text-rose-300">{current.error}</p>}
        {current?.data && (
          <>
            {current.data.promotions.length === 0 ? <p className="p-4 text-sm text-slate-400">Chưa có ưu đãi.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr><th className="p-3">Ưu đãi</th><th className="p-3">Mức giảm</th><th className="p-3">Hiệu lực (giờ Việt Nam)</th>
                      <th className="p-3">Trạng thái</th><th className="p-3">Đã giữ / dùng</th><th className="p-3">Thao tác</th></tr>
                  </thead>
                  <tbody>
                    {current.data.promotions.map((promotion) => (
                      <tr key={promotion._id} className="border-t border-slate-800">
                        <td className="min-w-44 p-3">
                          <p className="font-medium">{promotion.name}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {promotion.ownerCustomerId ? 'Phiếu đổi điểm' : promotion.code || 'Tự động'} · {promotion.channels.join(' / ')}
                          </p>
                        </td>
                        <td className="p-3">{promotion.discountType === 'PERCENT' ? `${promotion.discountValue}%` : money.format(promotion.discountValue)}</td>
                        <td className="whitespace-nowrap p-3">{dateTime.format(new Date(promotion.startsAt))} – {dateTime.format(new Date(promotion.endsAt))}</td>
                        <td className="whitespace-nowrap p-3">{statusLabel(promotion)}</td>
                        <td className="p-3">{promotion.usedCount} / {promotion.maxUses ?? '∞'}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-2">
                            {!promotion.ownerCustomerId && <button type="button" className={secondaryButton} onClick={() => {
                              setUsage(null);
                              setEditor({ promotion });
                            }}>Sửa</button>}
                            {!promotion.ownerCustomerId && promotion.status === 'DRAFT' && (promotion.usedCount || 0) === 0 && (
                              <button type="button" className="rounded-lg border border-rose-500/40 px-3 py-2 text-sm text-rose-300 hover:bg-rose-950/50"
                                onClick={() => handleDeleteDraft(promotion)}>Xóa nháp</button>
                            )}
                            <button type="button" className={secondaryButton} onClick={() => {
                              setEditor(null);
                              setUsage(promotion);
                            }}>Lịch sử</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={page} total={current.data.total} limit={current.data.limit} onPageChange={setPage} />
          </>
        )}
      </div>
    </main>
  );
}
