import mongoose from 'mongoose';
import { withTransactionIfSupported } from '../../config/transaction.js';
import { AppError } from '../../utils/appError.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { FULFILLMENT_METHODS, Order, ORDER_STATUS, ORDER_TYPES, PAYMENT_METHODS, PAYMENT_STATUS } from '../orders/order.model.js';
import { OrderService } from '../orders/order.service.js';
import { Product } from '../products/product.model.js';
import { Serial, SERIAL_STATUS } from '../serials/serial.model.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { COD_STATUS, Delivery, DELIVERY_STATUS as STATUS } from './delivery.model.js';

const TERMINAL_STATUSES = [STATUS.DELIVERED, STATUS.RETURNED];
const ORDER_FIELDS = 'orderCode branchId orderType orderStatus fulfillmentMethod paymentStatus paymentMethod totalAmount customerInfo items';

function branchFilter(actor, branchId) {
  if (actor.role === USER_ROLES.SUPER_ADMIN) {
    return branchId ? { branchId } : {};
  }
  if (!actor.branchId || (branchId && branchId !== String(actor.branchId))) {
    throw new AppError('Bạn chỉ được truy cập dữ liệu giao hàng của chi nhánh mình.', 403, 'DELIVERY_BRANCH_FORBIDDEN');
  }
  return { branchId: actor.branchId };
}

function deliveryFilter(actor, branchId) {
  const filter = branchFilter(actor, branchId);
  if (actor.role === USER_ROLES.SHIPPER) filter.shipperId = actor.id;
  return filter;
}

function event(status, actor, shipperId, reason = '') {
  return { status, actorId: actor.id, shipperId, reason, at: new Date() };
}

async function audit(action, shipment, actor, before, after, reason, session = null) {
  await AuditLogService.record({
    actor: { ...actor, branchId: shipment.branchId },
    action,
    target: {
      model: 'Delivery',
      entityId: shipment._id,
      code: shipment.trackingCode,
      name: shipment.orderCode
    },
    changes: { before, after },
    context: { reason },
    session
  });
}

async function getDelivery(id, actor) {
  const shipment = await Delivery.findOne({ _id: id, ...deliveryFilter(actor) }).lean();
  if (!shipment) throw new AppError('Không tìm thấy vận đơn trong phạm vi được cấp.', 404, 'DELIVERY_NOT_FOUND');
  return shipment;
}

async function transition(shipment, next, actor, fields = {}, reason, $inc, session = null) {
  const delivery = await Delivery.findOneAndUpdate(
    { _id: shipment._id, status: shipment.status, shipperId: shipment.shipperId, __v: shipment.__v },
    {
      $set: { ...fields, status: next },
      $push: { history: event(next, actor, fields.shipperId || shipment.shipperId, reason) },
      $inc: { ...$inc, __v: 1 }
    },
    { new: true, runValidators: true, session }
  ).lean();
  if (!delivery) throw new AppError('Vận đơn đã thay đổi. Tải lại trước khi tiếp tục.', 409, 'DELIVERY_CHANGED');
  return delivery;
}

function expectStatus(shipment, status) {
  if (shipment.status !== status) {
    throw new AppError('Trạng thái vận đơn không cho phép thao tác này.', 409, 'INVALID_DELIVERY_STATUS');
  }
}

function expectedCod(order) {
  if (order.paymentStatus === PAYMENT_STATUS.PAID) return 0;
  if (order.paymentMethod === PAYMENT_METHODS.CASH) return order.totalAmount;
  throw new AppError('Đơn giao tận nơi phải thanh toán trước hoặc chọn tiền mặt khi nhận.', 409, 'DELIVERY_NOT_PAID');
}

function present(shipment, order, actor) {
  const active = !TERMINAL_STATUSES.includes(shipment.status);
  const recipient = actor.role !== USER_ROLES.SHIPPER || active ? order?.customerInfo : undefined;
  return {
    ...shipment,
    recipient,
    items: order?.items?.map(({ productName, sku, quantity, serialsAssigned }) => ({
      productName, sku, quantity, serialsAssigned
    })) || [],
    paymentMethod: order?.paymentMethod,
    paymentStatus: order?.paymentStatus
  };
}

