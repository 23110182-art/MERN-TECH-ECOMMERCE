import request from 'supertest';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { seedDatabase } from '../../src/scripts/seed.js';
import { verifySeedIntegrity } from '../../src/scripts/seed/verifySeedIntegrity.js';
import { PosShift, VOUCHER_TYPES } from '../../src/modules/shifts/posShift.model.js';
import { WarrantyTicket, WARRANTY_STATUS } from '../../src/modules/warranty/warranty.model.js';
import { Serial, SERIAL_STATUS } from '../../src/modules/serials/serial.model.js';

setupTestDB();

describe('Seed Script Smoke Test: 6-Layer Normalized Seed & 12 Invariants', () => {
  test('seedDatabase() chạy không lỗi, đạt chuẩn 12 bất biến và đổ đủ dữ liệu cho POS, Branch Manager & HQ Hub', async () => {
    await seedDatabase({ connect: false, disconnect: false });

    const integrity = await verifySeedIntegrity();
    expect(integrity.passed).toBe(true);
    expect(integrity.checks.length).toBe(12);

    const [adminLogin, mgrLogin, staffLogin, cusLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        identifier: 'admin@techstore.com',
        password: '123456'
      }),
      request(app).post('/api/v1/auth/login').send({
        identifier: 'manager.q1@techstore.com',
        password: '123456'
      }),
      request(app).post('/api/v1/auth/login').send({
        identifier: 'staff.q1@techstore.com',
        password: '123456'
      }),
      request(app).post('/api/v1/auth/login').send({
        identifier: 'customer@gmail.com',
        password: '123456'
      })
    ]);

    expect(adminLogin.status).toBe(200);
    expect(mgrLogin.status).toBe(200);
    expect(staffLogin.status).toBe(200);
    expect(cusLogin.status).toBe(200);

    const adminToken = adminLogin.body.data.accessToken;
    const mgrToken = mgrLogin.body.data.accessToken;
    const staffToken = staffLogin.body.data.accessToken;
    const cusToken = cusLogin.body.data.accessToken;

    const [
      cmdRes,
      vendorsRes,
      replenishRes,
      deadStockRes,
      pnlRes,
      forecastRes,
      overviewRes,
      approvalsRes,
      stocktakeRes,
      complaintsRes,
      rosterRes,
      myShiftRes
    ] = await Promise.all([
      request(app).get('/api/v1/hq/command-center').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/procurement/vendors').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/hq/supply-chain/replenishment-suggestions').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/hq/supply-chain/dead-stock-suggestions').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/hq/finance/pnl').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/hq/bi/demand-forecast').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/analytics/overview').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/approvals?status=PENDING').set('Authorization', `Bearer ${mgrToken}`),
      request(app).get('/api/v1/inventory/stocktakes').set('Authorization', `Bearer ${mgrToken}`),
      request(app).get('/api/v1/complaints').set('Authorization', `Bearer ${mgrToken}`),
      request(app).get('/api/v1/roster').set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/api/v1/shifts/current').set('Authorization', `Bearer ${staffToken}`)
    ]);

    expect(cmdRes.status).toBe(200);
    expect(cmdRes.body.data.queues.length).toBeGreaterThanOrEqual(1);
    expect(cmdRes.body.data.summary.pendingHqActions).toBeGreaterThanOrEqual(1);

    expect(vendorsRes.status).toBe(200);
    expect(vendorsRes.body.data.vendors.length).toBe(3);
    expect(vendorsRes.body.data.totalOutstandingDebt).toBeGreaterThan(0);

    expect(replenishRes.status).toBe(200);
    expect(replenishRes.body.data.suggestions.length).toBeGreaterThanOrEqual(1);

    expect(deadStockRes.status).toBe(200);
    expect(deadStockRes.body.data.suggestions.length).toBeGreaterThanOrEqual(1);

    expect(pnlRes.status).toBe(200);
    expect(pnlRes.body.data.totals.netRevenue).toBeGreaterThan(0);
    expect(pnlRes.body.data.totals.cogs).toBeGreaterThan(0);
    expect(pnlRes.body.data.totals.totalOpex).toBeGreaterThan(0);

    expect(forecastRes.status).toBe(200);
    expect(forecastRes.body.data.items.length).toBeGreaterThanOrEqual(1);

    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.branchPerformance.length).toBe(5);

    expect(approvalsRes.status).toBe(200);
    expect(approvalsRes.body.data.requests.length).toBeGreaterThanOrEqual(1);

    expect(stocktakeRes.status).toBe(200);
    expect(stocktakeRes.body.data.stocktakes.length).toBeGreaterThanOrEqual(1);

    expect(complaintsRes.status).toBe(200);
    expect(complaintsRes.body.data.complaints.length).toBeGreaterThanOrEqual(2);

    expect(rosterRes.status).toBe(200);
    expect(rosterRes.body.data.schedules.length).toBeGreaterThanOrEqual(3);

    expect(myShiftRes.status).toBe(200);
    expect(myShiftRes.body.data.shift.shiftCode).toBe('SHF-TODAY-Q1-OPEN');

    // Kiểm tra dữ liệu Customer Omnichannel (Gói 1 - Gói 4)
    const [cusOrdersRes, cusCartRes, cusReviewsRes, cusSupportRes, branchKpiRes, recsRes] = await Promise.all([
      request(app).get('/api/v1/orders/my-orders?limit=50').set('Authorization', `Bearer ${cusToken}`),
      request(app).get('/api/v1/cart').set('Authorization', `Bearer ${cusToken}`),
      request(app).get('/api/v1/reviews/my-reviews').set('Authorization', `Bearer ${cusToken}`),
      request(app).get('/api/v1/complaints/my-requests').set('Authorization', `Bearer ${cusToken}`),
      request(app).get('/api/v1/analytics/branch-staff-kpi?range=7d').set('Authorization', `Bearer ${mgrToken}`),
      request(app).get('/api/v1/products/recommendations?limit=4')
    ]);

    expect(cusOrdersRes.status).toBe(200);
    expect(cusOrdersRes.body.data.orders.some((o) => o.orderCode === 'ORD-POS-CUS-OMNI')).toBe(true);

    expect(cusCartRes.status).toBe(200);
    expect(cusCartRes.body.data.cart.totalQuantity).toBeGreaterThanOrEqual(1);

    expect(cusReviewsRes.status).toBe(200);
    expect(cusReviewsRes.body.data.reviews.length).toBeGreaterThanOrEqual(2);

    expect(cusSupportRes.status).toBe(200);
    expect(cusSupportRes.body.data.requests.length).toBeGreaterThanOrEqual(2);

    expect(branchKpiRes.status).toBe(200);
    expect(branchKpiRes.body.data.ranking.some((r) => r.fiveStarReviewsCount >= 1)).toBe(true);

    expect(recsRes.status).toBe(200);
    expect(recsRes.body.data.products.length).toBeGreaterThanOrEqual(1);

    // Wave 1 Seed Invariant Check: Toàn bộ PosShift phải khớp 100% công thức quỹ két
    const allShifts = await PosShift.find({}).lean();
    expect(allShifts.length).toBeGreaterThanOrEqual(3);
    for (const sh of allShifts) {
      const drops = (sh.cashDrops || []).reduce((s, d) => s + Number(d.amount || 0), 0);
      const vIn = (sh.cashVouchers || [])
        .filter((v) => v.type === VOUCHER_TYPES.IN)
        .reduce((s, v) => s + Number(v.amount || 0), 0);
      const vOut = (sh.cashVouchers || [])
        .filter((v) => v.type === VOUCHER_TYPES.OUT)
        .reduce((s, v) => s + Number(v.amount || 0), 0);
      const expected =
        Number(sh.openingBalance || 0) +
        Number(sh.cashSales || 0) +
        vIn -
        Number(sh.cashRefunds || 0) -
        vOut -
        drops;
      expect(sh.cashInTotal).toBe(vIn);
      expect(sh.cashOutTotal).toBe(vOut);
      expect(sh.expectedEndingBalance).toBe(expected);
    }

    // Kiểm tra SHF-CLOSED-Q1-01 có đúng 2 đơn hàng ORD-POS-Q1-001 & ORD-POS-Q1-002
    const shiftQ1Closed = allShifts.find((s) => s.shiftCode === 'SHF-CLOSED-Q1-01');
    expect(shiftQ1Closed).toBeDefined();
    const shiftQ1Detail = await request(app)
      .get(`/api/v1/shifts/${shiftQ1Closed._id}/detail`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(shiftQ1Detail.status).toBe(200);
    expect(shiftQ1Detail.body.data.orders.length).toBe(2);
    expect(shiftQ1Detail.body.data.orders.map((o) => o.orderCode).sort()).toEqual([
      'ORD-POS-Q1-001',
      'ORD-POS-Q1-002'
    ]);

    // Wave 7 Seed Invariant Checks:
    // 1. KPI cá nhân Thu ngân Q1 có doanh số, ca trực & bảo hành
    const myPerfRes = await request(app)
      .get('/api/v1/analytics/my-performance?range=7d')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(myPerfRes.status).toBe(200);
    expect(myPerfRes.body.data.kpis.totalRevenue).toBeGreaterThan(0);
    expect(myPerfRes.body.data.kpis.shiftCount).toBeGreaterThanOrEqual(1);
    expect(myPerfRes.body.data.kpis.warrantyCount).toBeGreaterThanOrEqual(1);

    // 2. Toàn bộ WarrantyTicket đang mở phải khớp Serial.status === WARRANTY
    const openTickets = await WarrantyTicket.find({
      status: { $nin: [WARRANTY_STATUS.RETURNED, WARRANTY_STATUS.CANCELLED] }
    })
      .select('ticketCode serialNumber')
      .lean();
    expect(openTickets.length).toBeGreaterThanOrEqual(1);
    const ticketSerials = await Serial.find({
      serialNumber: { $in: openTickets.map((t) => t.serialNumber) }
    })
      .select('serialNumber status')
      .lean();
    const serialStatusMap = new Map(ticketSerials.map((s) => [s.serialNumber, s.status]));
    for (const tk of openTickets) {
      expect(serialStatusMap.get(tk.serialNumber)).toBe(SERIAL_STATUS.WARRANTY);
    }
  }, 30000);
});
