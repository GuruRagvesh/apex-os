/**
 * HR Management -> Attendance monthly register must match the monthly
 * attendance report (owner decision of 7 Dec 2026).
 *
 * The report is built here by the real assembler (assembleMonthlyAttendanceReport)
 * from synthetic facts, then handed to the HR register exactly as the service
 * does. Every HR figure must equal the report's own column for that person.
 *
 * September 2026: 30 days, Sundays (6, 13, 20, 27) off, so 26 working days.
 * Synthetic people (no real data):
 *   TE-981  present every working day; an ABSENT row stored on Sunday 13 Sep
 *           (a calendar day off). Report rule AT-4/AT-10: Needs Review.
 *   TE-982  present every working day, and worked Sunday 20 Sep (a weekly-off
 *           row with punches). Report rule AT-6: counts toward Present Days.
 *   TE-983  present every working day except Thursday 10 Sep, which has no
 *           stored row. Report rule AT-3/AT-5: a working day, Needs Review.
 *   TE-984  a mixed month: late, half day, paid leave, unpaid leave, absent.
 */
import { assembleMonthlyAttendanceReport, monthDates } from '../../src/modules/platform/attendance/console/export/report-assembler';
import type { ReportOfficialDay, ReportSourceFacts } from '../../src/modules/platform/attendance/console/export/report-model';
import {
  attendancePct,
  computeAttendanceTab,
  computeMonthlyRegister,
  dayCodeOf,
  monthlyPopulation,
  type AttDay,
  type AttPerson,
} from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.compute';

const MONTH = '2026-09';
const TODAY = '2026-12-04';
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ist = (date: string, hm: string) => new Date(`${date}T${hm}:00.000+05:30`);
const DATES = monthDates(MONTH);
const isSunday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
const WORKING = DATES.filter((x) => !isSunday(x));

const PEOPLE: Array<{ id: string; code: string }> = [
  { id: 'u-981', code: 'TE-981' },
  { id: 'u-982', code: 'TE-982' },
  { id: 'u-983', code: 'TE-983' },
  { id: 'u-984', code: 'TE-984' },
];

function person(id: string, code: string): AttPerson {
  return {
    id,
    name: `Example ${code}`,
    employeeCode: code,
    isActive: true,
    role: 'EMPLOYEE',
    employmentType: 'Full-time',
    gender: null,
    dateOfBirth: null,
    joiningDate: d('2024-01-01'),
    lastWorkingDate: null,
    employmentState: 'ACTIVE',
    scheduledActivationOn: null,
    department: { id: 'dept-x', name: 'Dept X' },
    employmentPeriods: [{ startDate: d('2024-01-01'), endDate: null, probationStatus: null }],
  } as AttPerson;
}

function official(userId: string, date: string, over: Partial<ReportOfficialDay> = {}): ReportOfficialDay {
  return {
    userId,
    businessDate: date,
    status: 'PRESENT',
    evaluationState: 'FINALIZED',
    calculationReason: null,
    exceptionFlags: [],
    punchInAt: ist(date, '09:25'),
    punchOutAt: ist(date, '18:40'),
    workedMinutes: 555,
    breakMinutes: 0,
    lateMinutes: 0,
    leaveDeducted: 0,
    lwpDeducted: 0,
    revision: 1,
    lastRegularizationId: null,
    leaveRequestId: null,
    ...over,
  };
}

const absentOn = { status: 'ABSENT', punchInAt: null, punchOutAt: null, workedMinutes: 0 };

