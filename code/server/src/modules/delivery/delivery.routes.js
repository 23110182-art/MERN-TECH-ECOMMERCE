import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { authorize } from '../../middlewares/rbac.middleware.js';
import { validateDto } from '../../middlewares/validate.middleware.js';
import { catchAsync } from '../../utils/catchAsync.js';
import { sendSuccess } from '../../utils/response.js';
import { USER_ROLES } from '../users/user.model.js';
import {
  deliveryAssignSchema,
  deliveryConfirmSchema,
  deliveryFailSchema,
  deliveryIdSchema,
  deliveryQuerySchema,
  deliveryRemitSchema,
  deliveryReturnSchema
} from './delivery.dto.js';
import { DeliveryService } from './delivery.service.js';

const router = Router();
const { STAFF, BRANCH_MANAGER, SUPER_ADMIN, SHIPPER } = USER_ROLES;
const coordinate = authorize(STAFF, BRANCH_MANAGER, SUPER_ADMIN);
const manageMoney = authorize(BRANCH_MANAGER, SUPER_ADMIN);
const ownJobs = authorize(SHIPPER);
const validateId = validateDto(deliveryIdSchema, 'params');

router.use(protect, authorize(STAFF, BRANCH_MANAGER, SUPER_ADMIN, SHIPPER));

router.get('/', validateDto(deliveryQuerySchema, 'query'), catchAsync(async (req, res) => {
  const data = await DeliveryService.list(req.query, req.user);
  return sendSuccess(res, { data });
}));
router.get('/ready-orders', coordinate, validateDto(deliveryQuerySchema, 'query'), catchAsync(async (req, res) => {
  const data = await DeliveryService.readyOrders(req.query, req.user);
  return sendSuccess(res, { data });
}));
router.get('/shippers', coordinate, validateDto(deliveryQuerySchema, 'query'), catchAsync(async (req, res) => {
  const shippers = await DeliveryService.shippers(req.query, req.user);
  return sendSuccess(res, { data: { shippers } });
}));
router.post('/assign', coordinate, validateDto(deliveryAssignSchema), catchAsync(async (req, res) => {
  const delivery = await DeliveryService.assign(req.body, req.user);
  return sendSuccess(res, { data: { delivery } });
}));
router.patch('/:id/start', ownJobs, validateId, catchAsync(async (req, res) => {
  const delivery = await DeliveryService.start(req.params.id, req.user);
  return sendSuccess(res, { data: { delivery } });
}));
router.patch('/:id/fail', authorize(SHIPPER, BRANCH_MANAGER, SUPER_ADMIN), validateId, validateDto(deliveryFailSchema), catchAsync(async (req, res) => {
  const delivery = await DeliveryService.fail(req.params.id, req.body, req.user);
  return sendSuccess(res, { data: { delivery } });
}));
router.patch('/:id/confirm', ownJobs, validateId, validateDto(deliveryConfirmSchema), catchAsync(async (req, res) => {
  const delivery = await DeliveryService.confirm(req.params.id, req.body, req.user);
  return sendSuccess(res, { data: { delivery } });
}));
router.patch('/:id/return', coordinate, validateId, validateDto(deliveryReturnSchema), catchAsync(async (req, res) => {
  const delivery = await DeliveryService.receiveReturn(req.params.id, req.body, req.user);
  return sendSuccess(res, { data: { delivery } });
}));
router.patch('/:id/remit', manageMoney, validateId, validateDto(deliveryRemitSchema), catchAsync(async (req, res) => {
  const delivery = await DeliveryService.remit(req.params.id, req.body, req.user);
  return sendSuccess(res, { data: { delivery } });
}));

export default router;
