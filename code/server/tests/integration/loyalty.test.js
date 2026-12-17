import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../../src/app.js';
import { generateAccessToken } from '../../src/utils/token.js';
import { LoyaltyAccount } from '../../src/modules/loyalty/loyalty.model.js';
import { LoyaltyService } from '../../src/modules/loyalty/loyalty.service.js';
import { Promotion } from '../../src/modules/promotions/promotion.model.js';
import { Order } from '../../src/modules/orders/order.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { BranchInventory } from '../../src/modules/inventory/inventory.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { AuditLog, AUDIT_ACTIONS } from '../../src/modules/audit/auditLog.model.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { setupTestDB } from '../setup.js';

setupTestDB();

const base = '/api/v1/loyalty';
const authorization = (id) => `Bearer ${generateAccessToken({ id })}`;
let member;
let other;
let admin;

beforeEach(async () => {
  [member, other, admin] = await User.create([
    { fullName: 'Khách thành viên', email: 'member@example.com', phone: '0900110011', passwordHash: 'TestPassword@92' },
    { fullName: 'Khách thứ hai', email: 'other@example.com', phone: '0900110012', passwordHash: 'TestPassword@92' },
    { fullName: 'Quản lý', email: 'admin@example.com', phone: '0900110013', passwordHash: 'TestPassword@92', role: USER_ROLES.SUPER_ADMIN }
  ]);
});

function saveProgram(payload = {}) {
  return request(app).put(`${base}/admin/program`).set('Authorization', authorization(admin.id))
    .send({ enabled: true, spendPerPoint: 10000, minOrderAmount: 0, ...payload });
}

function wallet(user = member) {
  return request(app).get(`${base}/wallet`).set('Authorization', authorization(user.id));
}

function redeem(rewardId, requestId) {
  return request(app).post(`${base}/redeem`).set('Authorization', authorization(member.id))
    .send({ rewardId, requestId });
}

async function createPaidOrder() {
  return Order.create({
    orderCode: 'ORD-LOYALTY-01',
    orderType: 'POS_STORE',
    customerId: member._id,
    branchId: new mongoose.Types.ObjectId(),
    items: [{
      productId: new mongoose.Types.ObjectId(), productSkuId: new mongoose.Types.ObjectId(),
      productName: 'Cáp sạc', sku: 'USB-C', quantity: 2, unitPrice: 50000, subtotal: 100000
    }],
    paymentMethod: 'CASH',
    paymentStatus: 'PAID',
    orderStatus: 'COMPLETED',
    completedAt: new Date(),
    totalAmount: 100000
  });
}

async function createReward() {
  const res = await request(app).post(`${base}/admin/rewards`)
    .set('Authorization', authorization(admin.id))
    .send({
      name: 'Phiếu 20.000 đ', pointsCost: 8, discountAmount: 20000,
      minOrderAmount: 100000, validityDays: 30, enabled: true
    });
  expect(res.status).toBe(201);
  return res.body.data.reward._id;
}

test('reconciles orders per owner, earns once and reverses partial returns at the original rate', async () => {
  expect((await request(app).get(`${base}/wallet`)).status).toBe(401);
  expect((await request(app).get(`${base}/admin`).set('Authorization', authorization(member.id))).status).toBe(403);
  expect((await saveProgram()).status).toBe(200);
  const order = await createPaidOrder();

  const firstWallet = await wallet();
  expect(firstWallet.status).toBe(200);
  expect(firstWallet.body.data).toMatchObject({ balance: 10, total: 1 });
  await Promise.all([LoyaltyService.syncOrder(order), LoyaltyService.syncOrder(order)]);
  expect((await wallet(other)).body.data.balance).toBe(0);

  expect((await saveProgram({ spendPerPoint: 5000 })).status).toBe(200);
  await Order.updateOne({ _id: order._id }, { $set: { orderStatus: 'PARTIALLY_RETURNED', refundedAmount: 50000 } });
  await Promise.all([LoyaltyService.syncOrder(order), LoyaltyService.syncOrder(order)]);
  const afterPartial = (await wallet()).body.data;
  expect(afterPartial.balance).toBe(5);
  expect(afterPartial.entries.map(({ type, points }) => [type, points])).toEqual([['ADJUST', -5], ['EARN', 10]]);
});

