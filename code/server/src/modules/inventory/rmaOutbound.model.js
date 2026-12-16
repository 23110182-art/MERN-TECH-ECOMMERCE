import mongoose from 'mongoose';

const { Schema } = mongoose;

export const RMA_OUTBOUND_STATUS = {
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED'
};

export const RMA_RESOLUTION_TYPES = {
  RETURNED_TO_STOCK: 'RETURNED_TO_STOCK',
  REPLACED_OR_CREDITED: 'REPLACED_OR_CREDITED'
};

const rmaItemSchema = new Schema(
  {
    serialNumber: { type: String, required: true, uppercase: true, trim: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productSkuId: { type: Schema.Types.ObjectId, required: true },
    sku: { type: String, default: '' },
    productName: { type: String, default: '' }
  },
  { _id: false }
);

const rmaOutboundSchema = new Schema(
  {
    rmaCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true
    },
    createdBy: {
      userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
      fullName: { type: String, required: true }
    },
    destinationType: {
      type: String,
      enum: ['HQ_CENTER', 'BRAND_SERVICE'],
      default: 'HQ_CENTER'
    },
    destinationName: {
      type: String,
      required: true,
      trim: true
    },
    trackingNumber: {
      type: String,
      trim: true,
      default: ''
    },
    reason: {
      type: String,
      required: true,
      trim: true
    },
    items: {
      type: [rmaItemSchema],
      required: true
    },
    shippedAt: {
      type: Date,
      default: Date.now
    },
    status: {
      type: String,
      enum: Object.values(RMA_OUTBOUND_STATUS),
      default: RMA_OUTBOUND_STATUS.IN_PROGRESS
    },
    resolutionType: {
      type: String,
      default: ''
    },
    resolutionNote: {
      type: String,
      trim: true,
      default: ''
    },
    completedBy: {
      userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      fullName: { type: String, default: '' }
    },
    completedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'rma_outbounds'
  }
);

rmaOutboundSchema.index({ branchId: 1, createdAt: -1 });

export const RmaOutbound = mongoose.model('RmaOutbound', rmaOutboundSchema);
