import crypto from 'crypto';
import mongoose from 'mongoose';
import { BranchInventory } from './inventory.model.js';
import { StockTransfer, TRANSFER_STATUS } from './stockTransfer.model.js';
import { Serial, SERIAL_STATUS } from '../serials/serial.model.js';
import { Branch } from '../branches/branch.model.js';
import { Product } from '../products/product.model.js';
import { AppError } from '../../utils/appError.js';
import { USER_ROLES } from '../users/user.model.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';

export class InventoryService {
  /**
   * Get inventory list by branch
   * Applies lean() and populates product details (name, images, skus, categoryId, isSerialManaged)
   * and attaches serials belonging to that branch + SKU.
   */
  static async getInventoryByBranch(branchId) {
    if (!mongoose.Types.ObjectId.isValid(branchId)) {
      throw new AppError('Mã chi nhánh (branchId) không hợp lệ.', 400, 'INVALID_BRANCH_ID');
    }

    const branch = await Branch.findById(branchId).lean();
    if (!branch) {
      throw new AppError('Không tìm thấy chi nhánh yêu cầu.', 404, 'BRANCH_NOT_FOUND');
    }
    if (branch.isActive === false) {
      throw new AppError('Chi nhánh đã tạm ngưng hoạt động, không thể nhập tồn kho.', 400, 'BRANCH_INACTIVE');
    }

    const [inventories, branchSerials] = await Promise.all([
      BranchInventory.find({ branchId })
        .populate({
          path: 'productId',
          select: 'name slug images brand categoryId skus attributes description isActive isSerialManaged',
          populate: {
            path: 'categoryId',
            select: 'name slug parentId',
            populate: { path: 'parentId', select: 'name slug' }
          }
        })
        .lean(),
      Serial.find({ branchId })
        .select('serialNumber productSkuId status soldAt warrantyEndDate createdAt orderId')
        .populate('orderId', 'orderCode status createdAt')
        .sort({ createdAt: -1 })
        .lean()
    ]);

    const serialsBySkuMap = new Map();
    for (const s of branchSerials) {
      const key = s.productSkuId?.toString();
      if (!key) continue;
      if (!serialsBySkuMap.has(key)) {
        serialsBySkuMap.set(key, []);
      }
      serialsBySkuMap.get(key).push(s);
    }

    return inventories.map((inv) => ({
      ...inv,
      serials: serialsBySkuMap.get(inv.productSkuId?.toString()) || []
    }));
  }

  /**
   * Get list of branches with available stock for a specific SKU (Public Storefront API)
   */
  static async getInventoryBySku(productSkuId) {
    if (!mongoose.Types.ObjectId.isValid(productSkuId)) {
      throw new AppError('Mã SKU (productSkuId) không hợp lệ.', 400, 'INVALID_SKU_ID');
    }

    const inventories = await BranchInventory.find({
      productSkuId,
      quantity: { $gt: 0 }
    })
      .populate('branchId', 'branchCode name address phone location isActive isHeadquarter')
      .lean();

    const availableBranches = inventories
      .filter((inv) => inv.branchId && inv.branchId.isActive)
      .map((inv) => ({
        branch: inv.branchId,
        quantity: inv.quantity
      }));

    return availableBranches;
  }