test('a double-click yields one member-only voucher and an overdraft is blocked atomically', async () => {
  expect((await saveProgram()).status).toBe(200);
  const order = await createPaidOrder();
  await LoyaltyService.syncOrder(order);
  const rewardId = await createReward();
  const requestId = randomUUID();

  const results = await Promise.all([redeem(rewardId, requestId), redeem(rewardId, requestId)]);
  expect(results.map(({ status }) => status)).toEqual([200, 200]);
  const voucherCode = results[0].body.data.entry.voucherCode;
  expect(results[1].body.data.entry.voucherCode).toBe(voucherCode);
  expect(await Promotion.findOne({ code: voucherCode }).lean()).toMatchObject({
    ownerCustomerId: member._id, maxUses: 1, maxUsesPerCustomer: 1, discountValue: 20000
  });
  expect(await Promotion.countDocuments({ ownerCustomerId: member._id })).toBe(1);
  expect((await redeem(rewardId, randomUUID())).body.errorCode).toBe('LOYALTY_INSUFFICIENT_POINTS');

  await Order.updateOne({ _id: order._id }, {
    $set: { orderStatus: 'RETURNED', paymentStatus: 'REFUNDED', refundedAmount: 100000 }
  });
  const recoveredWallet = (await wallet()).body.data;
  expect(recoveredWallet.balance).toBe(-8);
  expect(recoveredWallet.total).toBe(3);
  expect((await LoyaltyAccount.findById(member.id).lean()).entries.filter((entry) => entry.type === 'REDEEM')).toHaveLength(1);
});

test('concurrent redemptions with different keys cannot spend the same balance', async () => {
  expect((await saveProgram()).status).toBe(200);
  await createPaidOrder();
  const rewardId = await createReward();
  await wallet();

  const responses = await Promise.all([redeem(rewardId, randomUUID()), redeem(rewardId, randomUUID())]);
  expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
  expect((await wallet()).body.data).toMatchObject({ balance: 2, total: 2 });
  expect(await Promotion.countDocuments({ ownerCustomerId: member._id })).toBe(1);
});

