import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  bucketLabel,
  calendarWarning,
  chartPoints,
  employeeNote,
  formatClockMinutes,
  formatCount,
  formatDurationMinutes,
  formatPercent,
  kpis,
  metricRows,
  periodBadge,
  qualityItems,
  rangeCaption,
  sampleNote,
  sortEmployees,
} from '../../../frontend/components/attendance/analytics-presentation';
import { toParams } from '../../../frontend/components/attendance/analytics-types';
import type {
  AnalyticsDataQuality,
  AnalyticsEmployeeRow,
  AnalyticsSummary,
  AnalyticsTimeMetrics,
  CompanyAttendanceAnalytics,
} from '../../../frontend/components/attendance/analytics-types';

/**
 * What the analytics screen is allowed to say.
 *
 * FIXTURES AVOID EVERY ROUND NUMBER. 552 minutes of presence against 511 of
 * work and 41 of break; an attendance figure of 87.5% that is NOT the ratio of
 * any other pair on the card; a department with no name. A screen that quietly
 * recomputed a rate from the counts beside it would agree with the server on a
 * tidy fixture and disagree on this one.
 *
 * The rule under test: every percentage is the server's, and every percentage
 * is displayed with the population it was measured against.
 */

const summary = (over: Partial<AnalyticsSummary> = {}): AnalyticsSummary => ({
  employees: 9,
  employeesNotApplicable: 1,
  employeesEmploymentUnresolved: 1,
  eligibleEmployeeDays: 63,
  attendanceDenominator: 56,
  presentDays: 47,
  onTimeDays: 39,
  lateDays: 8,
  halfDays: 3,
  absentDays: 2,
  leaveDays: 7,
  lwpDays: 1,
  shortfallDays: 4,
  needsReviewDays: 5,
  noRecordDays: 6,
  missingPunchInDays: 2,
  missingPunchOutDays: 3,
  leaveUnits: 7.5,
  lwpUnits: 1,
  attendancePercent: 86.61,
  onTimePercent: 82.98,
  latePercent: 17.02,
  requiredHoursCompletionPercent: 92,
  halfDayPercent: 5.36,
  ...over,
});

const metrics = (over: Partial<AnalyticsTimeMetrics> = {}): AnalyticsTimeMetrics => ({
  averagePunchInMinutes: 617, // 10:17
  medianPunchInMinutes: 611,
  averagePunchOutMinutes: 1169, // 19:29
  medianPunchOutMinutes: 1163,
  averageOfficePresenceMinutes: 552,
  averageEffectiveWorkMinutes: 511,
  averageBreakMinutes: 41,
  sampleSize: 38,
  ...over,
});

const quality = (over: Partial<AnalyticsDataQuality> = {}): AnalyticsDataQuality => ({
  missingPunchIn: 2, missingPunchOut: 3, needsReview: 5, noRecord: 6,
  pendingRegularizations: 4, manualRecoveries: 2, importedCorrections: 9,
  regularizedDays: 3, employeesMissingJoiningDate: 1,
  employeesEmploymentCategoryUnresolved: 2, calendarConflicts: 1,
  calendarResolved: true,
  ...over,
});

