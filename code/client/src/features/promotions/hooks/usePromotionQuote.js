import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { promotionService } from '../services/promotionService.js';

const isId = (value) => /^[a-f0-9]{24}$/i.test(String(value));

export function usePromotionQuote({ items = [], branchId, channel = 'ONLINE', phone, enabled = true, initialCouponCode = '', contextKey = '' }) {
  const viewerId = useSelector((state) => state.auth.user?._id || state.auth.user?.id || '');
  const [codes, setCodes] = useState({ [contextKey]: initialCouponCode });
  const couponCode = codes[contextKey] || '';
  const setCouponCode = (code) => setCodes((previous) => ({ ...previous, [contextKey]: code }));
  const [revision, setRevision] = useState(0);
  const refreshQuote = () => setRevision((previous) => previous + 1);
  const [result, setResult] = useState(null);
  const quoteItems = items.map(({ productId, productSkuId, quantity }) => ({ productId, productSkuId, quantity }));
  const canQuote = enabled && isId(branchId) && quoteItems.length > 0 && quoteItems.every((item) =>
    isId(item.productId) && isId(item.productSkuId) && Number.isInteger(item.quantity) && item.quantity > 0
  );
  const request = canQuote ? JSON.stringify({
    items: quoteItems, branchId, channel, phone: phone?.trim() || undefined, couponCode: couponCode || undefined
  }) : '';

  useEffect(() => {
    if (!request) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      promotionService.quote(JSON.parse(request), controller.signal)
        .then((quote) => {
          if (!controller.signal.aborted) setResult({ request, viewerId, revision, quote });
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            setResult({
              request, viewerId, revision,
              error: error.name === 'ApiError' ? error.message : 'Tạm thời chưa kiểm tra được ưu đãi.'
            });
          }
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, viewerId, revision]);

  const current = result?.request === request && result?.viewerId === viewerId && result?.revision === revision ? result : null;
  return {
    couponCode,
    setCouponCode,
    refreshQuote,
    quote: current?.quote ?? null,
    loading: Boolean(request && !current),
    error: current?.error ?? (couponCode && !request ? 'Chọn chi nhánh và sản phẩm trước khi áp mã.' : '')
  };
}