test('Wave 3 (2C): Khấu trừ trực tiếp giá trị ưu đãi vào tiền hoàn khi khách đã tiêu voucher đổi điểm, và hỗ trợ API quản trị ví điểm', async () => {
  expect((await saveProgram({ spendPerPoint: 100000, minOrderAmount: 500000 })).status).toBe(200);
  // API public program không cần đăng nhập
  const pubProg = await request(app).get(`${base}/program`);
  expect(pubProg.status).toBe(200);
  expect(pubProg.body.data.program).toMatchObject({ enabled: true, spendPerPoint: 100000, minOrderAmount: 500000 });

  const branch = await Branch.create({
    branchCode: 'LOY-Q1', name: 'Chi nhánh Loyalty', phone: '0909998877',
    address: 'Quận 1', location: { coordinates: [106.7, 10.7] }
  });
  const skuId = new mongoose.Types.ObjectId();
  const product = await Product.create({
    name: 'Tai nghe Loyalty', slug: 'tai-nghe-loyalty', brand: 'TechOne',
    categoryId: new mongoose.Types.ObjectId(), isSerialManaged: false,
    skus: [{ _id: skuId, sku: 'LOY-HP-01', price: 1000000 }]
  });
  await BranchInventory.create({ branchId: branch._id, productId: product._id, productSkuId: skuId, quantity: 5 });

  const order = await Order.create({
    orderCode: 'ORD-CLAWBACK-2C', orderType: 'POS_STORE', customerId: member._id, branchId: branch._id,
    items: [{
      productId: product._id, productSkuId: skuId, productName: product.name, sku: 'LOY-HP-01',
      quantity: 1, unitPrice: 1000000, subtotal: 1000000
    }],
    paymentMethod: 'CASH', paymentStatus: 'PAID', orderStatus: 'COMPLETED',
    completedAt: new Date(), totalAmount: 1000000
  });
  await LoyaltyService.syncOrder(order);
  expect((await wallet()).body.data.balance).toBe(10);

  // Tạo phần thưởng 8 điểm = phiếu giảm 200.000đ, và 1 phần thưởng chưa đổi để test xóa
  const rewardRes = await request(app).post(`${base}/admin/rewards`).set('Authorization', authorization(admin.id))
    .send({ name: 'Phiếu 200k', pointsCost: 8, discountAmount: 200000, minOrderAmount: 0, validityDays: 30, enabled: true });
  const unusedRewardRes = await request(app).post(`${base}/admin/rewards`).set('Authorization', authorization(admin.id))
    .send({ name: 'Phiếu chưa dùng', pointsCost: 5, discountAmount: 50000, minOrderAmount: 0, validityDays: 10, enabled: true });
  const rewardId = rewardRes.body.data.reward._id;
  const unusedRewardId = unusedRewardRes.body.data.reward._id;

  // Khách đổi 8 điểm -> nhận voucher -> ĐÃ SỬ DỤNG voucher trên đơn khác (usedCount: 1)
  const redeemed = await redeem(rewardId, randomUUID());
  expect(redeemed.status).toBe(200);
  const usedCode = redeemed.body.data.entry.voucherCode;
  await Promotion.updateOne({ code: usedCode }, { $set: { usedCount: 1 } });
  expect((await wallet()).body.data.balance).toBe(2);

  // Trả đơn gốc 1.000.000đ -> thiếu 8 điểm (10 - 2 = 8 điểm đã tiêu vào phiếu 200.000đ)
  // Kỳ vọng 2C: Khấu trừ 200.000đ vào tiền hoàn -> chỉ hoàn 800.000đ, số dư điểm về 0!
  const retRes = await request(app)
    .post(`/api/v1/orders/${order._id}/return`)
    .set('Authorization', authorization(admin.id))
    .send({
      refundMethod: 'TRANSFER',
      reason: 'Khách trả hàng sau khi đã tiêu voucher đổi điểm',
      items: [{ orderItemId: String(order.items[0]._id), productSkuId: String(skuId), quantity: 1, condition: 'GOOD' }]
    });
  expect(retRes.status).toBe(200);
  expect(retRes.body.data.returnRecord).toMatchObject({
    grossRefundAmount: 1000000,
    loyaltyClawbackPoints: 8,
    loyaltyClawbackAmount: 200000,
    refundAmount: 800000
  });
  expect((await wallet()).body.data.balance).toBe(0);

  // Kiểm tra Admin xóa phần thưởng chưa đổi -> 200, xóa phần thưởng đã đổi -> 409
  expect((await request(app).delete(`${base}/admin/rewards/${unusedRewardId}`).set('Authorization', authorization(admin.id))).status).toBe(200);
  expect((await request(app).delete(`${base}/admin/rewards/${rewardId}`).set('Authorization', authorization(admin.id))).status).toBe(409);

  // Kiểm tra Admin xem danh sách ví & điều chỉnh điểm thủ công có ghi AuditLog
  const accountsRes = await request(app).get(`${base}/admin/accounts`).set('Authorization', authorization(admin.id))
    .query({ search: member.phone });
  expect(accountsRes.status).toBe(200);
  expect(accountsRes.body.data.accounts).toHaveLength(1);

  const adjustRes = await request(app).post(`${base}/admin/accounts/${member._id}/adjust`)
    .set('Authorization', authorization(admin.id))
    .send({ points: 25, reason: 'Tặng điểm bồi hoàn chăm sóc khách hàng' });
  expect(adjustRes.status).toBe(200);
  expect(adjustRes.body.data).toMatchObject({ balanceBefore: 0, balanceAfter: 25, delta: 25 });
  expect((await wallet()).body.data.balance).toBe(25);
  expect(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.LOYALTY_MANUAL_ADJUST, 'target.entityId': member._id })).toBe(1);
});
