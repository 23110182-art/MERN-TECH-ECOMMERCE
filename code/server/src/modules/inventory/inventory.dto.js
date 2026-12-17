import { z } from 'zod';

export const adjustStockSchema = z
  .object({
    branchId: z
      .string({ required_error: 'Mã chi nhánh (branchId) là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã chi nhánh (branchId) không hợp lệ'),
    productId: z
      .string({ required_error: 'Mã sản phẩm (productId) là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã sản phẩm (productId) không hợp lệ'),
    productSkuId: z
      .string({ required_error: 'Mã biến thể SKU (productSkuId) là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã biến thể SKU (productSkuId) không hợp lệ'),
    quantityDelta: z
      .number({ required_error: 'Số lượng điều chỉnh (quantityDelta) là bắt buộc' })
      .int('Số lượng điều chỉnh phải là số nguyên')
      .refine((val) => val !== 0, {
        message: 'Số lượng điều chỉnh (quantityDelta) phải khác 0'
      }),
    reason: z
      .string({ required_error: 'Lý do điều chỉnh (reason) là bắt buộc' })
      .trim()
      .min(1, 'Lý do điều chỉnh không được để trống')
  })
  .strict();

export const updateShelfLocationSchema = z
  .object({
    branchId: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã chi nhánh (branchId) không hợp lệ')
      .optional(),
    productSkuId: z
      .string({ required_error: 'Mã biến thể SKU (productSkuId) là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã biến thể SKU (productSkuId) không hợp lệ'),
    shelfLocation: z
      .string({ required_error: 'Vị trí quầy kệ là bắt buộc' })
      .trim()
      .min(1, 'Vị trí quầy kệ không được để trống')
      .max(60, 'Vị trí quầy kệ tối đa 60 ký tự')
  })
  .strict();

export const bulkImportSchema = z
  .object({
    branchId: z
      .string({ required_error: 'Mã chi nhánh (branchId) là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã chi nhánh (branchId) không hợp lệ'),
    reason: z.string().trim().optional().default('Nhập kho hàng loạt từ bảng tính'),
    items: z
      .array(
        z.object({
          sku: z.string().trim().min(1, 'Mã SKU là bắt buộc').transform((v) => v.toUpperCase()),
          quantity: z.coerce.number().int().min(0).optional().default(0),
          serials: z.array(z.string().trim().toUpperCase()).optional().default([])
        })
      )
      .min(1, 'Danh sách sản phẩm nhập kho không được trống')
  })
  .strict();

export const createTransferSchema = z
  .object({
    branchId: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã chi nhánh không hợp lệ')
      .optional(),
    sourceBranchId: z
      .string({ required_error: 'Chi nhánh xuất chuyển là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Chi nhánh xuất chuyển không hợp lệ'),
    destinationBranchId: z
      .string({ required_error: 'Chi nhánh tiếp nhận là bắt buộc' })
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Chi nhánh tiếp nhận không hợp lệ'),
    items: z
      .array(
        z.object({
          productId: z
            .string({ required_error: 'Mã sản phẩm là bắt buộc' })
            .trim()
            .regex(/^[0-9a-fA-F]{24}$/, 'Mã sản phẩm không hợp lệ'),
          productSkuId: z
            .string({ required_error: 'Mã biến thể SKU là bắt buộc' })
            .trim()
            .regex(/^[0-9a-fA-F]{24}$/, 'Mã biến thể SKU không hợp lệ'),
          quantity: z.coerce.number().int().min(1, 'Số lượng tối thiểu là 1'),
          serialNumbers: z.array(z.string().trim().toUpperCase()).optional().default([])
        })
      )
      .optional()
      .default([]),
    productId: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã sản phẩm không hợp lệ')
      .optional(),
    productSkuId: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã biến thể SKU không hợp lệ')
      .optional(),
    quantity: z.coerce
      .number()
      .int()
      .min(1, 'Số lượng tối thiểu là 1')
      .optional(),
    serialNumbers: z
      .array(z.string().trim().toUpperCase())
      .optional()
      .default([]),
    carrierInfo: z
      .object({
        carrierName: z.string().trim().max(120).optional().default('Vận chuyển nội bộ TechOne'),
        driverName: z.string().trim().max(100).optional().default(''),
        driverPhone: z.string().trim().max(30).optional().default(''),
        trackingNumber: z.string().trim().max(80).optional().default('')
      })
      .optional()
      .default({}),
    notes: z.string().trim().optional().default('')
  })
  .strict()
  .refine((data) => data.sourceBranchId !== data.destinationBranchId, {
    message: 'Chi nhánh nhận phải khác chi nhánh xuất chuyển',
    path: ['destinationBranchId']
  })
  .refine(
    (data) =>
      (Array.isArray(data.items) && data.items.length > 0) ||
      (data.productId && data.productSkuId && data.quantity),
    {
      message: 'Vui lòng chọn ít nhất một sản phẩm để điều chuyển kho',
      path: ['items']
    }
  );

export const dispatchTransferSchema = z
  .object({
    items: z
      .array(
        z.object({
          productSkuId: z.string().trim().regex(/^[0-9a-fA-F]{24}$/, 'productSkuId không hợp lệ'),
          serialNumbers: z.array(z.string().trim().min(1).transform((s) => s.toUpperCase())).optional().default([])
        })
      )
      .optional()
      .default([]),
    carrierInfo: z
      .object({
        carrierName: z.string().trim().max(120).optional().default('Vận chuyển nội bộ TechOne'),
        driverName: z.string().trim().max(100).optional().default(''),
        driverPhone: z.string().trim().max(30).optional().default(''),
        trackingNumber: z.string().trim().max(80).optional().default('')
      })
      .optional(),
    notes: z.string().trim().max(300).optional().default('')
  })
  .strict();

export const receiveTransferSchema = z
  .object({
    branchId: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{24}$/, 'Mã chi nhánh không hợp lệ')
      .optional(),
    scannedSerials: z
      .array(z.string().trim().toUpperCase())
      .optional()
      .default([]),
    receivedItems: z
      .array(
        z.object({
          productSkuId: z.string().trim().regex(/^[0-9a-fA-F]{24}$/, 'Mã SKU không hợp lệ'),
          receivedQuantity: z.coerce.number().int().min(0, 'Số lượng thực nhận không được âm')
        })
      )
      .optional()
      .default([]),
    discrepancyReport: z.string().trim().max(500).optional().default('')
  })
  .strict();

export const cancelTransferSchema = z
  .object({
    reason: z
      .string({ required_error: 'Lý do hủy phiếu là bắt buộc' })
      .trim()
      .min(2, 'Lý do hủy phiếu phải có ít nhất 2 ký tự')
      .max(400, 'Lý do hủy phiếu tối đa 400 ký tự')
  })
  .strict();

export const resolveTransferDiscrepancySchema = z
  .object({
    resolutionNote: z
      .string({ required_error: 'Ghi chú xử lý sai lệch là bắt buộc' })
      .trim()
      .min(2, 'Ghi chú xử lý sai lệch phải có ít nhất 2 ký tự')
      .max(500, 'Ghi chú xử lý sai lệch tối đa 500 ký tự')
  })
  .strict();

