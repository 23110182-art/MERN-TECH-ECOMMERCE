import { z } from 'zod';
import { EXPENSE_CATEGORIES } from './branchExpense.model.js';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const expenseItemSchema = z.object({
  category: z.enum(Object.values(EXPENSE_CATEGORIES).filter((value) => value !== EXPENSE_CATEGORIES.MIXED), {
    required_error: 'Danh mục chi phí không hợp lệ'
  }),
  amount: z.number({ required_error: 'Số tiền chi phí là bắt buộc' }).min(1000, 'Mỗi khoản chi tối thiểu 1.000 ₫'),
  description: z.string({ required_error: 'Mô tả chi phí là bắt buộc' }).trim().min(2, 'Mô tả tối thiểu 2 ký tự').max(400)
}).strict();

const commonExpenseFields = {
  branchId: z.string({ required_error: 'Chi nhánh là bắt buộc' }).trim().regex(objectIdRegex, 'branchId không hợp lệ'),
  monthKey: z.string({ required_error: 'Tháng hạch toán (YYYY-MM) là bắt buộc' }).trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Định dạng tháng phải là YYYY-MM')
};

const multiItemExpenseSchema = z.object({
  ...commonExpenseFields,
  items: z.array(expenseItemSchema).min(1, 'Phiếu phải có ít nhất một khoản chi').max(30, 'Mỗi phiếu tối đa 30 khoản chi')
}).strict();

const legacyExpenseSchema = z.object({
  ...commonExpenseFields,
  category: expenseItemSchema.shape.category,
  amount: expenseItemSchema.shape.amount,
  description: expenseItemSchema.shape.description
}).strict();

export const createExpenseSchema = z.union([multiItemExpenseSchema, legacyExpenseSchema]).transform((dto) => ({
  ...dto,
  items: dto.items || [{ category: dto.category, amount: dto.amount, description: dto.description }]
}));
