import crypto from 'crypto';
import { User, USER_ROLES } from '../users/user.model.js';
import { Session } from './session.model.js';
import { EmailVerification } from './emailVerification.model.js';
import { AppError } from '../../utils/appError.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS, AUDIT_SEVERITY } from '../audit/auditLog.model.js';
import { sendResetPasswordEmail, sendRegisterOtpEmail } from '../../utils/mailer.js';
import {
  generateAccessToken,
  generateRefreshToken,
  hashToken,
  getCookieOptions
} from '../../utils/token.js';

// Durations in milliseconds
const REFRESH_TOKEN_DURATION_CUSTOMER_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const REFRESH_TOKEN_DURATION_STAFF_MS = 8 * 60 * 60 * 1000; // 8 hours (work shift)

/**
 * Determine session duration based on user role
 */
const getSessionDuration = (role) => {
  if (role === USER_ROLES.CUSTOMER) {
    return REFRESH_TOKEN_DURATION_CUSTOMER_MS;
  }
  return REFRESH_TOKEN_DURATION_STAFF_MS;
};

const maskLoginIdentifier = (identifier = '') => {
  const value = String(identifier).trim();
  if (value.includes('@')) {
    const [name, domain] = value.split('@');
    return `${name.slice(0, 1)}***@${domain || ''}`;
  }
  return value.length > 4 ? `***${value.slice(-4)}` : '***';
};

const recordLoginFailure = async ({ user, identifier, ipAddress, deviceInfo, reason }) => {
  await AuditLogService.record({
    actor: { fullName: 'Đăng nhập chưa xác thực', role: 'UNKNOWN' },
    action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
    severity: AUDIT_SEVERITY.WARNING,
    status: 'FAILURE',
    target: {
      model: 'User',
      entityId: user?._id || null,
      code: user?.employeeCode || '',
      name: user?.fullName || 'Tài khoản không xác định'
    },
    context: {
      ipAddress: ipAddress || '',
      userAgent: deviceInfo || '',
      reason,
      notes: `Tài khoản thử đăng nhập: ${maskLoginIdentifier(identifier)}`
    }
  });
};

export class AuthService {
  /**
   * Bước 1 Đăng ký OTP: Kiểm tra trùng tài khoản, sinh OTP 6 số (5 phút) và gửi qua Email
   */
  static async sendRegisterOtp({ fullName, email, phone }) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    const existingUser = await User.findOne({
      $or: [{ email: cleanEmail }, { phone: cleanPhone }]
    }).lean();

    if (existingUser) {
      if (existingUser.email.toLowerCase() === cleanEmail) {
        throw new AppError('Email này đã được sử dụng. Vui lòng chọn email khác.', 400, 'USER_EXISTS');
      }
      throw new AppError('Số điện thoại này đã được sử dụng. Vui lòng chọn số khác.', 400, 'USER_EXISTS');
    }