const employeeRow = (over: Partial<AnalyticsEmployeeRow> = {}): AnalyticsEmployeeRow => ({
  userId: 'emp-a', name: 'Asha Rao', employeeId: 'TE-0412',
  departmentId: 'dept-platform', departmentName: 'Platform',
  managerLabel: 'TE-0100', category: 'REGULAR_EMPLOYEE',
  eligibleDays: 7, attendanceDenominator: 6,
  presentDays: 6, onTimeDays: 5, lateDays: 1, lateExemptedDays: 0,
  halfDays: 0, absentDays: 0, leaveDays: 1, lwpDays: 0,
  shortfallDays: 1, needsReviewDays: 0, noRecordDays: 0,
  missingPunchInDays: 0, missingPunchOutDays: 0, regularizedDays: 0,
  leaveUnits: 1, lwpUnits: 0,
  attendancePercent: 100, onTimePercent: 83.33, requiredHoursCompletionPercent: 83.33,
  averagePunchInMinutes: 617, averagePunchOutMinutes: 1169,
  averageOfficePresenceMinutes: 552, averageEffectiveWorkMinutes: 511,
  employmentUnresolved: false, notApplicable: false,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('formatting refuses to turn nothing into zero', () => {
  it('1. a null percentage is a dash, never 0%', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(86.61)).toBe('86.61%');
  });

  it('2. durations read as "9h 12m", padded', () => {
    expect(formatDurationMinutes(552)).toBe('9h 12m');
    expect(formatDurationMinutes(511)).toBe('8h 31m');
    expect(formatDurationMinutes(600)).toBe('10h 00m');
    expect(formatDurationMinutes(41)).toBe('41m');
    expect(formatDurationMinutes(null)).toBe('—');
  });

  it('3. clock minutes read as wall time', () => {
    expect(formatClockMinutes(617)).toBe('10:17');
    expect(formatClockMinutes(1169)).toBe('19:29');
    expect(formatClockMinutes(null)).toBe('—');
  });

  it('4. a missing count is a dash, and a real zero is a zero', () => {
    expect(formatCount(null)).toBe('—');
    expect(formatCount(undefined)).toBe('—');
    expect(formatCount(0)).toBe('0');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('every KPI carries the population it was measured against', () => {
  it('5. EVERY CARD STATES A DENOMINATOR', () => {
    for (const kpi of kpis(summary())) {
      expect({ key: kpi.key, hasDenominator: kpi.denominator.length > 0 })
        .toEqual({ key: kpi.key, hasDenominator: true });
    }
  });

  it('6. ATTENDANCE AND ON-TIME NAME DIFFERENT POPULATIONS', () => {
    const cards = kpis(summary());
    const attendance = cards.find((k) => k.key === 'attendance')!;
    const onTime = cards.find((k) => k.key === 'onTime')!;
    // Eligible days minus approved leave, versus recorded arrivals. Two
    // different numbers, and a reader subtracting one rate from the other
    // needs to be able to see that they cannot.
    expect(attendance.denominator).toMatch(/eligible days/);
    expect(attendance.denominator).toMatch(/approved leave excluded/);
    expect(onTime.denominator).toMatch(/recorded arrivals/);
    expect(attendance.denominator).not.toBe(onTime.denominator);
  });

  it('7. THE VALUES ARE THE SERVER’S, NOT RECOMPUTED FROM THE COUNTS BESIDE THEM', () => {
    // The fixture's attendancePercent deliberately is NOT presentDays over
    // attendanceDenominator: the server applies half-day credit. A screen
    // recomputing it would print 83.93% where the server said 86.61%.
    const cards = kpis(summary());
    expect(cards.find((k) => k.key === 'attendance')!.value).toBe('86.61%');
    expect(cards.find((k) => k.key === 'attendance')!.value).not.toBe('83.93%');
  });

  it('8. a null rate renders as a dash on the card too', () => {
    const cards = kpis(summary({ attendancePercent: null, onTimePercent: null }));
    expect(cards.find((k) => k.key === 'attendance')!.value).toBe('—');
    expect(cards.find((k) => k.key === 'onTime')!.value).toBe('—');
  });

  it('9. NEEDS REVIEW SAYS IT IS NOT AN ABSENCE, on the card itself', () => {
    const card = kpis(summary()).find((k) => k.key === 'needsReview')!;
    expect(card.denominator).toMatch(/not counted as absence/i);
    // And the absent card counts only absences.
    expect(kpis(summary()).find((k) => k.key === 'absent')!.value).toBe('2');
  });

  it('10. no card asserts a pay consequence', () => {
    for (const kpi of kpis(summary())) {
      const text = `${kpi.label} ${kpi.denominator}`;
      expect(text).not.toMatch(/salary|payroll|deduction|wage|₹/i);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('presence and effective work stay apart', () => {
  it('11. THEY ARE SEPARATE ROWS WITH DIFFERENT VALUES', () => {
    const rows = metricRows(metrics());
    const presence = rows.find((r) => r.key === 'presence')!;
    const work = rows.find((r) => r.key === 'work')!;
    expect(presence.value).toBe('9h 12m');
    expect(work.value).toBe('8h 31m');
    expect(presence.value).not.toBe(work.value);
  });

  it('12. THE PRESENCE ROW STATES THAT BREAKS ARE NOT DEDUCTED', () => {
    const presence = metricRows(metrics()).find((r) => r.key === 'presence')!;
    expect(presence.hint).toMatch(/breaks are not deducted/i);
    // 552 - 41 is exactly 511, the work figure, so only checking the number
    // itself can tell a break-subtracted presence from the right one.
    expect(presence.value).not.toBe(formatDurationMinutes(552 - 41));
  });

  it('13. medians are shown beside the averages, not instead of them', () => {
    const rows = metricRows(metrics());
    expect(rows.find((r) => r.key === 'in')!.value).toBe('10:17');
    expect(rows.find((r) => r.key === 'in')!.hint).toBe('median 10:11');
  });

  it('14. the sample note says half-punched days were excluded, not zeroed', () => {
    expect(sampleNote(metrics())).toMatch(/38 employee-days/);
    expect(sampleNote(metrics())).toMatch(/excluded, not counted as zero/i);
    expect(sampleNote(metrics({ sampleSize: 0 }))).toMatch(/no employee-day/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('period state distinguishes declared from actually sealed', () => {
  const period = (over: any = {}) => ({
    month: '2026-07', status: 'FINALIZED' as const, finalizedAt: '2026-08-02T00:00:00.000Z',
    recordedDays: 21, lockedDays: 21, sealed: true, ...over,
  });

  it('15. A SEALED MONTH SAYS ITS FIGURES CANNOT CHANGE', () => {
    const badge = periodBadge(period());
    expect(badge.tone).toBe('sealed');
    expect(badge.detail).toMatch(/cannot change/i);
  });

  it('16. AN OPEN MONTH SAYS ITS FIGURES STILL CAN', () => {
    const badge = periodBadge(period({ status: 'OPEN', sealed: false, lockedDays: 0 }));
    expect(badge.tone).toBe('open');
    expect(badge.detail).toMatch(/still open/i);
  });

  it('17. FINALIZED BUT UNLOCKED IS A CONFLICT, NOT QUIETLY CALLED CLOSED', () => {
    // HR's declaration and what happened to the rows disagree. Picking the
    // more convenient signal would hide a month that can still move under a
    // badge saying it cannot.
    const badge = periodBadge(period({ sealed: false, lockedDays: 14 }));
    expect(badge.tone).toBe('conflict');
    expect(badge.label).toMatch(/not sealed/i);
    expect(badge.detail).toMatch(/7 of 21/);
  });

  it('18. a month sent to Finance is sealed, and says so in those words', () => {
    expect(periodBadge(period({ status: 'SENT' })).label).toBe('Sent to Finance');
    expect(periodBadge(period({ status: 'REVIEWING', sealed: false })).tone).toBe('open');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('data quality points at records somebody can fix', () => {
  it('19. a clean check still shows its zero', () => {
    const items = qualityItems(quality({ employeesMissingJoiningDate: 0 }));
    const joining = items.find((i) => i.key === 'joiningDate')!;
    expect(joining.value).toBe(0);
    expect(joining.tone).toBe('neutral');
  });

  it('20. master-data gaps are the louder tone, because only HR clears them', () => {
    const items = qualityItems(quality());
    expect(items.find((i) => i.key === 'joiningDate')!.tone).toBe('bad');
    expect(items.find((i) => i.key === 'category')!.tone).toBe('bad');
    expect(items.find((i) => i.key === 'missingPunchIn')!.tone).toBe('warn');
  });

  it('21. AN UNRESOLVED CALENDAR WARNS THAT THE TOTALS ARE TOO HIGH', () => {
    const warning = calendarWarning(quality({ calendarResolved: false }));
    expect(warning).toMatch(/every Sunday counts as a working day/i);
    expect(warning).toMatch(/too high/i);
    expect(calendarWarning(quality())).toBeNull();
  });

  it('22. manual and imported corrections are counted apart', () => {
    const items = qualityItems(quality());
    expect(items.find((i) => i.key === 'manual')!.value).toBe(2);
    expect(items.find((i) => i.key === 'imported')!.value).toBe(9);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the employee table', () => {
  const rows = [
    employeeRow({ userId: 'a', name: 'Asha Rao', attendancePercent: 100 }),
    employeeRow({ userId: 'b', name: 'Vikram Shah', attendancePercent: 72.5 }),
    employeeRow({
      userId: 'c', name: 'Neha Iyer', attendancePercent: null,
      eligibleDays: 0, employmentUnresolved: true,
    }),
  ];

  it('23. A NULL RATE SORTS LAST IN BOTH DIRECTIONS', () => {
    // Treating null as zero would put somebody with no joining date at the
    // bottom of an ascending sort as though they had the worst attendance in
    // the company.
    expect(sortEmployees(rows, 'attendancePercent', 'asc').map((r) => r.userId))
      .toEqual(['b', 'a', 'c']);
    expect(sortEmployees(rows, 'attendancePercent', 'desc').map((r) => r.userId))
      .toEqual(['a', 'b', 'c']);
  });

  it('24. names sort alphabetically, and ties fall back to the name', () => {
    expect(sortEmployees(rows, 'name', 'asc').map((r) => r.name))
      .toEqual(['Asha Rao', 'Neha Iyer', 'Vikram Shah']);
    const tied = [
      employeeRow({ userId: 'x', name: 'Zoya Khan', lateDays: 2 }),
      employeeRow({ userId: 'y', name: 'Amit Roy', lateDays: 2 }),
    ];
    expect(sortEmployees(tied, 'lateDays', 'desc').map((r) => r.name))
      .toEqual(['Amit Roy', 'Zoya Khan']);
  });

  it('25. A ROW WITH NO RATES EXPLAINS WHY, rather than showing a blank', () => {
    expect(employeeNote(employeeRow({ employmentUnresolved: true })))
      .toMatch(/no joining date/i);
    expect(employeeNote(employeeRow({ notApplicable: true })))
      .toMatch(/does not apply/i);
    expect(employeeNote(employeeRow({ eligibleDays: 0 })))
      .toMatch(/no eligible working days/i);
    expect(employeeNote(employeeRow())).toBeNull();
  });

  it('26. sorting never mutates the array it was handed', () => {
    const original = [...rows];
    sortEmployees(rows, 'attendancePercent', 'asc');
    expect(rows).toEqual(original);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('charts and captions', () => {
  it('27. A NULL POINT STAYS NULL so the chart draws a gap, not a crash to zero', () => {
    const points = chartPoints([
      { bucket: '2026-08-10', eligibleEmployeeDays: 2, presentDays: 2, onTimeDays: 2, lateDays: 0, shortfallDays: 0, missingPunchDays: 0, attendancePercent: 100, onTimePercent: 100 },
      { bucket: '2026-08-11', eligibleEmployeeDays: 0, presentDays: 0, onTimeDays: 0, lateDays: 0, shortfallDays: 0, missingPunchDays: 0, attendancePercent: null, onTimePercent: null },
    ]);
    expect(points[1].attendance).toBeNull();
    expect(points[1].attendance).not.toBe(0);
  });

  it('28. bucket labels read as dates, not as wire format', () => {
    expect(bucketLabel('2026-08')).toMatch(/Aug/);
    expect(bucketLabel('2026-08-11')).toMatch(/11/);
    expect(bucketLabel('whatever')).toBe('whatever');
  });

  it('29. THE CAPTION NAMES THE SCOPE AND THE CLAMP', () => {
    const data = {
      range: { from: '2026-08-01', to: '2026-08-21', elapsedThrough: '2026-08-17', days: 21 },
      scope: { isHr: false, restrictedToTeam: true },
      calendar: { workingDaysInRange: 15, elapsedWorkingDays: 11, resolved: true },
    } as CompanyAttendanceAnalytics;
    const caption = rangeCaption(data);
    expect(caption).toMatch(/your team/);
    expect(caption).toMatch(/11 elapsed working days of 15/);
    expect(caption).toMatch(/have not happened yet/);
  });

  it('30. a range entirely in the past says nothing about clamping', () => {
    const data = {
      range: { from: '2026-07-01', to: '2026-07-31', elapsedThrough: '2026-07-31', days: 31 },
      scope: { isHr: true, restrictedToTeam: false },
      calendar: { workingDaysInRange: 22, elapsedWorkingDays: 22, resolved: true },
    } as CompanyAttendanceAnalytics;
    expect(rangeCaption(data)).toMatch(/the company/);
    expect(rangeCaption(data)).not.toMatch(/have not happened/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the request the screen builds', () => {
  it('31. AN UNTICKED FILTER IS ABSENT, not sent as false', () => {
    const params = toParams({ from: '2026-08-01', late: false, shortfall: true });
    expect(params).toEqual({ from: '2026-08-01', shortfall: 'true' });
    expect(params.late).toBeUndefined();
  });

  it('32. empty strings are dropped so a cleared filter does not become one', () => {
    expect(toParams({ departmentId: '', employmentCategory: undefined, granularity: 'week' }))
      .toEqual({ granularity: 'week' });
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Static guards: what the SCREEN is forbidden from doing
// ════════════════════════════════════════════════════════════════════════════

const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const FRONTEND = resolve(__dirname, '../../../frontend');
const read = (rel: string) => stripComments(readFileSync(resolve(FRONTEND, rel), 'utf8'));

const SCREEN = 'components/attendance/AttendanceAnalytics.tsx';
const PURE = 'components/attendance/analytics-presentation.ts';

function queryBlocks(code: string): string[] {
  const blocks: string[] = [];
  const marker = 'useQuery({';
  let at = code.indexOf(marker);
  while (at !== -1) {
    const end = code.indexOf('});', at);
    blocks.push(code.slice(at, end === -1 ? undefined : end));
    at = code.indexOf(marker, at + marker.length);
  }
  return blocks;
}

describe('the screen computes no metric of its own', () => {
  it('33. NO PERCENTAGE IS DERIVED IN THE SCREEN OR THE PRESENTATION MODULE', () => {
    const code = read(SCREEN) + read(PURE);
    // The two shapes a recomputed rate takes: an explicit * 100, or a division
    // by one of the count fields.
    expect(code).not.toMatch(/\*\s*100\b/);
    expect(code).not.toMatch(/\/\s*\w*(eligible|denominator|EmployeeDays)\w*/i);
    expect(code).not.toMatch(/toFixed\(/);
  });

  it('34. NO DENOMINATOR IS ASSEMBLED FROM COUNTS IN THE SCREEN', () => {
    const code = read(SCREEN);
    expect(code).not.toMatch(/attendanceDenominator\s*[-+]/);
    expect(code).not.toMatch(/presentDays\s*\//);
  });

  it('35. BREAK IS NEVER SUBTRACTED FROM PRESENCE', () => {
    const code = read(SCREEN) + read(PURE);
    expect(code).not.toMatch(/-\s*\(?\s*[\w.?[\]]*[Bb]reak(Minutes)?/);
    expect(code).not.toMatch(/averageOfficePresence\w*\s*[:=]\s*[\w.]*workedMinutes/i);
    // NO ARITHMETIC ON A PRESENCE FIGURE AT ALL, whatever is on the other side.
    // An earlier version of this guard only forbade subtracting something
    // NAMED break, so `(row.averageOfficePresenceMinutes ?? 0) - 41` walked
    // straight past it -- a magic number is exactly how a break subtraction
    // would arrive in practice. Presence is the server's figure; the screen
    // formats it and does nothing else to it.
    expect(code).not.toMatch(/PresenceMinutes\s*[-+*/]/);
    expect(code).not.toMatch(/PresenceMinutes[^)\n]*\)\s*[-+*/]\s*[\w(]/);
  });

  it('36. no arrival time, shift length or grace period is written into either file', () => {
    for (const file of [SCREEN, PURE]) {
      const code = read(file);
      expect({ file, m: code.match(/\b(09:30|9:30|18:30|10:30)\b/) }).toEqual({ file, m: null });
      expect({ file, m: code.match(/\b540\b|\b1110\b|\b525\b/) }).toEqual({ file, m: null });
    }
  });

  it('37. no salary, payroll or shadow figure appears', () => {
    const code = read(SCREEN) + read(PURE);
    expect(code).not.toMatch(/salary|payroll|wages?\b|₹|\bCTC\b/i);
    // VNext candidate results are not authoritative and must not be shown at
    // all, let alone as official.
    expect(code).not.toMatch(/shadow|candidate|vnext/i);
  });

  it('38. no raw evidence or PII reaches an analytics screen', () => {
    const code = read(SCREEN) + read(PURE);
    expect(code).not.toMatch(/latitude|longitude|accuracyMeters|photoUrl|deviceId|geofence/i);
  });

  it('39. NO RAW ENUM IS RENDERED AS A LABEL', () => {
    const code = read(SCREEN);
    // The one place an enum reaches the user is the category dropdown, and it
    // is humanised there.
    expect(code).toMatch(/replaceAll\('_', ' '\)/);
    expect(code).not.toMatch(/>\{[^}]*MANAGEMENT_EXEMPT/);
  });
});

describe('the screen asks, and never assumes, who may look', () => {
  it('40. the analytics read waits for its viewer and carries them in the key', () => {
    const code = read(SCREEN);
    const block = queryBlocks(code).find((b) => b.includes('companyAnalytics'));
    expect(block).toBeDefined();
    expect(block).toMatch(/enabled:\s*Boolean\(viewerId\)/);
    expect(block).toMatch(/companyAnalytics\(\s*viewerId\s*,/);
    expect(code).not.toMatch(/\[\s*'attendance-analytics-company'/);
  });

  it('41. THE KEY FACTORY ACTUALLY PUTS THE VIEWER IN THE RETURNED ARRAY', () => {
    const factory = readFileSync(resolve(FRONTEND, 'lib/workday-status-keys.ts'), 'utf8');
    const at = factory.indexOf('companyAnalytics: (');
    expect(at).toBeGreaterThan(-1);
    const body = factory.slice(at, factory.indexOf('as const', at));
    expect(body).toContain("viewerId ?? 'anonymous'");
    expect(body).toContain('filterKey');
  });

  it('42. NO ROLE IS INSPECTED IN THE SCREEN', () => {
    const code = read(SCREEN);
    // Company analytics is exactly where a frontend role check turns into a
    // data leak the moment it disagrees with the server.
    expect(code).not.toMatch(/role\s*===|isHR\b|isAdmin|ROLES\./);
    // isHr from the RESPONSE is a statement of what came back, not a gate.
    expect(code).not.toMatch(/if\s*\([^)]*scope\.isHr/);
  });

  it('43. a refusal is shown as a refusal, not as an empty dashboard', () => {
    const code = read(SCREEN);
    expect(code).toMatch(/403/);
    expect(code).toMatch(/do not have access/i);
  });
});

describe('the screen states what it cannot know', () => {
  it('44. THE UNRESOLVED-CALENDAR WARNING IS RENDERED, not merely computed', () => {
    const code = read(SCREEN);
    expect(code).toMatch(/calendarWarning\(/);
    // ASSERTED ON THE GATE, NOT ON THE WORD APPEARING SOMEWHERE. The first
    // version of this guard checked that "calendarNote" was present in the
    // file, which `{false && calendarNote && (` satisfies perfectly while
    // rendering nothing. The value itself must be the whole condition.
    expect(code).toMatch(/\{calendarNote && \(/);
    expect(code).not.toMatch(/\{\s*(false|true)\s*&&/);
  });

  it('45. A DAY FILTER SAYS THE RATES STILL DESCRIBE THE WHOLE PERIOD', () => {
    const code = read(SCREEN);
    expect(code).toMatch(/not only the matching days/i);
  });

  it('46. the employee table links out rather than rebuilding the employee dashboard', () => {
    const code = read(SCREEN);
    expect(code).toMatch(/\/users\/\$\{row\.userId\}\/profile/);
    expect(code).not.toMatch(/EmployeeAttendanceDashboard/);
  });
});
