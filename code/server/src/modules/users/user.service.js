import { User, USER_ROLES } from './user.model.js';
import { Branch } from '../branches/branch.model.js';
import { Session } from '../auth/session.model.js';
import { PosShift, SHIFT_STATUS } from '../shifts/posShift.model.js';
import { WorkSchedule } from '../roster/workSchedule.model.js';
import { AppError } from '../../utils/appError.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { DeliveryService } from '../delivery/delivery.service.js';

const BRANCH_POPULATE_FIELDS = 'name branchCode address phone isHeadquarter';
const BRANCH_MANAGED_ROLES = [USER_ROLES.STAFF, USER_ROLES.SHIPPER];

export class UserService {
  /**
   * Guard DRY: Đảm bảo BRANCH_MANAGER chỉ thao tác được lên STAFF/SHIPPER thuộc đúng chi nhánh mình
   */
  static assertManagerStaffScope(targetUser, currentUser) {
    if (!currentUser || currentUser.role !== USER_ROLES.BRANCH_MANAGER) {
      return;
    }

    if (!BRANCH_MANAGED_ROLES.includes(targetUser.role)) {
      throw new AppError(
        'Quản lý chi nhánh chỉ được phép quản lý tài khoản nhân viên (STAFF) và giao hàng (SHIPPER)',
        403,
        'FORBIDDEN'
      );
    }

    const managerBranchId =
      currentUser.branchId?._id?.toString() || currentUser.branchId?.toString();
    const targetBranchId =
      targetUser.branchId?._id?.toString() || targetUser.branchId?.toString();

    if (!managerBranchId || targetBranchId !== managerBranchId) {
      throw new AppError(
        'Bạn chỉ có quyền thao tác trên nhân sự thuộc chi nhánh của mình',
        403,
        'CROSS_BRANCH_FORBIDDEN'
      );
    }
  }
  static async getUsers(query = {}, currentUser = null) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const filter = {};

    if (currentUser?.role === USER_ROLES.BRANCH_MANAGER) {
      const managerBranchId =
        currentUser.branchId?._id?.toString() || currentUser.branchId?.toString();
      if (!managerBranchId) {
        throw new AppError('Tài khoản quản lý chưa được gán chi nhánh.', 403, 'BRANCH_REQUIRED');
      }
      filter.branchId = managerBranchId;
      if (query.role && [USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER].includes(query.role)) {
        filter.role = query.role;
      } else {
        filter.role = { $in: [USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER] };
      }
    } else {
      if (query.role) {
        filter.role = query.role;
      }

      if (query.branchId) {
        filter.branchId = query.branchId;
      }
    }

    if (query.isActive !== undefined) {
      filter.isActive = query.isActive === 'true' || query.isActive === true;
    }

    if (query.search) {
      const searchRegex = new RegExp(query.search.trim(), 'i');
      filter.$or = [
        { fullName: searchRegex },
        { email: searchRegex },
        { phone: searchRegex }
      ];
    }

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .populate('branchId', BRANCH_POPULATE_FIELDS)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const totalPages = Math.ceil(total / limit) || (total === 0 ? 0 : 1);