  /**
   * Bulk import mixed items (Serial-managed + Quantity-managed) into a branch (All-or-Nothing)
   */
  static async bulkImport({ branchId, items, reason = 'Nhập kho hàng loạt từ bảng tính' }, currentUser) {
    if (
      currentUser &&
      currentUser.role === USER_ROLES.BRANCH_MANAGER &&
      currentUser.branchId &&
      currentUser.branchId.toString() !== branchId.toString()
    ) {
      throw new AppError('Nhân viên cố tình thao tác chéo chi nhánh.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    const branch = await Branch.findById(branchId).lean();
    if (!branch) {
      throw new AppError('Không tìm thấy chi nhánh yêu cầu.', 404, 'BRANCH_NOT_FOUND');
    }
    if (branch.isActive === false) {
      throw new AppError('Chi nhánh đã tạm ngưng hoạt động, không thể nhập tồn kho.', 400, 'BRANCH_INACTIVE');
    }

    const skuCodes = items.map((it) => String(it.sku || '').trim().toUpperCase()).filter(Boolean);
    const products = await Product.find({ 'skus.sku': { $in: skuCodes }, isActive: true }).lean();

    const skuLookup = new Map();
    for (const p of products) {
      for (const s of p.skus || []) {
        skuLookup.set(String(s.sku || '').toUpperCase(), { product: p, skuObj: s });
      }
    }

    const allSerialsToInsert = [];
    const seenSerialsInBatch = new Set();
    const resolvedItems = [];

    for (const rawItem of items) {
      const code = String(rawItem.sku || '').trim().toUpperCase();
      const found = skuLookup.get(code);
      if (!found) {
        throw new AppError(`Mã SKU '${code}' không tồn tại hoặc đã ngừng kinh doanh.`, 400, 'SKU_NOT_FOUND');
      }

      const { product, skuObj } = found;
      const isSerialManaged = product.isSerialManaged !== false;

      if (isSerialManaged) {
        const cleanSerials = (rawItem.serials || [])
          .map((sn) => String(sn || '').trim().toUpperCase())
          .filter(Boolean);

        if (cleanSerials.length === 0) {
          throw new AppError(
            `Sản phẩm '${product.name}' (${code}) quản lý theo Serial/IMEI nhưng thiếu danh sách mã Serial.`,
            400,
            'SERIAL_REQUIRED'
          );
        }

        for (const sn of cleanSerials) {
          if (seenSerialsInBatch.has(sn)) {
            throw new AppError(
              `Mã Serial/IMEI '${sn}' bị trùng lặp trong lô nhập.`,
              400,
              'DUPLICATE_SERIAL_IN_BATCH'
            );
          }
          seenSerialsInBatch.add(sn);
          allSerialsToInsert.push({
            serialNumber: sn,
            productId: product._id,
            productSkuId: skuObj._id,
            branchId: branch._id,
            status: SERIAL_STATUS.IN_STOCK
          });
        }

        resolvedItems.push({
          productId: product._id,
          productSkuId: skuObj._id,
          sku: code,
          qtyDelta: cleanSerials.length,
          isSerialManaged: true
        });
      } else {
        if (Array.isArray(rawItem.serials) && rawItem.serials.length > 0) {
          throw new AppError(
            `Sản phẩm '${product.name}' (${code}) quản lý theo Số lượng, không được gán mã Serial/IMEI.`,
            400,
            'NOT_SERIAL_MANAGED'
          );
        }
        const qty = Number(rawItem.quantity || 0);
        if (!Number.isInteger(qty) || qty <= 0) {
          throw new AppError(
            `Số lượng nhập cho SKU '${code}' phải là số nguyên dương.`,
            400,
            'INVALID_QUANTITY'
          );
        }
        resolvedItems.push({
          productId: product._id,
          productSkuId: skuObj._id,
          sku: code,
          qtyDelta: qty,
          isSerialManaged: false
        });
      }
    }

    // Check duplicate serials in DB before mutating anything (All-or-Nothing)
    if (allSerialsToInsert.length > 0) {
      const serialStrings = allSerialsToInsert.map((s) => s.serialNumber);
      const existing = await Serial.find({ serialNumber: { $in: serialStrings } })
        .select('serialNumber')
        .lean();
      if (existing.length > 0) {
        throw new AppError(
          `Mã Serial/IMEI đã tồn tại trong hệ thống: ${existing.map((e) => e.serialNumber).join(', ')}`,
          400,
          'DUPLICATE_SERIAL'
        );
      }
      await Serial.insertMany(allSerialsToInsert);
    }

    // Increment branch inventories atomically
    let totalUnits = 0;
    for (const item of resolvedItems) {
      totalUnits += item.qtyDelta;
      await BranchInventory.findOneAndUpdate(
        { branchId: branch._id, productId: item.productId, productSkuId: item.productSkuId },
        { $inc: { quantity: item.qtyDelta } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      ).lean();
    }

    if (currentUser) {
      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.STOCK_ADJUST,
        target: {
          model: 'BranchInventory',
          entityId: branch._id,
          code: branch.branchCode || branch.name,
          name: `Nhập lô đa sản phẩm (${resolvedItems.length} SKU / ${totalUnits} ĐV)`
        },
        context: {
          branchId: branch._id,
          notes: `${reason} — Tổng cộng ${allSerialsToInsert.length} Serial & ${totalUnits - allSerialsToInsert.length} SP số lượng`
        }
      });
    }

    return {
      importedSkusCount: resolvedItems.length,
      importedSerialsCount: allSerialsToInsert.length,
      totalUnitsImported: totalUnits
    };
  }

  /**
   * Manual inventory adjustment (OCC & Atomic $inc operation with Zero Overselling check)
   */
  static async adjustStock({ branchId, productId, productSkuId, quantityDelta, reason }, currentUser) {
    // Cross-branch check for BRANCH_MANAGER
    if (
      currentUser &&
      currentUser.role === USER_ROLES.BRANCH_MANAGER &&
      currentUser.branchId &&
      currentUser.branchId.toString() !== branchId.toString()
    ) {
      throw new AppError('Nhân viên cố tình thao tác chéo chi nhánh.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    // Verify branch existence
    const branch = await Branch.findById(branchId).lean();
    if (!branch) {
      throw new AppError('Không tìm thấy chi nhánh yêu cầu.', 404, 'BRANCH_NOT_FOUND');
    }
    if (branch.isActive === false) {
      throw new AppError('Chi nhánh đã tạm ngưng hoạt động, không thể nhập tồn kho.', 400, 'BRANCH_INACTIVE');
    }

    // Verify product & SKU existence
    const product = await Product.findById(productId).lean();
    if (!product) {
      throw new AppError('Không tìm thấy sản phẩm yêu cầu.', 404, 'PRODUCT_NOT_FOUND');
    }

    if (product.isSerialManaged !== false) {
      throw new AppError(
        'Sản phẩm quản lý theo Serial/IMEI không được điều chỉnh số lượng thủ công; vui lòng dùng Nhập lô Serial hoặc Kiểm kê Serial.',
        400,
        'SERIAL_MANAGED_ADJUST_FORBIDDEN'
      );
    }

    const targetSku = product.skus?.find((s) => s._id.toString() === productSkuId.toString());
    if (!targetSku) {
      throw new AppError('Không tìm thấy mã biến thể SKU của sản phẩm.', 400, 'SKU_NOT_FOUND');
    }

    if (quantityDelta < 0) {
      const requiredQty = Math.abs(quantityDelta);
      // Atomic reduction ensuring quantity >= requiredQty to prevent overselling
      const inventory = await BranchInventory.findOneAndUpdate(
        {
          branchId,
          productId,
          productSkuId,
          quantity: { $gte: requiredQty }
        },
        {
          $inc: { quantity: quantityDelta }
        },
        { new: true }
      ).lean();

      if (!inventory) {
        const currentRecord = await BranchInventory.findOne({ branchId, productSkuId }).lean();
        const currentQty = currentRecord ? currentRecord.quantity : 0;
        throw new AppError(
          `Số lượng tồn kho không đủ để giảm trừ. Tồn hiện tại: ${currentQty}, yêu cầu giảm: ${requiredQty}.`,
          400,
          'PRODUCT_OUT_OF_STOCK'
        );
      }

      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.STOCK_ADJUST,
        target: {
          model: 'BranchInventory',
          entityId: inventory._id,
          code: targetSku.sku || targetSku.code || '',
          name: `${product.name} (${targetSku.sku || ''})`
        },
        changes: {
          before: { quantity: inventory.quantity - quantityDelta },
          after: { quantity: inventory.quantity },
          diff: { quantityPhysical: quantityDelta, quantityAvailable: quantityDelta }
        },
        context: {
          reason: reason || 'Điều chỉnh kiểm kê tồn kho',
          notes: `Chi nhánh ${branch.branchCode || branch.name}: delta ${quantityDelta}`
        }
      });

      return { inventory, reason };
    }

    // Positive delta: atomic increment, upserting inventory record if it does not yet exist
    const inventory = await BranchInventory.findOneAndUpdate(
      { branchId, productId, productSkuId },
      { $inc: { quantity: quantityDelta } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.STOCK_ADJUST,
      target: {
        model: 'BranchInventory',
        entityId: inventory._id,
        code: targetSku.sku || targetSku.code || '',
        name: `${product.name} (${targetSku.sku || ''})`
      },
      changes: {
        before: { quantity: inventory.quantity - quantityDelta },
        after: { quantity: inventory.quantity },
        diff: { quantityPhysical: quantityDelta, quantityAvailable: quantityDelta }
      },
      context: {
        reason: reason || 'Điều chỉnh kiểm kê tồn kho',
        notes: `Chi nhánh ${branch.branchCode || branch.name}: delta +${quantityDelta}`
      }
    });

    return { inventory, reason };
  }

  /**
   * Tạo phiếu điều chuyển kho liên chi nhánh (Stock Transfer)
   */
  /**
   * Tạo phiếu điều chuyển kho liên chi nhánh (Stock Transfer)
   * Hỗ trợ cả Multi-SKU Manifest (nhiều sản phẩm một chuyến xe) lẫn Single-SKU
   */
  /**
   * Update shelfLocation for a SKU at branch
   */
  static async updateShelfLocation({ branchId, productSkuId, shelfLocation }, currentUser) {
    const targetBranchId =
      currentUser?.role === USER_ROLES.SUPER_ADMIN
        ? branchId || currentUser.branchId
        : currentUser?.branchId;

    if (!targetBranchId) {
      throw new AppError('Không xác định được chi nhánh cần cập nhật.', 400, 'BRANCH_REQUIRED');
    }

    if (
      currentUser?.role === USER_ROLES.BRANCH_MANAGER &&
      branchId &&
      branchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError('Bạn không có quyền cập nhật vị trí kệ của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    const existing = await BranchInventory.findOne({ branchId: targetBranchId, productSkuId });
    if (!existing) {
      throw new AppError('Không tìm thấy bản ghi tồn kho của SKU tại chi nhánh này.', 404, 'INVENTORY_NOT_FOUND');
    }

    const prevShelf = existing.shelfLocation || '';
    const cleanShelf = String(shelfLocation || '').trim();
    existing.shelfLocation = cleanShelf;
    await existing.save();

    if (currentUser) {
      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.STOCK_ADJUST,
        target: {
          model: 'BranchInventory',
          entityId: existing._id,
          code: String(productSkuId),
          name: `Cập nhật vị trí kệ (${cleanShelf})`
        },
        changes: {
          before: { shelfLocation: prevShelf },
          after: { shelfLocation: cleanShelf }
        },
        context: {
          branchId: targetBranchId,
          notes: `Đổi vị trí quầy kệ từ "${prevShelf || 'Chưa gán'}" sang "${cleanShelf}"`
        }
      });
    }

    return { inventory: existing.toObject() };
  }

  static async createTransfer(payload, currentUser) {
    const {
      sourceBranchId,
      destinationBranchId,
      productId,
      productSkuId,
      quantity,
      serialNumbers = [],
      items = [],
      carrierInfo = {},
      notes = ''
    } = payload;

    if (
      currentUser &&
      currentUser.role === USER_ROLES.BRANCH_MANAGER &&
      currentUser.branchId &&
      currentUser.branchId.toString() !== sourceBranchId.toString()
    ) {
      throw new AppError(
        'Quản lý chi nhánh chỉ được tạo phiếu chuyển xuất phát từ chi nhánh của mình.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    const [sourceBranch, destinationBranch] = await Promise.all([
      Branch.findById(sourceBranchId).lean(),
      Branch.findById(destinationBranchId).lean()
    ]);

    if (sourceBranchId.toString() === destinationBranchId.toString()) {
      throw new AppError('Chi nhánh nhận phải khác chi nhánh xuất chuyển.', 400, 'SAME_BRANCH_TRANSFER');
    }

    if (!sourceBranch || !sourceBranch.isActive) {
      throw new AppError('Chi nhánh xuất không tồn tại hoặc đã tạm ngưng hoạt động.', 404, 'SOURCE_BRANCH_NOT_FOUND');
    }
    if (!destinationBranch || !destinationBranch.isActive) {
      throw new AppError('Chi nhánh nhận không tồn tại hoặc đã tạm ngưng hoạt động.', 404, 'DESTINATION_BRANCH_NOT_FOUND');
    }

    // Chuẩn hóa danh sách mặt hàng (Multi-SKU items)
    let rawItems;
    if (Array.isArray(items) && items.length > 0) {
      rawItems = items;
    } else if (productId && productSkuId) {
      rawItems = [{
        productId,
        productSkuId,
        quantity: Number(quantity) || 1,
        serialNumbers: Array.isArray(serialNumbers) ? serialNumbers : []
      }];
    } else {
      throw new AppError('Vui lòng chọn ít nhất một mặt hàng để điều chuyển kho.', 400, 'NO_ITEMS_TO_TRANSFER');
    }

    const enrichedItems = [];
    const allSerialsToTransit = [];
    const deductedRecords = [];

    try {
      for (const item of rawItems) {
        const product = await Product.findById(item.productId).lean();
        if (!product || !product.isActive) {
          throw new AppError(`Sản phẩm không tồn tại hoặc đã ngưng kinh doanh.`, 404, 'PRODUCT_NOT_FOUND');
        }

        const skuObj = product.skus?.find((s) => s._id.toString() === item.productSkuId.toString());
        if (!skuObj || !skuObj.isActive) {
          throw new AppError(`Mã biến thể SKU của '${product.name}' không hợp lệ.`, 400, 'SKU_NOT_FOUND');
        }

        const itemQty = Number(item.quantity) || 1;
        const itemSerials = Array.isArray(item.serialNumbers) ? item.serialNumbers : [];

        if (product.isSerialManaged) {
          if (itemSerials.length !== itemQty) {
            throw new AppError(
              `Sản phẩm '${product.name}' quản lý Serial yêu cầu chọn đúng ${itemQty} mã Serial.`,
              400,
              'SERIAL_COUNT_MISMATCH'
            );
          }

          const foundSerials = await Serial.find({
            serialNumber: { $in: itemSerials },
            branchId: sourceBranchId,
            productSkuId: item.productSkuId,
            status: SERIAL_STATUS.IN_STOCK
          });

          if (foundSerials.length !== itemSerials.length) {
            throw new AppError(
              `Một số mã Serial của '${product.name}' không tồn tại hoặc không ở trạng thái sẵn sàng (IN_STOCK) tại kho xuất.`,
              400,
              'INVALID_SERIALS'
            );
          }

          allSerialsToTransit.push(...itemSerials);
        }

        // Trừ tồn kho tại kho xuất
        const sourceInv = await BranchInventory.findOneAndUpdate(
          {
            branchId: sourceBranchId,
            productSkuId: item.productSkuId,
            quantity: { $gte: itemQty }
          },
          {
            $inc: { quantity: -itemQty }
          },
          { new: true }
        );

        if (!sourceInv) {
          throw new AppError(
            `Số lượng tồn kho của '${product.name}' tại kho xuất không đủ để điều chuyển.`,
            400,
            'INSUFFICIENT_STOCK'
          );
        }

        deductedRecords.push({
          branchId: sourceBranchId,
          productSkuId: item.productSkuId,
          quantity: itemQty
        });

        enrichedItems.push({
          productId: product._id,
          productSkuId: skuObj._id,
          sku: skuObj.sku,
          productName: product.name,
          quantity: itemQty,
          serialNumbers: itemSerials,
          receivedQuantity: 0,
          receivedSerials: []
        });
      }

      // Khóa toàn bộ Serial sang TRANSIT (chống trùng lặp giữa các dòng SKU)
      if (allSerialsToTransit.length > 0) {
        if (new Set(allSerialsToTransit).size !== allSerialsToTransit.length) {
          throw new AppError('Danh sách mã Serial điều chuyển bị trùng lặp giữa các sản phẩm.', 400, 'DUPLICATE_SERIAL');
        }
        await Serial.updateMany(
          { serialNumber: { $in: allSerialsToTransit } },
          { $set: { status: SERIAL_STATUS.TRANSIT } }
        );
      }
    } catch (err) {
      // Rollback nếu có lỗi ở bất kỳ mặt hàng nào
      for (const d of deductedRecords) {
        await BranchInventory.updateOne(
          { branchId: d.branchId, productSkuId: d.productSkuId },
          { $inc: { quantity: d.quantity } }
        );
      }
      throw err;
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const transferCode = `TRF-${dateStr}-${randomSuffix}`;

    const totalQty = enrichedItems.reduce((s, it) => s + it.quantity, 0);
    const firstItem = enrichedItems[0];

    const transfer = await StockTransfer.create({
      transferCode,
      sourceBranchId,
      destinationBranchId,
      items: enrichedItems,
      carrierInfo: {
        carrierName: carrierInfo.carrierName || 'Vận chuyển nội bộ TechOne',
        driverName: carrierInfo.driverName || '',
        driverPhone: carrierInfo.driverPhone || '',
        trackingNumber: carrierInfo.trackingNumber || ''
      },
      // Trường tương thích ngược
      productId: firstItem.productId,
      productSkuId: firstItem.productSkuId,
      sku: firstItem.sku,
      productName: firstItem.productName,
      quantity: totalQty,
      serialNumbers: allSerialsToTransit,
      status: TRANSFER_STATUS.IN_TRANSIT,
      createdById: currentUser.id,
      notes
    });

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.TRANSFER_CREATE,
      target: {
        model: 'StockTransfer',
        entityId: transfer._id,
        code: transfer.transferCode,
        name: `Phiếu chuyển kho ${transfer.transferCode}`
      },
      changes: {
        after: {
          transferCode: transfer.transferCode,
          itemsCount: enrichedItems.length,
          totalQuantity: totalQty,
          status: TRANSFER_STATUS.IN_TRANSIT
        }
      },
      context: {
        notes: `Từ chi nhánh ${sourceBranch.branchCode} đến ${destinationBranch.branchCode}`
      }
    });

    return transfer;
  }

