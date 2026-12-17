import { useEffect, useState } from 'react';
import { branchService } from '../../branches/services/branchService.js';
import { categoryService } from '../../categories/services/categoryService.js';
import { productService } from '../../products/services/productService.js';
import { promotionService } from '../services/promotionService.js';

const inputClass = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100';
const hcmDateInput = (value) => new Date(new Date(value).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);
const nullableNumber = (value) => value === '' ? null : Number(value);

const textFields = [
  { name: 'discountValue', label: 'Mức giảm', min: 1, required: true },
  { name: 'maxDiscountAmount', label: 'Mức giảm tối đa (₫)', min: 1 },
  { name: 'minOrderAmount', label: 'Giá trị đơn tối thiểu (₫)', min: 0 },
  { name: 'maxUses', label: 'Tổng lượt tối đa', min: 1 },
  { name: 'maxUsesPerCustomer', label: 'Lượt tối đa mỗi khách', min: 1 }
];

function formValues(promotion) {
  const now = Date.now();
  return {
    name: promotion?.name || '',
    trigger: promotion?.trigger || 'CODE',
    code: promotion?.code || '',
    status: promotion?.status || 'DRAFT',
    discountType: promotion?.discountType || 'PERCENT',
    discountValue: promotion?.discountValue ?? '',
    maxDiscountAmount: promotion?.maxDiscountAmount ?? '',
    minOrderAmount: promotion?.minOrderAmount ?? '0',
    maxUses: promotion?.maxUses ?? '',
    maxUsesPerCustomer: promotion?.maxUsesPerCustomer ?? '',
    startsAt: hcmDateInput(promotion?.startsAt ?? now),
    endsAt: hcmDateInput(promotion?.endsAt ?? now + 7 * 24 * 60 * 60 * 1000),
    channels: promotion?.channels || ['ONLINE', 'POS'],
    branchIds: promotion?.branchIds || [],
    categoryIds: promotion?.categoryIds || [],
    skuIds: promotion?.skuIds || []
  };
}