function buildOfficial(): ReportOfficialDay[] {
  const rows: ReportOfficialDay[] = [];
  for (const date of WORKING) {
    rows.push(official('u-981', date));
    rows.push(official('u-982', date));
    if (date !== '2026-09-10') rows.push(official('u-983', date));
    if (date === '2026-09-02') rows.push(official('u-984', date, { status: 'LATE', lateMinutes: 20, punchInAt: ist(date, '09:50') }));
    else if (date === '2026-09-03') rows.push(official('u-984', date, { status: 'HALF_DAY', punchOutAt: ist(date, '14:00'), workedMinutes: 270 }));
    else if (date === '2026-09-04') rows.push(official('u-984', date, { status: 'LEAVE', calculationReason: 'APPROVED_LEAVE', leaveDeducted: 1, punchInAt: null, punchOutAt: null, workedMinutes: 0, leaveRequestId: 'lv-984-paid' }));
    else if (date === '2026-09-05') rows.push(official('u-984', date, { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, punchInAt: null, punchOutAt: null, workedMinutes: 0, leaveRequestId: 'lv-984-unpaid' }));
    else if (date === '2026-09-07') rows.push(official('u-984', date, absentOn));
    else rows.push(official('u-984', date));
  }
  // TE-981: an absence stored on a calendar day off.
  rows.push(official('u-981', '2026-09-13', absentOn));
  // TE-982: the weekly-off row for a Sunday they worked.
  rows.push(official('u-982', '2026-09-20', { status: 'WEEKLY_OFF', punchInAt: null, punchOutAt: null, workedMinutes: 0 }));
  return rows;
}

function facts(): ReportSourceFacts {
  return {
    month: MONTH,
    today: TODAY,
    generatedAt: new Date(`${TODAY}T06:00:00Z`),
    timezone: 'Asia/Kolkata',
    financialYear: '2026-2027',
    scope: 'COMPANY',
    departmentName: null,
    calendarResolved: true,
    employees: PEOPLE.map((p) => ({
      userId: p.id,
      employeeCode: p.code,
      name: `Example ${p.code}`,
      department: 'Dept X',
      designation: null,
      employmentType: 'Full-time',
      joiningDate: '2024-01-01',
      lastWorkingDate: null,
    })),
    profiles: PEOPLE.map((p) => ({
      userId: p.id,
      effectiveFrom: '2026-04-01',
      effectiveTo: null,
      category: 'REGULAR_EMPLOYEE',
      attendanceRequired: true,
      requiredPresenceMinutes: 540,
    })),
    calendar: DATES.map((date) => ({
      businessDate: date,
      isWorkingDay: !isSunday(date),
      reason: isSunday(date) ? 'SUNDAY' : 'WORKING',
      holidayName: null,
    })),
    official: buildOfficial(),
    leaves: [
      { id: 'lv-984-paid', userId: 'u-984', type: 'CASUAL', status: 'APPROVED', approvalStage: null, isHalfDay: false, dates: ['2026-09-04'] },
      { id: 'lv-984-unpaid', userId: 'u-984', type: 'UNPAID', status: 'APPROVED', approvalStage: null, isHalfDay: false, dates: ['2026-09-05'] },
    ],
    compOff: [],
    corrections: [],
    sessions: [],
    meetings: [],
    // TE-982 punched in and out on Sunday 20 Sep.
    punches: [
      { userId: 'u-982', businessDate: '2026-09-20', type: 'PUNCH_IN', at: ist('2026-09-20', '10:00') },
      { userId: 'u-982', businessDate: '2026-09-20', type: 'PUNCH_OUT', at: ist('2026-09-20', '15:00') },
    ],
  };
}

/** Stored rows as HR reads them (only the shift label and "processed" come from these). */
function storedDays(): AttDay[] {
  return buildOfficial().map((o) => ({
    userId: o.userId,
    date: o.businessDate,
    status: o.status,
    evaluationState: o.evaluationState,
    punchInAt: o.punchInAt,
    punchOutAt: o.punchOutAt,
    workedMinutes: o.workedMinutes,
    lateMinutes: o.lateMinutes,
    leaveDeducted: o.leaveDeducted,
    lwpDeducted: o.lwpDeducted,
    calculationReason: o.calculationReason,
    exceptionFlags: [],
    shiftPolicyId: 's1',
  })) as AttDay[];
}

const report = assembleMonthlyAttendanceReport(facts());
const people = PEOPLE.map((p) => person(p.id, p.code));
const filters = { departmentId: null, type: null, search: null };
const register = computeMonthlyRegister({
  scope: 'COMPANY',
  month: MONTH,
  today: TODAY,
  filters,
  people,
  exits: [],
  days: storedDays(),
  shifts: [{ id: 's1', startTime: '09:30', endTime: '18:30', minimumWorkingMinutes: 540 }],
  closeStatus: null,
  canDownloadReport: true,
  generatedAt: 'x',
  report,
});
const hr = (code: string) => register.rows.find((r) => r.employeeCode === code)!;
const rep = (code: string) => report.monthlySummaryRows.find((r) => r.values.employeeId === code)!.values;

