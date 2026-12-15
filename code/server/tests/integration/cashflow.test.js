import mongoose from 'mongoose';
import request from 'supertest';
import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import { Order, ORDER_TYPES, ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS } from '../../src/modules/orders/order.model.js';
import { InterBranchSettlement, SETTLEMENT_STATUS, SETTLEMENT_TYPE } from '../../src/modules/accounting/interBranchSettlement.model.js';
import { SettlementService } from '../../src/modules/accounting/settlement.service.js';
import { PosShiftService } from '../../src/modules/shifts/posShift.service.js';
import { AuditLog, AUDIT_ACTIONS } from '../../src/modules/audit/auditLog.model.js';

setupTestDB();

const { ObjectId } = mongoose.Types;

async function login(role, branchId) {
  const email = `${role.toLowerCase()}@cashflow.test`;
  const phone = {
    SUPER_ADMIN: '0911111101',
    BRANCH_MANAGER: '0911111102',
    STAFF: '0911111103'
  }[role];
  await User.create({ fullName: role, email, phone, branchId, role, passwordHash: 'Password123!' });
  const response = await request(app).post('/api/v1/auth/login').send({ identifier: email, password: 'Password123!' });
  expect(response.status).toBe(200);
  return `Bearer ${response.body.data.accessToken}`;
}

async function cancelledOrder(branchId) {
  return Order.create({
    orderCode: 'ORD-CASHFLOW-01',
    branchId,
    orderType: ORDER_TYPES.B2C_ONLINE,
    orderStatus: ORDER_STATUS.CANCELLED,
    paymentStatus: PAYMENT_STATUS.PAID,
    paymentMethod: PAYMENT_METHODS.VNPAY,
    totalAmount: 150000,
    items: [{
      productId: new ObjectId(), productSkuId: new ObjectId(), productName: 'Thiết bị thử',
      sku: 'TEST-A', unitPrice: 150000, quantity: 1, subtotal: 150000
    }],
    paymentEntries: [{ method: PAYMENT_METHODS.VNPAY, amount: 150000, reference: 'GATEWAY-1' }]
  });
}

test('Đối soát liên chi nhánh có hai vế và quản lý chỉ xem được vế của chi nhánh mình', async () => {
  const branchA = new ObjectId();
  const branchB = new ObjectId();
  const order = await cancelledOrder(branchA);
  await InterBranchSettlement.create({
    settlementCode: 'STL-CASHFLOW-01', orderId: order._id, orderCode: order.orderCode,
    type: SETTLEMENT_TYPE.CLICK_AND_COLLECT_PAYOUT, sourceBranchId: branchA,
    fulfillingBranchId: branchB, orderAmount: 150000, cogsAmount: 100000,
    fulfillmentFee: 5000, totalPayableToBranch: 105000,
    status: SETTLEMENT_STATUS.SETTLED, clearedAt: new Date()
  });
  const admin = await login(USER_ROLES.SUPER_ADMIN);
  const manager = await login(USER_ROLES.BRANCH_MANAGER, branchA);
  const cashier = await login(USER_ROLES.STAFF, branchA);
  expect((await request(app).get('/api/v1/cashflow').set('Authorization', cashier)).status).toBe(403);

  const all = await request(app).get('/api/v1/cashflow').set('Authorization', admin).query({ search: 'STL-CASHFLOW' });
  expect(all.status).toBe(200);
  expect(all.body.data.entries.map(({ amount }) => amount).sort()).toEqual([-105000, 105000]);
  expect(all.body.data.summary.accounts.BANK).toBe(0);
  expect(all.body.data.summary.payments).toBe(0);

  const own = await request(app).get('/api/v1/cashflow').set('Authorization', manager).query({ branchId: String(branchB), search: 'STL-CASHFLOW' });
  expect(own.status).toBe(200);
  expect(own.body.data.entries).toMatchObject([{ branchId: String(branchA), amount: -105000 }]);
});

