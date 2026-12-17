import request from 'supertest';
import mongoose from 'mongoose';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { Category } from '../../src/modules/categories/category.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { Serial, SERIAL_STATUS } from '../../src/modules/serials/serial.model.js';
import { WarrantyTicket, WARRANTY_STATUS } from '../../src/modules/warranty/warranty.model.js';
import {
  Complaint,
  COMPLAINT_REQUEST_TYPES,
  COMPLAINT_STATUS
} from '../../src/modules/complaints/complaint.model.js';
import { PosShift, SHIFT_STATUS, VOUCHER_TYPES } from '../../src/modules/shifts/posShift.model.js';

setupTestDB();

describe('Warranty Module Integration Tests', () => {
  let superAdminToken;
  let managerAToken;
  let staffAToken;
  let staffBToken;
  let customerToken;

  let branchA;
  let branchB;
  let staffAUser;
  let customerUser;
  let productIphone;
  let skuIphone;
  let soldSerial;
  let expiredSoldSerial;
  let inStockSerial;

  beforeEach(async () => {
    // 1. Create Branches
    branchA = await Branch.create({
      branchCode: 'BR-WAR-Q1',
      name: 'TechStore Chi Nhánh Quận 1',
      address: '123 Lê Lợi, Q1, TP.HCM',
      phone: '0901111111',
      location: { type: 'Point', coordinates: [106.6983, 10.7719] },
      isActive: true
    });

    branchB = await Branch.create({
      branchCode: 'BR-WAR-Q3',
      name: 'TechStore Chi Nhánh Quận 3',
      address: '789 CMT8, Q3, TP.HCM',
      phone: '0902222222',
      location: { type: 'Point', coordinates: [106.6789, 10.7812] },
      isActive: true
    });

    // 2. Create Users
    await User.create({
      fullName: 'Super Admin',
      email: 'admin.war@techstore.com',
      phone: '0900000001',
      passwordHash: 'Pass@123',
      role: USER_ROLES.SUPER_ADMIN,
      isActive: true
    });

    staffAUser = await User.create({
      fullName: 'Staff Branch A',
      email: 'staff.a.war@techstore.com',
      phone: '0900000002',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchA._id,
      isActive: true
    });

    await User.create({
      fullName: 'Manager Branch A',
      email: 'manager.a.war@techstore.com',
      phone: '0900000005',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchA._id,
      isActive: true
    });

    await User.create({
      fullName: 'Staff Branch B',
      email: 'staff.b.war@techstore.com',
      phone: '0900000003',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchB._id,
      isActive: true
    });

    customerUser = await User.create({
      fullName: 'Customer Test',
      email: 'customer.war@techstore.com',
      phone: '0900000004',
      passwordHash: 'Pass@123',
      role: USER_ROLES.CUSTOMER,
      isActive: true
    });

    // Login tokens
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'admin.war@techstore.com',
      password: 'Pass@123'
    });
    superAdminToken = adminLogin.body.data.accessToken;

    const managerALogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'manager.a.war@techstore.com',
      password: 'Pass@123'
    });
    managerAToken = managerALogin.body.data.accessToken;

    const staffALogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.a.war@techstore.com',
      password: 'Pass@123'
    });
    staffAToken = staffALogin.body.data.accessToken;

    const staffBLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.b.war@techstore.com',
      password: 'Pass@123'
    });
    staffBToken = staffBLogin.body.data.accessToken;

    const customerLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'customer.war@techstore.com',
      password: 'Pass@123'
    });
    customerToken = customerLogin.body.data.accessToken;

    // 3. Category & Product
    const category = await Category.create({
      name: 'Phones',
      slug: 'phones',
      attributeKeys: ['screen', 'storage'],
      isActive: true
    });

    skuIphone = {
      _id: new mongoose.Types.ObjectId(),
      sku: 'IP15-128-BLK',
      price: 22990000,
      salePrice: 20990000,
      images: ['https://cdn.techstore.vn/ip15.jpg'],
      optionValues: [{ optionName: 'storage', value: '128GB' }],
      isActive: true
    };

    productIphone = await Product.create({
      name: 'iPhone 15 128GB Black',
      slug: 'iphone-15-128gb-black',
      categoryId: category._id,
      brand: 'Apple',
      description: 'iPhone 15 tiêu chuẩn',
      images: ['https://cdn.techstore.vn/ip15.jpg'],
      attributes: [
        { key: 'screen', value: '6.1 inch' },
        { key: 'storage', value: '128GB' }
      ],
      options: [{ name: 'storage', displayType: 'button', values: ['128GB'] }],
      skus: [skuIphone],
      isActive: true
    });

    // 4. Create Serials
    soldSerial = await Serial.create({
      serialNumber: 'IP15-SOLD-SN-001',
      productId: productIphone._id,
      productSkuId: skuIphone._id,
      branchId: branchA._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: new Date(),
      warrantyEndDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    });

    expiredSoldSerial = await Serial.create({
      serialNumber: 'IP15-EXPIRED-SN-003',
      productId: productIphone._id,
      productSkuId: skuIphone._id,
      branchId: branchA._id,
      status: SERIAL_STATUS.SOLD,
      soldAt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000),
      warrantyEndDate: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000)
    });

    inStockSerial = await Serial.create({
      serialNumber: 'IP15-STOCK-SN-002',
      productId: productIphone._id,
      productSkuId: skuIphone._id,
      branchId: branchA._id,
      status: SERIAL_STATUS.IN_STOCK
    });
  });

  describe('POST /api/v1/warranty (Tiếp nhận bảo hành)', () => {
    test('Happy Path: Tiếp nhận bảo hành thành công -> HTTP 201, sinh ticketCode RMA-YYYYMMDD-XXXX, status RECEIVED, Serial đổi sang WARRANTY', async () => {
      const payload = {
        serialNumber: soldSerial.serialNumber,
        issueDescription: 'Màn hình không lên nguồn, sạc không báo tín hiệu',
        customerInfo: {
          fullName: 'Trần Văn Khách',
          phone: '0912345678'
        },
        notes: 'Máy xước viền nhẹ'
      };

      const res = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.ticketCode).toMatch(/^RMA-\d{8}-[A-F0-9]{4}$/);
      expect(res.body.data.status).toBe(WARRANTY_STATUS.RECEIVED);
      expect(res.body.data.serialNumber).toBe(soldSerial.serialNumber);
      expect(res.body.data.issueDescription).toBe(payload.issueDescription);

      // Kiểm tra Serial trong DB chuyển sang trạng thái WARRANTY
      const updatedSerial = await Serial.findById(soldSerial._id);
      expect(updatedSerial.status).toBe(SERIAL_STATUS.WARRANTY);
    });

    test('Negative Path: Không tìm thấy Serial/IMEI trong hệ thống -> HTTP 404 SERIAL_NOT_FOUND', async () => {
      const res = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serialNumber: 'NON-EXISTENT-SERIAL-999',
          issueDescription: 'Hỏng mic'
        });

      expect(res.status).toBe(404);
      expect(res.body.errorCode).toBe('SERIAL_NOT_FOUND');
    });

    test('Negative Path: Serial chưa được bán (IN_STOCK) -> HTTP 400 SERIAL_NOT_SOLD', async () => {
      const res = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serialNumber: inStockSerial.serialNumber,
          issueDescription: 'Máy không sạc được'
        });

      expect(res.status).toBe(400);
      expect(res.body.errorCode).toBe('SERIAL_NOT_SOLD');
    });

    test('Security / RBAC: Khách hàng CUSTOMER không có quyền tạo phiếu bảo hành -> HTTP 403 FORBIDDEN', async () => {
      const res = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          serialNumber: soldSerial.serialNumber,
          issueDescription: 'Hỏng loa ngoài'
        });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('FORBIDDEN');
    });
  });

  describe('GET /api/v1/warranty (Tra cứu danh sách bảo hành)', () => {
    beforeEach(async () => {
      await WarrantyTicket.create([
        {
          ticketCode: 'RMA-20261003-AA01',
          serialNumber: soldSerial.serialNumber,
          productId: productIphone._id,
          branchId: branchA._id,
          staffId: new mongoose.Types.ObjectId(),
          issueDescription: 'Lỗi loa',
          status: WARRANTY_STATUS.RECEIVED
        },
        {
          ticketCode: 'RMA-20261003-BB02',
          serialNumber: 'IP15-SOLD-SN-BRANCH-B',
          productId: productIphone._id,
          branchId: branchB._id,
          staffId: new mongoose.Types.ObjectId(),
          issueDescription: 'Lỗi cảm ứng',
          status: WARRANTY_STATUS.REPAIRING
        }
      ]);
    });

    test('Happy Path: Super Admin xem được danh sách phiếu bảo hành toàn chuỗi', async () => {
      const res = await request(app)
        .get('/api/v1/warranty')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.meta.pagination.total).toBe(2);
    });

    test('Data Scoping: Staff Chi nhánh A và B chỉ xem được phiếu bảo hành tại đúng chi nhánh của mình', async () => {
      const resA = await request(app)
        .get('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`);

      expect(resA.status).toBe(200);
      expect(resA.body.success).toBe(true);
      expect(resA.body.data.length).toBe(1);
      expect(resA.body.data[0].ticketCode).toBe('RMA-20261003-AA01');

      const resB = await request(app)
        .get('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffBToken}`);

      expect(resB.status).toBe(200);
      expect(resB.body.success).toBe(true);
      expect(resB.body.data.length).toBe(1);
      expect(resB.body.data[0].ticketCode).toBe('RMA-20261003-BB02');
    });

    test('UC-BM09: PATCH /api/v1/warranty/:id/status - Chặn STAFF nhảy cóc trạng thái, cho phép BRANCH_MANAGER cập nhật & khôi phục Serial về SOLD khi RETURNED', async () => {
      const createRes = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serialNumber: expiredSoldSerial.serialNumber,
          issueDescription: 'Lỗi sạc không vào điện',
          appearanceCondition: 'Đẹp 99%',
          accessories: ['Thân máy', 'Cáp sạc'],
          estimatedReturnDate: '2026-11-10'
        });

      expect(createRes.status).toBe(201);
      const ticketId = createRes.body.data._id;

      // STAFF không được gọi API nhảy cóc trạng thái thủ công
      const staffOverrideRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/status`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ status: WARRANTY_STATUS.RETURNED });
      expect(staffOverrideRes.status).toBe(403);

      // Chặn chi nhánh B cập nhật phiếu của chi nhánh A
      const crossBranchRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/status`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ status: WARRANTY_STATUS.REPAIRING });
      expect(crossBranchRes.status).toBe(403);

      // Quản lý Chi nhánh A chuyển sang RETURNED -> Serial tự động khôi phục về SOLD
      const returnRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/status`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ status: WARRANTY_STATUS.RETURNED, notes: 'Đã bàn giao máy cho khách' });

      expect(returnRes.status).toBe(200);
      expect(returnRes.body.data.status).toBe(WARRANTY_STATUS.RETURNED);

      const refreshedSerial = await Serial.findById(expiredSoldSerial._id);
      expect(refreshedSerial.status).toBe(SERIAL_STATUS.SOLD);
    });
  });

  describe('Unified Service Desk Flow: State Machine, PosShift Cash Voucher, Anti-Fraud & Cross-Branch Online Sync', () => {
    test('Chặn tạo trùng phiếu RMA đang mở cho cùng một Serial (400 ACTIVE_WARRANTY_TICKET_EXISTS)', async () => {
      const first = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serialNumber: soldSerial.serialNumber, issueDescription: 'Lỗi mic' });
      expect(first.status).toBe(201);

      const dup = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serialNumber: soldSerial.serialNumber, issueDescription: 'Tạo trùng' });
      expect(dup.status).toBe(400);
      expect(dup.body.errorCode).toBe('ACTIVE_WARRANTY_TICKET_EXISTS');
    });

    test('Chặn STAFF duyệt miễn phí 0₫ cho thiết bị đã hết hạn BH (403), nhưng BRANCH_MANAGER được duyệt ngoại lệ', async () => {
      const createRes = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serialNumber: expiredSoldSerial.serialNumber, issueDescription: 'Chết nguồn' });
      expect(createRes.status).toBe(201);
      const ticketId = createRes.body.data._id;

      const staffFreeRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serviceCenterName: 'Phòng Kỹ thuật CN A',
          technicianNotes: 'Lỗi nguồn',
          isUnderWarranty: true
        });
      expect(staffFreeRes.status).toBe(403);
      expect(staffFreeRes.body.errorCode).toBe('WARRANTY_EXPIRED_OVERRIDE_FORBIDDEN');

      const mgrFreeRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({
          serviceCenterName: 'Phòng Kỹ thuật CN A',
          technicianNotes: 'Quản lý duyệt bảo hành ngoại lệ',
          isUnderWarranty: true
        });
      expect(mgrFreeRes.status).toBe(200);
      expect(mgrFreeRes.body.data.status).toBe(WARRANTY_STATUS.REPAIRING);
    });

    test('Khách rút máy sớm RECEIVED -> CANCELLED (0₫) khôi phục Serial về SOLD & chặn thao tác chéo chi nhánh', async () => {
      const createRes = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serialNumber: soldSerial.serialNumber, issueDescription: 'Kiểm tra loa' });
      const ticketId = createRes.body.data._id;

      const crossDiag = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ technicianNotes: 'Test cross-branch', isUnderWarranty: true });
      expect(crossDiag.status).toBe(403);
      expect(crossDiag.body.errorCode).toBe('CROSS_BRANCH_ACCESS_DENIED');

      const cancelRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/cancel`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ reason: 'Khách cần máy đi công tác gấp' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.status).toBe(WARRANTY_STATUS.CANCELLED);
      expect(cancelRes.body.data.handover.amountPaid).toBe(0);

      const serialAfter = await Serial.findById(soldSerial._id);
      expect(serialAfter.status).toBe(SERIAL_STATUS.SOLD);
    });

    test('Sửa báo giá khi QUOTATION_PENDING, khách từ chối (REPAIR_REJECTED) ép cứng 0₫ khi bàn giao', async () => {
      const createRes = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serialNumber: expiredSoldSerial.serialNumber, issueDescription: 'Vỡ màn hình' });
      const ticketId = createRes.body.data._id;

      const diag1 = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serviceCenterName: 'TTBH Apple Care',
          technicianNotes: 'Hỏng màn hình',
          isUnderWarranty: false,
          partsDescription: 'Màn OLED',
          partsCost: 10000000,
          laborCost: 500000
        });
      expect(diag1.status).toBe(200);
      expect(diag1.body.data.status).toBe(WARRANTY_STATUS.QUOTATION_PENDING);

      const diag2 = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serviceCenterName: 'TTBH Apple Care',
          technicianNotes: 'Hỏng màn hình (cập nhật giá đúng)',
          isUnderWarranty: false,
          partsDescription: 'Màn OLED',
          partsCost: 1000000,
          laborCost: 200000
        });
      expect(diag2.status).toBe(200);
      expect(diag2.body.data.quotation.totalCost).toBe(1200000);

      const rejectRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/approve`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ approved: false, approvedVia: 'PHONE', note: 'Khách không sửa nữa' });
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.data.status).toBe(WARRANTY_STATUS.REPAIR_REJECTED);

      const handoverRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/handover`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ paymentMethod: 'CASH', amountPaid: 1200000, customerNotes: 'Trả máy' });
      expect(handoverRes.status).toBe(200);
      expect(handoverRes.body.data.status).toBe(WARRANTY_STATUS.RETURNED);
      expect(handoverRes.body.data.handover.amountPaid).toBe(0);
      expect(handoverRes.body.data.handover.paymentMethod).toBe('NONE');
    });

    test('Thu tiền mặt (CASH) khi bàn giao bắt buộc có Ca POS mở & tự lập Phiếu Thu IN vào PosShift', async () => {
      const createRes = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serialNumber: expiredSoldSerial.serialNumber, issueDescription: 'Hỏng pin' });
      const ticketId = createRes.body.data._id;

      await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serviceCenterName: 'Phòng Kỹ thuật CN A',
          technicianNotes: 'Thay pin mới',
          isUnderWarranty: false,
          partsDescription: 'Pin zin',
          partsCost: 1200000,
          laborCost: 300000
        });

      await request(app)
        .patch(`/api/v1/warranty/${ticketId}/approve`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ approved: true, approvedVia: 'PHONE' });

      await request(app)
        .patch(`/api/v1/warranty/${ticketId}/complete`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ repairNotes: 'Đã thay pin xong', partsReplaced: ['Pin zin'] });

      const noShiftRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/handover`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ paymentMethod: 'CASH', amountPaid: 1500000 });
      expect(noShiftRes.status).toBe(400);
      expect(noShiftRes.body.errorCode).toBe('POS_SHIFT_REQUIRED');

      const shift = await PosShift.create({
        shiftCode: 'SHF-TEST-WAR-01',
        branchId: branchA._id,
        cashierId: staffAUser._id,
        status: SHIFT_STATUS.OPEN,
        openingBalance: 2000000,
        expectedEndingBalance: 2000000
      });

      const handoverOk = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/handover`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ paymentMethod: 'CASH', amountPaid: 1500000, customerNotes: 'Khách đã thanh toán đủ' });
      expect(handoverOk.status).toBe(200);
      expect(handoverOk.body.data.handover.amountPaid).toBe(1500000);
      expect(handoverOk.body.data.handover.voucherCode).toMatch(/^VCH-/);

      const refreshedShift = await PosShift.findById(shift._id).lean();
      expect(refreshedShift.cashSales).toBe(0);
      expect(refreshedShift.cashInTotal).toBe(1500000);
      expect(refreshedShift.expectedEndingBalance).toBe(3500000);
      expect(refreshedShift.cashVouchers[0].type).toBe(VOUCHER_TYPES.IN);
    });

    test('Đồng bộ Yêu cầu Online xuyên chi nhánh (Branch A -> Branch B tiếp nhận & hoàn tất) + Dismiss Online Queue', async () => {
      const onlineA = await Complaint.create({
        complaintCode: 'CMP-ONLINE-SYNC-01',
        branchId: branchA._id,
        customerId: customerUser._id,
        requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
        serialNumber: soldSerial.serialNumber,
        customerInfo: { fullName: customerUser.fullName, phone: customerUser.phone },
        status: COMPLAINT_STATUS.OPEN,
        description: 'Loa rè, đặt lịch Online CN A nhưng ghé CN B gửi',
        reportedBy: { userId: customerUser._id, fullName: customerUser.fullName }
      });

      const onlineDismiss = await Complaint.create({
        complaintCode: 'CMP-ONLINE-DISMISS-02',
        branchId: branchA._id,
        customerId: customerUser._id,
        requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
        serialNumber: 'OTHER-SN-999',
        customerInfo: { fullName: customerUser.fullName, phone: customerUser.phone },
        status: COMPLAINT_STATUS.OPEN,
        description: 'Khách đặt lịch nhưng không mang máy đến',
        reportedBy: { userId: customerUser._id, fullName: customerUser.fullName }
      });

      const queueRes = await request(app)
        .get('/api/v1/warranty/online-requests')
        .set('Authorization', `Bearer ${staffAToken}`);
      expect(queueRes.status).toBe(200);
      expect(queueRes.body.data.length).toBe(2);

      const createB = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ serialNumber: soldSerial.serialNumber, issueDescription: 'Loa rè' });
      expect(createB.status).toBe(201);
      const ticketBId = createB.body.data._id;

      const updatedOnlineA = await Complaint.findById(onlineA._id).lean();
      expect(updatedOnlineA.status).toBe(COMPLAINT_STATUS.INVESTIGATING);
      expect(String(updatedOnlineA.warrantyTicketId)).toBe(String(ticketBId));

      const originalSerial = await Serial.findById(soldSerial._id).lean();
      expect(String(originalSerial.branchId)).toBe(String(branchA._id));

      await request(app)
        .patch(`/api/v1/warranty/${ticketBId}/diagnose`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ technicianNotes: 'Lỗi loa trong BH', isUnderWarranty: true });
      await request(app)
        .patch(`/api/v1/warranty/${ticketBId}/complete`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ repairNotes: 'Đã thay loa mới' });
      const handoverB = await request(app)
        .patch(`/api/v1/warranty/${ticketBId}/handover`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ paymentMethod: 'NONE', amountPaid: 0 });
      expect(handoverB.status).toBe(200);

      const resolvedOnlineA = await Complaint.findById(onlineA._id).lean();
      expect(resolvedOnlineA.status).toBe(COMPLAINT_STATUS.RESOLVED);

      const dismissRes = await request(app)
        .patch(`/api/v1/warranty/online-requests/${onlineDismiss._id}/dismiss`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ reason: 'Khách báo không cần bảo hành nữa' });
      expect(dismissRes.status).toBe(200);
      expect(dismissRes.body.data.status).toBe(COMPLAINT_STATUS.CLOSED);
    });

    test('verifySerial trả về orderCode, categoryName, categorySlug và luồng RECEIVED -> DIAGNOSING -> REPAIRING lưu sealStatus & dataBackupAcknowledged', async () => {
      const { Order, ORDER_TYPES, FULFILLMENT_METHODS, PAYMENT_METHODS, PAYMENT_STATUS, ORDER_STATUS } =
        await import('../../src/modules/orders/order.model.js');

      const sampleOrder = await Order.create({
        orderCode: 'ORD-WAR-VERIFY-01',
        orderType: ORDER_TYPES.POS_STORE,
        fulfillmentMethod: FULFILLMENT_METHODS.CLICK_COLLECT,
        branchId: branchA._id,
        customerId: customerUser._id,
        customerInfo: { fullName: customerUser.fullName, phone: customerUser.phone },
        items: [
          {
            productId: productIphone._id,
            productSkuId: skuIphone._id,
            sku: skuIphone.sku,
            productName: productIphone.name,
            quantity: 1,
            unitPrice: 20990000,
            subtotal: 20990000
          }
        ],
        subtotal: 20990000,
        totalAmount: 20990000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.COMPLETED
      });

      await Serial.updateOne({ _id: soldSerial._id }, { $set: { orderId: sampleOrder._id } });

      const verifyRes = await request(app).get(`/api/v1/serials/verify/${soldSerial.serialNumber}`);
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.orderCode).toBe('ORD-WAR-VERIFY-01');
      expect(verifyRes.body.data.categoryName).toBe('Phones');
      expect(verifyRes.body.data.categorySlug).toBe('phones');

      const createRes = await request(app)
        .post('/api/v1/warranty')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          serialNumber: soldSerial.serialNumber,
          issueDescription: 'Lỗi camera rung OIS',
          sealStatus: 'Tem nguyên vẹn, không dấu hiệu ẩm/nước',
          dataBackupAcknowledged: true
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.sealStatus).toBe('Tem nguyên vẹn, không dấu hiệu ẩm/nước');
      expect(createRes.body.data.dataBackupAcknowledged).toBe(true);
      const ticketId = createRes.body.data._id;

      // Cross-branch bị chặn trên start-diagnosis
      const crossStart = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/start-diagnosis`)
        .set('Authorization', `Bearer ${staffBToken}`)
        .send({ serviceCenterName: 'TTBH Q3' });
      expect(crossStart.status).toBe(403);

      // Chuyển sang DIAGNOSING thành công
      const startRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/start-diagnosis`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serviceCenterName: 'TTBH Apple Care', notes: 'Đã gửi máy' });
      expect(startRes.status).toBe(200);
      expect(startRes.body.data.status).toBe(WARRANTY_STATUS.DIAGNOSING);
      expect(startRes.body.data.diagnosis.serviceCenterName).toBe('TTBH Apple Care');
      expect(startRes.body.data.diagnosis.sentToTechAt).toBeTruthy();

      // Gọi start-diagnosis lần 2 khi không còn ở RECEIVED -> 400 INVALID_WARRANTY_TRANSITION
      const invalidStart = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/start-diagnosis`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ serviceCenterName: 'TTBH Apple Care' });
      expect(invalidStart.status).toBe(400);
      expect(invalidStart.body.errorCode).toBe('INVALID_WARRANTY_TRANSITION');

      // Cập nhật KQ kỹ thuật từ DIAGNOSING không truyền lại serviceCenterName -> vẫn giữ 'TTBH Apple Care'
      const diagRes = await request(app)
        .patch(`/api/v1/warranty/${ticketId}/diagnose`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ technicianNotes: 'Lỗi cụm camera, thay mới trong BH', isUnderWarranty: true });
      expect(diagRes.status).toBe(200);
      expect(diagRes.body.data.status).toBe(WARRANTY_STATUS.REPAIRING);
      expect(diagRes.body.data.diagnosis.serviceCenterName).toBe('TTBH Apple Care');
    });
  });
});