describe('HR monthly register = monthly attendance report', () => {
  it('A. an absence stored on a calendar day off is Needs Review, not a no-show or a working day (TE-981)', () => {
    expect(hr('TE-981')).toMatchObject({ workingDays: 26, present: 26, noShow: 0, unresolved: 1, attendancePct: null });
    expect(hr('TE-981').codes[12]).toBe('?');
    expect(rep('TE-981')).toMatchObject({ workingDays: 26, presentDays: 26, absentDays: 0, unresolvedDays: 1, attendancePercent: null });
  });

  it('B. a worked weekly off counts toward Present days (TE-982)', () => {
    expect(hr('TE-982')).toMatchObject({ workingDays: 26, present: 27, noShow: 0, unresolved: 0, attendancePct: 100 });
    expect(hr('TE-982').codes[19]).toBe('P');
    expect(rep('TE-982')).toMatchObject({ workingDays: 26, presentDays: 27 });
  });

  it('C. a working day with no stored row still counts as a working day, unresolved, % blank (TE-983)', () => {
    expect(hr('TE-983')).toMatchObject({ workingDays: 26, present: 25, unresolved: 1, attendancePct: null });
    expect(hr('TE-983').codes[9]).toBe('?');
    expect(rep('TE-983')).toMatchObject({ workingDays: 26, unresolvedDays: 1, attendancePercent: null });
  });

  it('the whole month: every HR total equals the report column, for every person', () => {
    expect(register.rows.map((r) => r.employeeCode).sort()).toEqual(PEOPLE.map((p) => p.code).sort());
    for (const row of register.rows) {
      const v = rep(row.employeeCode!);
      const pct = typeof v.attendancePercent === 'number' ? Math.round(v.attendancePercent * 1000) / 10 : null;
      expect({
        workingDays: row.workingDays,
        present: row.present,
        halfDays: row.halfDays,
        noShow: row.noShow,
        unpaidLeave: row.unpaidLeave,
        leaveTotal: row.paidLeave + row.unpaidLeave,
        holidays: row.holidays,
        weeklyOffs: row.weeklyOffs,
        lateDays: row.lateDays,
        shortDays: row.shortDays,
        unresolved: row.unresolved,
        attendancePct: row.attendancePct,
      }).toEqual({
        workingDays: v.workingDays,
        present: v.presentDays,
        halfDays: v.halfDays,
        noShow: v.absentDays,
        unpaidLeave: v.lwpDays,
        leaveTotal: v.leaveDays,
        holidays: v.holidayDays,
        weeklyOffs: v.weeklyOffDays,
        lateDays: v.lateDays,
        shortDays: v.daysBelowNineHours,
        unresolved: v.unresolvedDays,
        attendancePct: pct,
      });
      // Every day code is the report's day state for that date.
      const daily = report.dailyRows.filter((r) => r.userId === row.personId);
      expect(row.codes).toEqual(DATES.map((date) => dayCodeOf(daily.find((r) => r.businessDate === date)?.values.attendanceStatus)));
    }
  });

  it('the mixed month reads as the report does (TE-984)', () => {
    expect(hr('TE-984')).toMatchObject({ workingDays: 26, halfDays: 1, paidLeave: 1, unpaidLeave: 1, noShow: 1, lateDays: 1 });
    expect(hr('TE-984').codes.slice(1, 7)).toEqual(['P', 'HD', 'L', 'LWP', 'WO', 'A']);
  });

  it('lists exactly the people the filters select, and nobody the report has but HR does not', () => {
    expect(monthlyPopulation({ month: MONTH, today: TODAY, people, exits: [], filters: { ...filters, search: '983' } })).toEqual(['u-983']);
    const narrowed = computeMonthlyRegister({
      scope: 'COMPANY', month: MONTH, today: TODAY, filters: { ...filters, search: '983' }, people, exits: [], days: storedDays(),
      shifts: [], closeStatus: null, canDownloadReport: true, generatedAt: 'x', report,
    });
    expect(narrowed.rows.map((r) => r.employeeCode)).toEqual(['TE-983']);
  });

  it('day codes: every report state maps, and none is work from home', () => {
    expect(['Present', 'Late', 'Short Hours', 'Holiday Worked'].map(dayCodeOf)).toEqual(['P', 'P', 'P', 'P']);
    expect(['Half Day', 'Absent', 'Approved Leave', 'LWP / Unpaid Leave', 'Weekly Off', 'Holiday', 'Needs Review / Unresolved'].map(dayCodeOf)).toEqual([
      'HD', 'A', 'L', 'LWP', 'WO', 'H', '?',
    ]);
    expect(['Not Yet Joined', 'Post Employment', 'Future / Not Yet Applicable', 'Attendance Not Required'].map(dayCodeOf)).toEqual(['', '', '', '']);
  });
});

