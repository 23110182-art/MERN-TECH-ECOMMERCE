import request from 'supertest';
import mongoose from 'mongoose';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { Category } from '../../src/modules/categories/category.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { BranchInventory } from '../../src/modules/inventory/inventory.model.js';
import { Serial, SERIAL_STATUS } from '../../src/modules/serials/serial.model.js';
import { Order, ORDER_TYPES, FULFILLMENT_METHODS, ORDER_STATUS, PAYMENT_STATUS, PAYMENT_METHODS } from '../../src/modules/orders/order.model.js';
import { PosShift, SHIFT_STATUS } from '../../src/modules/shifts/posShift.model.js';

setupTestDB();

describe('Order & POS Checkout Module Integration Tests', () => {
  let superAdminToken;
  let staffAToken;
  let staffBToken;
  let managerAToken;
  let customerToken;
  let customerUser;

  let branchA;
  let branchB;
  let productIpad;
  let skuIpad;

  beforeEach(async () => {
    // 1. Khởi tạo Chi nhánh
    branchA = await Branch.create({
      branchCode: 'BR-ORD-Q1',
      name: 'TechStore Chi Nhánh Quận 1 Flagship',
      address: '123 Lê Lợi, Q1, TP.HCM',
      phone: '0901234567',
      location: { type: 'Point', coordinates: [106.6983, 10.7719] },
      isActive: true
    });

    branchB = await Branch.create({
      branchCode: 'BR-ORD-Q7',
      name: 'TechStore Chi Nhánh Quận 7',
      address: '456 Nguyễn Thị Thập, Q7, TP.HCM',
      phone: '0907654321',
      location: { type: 'Point', coordinates: [106.7218, 10.7324] },
      isActive: true
    });

    // 2. Khởi tạo Danh mục & Sản phẩm
    const category = await Category.create({
      name: 'Tablets',
      slug: 'tablets',
      attributeKeys: ['screen_size', 'storage'],
      isActive: true
    });

    skuIpad = {
      _id: new mongoose.Types.ObjectId(),
      sku: 'IPAD-M2-128-GRY',
      price: 19990000,
      salePrice: 18490000,
      images: ['https://cdn.techstore.vn/ipad-air-m2.jpg'],
      optionValues: [
        { optionName: 'storage', value: '128GB' },
        { optionName: 'color', value: 'Space Gray' }
      ],
      isActive: true
    };

    productIpad = await Product.create({
      name: 'iPad Air 11 M2 2024',
      slug: 'ipad-air-11-m2-2024',
      categoryId: category._id,
      brand: 'Apple',
      description: 'iPad Air chip M2 hiệu năng mạnh mẽ',
      images: ['https://cdn.techstore.vn/ipad-cover.jpg'],
      attributes: [
        { key: 'screen_size', value: '11 inch' },
        { key: 'storage', value: '128GB' }
      ],
      options: [
        { name: 'storage', displayType: 'button', values: ['128GB'] },
        { name: 'color', displayType: 'color_picker', values: ['Space Gray'] }
      ],
      skus: [skuIpad],
      isActive: true
    });

    // 3. Khởi tạo Users
    // 3.1 Super Admin
    await User.create({
      fullName: 'Super Admin',
      email: 'admin.order@techstore.com',
      phone: '0911000999',
      passwordHash: 'Pass@123',
      role: USER_ROLES.SUPER_ADMIN,
      isActive: true
    });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'admin.order@techstore.com',
      password: 'Pass@123'
    });
    superAdminToken = adminLogin.body.data.accessToken;

    // 3.2 Staff at Branch A
    const staffA = await User.create({
      fullName: 'Staff Branch A',
      email: 'staff.order.a@techstore.com',
      phone: '0922000999',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchA._id,
      isActive: true
    });
    await PosShift.create({
      shiftCode: 'SHF-TEST-BRANCH-A',
      branchId: branchA._id,
      cashierId: staffA._id,
      openedAt: new Date(),
      status: SHIFT_STATUS.OPEN,
      openingBalance: 1000000,
      expectedEndingBalance: 1000000
    });
    const staffALogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.order.a@techstore.com',
      password: 'Pass@123'
    });
    staffAToken = staffALogin.body.data.accessToken;

    // 3.3 Staff at Branch B
    await User.create({
      fullName: 'Staff Branch B',
      email: 'staff.order.b@techstore.com',
      phone: '0933000999',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchB._id,
      isActive: true
    });
    const staffBLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.order.b@techstore.com',
      password: 'Pass@123'
    });
    staffBToken = staffBLogin.body.data.accessToken;

    // 3.4 Customer
    customerUser = await User.create({
      fullName: 'Customer Buyer',
      email: 'customer.order@techstore.com',
      phone: '0944000999',
      passwordHash: 'Pass@123',
      role: USER_ROLES.CUSTOMER,
      isActive: true
    });
    const customerLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'customer.order@techstore.com',
      password: 'Pass@123'
    });
    customerToken = customerLogin.body.data.accessToken;

    // 3.5 Manager at Branch A
    await User.create({
      fullName: 'Manager Branch A',
      email: 'manager.order.a@techstore.com',
      phone: '0955000999',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchA._id,
      isActive: true
    });
    const managerALogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'manager.order.a@techstore.com',
      password: 'Pass@123'
    });
    managerAToken = managerALogin.body.data.accessToken;
  });

  describe('POST /api/v1/orders/pos/checkout (Web POS Checkout)', () => {
    let validSerial1;
    let validSerial2;
    let branchBSerial;
    let soldSerial;

    beforeEach(async () => {
      // Tồn kho chi nhánh A: 5 chiếc
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        quantity: 5
      });

      // Tạo các Serial tại Chi nhánh A
      validSerial1 = await Serial.create({
        serialNumber: 'IPAD-SER-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      validSerial2 = await Serial.create({
        serialNumber: 'IPAD-SER-002',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      // Serial tại Chi nhánh B
      branchBSerial = await Serial.create({
        serialNumber: 'IPAD-SER-BRANCH-B',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchB._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      // Serial đã bán
      soldSerial = await Serial.create({
        serialNumber: 'IPAD-SER-ALREADY-SOLD',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.SOLD,
        soldAt: new Date()
      });
    });

    test('Happy Path: Thu ngân quầy bán 2 máy kèm 2 Serial hợp lệ -> HTTP 201, trừ kho, kích hoạt bảo hành', async () => {
      const payload = {
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 2,
            serialsAssigned: [validSerial1.serialNumber, validSerial2.serialNumber]
          }
        ],
        paymentMethod: PAYMENT_METHODS.CASH,
        customerInfo: {
          fullName: 'Nguyen Van Khach',
          phone: '0988111222'
        }
      };

      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.orderType).toBe(ORDER_TYPES.POS_STORE);
      expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.COMPLETED);
      expect(res.body.data.order.paymentStatus).toBe(PAYMENT_STATUS.PAID);
      expect(res.body.data.order.totalAmount).toBe(skuIpad.salePrice * 2);
      expect(res.body.data.order.orderCode).toMatch(/^ORD-\d{8}-[A-F0-9]{4}$/);

      // Xác nhận tồn kho Branch A bị trừ từ 5 xuống 3
      const updatedInv = await BranchInventory.findOne({
        branchId: branchA._id,
        productSkuId: skuIpad._id
      });
      expect(updatedInv.quantity).toBe(3);

      // Xác nhận cả 2 serial chuyển sang SOLD và có hạn bảo hành 1 năm
      const serial1InDb = await Serial.findOne({ serialNumber: validSerial1.serialNumber });
      expect(serial1InDb.status).toBe(SERIAL_STATUS.SOLD);
      expect(serial1InDb.soldAt).toBeDefined();
      expect(serial1InDb.warrantyEndDate).toBeDefined();
      expect(serial1InDb.orderId.toString()).toBe(res.body.data.order._id.toString());
    });

    test('Negative Path - Serial Sai Chi Nhánh: Quét mã Serial thuộc chi nhánh B tại quầy chi nhánh A -> Bị từ chối với HTTP 400', async () => {
      const payload = {
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 1,
            serialsAssigned: [branchBSerial.serialNumber]
          }
        ],
        paymentMethod: PAYMENT_METHODS.CASH
      };

      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(payload);

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');

      // Tồn kho không bị trừ
      const inv = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });
      expect(inv.quantity).toBe(5);
    });

    test('Negative Path - Serial Đã Bán: Quét mã Serial có trạng thái SOLD -> Bị chặn với HTTP 400', async () => {
      const payload = {
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 1,
            serialsAssigned: [soldSerial.serialNumber]
          }
        ],
        paymentMethod: PAYMENT_METHODS.CASH
      };

      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(payload);

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('INVALID_SERIAL_STATUS');
    });

    test('Negative Path - Thiếu Serial (E2): Sản phẩm quản lý Serial nhưng không gán đủ Serial -> HTTP 400 SERIAL_COUNT_MISMATCH', async () => {
      const payload = {
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 1,
            serialsAssigned: []
          }
        ],
        paymentMethod: PAYMENT_METHODS.CASH
      };

      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(payload);

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('SERIAL_COUNT_MISMATCH');
    });

    test('Security / RBAC: Khách hàng CUSTOMER không thể gọi endpoint quầy POS', async () => {
      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          items: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1 }]
        });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('FORBIDDEN');
    });

    test('Happy Path: Thanh toán POS bằng Chuyển khoản VietQR (BANK_TRANSFER) -> 201 COMPLETED & PAID', async () => {
      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [validSerial1.serialNumber]
            }
          ],
          paymentMethod: PAYMENT_METHODS.BANK_TRANSFER
        });

      expect(res.status).toBe(201);
      expect(res.body.data.order.paymentMethod).toBe(PAYMENT_METHODS.BANK_TRANSFER);
      expect(res.body.data.order.paymentStatus).toBe(PAYMENT_STATUS.PAID);
      expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.COMPLETED);
    });
  });

  describe('POST /api/v1/orders/b2c/checkout (B2C Online Checkout)', () => {
    beforeEach(async () => {
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        quantity: 3
      });
    });

    test('Happy Path: Khách hàng đặt mua B2C thành công -> Trừ kho trước (Virtual Holding), Order PENDING', async () => {
      const payload = {
        branchId: branchA._id.toString(),
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 2
          }
        ],
        shippingAddress: {
          fullName: 'Khach Hang B2C',
          phone: '0977888999',
          address: '99 Tran Hung Dao, Q1'
        },
        paymentMethod: PAYMENT_METHODS.VNPAY
      };

      const res = await request(app)
        .post('/api/v1/orders/b2c/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.orderType).toBe(ORDER_TYPES.B2C_ONLINE);
      expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.PENDING);
      expect(res.body.data.order.paymentStatus).toBe(PAYMENT_STATUS.PENDING);
      expect(res.body.data.order.customerId.toString()).toBe(customerUser._id.toString());

      // Tồn kho giảm từ 3 xuống 1
      const inv = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });
      expect(inv.quantity).toBe(1);
    });

    test('Negative Path: Đặt số lượng vượt quá tồn kho chi nhánh -> HTTP 409 Conflict', async () => {
      const payload = {
        branchId: branchA._id.toString(),
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 10 // Chỉ còn 3
          }
        ],
        shippingAddress: {
          fullName: 'Khach Hang B2C',
          phone: '0977888999',
          address: '99 Tran Hung Dao'
        },
        paymentMethod: PAYMENT_METHODS.STRIPE
      };

      const res = await request(app)
        .post('/api/v1/orders/b2c/checkout')
        .send(payload);

      expect(res.status).toBe(409);
      expect(res.body.errorCode).toBe('PRODUCT_OUT_OF_STOCK');

      // Tồn kho giữ nguyên 3
      const inv = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });
      expect(inv.quantity).toBe(3);
    });

    test('Happy Path: Khách hàng đặt mua B2C với phương thức CASH (COD) -> HTTP 201, paymentMethod: CASH', async () => {
      const payload = {
        branchId: branchA._id.toString(),
        items: [
          {
            productId: productIpad._id.toString(),
            productSkuId: skuIpad._id.toString(),
            quantity: 1
          }
        ],
        shippingAddress: {
          fullName: 'Khách COD',
          phone: '0977111222',
          address: '100 Lê Duẩn, Q1'
        },
        paymentMethod: PAYMENT_METHODS.CASH
      };

      const res = await request(app)
        .post('/api/v1/orders/b2c/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.paymentMethod).toBe(PAYMENT_METHODS.CASH);
      expect(res.body.data.order.paymentStatus).toBe(PAYMENT_STATUS.PENDING);
    });
  });

  describe('RACE CONDITION SIMULATION TEST (Core TC2.1 & TC2.2 Zero Overselling)', () => {
    test('Simultaneous Checkout Race Condition: 2 đơn hàng tranh chấp 1 sản phẩm cuối cùng -> Chính xác 1 đơn thành công, 1 đơn 409, kho = 0', async () => {
      // 1. Chuẩn bị kho: Chỉ còn duy nhất 1 sản phẩm
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        quantity: 1
      });

      const serialSingle = await Serial.create({
        serialNumber: 'IPAD-LAST-UNIT',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      // 2. Chuẩn bị 2 request đồng thời:
      // Request 1: POS Checkout
      const posReq = request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [serialSingle.serialNumber]
            }
          ],
          paymentMethod: PAYMENT_METHODS.CASH
        });

      // Request 2: B2C Checkout
      const b2cReq = request(app)
        .post('/api/v1/orders/b2c/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          branchId: branchA._id.toString(),
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1
            }
          ],
          shippingAddress: {
            fullName: 'Khach Tranh Chap',
            phone: '0912345678',
            address: 'Dia chi test'
          },
          paymentMethod: PAYMENT_METHODS.VNPAY
        });

      // 3. Kích hoạt đồng thời bằng Promise.all
      const [res1, res2] = await Promise.all([posReq, b2cReq]);

      const statuses = [res1.status, res2.status].sort();

      // Assertions
      // Một request phải thành công (201) và một request bị từ chối do hết hàng (409)
      expect(statuses).toEqual([201, 409]);

      // Tồn kho cuối cùng trong Database bằng đúng 0, tuyệt đối không bị âm
      const finalInv = await BranchInventory.findOne({
        branchId: branchA._id,
        productSkuId: skuIpad._id
      });
      expect(finalInv.quantity).toBe(0);

      // Tổng số đơn hàng được tạo thành công là 1
      const totalOrdersCreated = await Order.countDocuments();
      expect(totalOrdersCreated).toBe(1);
    });
  });

  describe('Order Management & Queries (Security & Scoping)', () => {
    let orderBranchA;

    beforeEach(async () => {
      orderBranchA = await Order.create({
        orderCode: 'ORD-20260930-AAAA',
        orderType: ORDER_TYPES.POS_STORE,
        branchId: branchA._id,
        staffId: new mongoose.Types.ObjectId(),
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: 18490000,
            subtotal: 18490000,
            serialsAssigned: ['SER-A']
          }
        ],
        totalAmount: 18490000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.COMPLETED
      });

      await Order.create({
        orderCode: 'ORD-20260930-BBBB',
        orderType: ORDER_TYPES.POS_STORE,
        branchId: branchB._id,
        staffId: new mongoose.Types.ObjectId(),
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: 18490000,
            subtotal: 18490000,
            serialsAssigned: ['SER-B']
          }
        ],
        totalAmount: 18490000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.COMPLETED
      });
    });

    test('Data Scoping: Staff Chi nhánh A gọi GET /orders/branch chỉ thấy đơn hàng của Chi nhánh A', async () => {
      const res = await request(app)
        .get('/api/v1/orders/branch')
        .set('Authorization', `Bearer ${staffAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.orders.length).toBe(1);
      expect(res.body.data.orders[0].orderCode).toBe('ORD-20260930-AAAA');

      // Staff Chi nhánh B chỉ thấy đơn hàng của Chi nhánh B
      const resB = await request(app)
        .get('/api/v1/orders/branch')
        .set('Authorization', `Bearer ${staffBToken}`);

      expect(resB.status).toBe(200);
      expect(resB.body.data.orders.length).toBe(1);
      expect(resB.body.data.orders[0].orderCode).toBe('ORD-20260930-BBBB');
    });

    test('Super Admin: Xem toàn bộ đơn hàng của tất cả chi nhánh', async () => {
      const res = await request(app)
        .get('/api/v1/orders/branch')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.orders.length).toBe(2);
    });

    test('Happy Path: Tra cứu chi tiết đơn hàng qua mã orderCode', async () => {
      const res = await request(app)
        .get(`/api/v1/orders/${orderBranchA.orderCode}`)
        .set('Authorization', `Bearer ${staffAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.orderCode).toBe('ORD-20260930-AAAA');
      expect(res.body.data.order.items.length).toBe(1);
    });

    test('Negative Path: Tra cứu orderCode không tồn tại -> HTTP 404', async () => {
      const res = await request(app)
        .get('/api/v1/orders/ORD-NON-EXISTENT')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(404);
      expect(res.body.errorCode).toBe('ORDER_NOT_FOUND');
    });

    test('Customer Order History: Khách hàng gọi GET /my-orders chỉ thấy đơn của chính mình', async () => {
      // Gán customerId cho 1 đơn B2C
      await Order.create({
        orderCode: 'ORD-20260930-MY01',
        orderType: ORDER_TYPES.B2C_ONLINE,
        branchId: branchA._id,
        customerId: customerUser._id,
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: 18490000,
            subtotal: 18490000,
            serialsAssigned: []
          }
        ],
        totalAmount: 18490000,
        paymentMethod: PAYMENT_METHODS.VNPAY,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.PROCESSING
      });

      const res = await request(app)
        .get('/api/v1/orders/my-orders')
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.orders.length).toBe(1);
      expect(res.body.data.orders[0].orderCode).toBe('ORD-20260930-MY01');
    });
  });

  describe('GET /api/v1/orders/track (Public Order Tracking)', () => {
    let trackedOrder;

    beforeEach(async () => {
      trackedOrder = await Order.create({
        orderCode: 'ORD-B2C-TRACK01',
        orderType: ORDER_TYPES.B2C_ONLINE,
        branchId: branchA._id,
        customerId: null,
        customerInfo: {
          fullName: 'Nguyễn Văn A',
          phone: '0988776655',
          address: '123 Nguyễn Huệ, Q1'
        },
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: 18490000,
            subtotal: 18490000,
            serialsAssigned: []
          }
        ],
        totalAmount: 18490000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PENDING,
        orderStatus: ORDER_STATUS.PENDING
      });
    });

    test('Happy Path: Khách vãng lai tra cứu đơn hàng bằng orderCode + phone chính xác -> HTTP 200, masked phone, không cần token', async () => {
      const res = await request(app)
        .get('/api/v1/orders/track')
        .query({
          orderCode: 'ORD-B2C-TRACK01',
          phone: '0988776655'
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.orderCode).toBe('ORD-B2C-TRACK01');
      expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.PENDING);
      expect(res.body.data.order.customerInfo.fullName).toBe('Nguyễn Văn A');
      expect(res.body.data.order.customerInfo.phone).toBe('098****655');
      expect(res.body.data.order.items.length).toBe(1);
      expect(res.body.data.order.branch.name).toBe(branchA.name);
    });

    test('Negative Path: Tra cứu với số điện thoại sai -> HTTP 404 ORDER_NOT_FOUND', async () => {
      const res = await request(app)
        .get('/api/v1/orders/track')
        .query({
          orderCode: 'ORD-B2C-TRACK01',
          phone: '0911223344'
        });

      expect(res.status).toBe(404);
      expect(res.body.errorCode).toBe('ORDER_NOT_FOUND');
    });

    test('Negative Path: Thiếu tham số hoặc phone không đúng định dạng VN -> HTTP 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .get('/api/v1/orders/track')
        .query({
          orderCode: 'ORD-B2C-TRACK01',
          phone: '123'
        });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('VALIDATION_ERROR');
    });
  });

  describe('Click & Collect Pickup: Handover & Cancellation Module Tests', () => {
    let clickCollectOrder;
    let pickupSerial;
    beforeEach(async () => {
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        quantity: 5
      });

      pickupSerial = await Serial.create({
        serialNumber: 'SR-CC-PICKUP-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      clickCollectOrder = await Order.create({
        orderCode: 'ORD-B2C-CC-001',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchA._id,
        customerId: customerUser._id,
        customerInfo: {
          fullName: 'Trần Khách Lấy Quầy',
          phone: '0988112233',
          address: '[Nhận tại cửa hàng] Chi nhánh Quận 1 Flagship'
        },
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: 18490000,
            subtotal: 18490000,
            serialsAssigned: ['SR-CC-PICKUP-001']
          }
        ],
        totalAmount: 18490000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PENDING,
        orderStatus: ORDER_STATUS.READY_FOR_PICKUP
      });
    });

    test('Happy Path: Nhân viên quầy (STAFF) bàn giao máy và thu tiền -> HTTP 200, COMPLETED, PAID, kích hoạt bảo hành', async () => {
      const res = await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.COMPLETED);
      expect(res.body.data.order.paymentStatus).toBe(PAYMENT_STATUS.PAID);
      expect(res.body.data.order.staffId).toBeDefined();
      expect(res.body.data.order.staffId.email).toBe('staff.order.a@techstore.com');

      const updatedSerial = await Serial.findOne({ serialNumber: 'SR-CC-PICKUP-001' });
      expect(updatedSerial.status).toBe(SERIAL_STATUS.SOLD);
      expect(updatedSerial.soldAt).toBeDefined();
      expect(updatedSerial.warrantyEndDate).toBeDefined();
    });

    test('Cross-Branch Security: Staff chi nhánh B không được phép bàn giao đơn hàng chi nhánh A -> HTTP 403', async () => {
      const res = await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/complete`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({});

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');
    });

    test('Happy Path: Quản lý chi nhánh (BRANCH_MANAGER) hủy đơn hàng giữ máy không đến nhận -> HTTP 200, hoàn kho, Serial quay lại IN_STOCK', async () => {
      const invBefore = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });
      const initialStock = invBefore.quantity;

      const res = await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/cancel`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ reason: 'Khách hàng quá 24h không đến lấy máy' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.order.orderStatus).toBe(ORDER_STATUS.CANCELLED);
      expect(res.body.data.order.cancellationReason).toBe('Khách hàng quá 24h không đến lấy máy');

      const invAfter = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });
      expect(invAfter.quantity).toBe(initialStock + 1);

      const s = await Serial.findOne({ serialNumber: 'SR-CC-PICKUP-001' });
      expect(s.status).toBe(SERIAL_STATUS.IN_STOCK);
      expect(s.soldAt).toBeNull();
      expect(s.warrantyEndDate).toBeNull();
      expect(s.orderId).toBeNull();
    });

    test('Security / RBAC: Staff không được quyền hủy đơn hàng giữ máy (chỉ Quản lý hoặc Admin) -> HTTP 403', async () => {
      const res = await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/cancel`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ reason: 'Nhân viên muốn tự hủy' });

      expect(res.status).toBe(403);
    });

    test('Không hoàn tất đơn nhận tại quầy khi VNPay chưa xác nhận', async () => {
      await Order.updateOne({ _id: clickCollectOrder._id }, { $set: { paymentMethod: PAYMENT_METHODS.VNPAY } });
      const response = await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ paymentMethod: PAYMENT_METHODS.CASH });
      expect(response.status).toBe(409);
      expect(response.body.errorCode).toBe('ORDER_PAYMENT_PENDING');
      expect((await Order.findById(clickCollectOrder._id)).orderStatus).toBe(ORDER_STATUS.READY_FOR_PICKUP);
    });

    test('Negative Path: Không thể hủy đơn hàng đã COMPLETED -> HTTP 400', async () => {
      await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({});

      const res = await request(app)
        .patch(`/api/v1/orders/${clickCollectOrder._id}/cancel`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ reason: 'Muốn hủy sau khi đã bàn giao' });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('CANNOT_CANCEL_COMPLETED_ORDER');
    });

    test('Happy Path: Đơn B2C Click & Collect từ PENDING hoàn tất trực tiếp tại quầy POS kèm Serial & BANK_TRANSFER', async () => {
      const directSerial = await Serial.create({
        serialNumber: 'SR-CC-POS-DIRECT-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const pickupRes = await request(app)
        .post('/api/v1/orders/b2c/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          branchId: branchA._id.toString(),
          items: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1 }],
          shippingAddress: {
            fullName: 'Khach Click Collect',
            phone: '0977888999',
            address: 'Nhận tại Chi nhánh A'
          },
          paymentMethod: PAYMENT_METHODS.CASH,
          fulfillmentMethod: 'CLICK_COLLECT'
        });
      expect(pickupRes.status).toBe(201);
      const created = pickupRes.body.data.order;
      expect(created.fulfillmentMethod).toBe('CLICK_COLLECT');

      const completeRes = await request(app)
        .patch(`/api/v1/orders/${created._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serials: [directSerial.serialNumber],
          paymentMethod: PAYMENT_METHODS.BANK_TRANSFER
        });
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.data.order.orderStatus).toBe(ORDER_STATUS.COMPLETED);
      expect(completeRes.body.data.order.paymentMethod).toBe(PAYMENT_METHODS.BANK_TRANSFER);
      expect(completeRes.body.data.order.paymentStatus).toBe(PAYMENT_STATUS.PAID);
    });

    test('Happy Path: Tab C&C trên POS chỉnh sửa items (đổi/mua thêm) -> đối trừ tồn kho chênh lệch & cập nhật tổng tiền', async () => {
      const extraSerial = await Serial.create({
        serialNumber: 'SR-CC-EXTRA-02',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const pickupRes = await request(app)
        .post('/api/v1/orders/b2c/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          branchId: branchA._id.toString(),
          items: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1 }],
          shippingAddress: {
            fullName: 'Khach Mua Them',
            phone: '0977888999',
            address: 'Nhận tại Chi nhánh A'
          },
          paymentMethod: PAYMENT_METHODS.CASH,
          fulfillmentMethod: 'CLICK_COLLECT'
        });
      const created = pickupRes.body.data.order;
      const invAfterHold = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });

      // Trên POS khách lấy thêm 1 máy nữa (quantity: 2)
      const completeRes = await request(app)
        .patch(`/api/v1/orders/${created._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 2,
              serialsAssigned: ['SR-CC-PICKUP-001', extraSerial.serialNumber]
            }
          ],
          paymentMethod: PAYMENT_METHODS.CASH
        });

      expect(completeRes.status).toBe(200);
      expect(completeRes.body.data.order.totalAmount).toBe(created.totalAmount * 2);
      const invAfterComplete = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id });
      expect(invAfterComplete.quantity).toBe(invAfterHold.quantity - 1);
    });

    test('Chuẩn hóa bảo hành: dispatchOrder chỉ giữ Serial (RESERVED, warrantyEndDate = null), completeOrder mới kích hoạt SOLD + warrantyEndDate', async () => {
      const dispatchSerial = await Serial.create({
        serialNumber: 'SR-DISP-RESV-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const b2cRes = await request(app)
        .post('/api/v1/orders/b2c/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          branchId: branchA._id.toString(),
          fulfillmentMethod: 'CLICK_COLLECT',
          paymentMethod: PAYMENT_METHODS.CASH,
          shippingAddress: { fullName: 'Khách Dispatch Test', phone: '0912345001', address: 'Quầy Q1' },
          items: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1 }]
        });
      expect(b2cRes.status).toBe(201);
      const orderId = b2cRes.body.data.order._id;

      const dispatchRes = await request(app)
        .patch(`/api/v1/orders/${orderId}/dispatch`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serials: [dispatchSerial.serialNumber], orderStatus: ORDER_STATUS.READY_FOR_PICKUP });
      expect(dispatchRes.status).toBe(200);

      const serialAfterDispatch = await Serial.findOne({ serialNumber: dispatchSerial.serialNumber });
      expect(serialAfterDispatch.status).toBe(SERIAL_STATUS.RESERVED);
      expect(serialAfterDispatch.warrantyEndDate).toBeNull();

      const completeRes = await request(app)
        .patch(`/api/v1/orders/${orderId}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ paymentMethod: PAYMENT_METHODS.CASH });
      expect(completeRes.status).toBe(200);

      const serialAfterComplete = await Serial.findOne({ serialNumber: dispatchSerial.serialNumber });
      expect(serialAfterComplete.status).toBe(SERIAL_STATUS.SOLD);
      expect(serialAfterComplete.warrantyEndDate).not.toBeNull();
    });

    test('POST /api/v1/orders/:id/pos-exchange: Đổi/Trả hàng trên Tab POS (trả máy cũ -> RETURNED, sinh đơn POS mới -> COMPLETED)', async () => {
      const oldSerial = await Serial.create({
        serialNumber: 'SR-EXCH-OLD-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });
      const newSerial = await Serial.create({
        serialNumber: 'SR-EXCH-NEW-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const posRes = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.CASH,
          customerInfo: { fullName: 'Khách Đổi Trả POS', phone: '0987000111' },
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [oldSerial.serialNumber]
            }
          ]
        });
      expect(posRes.status).toBe(201);
      const origOrder = posRes.body.data.order;

      const exRes = await request(app)
        .post(`/api/v1/orders/${origOrder._id}/pos-exchange`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          returnItems: [
            {
              orderItemId: origOrder.items[0]._id,
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              condition: 'GOOD',
              serialsReturned: [oldSerial.serialNumber]
            }
          ],
          newItems: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [newSerial.serialNumber]
            }
          ],
          paymentMethod: PAYMENT_METHODS.CASH,
          reason: 'Khách đổi máy mới tại quầy POS'
        });

      expect(exRes.status).toBe(200);
      expect(exRes.body.data.originalOrder.orderStatus).toBe(ORDER_STATUS.RETURNED);
      expect(exRes.body.data.newOrder.orderStatus).toBe(ORDER_STATUS.COMPLETED);
      expect(exRes.body.data.netDelta).toBe(0);

      const oldSerialAfter = await Serial.findOne({ serialNumber: oldSerial.serialNumber });
      const newSerialAfter = await Serial.findOne({ serialNumber: newSerial.serialNumber });
      expect(oldSerialAfter.status).toBe(SERIAL_STATUS.IN_STOCK);
      expect(newSerialAfter.status).toBe(SERIAL_STATUS.SOLD);
    });

    test('Negative Path - Chưa mở ca bán hàng: Staff chi nhánh B thanh toán POS khi chưa mở ca -> HTTP 400 SHIFT_NOT_OPEN', async () => {
      const noShiftSerial = await Serial.create({
        serialNumber: 'SR-NOSHIFT-B-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchB._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({
          branchId: branchB._id.toString(),
          paymentMethod: PAYMENT_METHODS.CASH,
          customerInfo: { fullName: 'Khách Chi nhánh B', phone: '0911222333' },
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [noShiftSerial.serialNumber]
            }
          ]
        });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('SHIFT_NOT_OPEN');
    });

    test('Hoàn tiền ròng > 5.000.000đ trên POS bởi STAFF -> 202 approvalPending, Manager duyệt -> tự thực thi RETURNED', async () => {
      const highRetSerial = await Serial.create({
        serialNumber: 'SR-HIGH-RET-001',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const saleRes = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.CASH,
          customerInfo: { fullName: 'Khách Hoàn > 5tr', phone: '0988111222' },
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [highRetSerial.serialNumber]
            }
          ]
        });
      expect(saleRes.status).toBe(201);
      const origOrd = saleRes.body.data.order;

      const reqRes = await request(app)
        .post(`/api/v1/orders/${origOrd._id}/pos-exchange`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          returnItems: [
            {
              orderItemId: origOrd.items[0]._id,
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              condition: 'GOOD',
              serialsReturned: [highRetSerial.serialNumber]
            }
          ],
          newItems: [],
          paymentMethod: PAYMENT_METHODS.CASH,
          reason: 'Khách trả lại toàn bộ máy > 5tr tại POS'
        });

      expect(reqRes.status).toBe(202);
      expect(reqRes.body.data.approvalPending).toBe(true);
      const approvalId = reqRes.body.data.request._id;

      const approveRes = await request(app)
        .patch(`/api/v1/approvals/${approvalId}/approve`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ reviewNote: 'Đã kiểm tra máy nguyên vẹn, duyệt hoàn tiền' });

      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.request.status).toBe('APPROVED');

      const updatedOrig = await Order.findById(origOrd._id);
      expect(updatedOrig.orderStatus).toBe(ORDER_STATUS.RETURNED);
      const serialAfter = await Serial.findOne({ serialNumber: highRetSerial.serialNumber });
      expect(serialAfter.status).toBe(SERIAL_STATUS.IN_STOCK);
    });
  });

  describe('Wave 2: POS Discount, Shift Cash Sync & CRM Auto-Link', () => {
    beforeEach(async () => {
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        quantity: 5
      });
    });

    test('Thu ngân áp dụng discountAmount hợp lệ (<= 5% & <= 500k) -> tổng đơn & PosShift.cashSales khớp sau giảm giá', async () => {
      const ser = await Serial.create({
        serialNumber: 'SR-W2-DISC-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const discountVal = Math.min(200000, Math.floor(skuIpad.salePrice * 0.05));
      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.CASH,
          discountAmount: discountVal,
          customerInfo: { fullName: 'Khách Giảm Giá', phone: '0911223344' },
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [ser.serialNumber]
            }
          ]
        });

      expect(res.status).toBe(201);
      const ord = res.body.data.order;
      expect(ord.discountAmount).toBe(discountVal);
      expect(ord.totalAmount).toBe(skuIpad.salePrice - discountVal);

      const shift = await PosShift.findOne({ branchId: branchA._id, status: SHIFT_STATUS.OPEN });
      expect(shift.cashSales).toBe(skuIpad.salePrice - discountVal);
    });

    test('Thu ngân giảm giá vượt hạn mức 5% / 500k -> 403 DISCOUNT_LIMIT_EXCEEDED', async () => {
      const ser = await Serial.create({
        serialNumber: 'SR-W2-DISC-02',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const excessiveDiscount = Math.min(500000, Math.floor(skuIpad.salePrice * 0.05)) + 50000;
      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.CASH,
          discountAmount: excessiveDiscount,
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [ser.serialNumber]
            }
          ]
        });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('DISCOUNT_LIMIT_EXCEEDED');
    });

    test('POS Checkout với SĐT khách hàng đã có tài khoản -> tự động liên kết customerId', async () => {
      const ser = await Serial.create({
        serialNumber: 'SR-W2-CRM-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const res = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
          customerInfo: { fullName: customerUser.fullName, phone: customerUser.phone },
          items: [
            {
              productId: productIpad._id.toString(),
              productSkuId: skuIpad._id.toString(),
              quantity: 1,
              serialsAssigned: [ser.serialNumber]
            }
          ]
        });

      expect(res.status).toBe(201);
      expect(res.body.data.order.customerId).toBe(customerUser._id.toString());
    });
  });

  describe('Wave 3: Click & Collect, Exchange & Return Guards', () => {
    beforeEach(async () => {
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        quantity: 5
      });
    });

    test('completeOrder chặn Serial chi nhánh khác (CROSS_BRANCH_ACCESS_DENIED) và chặn bàn giao thiếu Serial (SERIAL_COUNT_MISMATCH)', async () => {
      const serB = await Serial.create({
        serialNumber: 'SR-W3-BRB-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchB._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const ccOrd = await Order.create({
        orderCode: 'ORD-W3-CC-01',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchA._id,
        customerInfo: { fullName: 'Khách C&C W3', phone: '0909888777' },
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: skuIpad.salePrice,
            subtotal: skuIpad.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: skuIpad.salePrice,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PENDING,
        orderStatus: ORDER_STATUS.PROCESSING
      });

      // 1. Không truyền serials trên sản phẩm isSerialManaged -> 400 SERIAL_COUNT_MISMATCH
      const resNoSerial = await request(app)
        .patch(`/api/v1/orders/${ccOrd._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({});
      expect(resNoSerial.status).toBe(400);
      expect(resNoSerial.body.errorCode).toBe('SERIAL_COUNT_MISMATCH');

      // 2. Truyền Serial thuộc chi nhánh B -> 400 CROSS_BRANCH_ACCESS_DENIED
      const resCrossSerial = await request(app)
        .patch(`/api/v1/orders/${ccOrd._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serials: [serB.serialNumber] });
      expect(resCrossSerial.status).toBe(400);
      expect(resCrossSerial.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');
    });

    test('completeOrder chặn STAFF sửa giỏ đơn PAID gây hoàn tiền chênh lệch > 5tr (403 APPROVAL_REQUIRED)', async () => {
      const cheapProd = await Product.create({
        name: 'Chuột Không Dây W3',
        slug: 'chuot-khong-day-w3',
        brand: 'Logitech',
        categoryId: productIpad.categoryId,
        isSerialManaged: false,
        skus: [{ sku: 'W3-MOUSE-01', variantName: 'Đen', price: 500000, salePrice: 500000, costPrice: 300000, isActive: true }]
      });
      const cheapSku = cheapProd.skus[0];
      await BranchInventory.create({ branchId: branchA._id, productId: cheapProd._id, productSkuId: cheapSku._id, quantity: 5 });

      const paidCcOrd = await Order.create({
        orderCode: 'ORD-W3-CC-PAID-01',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchA._id,
        customerInfo: { fullName: 'Khách Đã Trả Online', phone: '0909888666' },
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: skuIpad.salePrice,
            subtotal: skuIpad.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: skuIpad.salePrice,
        paymentMethod: PAYMENT_METHODS.VNPAY,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.READY_FOR_PICKUP
      });

      const res = await request(app)
        .patch(`/api/v1/orders/${paidCcOrd._id}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          paymentMethod: PAYMENT_METHODS.CASH,
          items: [{ productId: cheapProd._id.toString(), productSkuId: cheapSku._id.toString(), quantity: 1, serialsAssigned: [] }]
        });
      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('APPROVAL_REQUIRED');
    });

    test('dispatchOrder chặn đơn đã COMPLETED/CANCELLED (400 INVALID_ORDER_STATUS)', async () => {
      const doneOrd = await Order.create({
        orderCode: 'ORD-W3-DONE-01',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchA._id,
        customerInfo: { fullName: 'Khách Đã Xong', phone: '0909888555' },
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: skuIpad.salePrice,
            subtotal: skuIpad.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: skuIpad.salePrice,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.COMPLETED
      });

      const res = await request(app)
        .patch(`/api/v1/orders/${doneOrd._id}/dispatch`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serials: [] });
      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('INVALID_ORDER_STATUS');
    });

    test('exchangeSku chặn STAFF chi nhánh khác (403 CROSS_BRANCH_ACCESS_DENIED) & không làm lệch kho khi newSerialNumber sai', async () => {
      const ordA = await Order.create({
        orderCode: 'ORD-W3-EX-01',
        orderType: ORDER_TYPES.B2C_ONLINE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchA._id,
        customerInfo: { fullName: 'Khách Đổi SKU', phone: '0909888444' },
        items: [
          {
            productId: productIpad._id,
            productSkuId: skuIpad._id,
            productName: productIpad.name,
            sku: skuIpad.sku,
            quantity: 1,
            unitPrice: skuIpad.salePrice,
            subtotal: skuIpad.salePrice,
            serialsAssigned: []
          }
        ],
        totalAmount: skuIpad.salePrice,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PENDING,
        orderStatus: ORDER_STATUS.PROCESSING
      });

      const resCross = await request(app)
        .patch(`/api/v1/orders/${ordA._id}/exchange-sku`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ oldProductSkuId: skuIpad._id.toString(), newProductSkuId: skuIpad._id.toString() });
      expect(resCross.status).toBe(403);
      expect(resCross.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');

      const resBadSerial = await request(app)
        .patch(`/api/v1/orders/${ordA._id}/exchange-sku`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          oldProductSkuId: skuIpad._id.toString(),
          newProductSkuId: skuIpad._id.toString(),
          newSerialNumber: 'NON-EXISTENT-SERIAL'
        });
      expect(resBadSerial.status).toBe(400);
      expect(resBadSerial.body.errorCode).toBe('INVALID_SERIAL');

      const invAfter = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuIpad._id }).lean();
      expect(invAfter.quantity).toBe(5);
    });

    test('processReturn trên đơn có discountAmount không hoàn lố totalAmount & chặn CASH return khi chưa mở ca (SHIFT_NOT_OPEN)', async () => {
      const ser = await Serial.create({
        serialNumber: 'SR-W3-DISC-RET-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });

      const discountVal = 300000;
      const saleRes = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.BANK_TRANSFER,
          discountAmount: discountVal,
          customerInfo: { fullName: 'Khách Trả Đơn Giảm Giá', phone: '0909888333' },
          items: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1, serialsAssigned: [ser.serialNumber] }]
        });
      expect(saleRes.status).toBe(201);
      const discOrder = saleRes.body.data.order;

      const rtnRes = await request(app)
        .post(`/api/v1/orders/${discOrder._id}/return`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({
          items: [{ productSkuId: skuIpad._id.toString(), quantity: 1, condition: 'GOOD', serialsReturned: [ser.serialNumber] }],
          refundMethod: 'TRANSFER',
          reason: 'Trả hàng đơn có chiết khấu'
        });
      expect(rtnRes.status).toBe(200);
      expect(rtnRes.body.data.order.refundedAmount).toBe(skuIpad.salePrice - discountVal);

      // Chặn hoàn tiền CASH khi chưa mở ca (Branch B chưa mở ca)
      await BranchInventory.create({ branchId: branchB._id, productId: productIpad._id, productSkuId: skuIpad._id, quantity: 2 });
      const serB2 = await Serial.create({
        serialNumber: 'SR-W3-BRB-NOCASH-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchB._id,
        status: SERIAL_STATUS.SOLD,
        soldAt: new Date()
      });
      const ordB = await Order.create({
        orderCode: 'ORD-W3-BRB-01',
        orderType: ORDER_TYPES.POS_STORE,
        branchId: branchB._id,
        items: [{
          productId: productIpad._id,
          productSkuId: skuIpad._id,
          productName: productIpad.name,
          sku: skuIpad.sku,
          quantity: 1,
          unitPrice: 1000000,
          subtotal: 1000000,
          serialsAssigned: [serB2.serialNumber]
        }],
        totalAmount: 1000000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.COMPLETED
      });
      const noShiftRes = await request(app)
        .post(`/api/v1/orders/${ordB._id}/return`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({
          items: [{ productSkuId: skuIpad._id.toString(), quantity: 1, condition: 'GOOD', serialsReturned: [serB2.serialNumber] }],
          refundMethod: 'CASH',
          reason: 'Hoàn tiền mặt ngoài ca'
        });
      expect(noShiftRes.status).toBe(400);
      expect(noShiftRes.body.errorCode).toBe('SHIFT_NOT_OPEN');
    });

    test('processPosExchange chặn cross-branch trước khi tạo Approval & pre-flight chặn newItems lỗi không làm hỏng đơn gốc', async () => {
      const serOrig = await Serial.create({
        serialNumber: 'SR-W3-EX-ORIG-01',
        productId: productIpad._id,
        productSkuId: skuIpad._id,
        branchId: branchA._id,
        status: SERIAL_STATUS.IN_STOCK
      });
      const saleRes = await request(app)
        .post('/api/v1/orders/pos/checkout')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          paymentMethod: PAYMENT_METHODS.CASH,
          customerInfo: { fullName: 'Khách Đổi 2 Vế', phone: '0909888222' },
          items: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1, serialsAssigned: [serOrig.serialNumber] }]
        });
      expect(saleRes.status).toBe(201);
      const orig = saleRes.body.data.order;

      // 1. Cross-branch STAFF -> 403 CROSS_BRANCH_ACCESS_DENIED
      const resCross = await request(app)
        .post(`/api/v1/orders/${orig._id}/pos-exchange`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({
          returnItems: [{ orderItemId: orig.items[0]._id, productSkuId: skuIpad._id.toString(), quantity: 1, condition: 'GOOD', serialsReturned: [serOrig.serialNumber] }],
          newItems: [],
          paymentMethod: PAYMENT_METHODS.CASH,
          reason: 'Cross branch attempt'
        });
      expect(resCross.status).toBe(403);
      expect(resCross.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');

      // 2. newItems thiếu Serial -> 400 SERIAL_COUNT_MISMATCH và đơn gốc vẫn COMPLETED (không bị RETURNED nửa vời)
      const resBadNew = await request(app)
        .post(`/api/v1/orders/${orig._id}/pos-exchange`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          returnItems: [{ orderItemId: orig.items[0]._id, productSkuId: skuIpad._id.toString(), quantity: 1, condition: 'GOOD', serialsReturned: [serOrig.serialNumber] }],
          newItems: [{ productId: productIpad._id.toString(), productSkuId: skuIpad._id.toString(), quantity: 1, serialsAssigned: [] }],
          paymentMethod: PAYMENT_METHODS.CASH,
          reason: 'Đổi máy mới thiếu serial'
        });
      expect(resBadNew.status).toBe(400);
      expect(resBadNew.body.errorCode).toBe('SERIAL_COUNT_MISMATCH');

      const origCheck = await Order.findById(orig._id).lean();
      expect(origCheck.orderStatus).toBe(ORDER_STATUS.COMPLETED);
    });
  });
});