  /**
   * Tạo lệnh chờ soạn hàng & quét xuất thực tế (PENDING_PICK) từ HQ Supply Chain
   * Không trừ tồn kho và không khóa cứng Serial FIFO trước khi kho nguồn quét xuất thực tế.
   */
  static async createPendingPickTransfer(
    { sourceBranchId, destinationBranchId, items = [], carrierInfo = {}, notes = '' },
    currentUser
  ) {
    if (String(sourceBranchId) === String(destinationBranchId)) {
      throw new AppError('Chi nhánh nguồn và chi nhánh nhận phải khác nhau.', 400, 'SAME_BRANCH_TRANSFER');
    }

    const [sourceBranch, destBranch] = await Promise.all([
      Branch.findOne({ _id: sourceBranchId, isActive: true }).lean(),
      Branch.findOne({ _id: destinationBranchId, isActive: true }).lean()
    ]);

    if (!sourceBranch || !destBranch) {
      throw new AppError('Chi nhánh xuất hoặc chi nhánh nhận không tồn tại.', 404, 'BRANCH_NOT_FOUND');
    }

    const enrichedItems = [];
    for (const item of items) {
      const product = await Product.findById(item.productId).lean();
      if (!product) {
        throw new AppError('Không tìm thấy sản phẩm để điều chuyển.', 404, 'PRODUCT_NOT_FOUND');
      }
      const skuObj = (product.skus || []).find((s) => s._id.toString() === String(item.productSkuId));
      if (!skuObj) {
        throw new AppError(`SKU của sản phẩm '${product.name}' không tồn tại.`, 400, 'SKU_NOT_FOUND');
      }

      const itemQty = Math.max(1, Number(item.quantity || 1));
      const inv = await BranchInventory.findOne({
        branchId: sourceBranchId,
        productSkuId: item.productSkuId
      }).lean();

      if (!inv || Number(inv.quantity || 0) < itemQty) {
        throw new AppError(
          `Kho nguồn không đủ tồn kho '${product.name}' (${skuObj.sku}) để tạo lệnh điều chuyển ${itemQty} máy.`,
          400,
          'INSUFFICIENT_STOCK'
        );
      }

      enrichedItems.push({
        productId: product._id,
        productSkuId: skuObj._id,
        sku: skuObj.sku,
        productName: product.name,
        quantity: itemQty,
        serialNumbers: [],
        receivedQuantity: 0,
        receivedSerials: []
      });
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const randomSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const transferCode = `TRF-${dateStr}-${randomSuffix}`;
    const totalQty = enrichedItems.reduce((s, it) => s + it.quantity, 0);
    const firstItem = enrichedItems[0];

    const transfer = await StockTransfer.create({
      transferCode,
      sourceBranchId,
      destinationBranchId,
      items: enrichedItems,
      carrierInfo: {
        carrierName: carrierInfo.carrierName || 'Vận chuyển nội bộ TechOne',
        driverName: carrierInfo.driverName || '',
        driverPhone: carrierInfo.driverPhone || '',
        trackingNumber: carrierInfo.trackingNumber || ''
      },
      productId: firstItem.productId,
      productSkuId: firstItem.productSkuId,
      sku: firstItem.sku,
      productName: firstItem.productName,
      quantity: totalQty,
      serialNumbers: [],
      status: TRANSFER_STATUS.PENDING_PICK,
      createdById: currentUser.id,
      notes
    });

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.TRANSFER_CREATE,
      target: {
        model: 'StockTransfer',
        entityId: transfer._id,
        code: transfer.transferCode,
        name: `Lệnh chờ soạn kho ${transfer.transferCode}`
      },
      changes: {
        after: {
          transferCode: transfer.transferCode,
          status: TRANSFER_STATUS.PENDING_PICK,
          totalQuantity: totalQty,
          itemsCount: enrichedItems.length
        }
      },
      context: {
        branchId: sourceBranchId,
        notes: notes || `Tạo lệnh chờ soạn & quét xuất kho ${transfer.transferCode}`
      }
    });