    const existingOtp = await EmailVerification.findOne({ email: cleanEmail });
    if (
      existingOtp &&
      process.env.NODE_ENV !== 'test' &&
      Date.now() - new Date(existingOtp.lastSentAt).getTime() < 30 * 1000
    ) {
      throw new AppError('Vui lòng chờ 30 giây trước khi yêu cầu gửi lại mã OTP.', 429, 'OTP_COOLDOWN');
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashToken(otp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await EmailVerification.findOneAndUpdate(
      { email: cleanEmail },
      {
        $set: {
          otpHash,
          attempts: 0,
          lastSentAt: new Date(),
          expiresAt
        }
      },
      { upsert: true, new: true }
    );

    if (process.env.NODE_ENV !== 'test') {
      console.info(`[TechOne Auth] Register OTP for ${cleanEmail}: ${otp}`);
    }

    await sendRegisterOtpEmail({ to: cleanEmail, fullName, otp });

    return {
      message: 'Mã xác thực OTP 6 chữ số đã được gửi tới Email của bạn.',
      expiresInSeconds: 300
    };
  }

  /**
   * Bước 2 Đăng ký OTP: Xác minh OTP 6 số và tạo tài khoản CUSTOMER
   */
  static async verifyRegisterOtp({ fullName, email, phone, password, otp }, meta) {
    const cleanEmail = email.trim().toLowerCase();
    const record = await EmailVerification.findOne({ email: cleanEmail });

    if (!record || new Date() > record.expiresAt) {
      throw new AppError(
        'Mã OTP không tồn tại hoặc đã hết hạn (hiệu lực 5 phút). Vui lòng gửi lại mã mới.',
        400,
        'OTP_EXPIRED'
      );
    }

    if (record.attempts >= 5) {
      throw new AppError(
        'Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu gửi lại mã OTP mới.',
        429,
        'OTP_MAX_ATTEMPTS'
      );
    }

    if (hashToken(otp.trim()) !== record.otpHash) {
      record.attempts += 1;
      await record.save();
      throw new AppError(
        `Mã OTP không chính xác (còn ${Math.max(0, 5 - record.attempts)} lần thử).`,
        400,
        'INVALID_OTP'
      );
    }

    await EmailVerification.deleteOne({ _id: record._id });
    return AuthService.register({ fullName, email: cleanEmail, phone, password }, meta);
  }

  /**
   * Register a new B2C Customer account
   */
  static async register({ fullName, email, phone, password }, { deviceInfo, ipAddress }) {
    // Check for existing email or phone
    const existingUser = await User.findOne({
      $or: [{ email: email.toLowerCase() }, { phone }]
    });

    if (existingUser) {
      if (existingUser.email.toLowerCase() === email.toLowerCase()) {
        throw new AppError('Email này đã được sử dụng. Vui lòng chọn email khác.', 400, 'USER_EXISTS');
      }
      throw new AppError('Số điện thoại này đã được sử dụng. Vui lòng chọn số khác.', 400, 'USER_EXISTS');
    }

    // Role is strictly hardcoded to CUSTOMER
    const newUser = await User.create({
      fullName,
      email: email.toLowerCase(),
      phone,
      passwordHash: password, // Will be hashed by pre-save hook
      role: USER_ROLES.CUSTOMER,
      branchId: null,
      isActive: true
    });

    // Create session
    const rawRefreshToken = generateRefreshToken();
    const refreshTokenHash = hashToken(rawRefreshToken);
    const durationMs = getSessionDuration(newUser.role);
    const expiresAt = new Date(Date.now() + durationMs);

    await Session.create({
      userId: newUser._id,
      refreshTokenHash,
      deviceInfo: deviceInfo || 'Unknown Device',
      ipAddress: ipAddress || '',
      expiresAt
    });

    const accessToken = generateAccessToken({
      id: newUser._id.toString(),
      role: newUser.role,
      branchId: null
    });

    return {
      user: {
        id: newUser._id,
        fullName: newUser.fullName,
        email: newUser.email,
        phone: newUser.phone,
        role: newUser.role
      },
      accessToken,
      refreshToken: rawRefreshToken,
      cookieOptions: getCookieOptions(durationMs)
    };
  }

  /**
   * Authenticate user with identifier (email or phone) and password
   */
  static async login({ identifier, password }, { deviceInfo, ipAddress }) {
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);

    const query = isEmail
      ? { email: identifier.toLowerCase().trim() }
      : { phone: identifier.trim() };

    const user = await User.findOne(query).select('+passwordHash +isActive');

    if (!user) {
      await recordLoginFailure({ identifier, ipAddress, deviceInfo, reason: 'Không tìm thấy tài khoản.' });
      throw new AppError('Tài khoản hoặc mật khẩu không chính xác.', 401, 'INVALID_CREDENTIALS');
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      await recordLoginFailure({ user, identifier, ipAddress, deviceInfo, reason: 'Mật khẩu không chính xác.' });
      throw new AppError('Tài khoản hoặc mật khẩu không chính xác.', 401, 'INVALID_CREDENTIALS');
    }

    if (!user.isActive) {
      await recordLoginFailure({ user, identifier, ipAddress, deviceInfo, reason: 'Tài khoản đã bị khóa hoặc ngừng hoạt động.' });
      throw new AppError('Tài khoản của bạn đã bị khóa hoặc ngừng hoạt động.', 403, 'ACCOUNT_LOCKED');
    }

    if ((user.role === USER_ROLES.BRANCH_MANAGER || user.role === USER_ROLES.STAFF) && !user.branchId) {
      await recordLoginFailure({ user, identifier, ipAddress, deviceInfo, reason: 'Tài khoản nhân sự chưa được gán chi nhánh.' });
      throw new AppError(
        'Tài khoản nhân sự chưa được gán chi nhánh công tác. Vui lòng liên hệ Quản lý cấp cao.',
        403,
        'BRANCH_NOT_ASSIGNED'
      );
    }

    // Role-differentiated session duration: B2C (14 days) vs POS Staff / Admin (8 hours)
    const durationMs = getSessionDuration(user.role);
    const rawRefreshToken = generateRefreshToken();
    const refreshTokenHash = hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + durationMs);

    await Session.create({
      userId: user._id,
      refreshTokenHash,
      deviceInfo: deviceInfo || 'Unknown Device',
      ipAddress: ipAddress || '',
      expiresAt
    });

    if (user.role !== USER_ROLES.CUSTOMER) {
      await AuditLogService.record({
        actor: {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          branchId: user.branchId || null
        },
        action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
        severity: AUDIT_SEVERITY.INFO,
        target: { model: 'User', entityId: user._id, code: user.employeeCode || '', name: user.fullName },
        context: { ipAddress: ipAddress || '', userAgent: deviceInfo || '', notes: 'Đăng nhập nhân sự thành công.' }
      });
    }