async function verifyPacked(order) {
  const products = await Product.find({ _id: { $in: order.items.map((item) => item.productId) } })
    .select('isSerialManaged skus._id skus.isSerialManaged').lean();
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const assignments = order.items.flatMap((item) => {
    const product = productById.get(String(item.productId));
    const sku = product?.skus?.find(({ _id }) => String(_id) === String(item.productSkuId));
    const requiresSerial = sku?.isSerialManaged ?? product?.isSerialManaged ?? true;
    const serials = item.serialsAssigned || [];
    if (requiresSerial && serials.length !== item.quantity) {
      throw new AppError('Đơn chưa gán đủ Serial theo từng dòng hàng.', 409, 'DELIVERY_SERIAL_REQUIRED');
    }
    return serials.map((serial) => ({ serial, sku: String(item.productSkuId) }));
  });
  const records = await Serial.find({
    serialNumber: { $in: assignments.map(({ serial }) => serial) },
    orderId: order._id,
    branchId: order.branchId,
    status: SERIAL_STATUS.RESERVED
  }).select('serialNumber productSkuId').lean();
  const skuBySerial = new Map(records.map((serial) => [serial.serialNumber, String(serial.productSkuId)]));
  if (records.length !== assignments.length || assignments.some(({ serial, sku }) => skuBySerial.get(serial) !== sku)) {
    throw new AppError('Có Serial chưa giữ đúng đơn và SKU.', 409, 'DELIVERY_SERIAL_MISMATCH');
  }
}

async function claimFinalization(shipment, from, claiming) {
  if (shipment.status === claiming) {
    const elapsed = Date.now() - Number(new Date(shipment.finalizeStartedAt));
    if (elapsed < 120000) throw new AppError('Đang ghi nhận kết quả vận đơn.', 409, 'DELIVERY_IN_PROGRESS');
  } else {
    expectStatus(shipment, from);
  }
  const claim = await Delivery.findOneAndUpdate(
    { _id: shipment._id, status: shipment.status, shipperId: shipment.shipperId, __v: shipment.__v },
    { $set: { status: claiming, finalizeStartedAt: new Date() }, $inc: { __v: 1 } },
    { new: true }
  ).lean();
  if (!claim) throw new AppError('Vận đơn đã thay đổi. Vui lòng tải lại.', 409, 'DELIVERY_CHANGED');
  return claim;
}

async function restoreClaim(claim, status) {
  await Delivery.updateOne(
    { _id: claim._id, status: claim.status, __v: claim.__v },
    { $set: { status }, $unset: { finalizeStartedAt: '' }, $inc: { __v: 1 } }
  );
}

function getShipmentOrder(shipment) {
  return Order.findOne({
    _id: shipment.orderId,
    branchId: shipment.branchId,
    fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY
  }).select(ORDER_FIELDS).lean();
}

