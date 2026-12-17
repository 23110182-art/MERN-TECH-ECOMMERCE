import { z } from 'zod';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const settlePaymentSchema = z.object({
  bankTransferRef: z.string().trim().optional().default(''),
  notes: z.string().trim().optional().default('')
});

export const batchSettleSchema = z.object({
  ids: z.array(z.string().regex(objectIdRegex, 'Mã phiếu không hợp lệ')).min(1, 'Vui lòng chọn ít nhất 1 phiếu'),
  bankTransferRef: z.string().trim().min(2, 'Vui lòng nhập mã giao dịch ngân hàng').max(100),
  notes: z.string().trim().max(300).optional().default('')
});

export const reportDiscrepancySchema = z.object({
  note: z.string().trim().min(5, 'Vui lòng mô tả sai lệch tối thiểu 5 ký tự').max(300)
});

export const resolveDiscrepancySchema = z.object({
  resolutionNote: z.string().trim().min(3, 'Vui lòng nhập ghi chú xử lý tối thiểu 3 ký tự').max(300)
});