    return transfer;
  }

  /**
   * Kho nguồn quét mã Serial thực tế & xác nhận xuất kho (PENDING_PICK -> IN_TRANSIT)
   */
  static async dispatchPendingPickTransfer(transferId, { items = [], carrierInfo, notes } = {}, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(transferId)) {
      throw new AppError('Mã phiếu điều chuyển không hợp lệ.', 400, 'INVALID_TRANSFER_ID');
    }

    const transfer = await StockTransfer.findById(transferId);
    if (!transfer) {
      throw new AppError('Không tìm thấy phiếu điều chuyển kho.', 404, 'TRANSFER_NOT_FOUND');
    }

    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      transfer.sourceBranchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError(
        'Chỉ Quản lý chi nhánh nguồn hoặc Super Admin mới có quyền quét xuất phiếu này.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    if (transfer.status !== TRANSFER_STATUS.PENDING_PICK) {
      throw new AppError(
        `Chỉ có thể quét xuất phiếu đang ở trạng thái PENDING_PICK (hiện tại: ${transfer.status}).`,
        400,
        'INVALID_TRANSFER_STATUS'
      );
    }

    const inputMap = new Map(
      (items || []).map((it) => [String(it.productSkuId), it.serialNumbers || []])
    );

    const deductedRecords = [];
    const allSerialsToTransit = [];

    try {
      for (const tItem of transfer.items || []) {
        const product = await Product.findById(tItem.productId).lean();
        if (!product) {
          throw new AppError(`Không tìm thấy sản phẩm '${tItem.productName}'.`, 404, 'PRODUCT_NOT_FOUND');
        }

        const isSerialManaged = product.isSerialManaged !== false;
        const rawSerials = inputMap.get(String(tItem.productSkuId)) || [];
        const cleanSerials = Array.from(
          new Set(rawSerials.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))
        );

        if (isSerialManaged) {
          if (cleanSerials.length !== tItem.quantity) {
            throw new AppError(
              `Sản phẩm '${tItem.productName}' (${tItem.sku}) cần quét đúng ${tItem.quantity} mã Serial (hiện có ${cleanSerials.length}).`,
              400,
              'SERIAL_COUNT_MISMATCH'
            );
          }

          const foundSerials = await Serial.find({
            serialNumber: { $in: cleanSerials },
            branchId: transfer.sourceBranchId,
            productSkuId: tItem.productSkuId,
            status: SERIAL_STATUS.IN_STOCK
          });

          if (foundSerials.length !== cleanSerials.length) {
            throw new AppError(
              `Một số mã Serial của '${tItem.productName}' không tồn tại hoặc không ở trạng thái sẵn sàng (IN_STOCK) tại kho nguồn.`,
              400,
              'INVALID_SERIALS'
            );
          }

          tItem.serialNumbers = cleanSerials;
          allSerialsToTransit.push(...cleanSerials);
        } else {
          tItem.serialNumbers = [];
        }

        const sourceInv = await BranchInventory.findOneAndUpdate(
          {
            branchId: transfer.sourceBranchId,
            productSkuId: tItem.productSkuId,
            quantity: { $gte: tItem.quantity }
          },
          { $inc: { quantity: -tItem.quantity } },
          { new: true }
        );

        if (!sourceInv) {
          throw new AppError(
            `Số lượng tồn kho của '${tItem.productName}' tại kho xuất không đủ để điều chuyển.`,
            400,
            'INSUFFICIENT_STOCK'
          );
        }

        deductedRecords.push({
          branchId: transfer.sourceBranchId,
          productSkuId: tItem.productSkuId,
          quantity: tItem.quantity
        });
      }

      if (allSerialsToTransit.length > 0) {
        if (new Set(allSerialsToTransit).size !== allSerialsToTransit.length) {
          throw new AppError('Danh sách mã Serial bị trùng lặp giữa các sản phẩm.', 400, 'DUPLICATE_SERIAL');
        }
        await Serial.updateMany(
          { serialNumber: { $in: allSerialsToTransit } },
          { $set: { status: SERIAL_STATUS.TRANSIT } }
        );
      }
    } catch (err) {
      for (const d of deductedRecords) {
        await BranchInventory.updateOne(
          { branchId: d.branchId, productSkuId: d.productSkuId },
          { $inc: { quantity: d.quantity } }
        );
      }
      throw err;
    }

    transfer.serialNumbers = allSerialsToTransit;
    transfer.status = TRANSFER_STATUS.IN_TRANSIT;
    if (carrierInfo) {
      transfer.carrierInfo = {
        carrierName: carrierInfo.carrierName || transfer.carrierInfo?.carrierName || 'Vận chuyển nội bộ TechOne',
        driverName: carrierInfo.driverName ?? transfer.carrierInfo?.driverName ?? '',
        driverPhone: carrierInfo.driverPhone ?? transfer.carrierInfo?.driverPhone ?? '',
        trackingNumber: carrierInfo.trackingNumber ?? transfer.carrierInfo?.trackingNumber ?? ''
      };
    }
    if (notes) {
      transfer.notes = transfer.notes ? `${transfer.notes} | Xuất kho: ${notes}` : notes;
    }
    await transfer.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.TRANSFER_CREATE,
      target: {
        model: 'StockTransfer',
        entityId: transfer._id,
        code: transfer.transferCode,
        name: `Xuất kho điều chuyển ${transfer.transferCode}`
      },
      changes: {
        before: { status: TRANSFER_STATUS.PENDING_PICK },
        after: { status: TRANSFER_STATUS.IN_TRANSIT, serialCount: allSerialsToTransit.length }
      },
      context: {
        branchId: transfer.sourceBranchId,
        notes: `Kho nguồn đã quét ${allSerialsToTransit.length} Serial và xuất kho ${transfer.transferCode}`
      }
    });

    return transfer;
  }

  static async getTransfers(query = {}, currentUser) {
    const filter = {};

    if (currentUser?.role === USER_ROLES.BRANCH_MANAGER || currentUser?.role === USER_ROLES.STAFF) {
      const userBranchId = currentUser.branchId;
      if (query.type === 'inbound') {
        filter.destinationBranchId = userBranchId;
      } else if (query.type === 'outbound') {
        filter.sourceBranchId = userBranchId;
      } else {
        filter.$or = [{ sourceBranchId: userBranchId }, { destinationBranchId: userBranchId }];
      }
    } else if (query.branchId && query.branchId !== 'ALL') {
      if (query.type === 'inbound') {
        filter.destinationBranchId = query.branchId;
      } else if (query.type === 'outbound') {
        filter.sourceBranchId = query.branchId;
      } else {
        filter.$or = [{ sourceBranchId: query.branchId }, { destinationBranchId: query.branchId }];
      }
    }

    if (query.status) {
      filter.status = query.status;
    }

    const transfers = await StockTransfer.find(filter)
      .populate('sourceBranchId', 'name branchCode address isHeadquarter')
      .populate('destinationBranchId', 'name branchCode address isHeadquarter')
      .populate('createdById', 'fullName email')
      .populate('receivedById', 'fullName email')
      .populate('cancelledById', 'fullName email')
      .populate('discrepancyResolvedById', 'fullName email')
      .sort({ createdAt: -1 })
      .lean();

    return transfers;
  }

  /**
   * Tiếp nhận điều chuyển kho tại chi nhánh đích
   */
  /**
   * Xác nhận nhập kho tại chi nhánh đích (Hỗ trợ quét kiểm đếm Barcode và biên bản sai lệch)
   */
  static async receiveTransfer(transferId, payload = {}, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(transferId)) {
      throw new AppError('Mã phiếu điều chuyển không hợp lệ.', 400, 'INVALID_TRANSFER_ID');
    }

    const transfer = await StockTransfer.findById(transferId);
    if (!transfer) {
      throw new AppError('Không tìm thấy phiếu điều chuyển kho.', 404, 'TRANSFER_NOT_FOUND');
    }

    if (transfer.status !== TRANSFER_STATUS.IN_TRANSIT) {
      throw new AppError(
        `Phiếu điều chuyển đã ở trạng thái ${transfer.status}, không thể nhận hàng.`,
        400,
        'INVALID_TRANSFER_STATUS'
      );
    }

    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      currentUser.branchId &&
      currentUser.branchId.toString() !== transfer.destinationBranchId.toString()
    ) {
      throw new AppError(
        'Chỉ nhân sự tại chi nhánh đích mới có quyền xác nhận nhập kho.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    const scannedSerials = Array.isArray(payload.scannedSerials)
      ? payload.scannedSerials.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
      : [];
    const receivedItemsMap = new Map(
      (Array.isArray(payload.receivedItems) ? payload.receivedItems : []).map((ri) => [
        String(ri.productSkuId),
        Number(ri.receivedQuantity)
      ])
    );
    const discrepancyReport = payload.discrepancyReport || '';

    // Xử lý các items trong phiếu
    const itemsList = Array.isArray(transfer.items) && transfer.items.length > 0
      ? transfer.items
      : [{
          productId: transfer.productId,
          productSkuId: transfer.productSkuId,
          sku: transfer.sku,
          productName: transfer.productName,
          quantity: transfer.quantity,
          serialNumbers: transfer.serialNumbers || []
        }];

    let hasAnyDiscrepancy = Boolean(discrepancyReport);
    const validSerialsToImport = [];

    for (const item of itemsList) {
      if (item.serialNumbers && item.serialNumbers.length > 0) {
        // Lấy danh sách serials thực tế được quét khớp
        const matched = item.serialNumbers.filter((s) => scannedSerials.includes(s));
        // Nếu không gửi scannedSerials (nhận nhanh toàn bộ) thì mặc định nhận đủ
        const effectiveReceived = scannedSerials.length > 0 ? matched : item.serialNumbers;

        item.receivedQuantity = effectiveReceived.length;
        item.receivedSerials = effectiveReceived;

        if (effectiveReceived.length < item.quantity) {
          hasAnyDiscrepancy = true;
          item.discrepancyCount = item.quantity - effectiveReceived.length;
          item.discrepancyReason = discrepancyReport || 'Thiếu serial khi quét kiểm đếm';
        }

        validSerialsToImport.push(...effectiveReceived);

        // Tăng tồn kho thực nhận vào chi nhánh đích
        if (effectiveReceived.length > 0) {
          await BranchInventory.findOneAndUpdate(
            {
              branchId: transfer.destinationBranchId,
              productId: item.productId,
              productSkuId: item.productSkuId
            },
            {
              $inc: { quantity: effectiveReceived.length }
            },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          );
        }
      } else {
        // Hàng không quản lý serial: Nhận theo số lượng thực kiểm đếm (mặc định nhận đủ nếu không truyền)
        const skuKey = String(item.productSkuId);
        const requestedQty = receivedItemsMap.has(skuKey)
          ? receivedItemsMap.get(skuKey)
          : item.quantity;

        if (!Number.isInteger(requestedQty) || requestedQty < 0 || requestedQty > item.quantity) {
          throw new AppError(
            `Số lượng thực nhận của ${item.sku} phải nằm trong khoảng 0 đến ${item.quantity}.`,
            400,
            'INVALID_RECEIVED_QUANTITY'
          );
        }

        item.receivedQuantity = requestedQty;
        if (requestedQty < item.quantity) {
          hasAnyDiscrepancy = true;
          item.discrepancyCount = item.quantity - requestedQty;
          item.discrepancyReason = discrepancyReport || 'Thiếu số lượng khi kiểm đếm thực tế';
        }

        if (requestedQty > 0) {
          await BranchInventory.findOneAndUpdate(
            {
              branchId: transfer.destinationBranchId,
              productId: item.productId,
              productSkuId: item.productSkuId
            },
            {
              $inc: { quantity: requestedQty }
            },
            { upsert: true, new: true, setDefaultsOnInsert: true }
          );
        }
      }
    }

    // Cập nhật trạng thái Serial đã nhận thành IN_STOCK tại chi nhánh đích; Serial báo thiếu khi đối chiếu chuyển DEFECTIVE để không kẹt TRANSIT
    if (validSerialsToImport.length > 0) {
      await Serial.updateMany(
        { serialNumber: { $in: validSerialsToImport } },
        {
          $set: {
            status: SERIAL_STATUS.IN_STOCK,
            branchId: transfer.destinationBranchId
          }
        }
      );
    }

    if (scannedSerials.length > 0) {
      const receivedSet = new Set(validSerialsToImport);
      const missingSerials = itemsList
        .flatMap((it) => it.serialNumbers || [])
        .filter((sn) => !receivedSet.has(sn));
      if (missingSerials.length > 0) {
        await Serial.updateMany(
          { serialNumber: { $in: missingSerials } },
          {
            $set: {
              status: SERIAL_STATUS.DEFECTIVE,
              branchId: transfer.sourceBranchId
            }
          }
        );
      }
    }

    transfer.items = itemsList;
    transfer.hasDiscrepancy = hasAnyDiscrepancy;
    transfer.discrepancyReport = discrepancyReport;
    transfer.status = TRANSFER_STATUS.COMPLETED;
    transfer.receivedById = currentUser.id;
    transfer.receivedAt = new Date();
    await transfer.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.TRANSFER_RECEIVE,
      target: {
        model: 'StockTransfer',
        entityId: transfer._id,
        code: transfer.transferCode,
        name: `Phiếu chuyển kho ${transfer.transferCode}`
      },
      changes: {
        before: { status: TRANSFER_STATUS.IN_TRANSIT },
        after: { status: TRANSFER_STATUS.COMPLETED, hasDiscrepancy: hasAnyDiscrepancy }
      },
      context: {
        hasDiscrepancy: hasAnyDiscrepancy,
        notes: hasAnyDiscrepancy
          ? `Nhận hàng có chênh lệch: ${discrepancyReport || 'Thiếu serial khi quét kiểm đếm'}`
          : 'Tiếp nhận đủ số lượng và Serial điều chuyển'
      }
    });

    return transfer;
  }

  /**
   * Hủy phiếu điều chuyển kho đang IN_TRANSIT & hoàn trả tồn kho + Serial về chi nhánh xuất
   */
  static async cancelTransfer(transferId, { reason }, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(transferId)) {
      throw new AppError('Mã phiếu điều chuyển không hợp lệ.', 400, 'INVALID_TRANSFER_ID');
    }

    const transfer = await StockTransfer.findById(transferId);
    if (!transfer) {
      throw new AppError('Không tìm thấy phiếu điều chuyển kho.', 404, 'TRANSFER_NOT_FOUND');
    }

    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      transfer.sourceBranchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError(
        'Chỉ Quản lý của chi nhánh xuất hoặc Super Admin mới có quyền hủy phiếu điều chuyển này.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    const previousStatus = transfer.status;
    if (![TRANSFER_STATUS.PENDING_PICK, TRANSFER_STATUS.IN_TRANSIT].includes(previousStatus)) {
      throw new AppError(
        `Chỉ có thể hủy phiếu đang ở trạng thái PENDING_PICK hoặc IN_TRANSIT (hiện tại: ${previousStatus}).`,
        400,
        'INVALID_TRANSFER_STATUS'
      );
    }

    let restoredItemsCount = 0;
    let restoredSerialsCount = 0;
    if (previousStatus === TRANSFER_STATUS.IN_TRANSIT) {
      const itemsList =
        Array.isArray(transfer.items) && transfer.items.length > 0
          ? transfer.items
          : [
              {
                productId: transfer.productId,
                productSkuId: transfer.productSkuId,
                quantity: transfer.quantity,
                serialNumbers: transfer.serialNumbers || []
              }
            ];

      const serialsToRestore = [];
      for (const item of itemsList) {
        await BranchInventory.findOneAndUpdate(
          {
            branchId: transfer.sourceBranchId,
            productSkuId: item.productSkuId
          },
          {
            $inc: { quantity: Number(item.quantity || 0) },
            $setOnInsert: { productId: item.productId }
          },
          { upsert: true }
        );
        if (Array.isArray(item.serialNumbers) && item.serialNumbers.length > 0) {
          serialsToRestore.push(...item.serialNumbers);
        }
      }

      if (serialsToRestore.length > 0) {
        await Serial.updateMany(
          { serialNumber: { $in: serialsToRestore } },
          {
            $set: {
              status: SERIAL_STATUS.IN_STOCK,
              branchId: transfer.sourceBranchId
            }
          }
        );
      }

      restoredItemsCount = itemsList.length;
      restoredSerialsCount = serialsToRestore.length;
    }

    transfer.status = TRANSFER_STATUS.CANCELLED;
    transfer.cancelReason = String(reason || '').trim();
    transfer.cancelledById = currentUser?.id || currentUser?._id || null;
    transfer.cancelledAt = new Date();
    await transfer.save();

    if (currentUser) {
      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.TRANSFER_CANCEL,
        target: {
          model: 'StockTransfer',
          entityId: transfer._id,
          code: transfer.transferCode,
          name: `Hủy phiếu chuyển kho ${transfer.transferCode}`
        },
        changes: {
          before: { status: previousStatus },
          after: { status: TRANSFER_STATUS.CANCELLED, cancelReason: transfer.cancelReason }
        },
        context: {
          branchId: transfer.sourceBranchId,
          reason: transfer.cancelReason,
          notes:
            previousStatus === TRANSFER_STATUS.IN_TRANSIT
              ? `Hoàn trả ${restoredItemsCount} mặt hàng & ${restoredSerialsCount} Serial về kho xuất`
              : 'Hủy phiếu chờ soạn & quét xuất (PENDING_PICK) — chưa trừ tồn kho'
        }
      });
    }

    return transfer;
  }

  /**
   * Xác nhận đã xử lý / đối soát xong sai lệch trên phiếu điều chuyển COMPLETED
   */
  static async resolveTransferDiscrepancy(transferId, { resolutionNote }, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(transferId)) {
      throw new AppError('Mã phiếu điều chuyển không hợp lệ.', 400, 'INVALID_TRANSFER_ID');
    }

    const transfer = await StockTransfer.findById(transferId);
    if (!transfer) {
      throw new AppError('Không tìm thấy phiếu điều chuyển kho.', 404, 'TRANSFER_NOT_FOUND');
    }

    if (transfer.status !== TRANSFER_STATUS.COMPLETED || !transfer.hasDiscrepancy) {
      throw new AppError(
        'Phiếu điều chuyển này không ở trạng thái có sai lệch cần xử lý.',
        400,
        'NO_DISCREPANCY_TO_RESOLVE'
      );
    }

    if (transfer.discrepancyResolved) {
      throw new AppError(
        'Sai lệch trên phiếu điều chuyển này đã được xác nhận xử lý trước đó.',
        400,
        'DISCREPANCY_ALREADY_RESOLVED'
      );
    }

    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      currentUser.branchId &&
      currentUser.branchId.toString() !== transfer.sourceBranchId.toString() &&
      currentUser.branchId.toString() !== transfer.destinationBranchId.toString()
    ) {
      throw new AppError(
        'Chỉ Admin HQ hoặc Quản lý chi nhánh liên quan mới có quyền xác nhận xử lý sai lệch.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    transfer.discrepancyResolved = true;
    transfer.discrepancyResolutionNote = String(resolutionNote || '').trim();
    transfer.discrepancyResolvedById = currentUser?.id || currentUser?._id || null;
    transfer.discrepancyResolvedAt = new Date();
    await transfer.save();

    if (currentUser) {
      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.TRANSFER_DISCREPANCY_RESOLVE,
        target: {
          model: 'StockTransfer',
          entityId: transfer._id,
          code: transfer.transferCode,
          name: `Xử lý sai lệch phiếu ${transfer.transferCode}`
        },
        changes: {
          before: { discrepancyResolved: false },
          after: {
            discrepancyResolved: true,
            discrepancyResolutionNote: transfer.discrepancyResolutionNote
          }
        },
        context: {
          branchId: transfer.destinationBranchId,
          notes: transfer.discrepancyResolutionNote
        }
      });
    }

    return transfer;
  }
}