import { useId, useState } from 'react';

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

export default function PromotionField({ couponCode, setCouponCode, quote, loading, error, checkoutDisabled = false, dark = false }) {
  const labelId = useId();
  const [draft, setDraft] = useState({ value: '', basedOn: '' });
  const value = draft.basedOn === couponCode ? draft.value : couponCode;
  const candidate = value.trim().toUpperCase();

  const apply = () => {
    if (!checkoutDisabled && !loading && candidate) setCouponCode(candidate);
  };

  return (
    <div className={`space-y-2 rounded-xl border p-3 ${dark ? 'border-slate-700 bg-slate-900 text-slate-100' : 'border-slate-200 bg-white text-slate-800'}`}>
      <label htmlFor={labelId} className="block text-sm font-semibold">Mã giảm giá</label>
      <div className="flex flex-wrap gap-2">
        <input
          id={labelId}
          value={value}
          onChange={(event) => setDraft({ value: event.target.value, basedOn: couponCode })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              apply();
            }
          }}
          maxLength={40}
          autoComplete="off"
          placeholder="Nhập mã"
          className={`min-w-28 flex-1 rounded-lg border px-3 py-2 text-sm ${dark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'}`}
        />
        <button type="button" className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
          disabled={!candidate || loading || checkoutDisabled} onClick={apply}>
          Áp dụng
        </button>
        {couponCode && (
          <button type="button" className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" onClick={() => {
            setCouponCode('');
            setDraft({ value: '', basedOn: '' });
          }}>
            Bỏ mã
          </button>
        )}
      </div>
      <div aria-live="polite" className="text-sm">
        {loading && <p className={dark ? 'text-slate-300' : 'text-slate-600'}>Đang kiểm tra ưu đãi…</p>}
        {error && <p className={dark ? 'text-rose-300' : 'text-rose-700'}>{error}</p>}
        {quote?.applied && <p className={dark ? 'text-emerald-300' : 'text-emerald-700'}>{quote.applied.name} · Giảm {currency.format(quote.discountAmount)}</p>}
        {quote?.couponMessage && <p className={dark ? 'text-slate-300' : 'text-slate-600'}>{quote.couponMessage}</p>}
      </div>
    </div>
  );
}
