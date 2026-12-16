import mongoose from 'mongoose';
import {
  WorkSchedule,
  SHIFT_TYPES,
  SHIFT_TIME_RULES,
  ATTENDANCE_STATUS,
  SWAP_STATUS,
  SWAP_MODES
} from './workSchedule.model.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { Branch } from '../branches/branch.model.js';
import { AppError } from '../../utils/appError.js';
import { AuditLogService } from '../audit/auditLog.service.js';

function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';

export class RosterService {
  static parseTimeMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr.trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  static resolveShiftWindow(shiftType, customStartTime = '', customEndTime = '') {
    if (shiftType === SHIFT_TYPES.CUSTOM) {
      const startMinutes = this.parseTimeMinutes(customStartTime);
      const endMinutes = this.parseTimeMinutes(customEndTime);
      if (startMinutes !== null && endMinutes !== null) {
        return {
          label: `Ca Linh Động (${customStartTime} - ${customEndTime})`,
          startMinutes,
          endMinutes
        };
      }
      return { label: 'Ca Linh Động', startMinutes: 8 * 60, endMinutes: 17 * 60 };
    }
    return SHIFT_TIME_RULES[shiftType] || null;
  }

  static validateCustomShiftTimes(shiftType, startStr, endStr) {
    if (shiftType !== SHIFT_TYPES.CUSTOM) {
      return { customStartTime: '', customEndTime: '' };
    }
    const startMinutes = this.parseTimeMinutes(startStr);
    const endMinutes = this.parseTimeMinutes(endStr);
    if (startMinutes === null || endMinutes === null) {
      throw new AppError(
        'Ca linh động bắt buộc nhập giờ bắt đầu và giờ kết thúc hợp lệ (HH:mm).',
        400,
        'CUSTOM_SHIFT_TIME_REQUIRED'
      );
    }
    if (startMinutes < 6 * 60 || endMinutes > 23 * 60 + 59) {
      throw new AppError(
        'Khung giờ ca linh động chỉ cho phép trong khoảng 06:00 - 23:59.',
        400,
        'CUSTOM_SHIFT_OUT_OF_RANGE'
      );
    }
    if (endMinutes <= startMinutes) {
      throw new AppError(
        'Giờ kết thúc ca linh động phải sau giờ bắt đầu.',
        400,
        'INVALID_CUSTOM_SHIFT_RANGE'
      );
    }
    return { customStartTime: startStr.trim(), customEndTime: endStr.trim() };
  }

  static populateScheduleQuery(query) {
    return query
      .populate('staffId', 'fullName email phone role')
      .populate('swapRequest.targetStaffId', 'fullName')
      .populate({
        path: 'swapRequest.targetScheduleId',
        select: 'dateStr shiftType customStartTime customEndTime staffId',
        populate: { path: 'staffId', select: 'fullName' }
      });
  }

  static async getBranchColleagues(currentUser, query = {}) {
    const branchId =
      currentUser.role === USER_ROLES.SUPER_ADMIN && query.branchId && query.branchId !== 'ALL'
        ? query.branchId
        : currentUser.branchId;

    if (!branchId) return [];

    return User.find({
      branchId,
      role: { $in: [USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER] },
      isActive: true
    })
      .select('_id fullName role')
      .sort({ fullName: 1 })
      .lean();
  }

