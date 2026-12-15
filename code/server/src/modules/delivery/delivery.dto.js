import { z } from 'zod';
import { DELIVERY_STATUS, COD_STATUS } from './delivery.model.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Mã định danh không hợp lệ.');
const amount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const reason = z.string().trim().min(3, 'Nhập lý do có ít nhất 3 ký tự.').max(300);

export const deliveryIdSchema = z.object({ id: objectId });
export const deliveryQuerySchema = z.object({
  branchId: objectId.optional(),
  status: z.nativeEnum(DELIVERY_STATUS).optional(),
  codStatus: z.nativeEnum(COD_STATUS).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});
export const deliveryAssignSchema = z.object({
  orderId: objectId,
  shipperId: objectId,
  reason: reason.optional()
}).strict();
export const deliveryFailSchema = z.object({ reason }).strict();
export const deliveryConfirmSchema = z.object({ codCollected: amount, note: reason.optional() }).strict();
export const deliveryReturnSchema = z.object({
  reason,
  condition: z.enum(['INTACT', 'DAMAGED'], {
    errorMap: () => ({ message: 'Chọn tình trạng hàng hoàn hợp lệ (INTACT hoặc DAMAGED).' })
  }),
  serials: z.array(z.string().trim().toUpperCase().min(1).max(100)).max(500).default([])
}).strict();
export const deliveryRemitSchema = z.object({
  amount,
  reference: z.string().trim().toUpperCase().min(3).max(100),
  note: reason.optional()
}).strict();
