import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ORDER_TYPES = {
  B2C_ONLINE: 'B2C_ONLINE',
  POS_STORE: 'POS_STORE'
};

export const FULFILLMENT_METHODS = {
  DELIVERY: 'DELIVERY',
  CLICK_COLLECT: 'CLICK_COLLECT'
};

export const PAYMENT_METHODS = {
  CASH: 'CASH',
  BANK_TRANSFER: 'BANK_TRANSFER',
  VNPAY: 'VNPAY',
  STRIPE: 'STRIPE'
};

export const PAYMENT_STATUS = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED'
};

export const ORDER_STATUS = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  READY_FOR_PICKUP: 'READY_FOR_PICKUP',
  READY_FOR_SHIPPING: 'READY_FOR_SHIPPING',
  SHIPPING: 'SHIPPING',
  COMPLETED: 'COMPLETED',
  PARTIALLY_RETURNED: 'PARTIALLY_RETURNED',
  RETURNED: 'RETURNED',
  CANCELLED: 'CANCELLED'
};

const orderItemSchema = new Schema({
  _id: {
    type: Schema.Types.ObjectId,
    default: () => new mongoose.Types.ObjectId()
  },
  productId: {
    type: Schema.Types.ObjectId,
    ref: 'Product',
    required: [true, 'Mã sản phẩm (productId) là bắt buộc']
  },
  productSkuId: {
    type: Schema.Types.ObjectId,
    required: [true, 'Mã SKU biến thể (productSkuId) là bắt buộc']
  },
  productName: {
    type: String,
    required: [true, 'Tên sản phẩm là bắt buộc']
  },
  sku: {
    type: String,
    required: [true, 'Mã SKU là bắt buộc']
  },
  quantity: {
    type: Number,
    required: [true, 'Số lượng là bắt buộc'],
    min: [1, 'Số lượng phải từ 1 trở lên']
  },
  unitPrice: {
    type: Number,
    required: [true, 'Đơn giá là bắt buộc'],
    min: [0, 'Đơn giá không được âm']
  },
  costPrice: {
    type: Number,
    default: 0,
    min: [0, 'Giá vốn không được âm']
  },
  subtotal: {
    type: Number,
    required: [true, 'Thành tiền (subtotal) là bắt buộc'],
    min: [0, 'Thành tiền không được âm']
  },
  promotionDiscountAmount: { type: Number, default: 0, min: 0 },
  serialsAssigned: {
    type: [String],
    default: []
  },
  returnedQuantity: {
    type: Number,
    default: 0,
    min: 0
  },
  returnedSerials: {
    type: [String],
    default: []
  }
});

