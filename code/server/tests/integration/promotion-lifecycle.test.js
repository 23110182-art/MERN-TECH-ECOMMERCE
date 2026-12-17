import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../../src/app.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { BranchInventory } from '../../src/modules/inventory/inventory.model.js';
import { Order } from '../../src/modules/orders/order.model.js';
import { OrderService } from '../../src/modules/orders/order.service.js';
import { Product } from '../../src/modules/products/product.model.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { AuditLog } from '../../src/modules/audit/auditLog.model.js';
import { Promotion, PromotionRedemption } from '../../src/modules/promotions/promotion.model.js';
import { promotionInputSchema, promotionQuoteSchema } from '../../src/modules/promotions/promotion.dto.js';
import { PromotionService } from '../../src/modules/promotions/promotion.service.js';

const id = () => new mongoose.Types.ObjectId();
const branchId = id();
const skuA = id();
const skuB = id();
const categoryId = id();
const items = [
  { productId: id(), productSkuId: skuA, categoryId, quantity: 1, unitPrice: 100_000 },
  { productId: id(), productSkuId: skuB, categoryId, quantity: 1, unitPrice: 200_000 }
];
const makePromotion = (overrides = {}) => Promotion.create({
  name: 'Ưu đãi test',
  trigger: 'CODE',
  code: 'TECH10',
  status: 'ACTIVE',
  discountType: 'FIXED',
  discountValue: 10_000,
  startsAt: new Date(Date.now() - 60_000),
  endsAt: new Date(Date.now() + 60_000),
  ...overrides
});
const quote = (overrides = {}) => PromotionService.quote({ items, branchId, channel: 'ONLINE', ...overrides });

let mongo;
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([Promotion.init(), PromotionRedemption.init()]);
});

