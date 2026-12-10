export function getShiftWorkingDays(shift?: any): number[] {
  if (Array.isArray(shift?.workingDays)) {
    return Array.from(
      new Set(shift.workingDays.filter((d: any) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a: any, b: any) => a - b) as number[];
  }
  const days = [1, 2, 3, 4, 5];
  if (shift?.isSaturdayWorking !== false) days.push(6);
  if (Boolean(shift?.isSundayWorking)) days.push(0);
  return days.sort((a, b) => a - b);
}

export function isShiftWorkingDay(shift: any, dayOfWeek: number): boolean {
  return getShiftWorkingDays(shift).includes(dayOfWeek);
}

export interface ResolvedShift {
  id: string;
  name: string;
  start: string;
  end: string;
  graceTime: string;
  afternoonGraceTime: string;
  allowHalfDayLogin: boolean;
  halfDayLoginTime: string;
  isFlexibleGrace: boolean;
  isFromRoster: boolean;
  isOff?: boolean;
  date?: string;
  displayText: string;
  graceDisplayText: string;
}

export function getLocalDateStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Resolves the active shift for an employee for a given date (defaults to today) by evaluating:
 * 1. Assigned Shift Roster schedule for that date (highest priority)
 * 2. The employee's assigned shiftId matched against company configured shifts
 * 3. The employee's profile shift string / timings
 * 4. Company default shift or General Shift fallback
 */
export function resolveEmployeeShift(
  currentUser: any,
  companyConfig: any,
  roster: any[] = [],
  targetDateStr?: string
): ResolvedShift {
  const now = new Date();
  const localToday = targetDateStr || getLocalDateStr(now);
  const targetDay = new Date(`${localToday}T12:00:00`).getDay();

  const todayRoster = (roster || []).find(
    (r: any) =>
      (r.employeeId === currentUser?.id ||
        (currentUser?.empCode && (r.empCode === currentUser.empCode || r.employeeId === currentUser.empCode)) ||
        (currentUser?.name && r.employeeName && r.employeeName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())) &&
      r.date === localToday
  );

  const shiftList: any[] = companyConfig?.shifts || [];
  let effectiveShiftId = todayRoster?.shiftId || currentUser?.shiftId || 'gen';

  const baseShift = shiftList.find((s: any) => s.id === currentUser?.shiftId) || shiftList.find((s: any) => s.id === 'gen') || shiftList[0];
  const isSatWorkingException =
    targetDay === 6 &&
    isShiftWorkingDay(baseShift, 6) &&
    effectiveShiftId === 'off' &&
    (!todayRoster?.shiftName || todayRoster?.shiftName === 'Weekly Off');

  if (isSatWorkingException) {
    effectiveShiftId = baseShift?.id || 'gen';
  }

  const isOff =
    !isSatWorkingException &&
    Boolean(
      todayRoster &&
        (todayRoster.shiftId === 'off' ||
          String(todayRoster.shiftName || '').toLowerCase().includes('off') ||
          todayRoster.isWeeklyOff === true)
    );

  if (isOff) {
    return {
      id: 'off',
      name: 'Weekly Off',
      start: '',
      end: '',
      graceTime: '15',
      afternoonGraceTime: '15',
      allowHalfDayLogin: true,
      halfDayLoginTime: '12:00',
      isFlexibleGrace: false,
      isFromRoster: Boolean(todayRoster),
      isOff: true,
      date: localToday,
      displayText: 'Weekly Off',
      graceDisplayText: 'No punch required (Weekly Off)',
    };
  }

  // 1. Match against configured shifts
  let matchedShift = shiftList.find(
    (s: any) =>
      s.id === effectiveShiftId ||
      (effectiveShiftId && s.name && s.name.toLowerCase() === String(effectiveShiftId).toLowerCase())
  );

  // 2. Secondary match by shift string on profile (e.g. "Gowri Shift" matches shift named "Gowri")
  if (!matchedShift && currentUser?.shift) {
    matchedShift = shiftList.find(
      (s: any) => s.name && currentUser.shift.toLowerCase().includes(s.name.toLowerCase())
    );
  }

  // 3. Fallback extraction from string if shift object not found
  let parsedName = '';
  let parsedStart = '';
  let parsedEnd = '';

  if (!matchedShift && currentUser?.shift) {
    const rawShift = String(currentUser.shift);
    const timingsMatch = rawShift.match(/\(?(\d{1,2}:\d{2})\s*(?:AM|PM)?\s*[-–to]+\s*(\d{1,2}:\d{2})\s*(?:AM|PM)?\)?/i);
    if (timingsMatch) {
      parsedStart = timingsMatch[1];
      parsedEnd = timingsMatch[2];
    }
    const namePart = rawShift.split('(')[0].replace(/Shift/i, '').trim();
    if (namePart) parsedName = namePart;
  }

  const id = todayRoster?.shiftId || matchedShift?.id || currentUser?.shiftId || 'gen';
  const name = todayRoster?.shiftName || matchedShift?.name || parsedName || (currentUser?.shift && !currentUser.shift.includes('Regular Shift') ? currentUser.shift.split('(')[0].trim() : 'General');
  const start = todayRoster?.shiftStart || matchedShift?.start || parsedStart || currentUser?.shiftStart || '09:00';
  const end = todayRoster?.shiftEnd || matchedShift?.end || parsedEnd || currentUser?.shiftEnd || '18:00';

  // Grace period evaluation:
  // If matched shift, roster, or employee has 'always', it is flexible grace.
  // Shift configuration grace takes precedence over stale employee record defaults.
  let rawGrace = '15';
  if (todayRoster?.graceTime) {
    rawGrace = String(todayRoster.graceTime);
  } else if (matchedShift?.graceTime) {
    rawGrace = String(matchedShift.graceTime);
  } else if (currentUser?.graceTime) {
    rawGrace = String(currentUser.graceTime);
  }

  const isFlexibleGrace =
    rawGrace === 'always' ||
    matchedShift?.graceTime === 'always' ||
    todayRoster?.graceTime === 'always';

  const afternoonGraceTime = String(
    todayRoster?.afternoonGraceTime || matchedShift?.afternoonGraceTime || currentUser?.afternoonGraceTime || '15'
  );

  const allowHalfDayLogin =
    (todayRoster?.allowHalfDayLogin ?? matchedShift?.allowHalfDayLogin ?? currentUser?.allowHalfDayLogin) !== false;

  const halfDayLoginTime =
    todayRoster?.halfDayLoginTime || matchedShift?.halfDayLoginTime || currentUser?.halfDayLoginTime || '12:00';

  const formattedShiftName = /shift/i.test(name) ? name : `${name} Shift`;
  const displayText = `${formattedShiftName} (${start} - ${end})`;
  const graceDisplayText = isFlexibleGrace
    ? 'Flexible (Always)'
    : `${rawGrace} mins (Morning) • ${afternoonGraceTime} mins (Afternoon)`;

  return {
    id,
    name,
    start,
    end,
    graceTime: isFlexibleGrace ? 'always' : rawGrace,
    afternoonGraceTime,
    allowHalfDayLogin,
    halfDayLoginTime,
    isFlexibleGrace,
    isFromRoster: Boolean(todayRoster),
    isOff: false,
    date: localToday,
    displayText,
    graceDisplayText,
  };
}