  static getVnNowParts() {
    const now = new Date();
    const vnStr = now.toLocaleString('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const [datePart, timePart] = vnStr.split(', ');
    const [hh, mm] = (timePart || '00:00').split(':').map(Number);
    return {
      dateStr: datePart,
      minutesOfDay: (hh || 0) * 60 + (mm || 0),
      now
    };
  }

  static async assignShift(payload, currentUser) {
    const branchId =
      currentUser.role === USER_ROLES.SUPER_ADMIN
        ? payload.branchId || currentUser.branchId
        : currentUser.branchId;

    if (!branchId) {
      throw new AppError('Không xác định được chi nhánh xếp ca.', 400, 'BRANCH_REQUIRED');
    }

    const staff = await User.findById(payload.staffId).lean();
    if (!staff) {
      throw new AppError('Không tìm thấy nhân viên.', 404, 'USER_NOT_FOUND');
    }

    if (!staff.isActive) {
      throw new AppError('Nhân viên này đã ngừng hoạt động, không thể xếp ca.', 400, 'STAFF_INACTIVE');
    }

    if (staff.branchId?.toString() !== branchId.toString()) {
      throw new AppError('Chỉ được xếp lịch cho nhân sự thuộc cùng chi nhánh.', 403, 'CROSS_BRANCH_FORBIDDEN');
    }

    const { customStartTime, customEndTime } = this.validateCustomShiftTimes(
      payload.shiftType,
      payload.customStartTime,
      payload.customEndTime
    );

    const exists = await WorkSchedule.findOne({
      branchId,
      staffId: payload.staffId,
      dateStr: payload.dateStr,
      shiftType: payload.shiftType
    }).lean();

    if (exists) {
      throw new AppError('Nhân viên này đã được xếp vào ca làm việc này trong ngày.', 409, 'SHIFT_ALREADY_ASSIGNED');
    }

    const created = await WorkSchedule.create({
      branchId,
      staffId: payload.staffId,
      dateStr: payload.dateStr,
      shiftType: payload.shiftType,
      customStartTime,
      customEndTime,
      assignedById: currentUser.id
    });

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ROSTER_ASSIGN,
      target: {
        model: 'WorkSchedule',
        entityId: created._id,
        code: `${payload.dateStr}-${payload.shiftType}`,
        name: `Xếp ca ${staff.fullName} (${payload.dateStr})`
      },
      changes: {
        after: {
          staffId: payload.staffId,
          dateStr: payload.dateStr,
          shiftType: payload.shiftType,
          customStartTime,
          customEndTime
        }
      }
    });

