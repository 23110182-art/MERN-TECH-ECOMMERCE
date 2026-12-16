import request from 'supertest';
import mongoose from 'mongoose';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { SettlementService } from '../../src/modules/accounting/settlement.service.js';
import {
  InterBranchSettlement,
  SETTLEMENT_STATUS,
  SETTLEMENT_TYPE
} from '../../src/modules/accounting/interBranchSettlement.model.js';
import { AuditLog, AUDIT_ACTIONS } from '../../src/modules/audit/auditLog.model.js';

setupTestDB();

describe('Inter-Branch Settlement & Clearing', () => {
  let hqBranch;
  let branchQ1;
  let branchTD;
  let adminToken;
  let managerQ1Token;

  beforeEach(async () => {
    hqBranch = await Branch.create({
      branchCode: 'BR-HQ-STL',
      name: 'Trụ sở chính HQ',
      address: '100 Lê Lợi',
      phone: '0901000000',
      location: { type: 'Point', coordinates: [106.69, 10.77] },
      isHeadquarter: true,
      isActive: true
    });

    branchQ1 = await Branch.create({
      branchCode: 'BR-Q1-STL',
      name: 'Showroom Q1',
      address: '101 Nguyễn Huệ',
      phone: '0901000001',
      location: { type: 'Point', coordinates: [106.7, 10.77] },
      isActive: true
    });

    branchTD = await Branch.create({
      branchCode: 'BR-TD-STL',
      name: 'Showroom Thủ Đức',
      address: '200 Võ Văn Ngân',
      phone: '0901000002',
      location: { type: 'Point', coordinates: [106.76, 10.85] },
      isActive: true
    });

    await User.create({
      fullName: 'HQ Admin Settlement',
      email: 'admin.stl@techstore.com',
      phone: '0908000001',
      passwordHash: 'Pass@123',
      role: USER_ROLES.SUPER_ADMIN,
      branchId: hqBranch._id,
      isActive: true
    });

    await User.create({
      fullName: 'Manager Q1 Settlement',
      email: 'mgr.q1.stl@techstore.com',
      phone: '0908000002',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchQ1._id,
      isActive: true
    });

    adminToken = (
      await request(app).post('/api/v1/auth/login').send({
        identifier: 'admin.stl@techstore.com',
        password: 'Pass@123'
      })
    ).body.data.accessToken;

    managerQ1Token = (
      await request(app).post('/api/v1/auth/login').send({
        identifier: 'mgr.q1.stl@techstore.com',
        password: 'Pass@123'
      })
    ).body.data.accessToken;
  });

  it('Chỉ tạo bù trừ cho đơn thanh toán tập trung (VNPAY), dùng giá vốn thực tế & bỏ qua đơn CASH', async () => {
    const cashOrder = {
      _id: new mongoose.Types.ObjectId(),
      orderCode: 'ORD-CASH-01',
      orderType: 'B2C_ONLINE',
      fulfillmentMethod: 'CLICK_COLLECT',
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      orderStatus: 'COMPLETED',
      branchId: branchQ1._id,
      totalAmount: 10000000,
      items: [{ quantity: 1, costPrice: 8000000 }]
    };

    const skipped = await SettlementService.recordOrderSettlement(cashOrder);
    expect(skipped).toBeNull();

    const vnpayOrder = {
      _id: new mongoose.Types.ObjectId(),
      orderCode: 'ORD-VNPAY-01',
      orderType: 'B2C_ONLINE',
      fulfillmentMethod: 'DELIVERY',
      paymentMethod: 'VNPAY',
      paymentStatus: 'PAID',
      orderStatus: 'COMPLETED',
      branchId: branchQ1._id,
      totalAmount: 20000000,
      items: [{ quantity: 2, costPrice: 7500000 }]
    };

    const created = await SettlementService.recordOrderSettlement(vnpayOrder);
    expect(created).not.toBeNull();
    expect(created.type).toBe(SETTLEMENT_TYPE.CROSS_BRANCH_DISPATCH);
    expect(created.cogsAmount).toBe(15000000);
    expect(created.fulfillmentFee).toBe(600000);
    expect(created.totalPayableToBranch).toBe(15600000);
  });

  it('Hủy phiếu bù trừ khi đơn bị hủy/hoàn trả, chặn duyệt phiếu CANCELLED & ghi AuditLog khi SETTLED', async () => {
    const orderId1 = new mongoose.Types.ObjectId();
    const orderId2 = new mongoose.Types.ObjectId();
    const orderIdTD = new mongoose.Types.ObjectId();

    const s1 = await InterBranchSettlement.create({
      settlementCode: 'STL-TEST-001',
      type: SETTLEMENT_TYPE.CLICK_AND_COLLECT_PAYOUT,
      orderId: orderId1,
      orderCode: 'ORD-STL-1',
      sourceBranchId: hqBranch._id,
      fulfillingBranchId: branchQ1._id,
      orderAmount: 10000000,
      cogsAmount: 8200000,
      fulfillmentFee: 300000,
      totalPayableToBranch: 8500000,
      status: SETTLEMENT_STATUS.PENDING_CLEARING
    });

    const s2 = await InterBranchSettlement.create({
      settlementCode: 'STL-TEST-002',
      type: SETTLEMENT_TYPE.CROSS_BRANCH_DISPATCH,
      orderId: orderId2,
      orderCode: 'ORD-STL-2',
      sourceBranchId: hqBranch._id,
      fulfillingBranchId: branchQ1._id,
      orderAmount: 5000000,
      cogsAmount: 4000000,
      fulfillmentFee: 150000,
      totalPayableToBranch: 4150000,
      status: SETTLEMENT_STATUS.PENDING_CLEARING
    });

    await InterBranchSettlement.create({
      settlementCode: 'STL-TEST-TD',
      type: SETTLEMENT_TYPE.CROSS_BRANCH_DISPATCH,
      orderId: orderIdTD,
      orderCode: 'ORD-STL-TD',
      sourceBranchId: hqBranch._id,
      fulfillingBranchId: branchTD._id,
      orderAmount: 8000000,
      cogsAmount: 6500000,
      fulfillmentFee: 240000,
      totalPayableToBranch: 6740000,
      status: SETTLEMENT_STATUS.PENDING_CLEARING
    });

    // Hủy s2 khi đơn hoàn trả
    await SettlementService.cancelOrderSettlement(orderId2, 'Hoàn trả toàn bộ đơn');
    const cancelledRes = await request(app)
      .post(`/api/v1/settlements/${s2._id}/settle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankTransferRef: 'VCB-000' });
    expect(cancelledRes.status).toBe(400);
    expect(cancelledRes.body.errorCode).toBe('CANNOT_SETTLE_CANCELLED');

    // BRANCH_MANAGER không được duyệt trả -> 403
    const mgrSettle = await request(app)
      .post(`/api/v1/settlements/${s1._id}/settle`)
      .set('Authorization', `Bearer ${managerQ1Token}`)
      .send({ bankTransferRef: 'VCB-111' });
    expect(mgrSettle.status).toBe(403);

    // SUPER_ADMIN duyệt trả s1 -> 200 + AuditLog
    const okSettle = await request(app)
      .post(`/api/v1/settlements/${s1._id}/settle`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bankTransferRef: 'VCB-FT-999', notes: 'Đã chuyển khoản đợt 1' });
    expect(okSettle.status).toBe(200);
    expect(okSettle.body.data.settlement.status).toBe(SETTLEMENT_STATUS.SETTLED);

    const log = await AuditLog.findOne({ action: AUDIT_ACTIONS.SETTLEMENT_PAYMENT }).lean();
    expect(log).not.toBeNull();
    expect(log.target.code).toBe('STL-TEST-001');

    // BRANCH_MANAGER chỉ thấy phiếu thuộc Q1 và summary loại trừ CANCELLED
    const listRes = await request(app)
      .get('/api/v1/settlements')
      .set('Authorization', `Bearer ${managerQ1Token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.settlements.length).toBe(2);
    expect(listRes.body.data.summary.totalSettled).toBe(8500000);
    expect(listRes.body.data.summary.totalFulfillmentFees).toBe(300000);
  });

  it('Hỗ trợ hoàn trả 1 phần, CROSS_BRANCH_EXCHANGE, duyệt hàng loạt & báo/xử lý sai lệch', async () => {
    // 1. Hoàn trả 1 phần -> recalculateAfterPartialReturn
    const partOrderId = new mongoose.Types.ObjectId();
    await InterBranchSettlement.create({
      settlementCode: 'STL-PART-01',
      type: SETTLEMENT_TYPE.CLICK_AND_COLLECT_PAYOUT,
      orderId: partOrderId,
      orderCode: 'ORD-PART-01',
      sourceBranchId: hqBranch._id,
      fulfillingBranchId: branchQ1._id,
      orderAmount: 20000000,
      cogsAmount: 16000000,
      fulfillmentFee: 600000,
      totalPayableToBranch: 16600000,
      status: SETTLEMENT_STATUS.PENDING_CLEARING
    });
    const updatedPart = await SettlementService.recalculateAfterPartialReturn(
      {
        _id: partOrderId,
        totalAmount: 20000000,
        refundedAmount: 10000000,
        items: [
          { quantity: 1, returnedQuantity: 1, costPrice: 8000000 },
          { quantity: 1, returnedQuantity: 0, costPrice: 8000000 }
        ]
      },
      'Hoàn 1 máy'
    );
    expect(updatedPart.orderAmount).toBe(10000000);
    expect(updatedPart.cogsAmount).toBe(8000000);
    expect(updatedPart.fulfillmentFee).toBe(300000);
    expect(updatedPart.totalPayableToBranch).toBe(8300000);

    // 2. CROSS_BRANCH_EXCHANGE
    const exc = await SettlementService.recordCrossBranchExchange(
      { _id: new mongoose.Types.ObjectId(), orderCode: 'ORD-ORIG-1', branchId: branchTD._id },
      {
        _id: new mongoose.Types.ObjectId(),
        orderCode: 'ORD-NEW-1',
        branchId: branchQ1._id,
        totalAmount: 15000000,
        items: [{ quantity: 1, costPrice: 12000000 }]
      }
    );
    expect(exc.type).toBe(SETTLEMENT_TYPE.CROSS_BRANCH_EXCHANGE);
    expect(exc.cogsAmount).toBe(12000000);

    // 3. Batch settle (duyệt hàng loạt)
    const batchRes = await request(app)
      .post('/api/v1/settlements/batch-settle')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        ids: [updatedPart._id.toString(), exc._id.toString()],
        bankTransferRef: 'VCB-BATCH-001',
        notes: 'Chuyển gộp 2 phiếu'
      });
    expect(batchRes.status).toBe(200);
    expect(batchRes.body.data.settledCount).toBe(2);

    // 4. BRANCH_MANAGER báo sai lệch & SUPER_ADMIN đóng sai lệch
    const flagRes = await request(app)
      .post(`/api/v1/settlements/${updatedPart._id}/report-discrepancy`)
      .set('Authorization', `Bearer ${managerQ1Token}`)
      .send({ note: 'Chưa nhận được tiền trên sao kê ngân hàng Q1' });
    expect(flagRes.status).toBe(200);
    expect(flagRes.body.data.settlement.discrepancyReport.isFlagged).toBe(true);

    const resolveRes = await request(app)
      .patch(`/api/v1/settlements/${updatedPart._id}/resolve-discrepancy`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ resolutionNote: 'Đã đối soát lại và chuyển khoản bổ sung' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.settlement.discrepancyReport.isFlagged).toBe(false);
  });
});