    const accessToken = generateAccessToken({
      id: user._id.toString(),
      role: user.role,
      branchId: user.branchId ? user.branchId.toString() : null
    });

    return {
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        branchId: user.branchId || null
      },
      accessToken,
      refreshToken: rawRefreshToken,
      cookieOptions: getCookieOptions(durationMs)
    };
  }

  /**
   * Refresh Access Token using Refresh Token from cookie or body
   */
  static async refreshToken(rawRefreshToken, { deviceInfo, ipAddress }) {
    if (!rawRefreshToken) {
      throw new AppError('Refresh token là bắt buộc.', 401, 'REFRESH_TOKEN_REQUIRED');
    }

    const hashedToken = hashToken(rawRefreshToken);
    const session = await Session.findOne({ refreshTokenHash: hashedToken });

    if (!session) {
      throw new AppError('Phiên đăng nhập không hợp lệ hoặc đã bị hủy.', 401, 'INVALID_SESSION');
    }

    if (new Date() > session.expiresAt) {
      await Session.findByIdAndDelete(session._id);
      throw new AppError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 401, 'SESSION_EXPIRED');
    }

    const user = await User.findById(session.userId);
    if (!user || !user.isActive) {
      await Session.findByIdAndDelete(session._id);
      throw new AppError('Tài khoản người dùng không tồn tại hoặc đã bị khóa.', 401, 'UNAUTHORIZED');
    }

    // Token Rotation for security
    const newRawRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashToken(newRawRefreshToken);
    const durationMs = getSessionDuration(user.role);
    const newExpiresAt = new Date(Date.now() + durationMs);

    session.refreshTokenHash = newRefreshTokenHash;
    session.expiresAt = newExpiresAt;
    if (deviceInfo) session.deviceInfo = deviceInfo;
    if (ipAddress) session.ipAddress = ipAddress;
    await session.save();

    const newAccessToken = generateAccessToken({
      id: user._id.toString(),
      role: user.role,
      branchId: user.branchId ? user.branchId.toString() : null
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRawRefreshToken,
      cookieOptions: getCookieOptions(durationMs)
    };
  }

  /**
   * Logout single session
   */
  static async logout(rawRefreshToken) {
    if (rawRefreshToken) {
      const hashedToken = hashToken(rawRefreshToken);
      await Session.findOneAndDelete({ refreshTokenHash: hashedToken });
    }
  }

  /**
   * Logout all sessions of a user (Global Revocation)
   */
  static async logoutAll(userId) {
    await Session.deleteMany({ userId });
  }

  /**
   * Get current user profile
   */
  static async getMe(userId) {
    const user = await User.findById(userId)
      .populate('branchId', 'branchCode name address phone')
      .lean();

    if (!user) {
      throw new AppError('Không tìm thấy thông tin người dùng.', 404, 'USER_NOT_FOUND');
    }

    return user;
  }

  /**
   * Request password reset token
   */
  static async forgotPassword({ identifier }) {
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
    const query = isEmail
      ? { email: identifier.trim().toLowerCase() }
      : { phone: identifier.trim() };

    const user = await User.findOne(query);
    if (!user) {
      return {
        message: 'Nếu thông tin tài khoản tồn tại trong hệ thống, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu.'
      };
    }

    if (!user.isActive) {
      throw new AppError('Tài khoản đã bị tạm khóa. Vui lòng liên hệ quản trị viên.', 403, 'ACCOUNT_LOCKED');
    }

    const resetToken = generateRefreshToken();
    user.passwordResetToken = hashToken(resetToken);
    user.passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save({ validateBeforeSave: false });
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[TechOne Auth] Reset Password Token for ${identifier}: /reset-password?token=${resetToken}`);
    }

    if (user.email) {
      sendResetPasswordEmail({
        to: user.email,
        fullName: user.fullName,
        resetToken
      }).catch(() => {});
    }

    return {
      message: 'Yêu cầu khôi phục mật khẩu đã được xử lý thành công.',
      resetToken
    };
  }

  /**
   * Reset password using token
   */
  static async resetPassword({ token, newPassword }) {
    const hashedToken = hashToken(token);
    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() }
    }).select('+passwordHash');

    if (!user) {
      throw new AppError(
        'Mã xác thực không hợp lệ hoặc đã hết hạn (chỉ có hiệu lực trong 15 phút).',
        400,
        'INVALID_OR_EXPIRED_TOKEN'
      );
    }

    user.passwordHash = newPassword;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    await Session.deleteMany({ userId: user._id });

    return {
      message: 'Đặt lại mật khẩu mới thành công. Vui lòng đăng nhập lại.'
    };
  }
}
