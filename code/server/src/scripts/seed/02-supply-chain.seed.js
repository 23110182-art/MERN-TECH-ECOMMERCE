import { BranchInventory } from '../../modules/inventory/inventory.model.js';
import { Serial, SERIAL_STATUS } from '../../modules/serials/serial.model.js';
import { Vendor } from '../../modules/procurement/vendor.model.js';
import {
  PurchaseOrder,
  PO_STATUS,
  PO_PAYMENT_STATUS
} from '../../modules/procurement/purchaseOrder.model.js';
import {
  StockTransfer,
  TRANSFER_STATUS
} from '../../modules/inventory/stockTransfer.model.js';

const daysAgo = (days, hour = 10) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 0, 0, 0);
  return d;
};

export async function seedSupplyChain({ branches, users, skuIndex, vendors }) {
  console.log('🏭 [Tầng 2] Seeding Supply Chain (PO -> Serial/HQ Stock -> Transfers -> Min/Max)...');

  const hqId = branches.hq._id;
  const invMap = new Map(); // key: `${branchId}:${productSkuId}` -> BranchInventory doc/data
  let serialCounter = 1;

  const ensureInvRecord = async (branchId, skuInfo, defaults = {}) => {
    const key = `${branchId}:${skuInfo.productSkuId}`;
    if (invMap.has(key)) return invMap.get(key);
    const created = await BranchInventory.create({
      branchId,
      productId: skuInfo.productId,
      productSkuId: skuInfo.productSkuId,
      quantity: 0,
      minStock: defaults.minStock ?? 0,
      maxStock: defaults.maxStock ?? 0,
      shelfLocation: defaults.shelfLocation ?? 'Kệ A1'
    });
    invMap.set(key, created);
    return created;
  };

  const adjustInvQty = async (branchId, skuInfo, delta) => {
    const rec = await ensureInvRecord(branchId, skuInfo);
    rec.quantity += delta;
    await BranchInventory.updateOne({ _id: rec._id }, { $inc: { quantity: delta } });
    return rec;
  };

  const mintSerialsAtHq = async (skuInfo, qty, createdAt) => {
    const prefix = skuInfo.skuCode.replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const serialDocs = [];
    for (let i = 0; i < qty; i += 1) {
      const code = `SN-${prefix}-${String(serialCounter).padStart(4, '0')}`;
      serialCounter += 1;
      serialDocs.push({
        serialNumber: code,
        productId: skuInfo.productId,
        productSkuId: skuInfo.productSkuId,
        branchId: hqId,
        status: SERIAL_STATUS.IN_STOCK,
        createdAt,
        updatedAt: createdAt
      });
    }
    const inserted = await Serial.insertMany(serialDocs);
    return inserted.map((s) => s.serialNumber);
  };

  const createAndReceivePo = async ({
    poCode,
    vendor,
    status,
    paymentStatus,
    paidRatio = 0,
    createdDaysAgo,
    receivedDaysAgo = createdDaysAgo,
    notes,
    lines
  }) => {
    const createdAt = daysAgo(createdDaysAgo, 9);
    const receivedAt =
      status === PO_STATUS.RECEIVED || status === PO_STATUS.PARTIALLY_RECEIVED
        ? daysAgo(receivedDaysAgo, 14)
        : null;

    const poItems = [];
    let totalAmount = 0;
    let receivedTotalAmount = 0;

    for (const line of lines) {
      const skuInfo = skuIndex.get(line.sku);
      if (!skuInfo) throw new Error(`Missing SKU in skuIndex: ${line.sku}`);
      const orderedQty = line.orderedQty;
      const receivedQty =
        status === PO_STATUS.RECEIVED
          ? orderedQty
          : status === PO_STATUS.PARTIALLY_RECEIVED
          ? line.receivedQty ?? 0
          : 0;
      const unitCost = skuInfo.costPrice;
      const subtotal = orderedQty * unitCost;
      totalAmount += subtotal;
      receivedTotalAmount += receivedQty * unitCost;

      let serials = [];
      if (receivedQty > 0) {
        if (skuInfo.isSerialManaged) {
          serials = await mintSerialsAtHq(skuInfo, receivedQty, receivedAt);
        }
        await adjustInvQty(hqId, skuInfo, receivedQty);
      }

      poItems.push({
        productId: skuInfo.productId,
        productSkuId: skuInfo.productSkuId,
        sku: skuInfo.skuCode,
        productName: skuInfo.productName,
        isSerialManaged: skuInfo.isSerialManaged,
        orderedQty,
        receivedQty,
        unitCost,
        subtotal,
        serials
      });
    }

    const paidAmount =
      paymentStatus === PO_PAYMENT_STATUS.PAID
        ? receivedTotalAmount
        : paymentStatus === PO_PAYMENT_STATUS.PARTIAL
        ? Math.round((receivedTotalAmount * paidRatio) / 10000) * 10000
        : 0;

    const payments =
      paidAmount > 0
        ? [
            {
              amount: paidAmount,
              note: `Thanh toán ${paymentStatus === PO_PAYMENT_STATUS.PAID ? 'đủ' : 'đợt 1'} phiếu ${poCode}`,
              paidAt: daysAgo(Math.max(1, receivedDaysAgo - 1), 15),
              paidById: users.admin._id,
              paidByName: users.admin.fullName
            }
          ]
        : [];

    return PurchaseOrder.create({
      poCode,
      vendorId: vendor._id,
      warehouseBranchId: hqId,
      items: poItems,
      totalAmount,
      receivedTotalAmount,
      paidAmount,
      status,
      paymentStatus,
      notes,
      createdBy: { userId: users.admin._id, fullName: users.admin.fullName },
      receivedBy: receivedAt
        ? { userId: users.admin._id, fullName: users.admin.fullName }
        : { userId: null, fullName: '' },
      receivedAt,
      payments,
      createdAt,
      updatedAt: receivedAt || createdAt
    });
  };

  // 1. Seed 6 Purchase Orders (covering PAID, PARTIAL overdue, PARTIALLY_RECEIVED, ORDERED, CANCELLED)
  const po1 = await createAndReceivePo({
    poCode: 'PO-2026-001',
    vendor: vendors.fpt,
    status: PO_STATUS.RECEIVED,
    paymentStatus: PO_PAYMENT_STATUS.PAID,
    createdDaysAgo: 46,
    receivedDaysAgo: 45,
    notes: 'Lô nhập chính hãng Apple, Dell, Lenovo đợt 1 vào Kho Tổng HQ',
    lines: [
      { sku: 'MBP16-M3MAX-36GB-SLV', orderedQty: 14 },
      { sku: 'MBP16-M3MAX-48GB-BLK', orderedQty: 10 },
      { sku: 'DELL-XPS13-16GB-PLT', orderedQty: 14 },
      { sku: 'DELL-XPS13-32GB-GRA', orderedQty: 6 },
      { sku: 'THINKPAD-X1-32GB-BLK', orderedQty: 10 },
      { sku: 'IP16PM-256GB-DESERT', orderedQty: 18 },
      { sku: 'IP16PM-256GB-NAT', orderedQty: 12 },
      { sku: 'IP15-128GB-BLU', orderedQty: 14 },
      { sku: 'IP15-128GB-PNK', orderedQty: 12 },
      { sku: 'IPAD-M4-11-256-BLK', orderedQty: 14 },
      { sku: 'AIRPODS-MAX-MIDNIGHT', orderedQty: 12 },
      { sku: 'AIRPODS-MAX-STARLIGHT', orderedQty: 10 }
    ]
  });

  const po2 = await createAndReceivePo({
    poCode: 'PO-2026-002',
    vendor: vendors.dgw,
    status: PO_STATUS.RECEIVED,
    paymentStatus: PO_PAYMENT_STATUS.PARTIAL,
    paidRatio: 0.55,
    createdDaysAgo: 25,
    receivedDaysAgo: 22, // paymentTermDays=15 -> quá hạn 7 ngày!
    notes: 'Lô nhập ASUS, Acer, Samsung, Xiaomi (Đã quá hạn thanh toán 7 ngày)',
    lines: [
      { sku: 'ROG-G16-16GB-GRY', orderedQty: 16 },
      { sku: 'ROG-G16-32GB-GRY', orderedQty: 10 },
      { sku: 'PREDATOR-H16-4070-BLK', orderedQty: 12 },
      { sku: 'SS-S24U-256GB-GRY', orderedQty: 16 },
      { sku: 'SS-S24U-256GB-BLK', orderedQty: 12 },
      { sku: 'SS-ZFOLD6-256GB-SLV', orderedQty: 10 },
      { sku: 'MI14U-512GB-BLK', orderedQty: 12 },
      { sku: 'SS-ODYSSEY-G9-OLED', orderedQty: 8 },
      { sku: 'ASUS-PG32UCDM-4K', orderedQty: 5 }
    ]
  });

  const po3 = await createAndReceivePo({
    poCode: 'PO-2026-003',
    vendor: vendors.vngear,
    status: PO_STATUS.RECEIVED,
    paymentStatus: PO_PAYMENT_STATUS.PARTIAL,
    paidRatio: 0.4,
    createdDaysAgo: 12,
    receivedDaysAgo: 10, // paymentTermDays=7 -> quá hạn 3 ngày!
    notes: 'Lô nhập Màn hình LG/Dell, Âm thanh Sony/Marshall/Sennheiser & 5 Phụ kiện số lượng',
    lines: [
      { sku: 'LG-27GR95QE-OLED', orderedQty: 12 },
      { sku: 'DELL-U2724D-IPS', orderedQty: 14 },
      { sku: 'SONY-WH1000XM5-BLK', orderedQty: 16 },
      { sku: 'SONY-WH1000XM5-SLV', orderedQty: 12 },
      { sku: 'MARSHALL-STAN3-BLK', orderedQty: 12 },
      { sku: 'SENN-MOMENTUM4-BLK', orderedQty: 10 },
      { sku: 'SONY-WF1000XM5-BLK', orderedQty: 14 },
      { sku: 'LOGI-G502-HERO', orderedQty: 40 },
      { sku: 'RAZER-DAV3-PRO-WHT', orderedQty: 26 },
      { sku: 'RAZER-DAV3-PRO-BLK', orderedQty: 24 },
      { sku: 'KEYCHRON-Q1PRO-RED', orderedQty: 22 },
      { sku: 'KEYCHRON-Q1PRO-BRN', orderedQty: 20 },
      { sku: 'CORSAIR-K70-MAX', orderedQty: 18 },
      { sku: 'LOGI-MX3S-GRAPHITE', orderedQty: 32 },
      { sku: 'LOGI-MX3S-PALEGRAY', orderedQty: 26 }
    ]
  });

  const po4 = await createAndReceivePo({
    poCode: 'PO-2026-004',
    vendor: vendors.fpt,
    status: PO_STATUS.PARTIALLY_RECEIVED,
    paymentStatus: PO_PAYMENT_STATUS.UNPAID,
    createdDaysAgo: 5,
    receivedDaysAgo: 4,
    notes: 'Đơn bổ sung iPhone 16 Pro Max (Đang giao nhận đợt 1)',
    lines: [{ sku: 'IP16PM-256GB-DESERT', orderedQty: 10, receivedQty: 6 }]
  });

  const po5 = await createAndReceivePo({
    poCode: 'PO-2026-005',
    vendor: vendors.dgw,
    status: PO_STATUS.ORDERED,
    paymentStatus: PO_PAYMENT_STATUS.UNPAID,
    createdDaysAgo: 2,
    notes: 'Đơn đặt bổ sung Laptop Gaming ASUS & Samsung S24 Ultra chờ nhập kho HQ',
    lines: [
      { sku: 'ROG-G16-16GB-GRY', orderedQty: 8 },
      { sku: 'SS-S24U-256GB-GRY', orderedQty: 6 }
    ]
  });

  const po6 = await createAndReceivePo({
    poCode: 'PO-2026-006',
    vendor: vendors.vngear,
    status: PO_STATUS.CANCELLED,
    paymentStatus: PO_PAYMENT_STATUS.UNPAID,
    createdDaysAgo: 14,
    notes: 'Phiếu đặt thử nghiệm đã hủy do thay đổi cấu hình nhập',
    lines: [{ sku: 'CORSAIR-K70-MAX', orderedQty: 5 }]
  });

  const allPos = [po1, po2, po3, po4, po5, po6];

  // Sync exact Vendor totals from non-cancelled POs (INV-04)
  for (const v of vendors.all) {
    const vPos = allPos.filter(
      (p) => String(p.vendorId) === String(v._id) && p.status !== PO_STATUS.CANCELLED
    );
    const totalPurchased = vPos.reduce((s, p) => s + Number(p.receivedTotalAmount || 0), 0);
    const totalPaid = vPos.reduce((s, p) => s + Number(p.paidAmount || 0), 0);
    const outstandingDebt = Math.max(0, totalPurchased - totalPaid);
    await Vendor.updateOne(
      { _id: v._id },
      { $set: { totalPurchased, totalPaid, outstandingDebt } }
    );
    v.totalPurchased = totalPurchased;
    v.totalPaid = totalPaid;
    v.outstandingDebt = outstandingDebt;
  }

  // 2. Helper to execute COMPLETED / IN_TRANSIT / PENDING_PICK / DISCREPANCY Transfers from HQ
  const executeTransferFromHq = async ({
    transferCode,
    destBranch,
    receiverUser,
    status,
    daysOld,
    notes,
    lines,
    hasDiscrepancy = false
  }) => {
    const createdAt = daysAgo(daysOld, 11);
    const items = [];

    for (const line of lines) {
      const skuInfo = skuIndex.get(line.sku);
      if (!skuInfo) throw new Error(`Transfer missing SKU: ${line.sku}`);

      let serialNumbers = [];
      let receivedSerials = [];
      let missingSerials = [];
      const qty = line.qty;
      const receivedQty =
        status === TRANSFER_STATUS.COMPLETED
          ? hasDiscrepancy
            ? Math.max(0, qty - 1)
            : qty
          : 0;

      if (skuInfo.isSerialManaged && status !== TRANSFER_STATUS.PENDING_PICK) {
        const picked = await Serial.find({
          branchId: hqId,
          productSkuId: skuInfo.productSkuId,
          status: SERIAL_STATUS.IN_STOCK
        })
          .sort({ createdAt: 1 })
          .limit(qty);

        if (picked.length < qty) {
          throw new Error(`Không đủ Serial ${line.sku} tại HQ (cần ${qty}, có ${picked.length})`);
        }
        serialNumbers = picked.map((s) => s.serialNumber);

        // Decrement HQ inventory for dispatched serials
        await adjustInvQty(hqId, skuInfo, -qty);

        if (status === TRANSFER_STATUS.IN_TRANSIT) {
          await Serial.updateMany(
            { _id: { $in: picked.map((s) => s._id) } },
            { $set: { status: SERIAL_STATUS.TRANSIT } }
          );
        } else if (status === TRANSFER_STATUS.COMPLETED) {
          const goodOnes = picked.slice(0, receivedQty);
          const badOnes = picked.slice(receivedQty);
          receivedSerials = goodOnes.map((s) => s.serialNumber);
          missingSerials = badOnes.map((s) => s.serialNumber);

          if (goodOnes.length > 0) {
            await Serial.updateMany(
              { _id: { $in: goodOnes.map((s) => s._id) } },
              {
                $set: {
                  branchId: destBranch._id,
                  status: SERIAL_STATUS.IN_STOCK
                }
              }
            );
            await adjustInvQty(destBranch._id, skuInfo, goodOnes.length);
          }
          if (badOnes.length > 0) {
            await Serial.updateMany(
              { _id: { $in: badOnes.map((s) => s._id) } },
              {
                $set: {
                  branchId: destBranch._id,
                  status: SERIAL_STATUS.DEFECTIVE
                }
              }
            );
          }
        }
      } else if (!skuInfo.isSerialManaged && status !== TRANSFER_STATUS.PENDING_PICK) {
        await adjustInvQty(hqId, skuInfo, -qty);
        if (status === TRANSFER_STATUS.COMPLETED) {
          await adjustInvQty(destBranch._id, skuInfo, receivedQty);
        }
      }

      items.push({
        productId: skuInfo.productId,
        productSkuId: skuInfo.productSkuId,
        sku: skuInfo.skuCode,
        productName: skuInfo.productName,
        isSerialManaged: skuInfo.isSerialManaged,
        quantity: qty,
        receivedQuantity: receivedQty,
        serialNumbers,
        receivedSerials,
        missingSerials
      });
    }

    const first = items[0];
    return StockTransfer.create({
      transferCode,
      sourceBranchId: hqId,
      destinationBranchId: destBranch._id,
      items,
      productId: first.productId,
      productSkuId: first.productSkuId,
      sku: first.sku,
      productName: first.productName,
      isSerialManaged: first.isSerialManaged,
      quantity: items.reduce((s, it) => s + it.quantity, 0),
      serialNumbers: items.flatMap((it) => it.serialNumbers),
      carrierInfo: {
        carrierName: destBranch.branchCode === 'BR-HN' ? 'Viettel Post Air' : 'Đội xe nội bộ TechOne',
        trackingNumber: `VTP-${transferCode}`,
        driverName: destBranch.branchCode === 'BR-HN' ? 'Nguyễn Văn Hùng' : 'Trần Tấn Tài',
        driverPhone: '0908887766',
        dispatchedAt: status !== TRANSFER_STATUS.PENDING_PICK ? createdAt : null
      },
      status,
      hasDiscrepancy,
      discrepancyResolved: false,
      discrepancyNote: hasDiscrepancy ? 'Hàng tới kho bị cấn móp vỏ hộp 1 máy, tạm chuyển trạng thái lỗi' : '',
      notes,
      createdById: users.admin._id,
      receivedById: status === TRANSFER_STATUS.COMPLETED ? receiverUser._id : null,
      receivedAt: status === TRANSFER_STATUS.COMPLETED ? daysAgo(Math.max(1, daysOld - 1), 16) : null,
      createdAt,
      updatedAt: createdAt
    });
  };

  // Initial stocking transfers to 4 showrooms (35 days ago -> enough history)
  const trfQ1 = await executeTransferFromHq({
    transferCode: 'TRF-INIT-Q1-01',
    destBranch: branches.q1,
    receiverUser: users.managerQ1,
    status: TRANSFER_STATUS.COMPLETED,
    daysOld: 35,
    notes: 'Cấp hàng khai trương & bổ sung định kỳ Chi nhánh Quận 1',
    lines: [
      { sku: 'MBP16-M3MAX-36GB-SLV', qty: 5 },
      { sku: 'MBP16-M3MAX-48GB-BLK', qty: 3 },
      { sku: 'ROG-G16-16GB-GRY', qty: 5 },
      { sku: 'DELL-XPS13-16GB-PLT', qty: 4 },
      { sku: 'DELL-XPS13-32GB-GRA', qty: 2 },
      { sku: 'THINKPAD-X1-32GB-BLK', qty: 4 }, // 3 máy giữ lại làm Dead Stock >40d
      { sku: 'PREDATOR-H16-4070-BLK', qty: 4 },
      { sku: 'IP16PM-256GB-DESERT', qty: 7 },
      { sku: 'IP16PM-256GB-NAT', qty: 4 },
      { sku: 'IP15-128GB-BLU', qty: 5 },
      { sku: 'IP15-128GB-PNK', qty: 4 },
      { sku: 'SS-S24U-256GB-GRY', qty: 5 },
      { sku: 'SS-S24U-256GB-BLK', qty: 4 },
      { sku: 'SS-ZFOLD6-256GB-SLV', qty: 3 },
      { sku: 'MI14U-512GB-BLK', qty: 4 },
      { sku: 'IPAD-M4-11-256-BLK', qty: 5 },
      { sku: 'LG-27GR95QE-OLED', qty: 4 },
      { sku: 'DELL-U2724D-IPS', qty: 4 },
      { sku: 'SS-ODYSSEY-G9-OLED', qty: 2 },
      { sku: 'ASUS-PG32UCDM-4K', qty: 2 },
      { sku: 'SONY-WH1000XM5-BLK', qty: 5 },
      { sku: 'SONY-WH1000XM5-SLV', qty: 4 },
      { sku: 'AIRPODS-MAX-MIDNIGHT', qty: 4 },
      { sku: 'MARSHALL-STAN3-BLK', qty: 4 },
      { sku: 'SENN-MOMENTUM4-BLK', qty: 3 },
      { sku: 'SONY-WF1000XM5-BLK', qty: 4 },
      { sku: 'LOGI-G502-HERO', qty: 12 },
      { sku: 'RAZER-DAV3-PRO-WHT', qty: 8 },
      { sku: 'RAZER-DAV3-PRO-BLK', qty: 6 },
      { sku: 'KEYCHRON-Q1PRO-RED', qty: 7 },
      { sku: 'CORSAIR-K70-MAX', qty: 6 },
      { sku: 'LOGI-MX3S-GRAPHITE', qty: 10 }
    ]
  });

  const trfTDuc = await executeTransferFromHq({
    transferCode: 'TRF-INIT-TDUC-01',
    destBranch: branches.tduc,
    receiverUser: users.managerTDuc,
    status: TRANSFER_STATUS.COMPLETED,
    daysOld: 35,
    notes: 'Cấp hàng định kỳ Chi nhánh Thủ Đức (chừa một số SKU dưới Min để test cấp hàng tự động)',
    lines: [
      { sku: 'MBP16-M3MAX-36GB-SLV', qty: 2 },
      { sku: 'ROG-G16-16GB-GRY', qty: 4 },
      { sku: 'ROG-G16-32GB-GRY', qty: 3 },
      { sku: 'DELL-XPS13-16GB-PLT', qty: 3 },
      { sku: 'DELL-XPS13-32GB-GRA', qty: 2 },
      { sku: 'PREDATOR-H16-4070-BLK', qty: 2 },
      { sku: 'IP16PM-256GB-DESERT', qty: 4 },
      { sku: 'IP15-128GB-BLU', qty: 3 },
      { sku: 'SS-S24U-256GB-GRY', qty: 3 },
      { sku: 'MI14U-512GB-BLK', qty: 2 },
      { sku: 'IPAD-M4-11-256-BLK', qty: 2 },
      { sku: 'DELL-U2724D-IPS', qty: 3 },
      { sku: 'ASUS-PG32UCDM-4K', qty: 1 },
      { sku: 'SONY-WH1000XM5-BLK', qty: 3 },
      { sku: 'MARSHALL-STAN3-BLK', qty: 2 },
      { sku: 'SONY-WF1000XM5-BLK', qty: 3 },
      { sku: 'LOGI-G502-HERO', qty: 8 },
      { sku: 'RAZER-DAV3-PRO-WHT', qty: 5 },
      { sku: 'KEYCHRON-Q1PRO-RED', qty: 4 },
      { sku: 'LOGI-MX3S-GRAPHITE', qty: 6 }
    ]
  });

  const trfTBinh = await executeTransferFromHq({
    transferCode: 'TRF-INIT-TBINH-01',
    destBranch: branches.tbinh,
    receiverUser: users.managerTBinh,
    status: TRANSFER_STATUS.COMPLETED,
    daysOld: 34,
    notes: 'Cấp hàng định kỳ Chi nhánh Tân Bình',
    lines: [
      { sku: 'MBP16-M3MAX-36GB-SLV', qty: 2 },
      { sku: 'ROG-G16-16GB-GRY', qty: 3 },
      { sku: 'DELL-XPS13-16GB-PLT', qty: 3 },
      { sku: 'DELL-XPS13-32GB-GRA', qty: 1 },
      { sku: 'IP16PM-256GB-DESERT', qty: 4 },
      { sku: 'IP15-128GB-PNK', qty: 3 },
      { sku: 'SS-S24U-256GB-BLK', qty: 3 },
      { sku: 'IPAD-M4-11-256-BLK', qty: 2 },
      { sku: 'LG-27GR95QE-OLED', qty: 2 },
      { sku: 'DELL-U2724D-IPS', qty: 2 },
      { sku: 'ASUS-PG32UCDM-4K', qty: 1 },
      { sku: 'SONY-WH1000XM5-SLV', qty: 3 },
      { sku: 'AIRPODS-MAX-STARLIGHT', qty: 3 },
      { sku: 'LOGI-G502-HERO', qty: 6 },
      { sku: 'RAZER-DAV3-PRO-BLK', qty: 5 },
      { sku: 'KEYCHRON-Q1PRO-BRN', qty: 5 },
      { sku: 'LOGI-MX3S-PALEGRAY', qty: 6 }
    ]
  });

  const trfHN = await executeTransferFromHq({
    transferCode: 'TRF-INIT-HN-01',
    destBranch: branches.hn,
    receiverUser: users.managerHN,
    status: TRANSFER_STATUS.COMPLETED,
    daysOld: 33,
    notes: 'Cấp hàng chi nhánh Hà Nội (Khu vực Miền Bắc)',
    lines: [
      { sku: 'MBP16-M3MAX-36GB-SLV', qty: 2 },
      { sku: 'ROG-G16-16GB-GRY', qty: 3 },
      { sku: 'DELL-XPS13-32GB-GRA', qty: 1 },
      { sku: 'IP16PM-256GB-DESERT', qty: 4 },
      { sku: 'IP15-128GB-BLU', qty: 3 },
      { sku: 'SS-S24U-256GB-GRY', qty: 3 },
      { sku: 'ASUS-PG32UCDM-4K', qty: 1 },
      { sku: 'SONY-WH1000XM5-BLK', qty: 3 },
      { sku: 'LOGI-G502-HERO', qty: 6 },
      { sku: 'KEYCHRON-Q1PRO-RED', qty: 4 },
      { sku: 'LOGI-MX3S-GRAPHITE', qty: 6 }
    ]
  });

  // Backdate 3 ThinkPad X1 serials at BR-Q1 to 45 days ago -> Dead Stock >30d trigger!
  const thinkpadInfo = skuIndex.get('THINKPAD-X1-32GB-BLK');
  const q1Thinkpads = await Serial.find({
    branchId: branches.q1._id,
    productSkuId: thinkpadInfo.productSkuId,
    status: SERIAL_STATUS.IN_STOCK
  }).limit(3);
  const deadStockDate = daysAgo(45, 9);
  for (const s of q1Thinkpads) {
    await Serial.updateOne({ _id: s._id }, { $set: { createdAt: deadStockDate, updatedAt: deadStockDate } });
  }

  // Operational demo transfers: IN_TRANSIT, PENDING_PICK, COMPLETED-with-discrepancy
  const trfTransit = await executeTransferFromHq({
    transferCode: 'TRF-DEMO-TRANSIT-01',
    destBranch: branches.q1,
    receiverUser: users.managerQ1,
    status: TRANSFER_STATUS.IN_TRANSIT,
    daysOld: 2,
    notes: 'Phiếu điều chuyển đang trên đường về Chi nhánh Quận 1 (chờ kiểm đếm nhận kho)',
    lines: [
      { sku: 'IP16PM-256GB-NAT', qty: 2 },
      { sku: 'LOGI-MX3S-PALEGRAY', qty: 3 }
    ]
  });

  const trfPending = await executeTransferFromHq({
    transferCode: 'TRF-DEMO-PENDING-01',
    destBranch: branches.tduc,
    receiverUser: users.managerTDuc,
    status: TRANSFER_STATUS.PENDING_PICK,
    daysOld: 1,
    notes: 'Lệnh chờ soạn & quét mã Serial xuất kho từ HQ về Thủ Đức',
    lines: [{ sku: 'SS-ZFOLD6-256GB-SLV', qty: 2 }]
  });

  const trfDisc = await executeTransferFromHq({
    transferCode: 'TRF-DEMO-DISC-01',
    destBranch: branches.tbinh,
    receiverUser: users.managerTBinh,
    status: TRANSFER_STATUS.COMPLETED,
    daysOld: 4,
    hasDiscrepancy: true,
    notes: 'Phiếu điều chuyển có 1 máy lỗi vỏ hộp khi kiểm nhận tại Tân Bình',
    lines: [{ sku: 'MARSHALL-STAN3-BLK', qty: 2 }]
  });

  // 3. Ensure complete BranchInventory + Min/Max Thresholds & Shelf Locations for all (Showroom, Active SKU)
  const shelfCodes = ['Kệ A1', 'Kệ A2', 'Kệ B1', 'Kệ B2', 'Kệ C1', 'Kệ C2'];
  let idx = 0;
  for (const skuInfo of skuIndex.values()) {
    if (!skuInfo.product.isActive) continue;
    // Also ensure HQ has record
    await ensureInvRecord(hqId, skuInfo, { minStock: 3, maxStock: 25, shelfLocation: 'Kho HQ-Khu A' });

    for (const br of branches.retail) {
      const shelfLocation = `${shelfCodes[idx % shelfCodes.length]}-0${(idx % 5) + 1}`;
      idx += 1;
      // ThinkPad tại Thủ Đức cố tình để minStock = 2, qty = 0 -> nhận gợi ý Luân chuyển tồn chậm từ Q1!
      const isHighDemand = ['IP16PM-256GB-DESERT', 'ROG-G16-16GB-GRY', 'LOGI-G502-HERO'].includes(skuInfo.skuCode);
      const minStock = br.branchCode === 'BR-Q1' ? 3 : 2;
      const maxStock = isHighDemand ? 12 : 8;

      const rec = await ensureInvRecord(br._id, skuInfo, { minStock, maxStock, shelfLocation });
      if (rec.minStock !== minStock || rec.maxStock !== maxStock || !rec.shelfLocation) {
        await BranchInventory.updateOne(
          { _id: rec._id },
          { $set: { minStock, maxStock, shelfLocation } }
        );
      }
    }
  }

  const transfers = [trfQ1, trfTDuc, trfTBinh, trfHN, trfTransit, trfPending, trfDisc];
  console.log(`✓ [Tầng 2] ${allPos.length} phiếu PO, ${transfers.length} phiếu điều chuyển, đồng bộ Min/Max toàn chuỗi.`);

  return { purchaseOrders: allPos, transfers };
}
