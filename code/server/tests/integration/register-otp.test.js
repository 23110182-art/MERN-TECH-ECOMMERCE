import request from 'supertest';
import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { EmailVerification } from '../../src/modules/auth/emailVerification.model.js';
import { User } from '../../src/modules/users/user.model.js';
import { hashToken } from '../../src/utils/token.js';

setupTestDB();

describe('Register with Email OTP Verification', () => {
  const samplePayload = {
    fullName: 'Nguyễn Văn OTP',
    email: 'otp.customer@gmail.com',
    phone: '0909123777',
    password: 'Password123'
  };

  test('send-otp -> sai OTP bị chặn 400 -> đúng OTP tạo User CUSTOMER và đăng nhập luôn (201)', async () => {
    // 1. Gửi OTP thành công
    const sendRes = await request(app)
      .post('/api/v1/auth/register/send-otp')
      .send(samplePayload);

    expect(sendRes.status).toBe(200);
    expect(sendRes.body.success).toBe(true);
    expect(sendRes.body.data.expiresInSeconds).toBe(300);

    const record = await EmailVerification.findOne({ email: samplePayload.email });
    expect(record).toBeTruthy();

    // 2. Nhập sai OTP -> 400 INVALID_OTP & tăng attempts
    const badRes = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ ...samplePayload, otp: '000000' });

    expect(badRes.status).toBe(400);
    expect(badRes.body.errorCode).toBe('INVALID_OTP');

    // 3. Thay OTP biết trước để verify thành công
    const knownOtp = '654321';
    await EmailVerification.updateOne(
      { email: samplePayload.email },
      { $set: { otpHash: hashToken(knownOtp), attempts: 0 } }
    );

    const verifyRes = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({ ...samplePayload, otp: knownOtp });

    expect(verifyRes.status).toBe(201);
    expect(verifyRes.body.data.user.email).toBe(samplePayload.email);
    expect(verifyRes.body.data.user.role).toBe('CUSTOMER');
    expect(verifyRes.body.data.accessToken).toBeTruthy();

    // Bản ghi OTP tạm đã được dọn sạch
    const cleaned = await EmailVerification.findOne({ email: samplePayload.email });
    expect(cleaned).toBeNull();

    // 4. Gửi lại OTP bằng email đã đăng ký -> bị chặn 400 USER_EXISTS
    const dupRes = await request(app)
      .post('/api/v1/auth/register/send-otp')
      .send({ ...samplePayload, phone: '0909123888' });
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.errorCode).toBe('USER_EXISTS');

    const createdUser = await User.findOne({ email: samplePayload.email }).lean();
    expect(createdUser).toBeTruthy();
  });

  test('Chặn verify khi OTP hết hạn (400 OTP_EXPIRED) và khi sai quá 5 lần (429 OTP_MAX_ATTEMPTS)', async () => {
    await EmailVerification.create({
      email: 'expired.otp@gmail.com',
      otpHash: hashToken('111111'),
      attempts: 0,
      expiresAt: new Date(Date.now() - 60 * 1000)
    });

    const expRes = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({
        fullName: 'Expired User',
        email: 'expired.otp@gmail.com',
        phone: '0909555666',
        password: 'Password123',
        otp: '111111'
      });

    expect(expRes.status).toBe(400);
    expect(expRes.body.errorCode).toBe('OTP_EXPIRED');

    await EmailVerification.create({
      email: 'locked.otp@gmail.com',
      otpHash: hashToken('222222'),
      attempts: 5,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000)
    });

    const lockRes = await request(app)
      .post('/api/v1/auth/register/verify-otp')
      .send({
        fullName: 'Locked User',
        email: 'locked.otp@gmail.com',
        phone: '0909555777',
        password: 'Password123',
        otp: '222222'
      });

    expect(lockRes.status).toBe(429);
    expect(lockRes.body.errorCode).toBe('OTP_MAX_ATTEMPTS');
  });
});