function Selection({ label, options, selected, onChange, emptyHint = 'Tất cả nếu không chọn' }) {
  const labels = new Map(options.map(({ id, name }) => [id, name]));
  for (const id of selected) {
    if (!labels.has(id)) labels.set(id, id);
  }
  return (
    <fieldset className="min-w-0 rounded-xl border border-slate-800 p-3">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <p className="mb-2 text-xs text-slate-400">{selected.length ? `Đã chọn ${selected.length}` : emptyHint}</p>
      <div className="max-h-36 space-y-2 overflow-auto">
        {[...labels].map(([id, name]) => (
          <label key={id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.includes(id)} onChange={() => onChange(
              selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]
            )} />
            <span>{name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function PromotionEditor({ promotion, onClose, onSaved }) {
  const [form, setForm] = useState(() => formValues(promotion));
  const [catalogs, setCatalogs] = useState({ branches: [], categories: [], error: '' });
  const [skuSearch, setSkuSearch] = useState('');
  const [skuResult, setSkuResult] = useState({ options: [], error: '' });
  const [skuLabelCache, setSkuLabelCache] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([branchService.getAllBranches(), categoryService.getCategories()])
      .then(([branches, categories]) => {
        if (active) setCatalogs({ branches, categories, error: '' });
      })
      .catch(() => {
        if (active) setCatalogs({ branches: [], categories: [], error: 'Chưa tải được chi nhánh và danh mục.' });
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      productService.getProducts({ search: skuSearch.trim() || undefined, limit: 20 })
        .then(({ products, error: loadError }) => {
          if (!active) return;
          const options = products.flatMap((product) => product.skus.map((sku) => ({
            id: sku._id,
            name: `${product.name} · ${sku.sku}`
          }))).filter((sku) => /^[a-f0-9]{24}$/i.test(sku.id));
          setSkuResult({ options, error: loadError ? 'Chưa tải được SKU.' : '' });
          if (options.length > 0) {
            setSkuLabelCache((prev) => {
              const next = { ...prev };
              for (const opt of options) next[opt.id] = opt.name;
              return next;
            });
          }
        })
        .catch(() => {
          if (active) setSkuResult({ options: [], error: 'Chưa tải được SKU.' });
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [skuSearch]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const canEdit = !promotion?.ownerCustomerId;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    setError('');
    try {
      const saved = await promotionService.save({
        ...form,
        code: form.trigger === 'CODE' ? form.code.trim().toUpperCase() : undefined,
        startsAt: new Date(`${form.startsAt}:00+07:00`).toISOString(),
        endsAt: new Date(`${form.endsAt}:00+07:00`).toISOString(),
        discountValue: Number(form.discountValue),
        minOrderAmount: Number(form.minOrderAmount),
        maxDiscountAmount: form.discountType === 'FIXED' ? null : nullableNumber(form.maxDiscountAmount),
        maxUses: nullableNumber(form.maxUses),
        maxUsesPerCustomer: nullableNumber(form.maxUsesPerCustomer)
      }, promotion?._id);
      onSaved(saved);
    } catch (requestError) {
      setError(requestError.message || 'Không lưu được ưu đãi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{promotion ? 'Chỉnh sửa ưu đãi' : 'Tạo ưu đãi'}</h2>
        <button type="button" className="rounded-lg border border-slate-700 px-3 py-2 text-sm" disabled={saving} onClick={onClose}>Đóng</button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-sm md:col-span-2">
          <span>Tên hiển thị</span>
          <input className={inputClass} value={form.name} required maxLength={100} onChange={(event) => set('name', event.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span>Trạng thái</span>
          <select className={inputClass} value={form.status} onChange={(event) => set('status', event.target.value)}>
            <option value="DRAFT">Bản nháp</option>
            <option value="ACTIVE">Bật theo lịch</option>
            <option value="PAUSED">Tạm dừng</option>
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span>Cách áp dụng</span>
          <select className={inputClass} value={form.trigger} disabled={Boolean(promotion)} onChange={(event) => set('trigger', event.target.value)}>
            <option value="CODE">Nhập mã</option>
            <option value="AUTOMATIC">Tự động</option>
          </select>
        </label>
        {form.trigger === 'CODE' && (
          <label className="space-y-1 text-sm">
            <span>Mã giảm giá</span>
            <input className={inputClass} required disabled={Boolean(promotion)} value={form.code} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{1,39}"
              onChange={(event) => set('code', event.target.value.toUpperCase())} />
          </label>
        )}
        <label className="space-y-1 text-sm">
          <span>Loại giảm</span>
          <select className={inputClass} value={form.discountType} onChange={(event) => set('discountType', event.target.value)}>
            <option value="PERCENT">Phần trăm</option>
            <option value="FIXED">Số tiền cố định</option>
          </select>
        </label>
        {textFields
          .filter(({ name }) => !(name === 'maxDiscountAmount' && form.discountType === 'FIXED'))
          .map(({ name, label, min, required }) => (
          <label key={name} className="space-y-1 text-sm">
            <span>{label}{name === 'discountValue' && (form.discountType === 'PERCENT' ? ' (%)' : ' (₫)')}</span>
            <input className={inputClass} type="number" step="1" min={min}
              max={name === 'discountValue' && form.discountType === 'PERCENT' ? 100 : undefined}
              required={required} value={form[name]} onChange={(event) => set(name, event.target.value)} />
          </label>
        ))}
        <label className="space-y-1 text-sm">
          <span>Bắt đầu (giờ Việt Nam)</span>
          <input className={inputClass} type="datetime-local" value={form.startsAt} required onChange={(event) => set('startsAt', event.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span>Kết thúc (giờ Việt Nam)</span>
          <input className={inputClass} type="datetime-local" value={form.endsAt} required onChange={(event) => set('endsAt', event.target.value)} />
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Selection label="Kênh bán" selected={form.channels} onChange={(value) => set('channels', value)} emptyHint="Chọn ít nhất một kênh"
          options={[{ id: 'ONLINE', name: 'Website' }, { id: 'POS', name: 'Tại quầy' }]} />
        <Selection label="Chi nhánh" options={catalogs.branches.map((branch) => ({ id: branch._id, name: branch.name }))}
          selected={form.branchIds} onChange={(value) => set('branchIds', value)} />
        <Selection label="Danh mục" options={catalogs.categories.map((category) => ({ id: category._id, name: category.name }))}
          selected={form.categoryIds} onChange={(value) => set('categoryIds', value)} />
      </div>
      <div className="space-y-2">
        <label className="block space-y-1 text-sm">
          <span>Tìm SKU theo tên sản phẩm</span>
          <input className={inputClass} value={skuSearch} placeholder="Điện thoại, laptop…" onChange={(event) => setSkuSearch(event.target.value)} />
        </label>
        <Selection
          label="Biến thể được giảm"
          options={[
            ...skuResult.options,
            ...form.skuIds
              .filter((id) => !skuResult.options.some((o) => o.id === id) && skuLabelCache[id])
              .map((id) => ({ id, name: skuLabelCache[id] }))
          ]}
          selected={form.skuIds}
          onChange={(value) => set('skuIds', value)}
        />
        {form.skuIds.length > 0 && form.categoryIds.length > 0 &&
          <p className="text-xs text-slate-400">Biến thể phải thuộc danh mục đã chọn để hưởng ưu đãi.</p>}
      </div>
      {(error || catalogs.error || skuResult.error) && <p role="alert" className="text-sm text-rose-300">{error || catalogs.error || skuResult.error}</p>}
      <button className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" type="submit" disabled={saving || !canEdit}>
        {saving ? 'Đang lưu…' : 'Lưu ưu đãi'}
      </button>
    </form>
  );
}
