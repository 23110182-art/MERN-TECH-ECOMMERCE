import {
  BranchExpense,
  EXPENSE_CATEGORIES,
  EXPENSE_STATUS
} from '../../modules/finance/branchExpense.model.js';
import {
  ApprovalRequest,
  APPROVAL_TYPES,
  APPROVAL_LEVELS,
  APPROVAL_STATUS
} from '../../modules/approvals/approval.model.js';
import {
  TransferRequest,
  TRANSFER_REQUEST_STATUS
} from '../../modules/inventory/transferRequest.model.js';
import { Stocktake, STOCKTAKE_STATUS } from '../../modules/inventory/stocktake.model.js';
import { RmaOutbound, RMA_OUTBOUND_STATUS } from '../../modules/inventory/rmaOutbound.model.js';
import {
  WorkSchedule,
  SHIFT_TYPES,
  ATTENDANCE_STATUS,
  SWAP_STATUS,
  SWAP_MODES
} from '../../modules/roster/workSchedule.model.js';
import { Serial, SERIAL_STATUS } from '../../modules/serials/serial.model.js';
import { BranchInventory } from '../../modules/inventory/inventory.model.js';

const formatDateStr = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

export async function seedOpsFinanceHr({ branches, users, skuIndex, openShiftQ1, orders }) {
  console.log('⚙️ [Tầng 4] Seeding OPEX, Approvals, Transfer Requests, RMA, Stocktake & Roster...');

  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  // 1. BranchExpense (OPEX) for P&L across all 4 retail branches + 1 PENDING_EXECUTIVE
  const expenses = await BranchExpense.create([
    {
      expenseCode: 'OPEX-Q1-001',
      branchId: branches.q1._id,
      monthKey,
      category: EXPENSE_CATEGORIES.RENT,
      amount: 25000000,
      description: 'Tiền thuê mặt bằng Flagship Quận 1 tháng hiện tại',
      status: EXPENSE_STATUS.APPROVED,
      createdBy: { userId: users.managerQ1._id, fullName: users.managerQ1.fullName, role: users.managerQ1.role },
      reviewedBy: { userId: users.admin._id, fullName: users.admin.fullName },
      reviewedAt: daysAgo(5)
    },
    {
      expenseCode: 'OPEX-TDUC-001',
      branchId: branches.tduc._id,
      monthKey,
      category: EXPENSE_CATEGORIES.UTILITIES,
      amount: 6500000,
      description: 'Tiền điện, nước và internet cáp quang chi nhánh Thủ Đức',
      status: EXPENSE_STATUS.APPROVED,
      createdBy: { userId: users.managerTDuc._id, fullName: users.managerTDuc.fullName, role: users.managerTDuc.role },
      reviewedBy: { userId: users.admin._id, fullName: users.admin.fullName },
      reviewedAt: daysAgo(4)
    },
    {
      expenseCode: 'OPEX-TBINH-001',
      branchId: branches.tbinh._id,
      monthKey,
      category: EXPENSE_CATEGORIES.MARKETING,
      amount: 5500000,
      description: 'Chi phí banner & quảng bá khu vực Tân Bình',
      status: EXPENSE_STATUS.APPROVED,
      createdBy: { userId: users.managerTBinh._id, fullName: users.managerTBinh.fullName, role: users.managerTBinh.role },
      reviewedBy: { userId: users.admin._id, fullName: users.admin.fullName },
      reviewedAt: daysAgo(3)
    },
    {
      expenseCode: 'OPEX-HN-001',
      branchId: branches.hn._id,
      monthKey,
      category: EXPENSE_CATEGORIES.PAYROLL,
      amount: 14000000,
      description: 'Phụ cấp ca trực và hỗ trợ vận hành chi nhánh Hà Nội',
      status: EXPENSE_STATUS.APPROVED,
      createdBy: { userId: users.managerHN._id, fullName: users.managerHN.fullName, role: users.managerHN.role },
      reviewedBy: { userId: users.admin._id, fullName: users.admin.fullName },
      reviewedAt: daysAgo(2)
    },
    {
      expenseCode: 'OPEX-Q1-EXEC-01',
      branchId: branches.q1._id,
      monthKey,
      category: EXPENSE_CATEGORIES.MAINTENANCE,
      amount: 8500000,
      description: 'Nâng cấp hệ thống điều hòa khu trải nghiệm Apple Flagship Q1 (vượt ngưỡng 5tr)',
      status: EXPENSE_STATUS.PENDING_EXECUTIVE,
      createdBy: { userId: users.managerQ1._id, fullName: users.managerQ1.fullName, role: users.managerQ1.role }
    },
    {
      expenseCode: 'OPEX-TDUC-REJ-01',
      branchId: branches.tduc._id,
      monthKey,
      category: EXPENSE_CATEGORIES.OTHER,
      amount: 3200000,
      description: 'Đề xuất mua tủ trưng bày phụ (chưa đúng quy chuẩn)',
      status: EXPENSE_STATUS.REJECTED,
      createdBy: { userId: users.managerTDuc._id, fullName: users.managerTDuc.fullName, role: users.managerTDuc.role },
      reviewedBy: { userId: users.admin._id, fullName: users.admin.fullName },
      reviewedAt: daysAgo(1),
      reviewNote: 'Sử dụng tủ chuẩn đồng bộ từ Kho Tổng'
    }
  ]);

  const pendingOpex = expenses[4];
  const sampleOrderForApproval = orders.find((o) => o.orderCode === 'ORD-POS-TDUC-001') || orders[0];

  // 2. ApprovalRequest (Branch Manager level + Executive level)
  const approvals = await ApprovalRequest.create([
    {
      requestCode: 'APR-Q1-CASH-001',
      branchId: branches.q1._id,
      type: APPROVAL_TYPES.LARGE_CASH_OUT,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: users.staffQ1._id, fullName: users.staffQ1.fullName, role: users.staffQ1.role },
      targetModel: 'PosShift',
      targetId: openShiftQ1._id,
      targetCode: openShiftQ1.shiftCode,
      estimatedAmount: 2500000,
      reason: 'Chi tiền mặt thanh toán phí sửa chữa cửa kính quầy thu ngân vượt hạn mức 1 triệu'
    },
    {
      requestCode: 'APR-HQ-OPEX-001',
      branchId: branches.q1._id,
      type: APPROVAL_TYPES.EXECUTIVE_EXPENSE,
      approvalLevel: APPROVAL_LEVELS.EXECUTIVE,
      status: APPROVAL_STATUS.PENDING,
      requestedBy: { userId: users.managerQ1._id, fullName: users.managerQ1.fullName, role: users.managerQ1.role },
      targetModel: 'BranchExpense',
      targetId: pendingOpex._id,
      targetCode: pendingOpex.expenseCode,
      estimatedAmount: pendingOpex.amount,
      reason: 'Phê duyệt khoản chi bảo trì điều hòa khu trải nghiệm vượt ngưỡng 5 triệu'
    },
    {
      requestCode: 'APR-TDUC-VOID-001',
      branchId: branches.tduc._id,
      type: APPROVAL_TYPES.VOID_POS_ORDER,
      approvalLevel: APPROVAL_LEVELS.BRANCH_MANAGER,
      status: APPROVAL_STATUS.APPROVED,
      requestedBy: { userId: users.staffTDuc._id, fullName: users.staffTDuc.fullName, role: users.staffTDuc.role },
      targetModel: 'Order',
      targetId: sampleOrderForApproval._id,
      targetCode: sampleOrderForApproval.orderCode,
      estimatedAmount: sampleOrderForApproval.totalAmount,
      reason: 'Khách yêu cầu xuất lại hóa đơn VAT công ty ngay trong ngày',
      reviewedBy: { userId: users.managerTDuc._id, fullName: users.managerTDuc.fullName },
      reviewedAt: daysAgo(2),
      reviewNote: 'Đã kiểm tra chứng từ hợp lệ'
    }
  ]);

  // 3. TransferRequest (1 PENDING for HQ Command Center + 1 APPROVED)
  const mbpSku = skuIndex.get('MBP16-M3MAX-36GB-SLV');
  const rogSku = skuIndex.get('ROG-G16-16GB-GRY');
  const transferRequests = await TransferRequest.create([
    {
      requestCode: 'REQ-TDUC-HQ-001',
      requestingBranchId: branches.tduc._id,
      sourceBranchId: branches.hq._id,
      requestedBy: { userId: users.managerTDuc._id, fullName: users.managerTDuc.fullName },
      items: [
        {
          productId: mbpSku.productId,
          productSkuId: mbpSku.productSkuId,
          sku: mbpSku.skuCode,
          productName: mbpSku.productName,
          quantity: 2
        }
      ],
      reason: 'Khách doanh nghiệp Thủ Đức đặt cọc 2 máy MacBook Pro 16 M3 Max',
      status: TRANSFER_REQUEST_STATUS.PENDING
    },
    {
      requestCode: 'REQ-HN-HQ-002',
      requestingBranchId: branches.hn._id,
      sourceBranchId: branches.hq._id,
      requestedBy: { userId: users.managerHN._id, fullName: users.managerHN.fullName },
      items: [
        {
          productId: rogSku.productId,
          productSkuId: rogSku.productSkuId,
          sku: rogSku.skuCode,
          productName: rogSku.productName,
          quantity: 2
        }
      ],
      reason: 'Bổ sung hàng Laptop Gaming phục vụ tuần lễ sinh viên Cầu Giấy',
      status: TRANSFER_REQUEST_STATUS.APPROVED,
      reviewedBy: { userId: users.admin._id, fullName: users.admin.fullName },
      reviewedAt: daysAgo(4),
      reviewNote: 'Đã duyệt xuất từ Kho Tổng'
    }
  ]);

  // 4. RmaOutbound (1 IN_TRANSIT batch of 2 defective serials from BR-Q1, synced with BranchInventory)
  const iphone15Sku = skuIndex.get('IP15-128GB-BLU');
  const defectiveCandidates = await Serial.find({
    branchId: branches.q1._id,
    productSkuId: iphone15Sku.productSkuId,
    status: SERIAL_STATUS.IN_STOCK
  }).limit(2);

  if (defectiveCandidates.length > 0) {
    await Serial.updateMany(
      { _id: { $in: defectiveCandidates.map((s) => s._id) } },
      { $set: { status: SERIAL_STATUS.DEFECTIVE } }
    );
    await BranchInventory.updateOne(
      { branchId: branches.q1._id, productSkuId: iphone15Sku.productSkuId },
      { $inc: { quantity: -defectiveCandidates.length } }
    );
  }

  const rmaOutbound = await RmaOutbound.create({
    rmaCode: 'RMA-Q1-2026-01',
    branchId: branches.q1._id,
    createdBy: { userId: users.managerQ1._id, fullName: users.managerQ1.fullName },
    destinationType: 'HQ_CENTER',
    destinationName: 'Kho Trung Tâm Trụ Sở Chính (HQ)',
    trackingNumber: 'TECH-RMA-001',
    reason: 'Xuất trả máy lỗi màn hình phát hiện khi kiểm tra quầy trưng bày Q1',
    items: defectiveCandidates.map((s) => ({
      serialNumber: s.serialNumber,
      productId: iphone15Sku.productId,
      productSkuId: iphone15Sku.productSkuId,
      sku: iphone15Sku.skuCode,
      productName: iphone15Sku.productName
    })),
    status: RMA_OUTBOUND_STATUS.IN_PROGRESS
  });

  // 5. Stocktake (1 IN_PROGRESS at BR-Q1 snapshotted from live Q1 Serial & Inventory)
  const q1InStockSerials = await Serial.find({
    branchId: branches.q1._id,
    status: SERIAL_STATUS.IN_STOCK
  })
    .populate('productId', 'name')
    .lean();

  const expectedSerials = [];
  for (const s of q1InStockSerials) {
    let skuCode = '';
    for (const [k, v] of skuIndex.entries()) {
      if (String(v.productSkuId) === String(s.productSkuId)) {
        skuCode = k;
        break;
      }
    }
    expectedSerials.push({
      serialNumber: s.serialNumber,
      productId: s.productId?._id || s.productId,
      productSkuId: s.productSkuId,
      sku: skuCode,
      productName: s.productId?.name || 'Thiết bị công nghệ'
    });
  }

  const nonSerialSkus = Array.from(skuIndex.values()).filter((v) => !v.isSerialManaged && v.product.isActive);
  const q1NonSerialInvs = await BranchInventory.find({
    branchId: branches.q1._id,
    productSkuId: { $in: nonSerialSkus.map((v) => v.productSkuId) }
  }).lean();

  const quantityItems = q1NonSerialInvs.map((inv) => {
    const info = nonSerialSkus.find((v) => String(v.productSkuId) === String(inv.productSkuId));
    return {
      productId: inv.productId,
      productSkuId: inv.productSkuId,
      sku: info?.skuCode || '',
      productName: info?.productName || 'Phụ kiện',
      expectedQuantity: inv.quantity,
      countedQuantity: inv.quantity,
      variance: 0
    };
  });

  const scannedCount = Math.max(0, expectedSerials.length - 3);
  const scannedSerials = expectedSerials.slice(0, scannedCount).map((s) => s.serialNumber);
  const missingSerials = expectedSerials.slice(scannedCount).map((s) => s.serialNumber);

  const stocktake = await Stocktake.create({
    stocktakeCode: 'STK-Q1-INPROG-01',
    branchId: branches.q1._id,
    createdBy: { userId: users.managerQ1._id, fullName: users.managerQ1.fullName },
    status: STOCKTAKE_STATUS.IN_PROGRESS,
    note: 'Kiểm kê định kỳ kho Chi nhánh Quận 1 (Serial + Phụ kiện số lượng)',
    expectedSerials,
    quantityItems,
    scannedSerials,
    missingSerials,
    surplusSerials: [],
    summary: {
      expectedCount: expectedSerials.length,
      scannedCount: scannedSerials.length,
      matchedCount: scannedSerials.length,
      missingCount: missingSerials.length,
      surplusCount: 0,
      quantitySkuCount: quantityItems.length,
      quantityDiscrepancyCount: 0
    }
  });

  // 6. WorkSchedule for current week across 4 branches + 1 PENDING swap
  const yesterdayStr = formatDateStr(daysAgo(1));
  const todayStr = formatDateStr(now);
  const tomorrowStr = formatDateStr(daysAgo(-1));
  const dayAfterStr = formatDateStr(daysAgo(-2));

  const schedules = await WorkSchedule.create([
    {
      branchId: branches.q1._id,
      staffId: users.staffQ1._id,
      dateStr: yesterdayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.COMPLETED,
      actualCheckInAt: daysAgo(1),
      actualCheckOutAt: new Date(daysAgo(1).getTime() + 6 * 60 * 60 * 1000),
      checkInMeta: { lat: 10.7725, lng: 106.6917, distanceMeters: 15, ip: '127.0.0.1' },
      assignedById: users.managerQ1._id
    },
    {
      branchId: branches.q1._id,
      staffId: users.staffQ1._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.CHECKED_IN,
      actualCheckInAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      checkInMeta: { lat: 10.7725, lng: 106.6917, distanceMeters: 12, ip: '127.0.0.1' },
      assignedById: users.managerQ1._id
    },
    {
      branchId: branches.q1._id,
      staffId: users.staff2Q1._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: users.managerQ1._id
    },
    {
      branchId: branches.q1._id,
      staffId: users.staffQ1._id,
      dateStr: tomorrowStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      swapRequest: {
        status: SWAP_STATUS.PENDING,
        mode: SWAP_MODES.DIRECT_SWAP,
        targetStaffId: users.staff2Q1._id,
        reason: 'Xin đổi sang ca chiều ngày mai do có việc gia đình buổi sáng'
      },
      assignedById: users.managerQ1._id
    },
    {
      branchId: branches.q1._id,
      staffId: users.staff2Q1._id,
      dateStr: tomorrowStr,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: users.managerQ1._id
    },
    {
      branchId: branches.tduc._id,
      staffId: users.staffTDuc._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.CHECKED_IN,
      actualCheckInAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      checkInMeta: { lat: 10.8512, lng: 106.7645, distanceMeters: 20, ip: '127.0.0.1' },
      assignedById: users.managerTDuc._id
    },
    {
      branchId: branches.tbinh._id,
      staffId: users.staffTBinh._id,
      dateStr: dayAfterStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: users.managerTBinh._id
    },
    {
      branchId: branches.hn._id,
      staffId: users.staffHN._id,
      dateStr: dayAfterStr,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED,
      assignedById: users.managerHN._id
    }
  ]);

  console.log(
    `✓ [Tầng 4] ${expenses.length} OPEX, ${approvals.length} phê duyệt, ${transferRequests.length} xin cấp hàng, 1 RMA, 1 kiểm kho (${stocktake.stocktakeCode}), ${schedules.length} lịch ca.`
  );

  return { expenses, approvals, transferRequests, rmaOutbound, stocktake, schedules };
}
