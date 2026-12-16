import { Router } from 'express';
import { z } from 'zod';
import { authorize } from '../../middlewares/rbac.middleware.js';
import { protect } from '../../middlewares/auth.middleware.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';
import { USER_ROLES } from '../users/user.model.js';
import { createSafeDeposit, getBranchCashflow } from './cashflow.service.js';

const date = z.string().date().optional();
const querySchema = z.object({
  branchId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  from: date,
  to: date,
  account: z.enum(['DRAWER', 'BANK', 'GATEWAY', 'SAFE', 'SHIPPER', 'UNSPECIFIED', 'EXPENSE_REGISTER']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

const safeDepositSchema = z.object({
  branchId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  amount: z.coerce.number().int().min(1, 'Số tiền nộp ngân hàng phải lớn hơn 0'),
  bankReference: z.string().trim().min(3, 'Vui lòng nhập mã chứng từ/giấy nộp tiền ngân hàng').max(80),
  note: z.string().trim().max(300).optional(),
  depositedAt: z.string().datetime().optional()
});

const router = Router();
router.get(
  '/',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER),
  validateDto(querySchema, 'query'),
  catchAsync(async (req, res) =>
    sendSuccess(res, { data: await getBranchCashflow(req.query, req.user) })
  )
);

router.post(
  '/deposits',
  protect,
  authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER),
  validateDto(safeDepositSchema),
  catchAsync(async (req, res) =>
    sendSuccess(res, {
      statusCode: 201,
      message: 'Đã ghi nhận phiếu nộp tiền từ két sắt ra ngân hàng.',
      data: { deposit: await createSafeDeposit(req.body, req.user) }
    })
  )
);

export default router;
