import { z } from 'zod';
import { SHIFT_TYPES, SWAP_MODES } from './workSchedule.model.js';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const assignShiftSchema = z.object({
  branchId: z.string().regex(objectIdRegex).optional(),
  staffId: z.string().regex(objectIdRegex, 'staffId không hợp lệ'),
  dateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày làm việc phải theo định dạng YYYY-MM-DD'),
  shiftType: z.enum(Object.values(SHIFT_TYPES)),
  customStartTime: z.string().regex(timeRegex, 'Giờ bắt đầu phải theo định dạng HH:mm').optional().nullable(),
  customEndTime: z.string().regex(timeRegex, 'Giờ kết thúc phải theo định dạng HH:mm').optional().nullable()
});

export const swapRequestSchema = z.object({
  mode: z.enum(Object.values(SWAP_MODES)).optional(),
  requestedNote: z.string().trim().min(2, 'Vui lòng nhập lý do xin đổi ca / đi muộn').max(300),
  targetStaffId: z.string().regex(objectIdRegex).optional().nullable(),
  targetScheduleId: z.string().regex(objectIdRegex).optional().nullable(),
  desiredDateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  desiredShiftType: z.enum(Object.values(SHIFT_TYPES)).optional().nullable(),
  desiredCustomStartTime: z.string().regex(timeRegex, 'Giờ bắt đầu phải theo định dạng HH:mm').optional().nullable(),
  desiredCustomEndTime: z.string().regex(timeRegex, 'Giờ kết thúc phải theo định dạng HH:mm').optional().nullable()
});

export const reviewSwapSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewNote: z.string().trim().max(300).optional().default('')
});

export const markAbsentSchema = z.object({
  reason: z.string().trim().max(300).optional().default('')
});
