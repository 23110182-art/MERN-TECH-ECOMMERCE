import request from 'supertest';
import mongoose from 'mongoose';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { Order, ORDER_TYPES, ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS } from '../../src/modules/orders/order.model.js';
import { Serial, SERIAL_STATUS } from '../../src/modules/serials/serial.model.js';
import { Product } from '../../src/modules/products/product.model.js';

setupTestDB();

describe('Order Dispatch & Fulfillment Integration Tests (UC-BM-04 -> UC-BM-06)', () => {
  let adminToken;
  let managerToken;
  let branchQ1;
  let branchTD;
  let testProduct;
  let testSkuId;
  let testSerial;

  beforeEach(async () => {
    // 1. Tạo 2 chi nhánh
    branchQ1 = await Branch.create({
      branchCode: 'BR-DISPATCH-Q1',
      name: 'Chi Nhánh Dispatch Q1',
      address: '100 Lê Lợi, Q1, TP.HCM',
      phone: '0901111111',
      location: { type: 'Point', coordinates: [106.7, 10.7] }
    });

    branchTD = await Branch.create({
      branchCode: 'BR-DISPATCH-TD',
      name: 'Chi Nhánh Dispatch Thủ Đức',
      address: '200 Võ Văn Ngân, Thủ Đức, TP.HCM',
      phone: '0902222222',
      location: { type: 'Point', coordinates: [106.75, 10.85] }
    });

    // 2. Tạo Admin và Manager
    await User.create({
      fullName: 'Super Admin',
      email: 'admin.dispatch@techstore.com',
      phone: '0901000001',
      passwordHash: 'Pass@123',
      role: USER_ROLES.SUPER_ADMIN,
      isActive: true
    });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'admin.dispatch@techstore.com',
      password: 'Pass@123'
    });
    adminToken = adminLogin.body.data.accessToken;

    await User.create({
      fullName: 'Manager Q1',
      email: 'manager.dispatch@techstore.com',
      phone: '0901000002',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchQ1._id,
      isActive: true
    });
    const managerLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'manager.dispatch@techstore.com',
      password: 'Pass@123'
    });
    managerToken = managerLogin.body.data.accessToken;

    // 3. Tạo Product & Sku
    testSkuId = new mongoose.Types.ObjectId();
    testProduct = await Product.create({
      name: 'iPhone 16 Pro Max 256GB',
      slug: 'iphone-16-pro-max-256gb-dispatch',
      brand: 'Apple',
      categoryId: new mongoose.Types.ObjectId(),
      price: 34990000,
      specs: { screen: '6.9 inch' },
      skus: [
        {
          _id: testSkuId,
          sku: 'IP16PM-256-TEST',
          price: 34990000,
          inventoryTracking: true,
          attributes: { color: 'Titanium' }
        }
      ]
    });

    // 4. Tạo Serial IN_STOCK & BranchInventory cho Q1 và Thủ Đức
    const { BranchInventory } = await import('../../src/modules/inventory/inventory.model.js');
    await BranchInventory.insertMany([
      {
        branchId: branchQ1._id,
        productId: testProduct._id,
        productSkuId: testSkuId,
        quantity: 2
      },
      {
        branchId: branchTD._id,
        productId: testProduct._id,
        productSkuId: testSkuId,
        quantity: 2
      }
    ]);

    testSerial = await Serial.create({
      serialNumber: 'SN-TEST-DISPATCH-001',
      productId: testProduct._id,
      productSkuId: testSkuId,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK,
      warrantyMonths: 12
    });
  });

  it('PATCH /api/v1/orders/:id/allocate - Điều phối đơn hàng sang chi nhánh (chặn chi nhánh chưa có tồn kho)', async () => {
    // Tạo đơn B2C PENDING
    const order = await Order.create({
      orderCode: 'ORD-DISPATCH-001',
      orderType: ORDER_TYPES.B2C_ONLINE,
      branchId: branchQ1._id,
      customerInfo: { fullName: 'Khách Test', phone: '0909000999', address: 'HCM' },
      items: [
        {
          productId: testProduct._id,
          productSkuId: testSkuId,
          productName: testProduct.name,
          sku: 'IP16PM-256-TEST',
          quantity: 1,
          unitPrice: 34990000,
          subtotal: 34990000
        }
      ],
      totalAmount: 34990000,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PENDING
    });

    // BRANCH_MANAGER không được tự điều phối chuyển đơn sang chi nhánh khác -> 403
    const mgrForbidden = await request(app)
      .patch(`/api/v1/orders/${order._id}/allocate`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ branchId: branchTD._id.toString() });
    expect(mgrForbidden.status).toBe(403);

    // Điều phối sang chi nhánh chưa có tồn kho -> 409 PRODUCT_OUT_OF_STOCK
    const emptyBranch = await Branch.create({
      branchCode: 'BR-EMPTY-01',
      name: 'CN Không Có Hàng',
      address: 'Bình Dương',
      phone: '0901112233',
      location: { type: 'Point', coordinates: [106.75, 10.98] }
    });
    const outOfStockRes = await request(app)
      .patch(`/api/v1/orders/${order._id}/allocate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ branchId: emptyBranch._id.toString() });
    expect(outOfStockRes.status).toBe(409);

    // Đơn CLICK_COLLECT không được điều phối sang chi nhánh khác -> 400
    const clickCollectOrder = await Order.create({
      orderCode: 'ORD-CLICK-COLLECT-001',
      orderType: ORDER_TYPES.B2C_ONLINE,
      fulfillmentMethod: 'CLICK_COLLECT',
      branchId: branchQ1._id,
      customerInfo: { fullName: 'Khách Click & Collect', phone: '0909000777', address: 'Quận 1' },
      items: [
        {
          productId: testProduct._id,
          productSkuId: testSkuId,
          productName: testProduct.name,
          sku: 'IP16PM-256-TEST',
          quantity: 1,
          unitPrice: 34990000,
          subtotal: 34990000
        }
      ],
      totalAmount: 34990000,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PENDING
    });
    const ccRes = await request(app)
      .patch(`/api/v1/orders/${clickCollectOrder._id}/allocate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ branchId: branchTD._id.toString() });
    expect(ccRes.status).toBe(400);
    expect(ccRes.body.success).toBe(false);
    expect(ccRes.body.message).toMatch(/Click & Collect/i);

    // SUPER_ADMIN điều phối đơn sang CN có tồn kho -> 200
    const res = await request(app)
      .patch(`/api/v1/orders/${order._id}/allocate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ branchId: branchTD._id.toString() });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.order.branchId.toString()).toBe(branchTD._id.toString());
    expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.PROCESSING);
  });

  it('PATCH /api/v1/orders/:id/dispatch - Chỉ giữ Serial và chuyển sang trạng thái sẵn sàng giao', async () => {
    const order = await Order.create({
      orderCode: 'ORD-DISPATCH-002',
      orderType: ORDER_TYPES.B2C_ONLINE,
      branchId: branchQ1._id,
      customerInfo: { fullName: 'Khách Test 2', phone: '0909000888', address: 'HCM' },
      items: [
        {
          productId: testProduct._id,
          productSkuId: testSkuId,
          productName: testProduct.name,
          sku: 'IP16PM-256-TEST',
          quantity: 1,
          unitPrice: 34990000,
          subtotal: 34990000
        }
      ],
      totalAmount: 34990000,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PROCESSING
    });

    const dispatch = (orderStatus) => request(app)
      .patch(`/api/v1/orders/${order._id}/dispatch`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ serials: [testSerial.serialNumber], orderStatus });

    expect((await dispatch(ORDER_STATUS.COMPLETED)).status).toBe(400);
    expect((await dispatch(ORDER_STATUS.SHIPPING)).status).toBe(400);
    expect((await dispatch(ORDER_STATUS.READY_FOR_PICKUP)).status).toBe(400);
    expect((await Serial.findById(testSerial._id)).status).toBe(SERIAL_STATUS.IN_STOCK);

    const res = await dispatch(ORDER_STATUS.READY_FOR_SHIPPING);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.READY_FOR_SHIPPING);

    // Kiểm tra serial đã giữ chỗ RESERVED (bảo hành chỉ kích hoạt khi hoàn tất bàn giao)
    const updatedSerial = await Serial.findOne({ serialNumber: testSerial.serialNumber });
    expect(updatedSerial.status).toBe(SERIAL_STATUS.RESERVED);
    expect(updatedSerial.orderId.toString()).toBe(order._id.toString());
    expect(updatedSerial.warrantyEndDate).toBeNull();
  });

  it('UC-BM07 & UC-BM08: Hỗ trợ đóng gói đơn nhiều dòng sản phẩm (multi-item) và tìm kiếm đơn chi nhánh', async () => {
    const secondSkuId = new mongoose.Types.ObjectId();
    const secondSerial = await Serial.create({
      serialNumber: 'SN-TEST-DISPATCH-002',
      productId: testProduct._id,
      productSkuId: secondSkuId,
      branchId: branchQ1._id,
      status: SERIAL_STATUS.IN_STOCK,
      warrantyMonths: 12
    });

    const multiOrder = await Order.create({
      orderCode: 'ORD-MULTI-BM07',
      orderType: ORDER_TYPES.B2C_ONLINE,
      branchId: branchQ1._id,
      customerInfo: { fullName: 'Nguyễn Đa Sản Phẩm', phone: '0909777666', address: 'Q1, HCM' },
      items: [
        {
          productId: testProduct._id,
          productSkuId: testSkuId,
          productName: 'iPhone 16 Pro Max 256GB',
          sku: 'IP16PM-256-TEST',
          quantity: 1,
          unitPrice: 34990000,
          subtotal: 34990000
        },
        {
          productId: testProduct._id,
          productSkuId: secondSkuId,
          productName: 'iPhone 16 Pro Max 512GB',
          sku: 'IP16PM-512-TEST',
          quantity: 1,
          unitPrice: 40990000,
          subtotal: 40990000
        }
      ],
      totalAmount: 75980000,
      paymentMethod: PAYMENT_METHODS.VNPAY,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.PROCESSING
    });

    const dispatchRes = await request(app)
      .patch(`/api/v1/orders/${multiOrder._id}/dispatch`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        serials: [testSerial.serialNumber, secondSerial.serialNumber],
        orderStatus: ORDER_STATUS.READY_FOR_SHIPPING
      });

    expect(dispatchRes.status).toBe(200);
    const updatedOrder = dispatchRes.body.data.order;
    expect(updatedOrder.items[0].serialsAssigned).toEqual([testSerial.serialNumber]);
    expect(updatedOrder.items[1].serialsAssigned).toEqual([secondSerial.serialNumber]);

    const searchRes = await request(app)
      .get('/api/v1/orders/branch?search=Đa Sản Phẩm')
      .set('Authorization', `Bearer ${managerToken}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.orders.length).toBe(1);
    expect(searchRes.body.data.orders[0].orderCode).toBe('ORD-MULTI-BM07');
  });
});
