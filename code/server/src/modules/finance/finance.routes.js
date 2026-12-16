import { Router } from 'express';
import { FinanceController } from './finance.controller.js';
import { createExpenseSchema } from './finance.dto.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { protect } from '../../middlewares/auth.middleware.js';
import { authorize } from '../../middlewares/rbac.middleware.js';
import { USER_ROLES } from '../users/user.model.js';

const router = Router();

router.use(protect);

// Báo cáo P&L hợp nhất toàn chuỗi (chỉ SUPER_ADMIN)
router.get('/pnl', authorize(USER_ROLES.SUPER_ADMIN), FinanceController.getConsolidatedPnl);
router.get('/pnl/branch-details', authorize(USER_ROLES.SUPER_ADMIN), FinanceController.getPnlBranchDetails);

// Chi phí vận hành chi nhánh (BRANCH_MANAGER tạo/xem CN mình; SUPER_ADMIN toàn quyền & duyệt)
router.get(
  '/expenses',
  authorize(USER_ROLES.BRANCH_MANAGER, USER_ROLES.SUPER_ADMIN),
  FinanceController.getExpenses
);
router.post(
  '/expenses',
  authorize(USER_ROLES.BRANCH_MANAGER, USER_ROLES.SUPER_ADMIN),
  validateDto(createExpenseSchema),
  FinanceController.createExpense
);
export default router;
