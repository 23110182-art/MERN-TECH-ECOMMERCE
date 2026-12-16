import { z } from 'zod';
import { PAYMENT_METHODS, FULFILLMENT_METHODS } from './order.model.js';

const VIETNAMESE_PHONE_REGEX = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const posOrderItemSchema = z
  .object({
    productId: z
      .string({ required_error: 'Mã sản phẩm (productId) là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã sản phẩm (productId) không hợp lệ'),
    productSkuId: z
      .string({ required_error: 'Mã SKU biến thể (productSkuId) là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã SKU biến thể (productSkuId) không hợp lệ'),
    quantity: z
      .number({ required_error: 'Số lượng mua là bắt buộc' })
      .int('Số lượng phải là số nguyên')
      .min(1, 'Số lượng mua tối thiểu là 1'),
    serialsAssigned: z
      .array(
        z
          .string()
          .trim()
          .min(1, 'Mã Serial không được để trống')
      )
      .optional()
      .default([])
  })
  .strict()
  .refine(
    (item) => {
      if (item.serialsAssigned && item.serialsAssigned.length > 0) {
        return item.serialsAssigned.length === item.quantity;
      }
      return true;
    },
    {
      message: 'Số lượng mã Serial gán vào phải bằng đúng số lượng mua (quantity)',
      path: ['serialsAssigned']
    }
  );

export const posCheckoutSchema = z
  .object({
    branchId: z
      .string()
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã chi nhánh (branchId) không hợp lệ')
      .optional(),
    items: z
      .array(posOrderItemSchema, { required_error: 'Danh sách sản phẩm là bắt buộc' })
      .min(1, 'Đơn hàng POS phải chứa ít nhất 1 sản phẩm'),
    paymentMethod: z
      .enum([PAYMENT_METHODS.CASH, PAYMENT_METHODS.BANK_TRANSFER, PAYMENT_METHODS.VNPAY], {
        errorMap: () => ({ message: 'Phương thức thanh toán POS chỉ chấp nhận CASH, BANK_TRANSFER hoặc VNPAY' })
      })
      .optional()
      .default(PAYMENT_METHODS.CASH),
    discountAmount: z.number().min(0, 'Giảm giá không được âm').optional().default(0),
    couponCode: z.string().trim().max(64).optional(),
    expectedTotal: z.number().min(0).optional(),
    customerInfo: z
      .object({
        fullName: z.string().trim().optional().default(''),
        phone: z
          .string()
          .trim()
          .refine((val) => !val || VIETNAMESE_PHONE_REGEX.test(val), {
            message: 'Số điện thoại không đúng định dạng di động Việt Nam'
          })
          .optional()
          .default(''),
        address: z.string().trim().optional().default('')
      })
      .optional()
  })
  .strict();

const b2cOrderItemSchema = z
  .object({
    productId: z
      .string({ required_error: 'Mã sản phẩm (productId) là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã sản phẩm (productId) không hợp lệ'),
    productSkuId: z
      .string({ required_error: 'Mã SKU biến thể (productSkuId) là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã SKU biến thể (productSkuId) không hợp lệ'),
    quantity: z
      .number({ required_error: 'Số lượng mua là bắt buộc' })
      .int('Số lượng phải là số nguyên')
      .min(1, 'Số lượng mua tối thiểu là 1')
  })
  .strict();

export const cancelledRefundSchema = z.object({
  reference: z.string().trim().min(3, 'Cần nhập mã chứng từ hoàn tiền.').max(80)
}).strict();

export const b2cCheckoutSchema = z
  .object({
    branchId: z
      .string({ required_error: 'Chi nhánh xuất/nhận hàng (branchId) là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã chi nhánh (branchId) không hợp lệ'),
    items: z
      .array(b2cOrderItemSchema, { required_error: 'Danh sách sản phẩm là bắt buộc' })
      .min(1, 'Giỏ hàng B2C phải chứa ít nhất 1 sản phẩm'),
    shippingAddress: z
      .object({
        fullName: z.string({ required_error: 'Họ tên người nhận là bắt buộc' }).trim().min(1, 'Họ tên người nhận không được để trống'),
        phone: z
          .string({ required_error: 'Số điện thoại người nhận là bắt buộc' })
          .trim()
          .regex(VIETNAMESE_PHONE_REGEX, 'Số điện thoại người nhận không đúng định dạng di động Việt Nam'),
        address: z.string({ required_error: 'Địa chỉ giao hàng là bắt buộc' }).trim().min(1, 'Địa chỉ giao hàng không được để trống'),
        email: z
          .string()
          .trim()
          .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
            message: 'Email nhận xác nhận không đúng định dạng'
          })
          .optional()
          .default(''),
        lat: z.number().min(-90).max(90).nullable().optional(),
        lng: z.number().min(-180).max(180).nullable().optional()
      })
      .strict(),
    paymentMethod: z.enum([PAYMENT_METHODS.CASH, PAYMENT_METHODS.VNPAY, PAYMENT_METHODS.STRIPE], {
      errorMap: () => ({ message: 'Phương thức thanh toán B2C phải là CASH, VNPAY hoặc STRIPE' })
    }),
    couponCode: z.string().trim().max(64).optional(),
    expectedTotal: z.number().min(0).optional(),
    fulfillmentMethod: z
      .enum(Object.values(FULFILLMENT_METHODS))
      .optional()
      .default(FULFILLMENT_METHODS.DELIVERY)
  })
  .strict();

export const allocateOrderSchema = z
  .object({
    branchId: z
      .string({ required_error: 'Mã chi nhánh phân bổ (branchId) là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã chi nhánh (branchId) không hợp lệ')
  })
  .strict();

export const dispatchOrderSchema = z
  .object({
    serials: z
      .array(
        z.string().trim().min(1, 'Mã Serial không được để trống')
      )
      .optional()
      .default([]),
    orderStatus: z
      .enum(['READY_FOR_PICKUP', 'READY_FOR_SHIPPING'])
      .optional()
  })
  .strict();

export const trackOrderSchema = z
  .object({
    orderCode: z
      .string({ required_error: 'Mã đơn hàng (orderCode) là bắt buộc' })
      .trim()
      .min(1, 'Mã đơn hàng không được để trống'),
    phone: z
      .string({ required_error: 'Số điện thoại người nhận (phone) là bắt buộc' })
      .trim()
      .regex(VIETNAMESE_PHONE_REGEX, 'Số điện thoại người nhận không đúng định dạng di động Việt Nam')
  })
  .strict();
export const completeOrderSchema = z
  .object({
    items: z
      .array(posOrderItemSchema)
      .min(1, 'Đơn hàng phải có ít nhất 1 sản phẩm')
      .optional(),
    serials: z
      .array(z.string().trim().min(1, 'Mã Serial không được để trống'))
      .optional()
      .default([]),
    paymentMethod: z
      .enum([PAYMENT_METHODS.CASH, PAYMENT_METHODS.BANK_TRANSFER, PAYMENT_METHODS.VNPAY])
      .optional(),
    note: z.string().trim().optional()
  })
  .strict();

export const cancelOrderSchema = z
  .object({
    reason: z
      .string({ required_error: 'Lý do hủy đơn hàng (reason) là bắt buộc' })
      .trim()
      .min(1, 'Lý do hủy đơn không được để trống')
  })
  .strict();

export const exchangeOrderSkuSchema = z
  .object({
    oldProductSkuId: z
      .string({ required_error: 'Mã SKU cũ là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã SKU cũ (oldProductSkuId) không hợp lệ'),
    newProductSkuId: z
      .string({ required_error: 'Mã SKU mới là bắt buộc' })
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã SKU mới (newProductSkuId) không hợp lệ'),
    newSerialNumber: z.string().trim().optional(),
    paymentMethod: z
      .enum([PAYMENT_METHODS.CASH, PAYMENT_METHODS.VNPAY, 'TRANSFER', 'CARD'])
      .optional()
      .default(PAYMENT_METHODS.CASH),
    note: z.string().trim().optional().default('Đổi SKU theo yêu cầu của khách tại quầy')
  })
  .strict();

const returnOrderItemSchema = z
  .object({
    orderItemId: z
      .string()
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã orderItemId không hợp lệ')
      .optional(),
    productSkuId: z
      .string()
      .trim()
      .regex(OBJECT_ID_REGEX, 'Mã SKU (productSkuId) không hợp lệ')
      .optional(),
    quantity: z.coerce
      .number({ required_error: 'Số lượng trả là bắt buộc' })
      .int('Số lượng trả phải là số nguyên')
      .min(1, 'Số lượng trả tối thiểu là 1'),
    condition: z.enum(['GOOD', 'DEFECTIVE']).optional().default('GOOD'),
    serialsReturned: z.array(z.string().trim().min(1)).optional().default([])
  })
  .strict()
  .refine((it) => Boolean(it.orderItemId || it.productSkuId), {
    message: 'Cần cung cấp orderItemId hoặc productSkuId cho sản phẩm trả hàng'
  });

export const returnOrderSchema = z
  .object({
    items: z
      .array(returnOrderItemSchema, { required_error: 'Danh sách sản phẩm trả lại là bắt buộc' })
      .min(1, 'Phải chọn ít nhất 1 sản phẩm để trả hàng'),
    refundMethod: z.enum(['CASH', 'TRANSFER']).optional().default('CASH'),
    reason: z
      .string({ required_error: 'Lý do trả hàng là bắt buộc' })
      .trim()
      .min(2, 'Vui lòng nhập lý do trả hàng (tối thiểu 2 ký tự)')
      .max(300, 'Lý do tối đa 300 ký tự')
  })
  .strict();

export const posExchangeOrderSchema = z
  .object({
    returnItems: z
      .array(returnOrderItemSchema, { required_error: 'Phải chọn ít nhất 1 sản phẩm trả lại' })
      .min(1, 'Phải chọn ít nhất 1 sản phẩm để trả hoặc đổi'),
    newItems: z.array(posOrderItemSchema).optional().default([]),
    paymentMethod: z
      .enum([PAYMENT_METHODS.CASH, PAYMENT_METHODS.BANK_TRANSFER, PAYMENT_METHODS.VNPAY])
      .optional()
      .default(PAYMENT_METHODS.CASH),
    reason: z
      .string()
      .trim()
      .max(300, 'Lý do tối đa 300 ký tự')
      .optional()
      .default('Đổi / Trả hàng trực tiếp tại quầy POS')
  })
  .strict();

export const cancelMyOrderSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(300, 'Lý do hủy đơn tối đa 300 ký tự')
      .optional()
      .default('Khách hàng chủ động hủy đơn trên hệ thống')
  })
  .strict();

export const updateMyShippingAddressSchema = z
  .object({
    fullName: z
      .string({ required_error: 'Họ tên người nhận là bắt buộc' })
      .trim()
      .min(1, 'Họ tên người nhận không được để trống')
      .max(100, 'Họ tên tối đa 100 ký tự'),
    phone: z
      .string({ required_error: 'Số điện thoại người nhận là bắt buộc' })
      .trim()
      .regex(VIETNAMESE_PHONE_REGEX, 'Số điện thoại người nhận không đúng định dạng di động Việt Nam'),
    address: z
      .string({ required_error: 'Địa chỉ giao hàng là bắt buộc' })
      .trim()
      .min(3, 'Địa chỉ giao hàng tối thiểu 3 ký tự')
      .max(300, 'Địa chỉ giao hàng tối đa 300 ký tự'),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional()
  })
  .strict();
