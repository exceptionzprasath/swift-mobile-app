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
  displayText: string;
  graceDisplayText: string;
}

/**
 * Resolves the active shift for an employee by evaluating:
 * 1. Today's assigned Roster schedule (highest priority)
 * 2. The employee's assigned shiftId matched against company configured shifts
 * 3. The employee's profile shift string / timings
 * 4. Company default shift or General Shift fallback
 */
export function resolveEmployeeShift(
  currentUser: any,
  companyConfig: any,
  roster: any[] = []
): ResolvedShift {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const todayRoster = (roster || []).find(
    (r: any) =>
      (r.employeeId === currentUser?.id ||
        (currentUser?.empCode && (r.empCode === currentUser.empCode || r.employeeId === currentUser.empCode)) ||
        (currentUser?.name && r.employeeName === currentUser.name)) &&
      (r.date === todayStr || r.date === localToday)
  );

  const shiftList: any[] = companyConfig?.shifts || [];
  let effectiveShiftId = todayRoster?.shiftId || currentUser?.shiftId || 'gen';

  const baseShift = shiftList.find((s: any) => s.id === currentUser?.shiftId) || shiftList.find((s: any) => s.id === 'gen') || shiftList[0];
  if (now.getDay() === 6 && baseShift?.isSaturdayWorking !== false && effectiveShiftId === 'off' && (!todayRoster?.shiftName || todayRoster?.shiftName === 'Weekly Off')) {
    effectiveShiftId = baseShift?.id || 'gen';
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

  const displayText = `${name} Shift (${start} - ${end})`;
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
    displayText,
    graceDisplayText,
  };
}
