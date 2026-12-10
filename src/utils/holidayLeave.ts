/**
 * Shared client-side evaluator for the "Consecutive Holiday Leave Rule"
 * (employees taking leave between two consecutive holidays have both flanking
 * holidays counted as leave).
 */

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

export function normalizeLeaveDateISO(input: any, isEnd = false): string | null {
  if (!input) return null;
  if (input instanceof Date) {
    if (isNaN(input.getTime())) return null;
    const y = input.getFullYear();
    const m = String(input.getMonth() + 1).padStart(2, '0');
    const d = String(input.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  let str = String(input).trim();
  if (str.includes('(')) str = str.split('(')[0].trim();
  if (str.includes(' - ')) {
    const parts = str.split(' - ');
    str = isEnd && parts[1] ? parts[1].trim() : parts[0].trim();
  }
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const mdyMatch = str.match(/^([a-zA-Z]+)\s+(\d{1,2}),?\s*(\d{4})/);
  if (mdyMatch) {
    const mNum = MONTH_NAME_MAP[mdyMatch[1].toLowerCase()];
    if (mNum) return `${mdyMatch[3]}-${mNum}-${mdyMatch[2].padStart(2, '0')}`;
  }
  const dmyMatch = str.match(/^(\d{1,2})\s+([a-zA-Z]+),?\s*(\d{4})/);
  if (dmyMatch) {
    const mNum = MONTH_NAME_MAP[dmyMatch[2].toLowerCase()];
    if (mNum) return `${dmyMatch[3]}-${mNum}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
}

function addDaysISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function expandLeaveDateRange(leave: any): string[] {
  const rawStart = leave?.from || leave?.startDate || leave?.date || '';
  const rawEnd = leave?.to || leave?.endDate || rawStart;
  const sISO = normalizeLeaveDateISO(rawStart, false);
  const eISO = normalizeLeaveDateISO(rawEnd, true) || sISO;
  if (!sISO) return [];
  if (!eISO || eISO < sISO) return [sISO];
  const dates: string[] = [];
  let cur = sISO;
  let guard = 0;
  while (cur <= eISO && guard < 366) {
    dates.push(cur);
    cur = addDaysISO(cur, 1);
    guard++;
  }
  return dates;
}

function isShiftDayWorking(shift: any, dow: number): boolean {
  if (!shift) return dow !== 0;
  if (Array.isArray(shift.workingDays)) return shift.workingDays.includes(dow);
  if (dow === 0) return Boolean(shift.isSundayWorking);
  if (dow === 6) return shift.isSaturdayWorking !== false;
  return true;
}

export function isHolidayOrOffForUser(opts: {
  dateStr: string;
  user?: any;
  holidays?: any[];
  companyConfig?: any;
  roster?: any[];
}): boolean {
  const { dateStr, user, holidays = [], companyConfig, roster = [] } = opts;
  if (!dateStr) return false;
  const empBranches = new Set<string>();
  if (user?.branchId) empBranches.add(user.branchId);
  if (Array.isArray(user?.branchIds)) user.branchIds.forEach((b: string) => b && empBranches.add(b));

  const hasHoliday = holidays.some((h: any) => {
    if (!h?.date || h.date !== dateStr || h.status === 'inactive') return false;
    const hBranches: string[] = Array.isArray(h.branchIds) ? h.branchIds : [];
    return hBranches.length === 0 || hBranches.includes('all') || (empBranches.size > 0 && hBranches.some((b) => empBranches.has(b)));
  });
  if (hasHoliday) return true;

  if (!companyConfig?.sandwichIncludeWeekOffs) return false;
  const shift = (companyConfig?.shifts || []).find((s: any) => s.id === user?.shiftId) || companyConfig?.shifts?.[0];
  const matchedRoster = roster.find(
    (r: any) =>
      r.date === dateStr &&
      (r.employeeId === user?.id || (user?.empCode && (r.empCode === user.empCode || r.employeeId === user.empCode)))
  );
  const dow = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  if (matchedRoster) {
    return matchedRoster.shiftId === 'off' || String(matchedRoster.shiftName || '').toLowerCase().includes('off');
  }
  return !isShiftDayWorking(shift, dow);
}

export function evaluateMobileBridgedHolidays(opts: {
  companyConfig?: any;
  user?: any;
  leaves?: any[];
  holidays?: any[];
  roster?: any[];
  includePending?: boolean;
}): {
  bridgedDates: Map<string, { date: string; leaveId: string; leaveType: string; isLop: boolean }>;
  byLeaveId: Map<string, string[]>;
} {
  const bridgedDates = new Map<string, { date: string; leaveId: string; leaveType: string; isLop: boolean }>();
  const byLeaveId = new Map<string, string[]>();
  const { companyConfig, user, leaves = [], holidays = [], roster = [], includePending = false } = opts;

  if (!companyConfig?.sandwichHolidayLeaveEnabled || !user) {
    return { bridgedDates, byLeaveId };
  }

  const isHol = (d: string) => isHolidayOrOffForUser({ dateStr: d, user, holidays, companyConfig, roster });

  const empLeaves = leaves.filter((l) => {
    const matchUser =
      l.employeeId === user.id ||
      (user.empCode && (l.employeeId === user.empCode || l.empCode === user.empCode)) ||
      (user.name && l.employeeName?.trim().toLowerCase() === user.name.trim().toLowerCase());
    if (!matchUser) return false;
    const t = String(l.type || '').toLowerCase();
    if (t.includes('permission') || t.includes('short')) return false;
    const num = parseFloat(String(l.days ?? '1').replace(/[^\d.]/g, ''));
    if (!isNaN(num) && num > 0 && num < 1) return false;
    const st = String(l.status || '').trim().toLowerCase();
    return st === 'approved' || (includePending && st === 'pending');
  });

  const leaveByDate = new Map<string, any>();
  for (const l of empLeaves) {
    for (const d of expandLeaveDateRange(l)) {
      const existing = leaveByDate.get(d);
      if (!existing || String(l.status || '').toLowerCase() === 'approved') {
        leaveByDate.set(d, l);
      }
    }
  }

  const assignHoliday = (hDate: string, srcLeave: any) => {
    if (bridgedDates.has(hDate)) return;
    const leaveType = String(srcLeave.type || 'Casual Leave');
    const isLop = leaveType.toLowerCase().includes('lop') || leaveType.toLowerCase().includes('loss') || leaveType.toLowerCase().includes('unpaid');
    bridgedDates.set(hDate, { date: hDate, leaveId: srcLeave.id, leaveType, isLop });
    if (srcLeave.id) {
      const arr = byLeaveId.get(srcLeave.id) || [];
      if (!arr.includes(hDate)) arr.push(hDate);
      byLeaveId.set(srcLeave.id, arr);
    }
  };

  const sortedDates = Array.from(leaveByDate.keys()).sort();
  for (const d of sortedDates) {
    if (isHol(d)) assignHoliday(d, leaveByDate.get(d));
  }

  const runs: string[][] = [];
  for (const d of sortedDates) {
    if (runs.length === 0) runs.push([d]);
    else {
      const last = runs[runs.length - 1];
      if (addDaysISO(last[last.length - 1], 1) === d) last.push(d);
      else runs.push([d]);
    }
  }

  for (const run of runs) {
    const startDate = run[0];
    const endDate = run[run.length - 1];
    const leftHolidays: string[] = [];
    let cur = addDaysISO(startDate, -1);
    let guard = 0;
    while (guard < 15 && isHol(cur) && !leaveByDate.has(cur)) {
      leftHolidays.push(cur);
      cur = addDaysISO(cur, -1);
      guard++;
    }

    const rightHolidays: string[] = [];
    cur = addDaysISO(endDate, 1);
    guard = 0;
    while (guard < 15 && isHol(cur) && !leaveByDate.has(cur)) {
      rightHolidays.push(cur);
      cur = addDaysISO(cur, 1);
      guard++;
    }

    if (leftHolidays.length > 0 && rightHolidays.length > 0) {
      const lStart = leaveByDate.get(startDate);
      const lEnd = leaveByDate.get(endDate);
      leftHolidays.forEach((h) => assignHoliday(h, lStart));
      rightHolidays.forEach((h) => assignHoliday(h, lEnd));
    }
  }

  for (const run of runs) {
    const endDate = run[run.length - 1];
    const middleHolidays: string[] = [];
    let cur = addDaysISO(endDate, 1);
    let guard = 0;
    while (guard < 15 && isHol(cur) && !leaveByDate.has(cur)) {
      middleHolidays.push(cur);
      cur = addDaysISO(cur, 1);
      guard++;
    }
    if (middleHolidays.length > 0 && leaveByDate.has(cur)) {
      const lEnd = leaveByDate.get(endDate);
      middleHolidays.forEach((h) => assignHoliday(h, lEnd));
    }
  }

  return { bridgedDates, byLeaveId };
}