const orderSchema = new Schema(
  {
    orderCode: {
      type: String,
      required: [true, 'Mã đơn hàng là bắt buộc'],
      uppercase: true,
      trim: true
    },
    orderType: {
      type: String,
      enum: {
        values: Object.values(ORDER_TYPES),
        message: 'Loại đơn hàng không hợp lệ'
      },
      required: [true, 'Loại đơn hàng là bắt buộc']
    },
    fulfillmentMethod: {
      type: String,
      enum: {
        values: Object.values(FULFILLMENT_METHODS),
        message: 'Hình thức nhận hàng không hợp lệ'
      },
      default: FULFILLMENT_METHODS.DELIVERY
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    customerInfo: {
      fullName: {
        type: String,
        trim: true,
        default: ''
      },
      phone: {
        type: String,
        trim: true,
        default: ''
      },
      address: {
        type: String,
        trim: true,
        default: ''
      },
      lat: {
        type: Number,
        default: null
      },
      lng: {
        type: Number,
        default: null
      }
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Chi nhánh (branchId) là bắt buộc']
    },
    staffId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    items: {
      type: [orderItemSchema],
      required: [true, 'Danh sách mặt hàng không được để trống'],
      validate: {
        validator: (v) => Array.isArray(v) && v.length > 0,
        message: 'Đơn hàng phải chứa ít nhất 1 sản phẩm'
      }
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: [0, 'Giảm giá không được âm']
    },
    promotion: {
      type: new Schema({
        promotionId: { type: Schema.Types.ObjectId, required: true },
        name: String,
        code: String,
        trigger: String,
        revision: Number,
        amount: { type: Number, required: true, min: 0 }
      }, { _id: false }),
      default: null
    },
    paymentEntries: [{
      amount: { type: Number, required: true },
      method: { type: String, enum: Object.values(PAYMENT_METHODS), required: true },
      at: { type: Date, default: Date.now },
      reference: String,
      actorId: { type: Schema.Types.ObjectId, ref: 'User' }
    }],
    totalAmount: {
      type: Number,
      required: [true, 'Tổng tiền đơn hàng là bắt buộc'],
      min: [0, 'Tổng tiền không được âm']
    },
    paymentMethod: {
      type: String,
      enum: {
        values: Object.values(PAYMENT_METHODS),
        message: 'Phương thức thanh toán không hợp lệ'
      },
      required: [true, 'Phương thức thanh toán là bắt buộc']
    },
    paymentStatus: {
      type: String,
      enum: {
        values: Object.values(PAYMENT_STATUS),
        message: 'Trạng thái thanh toán không hợp lệ'
      },
      default: PAYMENT_STATUS.PENDING
    },
    orderStatus: {
      type: String,
      enum: {
        values: Object.values(ORDER_STATUS),
        message: 'Trạng thái đơn hàng không hợp lệ'
      },
      default: ORDER_STATUS.PENDING
    },
    cancellationReason: {
      type: String,
      default: null
    },
    cancelledBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    cancelledAt: {
      type: Date,
      default: null
    },
    completedAt: {
      type: Date,
      default: null
    },
    holdExpiresAt: { type: Date, default: null },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0
    },
    returnHistory: [
      {
        returnCode: { type: String, required: true, uppercase: true, trim: true },
        returnedAt: { type: Date, default: Date.now },
        processedById: { type: Schema.Types.ObjectId, ref: 'User' },
        processedByName: { type: String, default: '' },
        refundMethod: { type: String, enum: ['CASH', 'TRANSFER'], default: 'CASH' },
        grossRefundAmount: { type: Number, default: 0, min: 0 },
        loyaltyClawbackAmount: { type: Number, default: 0, min: 0 },
        loyaltyClawbackPoints: { type: Number, default: 0, min: 0 },
        revokedVoucherCodes: { type: [String], default: [] },
        refundAmount: { type: Number, required: true, min: 0 },
        reason: { type: String, default: '' },
        items: [
          {
            orderItemId: Schema.Types.ObjectId,
            productSkuId: Schema.Types.ObjectId,
            sku: String,
            productName: String,
            quantity: Number,
            unitPrice: Number,
            subtotalRefund: Number,
            condition: { type: String, enum: ['GOOD', 'DEFECTIVE'], default: 'GOOD' },
            serialsReturned: [String]
          }
        ]
      }
    ],
    exchangeHistory: [
      {
        exchangedAt: { type: Date, default: Date.now },
        exchangedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        oldProductSkuId: { type: Schema.Types.ObjectId },
        oldSku: String,
        oldProductName: String,
        newProductSkuId: { type: Schema.Types.ObjectId },
        newSku: String,
        newProductName: String,
        oldUnitPrice: Number,
        newUnitPrice: Number,
        priceDifference: Number,
        paymentMethod: { type: String, default: 'CASH' },
        note: String
      }
    ]
  },
  {
    timestamps: true,
    collection: 'orders'
  }
);

// Indexes
orderSchema.index({ orderCode: 1 }, { unique: true });
orderSchema.index({ branchId: 1, createdAt: -1 });
orderSchema.index({ branchId: 1, paymentStatus: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ customerId: 1 });
orderSchema.index({ orderStatus: 1 });
orderSchema.index({ paymentStatus: 1 });
orderSchema.index({ orderStatus: 1, paymentStatus: 1, holdExpiresAt: 1 });

export const Order = mongoose.model('Order', orderSchema);