    return this.populateScheduleQuery(WorkSchedule.findById(created._id)).lean();
  }

  static async getWeeklyRoster(query = {}, currentUser) {
    const filter = {};
    if (currentUser.role === USER_ROLES.SUPER_ADMIN && query.branchId && query.branchId !== 'ALL') {
      filter.branchId = query.branchId;
    } else if (currentUser.branchId) {
      filter.branchId = currentUser.branchId;
    }

    if (query.startDate && query.endDate) {
      filter.dateStr = { $gte: query.startDate, $lte: query.endDate };
    }

    return this.populateScheduleQuery(WorkSchedule.find(filter))
      .sort({ dateStr: 1, shiftType: 1 })
      .lean();
  }

  static async removeShift(id, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Mã lịch ca không hợp lệ.', 400, 'INVALID_ID');
    }

    const doc = await WorkSchedule.findById(id);
    if (!doc) {
      throw new AppError('Không tìm thấy lịch ca.', 404, 'SCHEDULE_NOT_FOUND');
    }

    if (
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      doc.branchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError('Bạn không có quyền xóa ca của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    if (doc.attendanceStatus !== ATTENDANCE_STATUS.SCHEDULED) {
      throw new AppError('Chỉ có thể xóa ca chưa chấm công.', 400, 'CANNOT_DELETE_ATTENDED_SHIFT');
    }

    await doc.deleteOne();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ROSTER_REMOVE,
      target: {
        model: 'WorkSchedule',
        entityId: doc._id,
        code: `${doc.dateStr}-${doc.shiftType}`,
        name: `Xóa ca ${doc.dateStr} (${doc.shiftType})`
      }
    });

    return { deleted: true, id };
  }

  static async checkInShift(id, currentUser, meta = {}) {
    const doc = await WorkSchedule.findById(id);
    if (!doc) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SCHEDULE_NOT_FOUND');
    }

    const isOwner = doc.staffId.toString() === currentUser.id.toString();
    const isManager =
      currentUser.role === USER_ROLES.SUPER_ADMIN ||
      (currentUser.role === USER_ROLES.BRANCH_MANAGER &&
        doc.branchId.toString() === currentUser.branchId?.toString());

    if (!isOwner && !isManager) {
      throw new AppError('Bạn không thể Check-in hộ lịch ca của người khác.', 403, 'ACCESS_DENIED');
    }

    const proxyReason = typeof meta.reason === 'string' ? meta.reason.trim() : '';
    if (!isOwner && isManager && proxyReason.length < 3) {
      throw new AppError(
        'Quản lý vui lòng nhập lý do khi Check-in hộ nhân viên (tối thiểu 3 ký tự).',
        400,
        'PROXY_REASON_REQUIRED'
      );
    }

    if (doc.attendanceStatus !== ATTENDANCE_STATUS.SCHEDULED) {
      throw new AppError('Ca này đã được Check-in trước đó.', 400, 'ALREADY_CHECKED_IN');
    }

    const { dateStr: todayStr, minutesOfDay, now } = this.getVnNowParts();
    if (currentUser.role === USER_ROLES.STAFF && doc.dateStr !== todayStr) {
      throw new AppError(
        `Chỉ được chấm công cho ca làm việc trong ngày hôm nay (${todayStr}).`,
        400,
        'CHECKIN_WRONG_DATE'
      );
    }

    const branch = await Branch.findById(doc.branchId).select('location requireGpsCheckIn checkInRadiusMeters').lean();
    const latNum = meta.lat !== undefined && meta.lat !== null && meta.lat !== '' ? Number(meta.lat) : null;
    const lngNum = meta.lng !== undefined && meta.lng !== null && meta.lng !== '' ? Number(meta.lng) : null;
    let distanceMeters = null;

    if (
      Number.isFinite(latNum) &&
      Number.isFinite(lngNum) &&
      Array.isArray(branch?.location?.coordinates) &&
      branch.location.coordinates.length === 2
    ) {
      const [bLng, bLat] = branch.location.coordinates;
      distanceMeters = haversineDistanceMeters(latNum, lngNum, Number(bLat), Number(bLng));
    }

    if (branch?.requireGpsCheckIn) {
      const maxRadius = Number(branch.checkInRadiusMeters || 200);
      if (distanceMeters === null) {
        throw new AppError(
          'Chi nhánh yêu cầu bật định vị GPS để Check-in tại cửa hàng.',
          400,
          'GPS_REQUIRED_FOR_CHECKIN'
        );
      }
      if (distanceMeters > maxRadius) {
        throw new AppError(
          `Vị trí hiện tại cách chi nhánh ${distanceMeters}m (vượt quá bán kính cho phép ${maxRadius}m).`,
          400,
          'GPS_OUT_OF_RANGE'
        );
      }
    }

    const rule = this.resolveShiftWindow(doc.shiftType, doc.customStartTime, doc.customEndTime);
    const isLate =
      doc.dateStr === todayStr && rule && minutesOfDay > rule.startMinutes + 10;

    doc.actualCheckInAt = now;
    doc.attendanceStatus = isLate ? ATTENDANCE_STATUS.LATE : ATTENDANCE_STATUS.CHECKED_IN;
    doc.proxyCheckInReason = !isOwner && isManager ? proxyReason.slice(0, 300) : '';
    doc.checkInMeta = {
      lat: Number.isFinite(latNum) ? latNum : null,
      lng: Number.isFinite(lngNum) ? lngNum : null,
      distanceMeters,
      ip: String(meta.ip || '').slice(0, 100),
      userAgent: String(meta.userAgent || '').slice(0, 250)
    };
    await doc.save();

    if (!isOwner && isManager) {
      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.ROSTER_PROXY_CHECKIN,
        target: {
          model: 'WorkSchedule',
          entityId: doc._id,
          code: `${doc.dateStr}-${doc.shiftType}`,
          name: `Quản lý Check-in hộ ca ${doc.dateStr} (${doc.shiftType})`
        },
        context: {
          reason: proxyReason.slice(0, 300)
        },
        changes: {
          after: { attendanceStatus: doc.attendanceStatus, staffId: doc.staffId }
        }
      });
    }

    return this.populateScheduleQuery(WorkSchedule.findById(doc._id)).lean();
  }

  /**
   * Tự động Check-in ca lịch hôm nay khi nhân viên Mở ca bán hàng POS (nếu có ca SCHEDULED)
   */
  static async autoCheckInTodayShift(currentUser, meta = {}) {
    if (!currentUser?.id) return null;
    const { dateStr: todayStr } = this.getVnNowParts();
    const filter = {
      staffId: currentUser.id,
      dateStr: todayStr,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED
    };
    if (currentUser.branchId) {
      filter.branchId = currentUser.branchId;
    }
    const todaySchedule = await WorkSchedule.findOne(filter).sort({ shiftType: 1 });
    if (!todaySchedule) return null;
    return this.checkInShift(todaySchedule._id, currentUser, meta);
  }

  static async checkOutShift(id, currentUser, payload = {}) {
    const doc = await WorkSchedule.findById(id);
    if (!doc) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SCHEDULE_NOT_FOUND');
    }

    const isOwner = doc.staffId.toString() === currentUser.id.toString();
    const isManager =
      currentUser.role === USER_ROLES.SUPER_ADMIN ||
      (currentUser.role === USER_ROLES.BRANCH_MANAGER &&
        doc.branchId.toString() === currentUser.branchId?.toString());

    if (!isOwner && !isManager) {
      throw new AppError('Bạn không thể Check-out hộ lịch ca của người khác.', 403, 'ACCESS_DENIED');
    }

    const proxyReason = typeof payload?.reason === 'string' ? payload.reason.trim() : '';
    if (!isOwner && isManager && proxyReason.length < 3) {
      throw new AppError(
        'Quản lý vui lòng nhập lý do khi Check-out hộ nhân viên (tối thiểu 3 ký tự).',
        400,
        'PROXY_REASON_REQUIRED'
      );
    }

    if (![ATTENDANCE_STATUS.CHECKED_IN, ATTENDANCE_STATUS.LATE].includes(doc.attendanceStatus)) {
      throw new AppError('Cần Check-in trước khi Check-out kết ca.', 400, 'NOT_CHECKED_IN');
    }

    doc.actualCheckOutAt = new Date();
    doc.attendanceStatus = ATTENDANCE_STATUS.COMPLETED;
    doc.proxyCheckOutReason = !isOwner && isManager ? proxyReason.slice(0, 300) : '';
    await doc.save();

    if (!isOwner && isManager) {
      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.ROSTER_PROXY_CHECKOUT,
        target: {
          model: 'WorkSchedule',
          entityId: doc._id,
          code: `${doc.dateStr}-${doc.shiftType}`,
          name: `Quản lý Check-out hộ ca ${doc.dateStr} (${doc.shiftType})`
        },
        context: {
          reason: proxyReason.slice(0, 300)
        },
        changes: {
          after: { attendanceStatus: doc.attendanceStatus, staffId: doc.staffId }
        }
      });
    }

    return this.populateScheduleQuery(WorkSchedule.findById(doc._id)).lean();
  }

  static async markAbsent(id, payload = {}, currentUser) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Mã lịch ca không hợp lệ.', 400, 'INVALID_ID');
    }

    const doc = await WorkSchedule.findById(id);
    if (!doc) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SCHEDULE_NOT_FOUND');
    }

    if (
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      doc.branchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError('Bạn không có quyền đánh dấu vắng mặt cho chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    if (doc.attendanceStatus !== ATTENDANCE_STATUS.SCHEDULED) {
      throw new AppError('Chỉ có thể đánh dấu vắng mặt cho ca đang ở trạng thái Chưa chấm công.', 400, 'INVALID_STATUS_FOR_ABSENT');
    }

    const { dateStr: todayStr } = this.getVnNowParts();
    if (doc.dateStr > todayStr) {
      throw new AppError('Không thể đánh dấu vắng mặt cho ca làm việc trong tương lai.', 400, 'FUTURE_SHIFT_ABSENT_FORBIDDEN');
    }

    doc.attendanceStatus = ATTENDANCE_STATUS.ABSENT;
    await doc.save();

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ROSTER_MARK_ABSENT,
      target: {
        model: 'WorkSchedule',
        entityId: doc._id,
        code: `${doc.dateStr}-${doc.shiftType}`,
        name: `Đánh dấu vắng mặt ca ${doc.dateStr} (${doc.shiftType})`
      },
      context: {
        reason: payload?.reason || 'Quản lý đánh dấu vắng mặt (ABSENT)'
      },
      changes: {
        after: { attendanceStatus: ATTENDANCE_STATUS.ABSENT, staffId: doc.staffId }
      }
    });

    return this.populateScheduleQuery(WorkSchedule.findById(doc._id)).lean();
  }

  static async requestSwap(id, payload, currentUser) {
    const doc = await WorkSchedule.findById(id);
    if (!doc) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SCHEDULE_NOT_FOUND');
    }

    if (doc.staffId.toString() !== currentUser.id.toString()) {
      throw new AppError('Bạn chỉ có thể xin đổi ca của chính mình.', 403, 'ACCESS_DENIED');
    }

    if (doc.attendanceStatus !== ATTENDANCE_STATUS.SCHEDULED) {
      throw new AppError('Không thể xin đổi ca đã chấm công.', 400, 'CANNOT_SWAP_ATTENDED_SHIFT');
    }

    const { dateStr: todayStr } = this.getVnNowParts();
    if (doc.dateStr < todayStr) {
      throw new AppError('Không thể xin đổi ca làm việc trong quá khứ.', 400, 'PAST_SHIFT_SWAP_FORBIDDEN');
    }

    const mode =
      payload.mode ||
      (payload.targetScheduleId
        ? SWAP_MODES.SWAP_WITH_SHIFT
        : payload.desiredDateStr && payload.desiredShiftType
        ? SWAP_MODES.CHANGE_SLOT
        : SWAP_MODES.HANDOVER_TO_STAFF);

    let targetStaffId = payload.targetStaffId || null;
    let targetScheduleId = null;
    let desiredDateStr = '';
    let desiredShiftType = '';
    let desiredCustomStartTime = '';
    let desiredCustomEndTime = '';

    if (mode === SWAP_MODES.SWAP_WITH_SHIFT) {
      if (!payload.targetScheduleId) {
        throw new AppError('Vui lòng chọn ca của đồng nghiệp muốn đổi chéo.', 400, 'TARGET_SCHEDULE_REQUIRED');
      }
      const targetDoc = await WorkSchedule.findById(payload.targetScheduleId).lean();
      if (!targetDoc) {
        throw new AppError('Không tìm thấy ca của đồng nghiệp muốn đổi.', 404, 'TARGET_SCHEDULE_NOT_FOUND');
      }
      if (targetDoc.branchId.toString() !== doc.branchId.toString()) {
        throw new AppError('Chỉ được đổi ca với đồng nghiệp cùng chi nhánh.', 403, 'CROSS_BRANCH_FORBIDDEN');
      }
      if (targetDoc.attendanceStatus !== ATTENDANCE_STATUS.SCHEDULED) {
        throw new AppError('Ca của đồng nghiệp đã chấm công, không thể đổi chéo.', 400, 'TARGET_SHIFT_UNAVAILABLE');
      }
      if (targetDoc.staffId.toString() === doc.staffId.toString()) {
        throw new AppError('Không thể đổi chéo với chính ca của bạn.', 400, 'CANNOT_SWAP_WITH_SELF');
      }
      if (targetDoc.dateStr < todayStr) {
        throw new AppError('Không thể đổi chéo với ca trong quá khứ.', 400, 'PAST_SHIFT_SWAP_FORBIDDEN');
      }
      if (targetDoc.dateStr === doc.dateStr && targetDoc.shiftType === doc.shiftType) {
        throw new AppError('Hai ca trùng hoàn toàn khung giờ, hãy chọn ca khác.', 400, 'SAME_SLOT_SWAP');
      }
      const [conflictTarget, conflictRequester] = await Promise.all([
        WorkSchedule.findOne({
          branchId: doc.branchId,
          staffId: targetDoc.staffId,
          dateStr: doc.dateStr,
          shiftType: doc.shiftType,
          _id: { $ne: doc._id }
        }).lean(),
        WorkSchedule.findOne({
          branchId: doc.branchId,
          staffId: doc.staffId,
          dateStr: targetDoc.dateStr,
          shiftType: targetDoc.shiftType,
          _id: { $ne: targetDoc._id }
        }).lean()
      ]);
      if (conflictTarget) {
        throw new AppError('Đồng nghiệp nhận ca đã có lịch trùng khung giờ ca nguồn.', 409, 'TARGET_STAFF_CONFLICT');
      }
      if (conflictRequester) {
        throw new AppError('Bạn đã có lịch trùng khung giờ ca đích muốn đổi.', 409, 'REQUESTER_STAFF_CONFLICT');
      }
      targetScheduleId = targetDoc._id;
      targetStaffId = targetDoc.staffId;
    } else if (mode === SWAP_MODES.HANDOVER_TO_STAFF) {
      if (targetStaffId) {
        if (targetStaffId.toString() === doc.staffId.toString()) {
          throw new AppError('Không thể nhờ chính mình trực thay.', 400, 'CANNOT_SWAP_WITH_SELF');
        }
        const targetUser = await User.findById(targetStaffId).select('branchId isActive').lean();
        if (!targetUser || !targetUser.isActive) {
          throw new AppError('Không tìm thấy đồng nghiệp trực thay.', 404, 'USER_NOT_FOUND');
        }
        if (targetUser.branchId?.toString() !== doc.branchId.toString()) {
          throw new AppError('Chỉ được chọn đồng nghiệp cùng chi nhánh.', 403, 'CROSS_BRANCH_FORBIDDEN');
        }
      }
    } else if (mode === SWAP_MODES.CHANGE_SLOT) {
      if (!payload.desiredDateStr || !payload.desiredShiftType) {
        throw new AppError('Vui lòng chọn ngày và khung giờ mới muốn chuyển sang.', 400, 'DESIRED_SLOT_REQUIRED');
      }
      if (payload.desiredDateStr < todayStr) {
        throw new AppError('Không thể chuyển ca sang ngày trong quá khứ.', 400, 'PAST_SHIFT_SWAP_FORBIDDEN');
      }
      if (payload.desiredDateStr === doc.dateStr && payload.desiredShiftType === doc.shiftType && payload.desiredShiftType !== SHIFT_TYPES.CUSTOM) {
        throw new AppError('Khung giờ mới phải khác khung giờ hiện tại.', 400, 'SAME_SLOT_SWAP');
      }
      const customSlot = this.validateCustomShiftTimes(
        payload.desiredShiftType,
        payload.desiredCustomStartTime,
        payload.desiredCustomEndTime
      );
      const conflictSlot = await WorkSchedule.findOne({
        branchId: doc.branchId,
        staffId: doc.staffId,
        dateStr: payload.desiredDateStr,
        shiftType: payload.desiredShiftType,
        _id: { $ne: doc._id }
      }).lean();
      if (conflictSlot) {
        throw new AppError('Bạn đã có lịch ca ở ngày và khung giờ mới này.', 409, 'TARGET_SLOT_CONFLICT');
      }
      desiredDateStr = payload.desiredDateStr;
      desiredShiftType = payload.desiredShiftType;
      desiredCustomStartTime = customSlot.customStartTime;
      desiredCustomEndTime = customSlot.customEndTime;
      targetStaffId = null;
    }

    doc.swapRequest = {
      status: SWAP_STATUS.PENDING,
      mode,
      requestedNote: payload.requestedNote,
      targetStaffId,
      targetScheduleId,
      desiredDateStr,
      desiredShiftType,
      desiredCustomStartTime,
      desiredCustomEndTime,
      reviewedById: null,
      reviewNote: ''
    };
    await doc.save();

    return this.populateScheduleQuery(WorkSchedule.findById(doc._id)).lean();
  }

  static async reviewSwap(id, payload, currentUser) {
    const doc = await WorkSchedule.findById(id);
    if (!doc) {
      throw new AppError('Không tìm thấy ca làm việc.', 404, 'SCHEDULE_NOT_FOUND');
    }

    if (
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      doc.branchId.toString() !== currentUser.branchId?.toString()
    ) {
      throw new AppError('Bạn không có quyền duyệt đổi ca của chi nhánh khác.', 403, 'CROSS_BRANCH_ACCESS_DENIED');
    }

    if (doc.swapRequest?.status !== SWAP_STATUS.PENDING) {
      throw new AppError('Ca này không có yêu cầu đổi ca đang chờ duyệt.', 400, 'NO_PENDING_SWAP');
    }

    doc.swapRequest.status = payload.decision;
    doc.swapRequest.reviewedById = currentUser.id;
    doc.swapRequest.reviewNote = payload.reviewNote || '';

    if (payload.decision === 'APPROVED') {
      const mode =
        doc.swapRequest.mode ||
        (doc.swapRequest.targetScheduleId
          ? SWAP_MODES.SWAP_WITH_SHIFT
          : doc.swapRequest.desiredDateStr
          ? SWAP_MODES.CHANGE_SLOT
          : SWAP_MODES.HANDOVER_TO_STAFF);

      if (mode === SWAP_MODES.SWAP_WITH_SHIFT && doc.swapRequest.targetScheduleId) {
        const targetDoc = await WorkSchedule.findById(doc.swapRequest.targetScheduleId);
        if (!targetDoc || targetDoc.attendanceStatus !== ATTENDANCE_STATUS.SCHEDULED) {
          throw new AppError(
            'Ca đích của đồng nghiệp không còn khả dụng để đổi chéo.',
            400,
            'TARGET_SHIFT_UNAVAILABLE'
          );
        }

        const originalStaffId = doc.staffId;
        const targetStaffId = targetDoc.staffId;

        const [conflictTarget, conflictRequester] = await Promise.all([
          WorkSchedule.findOne({
            branchId: doc.branchId,
            staffId: targetStaffId,
            dateStr: doc.dateStr,
            shiftType: doc.shiftType,
            _id: { $ne: doc._id }
          }).lean(),
          WorkSchedule.findOne({
            branchId: doc.branchId,
            staffId: originalStaffId,
            dateStr: targetDoc.dateStr,
            shiftType: targetDoc.shiftType,
            _id: { $ne: targetDoc._id }
          }).lean()
        ]);

        if (conflictTarget) {
          throw new AppError('Đồng nghiệp nhận ca đã có lịch trùng khung giờ ca nguồn.', 409, 'TARGET_STAFF_CONFLICT');
        }
        if (conflictRequester) {
          throw new AppError('Người xin đổi đã có lịch trùng khung giờ ca đích.', 409, 'REQUESTER_STAFF_CONFLICT');
        }

        doc.staffId = targetStaffId;
        targetDoc.staffId = originalStaffId;
        await doc.save();
        await targetDoc.save();
      } else if (mode === SWAP_MODES.CHANGE_SLOT && doc.swapRequest.desiredDateStr && doc.swapRequest.desiredShiftType) {
        const conflictSlot = await WorkSchedule.findOne({
          branchId: doc.branchId,
          staffId: doc.staffId,
          dateStr: doc.swapRequest.desiredDateStr,
          shiftType: doc.swapRequest.desiredShiftType,
          _id: { $ne: doc._id }
        }).lean();

        if (conflictSlot) {
          throw new AppError('Nhân viên đã có lịch ca ở ngày và khung giờ mới này.', 409, 'TARGET_SLOT_CONFLICT');
        }

        doc.dateStr = doc.swapRequest.desiredDateStr;
        doc.shiftType = doc.swapRequest.desiredShiftType;
        doc.customStartTime = doc.swapRequest.desiredShiftType === SHIFT_TYPES.CUSTOM
          ? (doc.swapRequest.desiredCustomStartTime || '')
          : '';
        doc.customEndTime = doc.swapRequest.desiredShiftType === SHIFT_TYPES.CUSTOM
          ? (doc.swapRequest.desiredCustomEndTime || '')
          : '';
        await doc.save();
      } else if (doc.swapRequest.targetStaffId) {
        const conflict = await WorkSchedule.findOne({
          branchId: doc.branchId,
          staffId: doc.swapRequest.targetStaffId,
          dateStr: doc.dateStr,
          shiftType: doc.shiftType,
          _id: { $ne: doc._id }
        }).lean();

        if (conflict) {
          throw new AppError('Nhân viên nhận ca thay thế đã có lịch trùng khung giờ này.', 409, 'TARGET_STAFF_CONFLICT');
        }
        doc.staffId = doc.swapRequest.targetStaffId;
        await doc.save();
      } else {
        await doc.save();
      }
    } else {
      await doc.save();
    }

    AuditLogService.record({
      actor: currentUser,
      action: AUDIT_ACTIONS.ROSTER_SWAP_REVIEW,
      target: {
        model: 'WorkSchedule',
        entityId: doc._id,
        code: `${doc.dateStr}-${doc.shiftType}`,
        name: `Duyệt đổi ca (${payload.decision})`
      },
      context: {
        reason: payload.reviewNote || doc.swapRequest.requestedNote
      }
    });

    return this.populateScheduleQuery(WorkSchedule.findById(doc._id)).lean();
  }
}

export default RosterService;
