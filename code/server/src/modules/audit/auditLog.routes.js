import { Router } from 'express';
import { AuditLogController } from './auditLog.controller.js';
import { getAuditLogsQuerySchema } from './auditLog.dto.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { protect } from '../../middlewares/auth.middleware.js';
import { authorize, scopeBranch } from '../../middlewares/rbac.middleware.js';
import { USER_ROLES } from '../users/user.model.js';

const router = Router();

// Mở cho SUPER_ADMIN (toàn chuỗi) và BRANCH_MANAGER (khóa đúng chi nhánh quản lý)
router.use(protect);
router.use(authorize(USER_ROLES.SUPER_ADMIN, USER_ROLES.BRANCH_MANAGER));
router.use(scopeBranch);

router.get('/stats', AuditLogController.getStats);
router.get('/entity/:model/:entityId', AuditLogController.getEntityTimeline);
router.get('/:id', AuditLogController.getLogById);
router.get('/', validateDto(getAuditLogsQuerySchema, 'query'), AuditLogController.getLogs);

export default router;
