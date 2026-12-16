import { useState, useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';
import {
  Calendar,
  Plus,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  ArrowLeftRight,
  Trash2,
  RefreshCw,
  UserX,
  Download
} from 'lucide-react';
import rosterService from '../../features/roster/services/rosterService.js';
import { getCurrentPositionOptional } from '../../utils/geoHelper.js';

const extractErrMsg = (err, fallback) =>
  err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || fallback;

function parseTimeToDecimalHours(timeStr, fallbackHour) {
  if (!timeStr || typeof timeStr !== 'string') return fallbackHour;
  const parts = timeStr.split(':');
  if (parts.length !== 2) return fallbackHour;
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return fallbackHour;
  return hh + mm / 60;
}

const SHIFT_LABEL = {
  MORNING: {
    name: 'Ca Sáng',
    hours: '08:00 - 14:00',
    startHour: 8,
    endHour: 14,
    badge: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    blockCls: 'bg-sky-950/85 border-sky-500/50 hover:border-sky-400'
  },
  AFTERNOON: {
    name: 'Ca Chiều',
    hours: '14:00 - 22:00',
    startHour: 14,
    endHour: 22,
    badge: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    blockCls: 'bg-indigo-950/85 border-indigo-500/50 hover:border-indigo-400'
  },
  SPLIT: {
    name: 'Ca Gãy',
    hours: '10:00 - 20:00',
    startHour: 10,
    endHour: 20,
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    blockCls: 'bg-amber-950/80 border-amber-500/50 hover:border-amber-400'
  },
  CUSTOM: {
    name: 'Ca Linh Động',
    hours: 'Tùy chỉnh',
    startHour: 9,
    endHour: 18,
    badge: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    blockCls: 'bg-purple-950/85 border-purple-500/50 hover:border-purple-400'
  }
};

function getShiftDisplayMeta(sh) {
  if (!sh) return SHIFT_LABEL.MORNING;
  if (sh.shiftType === 'CUSTOM') {
    const startStr = sh.customStartTime || '09:00';
    const endStr = sh.customEndTime || '18:00';
    const startHour = parseTimeToDecimalHours(startStr, 9);
    const endHour = Math.max(startHour + 0.5, parseTimeToDecimalHours(endStr, 18));
    return {
      ...SHIFT_LABEL.CUSTOM,
      hours: `${startStr} - ${endStr}`,
      startHour,
      endHour
    };
  }
  return SHIFT_LABEL[sh.shiftType] || SHIFT_LABEL.MORNING;
}

function layoutDayShifts(shifts) {
  const enriched = [...shifts]
    .map((sh) => {
      const meta = getShiftDisplayMeta(sh);
      return { sh, meta, start: meta.startHour, end: meta.endHour };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -Infinity;

  for (const item of enriched) {
    if (currentCluster.length === 0 || item.start < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.end);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.end;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const positioned = [];
  for (const cluster of clusters) {
    const colEndTimes = [];
    const itemsWithCol = cluster.map((item) => {
      let colIndex = colEndTimes.findIndex((endT) => endT <= item.start);
      if (colIndex === -1) {
        colIndex = colEndTimes.length;
        colEndTimes.push(item.end);
      } else {
        colEndTimes[colIndex] = item.end;
      }
      return { ...item, colIndex };
    });
    const colCount = Math.max(1, colEndTimes.length);
    for (const item of itemsWithCol) {
      positioned.push({
        ...item,
        colCount,
        widthPct: 100 / colCount,
        leftPct: (item.colIndex * 100) / colCount
      });
    }
  }
  return positioned;
}

const CALENDAR_START_HOUR = 7;
const CALENDAR_END_HOUR = 23;
const HOUR_HEIGHT_PX = 42;
const CALENDAR_HOURS = Array.from(
  { length: CALENDAR_END_HOUR - CALENDAR_START_HOUR },
  (_, idx) => CALENDAR_START_HOUR + idx
);

function getWeekOffsetForDateStr(targetDateStr) {
  if (!targetDateStr) return 0;
  const target = new Date(`${targetDateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return 0;
  const thisMonday = getMondayOfWeek(0);
  const targetDay = target.getDay();
  const diffToMon = targetDay === 0 ? -6 : 1 - targetDay;
  const targetMonday = new Date(target);
  targetMonday.setDate(target.getDate() + diffToMon);
  targetMonday.setHours(0, 0, 0, 0);
  return Math.round((targetMonday.getTime() - thisMonday.getTime()) / (7 * 24 * 60 * 60 * 1000));
}

const ATT_META = {
  SCHEDULED: { label: 'Đã xếp lịch', cls: 'bg-slate-800 text-slate-300' },
  CHECKED_IN: { label: 'Đang trực', cls: 'bg-emerald-500/20 text-emerald-300' },
  LATE: { label: 'Đi muộn', cls: 'bg-amber-500/20 text-amber-300' },
  COMPLETED: { label: 'Hoàn tất', cls: 'bg-blue-500/20 text-blue-300' },
  ABSENT: { label: 'Vắng mặt', cls: 'bg-rose-500/20 text-rose-300' }
};

function getMondayOfWeek(offsetWeeks = 0) {
  const now = new Date();
  const day = now.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(now);
  mon.setDate(now.getDate() + diffToMon + offsetWeeks * 7);
  mon.setHours(0, 0, 0, 0);
  return mon;
}

function toYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const BranchRosterPage = () => {
  const authUser = useSelector((state) => state.auth?.user);
  const myUserId = authUser?._id || authUser?.id || '';
  const isManagerOrAdmin = ['BRANCH_MANAGER', 'SUPER_ADMIN'].includes(authUser?.role);
  const myBranchId =
    typeof authUser?.branchId === 'object' ? authUser?.branchId?._id || '' : authUser?.branchId || '';

  const [weekOffset, setWeekOffset] = useState(0);
  const [jumpDate, setJumpDate] = useState(() => toYmd(new Date()));
  const [staffFilter, setStaffFilter] = useState('ALL'); // ALL | MINE | <staffId>
  const [shiftTypeFilter, setShiftTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activeShiftModal, setActiveShiftModal] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const [toast, setToast] = useState(null);

  // Assign form state
  const [assignStaffId, setAssignStaffId] = useState('');
  const [assignDate, setAssignDate] = useState(() => toYmd(new Date()));
  const [assignShiftType, setAssignShiftType] = useState('MORNING');
  const [assignCustomStart, setAssignCustomStart] = useState('17:00');
  const [assignCustomEnd, setAssignCustomEnd] = useState('21:00');

  // Swap modal state
  const [swapTargetShift, setSwapTargetShift] = useState(null);
  const [swapMode, setSwapMode] = useState('SWAP_WITH_SHIFT'); // SWAP_WITH_SHIFT | HANDOVER_TO_STAFF | CHANGE_SLOT
  const [swapTargetScheduleId, setSwapTargetScheduleId] = useState('');
  const [swapDesiredDate, setSwapDesiredDate] = useState('');
  const [swapDesiredShiftType, setSwapDesiredShiftType] = useState('MORNING');
  const [swapDesiredCustomStart, setSwapDesiredCustomStart] = useState('17:00');
  const [swapDesiredCustomEnd, setSwapDesiredCustomEnd] = useState('21:00');
  const [swapNote, setSwapNote] = useState('');
  const [swapReplacementId, setSwapReplacementId] = useState('');

  // Reject swap modal state
  const [rejectSwapTarget, setRejectSwapTarget] = useState(null);
  const [rejectSwapNote, setRejectSwapNote] = useState('');

  // Proxy check-in/out modal state
  const [proxyActionTarget, setProxyActionTarget] = useState(null); // { schedule, action: 'CHECK_IN' | 'CHECK_OUT' }
  const [proxyReason, setProxyReason] = useState('');

  const [busy, setBusy] = useState(false);

  const weekDays = useMemo(() => {
    const mon = getMondayOfWeek(weekOffset);
    const labels = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
    return labels.map((lbl, idx) => {
      const dt = new Date(mon);
      dt.setDate(mon.getDate() + idx);
      return {
        label: lbl,
        dateStr: toYmd(dt),
        displayDate: `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`
      };
    });
  }, [weekOffset]);

  const startDate = weekDays[0].dateStr;
  const endDate = weekDays[6].dateStr;
  const requestKey = `${startDate}:${endDate}:${refreshTick}`;
  const isLoading = loadedKey !== requestKey;

  const notify = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    let active = true;
    rosterService
      .getColleagues(myBranchId ? { branchId: myBranchId } : {})
      .then((list) => {
        if (!active) return;
        const staffOnly = list || [];
        setStaffList(staffOnly);
        if (isManagerOrAdmin && staffOnly[0]) {
          setAssignStaffId((prev) => prev || staffOnly[0]._id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isManagerOrAdmin, myBranchId]);

  useEffect(() => {
    let cancelled = false;
    rosterService
      .getWeeklyRoster({ startDate, endDate })
      .then((list) => {
        if (!cancelled) {
          setSchedules(list);
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setToast({
            type: 'error',
            message: extractErrMsg(err, 'Lỗi tải lịch phân ca.')
          });
          setLoadedKey(requestKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate, requestKey]);

  const handleAssignShift = async (e) => {
    e.preventDefault();
    if (!assignStaffId) return;
    if (assignShiftType === 'CUSTOM' && (!assignCustomStart || !assignCustomEnd || assignCustomEnd <= assignCustomStart)) {
      notify('error', 'Ca linh động cần giờ kết thúc sau giờ bắt đầu.');
      return;
    }
    setBusy(true);
    try {
      await rosterService.assignShift({
        staffId: assignStaffId,
        dateStr: assignDate,
        shiftType: assignShiftType,
        ...(assignShiftType === 'CUSTOM'
          ? { customStartTime: assignCustomStart, customEndTime: assignCustomEnd }
          : {})
      });
      notify('success', 'Đã xếp ca làm việc thành công.');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      notify('error', extractErrMsg(err, 'Không thể xếp ca.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCheckIn = async (id, isProxy = false, reason = '') => {
    setBusy(true);
    try {
      const geo = isProxy ? { reason } : await getCurrentPositionOptional();
      await rosterService.checkInShift(id, geo);
      notify('success', isProxy ? 'Đã Check-in hộ nhân viên thành công.' : 'Check-in vào ca thành công!');
      setRefreshTick((t) => t + 1);
      return true;
    } catch (err) {
      notify('error', extractErrMsg(err, 'Lỗi Check-in.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async (id, isProxy = false, reason = '') => {
    setBusy(true);
    try {
      await rosterService.checkOutShift(id, isProxy ? { reason } : {});
      notify('success', isProxy ? 'Đã Check-out hộ nhân viên thành công.' : 'Check-out kết ca thành công!');
      setRefreshTick((t) => t + 1);
      return true;
    } catch (err) {
      notify('error', extractErrMsg(err, 'Lỗi Check-out.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitProxyAction = async (e) => {
    e.preventDefault();
    if (!proxyActionTarget) return;
    const trimmed = proxyReason.trim();
    if (trimmed.length < 3) {
      notify('error', 'Vui lòng nhập lý do chấm công hộ (tối thiểu 3 ký tự).');
      return;
    }
    const ok =
      proxyActionTarget.action === 'CHECK_IN'
        ? await handleCheckIn(proxyActionTarget.schedule._id, true, trimmed)
        : await handleCheckOut(proxyActionTarget.schedule._id, true, trimmed);
    if (ok) {
      setProxyActionTarget(null);
      setProxyReason('');
    }
  };

  const handleMarkAbsent = async (id) => {
    if (!window.confirm('Xác nhận đánh dấu nhân viên VẮNG MẶT (ABSENT) cho ca này?')) {
      return false;
    }
    setBusy(true);
    try {
      await rosterService.markAbsent(id, { reason: 'Quản lý đánh dấu vắng mặt trên bảng phân ca' });
      notify('success', 'Đã đánh dấu nhân viên vắng mặt (ABSENT).');
      setRefreshTick((t) => t + 1);
      return true;
    } catch (err) {
      notify('error', extractErrMsg(err, 'Không thể đánh dấu vắng mặt.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openSwapModal = (shift) => {
    setSwapTargetShift(shift);
    const hasCoworkerShift = schedules.some(
      (s) =>
        s._id !== shift._id &&
        s.attendanceStatus === 'SCHEDULED' &&
        String(s.staffId?._id || s.staffId) !== String(myUserId) &&
        !(s.dateStr === shift.dateStr && s.shiftType === shift.shiftType)
    );
    setSwapMode(hasCoworkerShift ? 'SWAP_WITH_SHIFT' : 'HANDOVER_TO_STAFF');
    setSwapTargetScheduleId('');
    setSwapReplacementId('');
    setSwapDesiredDate(shift.dateStr || '');
    setSwapDesiredShiftType(shift.shiftType === 'MORNING' ? 'AFTERNOON' : 'MORNING');
    setSwapDesiredCustomStart('17:00');
    setSwapDesiredCustomEnd('21:00');
    setSwapNote('');
  };

  const handleSubmitSwap = async (e) => {
    e.preventDefault();
    if (!swapTargetShift) return;
    if (swapMode === 'SWAP_WITH_SHIFT' && !swapTargetScheduleId) {
      notify('error', 'Vui lòng chọn ca của đồng nghiệp muốn đổi chéo.');
      return;
    }
    if (swapMode === 'HANDOVER_TO_STAFF' && !swapReplacementId) {
      notify('error', 'Vui lòng chọn đồng nghiệp trực thay.');
      return;
    }
    if (swapMode === 'CHANGE_SLOT' && (!swapDesiredDate || !swapDesiredShiftType)) {
      notify('error', 'Vui lòng chọn ngày và ca muốn chuyển sang.');
      return;
    }
    if (
      swapMode === 'CHANGE_SLOT' &&
      swapDesiredShiftType === 'CUSTOM' &&
      (!swapDesiredCustomStart || !swapDesiredCustomEnd || swapDesiredCustomEnd <= swapDesiredCustomStart)
    ) {
      notify('error', 'Ca linh động cần giờ kết thúc sau giờ bắt đầu.');
      return;
    }
    setBusy(true);
    try {
      await rosterService.requestSwap(swapTargetShift._id, {
        mode: swapMode,
        requestedNote: swapNote.trim(),
        targetScheduleId: swapMode === 'SWAP_WITH_SHIFT' ? swapTargetScheduleId : null,
        targetStaffId: swapMode === 'HANDOVER_TO_STAFF' ? swapReplacementId : null,
        desiredDateStr: swapMode === 'CHANGE_SLOT' ? swapDesiredDate : null,
        desiredShiftType: swapMode === 'CHANGE_SLOT' ? swapDesiredShiftType : null,
        desiredCustomStartTime:
          swapMode === 'CHANGE_SLOT' && swapDesiredShiftType === 'CUSTOM' ? swapDesiredCustomStart : null,
        desiredCustomEndTime:
          swapMode === 'CHANGE_SLOT' && swapDesiredShiftType === 'CUSTOM' ? swapDesiredCustomEnd : null
      });
      setSwapTargetShift(null);
      setSwapNote('');
      setSwapReplacementId('');
      setSwapTargetScheduleId('');
      notify('success', 'Đã gửi yêu cầu đổi ca tới Quản lý.');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      notify('error', extractErrMsg(err, 'Không thể gửi đổi ca.'));
    } finally {
      setBusy(false);
    }
  };

  const handleReviewSwap = async (id, decision, reviewNote = '') => {
    setBusy(true);
    try {
      await rosterService.reviewSwap(id, { decision, reviewNote });
      notify('success', decision === 'APPROVED' ? 'Đã duyệt yêu cầu đổi ca.' : 'Đã từ chối đổi ca.');
      setRejectSwapTarget(null);
      setRejectSwapNote('');
      setRefreshTick((t) => t + 1);
    } catch (err) {
      notify('error', extractErrMsg(err, 'Lỗi duyệt đổi ca.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveShift = async (id) => {
    if (!window.confirm('Xác nhận XÓA ca làm việc này khỏi lịch tuần?')) {
      return false;
    }
    setBusy(true);
    try {
      await rosterService.removeShift(id);
      notify('success', 'Đã xóa ca trực.');
      setRefreshTick((t) => t + 1);
      return true;
    } catch (err) {
      notify('error', extractErrMsg(err, 'Không thể xóa ca.'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pendingSwaps = schedules.filter((s) => s.swapRequest?.status === 'PENDING');

  const filteredSchedules = useMemo(() => {
    return schedules.filter((sh) => {
      const shStaffId = String(sh.staffId?._id || sh.staffId || '');
      if (staffFilter === 'MINE' && shStaffId !== String(myUserId)) return false;
      if (staffFilter !== 'ALL' && staffFilter !== 'MINE' && shStaffId !== staffFilter) return false;
      if (shiftTypeFilter !== 'ALL' && sh.shiftType !== shiftTypeFilter) return false;
      if (statusFilter !== 'ALL' && sh.attendanceStatus !== statusFilter) return false;
      return true;
    });
  }, [schedules, staffFilter, shiftTypeFilter, statusFilter, myUserId]);

  const weeklySummary = useMemo(() => {
    const byStaff = new Map();
    for (const sh of filteredSchedules) {
      const sId = String(sh.staffId?._id || sh.staffId || 'unknown');
      const sName = sh.staffId?.fullName || 'Nhân viên';
      if (!byStaff.has(sId)) {
        byStaff.set(sId, {
          staffId: sId,
          fullName: sName,
          totalShifts: 0,
          scheduled: 0,
          checkedIn: 0,
          late: 0,
          completed: 0,
          absent: 0,
          plannedHours: 0,
          actualHours: 0
        });
      }
      const row = byStaff.get(sId);
      row.totalShifts += 1;
      if (sh.attendanceStatus === 'SCHEDULED') row.scheduled += 1;
      else if (sh.attendanceStatus === 'CHECKED_IN') row.checkedIn += 1;
      else if (sh.attendanceStatus === 'LATE') row.late += 1;
      else if (sh.attendanceStatus === 'COMPLETED') row.completed += 1;
      else if (sh.attendanceStatus === 'ABSENT') row.absent += 1;

      const meta = getShiftDisplayMeta(sh);
      row.plannedHours += Math.max(0, meta.endHour - meta.startHour);
      if (sh.actualCheckInAt && sh.actualCheckOutAt) {
        const diffHrs = (new Date(sh.actualCheckOutAt).getTime() - new Date(sh.actualCheckInAt).getTime()) / (1000 * 60 * 60);
        if (Number.isFinite(diffHrs) && diffHrs > 0) row.actualHours += diffHrs;
      }
    }
    return Array.from(byStaff.values()).sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }, [filteredSchedules]);

  const handleExportCsv = () => {
    if (weeklySummary.length === 0) return;
    const headers = [
      'Nhân viên',
      'Tổng ca',
      'Đã xếp lịch',
      'Đang trực',
      'Đi muộn',
      'Hoàn tất',
      'Vắng mặt',
      'Giờ kế hoạch (h)',
      'Giờ thực tế (h)'
    ];
    const rows = weeklySummary.map((r) => [
      `"${String(r.fullName).replace(/"/g, '""')}"`,
      r.totalShifts,
      r.scheduled,
      r.checkedIn,
      r.late,
      r.completed,
      r.absent,
      r.plannedHours.toFixed(1),
      r.actualHours.toFixed(1)
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cham-cong-tuan-${startDate}_${endDate}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
  const nowDt = new Date();
  const todayYmd = toYmd(nowDt);
  const nowHoursFloat = nowDt.getHours() + nowDt.getMinutes() / 60;
  const showNowLine =
    nowHoursFloat >= CALENDAR_START_HOUR &&
    nowHoursFloat <= CALENDAR_END_HOUR &&
    weekDays.some((d) => d.dateStr === todayYmd);

  return (
    <div className="space-y-4 font-sans text-slate-100">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-400 mb-1">
            <Calendar className="w-4 h-4" />
            <span>Phân Ca &amp; Chấm Công</span>
          </div>
          <h1 className="text-xl font-black text-white">
            Lịch Ca &amp; Chấm Công
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Tuần từ <strong className="text-slate-200">{weekDays[0].displayDate}</strong> đến{' '}
            <strong className="text-slate-200">{weekDays[6].displayDate}</strong> ({startDate} → {endDate})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekOffset((w) => w - 1)}
            className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-slate-300 cursor-pointer"
            title="Tuần trước"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setWeekOffset(0);
              setJumpDate(todayYmd);
            }}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-bold text-white cursor-pointer"
          >
            Tuần này
          </button>
          <button
            type="button"
            onClick={() => setWeekOffset((w) => w + 1)}
            className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-slate-300 cursor-pointer"
            title="Tuần sau"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <input
            type="date"
            value={jumpDate}
            onChange={(e) => {
              setJumpDate(e.target.value);
              setWeekOffset(getWeekOffsetForDateStr(e.target.value));
            }}
            title="Nhảy nhanh tới tuần chứa ngày này"
            className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark] focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={isLoading}
            className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Flexible Filter Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark] focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="ALL" className="bg-slate-900 text-slate-100">Tất cả nhân viên</option>
            <option value="MINE" className="bg-slate-900 text-slate-100">Chỉ ca của tôi</option>
            {staffList.map((s) => (
              <option key={s._id} value={s._id} className="bg-slate-900 text-slate-100">
                {s.fullName}
              </option>
            ))}
          </select>

          <select
            value={shiftTypeFilter}
            onChange={(e) => setShiftTypeFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark] focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="ALL" className="bg-slate-900 text-slate-100">Mọi khung ca</option>
            <option value="MORNING" className="bg-slate-900 text-slate-100">Ca Sáng (08:00 - 14:00)</option>
            <option value="AFTERNOON" className="bg-slate-900 text-slate-100">Ca Chiều (14:00 - 22:00)</option>
            <option value="SPLIT" className="bg-slate-900 text-slate-100">Ca Gãy (10:00 - 20:00)</option>
            <option value="CUSTOM" className="bg-slate-900 text-slate-100">Ca Linh Động (Theo giờ)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark] focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="ALL" className="bg-slate-900 text-slate-100">Mọi trạng thái</option>
            <option value="SCHEDULED" className="bg-slate-900 text-slate-100">Đã xếp lịch</option>
            <option value="CHECKED_IN" className="bg-slate-900 text-slate-100">Đang trực</option>
            <option value="LATE" className="bg-slate-900 text-slate-100">Đi muộn</option>
            <option value="COMPLETED" className="bg-slate-900 text-slate-100">Hoàn tất</option>
            <option value="ABSENT" className="bg-slate-900 text-slate-100">Vắng mặt</option>
          </select>

          {(staffFilter !== 'ALL' || shiftTypeFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setStaffFilter('ALL');
                setShiftTypeFilter('ALL');
                setStatusFilter('ALL');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30 font-semibold cursor-pointer"
            >
              Xóa lọc
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-sky-500/60" /> Ca Sáng (08-14h)</span>
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-indigo-500/60" /> Ca Chiều (14-22h)</span>
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-500/60" /> Ca Gãy (10-20h)</span>
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-purple-500/60" /> Ca Linh Động</span>
        </div>
      </div>

      {toast && (
        <div
          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/80 border-rose-500/40 text-rose-300'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Manager Quick Assign Bar */}
      {isManagerOrAdmin && (
        <form
          onSubmit={handleAssignShift}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Nhân viên:</label>
            <select
              value={assignStaffId}
              onChange={(e) => setAssignStaffId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
            >
              {staffList.map((s) => (
                <option key={s._id} value={s._id} className="bg-slate-900 text-slate-100">
                  {s.fullName} ({s.role})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Ngày trực:</label>
            <input
              type="date"
              required
              value={assignDate}
              onChange={(e) => setAssignDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Khung ca:</label>
            <select
              value={assignShiftType}
              onChange={(e) => setAssignShiftType(e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
            >
              <option value="MORNING" className="bg-slate-900 text-slate-100">Ca Sáng (08:00 - 14:00)</option>
              <option value="AFTERNOON" className="bg-slate-900 text-slate-100">Ca Chiều (14:00 - 22:00)</option>
              <option value="SPLIT" className="bg-slate-900 text-slate-100">Ca Gãy (10:00 - 20:00)</option>
              <option value="CUSTOM" className="bg-slate-900 text-slate-100">Ca Linh Động (Tùy chỉnh giờ)</option>
            </select>
          </div>
          {assignShiftType === 'CUSTOM' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Từ giờ:</label>
                <input
                  type="time"
                  required
                  value={assignCustomStart}
                  onChange={(e) => setAssignCustomStart(e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Đến giờ:</label>
                <input
                  type="time"
                  required
                  value={assignCustomEnd}
                  onChange={(e) => setAssignCustomEnd(e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-100 [color-scheme:dark]"
                />
              </div>
            </div>
          )}
          <button
            type="submit"
            disabled={busy || !assignStaffId}
            className={`py-2 px-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              assignShiftType === 'CUSTOM' ? '' : 'lg:col-span-2'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Xếp Ca Làm Việc</span>
          </button>
        </form>
      )}

      {/* Pending Swap Requests */}
      {isManagerOrAdmin && pendingSwaps.length > 0 && (
        <div className="bg-amber-950/20 border border-amber-500/40 rounded-2xl p-4 space-y-2">
          <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
            <ArrowLeftRight className="w-4 h-4" />
            Yêu cầu đổi ca / xin phép chờ duyệt ({pendingSwaps.length})
          </p>
          <div className="space-y-2">
            {pendingSwaps.map((sw) => (
              <div
                key={sw._id}
                className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-white">{sw.staffId?.fullName}</span>
                  <span className="text-slate-400">
                    {' '}• {sw.dateStr} ({SHIFT_LABEL[sw.shiftType]?.name})
                  </span>
                  <p className="text-slate-300 mt-0.5">
                    Lý do: {sw.swapRequest?.requestedNote}
                    {sw.swapRequest?.mode === 'SWAP_WITH_SHIFT' && sw.swapRequest?.targetScheduleId ? (
                      <span className="text-cyan-300 font-semibold">
                        {' '}↔ Đổi chéo với ca của {sw.swapRequest.targetScheduleId.staffId?.fullName || sw.swapRequest?.targetStaffId?.fullName} ({sw.swapRequest.targetScheduleId.dateStr} • {SHIFT_LABEL[sw.swapRequest.targetScheduleId.shiftType]?.name})
                      </span>
                    ) : sw.swapRequest?.mode === 'CHANGE_SLOT' && sw.swapRequest?.desiredDateStr ? (
                      <span className="text-cyan-300 font-semibold">
                        {' '}→ Chuyển sang: {sw.swapRequest.desiredDateStr} ({SHIFT_LABEL[sw.swapRequest.desiredShiftType]?.name})
                      </span>
                    ) : sw.swapRequest?.targetStaffId?.fullName ? (
                      <span className="text-cyan-300 font-semibold">
                        {' '}→ Chuyển ca cho: {sw.swapRequest.targetStaffId.fullName}
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReviewSwap(sw._id, 'APPROVED')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                  >
                    Duyệt
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRejectSwapTarget(sw);
                      setRejectSwapNote('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-bold cursor-pointer"
                  >
                    Từ chối
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Google Calendar Style Time-Grid (Vertical: Hours 07:00-23:00, Horizontal: Mon-Sun) */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <div className="min-w-[1020px]">
            {/* Sticky Day Header */}
            <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] border-b border-slate-800 bg-slate-950/90">
              <div className="py-3 px-2 text-center text-[10px] font-bold text-slate-500 border-r border-slate-800">
                GIỜ
              </div>
              {weekDays.map((day) => {
                const isToday = day.dateStr === todayYmd;
                const count = filteredSchedules.filter((s) => s.dateStr === day.dateStr).length;
                return (
                  <div
                    key={day.dateStr}
                    onClick={() => isManagerOrAdmin && setAssignDate(day.dateStr)}
                    title={isManagerOrAdmin ? `Bấm để chọn ngày ${day.displayDate} vào thanh Xếp ca` : undefined}
                    className={`py-2.5 px-2 text-center border-r border-slate-800 last:border-r-0 ${
                      isToday ? 'bg-cyan-950/30' : ''
                    } ${isManagerOrAdmin ? 'cursor-pointer hover:bg-slate-800/50' : ''}`}
                  >
                    <div className={`text-xs font-black ${isToday ? 'text-cyan-400' : 'text-white'}`}>
                      {day.label}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 flex items-center justify-center gap-1 mt-0.5">
                      <span>{day.displayDate}</span>
                      {count > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-slate-800 text-[10px] text-slate-300">
                          {count}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Time Grid Body */}
            <div
              className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] relative"
              style={{ height: `${CALENDAR_HOURS.length * HOUR_HEIGHT_PX}px` }}
            >
              {/* Left Hour Axis */}
              <div className="border-r border-slate-800 bg-slate-950/60 relative select-none">
                {CALENDAR_HOURS.map((hr, idx) => (
                  <div
                    key={hr}
                    style={{ top: `${idx * HOUR_HEIGHT_PX}px`, height: `${HOUR_HEIGHT_PX}px` }}
                    className="absolute inset-x-0 border-b border-slate-800/60 px-2 pt-1 text-right font-mono text-[10px] text-slate-500"
                  >
                    {String(hr).padStart(2, '0')}:00
                  </div>
                ))}
              </div>

              {/* 7 Day Columns */}
              {weekDays.map((day) => {
                const dayShifts = filteredSchedules.filter((s) => s.dateStr === day.dateStr);
                const positionedShifts = layoutDayShifts(dayShifts);
                const isToday = day.dateStr === todayYmd;

                return (
                  <div
                    key={day.dateStr}
                    className={`relative border-r border-slate-800 last:border-r-0 ${
                      isToday ? 'bg-cyan-950/10' : ''
                    }`}
                  >
                    {/* Hourly horizontal grid lines */}
                    {CALENDAR_HOURS.map((hr, idx) => (
                      <div
                        key={hr}
                        onClick={() => {
                          if (!isManagerOrAdmin) return;
                          setAssignDate(day.dateStr);
                          setAssignShiftType(hr < 11 ? 'MORNING' : hr < 15 ? 'SPLIT' : 'AFTERNOON');
                        }}
                        style={{ top: `${idx * HOUR_HEIGHT_PX}px`, height: `${HOUR_HEIGHT_PX}px` }}
                        className={`absolute inset-x-0 border-b border-slate-800/50 ${
                          isManagerOrAdmin ? 'hover:bg-slate-800/20 cursor-pointer' : ''
                        }`}
                      />
                    ))}

                    {/* Current Time Indicator */}
                    {isToday && showNowLine && (
                      <div
                        style={{ top: `${(nowHoursFloat - CALENDAR_START_HOUR) * HOUR_HEIGHT_PX}px` }}
                        className="absolute inset-x-0 z-20 pointer-events-none flex items-center"
                      >
                        <span className="w-2 h-2 rounded-full bg-rose-500 -ml-1" />
                        <div className="flex-1 h-[2px] bg-rose-500/80" />
                      </div>
                    )}

                    {/* Shift Blocks positioned by hour & interval overlap */}
                    {positionedShifts.map(({ sh, meta: sMeta, widthPct, leftPct }) => {
                      const attMeta = ATT_META[sh.attendanceStatus] || ATT_META.SCHEDULED;
                      const isMine = String(sh.staffId?._id || sh.staffId) === String(myUserId);
                      const clampedStart = Math.max(CALENDAR_START_HOUR, sMeta.startHour);
                      const clampedEnd = Math.min(CALENDAR_END_HOUR, sMeta.endHour);
                      const topPx = (clampedStart - CALENDAR_START_HOUR) * HOUR_HEIGHT_PX + 2;
                      const heightPx = Math.max(54, (clampedEnd - clampedStart) * HOUR_HEIGHT_PX - 4);

                      return (
                        <div
                          key={sh._id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveShiftModal(sh);
                          }}
                          style={{
                            top: `${topPx}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`
                          }}
                          className={`absolute z-10 rounded-xl border p-2 flex flex-col justify-between overflow-hidden cursor-pointer transition-all shadow-md ${sMeta.blockCls}`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold truncate ${sMeta.badge}`}>
                                {sMeta.name}
                              </span>
                              <span className={`px-1 py-0.2 rounded text-[9px] font-bold truncate ${attMeta.cls}`}>
                                {attMeta.label}
                              </span>
                            </div>
                            <p className="text-[11px] font-bold text-white truncate">
                              {sh.staffId?.fullName || 'Nhân viên'}
                            </p>
                            <p className="text-[10px] font-mono text-slate-300/80 truncate">{sMeta.hours}</p>
                            {sh.swapRequest?.status === 'PENDING' && (
                              <span className="block text-[9px] text-amber-300 font-semibold truncate">
                                • Chờ đổi ca
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1 pt-1" onClick={(e) => e.stopPropagation()}>
                            {isMine && sh.attendanceStatus === 'SCHEDULED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleCheckIn(sh._id, false)}
                                className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[9px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <LogIn className="w-2.5 h-2.5" />
                                Check-in
                              </button>
                            )}
                            {isMine && sh.attendanceStatus === 'SCHEDULED' && sh.swapRequest?.status !== 'PENDING' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openSwapModal(sh)}
                                className="px-1.5 py-0.5 rounded bg-amber-600/80 hover:bg-amber-500 text-white text-[9px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <ArrowLeftRight className="w-2.5 h-2.5" />
                                Đổi ca
                              </button>
                            )}
                            {isMine &&
                              ['CHECKED_IN', 'LATE'].includes(sh.attendanceStatus) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleCheckOut(sh._id, false)}
                                  className="px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[9px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <LogOut className="w-2.5 h-2.5" />
                                  Check-out
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Weekly Attendance Summary Table + CSV Export */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Tổng hợp chấm công tuần ({startDate} → {endDate})</h2>
            <p className="text-[11px] text-slate-400">
              Thống kê số ca, đi muộn, vắng mặt và tổng giờ làm việc theo nhân sự trong bộ lọc hiện tại.
            </p>
          </div>
          <button
            type="button"
            disabled={weeklySummary.length === 0}
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Xuất CSV Chấm Công
          </button>
        </div>
        {weeklySummary.length === 0 ? (
          <p className="text-xs text-slate-500 py-3 text-center">Chưa có dữ liệu ca làm việc trong tuần này.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase">
                  <th className="py-2 px-3">Nhân viên</th>
                  <th className="py-2 px-2 text-center">Tổng ca</th>
                  <th className="py-2 px-2 text-center">Hoàn tất</th>
                  <th className="py-2 px-2 text-center">Đang trực</th>
                  <th className="py-2 px-2 text-center">Đi muộn</th>
                  <th className="py-2 px-2 text-center">Vắng mặt</th>
                  <th className="py-2 px-2 text-right">Giờ kế hoạch</th>
                  <th className="py-2 px-3 text-right">Giờ thực tế</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {weeklySummary.map((row) => (
                  <tr key={row.staffId} className="hover:bg-slate-800/30">
                    <td className="py-2 px-3 font-semibold text-white">{row.fullName}</td>
                    <td className="py-2 px-2 text-center font-mono text-slate-200">{row.totalShifts}</td>
                    <td className="py-2 px-2 text-center font-mono text-blue-300">{row.completed}</td>
                    <td className="py-2 px-2 text-center font-mono text-emerald-300">{row.checkedIn}</td>
                    <td className="py-2 px-2 text-center font-mono text-amber-300">{row.late}</td>
                    <td className="py-2 px-2 text-center font-mono text-rose-300">{row.absent}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-300">{row.plannedHours.toFixed(1)}h</td>
                    <td className="py-2 px-3 text-right font-mono text-cyan-300">{row.actualHours.toFixed(1)}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Shift Quick Detail & Actions Modal (when clicking a block on Calendar) */}
      {activeShiftModal && (() => {
        const modalShiftMeta = getShiftDisplayMeta(activeShiftModal);
        const isModalMine = String(activeShiftModal.staffId?._id || activeShiftModal.staffId) === String(myUserId);
        return (
          <div
            onClick={() => setActiveShiftModal(null)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {modalShiftMeta.name} • {activeShiftModal.dateStr}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {modalShiftMeta.hours}
                  </p>
                </div>
                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${ATT_META[activeShiftModal.attendanceStatus]?.cls}`}>
                  {ATT_META[activeShiftModal.attendanceStatus]?.label}
                </span>
              </div>

              <div className="space-y-1.5 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                <div className="flex justify-between">
                  <span className="text-slate-400">Nhân viên:</span>
                  <span className="font-bold text-white">{activeShiftModal.staffId?.fullName}</span>
                </div>
                {activeShiftModal.actualCheckInAt && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Check-in thực tế:</span>
                    <span className="font-mono text-emerald-400">
                      {new Date(activeShiftModal.actualCheckInAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                )}
                {activeShiftModal.actualCheckOutAt && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Check-out thực tế:</span>
                    <span className="font-mono text-blue-400">
                      {new Date(activeShiftModal.actualCheckOutAt).toLocaleString('vi-VN')}
                    </span>
                  </div>
                )}
                {activeShiftModal.checkInMeta?.distanceMeters !== null &&
                  activeShiftModal.checkInMeta?.distanceMeters !== undefined && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Khoảng cách GPS lúc Check-in:</span>
                      <span className="font-mono text-cyan-300">
                        {activeShiftModal.checkInMeta.distanceMeters} m
                      </span>
                    </div>
                  )}
                {activeShiftModal.proxyCheckInReason && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-400 shrink-0">Lý do Check-in hộ:</span>
                    <span className="text-amber-300 text-right">{activeShiftModal.proxyCheckInReason}</span>
                  </div>
                )}
                {activeShiftModal.proxyCheckOutReason && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-400 shrink-0">Lý do Check-out hộ:</span>
                    <span className="text-amber-300 text-right">{activeShiftModal.proxyCheckOutReason}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {isModalMine && activeShiftModal.attendanceStatus === 'SCHEDULED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await handleCheckIn(activeShiftModal._id, false);
                      if (ok) setActiveShiftModal(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Check-in
                  </button>
                )}
                {!isModalMine && isManagerOrAdmin && activeShiftModal.attendanceStatus === 'SCHEDULED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setProxyActionTarget({ schedule: activeShiftModal, action: 'CHECK_IN' });
                      setProxyReason('');
                      setActiveShiftModal(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-700/80 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Check-in hộ (Quản lý)
                  </button>
                )}
                {isModalMine && ['CHECKED_IN', 'LATE'].includes(activeShiftModal.attendanceStatus) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await handleCheckOut(activeShiftModal._id, false);
                      if (ok) setActiveShiftModal(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Check-out
                  </button>
                )}
                {!isModalMine && isManagerOrAdmin && ['CHECKED_IN', 'LATE'].includes(activeShiftModal.attendanceStatus) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setProxyActionTarget({ schedule: activeShiftModal, action: 'CHECK_OUT' });
                      setProxyReason('');
                      setActiveShiftModal(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-blue-700/80 hover:bg-blue-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Check-out hộ (Quản lý)
                  </button>
                )}
                {isManagerOrAdmin &&
                  activeShiftModal.attendanceStatus === 'SCHEDULED' &&
                  activeShiftModal.dateStr <= todayYmd && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await handleMarkAbsent(activeShiftModal._id);
                        if (ok) setActiveShiftModal(null);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      Đánh dấu vắng (ABSENT)
                    </button>
                  )}
                {isModalMine &&
                  activeShiftModal.attendanceStatus === 'SCHEDULED' &&
                  activeShiftModal.swapRequest?.status !== 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => {
                        openSwapModal(activeShiftModal);
                        setActiveShiftModal(null);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      Xin đổi ca
                    </button>
                  )}
                {isManagerOrAdmin && activeShiftModal.attendanceStatus === 'SCHEDULED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await handleRemoveShift(activeShiftModal._id);
                      if (ok) setActiveShiftModal(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Xóa ca
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveShiftModal(null)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Swap Request Modal */}
      {swapTargetShift && (() => {
        const coworkerShifts = schedules.filter(
          (s) =>
            s._id !== swapTargetShift._id &&
            s.attendanceStatus === 'SCHEDULED' &&
            String(s.staffId?._id || s.staffId) !== String(myUserId) &&
            !(s.dateStr === swapTargetShift.dateStr && s.shiftType === swapTargetShift.shiftType)
        );
        return (
          <div
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSwapTargetShift(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          >
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Xin đổi ca ngày {swapTargetShift.dateStr} ({SHIFT_LABEL[swapTargetShift.shiftType]?.name})
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Chọn phương án đổi cụ thể để Quản lý duyệt là lịch tự cập nhật ngay.
                </p>
              </div>

              {/* 3 Mode Selector */}
              <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setSwapMode('SWAP_WITH_SHIFT')}
                  className={`py-2 px-2 rounded-xl border cursor-pointer transition-all ${
                    swapMode === 'SWAP_WITH_SHIFT'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  Đổi chéo ca
                </button>
                <button
                  type="button"
                  onClick={() => setSwapMode('HANDOVER_TO_STAFF')}
                  className={`py-2 px-2 rounded-xl border cursor-pointer transition-all ${
                    swapMode === 'HANDOVER_TO_STAFF'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  Nhờ trực thay
                </button>
                <button
                  type="button"
                  onClick={() => setSwapMode('CHANGE_SLOT')}
                  className={`py-2 px-2 rounded-xl border cursor-pointer transition-all ${
                    swapMode === 'CHANGE_SLOT'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  Đổi ngày / giờ
                </button>
              </div>

              <form onSubmit={handleSubmitSwap} className="space-y-3 text-xs">
                {swapMode === 'SWAP_WITH_SHIFT' && (
                  <div>
                    <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                      Chọn ca của đồng nghiệp muốn đổi chéo:
                    </label>
                    <select
                      required
                      value={swapTargetScheduleId}
                      onChange={(e) => setSwapTargetScheduleId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
                    >
                      <option value="">-- Chọn ca muốn đổi chéo --</option>
                      {coworkerShifts.map((cs) => (
                        <option key={cs._id} value={cs._id}>
                          {cs.staffId?.fullName} • {cs.dateStr} ({SHIFT_LABEL[cs.shiftType]?.name})
                        </option>
                      ))}
                    </select>
                    {coworkerShifts.length === 0 && (
                      <p className="text-[11px] text-amber-400 mt-1">
                        Tuần này chưa có ca khả dụng của đồng nghiệp khác để đổi chéo.
                      </p>
                    )}
                  </div>
                )}

                {swapMode === 'HANDOVER_TO_STAFF' && (
                  <div>
                    <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                      Chọn đồng nghiệp trực thay ca này:
                    </label>
                    <select
                      required
                      value={swapReplacementId}
                      onChange={(e) => setSwapReplacementId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
                    >
                      <option value="">-- Chọn đồng nghiệp trực thay --</option>
                      {staffList
                        .filter((s) => String(s._id) !== String(myUserId))
                        .map((s) => (
                          <option key={s._id} value={s._id}>
                            {s.fullName}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                {swapMode === 'CHANGE_SLOT' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                          Ngày muốn chuyển tới:
                        </label>
                        <input
                          type="date"
                          required
                          value={swapDesiredDate}
                          onChange={(e) => setSwapDesiredDate(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                          Khung giờ mới:
                        </label>
                        <select
                          value={swapDesiredShiftType}
                          onChange={(e) => setSwapDesiredShiftType(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
                        >
                          <option value="MORNING" className="bg-slate-900 text-slate-100">Ca Sáng (08:00 - 14:00)</option>
                          <option value="AFTERNOON" className="bg-slate-900 text-slate-100">Ca Chiều (14:00 - 22:00)</option>
                          <option value="SPLIT" className="bg-slate-900 text-slate-100">Ca Gãy (10:00 - 20:00)</option>
                          <option value="CUSTOM" className="bg-slate-900 text-slate-100">Ca Linh Động (Tùy chỉnh)</option>
                        </select>
                      </div>
                    </div>
                    {swapDesiredShiftType === 'CUSTOM' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-300 block mb-1">Từ giờ:</label>
                          <input
                            type="time"
                            required
                            value={swapDesiredCustomStart}
                            onChange={(e) => setSwapDesiredCustomStart(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-300 block mb-1">Đến giờ:</label>
                          <input
                            type="time"
                            required
                            value={swapDesiredCustomEnd}
                            onChange={(e) => setSwapDesiredCustomEnd(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-slate-100 [color-scheme:dark]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                    Lý do xin đổi ca:
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={2}
                    value={swapNote}
                    onChange={(e) => setSwapNote(e.target.value)}
                    placeholder="Nhập lý do xin đổi ca (VD: Đã trao đổi với đồng nghiệp do bận việc gia đình)..."
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSwapTargetShift(null)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    Gửi Yêu Cầu
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Reject Swap Request Modal (with reviewNote) */}
      {rejectSwapTarget && (
        <div
          onClick={() => setRejectSwapTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div>
              <h3 className="text-sm font-bold text-white">Từ chối yêu cầu đổi ca</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Nhân viên: <strong className="text-slate-200">{rejectSwapTarget.staffId?.fullName}</strong> •{' '}
                {rejectSwapTarget.dateStr} ({getShiftDisplayMeta(rejectSwapTarget).name})
              </p>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Lý do từ chối (gửi cho nhân viên):
              </label>
              <textarea
                rows={3}
                value={rejectSwapNote}
                onChange={(e) => setRejectSwapNote(e.target.value)}
                placeholder="VD: Ca ngày mai đã đủ nhân sự trực hoặc cần giữ nguyên vị trí..."
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectSwapTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleReviewSwap(rejectSwapTarget._id, 'REJECTED', rejectSwapNote.trim())}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proxy Check-in / Check-out Reason Modal */}
      {proxyActionTarget && (
        <div
          onClick={() => setProxyActionTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSubmitProxyAction}
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 text-xs"
          >
            <div>
              <h3 className="text-sm font-bold text-white">
                {proxyActionTarget.action === 'CHECK_IN' ? 'Check-in hộ nhân viên' : 'Check-out hộ nhân viên'}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Nhân viên: <strong className="text-slate-200">{proxyActionTarget.schedule.staffId?.fullName}</strong> •{' '}
                {proxyActionTarget.schedule.dateStr} ({getShiftDisplayMeta(proxyActionTarget.schedule).name})
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-400 block">Chọn nhanh lý do phổ biến:</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Nhân viên quên chấm công',
                  'Lỗi thiết bị / GPS tại quầy',
                  'Mở/đóng quầy gấp phục vụ khách',
                  'Về sớm do sự cố đột xuất'
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setProxyReason(preset)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] border border-slate-700 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Lý do chấm công hộ (lưu vào AuditLog):
              </label>
              <textarea
                rows={3}
                required
                minLength={3}
                value={proxyReason}
                onChange={(e) => setProxyReason(e.target.value)}
                placeholder="Nhập lý do cụ thể (tối thiểu 3 ký tự)..."
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProxyActionTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`px-4 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50 ${
                  proxyActionTarget.action === 'CHECK_IN'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {proxyActionTarget.action === 'CHECK_IN' ? 'Xác nhận Check-in hộ' : 'Xác nhận Check-out hộ'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default BranchRosterPage;
