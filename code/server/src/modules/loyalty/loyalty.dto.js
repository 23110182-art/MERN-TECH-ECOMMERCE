import { z } from 'zod';

const vnd = z.number().int().min(0).max(1000000000);
const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Mã phần thưởng không hợp lệ.');

export const loyaltyProgramSchema = z.object({
  enabled: z.boolean(),
  spendPerPoint: vnd.min(1),
  minOrderAmount: vnd
}).strict();

export const loyaltyRewardSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  pointsCost: z.number().int().min(1).max(100000000),
  discountAmount: vnd.min(1),
  minOrderAmount: vnd,
  validityDays: z.number().int().min(1).max(365),
  enabled: z.boolean()
}).strict();

export const loyaltyRedemptionSchema = z.object({
  rewardId: objectId,
  requestId: z.string().uuid()
}).strict();

export const loyaltyRewardParamsSchema = z.object({ id: objectId });

export const loyaltyWalletQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12)
});

export const loyaltyAccountsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  negativeOnly: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const loyaltyAdjustPointsSchema = z.object({
  points: z.number().int().refine((v) => v !== 0, 'Số điểm điều chỉnh phải khác 0.').refine((v) => Math.abs(v) <= 10000000, 'Số điểm điều chỉnh vượt giới hạn.'),
  reason: z.string().trim().min(3, 'Nhập lý do điều chỉnh tối thiểu 3 ký tự.').max(300)
}).strict();
