import request from 'supertest';

import app from '../../src/app.js';
import { setupTestDB } from '../setup.js';
import { User, USER_ROLES } from '../../src/modules/users/user.model.js';
import { Branch } from '../../src/modules/branches/branch.model.js';
import {
  WorkSchedule,
  SHIFT_TYPES,
  ATTENDANCE_STATUS,
  SWAP_STATUS,
  SWAP_MODES
} from '../../src/modules/roster/workSchedule.model.js';

setupTestDB();

describe('Branch Manager Wave 5: Lite Shift Roster & Attendance (UC-BM-09)', () => {
  let branchA;
  let branchB;
  let staffA1;
  let staffA2;
  let staffB1;
  let managerAToken;
  let staffA1Token;
  let staffA2Token;

  beforeEach(async () => {
    branchA = await Branch.create({
      branchCode: 'BR-W5-A',
      name: 'Showroom Q1 Roster',
      address: '123 Lê Lợi',
      phone: '0901111111',
      location: { type: 'Point', coordinates: [106.7, 10.77] },
      isActive: true
    });

    branchB = await Branch.create({
      branchCode: 'BR-W5-B',
      name: 'Showroom Q7 Roster',
      address: '456 Nguyễn Thị Thập',
      phone: '0902222222',
      location: { type: 'Point', coordinates: [106.72, 10.73] },
      isActive: true
    });

    await User.create({
      fullName: 'Manager Q1 W5',
      email: 'mgr.w5@techstore.com',
      phone: '0909700001',
      passwordHash: 'Pass@123',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchA._id,
      isActive: true
    });
    managerAToken = (
      await request(app).post('/api/v1/auth/login').send({
        identifier: 'mgr.w5@techstore.com',
        password: 'Pass@123'
      })
    ).body.data.accessToken;

    staffA1 = await User.create({
      fullName: 'Thu Ngân A1',
      email: 'staff.a1.w5@techstore.com',
      phone: '0909700002',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchA._id,
      isActive: true
    });
    staffA1Token = (
      await request(app).post('/api/v1/auth/login').send({
        identifier: 'staff.a1.w5@techstore.com',
        password: 'Pass@123'
      })
    ).body.data.accessToken;

    staffA2 = await User.create({
      fullName: 'Thu Ngân A2',
      email: 'staff.a2.w5@techstore.com',
      phone: '0909700003',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchA._id,
      isActive: true
    });
    staffA2Token = (
      await request(app).post('/api/v1/auth/login').send({
        identifier: 'staff.a2.w5@techstore.com',
        password: 'Pass@123'
      })
    ).body.data.accessToken;

    staffB1 = await User.create({
      fullName: 'Thu Ngân B1',
      email: 'staff.b1.w5@techstore.com',
      phone: '0909700004',
      passwordHash: 'Pass@123',
      role: USER_ROLES.STAFF,
      branchId: branchB._id,
      isActive: true
    });
  });

  it('Quản lý xếp ca cho nhân viên cùng chi nhánh, Check-in/Check-out & Duyệt đổi ca', async () => {
    const todayStr = new Date().toISOString().slice(0, 10);

    // Chặn xếp nhân viên chi nhánh khác -> 403
    const crossAssign = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffB1._id.toString(),
        dateStr: todayStr,
        shiftType: SHIFT_TYPES.MORNING
      });
    expect(crossAssign.status).toBe(403);

    // Xếp ca sáng cho A1
    const assignRes = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffA1._id.toString(),
        dateStr: todayStr,
        shiftType: SHIFT_TYPES.MORNING
      });
    expect(assignRes.status).toBe(201);
    const shift1Id = assignRes.body.data.schedule._id;

    // Chặn trùng ca -> 409
    const dupRes = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffA1._id.toString(),
        dateStr: todayStr,
        shiftType: SHIFT_TYPES.MORNING
      });
    expect(dupRes.status).toBe(409);

    // A2 không thể check-in hộ A1 -> 403
    const cheatCheckIn = await request(app)
      .post(`/api/v1/roster/${shift1Id}/check-in`)
      .set('Authorization', `Bearer ${staffA2Token}`);
    expect(cheatCheckIn.status).toBe(403);

    // A1 Check-in -> Check-out
    const inRes = await request(app)
      .post(`/api/v1/roster/${shift1Id}/check-in`)
      .set('Authorization', `Bearer ${staffA1Token}`);
    expect(inRes.status).toBe(200);
    expect([ATTENDANCE_STATUS.CHECKED_IN, ATTENDANCE_STATUS.LATE]).toContain(
      inRes.body.data.schedule.attendanceStatus
    );

    const outRes = await request(app)
      .post(`/api/v1/roster/${shift1Id}/check-out`)
      .set('Authorization', `Bearer ${staffA1Token}`);
    expect(outRes.status).toBe(200);
    expect(outRes.body.data.schedule.attendanceStatus).toBe(ATTENDANCE_STATUS.COMPLETED);

    // Xếp thêm ca chiều ngày mai cho A1 -> A1 xin đổi cho A2 -> Manager duyệt đổi sang A2
    const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const assign2Res = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffA1._id.toString(),
        dateStr: tomorrowStr,
        shiftType: SHIFT_TYPES.AFTERNOON
      });
    const shift2Id = assign2Res.body.data.schedule._id;

    const swapReq = await request(app)
      .post(`/api/v1/roster/${shift2Id}/swap-request`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({
        requestedNote: 'Xin đổi ca chiều mai cho A2 do bận việc gia đình',
        targetStaffId: staffA2._id.toString()
      });
    expect(swapReq.status).toBe(200);
    expect(swapReq.body.data.schedule.swapRequest.status).toBe(SWAP_STATUS.PENDING);

    const reviewRes = await request(app)
      .patch(`/api/v1/roster/${shift2Id}/swap-review`)
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        decision: 'APPROVED',
        reviewNote: 'Đồng ý chuyển ca cho A2'
      });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.data.schedule.swapRequest.status).toBe(SWAP_STATUS.APPROVED);
    expect(String(reviewRes.body.data.schedule.staffId._id)).toBe(String(staffA2._id));
  });

  it('Hỗ trợ GET /colleagues cho STAFF và tự động hoán đổi lịch khi duyệt SWAP_WITH_SHIFT và CHANGE_SLOT', async () => {
    const colRes = await request(app)
      .get('/api/v1/roster/colleagues')
      .set('Authorization', `Bearer ${staffA1Token}`);
    expect(colRes.status).toBe(200);
    expect(colRes.body.data.colleagues.length).toBeGreaterThanOrEqual(3);

    const day2Str = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const day3Str = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const day4Str = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);

    // 1. SWAP_WITH_SHIFT: A1 (day2 AFTERNOON) <-> A2 (day2 MORNING)
    const sA1 = (
      await request(app)
        .post('/api/v1/roster')
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ staffId: staffA1._id.toString(), dateStr: day2Str, shiftType: SHIFT_TYPES.AFTERNOON })
    ).body.data.schedule;

    const sA2 = (
      await request(app)
        .post('/api/v1/roster')
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ staffId: staffA2._id.toString(), dateStr: day2Str, shiftType: SHIFT_TYPES.MORNING })
    ).body.data.schedule;

    const swapCrossReq = await request(app)
      .post(`/api/v1/roster/${sA1._id}/swap-request`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({
        mode: SWAP_MODES.SWAP_WITH_SHIFT,
        targetScheduleId: sA2._id,
        requestedNote: 'Đổi chéo ca sáng/chiều với A2'
      });
    expect(swapCrossReq.status).toBe(200);
    expect(swapCrossReq.body.data.schedule.swapRequest.mode).toBe(SWAP_MODES.SWAP_WITH_SHIFT);

    const approveCross = await request(app)
      .patch(`/api/v1/roster/${sA1._id}/swap-review`)
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ decision: 'APPROVED', reviewNote: 'Đồng ý đổi chéo 2 ca' });
    expect(approveCross.status).toBe(200);

    const [afterA1, afterA2] = await Promise.all([
      WorkSchedule.findById(sA1._id).lean(),
      WorkSchedule.findById(sA2._id).lean()
    ]);
    expect(String(afterA1.staffId)).toBe(String(staffA2._id));
    expect(String(afterA2.staffId)).toBe(String(staffA1._id));

    // 2. CHANGE_SLOT: A1 (day3 MORNING) -> (day4 SPLIT)
    const sA1Move = (
      await request(app)
        .post('/api/v1/roster')
        .set('Authorization', `Bearer ${managerAToken}`)
        .send({ staffId: staffA1._id.toString(), dateStr: day3Str, shiftType: SHIFT_TYPES.MORNING })
    ).body.data.schedule;

    const moveReq = await request(app)
      .post(`/api/v1/roster/${sA1Move._id}/swap-request`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({
        mode: SWAP_MODES.CHANGE_SLOT,
        desiredDateStr: day4Str,
        desiredShiftType: SHIFT_TYPES.SPLIT,
        requestedNote: 'Xin dời ca sáng sang ca gãy ngày hôm sau'
      });
    expect(moveReq.status).toBe(200);

    const approveMove = await request(app)
      .patch(`/api/v1/roster/${sA1Move._id}/swap-review`)
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ decision: 'APPROVED' });
    expect(approveMove.status).toBe(200);
    expect(approveMove.body.data.schedule.dateStr).toBe(day4Str);
    expect(approveMove.body.data.schedule.shiftType).toBe(SHIFT_TYPES.SPLIT);
  });

  it('Wave 6: Chặn STAFF Check-in ca ngày khác (CHECKIN_WRONG_DATE), chặn đổi ca quá khứ (PAST_SHIFT_SWAP_FORBIDDEN) & phát hiện trùng lịch sớm (409)', async () => {
    const vnDate = (offsetDays = 0) =>
      new Date(Date.now() + offsetDays * 86400000).toLocaleDateString('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh'
      });
    const yesterdayStr = vnDate(-1);
    const tomorrowStr = vnDate(1);

    const tomorrowShift = await WorkSchedule.create({
      branchId: branchA._id,
      staffId: staffA1._id,
      dateStr: tomorrowStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED
    });

    // 1. STAFF check-in ca ngày mai -> 400 CHECKIN_WRONG_DATE
    const wrongDateRes = await request(app)
      .post(`/api/v1/roster/${tomorrowShift._id}/check-in`)
      .set('Authorization', `Bearer ${staffA1Token}`);
    expect(wrongDateRes.status).toBe(400);
    expect(wrongDateRes.body.errorCode).toBe('CHECKIN_WRONG_DATE');

    // 2. Xin chuyển ca sang ngày quá khứ -> 400 PAST_SHIFT_SWAP_FORBIDDEN
    const pastSlotRes = await request(app)
      .post(`/api/v1/roster/${tomorrowShift._id}/swap-request`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({
        mode: SWAP_MODES.CHANGE_SLOT,
        desiredDateStr: yesterdayStr,
        desiredShiftType: SHIFT_TYPES.AFTERNOON,
        requestedNote: 'Xin chuyển về hôm qua'
      });
    expect(pastSlotRes.status).toBe(400);
    expect(pastSlotRes.body.errorCode).toBe('PAST_SHIFT_SWAP_FORBIDDEN');

    // 3. SWAP_WITH_SHIFT trùng lịch -> phát hiện ngay 409 TARGET_STAFF_CONFLICT
    const a2SameMorning = await WorkSchedule.create({
      branchId: branchA._id,
      staffId: staffA2._id,
      dateStr: tomorrowStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED
    });
    const day2Str = vnDate(2);
    const a2OtherDay = await WorkSchedule.create({
      branchId: branchA._id,
      staffId: staffA2._id,
      dateStr: day2Str,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED
    });

    const conflictSwapRes = await request(app)
      .post(`/api/v1/roster/${tomorrowShift._id}/swap-request`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({
        mode: SWAP_MODES.SWAP_WITH_SHIFT,
        targetScheduleId: a2OtherDay._id.toString(),
        requestedNote: 'Đổi chéo nhưng A2 đã kẹt ca sáng mai'
      });
    expect(conflictSwapRes.status).toBe(409);
    expect(conflictSwapRes.body.errorCode).toBe('TARGET_STAFF_CONFLICT');
    void a2SameMorning;
  });

  it('Hỗ trợ Ca linh động (CUSTOM), chặn nhân viên ngừng hoạt động, đánh dấu ABSENT & Audit proxy check-in', async () => {
    const vnDate = (offsetDays = 0) => {
      const d = new Date(Date.now() + offsetDays * 86400000);
      return d.toLocaleString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });
    };
    const todayStr = vnDate(0);
    const yesterdayStr = vnDate(-1);
    const tomorrowStr = vnDate(1);

    // 1. Ca CUSTOM sai khung giờ (end <= start) -> 400
    const badCustom = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffA1._id.toString(),
        dateStr: todayStr,
        shiftType: SHIFT_TYPES.CUSTOM,
        customStartTime: '18:00',
        customEndTime: '17:00'
      });
    expect(badCustom.status).toBe(400);

    // 2. Ca CUSTOM hợp lệ (17:00 - 21:00) -> 201
    const okCustom = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffA1._id.toString(),
        dateStr: tomorrowStr,
        shiftType: SHIFT_TYPES.CUSTOM,
        customStartTime: '17:00',
        customEndTime: '21:00'
      });
    expect(okCustom.status).toBe(201);
    expect(okCustom.body.data.schedule.shiftType).toBe(SHIFT_TYPES.CUSTOM);
    expect(okCustom.body.data.schedule.customStartTime).toBe('17:00');
    expect(okCustom.body.data.schedule.customEndTime).toBe('21:00');

    // 3. Chặn xếp ca cho nhân viên isActive: false -> 400 STAFF_INACTIVE
    await User.findByIdAndUpdate(staffA2._id, { isActive: false });
    const inactiveRes = await request(app)
      .post('/api/v1/roster')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        staffId: staffA2._id.toString(),
        dateStr: todayStr,
        shiftType: SHIFT_TYPES.MORNING
      });
    expect(inactiveRes.status).toBe(400);
    expect(inactiveRes.body.errorCode).toBe('STAFF_INACTIVE');

    // 4. Quản lý đánh dấu vắng mặt (ABSENT) cho ca hôm qua -> 200; STAFF không có quyền -> 403
    const pastShift = await WorkSchedule.create({
      branchId: branchA._id,
      staffId: staffA1._id,
      dateStr: yesterdayStr,
      shiftType: SHIFT_TYPES.MORNING,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED
    });
    const staffAbsentForbidden = await request(app)
      .patch(`/api/v1/roster/${pastShift._id}/absent`)
      .set('Authorization', `Bearer ${staffA1Token}`)
      .send({ reason: 'Tự đánh dấu' });
    expect(staffAbsentForbidden.status).toBe(403);

    const mgrAbsentRes = await request(app)
      .patch(`/api/v1/roster/${pastShift._id}/absent`)
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ reason: 'Nghỉ không phép' });
    expect(mgrAbsentRes.status).toBe(200);
    expect(mgrAbsentRes.body.data.schedule.attendanceStatus).toBe(ATTENDANCE_STATUS.ABSENT);

    // 5. Quản lý Check-in hộ nhân viên bắt buộc có lý do -> thiếu lý do 400 PROXY_REASON_REQUIRED, có lý do -> 200
    const todayShift = await WorkSchedule.create({
      branchId: branchA._id,
      staffId: staffA1._id,
      dateStr: todayStr,
      shiftType: SHIFT_TYPES.AFTERNOON,
      attendanceStatus: ATTENDANCE_STATUS.SCHEDULED
    });
    const proxyNoReason = await request(app)
      .post(`/api/v1/roster/${todayShift._id}/check-in`)
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({});
    expect(proxyNoReason.status).toBe(400);
    expect(proxyNoReason.body.errorCode).toBe('PROXY_REASON_REQUIRED');

    const proxyRes = await request(app)
      .post(`/api/v1/roster/${todayShift._id}/check-in`)
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ reason: 'Nhân viên quên chấm công lúc vào ca' });
    expect(proxyRes.status).toBe(200);
    expect([ATTENDANCE_STATUS.CHECKED_IN, ATTENDANCE_STATUS.LATE]).toContain(
      proxyRes.body.data.schedule.attendanceStatus
    );
    expect(proxyRes.body.data.schedule.proxyCheckInReason).toBe('Nhân viên quên chấm công lúc vào ca');
  });
});
