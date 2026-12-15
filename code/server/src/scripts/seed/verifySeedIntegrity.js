import {
  Branch,
  User,
  Product,
  BranchInventory,
  Serial,
  SERIAL_STATUS,
  Vendor,
  PurchaseOrder,
  PO_STATUS,
  StockTransfer,
  TRANSFER_STATUS,
  TransferRequest,
  Stocktake,
  RmaOutbound,
  PosShift,
  SHIFT_STATUS,
  VOUCHER_TYPES,
  Order,
  ORDER_STATUS,
  ORDER_TYPES,
  PAYMENT_METHODS,
  InterBranchSettlement,
  BranchExpense,
  ApprovalRequest,
  WarrantyTicket,
  WARRANTY_STATUS,
  Complaint,
  OrderReview,
  WorkSchedule
} from '../../models/index.js';

/**
 * Kiểm tra toàn bộ 12 bất biến dữ liệu (Cross-Collection Data Invariants INV-01 -> INV-12)
 * theo docs/DATABASE_ERD_AND_SEED_ARCHITECTURE.md.
 * Throw Error nếu bất kỳ bất biến nào bị vi phạm.
 */
export async function verifySeedIntegrity() {
  const failures = [];
  const checks = [];

  const recordCheck = (code, label, ok, detail = '') => {
    checks.push({ code, label, ok, detail });
    if (!ok) {
      failures.push(`[${code}] ${label}: ${detail}`);
    }
  };

  // Load core datasets
  const [
    branches,
    users,
    products,
    inventories,
    serials,
    vendors,
    purchaseOrders,
    transfers,
    shifts,
    orders,
    settlements,
    warrantyTickets,
    reviews,
    stocktakes,
    expenses,
    approvals,
    complaints,
    rmaOutbounds,
    transferRequests,
    workSchedules
  ] = await Promise.all([
    Branch.find({}).lean(),
    User.find({}).lean(),
    Product.find({}).lean(),
    BranchInventory.find({}).lean(),
    Serial.find({}).lean(),
    Vendor.find({}).lean(),
    PurchaseOrder.find({}).lean(),
    StockTransfer.find({}).lean(),
    PosShift.find({}).lean(),
    Order.find({}).lean(),
    InterBranchSettlement.find({}).lean(),
    WarrantyTicket.find({}).lean(),
    OrderReview.find({}).lean(),
    Stocktake.find({}).lean(),
    BranchExpense.find({}).lean(),
    ApprovalRequest.find({}).lean(),
    Complaint.find({}).lean(),
    RmaOutbound.find({}).lean(),
    TransferRequest.find({}).lean(),
    WorkSchedule.find({}).lean()
  ]);

  const branchIds = new Set(branches.map((b) => String(b._id)));
  const userIds = new Set(users.map((u) => String(u._id)));
  const productMap = new Map(products.map((p) => [String(p._id), p]));
  const serialByNumber = new Map(serials.map((s) => [s.serialNumber, s]));
  const serialById = new Map(serials.map((s) => [String(s._id), s]));
  const orderById = new Map(orders.map((o) => [String(o._id), o]));

  // INV-01: BranchInventory non-negative & quantity >= reservedQuantity
  {
    const badInv = inventories.filter(
      (inv) => inv.quantity < 0 || (inv.reservedQuantity ?? 0) < 0 || inv.quantity < (inv.reservedQuantity ?? 0)
    );
    recordCheck(
      'INV-01',
      'BranchInventory số lượng không âm & >= reservedQuantity',
      badInv.length === 0,
      badInv.length ? `${badInv.length} bản ghi vi phạm` : `${inventories.length} bản ghi hợp lệ`
    );
  }

  // INV-02: Serial-managed SKU quantity === IN_STOCK Serial count per (branchId, productSkuId)
  {
    const inStockCountMap = new Map();
    const reservedCountMap = new Map();
    for (const s of serials) {
      const key = `${s.branchId}:${s.productSkuId}`;
      if (s.status === SERIAL_STATUS.IN_STOCK) {
        inStockCountMap.set(key, (inStockCountMap.get(key) || 0) + 1);
      } else if (s.status === SERIAL_STATUS.RESERVED) {
        reservedCountMap.set(key, (reservedCountMap.get(key) || 0) + 1);
      }
    }

    const mismatches = [];
    for (const inv of inventories) {
      const prod = productMap.get(String(inv.productId));
      if (!prod || !prod.isSerialManaged) continue;
      const key = `${inv.branchId}:${inv.productSkuId}`;
      const expectedInStock = inStockCountMap.get(key) || 0;
      const expectedReserved = reservedCountMap.get(key) || 0;
      if (inv.quantity !== expectedInStock || (inv.reservedQuantity ?? 0) !== expectedReserved) {
        mismatches.push(
          `branch=${inv.branchId} sku=${inv.productSkuId}: inv.qty=${inv.quantity} vs serial=${expectedInStock}`
        );
      }
    }
    recordCheck(
      'INV-02',
      'Khớp tồn kho SKU quản lý Serial với số lượng Serial IN_STOCK/RESERVED',
      mismatches.length === 0,
      mismatches.length ? mismatches.slice(0, 3).join('; ') : 'Khớp 100%'
    );
  }

  // INV-03: StockTransfer IN_TRANSIT -> all serialNumbers have Serial.status === TRANSIT
  {
    const inTransitTransfers = transfers.filter((t) => t.status === TRANSFER_STATUS.IN_TRANSIT);
    const badSerials = [];
    for (const trf of inTransitTransfers) {
      for (const sn of trf.serialNumbers || []) {
        const s = serialByNumber.get(sn);
        if (!s || s.status !== SERIAL_STATUS.TRANSIT) {
          badSerials.push(`${trf.transferCode}:${sn}=${s?.status || 'MISSING'}`);
        }
      }
    }
    recordCheck(
      'INV-03',
      'StockTransfer IN_TRANSIT khớp Serial TRANSIT',
      inTransitTransfers.length > 0 && badSerials.length === 0,
      badSerials.length ? badSerials.join('; ') : `${inTransitTransfers.length} phiếu đang vận chuyển hợp lệ`
    );
  }

  // INV-04: Vendor totalPurchased, totalPaid, outstandingDebt === sum of non-CANCELLED POs
  {
    const vendorMismatches = [];
    for (const v of vendors) {
      const vPos = purchaseOrders.filter(
        (po) => String(po.vendorId) === String(v._id) && po.status !== PO_STATUS.CANCELLED
      );
      const calcPurchased = vPos.reduce((s, po) => s + (po.receivedTotalAmount || 0), 0);
      const calcPaid = vPos.reduce((s, po) => s + (po.paidAmount || 0), 0);
      const calcDebt = calcPurchased - calcPaid;
      if (
        v.totalPurchased !== calcPurchased ||
        v.totalPaid !== calcPaid ||
        v.outstandingDebt !== calcDebt
      ) {
        vendorMismatches.push(
          `${v.vendorCode}: expected(${calcPurchased}/${calcPaid}/${calcDebt}) vs actual(${v.totalPurchased}/${v.totalPaid}/${v.outstandingDebt})`
        );
      }
    }
    recordCheck(
      'INV-04',
      'Công nợ Vendor (totalPurchased, totalPaid, outstandingDebt) khớp tổng PO',
      vendorMismatches.length === 0,
      vendorMismatches.length ? vendorMismatches.join('; ') : `${vendors.length} NCC khớp 100%`
    );
  }

  // INV-05: Completed Orders with serialsAssigned -> count === qty & Serial status in [SOLD, WARRANTY, DEFECTIVE]
  {
    const allowedStatuses = new Set([
      SERIAL_STATUS.SOLD,
      SERIAL_STATUS.WARRANTY,
      SERIAL_STATUS.DEFECTIVE
    ]);
    const badOrderItems = [];
    for (const ord of orders) {
      if (ord.orderStatus !== ORDER_STATUS.COMPLETED) continue;
      for (const item of ord.items || []) {
        const prod = productMap.get(String(item.productId));
        if (!prod?.isSerialManaged) continue;
        if ((item.serialsAssigned || []).length !== item.quantity) {
          badOrderItems.push(`${ord.orderCode}/${item.sku}: assigned=${item.serialsAssigned?.length} != qty=${item.quantity}`);
          continue;
        }
        for (const sn of item.serialsAssigned) {
          const s = serialByNumber.get(sn);
          if (!s || !allowedStatuses.has(s.status)) {
            badOrderItems.push(`${ord.orderCode}/${sn}: status=${s?.status || 'MISSING'}`);
          }
        }
      }
    }
    recordCheck(
      'INV-05',
      'Đơn COMPLETED khớp số lượng & trạng thái Serial đã xuất',
      badOrderItems.length === 0,
      badOrderItems.length ? badOrderItems.slice(0, 3).join('; ') : 'Tất cả đơn COMPLETED hợp lệ'
    );
  }

  // INV-06: PosShift expectedEndingBalance formula, discrepancy formula, and SHF-CLOSED-Q1-01 cashSales check
  {
    const shiftErrors = [];
    for (const sh of shifts) {
      const dropsTotal = (sh.cashDrops || []).reduce((s, d) => s + Number(d.amount || 0), 0);
      const vIn = (sh.cashVouchers || [])
        .filter((v) => v.type === VOUCHER_TYPES.IN)
        .reduce((s, v) => s + Number(v.amount || 0), 0);
      const vOut = (sh.cashVouchers || [])
        .filter((v) => v.type === VOUCHER_TYPES.OUT)
        .reduce((s, v) => s + Number(v.amount || 0), 0);
      const calcExpected =
        Number(sh.openingBalance || 0) +
        Number(sh.cashSales || 0) +
        vIn -
        Number(sh.cashRefunds || 0) -
        vOut -
        dropsTotal;
      if (sh.cashInTotal !== vIn || sh.cashOutTotal !== vOut || sh.expectedEndingBalance !== calcExpected) {
        shiftErrors.push(
          `${sh.shiftCode}: expectedEndingBalance=${sh.expectedEndingBalance} != ${calcExpected}`
        );
      }
      if (sh.status === SHIFT_STATUS.CLOSED) {
        const calcDisc = (sh.actualEndingBalance ?? 0) - sh.expectedEndingBalance;
        if (sh.discrepancy !== calcDisc) {
          shiftErrors.push(`${sh.shiftCode}: discrepancy=${sh.discrepancy} != ${calcDisc}`);
        }
      }
      if (sh.shiftCode === 'SHF-CLOSED-Q1-01') {
        const shiftEnd = sh.closedAt || new Date();
        const matchingCashOrders = orders.filter(
          (o) =>
            String(o.branchId) === String(sh.branchId) &&
            String(o.staffId) === String(sh.cashierId) &&
            o.orderType === ORDER_TYPES.POS_STORE &&
            o.orderStatus === ORDER_STATUS.COMPLETED &&
            o.paymentMethod === PAYMENT_METHODS.CASH &&
            new Date(o.createdAt) >= new Date(sh.openedAt) &&
            new Date(o.createdAt) <= new Date(shiftEnd)
        );
        const cashSum = matchingCashOrders.reduce((s, o) => s + o.totalAmount, 0);
        if (cashSum !== sh.cashSales) {
          shiftErrors.push(`SHF-CLOSED-Q1-01: cashSales=${sh.cashSales} != sum(orders)=${cashSum}`);
        }
      }
    }
    recordCheck(
      'INV-06',
      'Công thức két tiền PosShift (expectedEndingBalance, discrepancy & đối soát đơn POS)',
      shiftErrors.length === 0,
      shiftErrors.length ? shiftErrors.join('; ') : `${shifts.length} ca POS khớp 100%`
    );
  }

  // INV-07: Active WarrantyTicket -> Serial.status === WARRANTY
  {
    const ticketErrors = [];
    for (const t of warrantyTickets) {
      if (t.status === WARRANTY_STATUS.RETURNED || t.status === WARRANTY_STATUS.CANCELLED) continue;
      const s = serialByNumber.get(t.serialNumber);
      if (!s || s.status !== SERIAL_STATUS.WARRANTY) {
        ticketErrors.push(`${t.ticketCode}: serial=${t.serialNumber || 'MISSING'} status=${s?.status}`);
      }
    }
    recordCheck(
      'INV-07',
      'Phiếu bảo hành đang xử lý khớp Serial WARRANTY',
      ticketErrors.length === 0,
      ticketErrors.length ? ticketErrors.join('; ') : `${warrantyTickets.length} phiếu bảo hành hợp lệ`
    );
  }

  // INV-08: InterBranchSettlement -> COMPLETED B2C Order
  {
    const stlErrors = [];
    for (const stl of settlements) {
      const ord = orderById.get(String(stl.orderId));
      if (!ord || ord.orderStatus !== ORDER_STATUS.COMPLETED || ord.orderType !== ORDER_TYPES.B2C_ONLINE) {
        stlErrors.push(`${stl.settlementCode}: order=${ord?.orderCode || 'MISSING'} (${ord?.orderType}/${ord?.orderStatus})`);
      }
    }
    recordCheck(
      'INV-08',
      'InterBranchSettlement tham chiếu đúng đơn B2C COMPLETED',
      settlements.length > 0 && stlErrors.length === 0,
      stlErrors.length ? stlErrors.join('; ') : `${settlements.length} phiếu đối soát hợp lệ`
    );
  }

  // INV-09: OrderReview -> COMPLETED Order & matching customerId
  {
    const revErrors = [];
    for (const rev of reviews) {
      const ord = orderById.get(String(rev.orderId));
      if (!ord || ord.orderStatus !== ORDER_STATUS.COMPLETED || String(ord.customerId) !== String(rev.customerId)) {
        revErrors.push(`${rev._id}: order=${ord?.orderCode || 'MISSING'} status=${ord?.orderStatus}`);
      }
    }
    recordCheck(
      'INV-09',
      'OrderReview tham chiếu đúng đơn COMPLETED của khách hàng',
      reviews.length > 0 && revErrors.length === 0,
      revErrors.length ? revErrors.join('; ') : `${reviews.length} đánh giá hợp lệ`
    );
  }

  // INV-10: BranchInventory maxStock >= minStock when minStock > 0
  {
    const minMaxErrors = inventories.filter((inv) => inv.minStock > 0 && inv.maxStock < inv.minStock);
    recordCheck(
      'INV-10',
      'Cấu hình định mức BranchInventory maxStock >= minStock',
      minMaxErrors.length === 0,
      minMaxErrors.length ? `${minMaxErrors.length} bản ghi maxStock < minStock` : 'Hợp lệ 100%'
    );
  }

  // INV-11: Stocktake quantityItems variance & expectedSerials integrity
  {
    const stErrors = [];
    for (const st of stocktakes) {
      for (const item of st.quantityItems || []) {
        if (
          item.expectedQuantity < 0 ||
          item.countedQuantity < 0 ||
          item.variance !== item.countedQuantity - item.expectedQuantity
        ) {
          stErrors.push(`${st.stocktakeCode}/${item.sku}: variance mismatch`);
        }
      }
    }
    recordCheck(
      'INV-11',
      'Phiếu kiểm kho Stocktake khớp chênh lệch số lượng',
      stocktakes.length > 0 && stErrors.length === 0,
      stErrors.length ? stErrors.join('; ') : `${stocktakes.length} phiếu kiểm kho hợp lệ`
    );
  }

  // INV-12: Referential integrity for ops/finance/HR collections (Branch & User exist)
  {
    const orphanErrors = [];
    for (const e of expenses) {
      if (!branchIds.has(String(e.branchId)) || !userIds.has(String(e.createdBy?.userId))) {
        orphanErrors.push(`BranchExpense ${e.expenseCode}`);
      }
    }
    for (const a of approvals) {
      if (a.branchId && !branchIds.has(String(a.branchId))) orphanErrors.push(`Approval ${a.requestCode} branch`);
      if (!userIds.has(String(a.requestedBy?.userId))) orphanErrors.push(`Approval ${a.requestCode} user`);
    }
    for (const c of complaints) {
      if (!branchIds.has(String(c.branchId)) || !userIds.has(String(c.reportedBy?.userId))) {
        orphanErrors.push(`Complaint ${c.complaintCode}`);
      }
    }
    for (const r of rmaOutbounds) {
      if (!branchIds.has(String(r.branchId)) || !userIds.has(String(r.createdBy?.userId))) {
        orphanErrors.push(`RmaOutbound ${r.rmaCode}`);
      }
    }
    for (const tr of transferRequests) {
      if (!branchIds.has(String(tr.requestingBranchId)) || !branchIds.has(String(tr.sourceBranchId))) {
        orphanErrors.push(`TransferRequest ${tr.requestCode}`);
      }
    }
    for (const ws of workSchedules) {
      if (!branchIds.has(String(ws.branchId)) || !userIds.has(String(ws.staffId))) {
        orphanErrors.push(`WorkSchedule ${ws._id}`);
      }
    }
    recordCheck(
      'INV-12',
      'Toàn vẹn khóa ngoại Branch & User trên toàn bộ phân hệ Vận hành/Tài chính/Nhân sự',
      orphanErrors.length === 0,
      orphanErrors.length ? orphanErrors.join('; ') : '0 bản ghi mồ côi'
    );
  }

  console.log('\n🔍 [Verify] Kết quả kiểm định 12 bất biến dữ liệu:');
  for (const c of checks) {
    console.log(`  ${c.ok ? '✅' : '❌'} ${c.code} — ${c.label}: ${c.detail}`);
  }

  if (failures.length > 0) {
    throw new Error(`Kiểm định Seed Integrity thất bại (${failures.length} lỗi):\n- ${failures.join('\n- ')}`);
  }

  return { passed: true, checks };
}
