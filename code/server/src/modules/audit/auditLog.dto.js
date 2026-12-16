import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_SEVERITY } from './auditLog.model.js';

const dateOnly = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có định dạng YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Ngày không hợp lệ');

export const getAuditLogsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  action: z.enum(Object.values(AUDIT_ACTIONS)).optional(),
  severity: z.enum(Object.values(AUDIT_SEVERITY)).optional(),
  branchId: z.string().trim().regex(/^[a-f\d]{24}$/i).optional(),
  userId: z.string().trim().regex(/^[a-f\d]{24}$/i).optional(),
  targetModel: z.string().trim().optional(),
  search: z.string().trim().max(100).optional(),
  startDate: dateOnly.optional(),
  endDate: dateOnly.optional()
}).superRefine((query, ctx) => {
  if (query.startDate && query.endDate && query.startDate > query.endDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu' });
  }
});