afterEach(async () => {
  await Promise.all([Promotion.deleteMany({}), PromotionRedemption.deleteMany({})]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

describe('Discount codes and automatic campaigns', () => {
  it('restricts promotion administration and publishes only active automatic campaigns', async () => {
    await User.create({
      fullName: 'Quản trị ưu đãi', email: 'promo-admin@techone.vn', phone: '0901234512',
      passwordHash: 'PromotionTest123', role: USER_ROLES.SUPER_ADMIN
    });
    const login = await request(app).post('/api/v1/auth/login').send({
      identifier: 'promo-admin@techone.vn', password: 'PromotionTest123'
    });
    expect(login.status).toBe(200);
    const authorization = `Bearer ${login.body.data.accessToken}`;
    const draft = {
      name: 'Giảm 10% phụ kiện', trigger: 'AUTOMATIC', status: 'ACTIVE',
      discountType: 'PERCENT', discountValue: 10,
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 60_000).toISOString()
    };
    expect((await request(app).post('/api/v1/promotions/admin').send(draft)).status).toBe(401);
    const created = await request(app).post('/api/v1/promotions/admin').set('Authorization', authorization).send(draft);
    expect(created.status).toBe(201);
    const campaignId = created.body.data.promotion._id;
    await makePromotion({ code: 'PRIVATE', ownerCustomerId: id() });
    const storefront = await request(app).get('/api/v1/promotions/campaigns');
    expect(storefront.body.data.campaigns.map((campaign) => campaign._id)).toEqual([campaignId]);
    const paused = await request(app).put(`/api/v1/promotions/admin/${campaignId}`).set('Authorization', authorization)
      .send({ ...draft, status: 'PAUSED' });
    expect(paused.status).toBe(200);
    expect((await request(app).get('/api/v1/promotions/campaigns')).body.data.campaigns).toEqual([]);
    expect(await AuditLog.countDocuments({
      'target.entityId': new mongoose.Types.ObjectId(campaignId),
      action: { $in: ['PROMOTION_CREATE', 'PROMOTION_UPDATE'] }
    })).toBe(2);
  });

  it('quotes live SKU pricing and freezes the discount through guest checkout', async () => {
    const branch = await Branch.create({
      branchCode: 'PROMO-TEST', name: 'Chi nhánh thử ưu đãi', phone: '0901234567',
      address: 'Quận 1, TP.HCM', location: { type: 'Point', coordinates: [106.6983, 10.7719] }
    });
    const product = await Product.create({
      name: 'Loa thử ưu đãi', slug: 'loa-thu-uu-dai', brand: 'TechOne', categoryId, isSerialManaged: false,
      skus: [{ sku: 'PROMO-SPEAKER', price: 350_000, salePrice: 300_000 }]
    });
    const sku = product.skus[0];
    const stock = await BranchInventory.create({ branchId: branch._id, productId: product._id, productSkuId: sku._id, quantity: 3 });
    const promotion = await makePromotion({ branchIds: [branch._id], skuIds: [sku._id] });
    const input = { branchId: String(branch._id), items: [{ productId: String(product._id), productSkuId: String(sku._id), quantity: 2 }] };
    const preview = await request(app).post('/api/v1/promotions/quote').send({ ...input, couponCode: 'tech10' });
    expect(preview.status).toBe(200);
    expect(preview.body.data.quote).toMatchObject({ subtotal: 600_000, discountAmount: 10_000, totalAmount: 590_000 });
    const checkout = (couponCode) => request(app).post('/api/v1/orders/b2c/checkout').send({
      ...input, paymentMethod: 'CASH', couponCode,
      shippingAddress: { fullName: 'Khách thử ưu đãi', phone: '0901234567', address: 'Quận 1, TP.HCM' }
    });
    expect((await checkout('INVALID')).status).toBe(400);
    expect((await BranchInventory.findById(stock._id)).quantity).toBe(3);
    const result = await checkout('tech10');
    expect(result.status).toBe(201);
    const order = await Order.findOne({ 'promotion.promotionId': promotion._id });
    expect(order.totalAmount).toBe(590_000);
    expect(order.items[0].promotionDiscountAmount).toBe(10_000);
    expect((await PromotionRedemption.findOne({ orderId: order._id })).status).toBe('RESERVED');
    expect((await BranchInventory.findById(stock._id)).quantity).toBe(1);
    expect((await checkout('tech10')).status).toBe(409);
    expect((await Promotion.findById(promotion._id)).usedCount).toBe(1);

    await User.create({ fullName: 'Quản trị trả hàng', email: 'promo-return@techone.vn', phone: '0901234513',
      passwordHash: 'PromotionTest123', role: USER_ROLES.SUPER_ADMIN });
    const login = await request(app).post('/api/v1/auth/login').send({
      identifier: 'promo-return@techone.vn', password: 'PromotionTest123'
    });
    expect(login.status).toBe(200);
    // Fixture starts from a handed-over order so both return requests exercise the frozen checkout pricing.
    await Order.updateOne({ _id: order._id }, { $set: { orderStatus: 'COMPLETED', paymentStatus: 'PAID' } });
    await PromotionService.commit(order._id);
    const returnOne = () => request(app).post(`/api/v1/orders/${order._id}/return`)
      .set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .send({
        items: [{ orderItemId: String(order.items[0]._id), productSkuId: String(sku._id), quantity: 1, condition: 'GOOD' }],
        refundMethod: 'TRANSFER', reason: 'Trả lại một loa'
      });
    const firstReturn = await returnOne();
    expect(firstReturn.status).toBe(200);
    expect(firstReturn.body.data.returnRecord.refundAmount).toBe(295_000);
    const finalReturn = await returnOne();
    expect(finalReturn.status).toBe(200);
    expect(finalReturn.body.data.returnRecord.refundAmount).toBe(295_000);
    expect((await Order.findById(order._id)).refundedAmount).toBe(590_000);
    expect((await BranchInventory.findById(stock._id)).quantity).toBe(3);

    const pending = await request(app).post('/api/v1/orders/b2c/checkout').send({
      ...input, couponCode: 'tech10', paymentMethod: 'VNPAY',
      shippingAddress: { fullName: 'Khách chờ thanh toán', phone: '0901234568', address: 'Quận 1, TP.HCM' }
    });
    expect(pending.status).toBe(201);
    const pendingOrder = await Order.findById(pending.body.data.order._id);
    const afterExpiry = new Date(pendingOrder.holdExpiresAt.getTime() + 1);
    await Promise.all([OrderService.expireUnpaidCheckouts(afterExpiry), OrderService.expireUnpaidCheckouts(afterExpiry)]);
    expect((await Order.findById(pendingOrder._id)).orderStatus).toBe('CANCELLED');
    expect((await PromotionRedemption.findOne({ orderId: pendingOrder._id })).status).toBe('RELEASED');
    expect((await Promotion.findById(promotion._id)).usedCount).toBe(1);
    expect((await BranchInventory.findById(stock._id)).quantity).toBe(3);
  });

  it('checks branch, channel, SKU and minimum order, and chooses the better automatic discount', async () => {
    await makePromotion({ trigger: 'AUTOMATIC', code: undefined, branchIds: [branchId], channels: ['ONLINE'], skuIds: [skuB],
      discountType: 'PERCENT', discountValue: 12, maxDiscountAmount: 20_000, minOrderAmount: 300_000 });
    await makePromotion({ channels: ['ONLINE'], categoryIds: [categoryId] });
    const result = await quote({ couponCode: 'tech10' });
    expect(result).toMatchObject({ subtotal: 300_000, totalAmount: 280_000, discountAmount: 20_000,
      lineDiscounts: [0, 20_000], applied: { trigger: 'AUTOMATIC' } });
    expect(result.couponMessage).toBeTruthy();
    await expect(quote({ couponCode: 'TECH10', channel: 'POS' })).rejects.toMatchObject({ errorCode: 'COUPON_NOT_APPLICABLE' });
    expect((await quote({ branchId: id() })).discountAmount).toBe(0);
    expect((await quote({ items: [items[1]] })).discountAmount).toBe(0);
  });

  it('limits quota atomically and releases one pending usage exactly once', async () => {
    const promotion = await makePromotion({ maxUses: 1 });
    const priced = await quote({ couponCode: 'TECH10' });
    expect(priced.lineDiscounts).toEqual([3333, 6667]);
    const testOrders = [id(), id()];
    const attempts = await Promise.allSettled(testOrders.map((orderId) => PromotionService.reserve({ quote: priced, orderId })));
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const [reserved] = await PromotionRedemption.find({ promotionId: promotion._id });
    await Promise.all([PromotionService.release(reserved.orderId), PromotionService.release(reserved.orderId)]);
    expect((await Promotion.findById(promotion._id)).usedCount).toBe(0);
    const nextOrder = id();
    await PromotionService.reserve({ quote: await quote({ couponCode: 'TECH10' }), orderId: nextOrder });
    await PromotionService.commit(nextOrder);
    await PromotionService.release(nextOrder);
    expect((await PromotionRedemption.findOne({ orderId: nextOrder })).status).toBe('COMMITTED');
    expect((await Promotion.findById(promotion._id)).usedCount).toBe(1);
  });

  it('recognizes the same guest phone after international formatting and protects private member codes', async () => {
    const customerId = id();
    await makePromotion({ maxUsesPerCustomer: 1 });
    const phone = '0901234567';
    const guestQuote = await quote({ couponCode: 'TECH10', phone });
    await PromotionService.reserve({ quote: guestQuote, orderId: id(), phone });
    await expect(quote({ couponCode: 'TECH10', phone: '+84 901 234 567' })).rejects.toMatchObject({ errorCode: 'COUPON_NOT_APPLICABLE' });
    await makePromotion({ code: 'PRIVATE', ownerCustomerId: customerId });
    await expect(quote({ couponCode: 'PRIVATE', customerId: id() })).rejects.toMatchObject({ errorCode: 'COUPON_NOT_APPLICABLE' });
    await expect(quote({ couponCode: 'PRIVATE', customerId, channel: 'POS' })).rejects.toMatchObject({ errorCode: 'COUPON_NOT_APPLICABLE' });
    expect((await quote({ couponCode: 'PRIVATE', customerId })).discountAmount).toBe(10_000);
  });

  it('checks the revision and time again when reserving', async () => {
    const promotion = await makePromotion();
    const priced = await quote({ couponCode: 'TECH10' });
    await Promotion.updateOne({ _id: promotion._id }, { $inc: { revision: 1 } });
    await expect(PromotionService.reserve({ quote: priced, orderId: id() })).rejects.toMatchObject({ errorCode: 'PROMOTION_CHANGED' });
    await Promotion.updateOne({ _id: promotion._id }, { $set: { endsAt: new Date(Date.now() - 1) } });
    await expect(quote({ couponCode: 'TECH10' })).rejects.toMatchObject({ errorCode: 'COUPON_NOT_APPLICABLE' });
  });

  it('validates schedules and rejects client-supplied unit prices', () => {
    const valid = {
      name: 'Giảm 10%', trigger: 'CODE', code: 'low10', discountType: 'PERCENT', discountValue: 10,
      startsAt: '2026-12-05T08:00:00+07:00', endsAt: '2026-12-06T08:00:00+07:00'
    };
    expect(promotionInputSchema.parse(valid).code).toBe('LOW10');
    expect(promotionInputSchema.safeParse({ ...valid, endsAt: valid.startsAt }).success).toBe(false);
    expect(promotionInputSchema.safeParse({ ...valid, discountValue: 101 }).success).toBe(false);
    expect(promotionQuoteSchema.safeParse({ branchId: String(branchId), items: [
      { productId: String(items[0].productId), productSkuId: String(skuA), unitPrice: 1, quantity: 1 }
    ] }).success).toBe(false);
  });

  it('Wave 2: deletes unused DRAFT promotions, hides private loyalty codes from admin list, and releases redemption on POS void', async () => {
    const admin = await User.create({
      fullName: 'Admin Wave2', email: 'promo-w2@techone.vn', phone: '0901234599',
      passwordHash: 'PromotionTest123', role: USER_ROLES.SUPER_ADMIN
    });
    const login = await request(app).post('/api/v1/auth/login').send({
      identifier: 'promo-w2@techone.vn', password: 'PromotionTest123'
    });
    const authorization = `Bearer ${login.body.data.accessToken}`;

    const draftPromo = await makePromotion({ code: 'DRAFTDEL', status: 'DRAFT' });
    const activePromo = await makePromotion({ code: 'ACTKEEP', status: 'ACTIVE' });
    await makePromotion({ code: 'REWARD-SECRET99', ownerCustomerId: id(), status: 'ACTIVE' });

    // Danh sách quản trị mặc định ẩn mã đổi điểm cá nhân
    const listDefault = await request(app).get('/api/v1/promotions/admin').set('Authorization', authorization);
    expect(listDefault.status).toBe(200);
    expect(listDefault.body.data.promotions.some((p) => p.code === 'REWARD-SECRET99')).toBe(false);

    // Xóa DRAFT chưa dùng -> 200; xóa ACTIVE -> 409
    expect((await request(app).delete(`/api/v1/promotions/admin/${draftPromo._id}`).set('Authorization', authorization)).status).toBe(200);
    expect((await request(app).delete(`/api/v1/promotions/admin/${activePromo._id}`).set('Authorization', authorization)).status).toBe(409);

    // Hủy hóa đơn POS đã hoàn tất (voidCompletedPosOrder) -> nhả lại quota mã giảm giá
    const branch = await Branch.create({
      branchCode: 'POS-VOID-PR', name: 'Chi nhánh Void Promo', phone: '0901234598',
      address: 'Quận 1', location: { type: 'Point', coordinates: [106.7, 10.7] }
    });
    const product = await Product.create({
      name: 'Chuột POS Void', slug: 'chuot-pos-void', brand: 'TechOne', categoryId,
      isSerialManaged: false, skus: [{ sku: 'MOUSE-VOID', price: 200_000, isSerialManaged: false }]
    });
    const sku = product.skus[0];
    await BranchInventory.create({ branchId: branch._id, productId: product._id, productSkuId: sku._id, quantity: 3 });
    const posPromo = await makePromotion({
      code: 'POSVOID1', channels: ['POS'], maxUses: 1, discountValue: 20_000, branchIds: [branch._id]
    });

    const openShiftRes = await request(app).post('/api/v1/shifts/open').set('Authorization', authorization).send({
      branchId: String(branch._id),
      openingBalance: 1_000_000
    });
    expect(openShiftRes.status).toBe(201);

    const posOrderRes = await request(app).post('/api/v1/orders/pos/checkout').set('Authorization', authorization).send({
      branchId: String(branch._id),
      items: [{ productId: String(product._id), productSkuId: String(sku._id), quantity: 1 }],
      paymentMethod: 'CASH',
      couponCode: 'POSVOID1',
      customerInfo: { fullName: 'Khách POS', phone: '0901234500' }
    });
    expect(posOrderRes.status).toBe(201);
    const posOrder = posOrderRes.body.data.order;
    expect((await Promotion.findById(posPromo._id)).usedCount).toBe(1);

    await OrderService.voidCompletedPosOrder(posOrder._id, 'Nhập nhầm đơn tại quầy', {
      id: admin._id.toString(), role: admin.role, fullName: admin.fullName
    });
    expect((await Promotion.findById(posPromo._id)).usedCount).toBe(0);
    expect((await PromotionRedemption.findOne({ orderId: posOrder._id })).status).toBe('RELEASED');

    // Đơn đổi tại POS (processPosExchange) không tự áp ngầm AUTOMATIC promotion lên đơn mới
    const secondPosRes = await request(app).post('/api/v1/orders/pos/checkout').set('Authorization', authorization).send({
      branchId: String(branch._id),
      items: [{ productId: String(product._id), productSkuId: String(sku._id), quantity: 1 }],
      paymentMethod: 'CASH',
      customerInfo: { fullName: 'Khách Đổi POS', phone: '0901234501' }
    });
    expect(secondPosRes.status).toBe(201);
    const origPosOrder = secondPosRes.body.data.order;
    await makePromotion({
      name: 'Auto POS 50k', trigger: 'AUTOMATIC', code: undefined, channels: ['POS'],
      discountValue: 50_000, branchIds: [branch._id]
    });
    const exchangeRes = await request(app).post(`/api/v1/orders/${origPosOrder._id}/pos-exchange`)
      .set('Authorization', authorization)
      .send({
        returnItems: [{ orderItemId: String(origPosOrder.items[0]._id), productSkuId: String(sku._id), quantity: 1, condition: 'GOOD' }],
        newItems: [{ productId: String(product._id), productSkuId: String(sku._id), quantity: 1 }],
        paymentMethod: 'CASH',
        reason: 'Đổi sản phẩm khác tại quầy'
      });
    expect(exchangeRes.status).toBe(200);
    expect(exchangeRes.body.data.newOrder.discountAmount).toBe(0);
    expect(exchangeRes.body.data.newOrder.totalAmount).toBe(200_000);
    expect(exchangeRes.body.data.netDelta).toBe(0);
  });
});
