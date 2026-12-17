import mongoose from 'mongoose';

const { Schema } = mongoose;

export const LOYALTY_PROGRAM_ID = 'TECHONE';
export const LOYALTY_DEFAULTS = { enabled: false, spendPerPoint: 10000, minOrderAmount: 0 };

const policySchema = new Schema({
  startedAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  spendPerPoint: { type: Number, required: true },
  minOrderAmount: { type: Number, required: true }
}, { _id: false });

const programSchema = new Schema({
  _id: { type: String, default: LOYALTY_PROGRAM_ID },
  enabled: { type: Boolean, required: true },
  spendPerPoint: { type: Number, min: 1, required: true },
  minOrderAmount: { type: Number, min: 0, required: true },
  startedAt: { type: Date, default: null },
  policies: { type: [policySchema], default: [] }
}, { timestamps: true, optimisticConcurrency: true });

const rewardSchema = new Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '', trim: true },
  pointsCost: { type: Number, required: true, min: 1 },
  discountAmount: { type: Number, required: true, min: 1 },
  minOrderAmount: { type: Number, required: true, min: 0 },
  validityDays: { type: Number, required: true, min: 1 },
  enabled: { type: Boolean, default: true }
}, { timestamps: true });

const entrySchema = new Schema({
  type: { type: String, enum: ['EARN', 'ADJUST', 'REDEEM'], required: true },
  points: { type: Number, required: true },
  balanceAfter: { type: Number, required: true },
  createdAt: { type: Date, required: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order' },
  orderCode: String,
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch' },
  actorId: { type: Schema.Types.ObjectId, ref: 'User' },
  reason: { type: String, default: '' },
  settledByRefundVnd: { type: Number, default: 0 },
  clawedBackPoints: { type: Number, default: 0 },
  requestId: String,
  rewardId: { type: Schema.Types.ObjectId, ref: 'LoyaltyReward' },
  rewardName: String,
  voucherCode: String,
  minOrderAmount: Number,
  discountAmount: Number,
  voucherExpiresAt: Date,
  voucherPublishedAt: Date
});

// Embed the balance, per-order accrual and immutable entries so one conditional
// MongoDB update owns the complete points mutation, including on a standalone DB.
const accountSchema = new Schema({
  _id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  balance: { type: Number, default: 0, required: true },
  version: { type: Number, default: 0, required: true },
  accruals: { type: Schema.Types.Mixed, default: () => ({}) },
  entries: { type: [entrySchema], default: [] },
  reconciledAt: { type: Date, default: null }
}, { timestamps: true, versionKey: false });

export const LoyaltyProgram = mongoose.model('LoyaltyProgram', programSchema);
export const LoyaltyReward = mongoose.model('LoyaltyReward', rewardSchema);
export const LoyaltyAccount = mongoose.model('LoyaltyAccount', accountSchema);
