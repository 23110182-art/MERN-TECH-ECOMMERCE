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

setupTestDB();

describe('Inventory Module Integration Tests', () => {
  let superAdminToken;
  let branchManagerAToken;
  let staffAToken;
  let customerToken;

  let branchA;
  let branchB;
  let productIphone;
  let productAccessory;
  let sku1;
  let sku2;
  let skuAccessory;

  beforeEach(async () => {
    // 1. Create Branches
    branchA = await Branch.create({
      branchCode: 'BR-TEST-Q1',
      name: 'TechStore Chi Nhánh Quận 1',
      address: '123 Lê Lợi, Q1, TP.HCM',
      phone: '0901000001',
      location: { type: 'Point', coordinates: [106.6983, 10.7719] },
      isActive: true
    });

    branchB = await Branch.create({
      branchCode: 'BR-TEST-Q7',
      name: 'TechStore Chi Nhánh Quận 7',
      address: '456 Nguyễn Thị Thập, Q7, TP.HCM',
      phone: '0901000002',
      location: { type: 'Point', coordinates: [106.7218, 10.7324] },
      isActive: true
    });

    // 2. Create Category & Product with SKUs
    const category = await Category.create({
      name: 'Smartphones',
      slug: 'smartphones',
      attributeKeys: ['storage', 'color'],
      isActive: true
    });

    sku1 = {
      _id: new mongoose.Types.ObjectId(),
      sku: 'IP15P-128-BLK',
      price: 28990000,
      salePrice: 27990000,
      images: ['https://cdn.techstore.vn/ip15p-blk.jpg'],
      optionValues: [
        { optionName: 'storage', value: '128GB' },
        { optionName: 'color', value: 'Black Titanium' }
      ],
      isActive: true
    };

    sku2 = {
      _id: new mongoose.Types.ObjectId(),
      sku: 'IP15P-256-WHT',
      price: 31990000,
      salePrice: 30990000,
      images: ['https://cdn.techstore.vn/ip15p-wht.jpg'],
      optionValues: [
        { optionName: 'storage', value: '256GB' },
        { optionName: 'color', value: 'White Titanium' }
      ],
      isActive: true
    };

    productIphone = await Product.create({
      name: 'iPhone 15 Pro Max',
      slug: 'iphone-15-pro-max',
      categoryId: category._id,
      brand: 'Apple',
      description: 'Flagship Apple A17 Pro',
      images: ['https://cdn.techstore.vn/ip15-cover.jpg'],
      attributes: [
        { key: 'storage', value: '128GB' },
        { key: 'color', value: 'Black' }
      ],
      options: [
        { name: 'storage', displayType: 'button', values: ['128GB', '256GB'] },
        { name: 'color', displayType: 'color_picker', values: ['Black Titanium', 'White Titanium'] }
      ],
      skus: [sku1, sku2],
      isSerialManaged: true,
      isActive: true
    });

    skuAccessory = {
      _id: new mongoose.Types.ObjectId(),
      sku: 'CHG-ANKER-65W',
      price: 1090000,
      salePrice: 1090000,
      images: [],
      optionValues: [],
      isActive: true
    };
    productAccessory = await Product.create({
      name: 'Củ sạc Anker 65W',
      slug: 'cu-sac-anker-65w',
      categoryId: category._id,
      brand: 'Anker',
      isSerialManaged: false,
      skus: [skuAccessory],
      isActive: true
    });

    // 3. Create Users
    // 3.1 Super Admin
    await User.create({
      fullName: 'Super Admin',
      email: 'admin.inv@techstore.com',
      phone: '0911222333',
      passwordHash: 'Pass@123',
      role: USER_ROLES.SUPER_ADMIN,
      isActive: true
    });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'admin.inv@techstore.com',
      password: 'Pass@123'
    });
    superAdminToken = adminLogin.body.data.accessToken;

    // 3.2 Branch Manager at Branch A
    await User.create({
      fullName: 'Manager Branch A',
      email: 'manager.a@techstore.com',
      phone: '0922333444',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchA._id,
      isActive: true
    });
    const managerLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'manager.a@techstore.com',
      password: 'Pass@123'
    });
    branchManagerAToken = managerLogin.body.data.accessToken;

    // 3.3 Staff at Branch A
    await User.create({
      fullName: 'Staff Branch A',
      email: 'staff.a@techstore.com',
      phone: '0933444555',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchA._id,
      isActive: true
    });
    const staffLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.a@techstore.com',
      password: 'Pass@123'
    });
    staffAToken = staffLogin.body.data.accessToken;

    // 3.4 Customer
    await User.create({
      fullName: 'Customer User',
      email: 'customer.inv@techstore.com',
      phone: '0944555666',
      passwordHash: 'Pass@123',
      role: USER_ROLES.CUSTOMER,
      isActive: true
    });
    const customerLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'customer.inv@techstore.com',
      password: 'Pass@123'
    });
    customerToken = customerLogin.body.data.accessToken;
  });

  describe('GET /api/v1/inventory/branch/:branchId (Branch Inventory)', () => {
    beforeEach(async () => {
      // Seed inventory for Branch A and Branch B
      await BranchInventory.create([
        {
          branchId: branchA._id,
          productId: productIphone._id,
          productSkuId: sku1._id,
          quantity: 15
        },
        {
          branchId: branchB._id,
          productId: productIphone._id,
          productSkuId: sku2._id,
          quantity: 8
        }
      ]);
    });

    test('Happy Path: should allow SUPER_ADMIN to view branch inventory with populated product and skus', async () => {
      const res = await request(app)
        .get(`/api/v1/inventory/branch/${branchA._id}`)
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.inventories)).toBe(true);
      expect(res.body.data.inventories.length).toBe(1);

      const inv = res.body.data.inventories[0];
      expect(inv.branchId.toString()).toBe(branchA._id.toString());
      expect(inv.quantity).toBe(15);
      expect(inv.productId).toBeDefined();
      expect(inv.productId.name).toBe('iPhone 15 Pro Max');
      expect(inv.productId.skus).toBeDefined();
      expect(inv.productId.skus.length).toBe(2);
    });

    test('Data Scoping Test: Staff of Branch A attempting to query Branch B is automatically scoped to Branch A', async () => {
      // Staff A attempts to query Branch B
      const res = await request(app)
        .get(`/api/v1/inventory/branch/${branchB._id}`)
        .set('Authorization', `Bearer ${staffAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventories.length).toBe(1);
      // Data returned is strictly Branch A's inventory
      expect(res.body.data.inventories[0].branchId.toString()).toBe(branchA._id.toString());
      expect(res.body.data.inventories[0].quantity).toBe(15);
    });

    test('Security / RBAC: should forbid CUSTOMER from accessing branch inventory endpoint', async () => {
      const res = await request(app)
        .get(`/api/v1/inventory/branch/${branchA._id}`)
        .set('Authorization', `Bearer ${customerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('FORBIDDEN');
    });

    test('Negative Path: should return 400 for malformed branchId format', async () => {
      const res = await request(app)
        .get('/api/v1/inventory/branch/invalid-object-id')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('INVALID_BRANCH_ID');
    });
  });

  describe('GET /api/v1/inventory/sku/:productSkuId (Public Storefront Stock Check)', () => {
    beforeEach(async () => {
      await BranchInventory.create([
        {
          branchId: branchA._id,
          productId: productIphone._id,
          productSkuId: sku1._id,
          quantity: 5
        },
        {
          branchId: branchB._id,
          productId: productIphone._id,
          productSkuId: sku1._id,
          quantity: 12
        }
      ]);
    });

    test('Happy Path: should publicly return all active branches that currently have stock for the SKU', async () => {
      const res = await request(app).get(`/api/v1/inventory/sku/${sku1._id}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.availableBranches.length).toBe(2);

      const branchCodes = res.body.data.availableBranches.map((item) => item.branch.branchCode);
      expect(branchCodes).toContain('BR-TEST-Q1');
      expect(branchCodes).toContain('BR-TEST-Q7');
    });

    test('Happy Path: should return empty list when no branches have available stock', async () => {
      const res = await request(app).get(`/api/v1/inventory/sku/${sku2._id}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.availableBranches).toEqual([]);
    });
  });

  describe('POST /api/v1/inventory/adjust (Manual Stock Adjustment & Atomic OCC)', () => {
    test('Security / Business Rule: should forbid adjusting stock for Serial-managed product', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          productId: productIphone._id.toString(),
          productSkuId: sku1._id.toString(),
          quantityDelta: 5,
          reason: 'Cố tình tăng số lượng máy có Serial'
        });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('SERIAL_MANAGED_ADJUST_FORBIDDEN');
    });

    test('Happy Path: should allow SUPER_ADMIN to adjust stock upwards for quantity-managed product', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          productId: productAccessory._id.toString(),
          productSkuId: skuAccessory._id.toString(),
          quantityDelta: 20,
          reason: 'Nhập kho ban đầu từ nhà phân phối'
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventory.quantity).toBe(20);

      const recordInDb = await BranchInventory.findOne({
        branchId: branchA._id,
        productSkuId: skuAccessory._id
      });
      expect(recordInDb.quantity).toBe(20);
    });

    test('OCC/Atomic Check: should accurately reduce stock with negative quantityDelta', async () => {
      // 1. Seed initial stock: 10
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productAccessory._id,
        productSkuId: skuAccessory._id,
        quantity: 10
      });

      // 2. Reduce stock by 4
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          productId: productAccessory._id.toString(),
          productSkuId: skuAccessory._id.toString(),
          quantityDelta: -4,
          reason: 'Xuất kho trả hàng bảo hành cho hãng'
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventory.quantity).toBe(6);

      const recordInDb = await BranchInventory.findOne({
        branchId: branchA._id,
        productSkuId: skuAccessory._id
      });
      expect(recordInDb.quantity).toBe(6);
    });

    test('Race Condition / Zero Overselling Prevention: should reject reduction when stock is insufficient', async () => {
      // Stock is only 3
      await BranchInventory.create({
        branchId: branchA._id,
        productId: productAccessory._id,
        productSkuId: skuAccessory._id,
        quantity: 3
      });

      // Attempt to deduct 5
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          productId: productAccessory._id.toString(),
          productSkuId: skuAccessory._id.toString(),
          quantityDelta: -5,
          reason: 'Kiểm kê kho sai sót'
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.errorCode).toBe('PRODUCT_OUT_OF_STOCK');

      // Verify stock in DB remains 3 unchanged
      const recordInDb = await BranchInventory.findOne({
        branchId: branchA._id,
        productSkuId: skuAccessory._id
      });
      expect(recordInDb.quantity).toBe(3);
    });

    test('Cross-Branch Security: should forbid BRANCH_MANAGER from adjusting stock at another branch', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({
          branchId: branchB._id.toString(),
          productId: productAccessory._id.toString(),
          productSkuId: skuAccessory._id.toString(),
          quantityDelta: 5,
          reason: 'Cố tình can thiệp kho chi nhánh khác'
        });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');
    });

    test('Security / RBAC: should forbid STAFF and CUSTOMER from adjusting stock', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          branchId: branchA._id.toString(),
          productId: productAccessory._id.toString(),
          productSkuId: skuAccessory._id.toString(),
          quantityDelta: 5,
          reason: 'Nhân viên không có quyền kiểm kê'
        });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('FORBIDDEN');
    });

    test('Validation Error: should reject quantityDelta of 0 with HTTP 400', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          productId: productAccessory._id.toString(),
          productSkuId: skuAccessory._id.toString(),
          quantityDelta: 0,
          reason: 'Delta bằng 0 không hợp lệ'
        });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /api/v1/inventory/bulk-import (Mixed Serial & Quantity All-or-Nothing)', () => {
    test('Happy Path: should bulk import both Serial-managed and Quantity-managed items in one batch', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/bulk-import')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          reason: 'Nhập lô Excel test',
          items: [
            { sku: sku1.sku, quantity: 2, serials: ['BULK-SN-001', 'BULK-SN-002'] },
            { sku: skuAccessory.sku, quantity: 25, serials: [] }
          ]
        });

      expect(res.status).toBe(201);
      expect(res.body.data.importedSkusCount).toBe(2);
      expect(res.body.data.importedSerialsCount).toBe(2);
      expect(res.body.data.totalUnitsImported).toBe(27);

      const invIphone = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: sku1._id });
      const invAcc = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuAccessory._id });
      expect(invIphone.quantity).toBe(2);
      expect(invAcc.quantity).toBe(25);
    });

    test('All-or-Nothing: should reject entire batch if any serial duplicates within batch', async () => {
      const res = await request(app)
        .post('/api/v1/inventory/bulk-import')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchA._id.toString(),
          items: [
            { sku: skuAccessory.sku, quantity: 10, serials: [] },
            { sku: sku1.sku, quantity: 2, serials: ['DUP-SN-1', 'DUP-SN-1'] }
          ]
        });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('DUPLICATE_SERIAL_IN_BATCH');

      // Verify accessory stock was NOT incremented (All-or-Nothing)
      const invAcc = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuAccessory._id });
      expect(invAcc).toBeNull();
    });
  });

  describe('Stock Transfers (UC-BM05 Outbound & UC-BM06 Inbound Receive)', () => {
    let branchManagerBToken;

    beforeEach(async () => {
      await User.create({
        fullName: 'Manager Branch B',
        email: 'manager.b@techstore.com',
        phone: '0955666777',
        passwordHash: 'Pass@123',
        role: USER_ROLES.BRANCH_MANAGER,
        branchId: branchB._id,
        isActive: true
      });
      const managerBLogin = await request(app).post('/api/v1/auth/login').send({
        identifier: 'manager.b@techstore.com',
        password: 'Pass@123'
      });
      branchManagerBToken = managerBLogin.body.data.accessToken;

      await BranchInventory.create({
        branchId: branchA._id,
        productId: productIphone._id,
        productSkuId: sku1._id,
        quantity: 2
      });

      await Serial.create([
        {
          serialNumber: 'SN-TRF-A-001',
          productId: productIphone._id,
          productSkuId: sku1._id,
          branchId: branchA._id,
          status: SERIAL_STATUS.IN_STOCK
        },
        {
          serialNumber: 'SN-TRF-A-002',
          productId: productIphone._id,
          productSkuId: sku1._id,
          branchId: branchA._id,
          status: SERIAL_STATUS.IN_STOCK
        }
      ]);
    });

    test('Happy Path: Manager A creates outbound transfer -> Serials become TRANSIT -> Manager B scans & receives -> Serials become IN_STOCK at Branch B', async () => {
      // 1. Manager A creates transfer from Branch A to Branch B
      const createRes = await request(app)
        .post('/api/v1/inventory/transfers')
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({
          sourceBranchId: branchA._id.toString(),
          destinationBranchId: branchB._id.toString(),
          productId: productIphone._id.toString(),
          productSkuId: sku1._id.toString(),
          quantity: 1,
          serialNumbers: ['SN-TRF-A-001'],
          notes: 'Điều chuyển hỗ trợ CN Quận 7'
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);
      const transferId = createRes.body.data.transfer._id;

      // Verify Branch A stock deducted to 1 and serial in TRANSIT
      const invA = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: sku1._id });
      expect(invA.quantity).toBe(1);
      const serialInTransit = await Serial.findOne({ serialNumber: 'SN-TRF-A-001' });
      expect(serialInTransit.status).toBe(SERIAL_STATUS.TRANSIT);

      // 2. Manager B lists inbound transfers
      const inboundRes = await request(app)
        .get('/api/v1/inventory/transfers?type=inbound')
        .set('Authorization', `Bearer ${branchManagerBToken}`);

      expect(inboundRes.status).toBe(200);
      expect(inboundRes.body.data.transfers.length).toBe(1);

      // 3. Manager B scans and receives transfer
      const receiveRes = await request(app)
        .patch(`/api/v1/inventory/transfers/${transferId}/receive`)
        .set('Authorization', `Bearer ${branchManagerBToken}`)
        .send({
          scannedSerials: ['SN-TRF-A-001']
        });

      expect(receiveRes.status).toBe(200);
      expect(receiveRes.body.data.transfer.status).toBe('COMPLETED');

      // Verify Branch B stock incremented to 1 and serial is IN_STOCK at Branch B
      const invB = await BranchInventory.findOne({ branchId: branchB._id, productSkuId: sku1._id });
      expect(invB.quantity).toBe(1);
      const receivedSerial = await Serial.findOne({ serialNumber: 'SN-TRF-A-001' });
      expect(receivedSerial.status).toBe(SERIAL_STATUS.IN_STOCK);
      expect(receivedSerial.branchId.toString()).toBe(branchB._id.toString());
    });

    test('Multi-SKU Transfer + carrierInfo + Cancel Transfer hoàn kho & Serial, chặn chi nhánh khác hủy (403)', async () => {
      const mouseProd = await Product.create({
        name: 'Chuột Logitech Transfer Test',
        slug: 'chuot-logitech-transfer-test',
        brand: 'Logitech',
        categoryId: productIphone.categoryId,
        isSerialManaged: false,
        skus: [{ sku: 'G502-TRF-01', variantName: 'Đen', price: 1200000, salePrice: 990000, isActive: true }]
      });
      const mouseSku = mouseProd.skus[0];
      await BranchInventory.create({
        branchId: branchA._id,
        productId: mouseProd._id,
        productSkuId: mouseSku._id,
        quantity: 5
      });

      const createRes = await request(app)
        .post('/api/v1/inventory/transfers')
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({
          sourceBranchId: branchA._id.toString(),
          destinationBranchId: branchB._id.toString(),
          items: [
            {
              productId: productIphone._id.toString(),
              productSkuId: sku1._id.toString(),
              quantity: 1,
              serialNumbers: ['SN-TRF-A-001']
            },
            {
              productId: mouseProd._id.toString(),
              productSkuId: mouseSku._id.toString(),
              quantity: 2,
              serialNumbers: []
            }
          ],
          carrierInfo: {
            carrierName: 'Giao Hàng Nội Bộ',
            driverName: 'Anh Tư',
            driverPhone: '0909111222'
          },
          notes: 'Chuyển chung 2 loại hàng'
        });

      expect(createRes.status).toBe(201);
      const trf = createRes.body.data.transfer;
      expect(trf.items.length).toBe(2);
      expect(trf.quantity).toBe(3);
      expect(trf.carrierInfo.driverName).toBe('Anh Tư');

      // Manager B (chi nhánh nhận) không được hủy phiếu xuất của Manager A -> 403
      const forbidCancel = await request(app)
        .patch(`/api/v1/inventory/transfers/${trf._id}/cancel`)
        .set('Authorization', `Bearer ${branchManagerBToken}`)
        .send({ reason: 'Chi nhánh nhận tự hủy' });
      expect(forbidCancel.status).toBe(403);

      // Manager A hủy phiếu IN_TRANSIT -> hoàn tồn kho + Serial về IN_STOCK
      const cancelRes = await request(app)
        .patch(`/api/v1/inventory/transfers/${trf._id}/cancel`)
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({ reason: 'Tạo nhầm chi nhánh nhận' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.transfer.status).toBe('CANCELLED');

      const invIphoneAfter = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: sku1._id }).lean();
      const invMouseAfter = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: mouseSku._id }).lean();
      expect(invIphoneAfter.quantity).toBe(2);
      expect(invMouseAfter.quantity).toBe(5);

      const snRestored = await Serial.findOne({ serialNumber: 'SN-TRF-A-001' }).lean();
      expect(snRestored.status).toBe(SERIAL_STATUS.IN_STOCK);
    });

    test('Nhận hàng có lập biên bản thiếu (discrepancyReport): 1/2 máy -> máy thiếu chuyển DEFECTIVE, không kẹt TRANSIT', async () => {
      const createRes = await request(app)
        .post('/api/v1/inventory/transfers')
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({
          sourceBranchId: branchA._id.toString(),
          destinationBranchId: branchB._id.toString(),
          items: [
            {
              productId: productIphone._id.toString(),
              productSkuId: sku1._id.toString(),
              quantity: 2,
              serialNumbers: ['SN-TRF-A-001', 'SN-TRF-A-002']
            }
          ]
        });
      expect(createRes.status).toBe(201);
      const trfId = createRes.body.data.transfer._id;

      const receiveRes = await request(app)
        .patch(`/api/v1/inventory/transfers/${trfId}/receive`)
        .set('Authorization', `Bearer ${branchManagerBToken}`)
        .send({
          scannedSerials: ['SN-TRF-A-001'],
          discrepancyReport: 'Thiếu 1 máy SN-TRF-A-002 khi mở niêm phong'
        });

      expect(receiveRes.status).toBe(200);
      expect(receiveRes.body.data.transfer.status).toBe('COMPLETED');
      expect(receiveRes.body.data.transfer.hasDiscrepancy).toBe(true);

      const sn1 = await Serial.findOne({ serialNumber: 'SN-TRF-A-001' }).lean();
      const sn2 = await Serial.findOne({ serialNumber: 'SN-TRF-A-002' }).lean();
      expect(sn1.status).toBe(SERIAL_STATUS.IN_STOCK);
      expect(sn1.branchId.toString()).toBe(branchB._id.toString());
      expect(sn2.status).toBe(SERIAL_STATUS.DEFECTIVE);
    });

    test('Non-Serial partial receive (receivedItems) + Resolve Discrepancy khép kín quy trình', async () => {
      const accProd = await Product.create({
        name: 'Cáp sạc Anker Transfer Test',
        slug: 'cap-sac-anker-transfer-test',
        brand: 'Anker',
        categoryId: productIphone.categoryId,
        isSerialManaged: false,
        skus: [{ sku: 'ANK-TRF-01', variantName: '1m', price: 250000, salePrice: 199000, isActive: true }]
      });
      const accSkuId = accProd.skus[0]._id;

      await BranchInventory.create({
        branchId: branchA._id,
        productId: accProd._id,
        productSkuId: accSkuId,
        quantity: 5
      });

      const createRes = await request(app)
        .post('/api/v1/inventory/transfers')
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({
          sourceBranchId: branchA._id.toString(),
          destinationBranchId: branchB._id.toString(),
          items: [
            {
              productId: accProd._id.toString(),
              productSkuId: accSkuId.toString(),
              quantity: 3,
              serialNumbers: []
            }
          ]
        });
      expect(createRes.status).toBe(201);
      const trfId = createRes.body.data.transfer._id;

      const receiveRes = await request(app)
        .patch(`/api/v1/inventory/transfers/${trfId}/receive`)
        .set('Authorization', `Bearer ${branchManagerBToken}`)
        .send({
          receivedItems: [{ productSkuId: accSkuId.toString(), receivedQuantity: 2 }],
          discrepancyReport: 'Thiếu 1 cáp sạc trong thùng hàng'
        });

      expect(receiveRes.status).toBe(200);
      expect(receiveRes.body.data.transfer.hasDiscrepancy).toBe(true);
      expect(receiveRes.body.data.transfer.items[0].receivedQuantity).toBe(2);
      expect(receiveRes.body.data.transfer.items[0].discrepancyCount).toBe(1);

      const invB = await BranchInventory.findOne({ branchId: branchB._id, productSkuId: accSkuId }).lean();
      expect(invB.quantity).toBe(2);

      // Resolve discrepancy
      const resolveRes = await request(app)
        .patch(`/api/v1/inventory/transfers/${trfId}/resolve-discrepancy`)
        .set('Authorization', `Bearer ${branchManagerBToken}`)
        .send({
          resolutionNote: 'Đã đối soát với đơn vị vận chuyển và lập phiếu bù'
        });

      expect(resolveRes.status).toBe(200);
      expect(resolveRes.body.data.transfer.discrepancyResolved).toBe(true);
      expect(resolveRes.body.data.transfer.discrepancyResolutionNote).toBe(
        'Đã đối soát với đơn vị vận chuyển và lập phiếu bù'
      );

      // Duplicate resolve rejected
      const dupRes = await request(app)
        .patch(`/api/v1/inventory/transfers/${trfId}/resolve-discrepancy`)
        .set('Authorization', `Bearer ${branchManagerAToken}`)
        .send({ resolutionNote: 'Thử lại' });
      expect(dupRes.status).toBe(400);
    });
  });
});