    return {
      users,
      total,
      page,
      totalPages,
      limit
    };
  }

  static async getUserById(id) {
    const user = await User.findById(id)
      .populate('branchId', BRANCH_POPULATE_FIELDS)
      .lean();

    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    return user;
  }

  static async createUser(payload, currentUser) {
    const { fullName, email, phone, password, role, branchId, isActive } = payload;

    // 0. Kiểm tra quyền của người thực hiện
    if (currentUser && currentUser.role === USER_ROLES.BRANCH_MANAGER) {
      if (!BRANCH_MANAGED_ROLES.includes(role)) {
        throw new AppError(
          'Quản lý chi nhánh chỉ được phép khởi tạo tài khoản nhân viên (STAFF) hoặc giao hàng (SHIPPER)',
          403,
          'FORBIDDEN'
        );
      }
      const managerBranchId =
        currentUser.branchId?._id?.toString() || currentUser.branchId?.toString();
      if (branchId && branchId.toString() !== managerBranchId) {
        throw new AppError(
          'Bạn chỉ có quyền tạo nhân viên cho chính chi nhánh của mình',
          403,
          'CROSS_BRANCH_FORBIDDEN'
        );
      }
    }

    // 1. Kiểm tra trùng lặp email và số điện thoại
    const existingEmail = await User.findOne({ email: email.toLowerCase() });
    if (existingEmail) {
      throw new AppError(
        'Địa chỉ email đã được đăng ký bởi tài khoản khác',
        409,
        'EMAIL_ALREADY_EXISTS'
      );
    }

    const existingPhone = await User.findOne({ phone });
    if (existingPhone) {
      throw new AppError(
        'Số điện thoại đã được đăng ký bởi tài khoản khác',
        409,
        'PHONE_ALREADY_EXISTS'
      );
    }

    // 2. Kiểm tra ràng buộc chi nhánh nếu là nhân sự
    if ([USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER, USER_ROLES.SHIPPER].includes(role)) {
      if (!branchId) {
        throw new AppError(
          'Chi nhánh là bắt buộc đối với nhân sự chi nhánh',
          400,
          'BRANCH_REQUIRED'
        );
      }

      const branch = await Branch.findById(branchId);
      if (!branch) {
        throw new AppError('Chi nhánh được chỉ định không tồn tại', 404, 'BRANCH_NOT_FOUND');
      }
    }

    // 3. Khởi tạo User (passwordHash sẽ được pre-save hook mã hóa tự động)
    const newUser = new User({
      fullName,
      email: email.toLowerCase(),
      phone,
      passwordHash: password,
      role: role || USER_ROLES.CUSTOMER,
      branchId:
        role === USER_ROLES.SUPER_ADMIN || role === USER_ROLES.CUSTOMER
          ? null
          : branchId || null,
      isActive: isActive !== undefined ? isActive : true
    });

    await newUser.save();

    const createdUser = await User.findById(newUser._id)
      .populate('branchId', BRANCH_POPULATE_FIELDS)
      .lean();

    return createdUser;
  }

  static async updateUser(id, payload, currentUser = null) {
    const user = await User.findById(id);
    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    this.assertManagerStaffScope(user, currentUser);

    const isSelf = currentUser && String(user._id) === String(currentUser.id || currentUser._id);
    if (isSelf) {
      if (payload.role && payload.role !== user.role) {
        throw new AppError(
          'Không thể tự thay đổi vai trò của chính tài khoản đang đăng nhập.',
          400,
          'SELF_ROLE_CHANGE_FORBIDDEN'
        );
      }
      if (payload.isActive === false) {
        throw new AppError(
          'Không thể tự khóa chính tài khoản đang đăng nhập.',
          400,
          'SELF_LOCKOUT_FORBIDDEN'
        );
      }
    }

    if (currentUser?.role === USER_ROLES.BRANCH_MANAGER) {
      if (payload.role && !BRANCH_MANAGED_ROLES.includes(payload.role)) {
        throw new AppError(
          'Quản lý chi nhánh chỉ được phân vai trò STAFF hoặc SHIPPER',
          403,
          'FORBIDDEN'
        );
      }
      const managerBranchId =
        currentUser.branchId?._id?.toString() || currentUser.branchId?.toString();
      if (payload.branchId && payload.branchId.toString() !== managerBranchId) {
        throw new AppError(
          'Không thể chuyển nhân viên sang chi nhánh khác',
          403,
          'CROSS_BRANCH_FORBIDDEN'
        );
      }
    }

    // Bảo vệ vận đơn & COD khi khóa, đổi vai trò hoặc chuyển chi nhánh Shipper
    if (user.role === USER_ROLES.SHIPPER) {
      const deactivating = payload.isActive === false;
      const leavingShipperRole = payload.role && payload.role !== USER_ROLES.SHIPPER;
      const changingBranch =
        payload.branchId !== undefined &&
        String(payload.branchId || '') !== String(user.branchId || '');
      if (
        (deactivating || leavingShipperRole || changingBranch) &&
        (await DeliveryService.hasBlockingWorkForShipper(user._id))
      ) {
        throw new AppError(
          'Shipper đang có vận đơn chưa hoàn tất hoặc tiền COD chưa nộp. Hãy thu hồi/điều phối lại và đối soát COD trước khi thay đổi tài khoản.',
          409,
          'SHIPPER_HAS_ACTIVE_DELIVERIES'
        );
      }
    }

    // 1. Kiểm tra trùng lặp email / phone nếu có cập nhật
    if (payload.email && payload.email.toLowerCase() !== user.email) {
      const existingEmail = await User.findOne({
        email: payload.email.toLowerCase(),
        _id: { $ne: id }
      });
      if (existingEmail) {
        throw new AppError(
          'Địa chỉ email đã được sử dụng bởi tài khoản khác',
          409,
          'EMAIL_ALREADY_EXISTS'
        );
      }
      user.email = payload.email.toLowerCase();
    }

    if (payload.phone && payload.phone !== user.phone) {
      const existingPhone = await User.findOne({ phone: payload.phone, _id: { $ne: id } });
      if (existingPhone) {
        throw new AppError(
          'Số điện thoại đã được sử dụng bởi tài khoản khác',
          409,
          'PHONE_ALREADY_EXISTS'
        );
      }
      user.phone = payload.phone;
    }

    if (payload.fullName) {
      user.fullName = payload.fullName;
    }

    if (payload.monthlyKpiTarget !== undefined) {
      user.monthlyKpiTarget = Math.max(0, Number(payload.monthlyKpiTarget) || 0);
    }

    if (payload.commissionRate !== undefined) {
      user.commissionRate = Math.min(100, Math.max(0, Number(payload.commissionRate) || 0));
    }

    const oldRole = user.role;
    const oldBranchId = user.branchId ? user.branchId.toString() : null;
    if (payload.role) {
      user.role = payload.role;
      if (payload.role === USER_ROLES.SUPER_ADMIN || payload.role === USER_ROLES.CUSTOMER) {
        user.branchId = null;
      }
    }

    if (payload.branchId !== undefined) {
      if (payload.branchId) {
        const branch = await Branch.findById(payload.branchId);
        if (!branch) {
          throw new AppError('Chi nhánh chỉ định không tồn tại', 404, 'BRANCH_NOT_FOUND');
        }
        user.branchId = payload.branchId;
      } else {
        user.branchId = null;
      }
    }

    const nextBranchId = user.branchId ? user.branchId.toString() : null;
    const isBranchChanged = oldBranchId !== nextBranchId;
    if (isBranchChanged && oldBranchId) {
      const hasOpenShift = await PosShift.exists({
        cashierId: user._id,
        status: SHIFT_STATUS.OPEN
      });
      if (hasOpenShift) {
        throw new AppError(
          'Nhân sự đang giữ ca POS chưa chốt ở chi nhánh cũ. Vui lòng chốt ca trước khi điều chuyển chi nhánh.',
          400,
          'OPEN_SHIFT_TRANSFER_BLOCKED'
        );
      }
    }

    // Kiểm tra ràng buộc chi nhánh nếu role là nhân sự
    if (
      [USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER, USER_ROLES.SHIPPER].includes(user.role) &&
      !user.branchId
    ) {
      throw new AppError(
        'Chi nhánh là bắt buộc đối với nhân sự chi nhánh. Vui lòng chọn chi nhánh công tác trước.',
        400,
        'BRANCH_REQUIRED'
      );
    }

    if (payload.isActive !== undefined) {
      user.isActive = payload.isActive;
    }

    if (payload.password) {
      user.passwordHash = payload.password;
    }

    await user.save();

    if (isBranchChanged && oldBranchId) {
      const vnToday = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      await WorkSchedule.updateMany(
        {
          staffId: user._id,
          branchId: oldBranchId,
          status: 'SCHEDULED',
          date: { $gte: vnToday }
        },
        {
          $set: {
            status: 'CANCELLED',
            note: 'Tự động hủy do điều chuyển chi nhánh công tác'
          }
        }
      );

      AuditLogService.record({
        actor: currentUser,
        action: AUDIT_ACTIONS.USER_ROLE_CHANGE,
        target: {
          model: 'User',
          entityId: user._id,
          code: user.email,
          name: user.fullName
        },
        changes: {
          before: { branchId: oldBranchId },
          after: { branchId: nextBranchId },
          diff: { branchId: { before: oldBranchId, after: nextBranchId } }
        },
        context: {
          notes: `Điều chuyển chi nhánh công tác từ ${oldBranchId} sang ${nextBranchId || 'HQ'}`
        }
      });
    }

    if (payload.role && payload.role !== oldRole) {
      await AuditLogService.record({
        actor: currentUser || undefined,
        action: AUDIT_ACTIONS.USER_ROLE_CHANGE,
        target: {
          model: 'User',
          entityId: user._id,
          code: user.email,
          name: user.fullName
        },
        changes: {
          before: { role: oldRole },
          after: { role: user.role },
          diff: { role: { before: oldRole, after: user.role } }
        },
        context: {
          notes: `Thay đổi vai trò nhân sự từ ${oldRole} sang ${user.role}`
        }
      });
    }

    if (payload.isActive === false) {
      await Session.deleteMany({ userId: user._id });
    }

    const updatedUser = await User.findById(id)
      .populate('branchId', BRANCH_POPULATE_FIELDS)
      .lean();

    return updatedUser;
  }

  static async toggleUserStatus(id, isActive, currentUser = null) {
    const user = await User.findById(id);
    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    this.assertManagerStaffScope(user, currentUser);

    const isSelf = currentUser && String(user._id) === String(currentUser.id || currentUser._id);
    if (isSelf && isActive === false) {
      throw new AppError(
        'Không thể tự khóa chính tài khoản đang đăng nhập.',
        400,
        'SELF_LOCKOUT_FORBIDDEN'
      );
    }

    if (
      isActive === false &&
      user.role === USER_ROLES.SHIPPER &&
      (await DeliveryService.hasBlockingWorkForShipper(user._id))
    ) {
      throw new AppError(
        'Shipper đang có vận đơn chưa hoàn tất hoặc tiền COD chưa nộp. Hãy thu hồi/điều phối lại và đối soát COD trước khi khóa tài khoản.',
        409,
        'SHIPPER_HAS_ACTIVE_DELIVERIES'
      );
    }

    user.isActive = isActive;
    await user.save();

    // UC-AD06 bước 5.2: Nếu khóa tài khoản, thu hồi lập tức các phiên đăng nhập hiện hành
    if (isActive === false) {
      await Session.deleteMany({ userId: user._id });
    }

    await AuditLogService.record({
      actor: currentUser || undefined,
      action: AUDIT_ACTIONS.USER_STATUS_TOGGLE,
      target: {
        model: 'User',
        entityId: user._id,
        code: user.email,
        name: user.fullName
      },
      changes: {
        before: { isActive: !isActive },
        after: { isActive },
        diff: { isActive }
      },
      context: {
        notes: isActive ? 'Mở khóa tài khoản người dùng' : 'Khóa tài khoản và thu hồi các phiên đăng nhập'
      }
    });

    return {
      _id: user._id,
      fullName: user.fullName,
      email: user.email,
      isActive: user.isActive
    };
  }

  static async deleteUser(id) {
    const user = await User.findById(id);
    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    if (
      user.role === USER_ROLES.SHIPPER &&
      (await DeliveryService.hasBlockingWorkForShipper(user._id))
    ) {
      throw new AppError(
        'Shipper đang có vận đơn chưa hoàn tất hoặc tiền COD chưa nộp. Không thể vô hiệu hóa tài khoản lúc này.',
        409,
        'SHIPPER_HAS_ACTIVE_DELIVERIES'
      );
    }

    user.isActive = false;
    await user.save();
    await Session.deleteMany({ userId: user._id });

    return { success: true, message: 'Đã vô hiệu hóa tài khoản người dùng thành công' };
  }

  static async getMyProfile(userId) {
    const user = await User.findById(userId)
      .populate('branchId', BRANCH_POPULATE_FIELDS)
      .lean();

    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    return user;
  }

  static async updateMyProfile(userId, payload) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    if (payload.fullName) user.fullName = payload.fullName.trim();
    if (payload.phone && payload.phone !== user.phone) {
      const existingPhone = await User.findOne({ phone: payload.phone, _id: { $ne: userId } });
      if (existingPhone) {
        throw new AppError('Số điện thoại đã được đăng ký bởi tài khoản khác', 409, 'PHONE_ALREADY_EXISTS');
      }
      user.phone = payload.phone;
    }
    if (payload.address !== undefined) {
      user.address = payload.address.trim();
    }
    if (Array.isArray(payload.addresses)) {
      user.addresses = payload.addresses;
      const def = payload.addresses.find((a) => a.isDefault);
      if (def) {
        user.address = def.address;
      }
    }

    await user.save();

    const updated = await User.findById(userId)
      .populate('branchId', BRANCH_POPULATE_FIELDS)
      .lean();

    return updated;
  }

  static async changeMyPassword(userId, { currentPassword, newPassword }) {
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) {
      throw new AppError('Không tìm thấy tài khoản người dùng', 404, 'USER_NOT_FOUND');
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      throw new AppError('Mật khẩu hiện tại không chính xác', 400, 'INVALID_PASSWORD');
    }

    user.passwordHash = newPassword;
    await user.save();

    return { success: true, message: 'Đổi mật khẩu thành công' };
  }
}
