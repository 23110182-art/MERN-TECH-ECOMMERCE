import mongoose from 'mongoose';

const { Schema } = mongoose;

export const DELIVERY_STATUS = {
  ASSIGNED: 'ASSIGNED',
  IN_TRANSIT: 'IN_TRANSIT',
  FAILED: 'FAILED',
  FINALIZING_DELIVERY: 'FINALIZING_DELIVERY',
  DELIVERED: 'DELIVERED',
  FINALIZING_RETURN: 'FINALIZING_RETURN',
  RETURNED: 'RETURNED'
};

export const COD_STATUS = {
  NOT_REQUIRED: 'NOT_REQUIRED',
  PENDING: 'PENDING',
  COLLECTED: 'COLLECTED',
  REMITTED: 'REMITTED'
};

const eventSchema = new Schema({
  status: { type: String, enum: Object.values(DELIVERY_STATUS), required: true },
  at: { type: Date, required: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  shipperId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, default: '' }
}, { _id: false });

const deliverySchema = new Schema({
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  orderCode: { type: String, required: true },
  trackingCode: { type: String, required: true, unique: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true },
  shipperId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: Object.values(DELIVERY_STATUS), required: true },
  history: { type: [eventSchema], default: [] },
  attemptCount: { type: Number, default: 0, min: 0 },
  codExpected: { type: Number, required: true, min: 0 },
  codCollected: { type: Number, default: 0, min: 0 },
  codStatus: { type: String, enum: Object.values(COD_STATUS), required: true },
  deliveredAt: Date,
  returnedAt: Date,
  finalizeStartedAt: Date,
  codRemitted: { type: Number, default: 0, min: 0 },
  codRemittedAt: Date,
  codRemittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  codReference: { type: String, default: '' }
}, { timestamps: true, collection: 'deliveries' });

deliverySchema.index({ branchId: 1, status: 1, updatedAt: -1 });
deliverySchema.index({ shipperId: 1, status: 1, updatedAt: -1 });
deliverySchema.index({ branchId: 1, codStatus: 1, deliveredAt: -1 });
deliverySchema.index(
  { branchId: 1, codReference: 1 },
  { unique: true, partialFilterExpression: { codStatus: COD_STATUS.REMITTED } }
);

export const Delivery = mongoose.model('Delivery', deliverySchema);
