import { z } from 'zod';
import { PROMOTION_CHANNELS, PROMOTION_DISCOUNT_TYPES, PROMOTION_STATUSES, PROMOTION_TRIGGERS } from './promotion.model.js';

export const promotionIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Mã định danh không hợp lệ.').toLowerCase();
export const couponCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/, 'Mã phải có 2–40 ký tự chữ, số, dấu gạch ngang hoặc gạch dưới.');
const moneySchema = z.number().int().max(1_000_000_000);
const ids = z.array(promotionIdSchema).max(250).default([]).transform((value) => [...new Set(value)]);

export const promotionInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: couponCodeSchema.optional(),
  trigger: z.enum(PROMOTION_TRIGGERS),
  status: z.enum(PROMOTION_STATUSES).default('DRAFT'),
  discountType: z.enum(PROMOTION_DISCOUNT_TYPES),
  discountValue: moneySchema.positive(),
  maxDiscountAmount: moneySchema.positive().nullable().default(null),
  minOrderAmount: moneySchema.nonnegative().default(0),
  maxUses: z.number().int().positive().max(1_000_000).nullable().default(null),
  maxUsesPerCustomer: z.number().int().positive().max(1_000_000).nullable().default(null),
  startsAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  endsAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  channels: z.array(z.enum(PROMOTION_CHANNELS)).min(1).max(2).default(PROMOTION_CHANNELS).transform((value) => [...new Set(value)]),
  branchIds: ids,
  categoryIds: ids,
  skuIds: ids
}).strict().superRefine((value, ctx) => {
  const issue = (path, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if (value.trigger === 'CODE' && !value.code) issue('code', 'Nhập mã giảm giá.');
  if (value.trigger === 'AUTOMATIC' && value.code) issue('code', 'Chương trình tự động không dùng mã.');
  if (value.startsAt >= value.endsAt) issue('endsAt', 'Thời gian kết thúc phải sau thời gian bắt đầu.');
  if (value.discountType === 'PERCENT' && value.discountValue > 100) issue('discountValue', 'Tỷ lệ giảm tối đa là 100%.');
  if (value.maxUses && value.maxUsesPerCustomer > value.maxUses) issue('maxUsesPerCustomer', 'Giới hạn mỗi khách phải nhỏ hơn hoặc bằng tổng lượt.');
});

export const promotionQuoteSchema = z.object({
  branchId: promotionIdSchema,
  channel: z.enum(PROMOTION_CHANNELS).default('ONLINE'),
  couponCode: couponCodeSchema.optional(),
  phone: z.string().trim().max(20).optional(),
  items: z.array(z.object({
    productId: promotionIdSchema,
    productSkuId: promotionIdSchema,
    quantity: z.number().int().min(1).max(10_000)
  }).strict()).min(1).max(100)
}).strict();

export const promotionListSchema = z.object({
  trigger: z.enum(PROMOTION_TRIGGERS).optional(),
  includePrivate: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25)
});
