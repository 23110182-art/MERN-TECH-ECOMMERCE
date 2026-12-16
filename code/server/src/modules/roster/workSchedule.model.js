import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SHIFT_TYPES = {
  MORNING: 'MORNING',
  AFTERNOON: 'AFTERNOON',
  SPLIT: 'SPLIT',
  CUSTOM: 'CUSTOM'
};

export const SHIFT_TIME_RULES = {
  MORNING: { label: 'Ca Sáng (08:00 - 14:00)', startMinutes: 8 * 60, endMinutes: 14 * 60 },
  AFTERNOON: { label: 'Ca Chiều (14:00 - 22:00)', startMinutes: 14 * 60, endMinutes: 22 * 60 },
  SPLIT: { label: 'Ca Gãy (10:00 - 20:00)', startMinutes: 10 * 60, endMinutes: 20 * 60 }
};

export const ATTENDANCE_STATUS = {
  SCHEDULED: 'SCHEDULED',
  CHECKED_IN: 'CHECKED_IN',
  LATE: 'LATE',
  COMPLETED: 'COMPLETED',
  ABSENT: 'ABSENT'
};

export const SWAP_STATUS = {
  NONE: 'NONE',
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED'
};

export const SWAP_MODES = {
  SWAP_WITH_SHIFT: 'SWAP_WITH_SHIFT',
  HANDOVER_TO_STAFF: 'HANDOVER_TO_STAFF',
  CHANGE_SLOT: 'CHANGE_SLOT'
};

const workScheduleSchema = new Schema(
  {
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true
    },
    staffId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    dateStr: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Định dạng ngày phải là YYYY-MM-DD']
    },
    shiftType: {
      type: String,
      enum: Object.values(SHIFT_TYPES),
      required: true
    },
    customStartTime: {
      type: String,
      trim: true,
      default: ''
    },
    customEndTime: {
      type: String,
      trim: true,
      default: ''
    },
    attendanceStatus: {
      type: String,
      enum: Object.values(ATTENDANCE_STATUS),
      default: ATTENDANCE_STATUS.SCHEDULED
    },
    actualCheckInAt: {
      type: Date,
      default: null
    },
    actualCheckOutAt: {
      type: Date,
      default: null
    },
    checkInMeta: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      distanceMeters: { type: Number, default: null },
      ip: { type: String, trim: true, default: '' },
      userAgent: { type: String, trim: true, default: '' }
    },
    proxyCheckInReason: {
      type: String,
      trim: true,
      default: ''
    },
    proxyCheckOutReason: {
      type: String,
      trim: true,
      default: ''
    },
    assignedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    swapRequest: {
      status: {
        type: String,
        enum: Object.values(SWAP_STATUS),
        default: SWAP_STATUS.NONE
      },
      mode: {
        type: String,
        enum: Object.values(SWAP_MODES),
        default: SWAP_MODES.HANDOVER_TO_STAFF
      },
      requestedNote: { type: String, trim: true, default: '' },
      targetStaffId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      targetScheduleId: { type: Schema.Types.ObjectId, ref: 'WorkSchedule', default: null },
      desiredDateStr: { type: String, default: '' },
      desiredShiftType: { type: String, default: '' },
      desiredCustomStartTime: { type: String, trim: true, default: '' },
      desiredCustomEndTime: { type: String, trim: true, default: '' },
      reviewedById: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      reviewNote: { type: String, trim: true, default: '' }
    }
  },
  {
    timestamps: true,
    collection: 'work_schedules'
  }
);

workScheduleSchema.index(
  { branchId: 1, staffId: 1, dateStr: 1, shiftType: 1 },
  { unique: true }
);
workScheduleSchema.index({ branchId: 1, dateStr: 1 });

export const WorkSchedule = mongoose.model('WorkSchedule', workScheduleSchema);
