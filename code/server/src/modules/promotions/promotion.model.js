import mongoose from 'mongoose';

const { Schema } = mongoose;

export const PROMOTION_TRIGGERS = ['CODE', 'AUTOMATIC'];
export const PROMOTION_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED'];
export const PROMOTION_CHANNELS = ['ONLINE', 'POS'];
export const PROMOTION_DISCOUNT_TYPES = ['FIXED', 'PERCENT'];

const promotionSchema = new Schema({
  name: { type: String, required: true, trim: true },
  trigger: { type: String, enum: PROMOTION_TRIGGERS, required: true },
  code: { type: String, trim: true, uppercase: true },
  status: { type: String, enum: PROMOTION_STATUSES, default: 'DRAFT' },
  discountType: { type: String, enum: PROMOTION_DISCOUNT_TYPES, required: true },
  discountValue: { type: Number, required: true, min: 1 },
  maxDiscountAmount: { type: Number, min: 1, default: null },
  minOrderAmount: { type: Number, min: 0, default: 0 },
  maxUses: { type: Number, min: 1, default: null },
  maxUsesPerCustomer: { type: Number, min: 1, default: null },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  channels: { type: [{ type: String, enum: PROMOTION_CHANNELS }], default: PROMOTION_CHANNELS },
  branchIds: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
  categoryIds: [{ type: Schema.Types.ObjectId, ref: 'Category' }],
  skuIds: [{ type: Schema.Types.ObjectId }],
  ownerCustomerId: { type: Schema.Types.ObjectId, ref: 'User' },
  suspendedForNegativeBalance: { type: Boolean, default: false },
  usedCount: { type: Number, min: 0, default: 0 },
  revision: { type: Number, min: 0, default: 0 }
}, { timestamps: true });

promotionSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });
promotionSchema.index({ trigger: 1, status: 1, endsAt: 1, startsAt: 1 });

const promotionRedemptionSchema = new Schema({
  promotionId: { type: Schema.Types.ObjectId, ref: 'Promotion', required: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true },
  customerKey: { type: String, select: false, default: null },
  status: { type: String, enum: ['RESERVED', 'COMMITTED', 'RELEASED'], required: true },
  amount: { type: Number, min: 1, required: true }
}, { timestamps: true });

promotionRedemptionSchema.index({ promotionId: 1, customerKey: 1, status: 1 });
promotionRedemptionSchema.index({ promotionId: 1, createdAt: -1 });

export const Promotion = mongoose.model('Promotion', promotionSchema);
export const PromotionRedemption = mongoose.model('PromotionRedemption', promotionRedemptionSchema);
