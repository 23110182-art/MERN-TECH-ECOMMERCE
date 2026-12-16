import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { authorize } from '../../middlewares/rbac.middleware.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';
import { USER_ROLES } from '../users/user.model.js';
import {
  loyaltyAccountsQuerySchema,
  loyaltyAdjustPointsSchema,
  loyaltyProgramSchema,
  loyaltyRedemptionSchema,
  loyaltyRewardParamsSchema,
  loyaltyRewardSchema,
  loyaltyWalletQuerySchema
} from './loyalty.dto.js';
import { LoyaltyService } from './loyalty.service.js';

const router = Router();
router.get('/program', catchAsync(async (_req, res) =>
  sendSuccess(res, { data: { program: await LoyaltyService.getPublicProgram() } })
));

router.use(protect);

router.get('/wallet', authorize(USER_ROLES.CUSTOMER), validateDto(loyaltyWalletQuerySchema, 'query'),
  catchAsync(async (req, res) => sendSuccess(res, { data: await LoyaltyService.getWallet(req.user.id, req.query) })));

router.post('/redeem', authorize(USER_ROLES.CUSTOMER), validateDto(loyaltyRedemptionSchema),
  catchAsync(async (req, res) => sendSuccess(res, {
    message: 'Đổi phần thưởng thành công.',
    data: { entry: await LoyaltyService.redeem(req.user.id, req.body) }
  })));

const admin = Router();
admin.use(authorize(USER_ROLES.SUPER_ADMIN));
admin.get('/', catchAsync(async (_req, res) => sendSuccess(res, { data: await LoyaltyService.listAdmin() })));
admin.put('/program', validateDto(loyaltyProgramSchema),
  catchAsync(async (req, res) => sendSuccess(res, {
    message: 'Đã lưu chính sách điểm.',
    data: { program: await LoyaltyService.updateProgram(req.body, req.user) }
  })));
admin.post('/rewards', validateDto(loyaltyRewardSchema),
  catchAsync(async (req, res) => sendSuccess(res, {
    statusCode: 201,
    message: 'Đã tạo phần thưởng.',
    data: { reward: await LoyaltyService.saveReward(null, req.body, req.user) }
  })));
admin.put('/rewards/:id', validateDto(loyaltyRewardParamsSchema, 'params'), validateDto(loyaltyRewardSchema),
  catchAsync(async (req, res) => sendSuccess(res, {
    message: 'Đã lưu phần thưởng.',
    data: { reward: await LoyaltyService.saveReward(req.params.id, req.body, req.user) }
  })));
admin.delete('/rewards/:id', validateDto(loyaltyRewardParamsSchema, 'params'),
  catchAsync(async (req, res) => sendSuccess(res, {
    message: 'Đã xóa phần thưởng.',
    data: await LoyaltyService.deleteReward(req.params.id, req.user)
  })));
admin.get('/accounts', validateDto(loyaltyAccountsQuerySchema, 'query'),
  catchAsync(async (req, res) => sendSuccess(res, {
    data: await LoyaltyService.listAccounts(req.query)
  })));
admin.post('/accounts/:id/adjust', validateDto(loyaltyRewardParamsSchema, 'params'), validateDto(loyaltyAdjustPointsSchema),
  catchAsync(async (req, res) => sendSuccess(res, {
    message: 'Đã điều chỉnh điểm thành viên.',
    data: await LoyaltyService.adjustPoints(req.params.id, req.body, req.user)
  })));
router.use('/admin', admin);

export default router;
