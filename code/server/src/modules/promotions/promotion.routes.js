import { Router } from 'express';
import { z } from 'zod';
import { optionalProtect, protect } from '../../middlewares/auth.middleware.js';
import { authorize } from '../../middlewares/rbac.middleware.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';
import { USER_ROLES } from '../users/user.model.js';
import { promotionIdSchema, promotionInputSchema, promotionListSchema, promotionQuoteSchema } from './promotion.dto.js';
import { PromotionService } from './promotion.service.js';

const router = Router();
const validateId = validateDto(z.object({ id: promotionIdSchema }), 'params');

router.get('/campaigns', catchAsync(async (_req, res) =>
  sendSuccess(res, { data: { campaigns: await PromotionService.activeCampaigns() } })
));

router.post('/quote', optionalProtect, validateDto(promotionQuoteSchema), catchAsync(async (req, res) => {
  const quote = await PromotionService.quoteCart(req.body, req.user);
  return sendSuccess(res, { data: { quote } });
}));

router.use('/admin', protect, authorize(USER_ROLES.SUPER_ADMIN));
router.get('/admin', validateDto(promotionListSchema, 'query'), catchAsync(async (req, res) =>
  sendSuccess(res, { data: await PromotionService.list(req.query) })
));
router.post('/admin', validateDto(promotionInputSchema), catchAsync(async (req, res) => {
  const promotion = await PromotionService.save(req.body, req.user);
  return sendSuccess(res, { statusCode: 201, data: { promotion } });
}));
router.put('/admin/:id', validateId, validateDto(promotionInputSchema), catchAsync(async (req, res) => {
  const promotion = await PromotionService.save(req.body, req.user, req.params.id);
  return sendSuccess(res, { data: { promotion } });
}));
router.get('/admin/:id/usage', validateId, validateDto(promotionListSchema, 'query'), catchAsync(async (req, res) =>
  sendSuccess(res, { data: await PromotionService.usage(req.params.id, req.query) })
));
router.delete('/admin/:id', validateId, catchAsync(async (req, res) =>
  sendSuccess(res, { data: await PromotionService.deleteDraft(req.params.id, req.user) })
));

export default router;
