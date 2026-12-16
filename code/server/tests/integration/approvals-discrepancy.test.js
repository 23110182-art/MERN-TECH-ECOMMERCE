import mongoose from 'mongoose';
import request from 'supertest';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { BranchInventory } from '../../src/modules/inventory/inventory.model.js';
import { Serial, SERIAL_STATUS } from '../../src/modules/serials/serial.model.js';
import {
  Order,
  ORDER_TYPES,
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS
} from '../../src/modules/orders/order.model.js';
import { PosShift, SHIFT_STATUS } from '../../src/modules/shifts/posShift.model.js';
import { ApprovalRequest, APPROVAL_TYPES, APPROVAL_LEVELS, APPROVAL_STATUS } from '../../src/modules/approvals/approval.model.js';

setupTestDB();

describe('Branch Manager Wave 2: Cash Monitor, Discrepancy Resolution & Privilege Approvals (UC-BM-03 & UC-BM-04)', () => {
  let branchA;
  let branchB;
  let managerA;
  let staffA;
  let managerAToken;
  let managerBToken;
  let staffAToken;
  let openShift;
  let closedDiscrepancyShift;
  let posOrderHigh;
  let skuId;
  let prodId;

  beforeEach(async () => {
    branchA = await Branch.create({
      branchCode: 'BR-W2-A',
      name: 'Showroom Q1 Wave 2',
      address: '100 Lê Lợi, Q1',
      phone: '0901111111',
      location: { type: 'Point', coordinates: [106.7, 10.77] },
      isActive: true
    });

    branchB = await Branch.create({
      branchCode: 'BR-W2-B',
      name: 'Showroom Thủ Đức Wave 2',
      address: '50 Võ Văn Ngân',
      phone: '0902222222',
      location: { type: 'Point', coordinates: [106.76, 10.85] },
      isActive: true
    });

    managerA = await User.create({
      fullName: 'Quản Lý Q1',
      email: 'mgr.w2.a@techstore.com',
      phone: '0909400001',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchA._id,
      isActive: true
    });
    const loginMgrA = await request(app).post('/api/v1/auth/login').send({
      identifier: 'mgr.w2.a@techstore.com',
      password: 'Pass@123'
    });
    managerAToken = loginMgrA.body.data.accessToken;

    await User.create({
      fullName: 'Quản Lý Thủ Đức',
      email: 'mgr.w2.b@techstore.com',
      phone: '0909400002',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchB._id,
      isActive: true
    });
    const loginMgrB = await request(app).post('/api/v1/auth/login').send({
      identifier: 'mgr.w2.b@techstore.com',
      password: 'Pass@123'
    });
    managerBToken = loginMgrB.body.data.accessToken;

    staffA = await User.create({
      fullName: 'Thu Ngân Q1',
      email: 'staff.w2.a@techstore.com',
      phone: '0909400003',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchA._id,
      isActive: true
    });
    const loginStaffA = await request(app).post('/api/v1/auth/login').send({
      identifier: 'staff.w2.a@techstore.com',
      password: 'Pass@123'
    });
    staffAToken = loginStaffA.body.data.accessToken;

    prodId = new mongoose.Types.ObjectId();
    skuId = new mongoose.Types.ObjectId();

    await BranchInventory.create({
      branchId: branchA._id,
      productId: prodId,
      productSkuId: skuId,
      quantity: 2
    });

    openShift = await PosShift.create({
      shiftCode: 'SHF-W2-OPEN',
      branchId: branchA._id,
      cashierId: staffA._id,
      status: SHIFT_STATUS.OPEN,
      openingBalance: 2000000,
      cashSales: 30000000,
      expectedEndingBalance: 32000000
    });

    closedDiscrepancyShift = await PosShift.create({
      shiftCode: 'SHF-W2-DIFF',
      branchId: branchA._id,
      cashierId: staffA._id,
      status: SHIFT_STATUS.CLOSED,
      openingBalance: 1000000,
      cashSales: 5000000,
      expectedEndingBalance: 6000000,
      actualEndingBalance: 5900000,
      discrepancy: -100000,
      discrepancyNote: 'Thối dư tiền lẻ',
      closedAt: new Date()
    });

    const itemId = new mongoose.Types.ObjectId();
    posOrderHigh = await Order.create({
      orderCode: 'POS-W2-001',
      orderType: ORDER_TYPES.POS_STORE,
      branchId: branchA._id,
      staffId: staffA._id,
      customerInfo: { fullName: 'Nguyễn Minh Quân', phone: '0911223344' },
      items: [
        {
          _id: itemId,
          productId: prodId,
          productSkuId: skuId,
          productName: 'MacBook Pro 14 M3',
          sku: 'MBP14-M3',
          quantity: 1,
          unitPrice: 28000000,
          subtotal: 28000000,
          serialsAssigned: ['SN-W2-MBP01']
        }
      ],
      totalAmount: 28000000,
      paymentMethod: PAYMENT_METHODS.CASH,
      paymentStatus: PAYMENT_STATUS.PAID,
      orderStatus: ORDER_STATUS.COMPLETED
    });

    await Serial.create({
      serialNumber: 'SN-W2-MBP01',
      productId: prodId,
      productSkuId: skuId,
      branchId: branchA._id,
      status: SERIAL_STATUS.SOLD,
      orderId: posOrderHigh._id,
      orderItemId: itemId,
      soldAt: new Date()
    });
  });

  describe('UC-BM-03: Giám sát két tiền & Biên bản xử lý lệch tiền cuối ca', () => {
    it('BRANCH_MANAGER xem được két tiền trực tiếp và xử lý ca bị lệch tiền', async () => {
      const monitorRes = await request(app)
        .get('/api/v1/shifts/monitor')
        .set('Authorization', `Bearer ${managerAToken}`);

      expect(monitorRes.status).toBe(200);
      expect(monitorRes.body.data.openShiftsCount).toBe(1);
      expect(monitorRes.body.data.totalLiveCashInDrawers).toBe(32000000);
      expect(monitorRes.body.data.unresolvedDiscrepancyCount).toBe(1);

      // Chặn STAFF tự gọi /monitor hoặc /resolve-discrepancy
      const staffMonitor = await request(app)
        .get('/api/v1/shifts/monitor')
        .set('Authorization', `Bearer ${staffAToken}`);
      expect(staffMonitor.status).toBe(403);

      // Manager xử lý lệch tiền ca CLOSED
      const resolveRes = await request(app)
        .patch(`/api/v1/shifts/${closedDiscrepancyShift._id}/resolve-discrepancy`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({
          resolutionType: 'DEDUCT_STAFF',
          note: 'Đã đối chiếu camera và khấu trừ quỹ ca nhân viên'
        });

      expect(resolveRes.status).toBe(200);
      expect(resolveRes.body.data.shift.discrepancyResolution.status).toBe('RESOLVED');
      expect(resolveRes.body.data.shift.discrepancyResolution.resolutionType).toBe('DEDUCT_STAFF');

      const monitorAfter = await request(app)
        .get('/api/v1/shifts/monitor')
        .set('Authorization', `Bearer ${managerAToken}`);
      expect(monitorAfter.body.data.unresolvedDiscrepancyCount).toBe(0);
    });
  });

  describe('UC-BM-04: Phê duyệt đặc quyền (Hoàn tiền > 5tr, Chi két > 1tr, Hủy đơn POS)', () => {
    it('Chặn STAFF tự hoàn tiền > 5tr và tự chi két > 1tr (HTTP 403 APPROVAL_REQUIRED)', async () => {
      const rtnRes = await request(app)
        .post(`/api/v1/orders/${posOrderHigh._id}/return`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          items: [
            {
              productSkuId: skuId.toString(),
              quantity: 1,
              condition: 'GOOD',
              serialsReturned: ['SN-W2-MBP01']
            }
          ],
          refundMethod: 'CASH',
          reason: 'Khách đổi sang bản RAM cao hơn'
        });
      expect(rtnRes.status).toBe(403);
      expect(rtnRes.body.errorCode).toBe('APPROVAL_REQUIRED');

      const vchRes = await request(app)
        .post(`/api/v1/shifts/${openShift._id}/vouchers`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: 'OUT',
          category: 'Điện nước / Thuê ngoài',
          amount: 2500000,
          reason: 'Thanh toán tiền điện tháng này'
        });
      expect(vchRes.status).toBe(403);
      expect(vchRes.body.errorCode).toBe('APPROVAL_REQUIRED');
    });

    it('STAFF gửi yêu cầu hoàn tiền 28tr -> Manager Q1 bấm Duyệt -> Tự động hoàn kho, Serial & trừ két ca', async () => {
      const createRes = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.HIGH_VALUE_RETURN,
          targetId: posOrderHigh._id.toString(),
          reason: 'Khách muốn trả MacBook 28tr hoàn tiền mặt',
          payload: {
            refundMethod: 'CASH',
            items: [
              {
                productSkuId: skuId.toString(),
                quantity: 1,
                condition: 'GOOD',
                serialsReturned: ['SN-W2-MBP01']
              }
            ]
          }
        });

      expect(createRes.status).toBe(201);
      const approvalId = createRes.body.data.request._id;
      expect(createRes.body.data.request.estimatedAmount).toBe(28000000);

      // Chặn Manager chi nhánh khác duyệt (HTTP 403)
      const crossApprove = await request(app)
        .patch(`/api/v1/approvals/${approvalId}/approve`)
        .set('Authorization', `Bearer ${managerBToken}`)
        .send({ reviewNote: 'Duyệt nhầm' });
      expect(crossApprove.status).toBe(403);

      // Chặn STAFF tự duyệt yêu cầu của mình (HTTP 403)
      const selfApprove = await request(app)
        .patch(`/api/v1/approvals/${approvalId}/approve`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({});
      expect(selfApprove.status).toBe(403);

      // Manager Q1 duyệt -> Tự động thực thi OrderReturnService
      const approveRes = await request(app)
        .patch(`/api/v1/approvals/${approvalId}/approve`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ reviewNote: 'Đã kiểm tra máy nguyên vẹn, đồng ý hoàn tiền' });

      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.request.status).toBe(APPROVAL_STATUS.APPROVED);
      expect(approveRes.body.data.request.executionResult.orderStatus).toBe(ORDER_STATUS.RETURNED);

      const inv = await BranchInventory.findOne({ branchId: branchA._id, productSkuId: skuId }).lean();
      expect(inv.quantity).toBe(3);

      const sn = await Serial.findOne({ serialNumber: 'SN-W2-MBP01' }).lean();
      expect(sn.status).toBe(SERIAL_STATUS.IN_STOCK);

      const shiftAfter = await PosShift.findById(openShift._id).lean();
      expect(shiftAfter.cashRefunds).toBe(28000000);
      expect(shiftAfter.expectedEndingBalance).toBe(4000000);
    });

    it('STAFF gửi yêu cầu chi két 2.5tr -> Manager duyệt -> Tự động trừ két; Và luồng Từ chối hủy hóa đơn POS', async () => {
      // 1. Large cash-out approval
      const cashReq = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.LARGE_CASH_OUT,
          targetId: openShift._id.toString(),
          reason: 'Thanh toán phí bảo trì máy lạnh',
          payload: { category: 'Bảo trì cửa hàng', amount: 2500000 }
        });
      expect(cashReq.status).toBe(201);

      const alertsRes = await request(app)
        .get('/api/v1/approvals/alerts')
        .set('Authorization', `Bearer ${managerAToken}`);
      expect(alertsRes.status).toBe(200);
      expect(alertsRes.body.data.pendingCount).toBe(1);

      const cashApprove = await request(app)
        .patch(`/api/v1/approvals/${cashReq.body.data.request._id}/approve`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ reviewNote: 'Đồng ý chi' });
      expect(cashApprove.status).toBe(200);

      const shiftAfter = await PosShift.findById(openShift._id).lean();
      expect(shiftAfter.cashOutTotal).toBe(2500000);
      expect(shiftAfter.expectedEndingBalance).toBe(29500000);

      // 2. Reject VOID_POS_ORDER -> Order vẫn giữ nguyên COMPLETED
      const voidReq = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.VOID_POS_ORDER,
          targetId: posOrderHigh._id.toString(),
          reason: 'Xin hủy hóa đơn do khách đổi ý'
        });
      expect(voidReq.status).toBe(201);

      const rejectRes = await request(app)
        .patch(`/api/v1/approvals/${voidReq.body.data.request._id}/reject`)
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ reviewNote: 'Đơn đã giao máy, chuyển sang quy trình trả hàng nếu cần' });
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.data.request.status).toBe(APPROVAL_STATUS.REJECTED);

      const ordStillCompleted = await Order.findById(posOrderHigh._id).lean();
      expect(ordStillCompleted.orderStatus).toBe(ORDER_STATUS.COMPLETED);
    });
  });

  describe('Wave 4: Approval Security, Discount Cap & 2-Way Bell Alerts', () => {
    it('Chặn STAFF gửi LARGE_CASH_OUT vào ca của đồng nghiệp (403 ACCESS_DENIED) & chặn STAFF gửi EXECUTIVE_EXPENSE (403 FORBIDDEN)', async () => {
      const otherStaff = await User.create({
        fullName: 'Staff A2',
        email: 'staff.a2.appr@techstore.com',
        phone: '0909333444',
        passwordHash: 'Pass@123',
        role: USER_ROLES.STAFF,
        branchId: branchA._id,
        isActive: true
      });
      const otherShift = await PosShift.create({
        shiftCode: 'SHF-OTHER-A2',
        branchId: branchA._id,
        cashierId: otherStaff._id,
        openedAt: new Date(),
        status: SHIFT_STATUS.OPEN,
        openingBalance: 3000000,
        expectedEndingBalance: 3000000
      });

      const resOtherShift = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.LARGE_CASH_OUT,
          targetId: otherShift._id.toString(),
          reason: 'Chi hộ ca đồng nghiệp',
          payload: { category: 'Khác', amount: 1500000 }
        });
      expect(resOtherShift.status).toBe(403);
      expect(resOtherShift.body.errorCode).toBe('ACCESS_DENIED');

      const resExec = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
          targetId: new mongoose.Types.ObjectId().toString(),
          reason: 'Thu ngân không được gửi chi phí cấp HQ'
        });
      expect(resExec.status).toBe(403);
      expect(resExec.body.errorCode).toBe('FORBIDDEN');
    });

    it('HIGH_VALUE_RETURN chuẩn hóa estimatedAmount theo discountAmount & chặn vượt remainingQty (RETURN_QUANTITY_EXCEEDED)', async () => {
      const discOrd = await Order.create({
        orderCode: 'ORD-W4-DISC-01',
        orderType: ORDER_TYPES.POS_STORE,
        branchId: branchA._id,
        staffId: staffA._id,
        customerInfo: { fullName: 'Khách Giảm Giá W4', phone: '0909777111' },
        items: [
          {
            productId: posOrderHigh.items[0].productId,
            productSkuId: skuId,
            productName: 'MacBook Pro W4',
            sku: 'MBP-W4',
            quantity: 1,
            unitPrice: 28000000,
            subtotal: 28000000,
            serialsAssigned: []
          }
        ],
        discountAmount: 500000,
        totalAmount: 27500000,
        paymentMethod: PAYMENT_METHODS.CASH,
        paymentStatus: PAYMENT_STATUS.PAID,
        orderStatus: ORDER_STATUS.COMPLETED
      });

      const resOverQty = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.HIGH_VALUE_RETURN,
          targetId: discOrd._id.toString(),
          reason: 'Trả vượt số lượng',
          payload: { items: [{ productSkuId: skuId.toString(), quantity: 2 }] }
        });
      expect(resOverQty.status).toBe(400);
      expect(resOverQty.body.errorCode).toBe('RETURN_QUANTITY_EXCEEDED');

      const resValid = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.HIGH_VALUE_RETURN,
          targetId: discOrd._id.toString(),
          reason: 'Hoàn đơn có chiết khấu',
          payload: { items: [{ productSkuId: skuId.toString(), quantity: 1 }] }
        });
      expect(resValid.status).toBe(201);
      expect(resValid.body.data.request.estimatedAmount).toBe(27500000);
    });

    it('getAlerts của BRANCH_MANAGER bỏ qua yêu cầu cấp EXECUTIVE & STAFF nhận mode STAFF_DECISIONS trong 24h', async () => {
      await ApprovalRequest.create([
        {
          requestCode: 'APR-W4-EXEC-HIDDEN',
          branchId: branchA._id,
          type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
          approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
          status: APPROVAL_STATUS.PENDING,
          requestedBy: { userId: managerA._id, fullName: managerA.fullName, role: USER_ROLES.BRANCH_MANAGER },
          targetModel: 'BranchExpense',
          targetId: new mongoose.Types.ObjectId(),
          targetCode: 'EXP-W4-01',
          estimatedAmount: 15000000,
          reason: 'Chi phí cấp HQ'
        },
        {
          requestCode: 'APR-W4-STAFF-DONE',
          branchId: branchA._id,
          type: APPROVAL_TYPES.LARGE_CASH_OUT,
          approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
          status: APPROVAL_STATUS.APPROVED,
          requestedBy: { userId: staffA._id, fullName: staffA.fullName, role: USER_ROLES.STAFF },
          targetModel: 'PosShift',
          targetId: openShift._id,
          targetCode: openShift.shiftCode,
          estimatedAmount: 1500000,
          reason: 'Đã duyệt chi',
          reviewedBy: { userId: managerA._id, fullName: managerA.fullName },
          reviewedAt: new Date()
        }
      ]);

      const mgrAlerts = await request(app)
        .get('/api/v1/approvals/alerts')
        .set('Authorization', `Bearer ${managerAToken}`);
      expect(mgrAlerts.status).toBe(200);
      expect(mgrAlerts.body.data.mode).toBe('MANAGER_PENDING');
      expect(mgrAlerts.body.data.pendingCount).toBe(0);

      const staffAlerts = await request(app)
        .get('/api/v1/approvals/alerts')
        .set('Authorization', `Bearer ${staffAToken}`);
      expect(staffAlerts.status).toBe(200);
      expect(staffAlerts.body.data.mode).toBe('STAFF_DECISIONS');
      expect(staffAlerts.body.data.pendingCount).toBe(1);
    });

    it('BRANCH_MANAGER mặc định chỉ xem phiếu cấp BRANCH_MANAGER, có thể chuyển sang EXECUTIVE và tìm kiếm ?search=', async () => {
      await ApprovalRequest.create({
        requestCode: 'APR-W4-EXEC-HIDDEN-LIST',
        type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
        approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
        branchId: branchA._id,
        requestedBy: { userId: managerA._id, fullName: managerA.fullName, role: managerA.role },
        targetModel: 'BranchExpense',
        targetId: new mongoose.Types.ObjectId(),
        targetCode: 'OPEX-HIDDEN-01',
        estimatedAmount: 15000000,
        reason: 'Chi phí sửa chữa showroom vượt ngưỡng quản lý',
        status: APPROVAL_STATUS.PENDING
      });

      const defaultList = await request(app)
        .get('/api/v1/approvals')
        .set('Authorization', `Bearer ${managerAToken}`);
      expect(defaultList.status).toBe(200);
      const defaultCodes = defaultList.body.data.requests.map((item) => item.requestCode);
      expect(defaultCodes).not.toContain('APR-W4-EXEC-HIDDEN-LIST');

      const execList = await request(app)
        .get('/api/v1/approvals?approvalLevel=EXECUTIVE')
        .set('Authorization', `Bearer ${managerAToken}`);
      expect(execList.status).toBe(200);
      const execCodes = execList.body.data.requests.map((item) => item.requestCode);
      expect(execCodes).toContain('APR-W4-EXEC-HIDDEN-LIST');

      const searchRes = await request(app)
        .get('/api/v1/approvals?approvalLevel=EXECUTIVE&search=OPEX-HIDDEN-01')
        .set('Authorization', `Bearer ${managerAToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.requests).toHaveLength(1);
      expect(searchRes.body.data.requests[0].requestCode).toBe('APR-W4-EXEC-HIDDEN-LIST');
    });

    it('PATCH /api/v1/approvals/:id/cancel cho phép người tạo tự hủy phiếu PENDING, chặn người khác (403) và chặn hủy phiếu đã xử lý (400)', async () => {
      const created = await request(app)
        .post('/api/v1/approvals')
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({
          type: APPROVAL_TYPES.LARGE_CASH_OUT,
          targetId: openShift._id.toString(),
          reason: 'Chi tạm ứng giao hàng nội bộ',
          payload: { category: 'Vận chuyển', amount: 1500000 }
        });
      expect(created.status).toBe(201);
      const reqId = created.body.data.request._id;

      const otherCancel = await request(app)
        .patch(`/api/v1/approvals/${reqId}/cancel`)
        .set('Authorization', `Bearer ${managerBToken}`)
        .send({ reviewNote: 'Hủy hộ chi nhánh khác' });
      expect(otherCancel.status).toBe(403);

      const selfCancel = await request(app)
        .patch(`/api/v1/approvals/${reqId}/cancel`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ reviewNote: 'Nhập nhầm số tiền chi' });
      expect(selfCancel.status).toBe(200);
      expect(selfCancel.body.data.request.status).toBe(APPROVAL_STATUS.CANCELLED);
      expect(selfCancel.body.data.request.reviewNote).toBe('Nhập nhầm số tiền chi');

      const cancelAgain = await request(app)
        .patch(`/api/v1/approvals/${reqId}/cancel`)
        .set('Authorization', `Bearer ${staffAToken}`)
        .send({ reviewNote: 'Hủy lại' });
      expect(cancelAgain.status).toBe(400);
    });
  });
});