describe('HR Analytics tiles and trend = monthly attendance report (owner decision 7 Dec 2026)', () => {
  const tab = computeAttendanceTab({
    scope: 'COMPANY',
    today: TODAY,
    fyStartMonth: 4,
    fromMonth: MONTH,
    toMonth: MONTH,
    filters,
    people,
    exits: [],
    days: storedDays(),
    reportDays: report.dailyRows,
    rangeCorrections: [],
    corrections: [],
    leaves: [],
    monthClose: new Map(),
    dateOf: (x) => x.toISOString().slice(0, 10),
    generatedAt: 'x',
  });
  const col = (key: string) => report.monthlySummaryRows.reduce((n, r) => n + (typeof r.values[key] === 'number' ? (r.values[key] as number) : 0), 0);

  it('every tile total equals the sum of the report column for the month', () => {
    const t = tab.kpis.total;
    expect({
      expected: t.expected,
      eligible: t.eligible,
      halfDays: t.halfDays,
      noShow: t.noShow,
      unpaidLeave: t.unpaidLeave,
      leaveTotal: t.paidLeave + t.unpaidLeave,
      late: t.late,
      shortDays: t.shortDays,
      toCheck: t.toCheck,
      people: t.people,
    }).toEqual({
      expected: col('workingDays'),
      eligible: col('eligibleWorkingDays'),
      halfDays: col('halfDays'),
      noShow: col('absentDays'),
      unpaidLeave: col('lwpDays'),
      leaveTotal: col('leaveDays'),
      late: col('lateDays'),
      shortDays: col('daysBelowNineHours'),
      toCheck: col('unresolvedDays'),
      people: PEOPLE.length,
    });
    // Days in are the report's Present column; Present Days adds worked holidays/weekly offs on top.
    expect(t.inDays).toBe(report.dailyRows.reduce((n, r) => n + (typeof r.values.present === 'number' ? r.values.present : 0), 0));
    expect(t.inDays + report.dailyRows.filter((r) => r.values.attendanceStatus === 'Holiday Worked').length).toBe(col('presentDays'));
  });

  it('the trend bucket for the month is the same total', () => {
    expect(tab.trend.buckets).toHaveLength(1);
    expect(tab.trend.buckets[0].agg).toEqual(tab.kpis.total);
  });

  it("each person's attendance % equals the report's, where the report shows one", () => {
    const best = tab.leaders.find((l) => l.key === 'bestAttendance')!.rows;
    const lowest = tab.leaders.find((l) => l.key === 'lowestAttendance')!.rows;
    for (const row of [...best, ...lowest]) {
      const v = report.monthlySummaryRows.find((r) => r.userId === row.personId)!.values;
      if (typeof v.attendancePercent === 'number') expect(row.value).toBe(Math.round(v.attendancePercent * 1000) / 10);
    }
    // TE-984 by hand: 22 in, 1 half day, 1 absent (paid and unpaid leave not counted) = 22.5 / 24.
    expect(rep('TE-984')).toMatchObject({ eligibleWorkingDays: 24, attendancePercent: 0.9375 });
    expect(best.concat(lowest).find((r) => r.name === 'Example TE-984')?.value).toBe(93.8);
    expect(attendancePct({ eligible: 24, inDays: 22, halfDays: 1 })).toBeCloseTo(93.75, 5);
  });

  it('TE-981/982/983: the off-day absence and the missing row are to check, never no-shows; the worked Sunday is not a working day', () => {
    const t = tab.kpis.total;
    expect(t.toCheck).toBe(2); // TE-981 13 Sep, TE-983 10 Sep
    expect(t.noShow).toBe(1); // TE-984 7 Sep only
    expect(t.expected).toBe(4 * 26);
  });
});