export class DeliveryService {
  static async list(query, actor) {
    const { branchId, status, codStatus, page, limit } = query;
    const filter = deliveryFilter(actor, branchId);
    if (status) filter.status = status;
    if (codStatus) filter.codStatus = codStatus;
    const [deliveries, total] = await Promise.all([
      Delivery.find(filter).sort({ updatedAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit).populate('shipperId', 'fullName').lean(),
      Delivery.countDocuments(filter)
    ]);
    const orders = await Order.find({ _id: { $in: deliveries.map((shipment) => shipment.orderId) } })
      .select(ORDER_FIELDS).lean();
    const ordersById = new Map(orders.map((order) => [String(order._id), order]));
    return {
      deliveries: deliveries.map((shipment) => {
        const order = ordersById.get(String(shipment.orderId));
        return present(shipment, String(order?.branchId) === String(shipment.branchId) ? order : null, actor);
      }),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
    };
  }

  static async readyOrders(query, actor) {
    const scope = branchFilter(actor, query.branchId);
    const filter = {
      branchId: scope.branchId || { $ne: null },
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
      orderStatus: ORDER_STATUS.READY_FOR_SHIPPING,
      $or: [{ paymentMethod: PAYMENT_METHODS.CASH }, { paymentStatus: PAYMENT_STATUS.PAID }]
    };
    const assignedOrderIds = await Delivery.distinct('orderId', scope);
    filter._id = { $nin: assignedOrderIds };
    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: 1, _id: 1 })
        .skip((query.page - 1) * query.limit).limit(query.limit).select(ORDER_FIELDS).lean(),
      Order.countDocuments(filter)
    ]);
    return { orders, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } };
  }

  static async shippers(query, actor) {
    return User.find({ role: USER_ROLES.SHIPPER, isActive: true, ...branchFilter(actor, query.branchId) })
      .select('fullName branchId').sort({ fullName: 1 }).lean();
  }

  static async assign({ orderId, shipperId, reason }, actor) {
    const order = await Order.findOne({ _id: orderId, ...branchFilter(actor) }).select(ORDER_FIELDS).lean();
    if (!order) throw new AppError('Không tìm thấy đơn của chi nhánh.', 404, 'DELIVERY_ORDER_NOT_FOUND');
    if (order.orderType !== ORDER_TYPES.B2C_ONLINE || order.fulfillmentMethod !== FULFILLMENT_METHODS.DELIVERY || !order.branchId) {
      throw new AppError('Chỉ được phân công trên đơn giao tận nơi của chi nhánh.', 409, 'DELIVERY_ORDER_INVALID');
    }
    const current = await Delivery.findOne({ orderId }).lean();
    if (
      ![ORDER_STATUS.READY_FOR_SHIPPING, ORDER_STATUS.SHIPPING].includes(order.orderStatus) ||
      (!current && order.orderStatus !== ORDER_STATUS.READY_FOR_SHIPPING) ||
      (current && ![STATUS.ASSIGNED, STATUS.FAILED].includes(current.status))
    ) {
      throw new AppError('Đơn chưa sẵn sàng giao hoặc vận đơn đang thực hiện.', 409, 'DELIVERY_ORDER_NOT_READY');
    }
    if (current && String(current.branchId) !== String(order.branchId)) {
      throw new AppError('Chi nhánh xử lý đã thay đổi kể từ khi tạo vận đơn.', 409, 'DELIVERY_BRANCH_CHANGED');
    }
    if (current && !reason) throw new AppError('Nhập lý do điều phối lại.', 400, 'DELIVERY_REASON_REQUIRED');
    const amount = expectedCod(order);
    await verifyPacked(order);
    const shipper = await User.findOne({ _id: shipperId, role: USER_ROLES.SHIPPER, isActive: true, branchId: order.branchId })
      .select('_id').lean();
    if (!shipper) throw new AppError('Chọn shipper đang hoạt động tại chi nhánh của đơn.', 400, 'INVALID_DELIVERY_SHIPPER');

    let result;
    try {
      result = await withTransactionIfSupported(async (session) => {
        const freshOrder = await Order.findOne({ _id: orderId, branchId: order.branchId })
          .select('orderStatus branchId')
          .session(session)
          .lean();
        if (
          !freshOrder ||
          ![ORDER_STATUS.READY_FOR_SHIPPING, ORDER_STATUS.SHIPPING].includes(freshOrder.orderStatus) ||
          (!current && freshOrder.orderStatus !== ORDER_STATUS.READY_FOR_SHIPPING)
        ) {
          throw new AppError('Đơn hàng đã thay đổi trạng thái. Vui lòng tải lại.', 409, 'DELIVERY_ORDER_NOT_READY');
        }
        let saved;
        if (current) {
          saved = await transition(current, STATUS.ASSIGNED, actor, {
            shipperId, codExpected: amount, codStatus: amount ? COD_STATUS.PENDING : COD_STATUS.NOT_REQUIRED
          }, reason, undefined, session);
        } else {
          const [created] = await Delivery.create([{
            orderId,
            orderCode: order.orderCode,
            trackingCode: 'TV-' + new mongoose.Types.ObjectId().toString().toUpperCase(),
            branchId: order.branchId,
            shipperId,
            status: STATUS.ASSIGNED,
            codExpected: amount,
            codStatus: amount ? COD_STATUS.PENDING : COD_STATUS.NOT_REQUIRED,
            history: [event(STATUS.ASSIGNED, actor, shipperId, reason)]
          }], { session });
          saved = created.toObject ? created.toObject() : created;
        }
        await audit(AUDIT_ACTIONS.DELIVERY_ASSIGN, saved, actor,
          current ? { status: current.status, shipperId: current.shipperId } : null,
          { status: saved.status, shipperId, codExpected: amount }, reason, session);
        return saved;
      });
    } catch (err) {
      if (err.code === 11000) throw new AppError('Đơn đã có vận đơn. Vui lòng tải lại.', 409, 'DELIVERY_ALREADY_EXISTS');
      throw err;
    }
    return result;
  }

  static async start(id, actor) {
    const shipment = await getDelivery(id, actor);
    const order = await getShipmentOrder(shipment);
    if (!order || ![ORDER_STATUS.READY_FOR_SHIPPING, ORDER_STATUS.SHIPPING].includes(order.orderStatus)) {
      throw new AppError('Đơn không còn ở trạng thái được giao.', 409, 'DELIVERY_ORDER_NOT_READY');
    }
    const amount = expectedCod(order);
    if (shipment.status === STATUS.IN_TRANSIT) {
      await Order.updateOne({ _id: order._id, branchId: shipment.branchId, orderStatus: ORDER_STATUS.READY_FOR_SHIPPING }, { $set: { orderStatus: ORDER_STATUS.SHIPPING } });
      return shipment;
    }
    expectStatus(shipment, STATUS.ASSIGNED);
    const result = await transition(shipment, STATUS.IN_TRANSIT, actor, {
      codExpected: amount, codStatus: amount ? COD_STATUS.PENDING : COD_STATUS.NOT_REQUIRED
    }, '', { attemptCount: 1 });
    await Order.updateOne({ _id: order._id, branchId: shipment.branchId, orderStatus: ORDER_STATUS.READY_FOR_SHIPPING }, { $set: { orderStatus: ORDER_STATUS.SHIPPING } });
    await audit(AUDIT_ACTIONS.DELIVERY_START, result, actor,
      { status: STATUS.ASSIGNED }, { status: result.status, attemptCount: result.attemptCount });
    return result;
  }

  static async fail(id, { reason }, actor) {
    const shipment = await getDelivery(id, actor);
    expectStatus(shipment, STATUS.IN_TRANSIT);
    const result = await transition(shipment, STATUS.FAILED, actor, {}, reason);
    await audit(AUDIT_ACTIONS.DELIVERY_FAIL, result, actor,
      { status: STATUS.IN_TRANSIT },
      { status: result.status, recoveredByManager: actor.role !== USER_ROLES.SHIPPER },
      reason);
    return result;
  }

  static async confirm(id, { codCollected, note }, actor) {
    const shipment = await getDelivery(id, actor);
    if (shipment.status === STATUS.DELIVERED && shipment.codCollected === codCollected) return shipment;
    const order = await getShipmentOrder(shipment);
    if (!order) throw new AppError('Không tìm thấy đơn của vận đơn.', 404, 'DELIVERY_ORDER_NOT_FOUND');
    const amount = order.orderStatus === ORDER_STATUS.COMPLETED ? shipment.codExpected : expectedCod(order);
    if (codCollected !== amount) {
      throw new AppError('Tiền thực thu phải khớp số tiền COD của đơn.', 400, 'DELIVERY_COD_MISMATCH');
    }
    const claim = await claimFinalization(shipment, STATUS.IN_TRANSIT, STATUS.FINALIZING_DELIVERY);
    if (order.orderStatus !== ORDER_STATUS.COMPLETED) {
      try {
        await OrderService.completeOrder(order._id, {}, actor, { delivery: true });
      } catch (error) {
        await restoreClaim(claim, STATUS.IN_TRANSIT);
        throw error;
      }
    }
    const result = await transition(claim, STATUS.DELIVERED, actor, {
      deliveredAt: new Date(),
      codExpected: amount,
      codCollected,
      codStatus: amount ? COD_STATUS.COLLECTED : COD_STATUS.NOT_REQUIRED
    }, note);
    await audit(AUDIT_ACTIONS.DELIVERY_CONFIRM, result, actor, { status: STATUS.IN_TRANSIT },
      { status: result.status, codCollected, codStatus: result.codStatus }, note);
    return result;
  }

  static async receiveReturn(id, { reason, condition = 'INTACT', serials }, actor) {
    const shipment = await getDelivery(id, actor);
    if (shipment.status === STATUS.RETURNED) return shipment;
    const order = await getShipmentOrder(shipment);
    if (!order) throw new AppError('Không tìm thấy đơn của vận đơn.', 404, 'DELIVERY_ORDER_NOT_FOUND');
    const expected = order.items.flatMap((item) => item.serialsAssigned || []).sort();
    if (serials.length !== expected.length || [...serials].sort().some((serial, index) => serial !== expected[index])) {
      throw new AppError('Serial nhận lại phải trùng đầy đủ với Serial đã bàn giao.', 400, 'DELIVERY_RETURN_SERIAL_MISMATCH');
    }
    const claim = await claimFinalization(shipment, STATUS.FAILED, STATUS.FINALIZING_RETURN);
    if (order.orderStatus !== ORDER_STATUS.CANCELLED) {
      try {
        await OrderService.cancelOrder(order._id, { reason }, actor, {
          deliveryReturn: true,
          damagedReturn: condition === 'DAMAGED'
        });
      } catch (error) {
        await restoreClaim(claim, STATUS.FAILED);
        throw error;
      }
    }
    const result = await transition(claim, STATUS.RETURNED, actor, { returnedAt: new Date(), codStatus: COD_STATUS.NOT_REQUIRED }, reason);
    await audit(AUDIT_ACTIONS.DELIVERY_RETURN, result, actor, { status: STATUS.FAILED },
      { status: result.status, condition, serials }, reason);
    return result;
  }

  static async remit(id, { amount, reference, note }, actor) {
    const shipment = await getDelivery(id, actor);
    expectStatus(shipment, STATUS.DELIVERED);
    if (shipment.codStatus === COD_STATUS.REMITTED && shipment.codReference === reference && shipment.codRemitted === amount) return shipment;
    if (shipment.codStatus !== COD_STATUS.COLLECTED || !amount || amount !== shipment.codCollected) {
      throw new AppError('Tiền nộp phải khớp số COD đã thu và chưa được xác nhận.', 409, 'DELIVERY_REMIT_MISMATCH');
    }
    let result;
    try {
      result = await withTransactionIfSupported(async (session) => {
        const updated = await Delivery.findOneAndUpdate({ _id: id, codStatus: COD_STATUS.COLLECTED }, {
          $set: {
            codStatus: COD_STATUS.REMITTED,
            codRemitted: amount,
            codReference: reference,
            codRemittedAt: new Date(),
            codRemittedBy: actor.id
          }
        }, { new: true, runValidators: true, session }).lean();
        if (updated) {
          await audit(AUDIT_ACTIONS.DELIVERY_COD_REMIT, updated, actor, { codStatus: COD_STATUS.COLLECTED },
            { codStatus: updated.codStatus, amount, reference, shipperId: shipment.shipperId }, note, session);
        }
        return updated;
      });
    } catch (error) {
      if (error.code === 11000) throw new AppError('Mã phiếu nộp đã được dùng tại chi nhánh.', 409, 'DELIVERY_REMIT_REFERENCE_USED');
      throw error;
    }
    if (!result) {
      const remitted = await Delivery.findOne({ _id: id, codStatus: COD_STATUS.REMITTED, codReference: reference, codRemitted: amount }).lean();
      if (remitted) return remitted;
      throw new AppError('COD đã được xử lý. Vui lòng tải lại.', 409, 'DELIVERY_CHANGED');
    }
    return result;
  }

  static async hasActiveForOrder(orderId, session = null) {
    return Boolean(await Delivery.exists({ orderId, status: { $nin: TERMINAL_STATUSES } }).session(session));
  }

  static async canShipperViewOrder(orderId, actor) {
    if (!actor?.id || !actor?.branchId) return false;
    return Boolean(await Delivery.exists({
      orderId,
      shipperId: actor.id,
      branchId: actor.branchId,
      status: { $nin: TERMINAL_STATUSES }
    }));
  }

  static async hasBlockingWorkForShipper(shipperId) {
    return Boolean(await Delivery.exists({
      shipperId,
      $or: [
        { status: { $nin: TERMINAL_STATUSES } },
        { codStatus: COD_STATUS.COLLECTED }
      ]
    }));
  }

  static async getPublicStatus(orderId) {
    const shipment = await Delivery.findOne({ orderId }).select('trackingCode status history').lean();
    if (!shipment) return null;
    const events = shipment.history.map(({ status, at }) => ({ status, at }));
    return { trackingCode: shipment.trackingCode, status: events.at(-1)?.status || shipment.status, events };
  }
}
