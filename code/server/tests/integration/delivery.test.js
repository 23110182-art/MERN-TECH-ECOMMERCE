import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { AuditLog, AUDIT_ACTIONS } from '../../src/modules/audit/auditLog.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { BranchInventory } from '../../src/modules/inventory/inventory.model.js';
import { COD_STATUS, Delivery, DELIVERY_STATUS } from '../../src/modules/delivery/delivery.model.js';
import { FULFILLMENT_METHODS, Order, ORDER_STATUS, ORDER_TYPES, PAYMENT_METHODS, PAYMENT_STATUS } from '../../src/modules/orders/order.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { Serial, SERIAL_STATUS } from '../../src/modules/serials/serial.model.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { generateAccessToken } from '../../src/utils/token.js';
import { Promotion, PromotionRedemption } from '../../src/modules/promotions/promotion.model.js';

setupTestDB({ replicaSet: true });

const api = '/api/v1/deliveries';
const orderApi = '/api/v1/orders';
const auth = (actor) => 'Bearer ' + generateAccessToken({ id: String(actor._id) });

describe('Shipper, vận đơn và đối soát COD', () => {
  let branch;
  let otherBranch;
  let manager;
  let shipper;
  let otherShipper;
  let branchMate;

  beforeEach(async () => {
    [branch, otherBranch] = await Branch.create([
      { branchCode: 'DEL-Q1', name: 'Cửa hàng Q1', phone: '0901234561', address: 'Quận 1', location: { coordinates: [106.7, 10.7] } },
      { branchCode: 'DEL-Q3', name: 'Cửa hàng Q3', phone: '0901234562', address: 'Quận 3', location: { coordinates: [106.75, 10.85] } }
    ]);
    [manager, shipper, otherShipper, branchMate] = await User.create(
      [
        [USER_ROLES.BRANCH_MANAGER, branch],
        [USER_ROLES.SHIPPER, branch],
        [USER_ROLES.SHIPPER, otherBranch],
        [USER_ROLES.SHIPPER, branch]
      ].map(([role, store], index) => ({
        role,
        branchId: store._id,
        fullName: 'Nhân sự ' + index,
        email: 'delivery' + index + '@techstore.com',
        phone: '090123450' + index,
        passwordHash: 'Pass@123'
      }))
    );
  });

  async function makeOrder(overrides = {}) {
    const skuId = new mongoose.Types.ObjectId();
    const code = skuId.toString().slice(-8).toUpperCase();
    const product = await Product.create({
      name: 'Máy tính ' + code,
      slug: 'laptop-' + code.toLowerCase(),
      brand: 'Tech',
      categoryId: new mongoose.Types.ObjectId(),
      isSerialManaged: true,
      skus: [{ _id: skuId, sku: 'LAP-' + code, price: 1000000 }]
    });
    const serialNumber = 'SN-' + code;
    const order = await Order.create({
      orderCode: 'ORD-' + code,
      branchId: branch._id,
      orderType: ORDER_TYPES.B2C_ONLINE,
      orderStatus: ORDER_STATUS.READY_FOR_SHIPPING,
      fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PENDING,
      customerInfo: { fullName: 'Khách giao tận nhà', phone: '0901100999', address: '23 Nguyễn Huệ' },
      totalAmount: 1000000,
      items: [{
        productId: product._id, productSkuId: skuId, productName: product.name, sku: product.skus[0].sku,
        quantity: 1, unitPrice: 1000000, subtotal: 1000000, serialsAssigned: [serialNumber]
      }],
      ...overrides
    });
    const [serial, inventory] = await Promise.all([
      Serial.create({ branchId: order.branchId, serialNumber, productId: product._id, productSkuId: skuId, orderId: order._id, status: SERIAL_STATUS.RESERVED }),
      BranchInventory.create({ branchId: order.branchId, productId: product._id, productSkuId: skuId, quantity: 3 })
    ]);
    return { order, serial, inventory };
  }

  const assign = (order, target, reason) => request(app).post(api + '/assign').set('Authorization', auth(manager))
    .send({ orderId: String(order._id), shipperId: String(target._id), ...(reason ? { reason } : {}) });
  const act = (id, step, actor, body = {}) => request(app).patch(api + '/' + id + '/' + step)
    .set('Authorization', auth(actor)).send(body);
  const list = (actor) => request(app).get(api).set('Authorization', auth(actor));

  test('Giới hạn phạm vi theo chi nhánh và chỉ cho shipper của vận đơn nhận hàng', async () => {
    const { order } = await makeOrder();
    const other = await makeOrder({ branchId: otherBranch._id });
    const ready = await request(app).get(api + '/ready-orders').set('Authorization', auth(manager));
    expect(ready.body.data.orders.map(({ _id }) => _id)).toEqual([String(order._id)]);
    expect((await assign(other.order, shipper)).status).toBe(404);
    expect((await assign(order, otherShipper)).status).toBe(400);
    const beforeAssign = await request(app).patch(orderApi + '/' + order._id + '/complete')
      .set('Authorization', auth(manager)).send({});
    expect(beforeAssign.status).toBe(409);
    const res = await assign(order, shipper);
    expect(res.status).toBe(200);
    const shipment = res.body.data.delivery;
    expect(shipment).toMatchObject({ status: DELIVERY_STATUS.ASSIGNED, codExpected: 1000000 });
    expect((await list(branchMate)).body.data.deliveries).toHaveLength(0);
    expect((await list(otherShipper)).body.data.deliveries).toHaveLength(0);
    expect((await list(shipper)).body.data.deliveries[0].recipient.address).toBe('23 Nguyễn Huệ');
    expect((await act(shipment._id, 'start', branchMate)).status).toBe(404);
    expect((await act(shipment._id, 'start', manager)).status).toBe(403);
    const bypass = await request(app).patch(orderApi + '/' + order._id + '/complete')
      .set('Authorization', auth(manager)).send({});
    expect(bypass.status).toBe(409);
  });

  test('Giao COD, kích hoạt bảo hành và đối soát tiền đúng một lần', async () => {
    const { order, serial } = await makeOrder();
    const assignment = await assign(order, shipper);
    const id = assignment.body.data.delivery._id;
    expect((await act(id, 'start', shipper)).status).toBe(200);
    const pending = await Order.findById(order._id).lean();
    expect(pending.orderStatus).toBe(ORDER_STATUS.SHIPPING);
    expect((await act(id, 'confirm', shipper, { codCollected: 999999 })).status).toBe(400);
    const confirm = await act(id, 'confirm', shipper, { codCollected: 1000000 });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.delivery).toMatchObject({ status: DELIVERY_STATUS.DELIVERED, codStatus: COD_STATUS.COLLECTED });
    expect((await act(id, 'confirm', shipper, { codCollected: 1000000 })).status).toBe(200);
    const completed = await Order.findById(order._id).lean();
    expect(completed).toMatchObject({ orderStatus: ORDER_STATUS.COMPLETED, paymentStatus: PAYMENT_STATUS.PAID });
    const sold = await Serial.findById(serial._id).lean();
    expect(sold).toMatchObject({ status: SERIAL_STATUS.SOLD, warrantyEndDate: expect.any(Date) });
    expect((await list(shipper)).body.data.deliveries[0].recipient).toBeUndefined();
    expect((await act(id, 'remit', shipper, { amount: 1000000, reference: 'COD-101' })).status).toBe(403);
    expect((await act(id, 'remit', manager, { amount: 1, reference: 'COD-101' })).status).toBe(409);
    const cases = await Promise.all(['COD-101', 'COD-102'].map((reference) => act(id, 'remit', manager, { amount: 1000000, reference })));
    expect(cases.map((res) => res.status).sort()).toEqual([200, 409]);
    expect((await Delivery.findById(id).lean())).toMatchObject({ codStatus: COD_STATUS.REMITTED, codRemitted: 1000000 });
    expect(await AuditLog.countDocuments({
      action: AUDIT_ACTIONS.DELIVERY_COD_REMIT,
      'target.entityId': new mongoose.Types.ObjectId(id)
    })).toBe(1);
    const tracked = await request(app).get(orderApi + '/track').query({ orderCode: order.orderCode, phone: '0901100999' });
    expect(tracked.body.data.order.delivery.events.map(({ status }) => status))
      .toEqual([DELIVERY_STATUS.ASSIGNED, DELIVERY_STATUS.IN_TRANSIT, DELIVERY_STATUS.DELIVERED]);
    expect(tracked.body.data.order.delivery.events[0]).not.toHaveProperty('actorId');
  });

  test('B2C dùng mã, giao COD, ghi dòng tiền, đổi điểm rồi hủy và nhả mã', async () => {
    const [admin, customer] = await User.create([
      { role: USER_ROLES.SUPER_ADMIN, fullName: 'Quản trị Demo', email: 'admin@demotest.vn', phone: '0912345671', passwordHash: 'Pass@123' },
      { role: USER_ROLES.CUSTOMER, fullName: 'Khách Demo', email: 'customer@demotest.vn', phone: '0912345672', passwordHash: 'Pass@123' }
    ]);
    const product = await Product.create({
      name: 'Điện thoại Demo', slug: 'dien-thoai-demo', brand: 'TechOne', categoryId: new mongoose.Types.ObjectId(),
      isSerialManaged: true,
      skus: [{ sku: 'DEMO-PHONE', price: 1000000 }]
    });
    const stock = { branchId: branch._id, productId: product._id, productSkuId: product.skus[0]._id };
    await BranchInventory.create({ ...stock, quantity: 3 });
    await Serial.create({ ...stock, serialNumber: 'DEMO-Q1-1', status: SERIAL_STATUS.IN_STOCK });
    const program = await request(app).put('/api/v1/loyalty/admin/program').set('Authorization', auth(admin))
      .send({ enabled: true, spendPerPoint: 100000, minOrderAmount: 0 });
    expect(program.status).toBe(200);
    const reward = await request(app).post('/api/v1/loyalty/admin/rewards').set('Authorization', auth(admin))
      .send({ name: 'Phiếu 120 nghìn', pointsCost: 5, discountAmount: 120000, minOrderAmount: 0, validityDays: 7, enabled: true });
    expect(reward.status).toBe(201);

    const offer = {
      status: 'ACTIVE', discountType: 'FIXED', branchIds: [String(branch._id)], skuIds: [String(stock.productSkuId)],
      channels: ['ONLINE', 'POS'], startsAt: new Date(Date.now() - 60000).toISOString(),
      endsAt: new Date(Date.now() + 60000).toISOString()
    };
    for (const input of [
      { ...offer, name: 'Giảm tự động 50 nghìn', trigger: 'AUTOMATIC', discountValue: 50000 },
      { ...offer, name: 'Giảm bằng mã 100 nghìn', trigger: 'CODE', code: 'DEMO100', discountValue: 100000, maxUses: 1 }
    ]) {
      expect((await request(app).post('/api/v1/promotions/admin').set('Authorization', auth(admin)).send(input)).status).toBe(201);
    }
    const items = [{ productId: String(product._id), productSkuId: String(stock.productSkuId), quantity: 1 }];
    const quote = (couponCode) => request(app).post('/api/v1/promotions/quote').set('Authorization', auth(customer))
      .send({ branchId: String(branch._id), items, couponCode });
    expect((await quote()).body.data.quote.totalAmount).toBe(950000);
    expect((await quote('DEMO100')).body.data.quote.totalAmount).toBe(900000);

    const checkout = (couponCode, expectedTotal) => request(app).post(orderApi + '/b2c/checkout')
      .set('Authorization', auth(customer)).send({
        items, branchId: String(branch._id), couponCode, expectedTotal, paymentMethod: 'CASH', fulfillmentMethod: 'DELIVERY',
        shippingAddress: { fullName: customer.fullName, phone: customer.phone, address: 'Địa chỉ thử nghiệm' }
      });
    const created = await checkout('DEMO100', 900000);
    expect(created.status).toBe(201);
    const first = created.body.data.order;
    expect((await BranchInventory.findOne(stock)).quantity).toBe(2);
    expect((await quote('DEMO100')).status).toBe(400);
    const packed = await request(app).patch(orderApi + '/' + first._id + '/dispatch')
      .set('Authorization', auth(manager)).send({ serials: ['DEMO-Q1-1'] });
    expect(packed.status).toBe(200);
    const assigned = await assign(first, shipper);
    expect(assigned.status).toBe(200);
    const deliveryId = assigned.body.data.delivery._id;
    expect((await act(deliveryId, 'start', shipper)).status).toBe(200);
    expect((await act(deliveryId, 'confirm', shipper, { codCollected: 900000 })).status).toBe(200);
    expect((await PromotionRedemption.findOne({ orderId: first._id })).status).toBe('COMMITTED');
    const cashflow = () => request(app).get('/api/v1/cashflow').set('Authorization', auth(manager)).query({ search: first.orderCode });
    expect((await cashflow()).body.data.summary).toMatchObject({ receipts: 900000, pendingCod: 900000 });
    const remit = () => act(deliveryId, 'remit', manager, { amount: 900000, reference: 'COD-DEMO' });
    expect((await Promise.all([remit(), remit()])).map(({ status }) => status)).toEqual([200, 200]);
    const ledger = (await cashflow()).body.data;
    expect(ledger.summary).toMatchObject({ receipts: 900000, payments: 0, pendingCod: 0 });
    expect(ledger.entries.map(({ kind }) => kind).sort()).toEqual(['COD_COLLECTED', 'COD_REMITTED_IN', 'COD_REMITTED_OUT']);

    const wallet = () => request(app).get('/api/v1/loyalty/wallet').set('Authorization', auth(customer));
    expect((await wallet()).body.data.balance).toBe(9);
    const redeemed = await request(app).post('/api/v1/loyalty/redeem').set('Authorization', auth(customer))
      .send({ rewardId: reward.body.data.reward._id, requestId: randomUUID() });
    const code = redeemed.body.data.entry.voucherCode;
    expect((await wallet()).body.data.balance).toBe(4);
    expect((await quote(code)).body.data.quote.totalAmount).toBe(880000);

    const second = await checkout(code, 880000);
    expect(second.status).toBe(201);
    const cancel = () => request(app).patch(orderApi + '/' + second.body.data.order._id + '/cancel')
      .set('Authorization', auth(manager)).send({ reason: 'Khách đổi ý' });
    expect((await Promise.all([cancel(), cancel()])).filter(({ status }) => status === 200)).toHaveLength(1);
    expect((await quote(code)).body.data.quote.totalAmount).toBe(880000);
    expect((await BranchInventory.findOne(stock)).quantity).toBe(2);
    expect(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.ORDER_DISPATCH, 'target.code': first.orderCode })).toBe(1);
    expect(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.DELIVERY_COD_REMIT, 'target.name': first.orderCode })).toBe(1);
    expect(await Promotion.countDocuments({ code: 'DEMO100', usedCount: 1 })).toBe(1);

    const refund = await request(app).post(orderApi + '/' + first._id + '/return')
      .set('Authorization', auth(manager)).send({
        refundMethod: 'TRANSFER', reason: 'Khách trả máy nguyên vẹn',
        items: [{ orderItemId: first.items[0]._id, productSkuId: String(stock.productSkuId), quantity: 1, condition: 'GOOD', serialsReturned: ['DEMO-Q1-1'] }]
      });
    expect(refund.status).toBe(200);
    // Phương án 2A: Voucher đổi điểm chưa sử dụng bị tự động thu hồi (PAUSED) & hoàn điểm về 0, khách nhận đủ 900.000đ
    expect(refund.body.data.returnRecord.refundAmount).toBe(900000);
    expect(refund.body.data.returnRecord.loyaltyClawbackAmount).toBe(0);
    expect(refund.body.data.returnRecord.revokedVoucherCodes).toEqual([code]);
    expect((await Promotion.findOne({ code }).lean())).toMatchObject({ status: 'PAUSED' });
    expect((await quote(code)).status).toBe(400);
    expect((await BranchInventory.findOne(stock)).quantity).toBe(3);
    expect((await wallet()).body.data.balance).toBe(0);
    expect((await cashflow()).body.data.summary).toMatchObject({ receipts: 900000, payments: 900000, pendingCod: 0 });
  });

  test('Giao thất bại, đổi người giao và hoàn kho chỉ sau khi khớp Serial', async () => {
    const { order, serial, inventory } = await makeOrder();
    const { body } = await assign(order, shipper);
    const id = body.data.delivery._id;
    expect((await act(id, 'start', shipper)).status).toBe(200);
    expect((await act(id, 'fail', shipper, { reason: 'Khách vắng nhà' })).status).toBe(200);
    expect((await assign(order, branchMate)).status).toBe(400);
    expect((await assign(order, branchMate, 'Giao lại ngày hôm sau')).status).toBe(200);
    expect((await act(id, 'start', shipper)).status).toBe(404);
    expect((await act(id, 'start', branchMate)).status).toBe(200);
    expect((await act(id, 'fail', branchMate, { reason: 'Khách từ chối nhận' })).status).toBe(200);
    const wrongSerial = await act(id, 'return', manager, { condition: 'INTACT', reason: 'Nhập hàng về kho', serials: ['INCORRECT'] });
    expect(wrongSerial.body.errorCode).toBe('DELIVERY_RETURN_SERIAL_MISMATCH');
    expect((await BranchInventory.findById(inventory._id)).quantity).toBe(3);
    const payload = { condition: 'INTACT', reason: 'Nhập hàng về kho', serials: [serial.serialNumber] };
    const returned = await act(id, 'return', manager, payload);
    expect(returned.body.data.delivery).toMatchObject({ status: DELIVERY_STATUS.RETURNED, attemptCount: 2 });
    expect((await act(id, 'return', manager, payload)).status).toBe(200);
    expect((await Order.findById(order._id)).orderStatus).toBe(ORDER_STATUS.CANCELLED);
    expect((await Serial.findById(serial._id)).status).toBe(SERIAL_STATUS.IN_STOCK);
    expect((await BranchInventory.findById(inventory._id)).quantity).toBe(4);
  });

  test('Wave 1: Thu hồi vận đơn IN_TRANSIT bởi quản lý, hoàn hàng DAMAGED cách ly DEFECTIVE, chặn khóa shipper đang giữ đơn/COD và chặn xem đơn lạ', async () => {
    const { order, serial, inventory } = await makeOrder();
    const other = await makeOrder({ branchId: otherBranch._id });

    // Shipper không được tra cứu đơn không thuộc mình giao
    const peekOther = await request(app).get(orderApi + '/' + other.order.orderCode).set('Authorization', auth(shipper));
    expect(peekOther.status).toBe(403);

    const assigned = await assign(order, shipper);
    const id = assigned.body.data.delivery._id;
    expect((await act(id, 'start', shipper)).status).toBe(200);

    // Chặn quản lý khóa tài khoản shipper khi đang giữ vận đơn IN_TRANSIT
    const blockLock = await request(app)
      .patch(`/api/v1/users/${shipper._id}/status`)
      .set('Authorization', auth(manager))
      .send({ isActive: false });
    expect(blockLock.status).toBe(409);
    expect(blockLock.body.errorCode).toBe('SHIPPER_HAS_ACTIVE_DELIVERIES');

    // Quản lý thu hồi khẩn cấp vận đơn IN_TRANSIT về FAILED
    const recovered = await act(id, 'fail', manager, { reason: 'Shipper gặp sự cố xe giữa đường' });
    expect(recovered.status).toBe(200);
    expect(recovered.body.data.delivery.status).toBe(DELIVERY_STATUS.FAILED);

    // Nhận hoàn hàng DAMAGED: Serial sang DEFECTIVE, không cộng lại tồn kho bán
    const damagedReturn = await act(id, 'return', manager, {
      condition: 'DAMAGED',
      reason: 'Vỡ hộp và móp góc khi vận chuyển',
      serials: [serial.serialNumber]
    });
    expect(damagedReturn.status).toBe(200);
    expect((await Order.findById(order._id)).orderStatus).toBe(ORDER_STATUS.CANCELLED);
    expect((await Serial.findById(serial._id)).status).toBe(SERIAL_STATUS.DEFECTIVE);
    expect((await BranchInventory.findById(inventory._id)).quantity).toBe(3);

    // Kiểm tra dispatchOrder chặn đóng gói thiếu Serial & completeOrder không ghi đè staffId bằng shipper
    const { order: pendingOrder } = await makeOrder({
      orderStatus: ORDER_STATUS.PENDING,
      items: [{
        productId: order.items[0].productId,
        productSkuId: order.items[0].productSkuId,
        productName: order.items[0].productName,
        sku: order.items[0].sku,
        quantity: 1,
        unitPrice: 1000000,
        subtotal: 1000000,
        serialsAssigned: []
      }]
    });
    const missingSerial = await request(app)
      .patch(orderApi + '/' + pendingOrder._id + '/dispatch')
      .set('Authorization', auth(manager))
      .send({ serials: [] });
    expect(missingSerial.status).toBe(400);
    expect(missingSerial.body.errorCode).toBe('SERIAL_COUNT_MISMATCH');

    // Sau khi hoàn tất giao hàng COD: staffId không bị gán thành shipper, và shipper vẫn bị chặn khóa vì còn COD chưa nộp
    const { order: codOrder } = await makeOrder();
    const codAssign = await assign(codOrder, shipper);
    const codId = codAssign.body.data.delivery._id;
    expect((await act(codId, 'start', shipper)).status).toBe(200);
    expect((await act(codId, 'confirm', shipper, { codCollected: 1000000 })).status).toBe(200);
    const doneOrder = await Order.findById(codOrder._id).lean();
    expect(String(doneOrder.staffId || '')).not.toBe(String(shipper._id));

    const blockUnremitted = await request(app)
      .patch(`/api/v1/users/${shipper._id}/status`)
      .set('Authorization', auth(manager))
      .send({ isActive: false });
    expect(blockUnremitted.status).toBe(409);

    // Sau khi nộp đủ COD -> cho phép quản lý chi nhánh khóa tài khoản shipper bình thường
    expect((await act(codId, 'remit', manager, { amount: 1000000, reference: 'COD-LOCK-OK' })).status).toBe(200);
    const allowLock = await request(app)
      .patch(`/api/v1/users/${shipper._id}/status`)
      .set('Authorization', auth(manager))
      .send({ isActive: false });
    expect(allowLock.status).toBe(200);
  });

  test('Chờ xác nhận thanh toán online trước khi giao và miễn COD khi đã trả trước', async () => {
    const { order } = await makeOrder({ paymentMethod: PAYMENT_METHODS.VNPAY });
    const pending = await assign(order, shipper);
    expect(pending.body.errorCode).toBe('DELIVERY_NOT_PAID');
    await Order.updateOne({ _id: order._id }, { $set: { paymentStatus: PAYMENT_STATUS.PAID } });
    const assigned = await assign(order, shipper);
    expect(assigned.status).toBe(200);
    const id = assigned.body.data.delivery._id;
    expect((await act(id, 'start', shipper)).status).toBe(200);
    const done = await act(id, 'confirm', shipper, { codCollected: 0 });
    expect(done.body.data.delivery).toMatchObject({ status: DELIVERY_STATUS.DELIVERED, codStatus: COD_STATUS.NOT_REQUIRED });
  });
});
