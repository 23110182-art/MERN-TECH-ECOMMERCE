import mongoose from 'mongoose';

const { Schema } = mongoose;

const branchCashDepositSchema = new Schema(
  {
    depositCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true
    },
    amount: {
      type: Number,
      required: true,
      min: 1
    },
    bankReference: {
      type: String,
      required: true,
      trim: true,
      uppercase: true
    },
    note: {
      type: String,
      trim: true,
      default: ''
    },
    depositedAt: {
      type: Date,
      default: Date.now,
      index: true
    },
    performedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    performedByName: {
      type: String,
      trim: true,
      default: ''
    }
  },
  {
    timestamps: true,
    collection: 'branch_cash_deposits'
  }
);

branchCashDepositSchema.index({ branchId: 1, bankReference: 1 }, { unique: true });
branchCashDepositSchema.index({ branchId: 1, depositedAt: -1 });

export const BranchCashDeposit = mongoose.model('BranchCashDeposit', branchCashDepositSchema);
