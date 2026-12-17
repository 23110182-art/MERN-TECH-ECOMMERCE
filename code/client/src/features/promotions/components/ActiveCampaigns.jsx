import { useEffect, useState } from 'react';
import { promotionService } from '../services/promotionService.js';

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const dateTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });

export default function ActiveCampaigns() {
  const [campaigns, setCampaigns] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    promotionService.campaigns(controller.signal).then((result) => {
      if (!controller.signal.aborted) setCampaigns(result);
    }).catch(() => {
      // The checkout still calculates and validates eligible discounts independently.
    });
    return () => controller.abort();
  }, []);

  if (!campaigns.length) return null;
  return (
    <section className="my-10" aria-labelledby="online-campaign-title">
      <h2 id="online-campaign-title" className="mb-4 text-2xl font-bold text-slate-900">Ưu đãi đang áp dụng online</h2>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {campaigns.map((campaign) => (
          <li key={campaign._id} className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-semibold text-slate-900">{campaign.name}</h3>
            <p className="mt-1 text-xl font-bold text-amber-900">
              Giảm {campaign.discountType === 'PERCENT' ? `${campaign.discountValue}%` : currency.format(campaign.discountValue)}
              {campaign.discountType === 'PERCENT' && campaign.maxDiscountAmount &&
                <span className="text-sm font-medium"> · Tối đa {currency.format(campaign.maxDiscountAmount)}</span>}
            </p>
            <div className="mt-2 space-y-1 text-sm text-slate-700">
              {campaign.minOrderAmount > 0 && <p>Đơn từ {currency.format(campaign.minOrderAmount)}</p>}
              {campaign.itemRestricted && <p>Áp dụng cho sản phẩm đủ điều kiện</p>}
              {campaign.branchNames.length > 0 && <p>Áp dụng tại {campaign.branchNames.join(', ')}</p>}
              <p>Kết thúc lúc {dateTime.format(new Date(campaign.endsAt))}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