test('Xác nhận hoàn tiền lặp chỉ ghi một khoản hoàn và một nhật ký nghiệp vụ', async () => {
  const branch = new ObjectId();
  const admin = await login(USER_ROLES.SUPER_ADMIN);
  const order = await cancelledOrder(branch);
  const refund = (reference) => request(app).patch(`/api/v1/orders/${order.id}/refund-cancelled`)
    .set('Authorization', admin).send({ reference });
  const results = await Promise.all([refund('REF-2026-100'), refund('REF-2026-100')]);
  expect(results.map(({ status }) => status)).toEqual([200, 200]);
  expect((await refund('REF-2026-999')).status).toBe(409);

  const ledger = await request(app).get('/api/v1/cashflow').set('Authorization', admin);
  expect(ledger.status).toBe(200);
  expect(ledger.body.data.summary).toMatchObject({ receipts: 150000, payments: 150000 });
  expect(ledger.body.data.entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'ORDER_REFUND', amount: -150000, reference: 'REF-2026-100' })
  ]));
  expect(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.ORDER_RETURN, 'target.entityId': order._id })).toBe(1);
});

test('Wave 4 (1A): VNPay B2C hạch toán về HQ không đếm trùng chi nhánh, nộp két SAFE->BANK & atomic PosShift', async () => {
  const [hq, branchQ1] = await Branch.create([
    { branchCode: 'BR-HQ', name: 'Trụ sở chính HQ', phone: '0281111111', address: 'TP.HCM', isHeadquarter: true, location: { coordinates: [106.7, 10.7] } },
    { branchCode: 'BR-Q1', name: 'Chi nhánh Q1', phone: '0282222222', address: 'Quận 1', isHeadquarter: false, location: { coordinates: [106.71, 10.77] } }
  ]);
  const admin = await login(USER_ROLES.SUPER_ADMIN);
  const managerQ1 = await login(USER_ROLES.BRANCH_MANAGER, branchQ1._id);

  // Đơn B2C VNPay 1.000.000đ (giá vốn 750.000đ) do Q1 xuất kho
  const order = await Order.create({
    orderCode: 'ORD-VNPAY-HQ-01',
    branchId: branchQ1._id,
    orderType: ORDER_TYPES.B2C_ONLINE,
    orderStatus: ORDER_STATUS.COMPLETED,
    paymentStatus: PAYMENT_STATUS.PAID,
    paymentMethod: PAYMENT_METHODS.VNPAY,
    totalAmount: 1000000,
    completedAt: new Date(),
    items: [{
      productId: new ObjectId(), productSkuId: new ObjectId(), productName: 'Laptop HQ Test',
      sku: 'LAP-HQ-1', unitPrice: 1000000, costPrice: 750000, quantity: 1, subtotal: 1000000
    }],
    paymentEntries: [{ method: PAYMENT_METHODS.VNPAY, amount: 1000000, reference: 'VNP-TXN-1' }]
  });

  // Tạo & tất toán bù trừ dựa trên costPrice thực (750.000 + 3% = 780.000đ)
  const stl = await SettlementService.recordOrderSettlement(order);
  expect(stl.cogsAmount).toBe(750000);
  expect(stl.fulfillmentFee).toBe(30000);
  expect(stl.totalPayableToBranch).toBe(780000);

  const settleRes = await request(app)
    .post(`/api/v1/settlements/${stl._id}/settle`)
    .set('Authorization', admin)
    .send({ bankTransferRef: 'VCB-STL-001' });
  expect(settleRes.status).toBe(200);

  // Kiểm tra dòng tiền chi nhánh Q1: KHÔNG nhận GATEWAY 1Tr, chỉ nhận SETTLEMENT_IN +780k vào BANK
  const cfQ1 = await request(app).get('/api/v1/cashflow').set('Authorization', managerQ1);
  expect(cfQ1.status).toBe(200);
  expect(cfQ1.body.data.summary.accounts.GATEWAY || 0).toBe(0);
  expect(cfQ1.body.data.summary.accounts.BANK).toBe(780000);

  // Kiểm tra dòng tiền HQ: nhận GATEWAY +1Tr, chi SETTLEMENT_OUT -780k từ BANK
  const cfHq = await request(app).get('/api/v1/cashflow').set('Authorization', admin).query({ branchId: String(hq._id) });
  expect(cfHq.status).toBe(200);
  expect(cfHq.body.data.summary.accounts.GATEWAY).toBe(1000000);
  expect(cfHq.body.data.summary.accounts.BANK).toBe(-780000);

  // Kiểm tra dòng tiền toàn chuỗi: receipts đúng 1.000.000đ (không đếm trùng), BANK bù trừ = 0
  const cfAll = await request(app).get('/api/v1/cashflow').set('Authorization', admin);
  expect(cfAll.status).toBe(200);
  expect(cfAll.body.data.summary.receipts).toBe(1000000);
  expect(cfAll.body.data.summary.accounts.BANK).toBe(0);

  // Nộp két sắt ra ngân hàng (SAFE -> BANK) + chặn trùng mã chứng từ (409)
  const dep1 = await request(app).post('/api/v1/cashflow/deposits').set('Authorization', managerQ1)
    .send({ amount: 500000, bankReference: 'DEP-VCB-999', note: 'Nộp tiền mặt cuối ngày' });
  expect(dep1.status).toBe(201);
  const depDup = await request(app).post('/api/v1/cashflow/deposits').set('Authorization', managerQ1)
    .send({ amount: 500000, bankReference: 'DEP-VCB-999' });
  expect(depDup.status).toBe(409);
  expect(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.CASHFLOW_SAFE_DEPOSIT })).toBe(1);

  const cfQ1AfterDep = await request(app).get('/api/v1/cashflow').set('Authorization', managerQ1);
  expect(cfQ1AfterDep.body.data.summary.accounts.SAFE).toBe(-500000);
  expect(cfQ1AfterDep.body.data.summary.accounts.BANK).toBe(780000 + 500000);

  // Kiểm tra SettlementService.cancelOrAdjustOnReturn hủy phiếu PENDING_CLEARING khi trả hàng toàn phần
  const order2 = await Order.create({
    orderCode: 'ORD-VNPAY-RET-02', branchId: branchQ1._id, orderType: ORDER_TYPES.B2C_ONLINE,
    orderStatus: ORDER_STATUS.COMPLETED, paymentStatus: PAYMENT_STATUS.PAID, paymentMethod: PAYMENT_METHODS.VNPAY,
    totalAmount: 500000, items: [{ productId: new ObjectId(), productSkuId: new ObjectId(), productName: 'Phụ kiện', sku: 'PK-1', unitPrice: 500000, costPrice: 300000, quantity: 1, subtotal: 500000 }]
  });
  const stl2 = await SettlementService.recordOrderSettlement(order2);
  expect(stl2.status).toBe(SETTLEMENT_STATUS.PENDING_CLEARING);
  order2.orderStatus = ORDER_STATUS.RETURNED;
  await SettlementService.cancelOrAdjustOnReturn(order2);
  expect((await InterBranchSettlement.findById(stl2._id)).status).toBe(SETTLEMENT_STATUS.CANCELLED);

  // Kiểm tra atomic PosShift.recordCashSale đồng thời không bị lost update
  const cashier = await User.create({
    fullName: 'Cashier Atomic', email: 'atomic@cashflow.test', phone: '0911111199',
    branchId: branchQ1._id, role: USER_ROLES.STAFF, passwordHash: 'Password123!'
  });
  const shift = await PosShiftService.openShift({ branchId: branchQ1._id, openingBalance: 1000000 }, {
    id: cashier._id.toString(), role: cashier.role, branchId: branchQ1._id, fullName: cashier.fullName
  });
  await Promise.all([
    PosShiftService.recordCashSale(branchQ1._id, cashier._id, 200000),
    PosShiftService.recordCashSale(branchQ1._id, cashier._id, 300000),
    PosShiftService.recordCashSale(branchQ1._id, cashier._id, 500000)
  ]);
  const updatedShift = await PosShiftService.getCurrentShift({ id: cashier._id.toString(), role: cashier.role, branchId: branchQ1._id });
  expect(String(updatedShift._id)).toBe(String(shift._id));
  expect(updatedShift.cashSales).toBe(1000000);
  expect(updatedShift.totalOrdersCount).toBe(3);
  expect(updatedShift.expectedEndingBalance).toBe(2000000);
});
