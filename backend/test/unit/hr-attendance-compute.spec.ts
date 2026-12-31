/**
 * HR Management -> Attendance: the counting rules on a small hand-counted set
 * of synthetic people and days. No database.
 *
 * Today Friday 2026-12-04, financial year starts in April.
 *   A Full time, Female, Dept One
 *   B Full time, Male, Dept One
 *   C role INTERN, Dept Two
 */
import {
  addReportDay,
  attendancePct,
  computeAttendanceTab,
  computeDailyRegister,
  computeRequests,
  dailyExportRows,
  dailyStatus,
  listedOnDay,
  monthlyPopulation,
  emptyAgg,
  hm,
  leaveSplit,
  safeCell,
  type AnalyticsInput,
  type AttDay,
  type AttPerson,
  type CorrectionInput,
  type LeaveInput,
} from '../../src/modules/platform/hr-analytics/attendance/hr-attendance.compute';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const at = (s: string) => new Date(`${s}:00.000+05:30`);
const D1 = { id: 'd1', name: 'Dept One' };
const D2 = { id: 'd2', name: 'Dept Two' };
const TODAY = '2026-12-04';

function person(id: string, over: Partial<AttPerson> = {}): AttPerson {
  return {
    id,
    name: `Person ${id}`,
    employeeCode: `E-${id}`,
    isActive: true,
    role: 'EMPLOYEE',
    employmentType: 'Full-time',
    gender: null,
    dateOfBirth: null,
    joiningDate: d('2024-01-01'),
    lastWorkingDate: null,
    employmentState: 'ACTIVE',
    scheduledActivationOn: null,
    department: D1,
    employmentPeriods: [{ startDate: d('2024-01-01'), endDate: null, probationStatus: null }],
    ...over,
  };
}

function day(userId: string, date: string, over: Partial<AttDay> = {}): AttDay {
  return {
    userId,
    date,
    status: 'PRESENT',
    evaluationState: 'FINALIZED',
    punchInAt: at(`${date}T09:25`),
    punchOutAt: at(`${date}T18:40`),
    workedMinutes: 555,
    lateMinutes: 0,
    leaveDeducted: 0,
    lwpDeducted: 0,
    calculationReason: null,
    exceptionFlags: [],
    shiftPolicyId: 's1',
    ...over,
  };
}

const PEOPLE = [person('A', { gender: 'Female' }), person('B', { gender: 'Male' }), person('C', { role: 'INTERN', department: D2 })];
const SHIFTS = [{ id: 's1', startTime: '09:30', endTime: '18:30', minimumWorkingMinutes: 540 }];

// November 2026, hand-counted:
//  A: 3 working days in (one late 12 min, one short 480 min), 1 weekly off
//  B: 1 in, 1 no-show (ABSENT), 1 approved unpaid leave (LWP), 1 paid leave
//  C: 1 in with no punch-out (missing out), 1 to check (MISSING_PUNCH, no punch-in)
const NOV: AttDay[] = [
  day('A', '2026-11-02'),
  day('A', '2026-11-03', { status: 'LATE', lateMinutes: 12, punchInAt: at('2026-11-03T09:52') }),
  day('A', '2026-11-04', { workedMinutes: 480 }),
  day('A', '2026-11-08', { status: 'WEEKLY_OFF', punchInAt: null, punchOutAt: null, workedMinutes: 0 }),
  day('B', '2026-11-02'),
  day('B', '2026-11-03', { status: 'ABSENT', punchInAt: null, punchOutAt: null, workedMinutes: 0 }),
  day('B', '2026-11-04', { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, punchInAt: null, punchOutAt: null, workedMinutes: 0 }),
  day('B', '2026-11-05', { status: 'LEAVE', calculationReason: 'APPROVED_LEAVE', leaveDeducted: 1, punchInAt: null, punchOutAt: null, workedMinutes: 0 }),
  day('C', '2026-11-02', { punchOutAt: null, workedMinutes: 0 }),
  day('C', '2026-11-03', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchInAt: null, punchOutAt: null, workedMinutes: 0 }),
];

// The same November as the monthly attendance report's daily rows (what the
// analytics view reads since 7 Dec 2026). Values as the report writes them.
type ReportValues = Record<string, string | number | null>;
const rd = (userId: string, date: string, status: string, over: ReportValues = {}) => ({
  userId,
  businessDate: date,
  values: {
    attendanceStatus: status,
    schedule: 'Scheduled Workday',
    present: 0,
    absent: 0,
    halfDay: 0,
    leave: 0,
    lwpPortion: null,
    lateArrival: 'No',
    nineHourCompletion: 'Completed',
    punchIn: '09:25',
    punchOut: '18:40',
    workHours: 9.25,
    missingPunch: '',
    ...over,
  } as ReportValues,
});
const off = { punchIn: null, punchOut: null, workHours: null, lateArrival: null, nineHourCompletion: null };
const NOV_REPORT = [
  rd('A', '2026-11-02', 'Present', { present: 1 }),
  rd('A', '2026-11-03', 'Late', { present: 1, lateArrival: 'Yes', punchIn: '09:52' }),
  rd('A', '2026-11-04', 'Short Hours', { present: 1, nineHourCompletion: 'Shortfall 1h 00m', workHours: 8 }),
  rd('A', '2026-11-08', 'Weekly Off', { ...off, schedule: 'Weekly Off' }),
  rd('B', '2026-11-02', 'Present', { present: 1 }),
  rd('B', '2026-11-03', 'Absent', { ...off, absent: 1, missingPunch: 'No punch recorded' }),
  rd('B', '2026-11-04', 'LWP / Unpaid Leave', { ...off, leave: 1, lwpPortion: 1 }),
  rd('B', '2026-11-05', 'Approved Leave', { ...off, leave: 1 }),
  rd('C', '2026-11-02', 'Present', { present: 1, punchOut: null, workHours: null, missingPunch: 'Punch-out missing' }),
  rd('C', '2026-11-03', 'Needs Review / Unresolved', { ...off, missingPunch: 'Punch-in missing' }),
];

const ist = (x: Date) => new Date(x.getTime() + 330 * 60000).toISOString().slice(0, 10);
const clock = (x: Date) => new Date(x.getTime() + 330 * 60000).toISOString().slice(11, 16);

const analytics = (over: Partial<AnalyticsInput> = {}): AnalyticsInput => ({
  scope: 'COMPANY',
  today: TODAY,
  fyStartMonth: 4,
  fromMonth: '2026-11',
  toMonth: '2026-11',
  filters: { departmentId: null, type: null, search: null },
  people: PEOPLE,
  exits: [],
  days: NOV,
  reportDays: NOV_REPORT,
  rangeCorrections: [
    { userId: 'C', date: '2026-11-02', requestType: 'MISSING_PUNCH' },
    { userId: 'C', date: '2026-11-03', requestType: 'MISSING_PUNCH' },
    { userId: 'A', date: '2026-11-03', requestType: 'LATE_CORRECTION' },
  ],
  corrections: [],
  leaves: [],
  monthClose: new Map([['2026-10', 'FINALIZED']]),
  dateOf: ist,
  generatedAt: '2026-12-04T06:00:00.000Z',
  ...over,
});

describe('HR Attendance: the analytics view', () => {
  const tab = computeAttendanceTab(analytics());

  it("counts working days, days in, no-shows and leave with the monthly report's day rules", () => {
    const t = tab.kpis.total;
    expect(t.expected).toBe(9); // weekly off left out
    expect(t.inDays).toBe(5); // A 3, B 1, C 1
    expect(t.noShow).toBe(1); // ABSENT only
    expect(t.unpaidLeave).toBe(1); // approved LWP is unpaid leave, never a no-show
    expect(t.paidLeave).toBe(1);
    expect(t.late).toBe(1);
    expect(t.toCheck).toBe(1);
    expect(t.people).toBe(3);
    expect(t.eligible).toBe(6); // present 5 + absent 1; leave and the day to check are not counted
  });

  it("attendance % is the report's: (days in + half days / 2) / (present + absent + half days)", () => {
    expect(attendancePct(tab.kpis.total)).toBeCloseTo((5 / 6) * 100, 5);
    expect(attendancePct({ eligible: 0, inDays: 0, halfDays: 0 })).toBeNull();
  });

  it("short hours are the report's 9-hour shortfalls; closed days have both punches", () => {
    expect(tab.kpis.total.closedDays).toBe(4); // C's open day is not closed
    expect(tab.kpis.total.shortDays).toBe(1);
  });

  it('missing punch-in and punch-out', () => {
    expect(tab.kpis.total.missingOut).toBe(1); // C 2 Nov
    expect(tab.kpis.total.missingIn).toBe(1); // C 3 Nov, MISSING_PUNCH with no punch-in
  });

  it('corrections by type use the six system types with plain labels', () => {
    expect(tab.corrections.map((c) => c.label)).toEqual(['Missing punch', 'Wrong location', 'Face not matched', 'Late', 'Half day', 'Other']);
    expect(tab.corrections.find((c) => c.type === 'MISSING_PUNCH')?.count).toBe(2);
    expect(tab.corrections.find((c) => c.type === 'LATE_CORRECTION')?.count).toBe(1);
  });

  it('marks months not closed by Accounts as provisional', () => {
    expect(tab.trend.buckets).toHaveLength(1);
    expect(tab.trend.buckets[0].provisional).toBe(true);
    const oct = computeAttendanceTab(analytics({ fromMonth: '2026-10', toMonth: '2026-11' }));
    expect(oct.trend.buckets.map((b) => b.provisional)).toEqual([false, true]);
  });

  it('hides gender groups under five people, and gives team leaders no gender table', () => {
    expect(tab.byGender?.every((g) => g.hidden && g.agg === null)).toBe(true);
    expect(computeAttendanceTab(analytics({ scope: 'TEAM' })).byGender).toBeNull();
  });

  it('groups by department and employment type', () => {
    expect(tab.byDepartment.map((g) => [g.label, g.people])).toEqual([
      ['Dept One', 2],
      ['Dept Two', 1],
    ]);
    expect(tab.byType.map((g) => g.label)).toEqual(['Full time', 'Intern']);
    // Every group here is under 5 people: the count stays, the figures do not leave the server.
    expect([...tab.byDepartment, ...tab.byType].every((g) => g.hidden && g.agg === null && g.people > 0)).toBe(true);
  });

  it('filters by department, type and name', () => {
    expect(computeAttendanceTab(analytics({ filters: { departmentId: 'd2', type: null, search: null } })).kpis.total.expected).toBe(2);
    expect(computeAttendanceTab(analytics({ filters: { departmentId: null, type: 'INTERN', search: null } })).kpis.total.people).toBe(1);
    expect(computeAttendanceTab(analytics({ filters: { departmentId: null, type: null, search: 'son b' } })).kpis.total.expected).toBe(4);
  });

  it('says "not processed" when there are no stored days, never zeros as data', () => {
    const none = computeAttendanceTab(analytics({ days: [] }));
    expect(none.processed).toBe(false);
    expect(none.matched).toBe(false);
    const filteredOut = computeAttendanceTab(analytics({ filters: { departmentId: null, type: null, search: 'nobody' } }));
    expect(filteredOut.processed).toBe(true);
    expect(filteredOut.matched).toBe(false);
  });

  it('leaders: best and lowest attendance, and counts above zero only', () => {
    const best = tab.leaders.find((l) => l.key === 'bestAttendance')!;
    expect(best.rows[0]).toMatchObject({ name: 'Person A', display: '100.0%' });
    const lowest = tab.leaders.find((l) => l.key === 'lowestAttendance')!;
    expect(lowest.rows[0].name).toBe('Person B');
    expect(tab.leaders.find((l) => l.key === 'corrections')!.rows.map((r) => [r.name, r.value])).toEqual([
      ['Person C', 2],
      ['Person A', 1],
    ]);
  });

  it('keeps the 90% target in one constant, marked to confirm', () => {
    expect(tab.assumptions.targetPct).toEqual({ value: 90, toConfirm: true });
  });
});

describe('HR Attendance: requests', () => {
  const cor = (over: Partial<CorrectionInput>): CorrectionInput => ({
    id: 'r1',
    userId: 'A',
    date: '2026-11-28',
    requestType: 'MISSING_PUNCH',
    status: 'PENDING',
    reason: 'Forgot to punch out',
    raisedOn: '2026-11-29',
    raisedAt: at('2026-11-29T10:00'),
    decidedAt: null,
    decidedBy: null,
    recordedIn: '09:20',
    recordedOut: null,
    requestedIn: '09:20',
    requestedOut: '18:48',
    ...over,
  });
  const lv = (over: Partial<LeaveInput>): LeaveInput => ({
    id: 'l1',
    userId: 'B',
    type: 'CASUAL',
    status: 'PENDING',
    reason: 'Family function',
    startDate: '2026-12-02',
    endDate: '2026-12-04',
    isHalfDay: false,
    paidDays: null,
    unpaidDays: null,
    raisedOn: '2026-11-30',
    raisedAt: at('2026-11-30T09:00'),
    decidedAt: null,
    decidedBy: null,
    ...over,
  });
  const base = {
    scope: 'COMPANY' as const,
    today: TODAY,
    filters: { departmentId: null, type: null, search: null },
    state: 'p' as const,
    kind: 'all' as const,
    withinDays: null,
    teamIds: null,
    people: PEOPLE,
    exits: [],
    dateOf: ist,
    generatedAt: 'x',
  };
  const corrections = [
    cor({}),
    cor({ id: 'r2', status: 'APPROVED', decidedAt: at('2026-11-30T10:00'), decidedBy: 'HR Person' }),
    cor({ id: 'r3', userId: 'C', status: 'STALE_REVIEW_REQUIRED', raisedOn: '2026-11-20', raisedAt: at('2026-11-20T10:00') }),
  ];
  const leaves = [lv({}), lv({ id: 'l2', status: 'CANCELLED' })];

  it('waiting requests, oldest first, with plain labels', () => {
    const r = computeRequests({ ...base, corrections, leaves });
    expect(r.rows.map((x) => x.id)).toEqual(['r3', 'r1', 'l1']);
    expect(r.rows.find((x) => x.id === 'l1')).toMatchObject({ what: 'Paid leave · 3 days', forLabel: '2–4 Dec 2026', forFrom: '2026-12-02', forTo: '2026-12-04', state: 'p', waitingDays: 4 });
    expect(r.rows.find((x) => x.id === 'r1')).toMatchObject({ what: 'Missing punch', waitingDays: 5 });
  });

  it('summary: waiting, over three days, oldest and average days to decide', () => {
    const r = computeRequests({ ...base, corrections, leaves });
    expect(r.summary).toMatchObject({ waiting: 3, waitingOverAlert: 3, oldestDays: 14, avgDaysToDecide: 1, byKind: { corrections: 2, leave: 1 } });
  });

  it('type, state, team and date filters', () => {
    expect(computeRequests({ ...base, corrections, leaves, kind: 'lv' }).rows.map((x) => x.id)).toEqual(['l1']);
    expect(computeRequests({ ...base, corrections, leaves, state: 'a' }).rows.map((x) => x.id)).toEqual(['r2']);
    expect(computeRequests({ ...base, corrections, leaves, teamIds: new Set(['A']) }).rows.map((x) => x.id)).toEqual(['r1']);
    expect(computeRequests({ ...base, corrections, leaves, withinDays: 7 }).rows.map((x) => x.id)).toEqual(['r1', 'l1']);
  });

  it('nobody decides their own request: the viewer\'s own rows cannot be decided', () => {
    const r = computeRequests({ ...base, corrections, leaves, viewerId: 'A' });
    expect(r.rows.find((x) => x.id === 'r1')).toMatchObject({ personId: 'A', canDecide: false });
    expect(r.rows.filter((x) => x.personId !== 'A').every((x) => x.canDecide)).toBe(true);
  });

  it('cancelled leave and people out of scope never show', () => {
    const r = computeRequests({ ...base, state: 'all', corrections: [cor({ userId: 'ZZ' })], leaves });
    expect(r.rows.map((x) => x.id)).toEqual(['l1']);
  });
});

describe('HR Attendance: who the daily register lists', () => {
  const date = '2026-06-10';
  const none = { punchInAt: null, punchOutAt: null, workedMinutes: 0 };
  const punched = { ...none, punchInAt: at('2026-06-10T09:30') };
  const leaver = (last: string | null) => ({ ...person('L'), isActive: false, joiningDate: new Date('2026-01-01T00:00:00Z'), internshipStartedOn: null, lastWorkingDate: last ? new Date(`${last}T00:00:00Z`) : null }) as AttPerson;

  it('a deactivated person on a day they worked, with or without a last working day', () => {
    expect(listedOnDay(leaver('2026-10-31'), date, punched, false)).toBe(true);
    expect(listedOnDay(leaver(null), date, punched, false)).toBe(true);
    expect(listedOnDay(leaver(null), date, none, true)).toBe(true);
    // Their absences count too while they were still employed.
    expect(listedOnDay(leaver('2026-10-31'), date, none, false)).toBe(true);
  });

  it('never after the last working day, and no stored absence when that day is not known', () => {
    expect(listedOnDay(leaver('2026-06-09'), date, punched, false)).toBe(false);
    expect(listedOnDay(leaver(null), date, none, false)).toBe(false);
    expect(listedOnDay(leaver('2026-10-31'), date, undefined, false)).toBe(false);
  });

  it('active people are listed without a record, from the day they started', () => {
    const active = { ...leaver(null), isActive: true };
    expect(listedOnDay(active, date, undefined, false)).toBe(true);
    expect(listedOnDay(active, '2025-12-31', undefined, false)).toBe(false);
  });

  it('the row and the Excel file say Left', () => {
    const reg = computeDailyRegister({
      scope: 'COMPANY', date: '2026-11-03', today: TODAY, filters: { departmentId: null, type: null, search: null },
      people: PEOPLE.map((p) => (p.id === 'A' ? { ...p, isActive: false } : p)), exits: [], days: NOV.filter((x) => x.date === '2026-11-03'), previous: [],
      sessions: [], shifts: SHIFTS, clock, canExport: true, generatedAt: 'x', pendingCorrections: 0, blockedIds: null,
    });
    expect(reg.rows.filter((r) => r.left).map((r) => r.name)).toEqual(['Person A']);
    expect(dailyExportRows(reg).map((r) => r[0])).toContain('Person A (Left)');
  });

  it('the page shows the people who work here, or only those who have left, with their count', () => {
    const show = (which: 'active' | 'left') => computeDailyRegister({
      scope: 'COMPANY', date: '2026-11-03', today: TODAY, filters: { departmentId: null, type: null, search: null }, show: which,
      people: PEOPLE.map((p) => (p.id === 'A' ? { ...p, isActive: false } : p)), exits: [], days: NOV.filter((x) => x.date === '2026-11-03'), previous: [],
      sessions: [], shifts: SHIFTS, clock, canExport: true, generatedAt: 'x', pendingCorrections: 0, blockedIds: null,
    });
    expect(show('active').rows.map((r) => r.name)).toEqual(['Person B', 'Person C']);
    expect(show('left').rows.map((r) => r.name)).toEqual(['Person A']);
    expect([show('active').leftCount, show('left').leftCount]).toEqual([1, 1]);
  });

  it('the month lists a deactivated person only if they worked in it', () => {
    const month = (m: string, days: unknown[]) => monthlyPopulation({ month: m, today: TODAY, filters: { departmentId: null, type: null, search: null }, exits: [], people: [leaver(null)], days: days as never });
    const stored = { userId: 'L', ...none };
    expect(month('2026-06', [{ ...stored, ...punched, date }])).toEqual(['L']);
    expect(month('2026-06', [{ ...stored, date }])).toEqual([]);
    expect(month('2026-07', [{ ...stored, ...punched, date }])).toEqual([]);
  });
});

describe('HR Attendance: daily register', () => {
  const input = {
    scope: 'COMPANY' as const,
    date: '2026-11-03',
    today: TODAY,
    filters: { departmentId: null, type: null, search: null },
    people: [...PEOPLE, person('D')],
    exits: [],
    days: NOV.filter((x) => x.date === '2026-11-03'),
    previous: NOV.filter((x) => x.date === '2026-11-02'),
    sessions: [
      { userId: 'A', start: at('2026-11-03T09:52'), end: at('2026-11-03T13:30') },
      { userId: 'A', start: at('2026-11-03T14:10'), end: at('2026-11-03T18:40') },
    ],
    shifts: SHIFTS,
    clock,
    canExport: true,
    generatedAt: 'x',
    pendingCorrections: 2,
    blockedIds: ['C', 'ZZ'] as string[] | null,
  };
  const reg = computeDailyRegister(input);

  it('one row per stored day, no-shows first, with sessions and times in company time', () => {
    expect(reg.rows.map((r) => [r.name, r.status])).toEqual([
      ['Person B', 'ab'],
      ['Person A', 'lt'],
      ['Person C', 'chk'],
    ]);
    const a = reg.rows.find((r) => r.name === 'Person A')!;
    expect(a).toMatchObject({ firstIn: '09:52', lastOut: '18:40', shift: '09:30–18:30', note: 'Late 12 min' });
    expect(a.sessions).toEqual([
      { start: '09:52', end: '13:30' },
      { start: '14:10', end: '18:40' },
    ]);
  });

  it('tiles with changes against the day before, and people with no record', () => {
    const t = Object.fromEntries(reg.tiles.map((x) => [x.key, x]));
    expect(t.all.count).toBe(3);
    expect(t.in.count).toBe(1);
    expect(t.ab.count).toBe(1);
    expect(t.ab.vsYesterday).toBe(1);
    expect(t.in.vsYesterday).toBe(-2);
    expect(t.mp.vsYesterday).toBeNull();
    expect(reg.notRecorded).toBe(1); // D
    expect(reg.tiles.map((x) => x.label)).not.toContain('Work from home');
  });

  it("Needs attention: the Console card's lines, in HR scope, each naming its people", () => {
    const flagged = {
      ...input,
      days: [
        day('A', '2026-11-03', { exceptionFlags: ['MISSING_PUNCH_OUT', 'LOCATION_OUTSIDE_GEOFENCE'] }),
        day('B', '2026-11-03', { status: 'ABSENT', punchInAt: null, punchOutAt: null, exceptionFlags: ['NO_ATTENDANCE_EVIDENCE'] }),
        day('C', '2026-11-03', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchInAt: null, exceptionFlags: ['MISSING_PUNCH'] }),
        day('ZZ', '2026-11-03', { evaluationState: 'NEEDS_REVIEW', exceptionFlags: ['MISSING_PUNCH_OUT'] }), // out of scope
      ],
    };
    const att = computeDailyRegister(flagged).attention;
    expect(att.title).toBe('Needs attention');
    const by = Object.fromEntries(att.lines.map((l) => [l.key, l]));
    expect(att.lines.map((l) => l.key)).toEqual(['notRecorded', 'needsReview', 'missingOut', 'missingPunch', 'outsideGeofence', 'corrections', 'setup']);
    expect(by.notRecorded).toMatchObject({ label: 'No record yet', count: 1, personIds: ['D'], names: ['Person D'] });
    expect(by.needsReview).toMatchObject({ count: 1, personIds: ['C'] });
    expect(by.missingOut).toMatchObject({ count: 1, personIds: ['A'] });
    expect(by.missingPunch).toMatchObject({ count: 2, personIds: ['B', 'C'] });
    expect(by.outsideGeofence).toMatchObject({ count: 1, personIds: ['A'] });
    expect(by.corrections.count).toBe(2);
    expect(by.setup.count).toBe(1); // C; ZZ is outside scope
    // Counts match the daily table: every person a line names has a row, and No record yet is the table's own count.
    const reg2 = computeDailyRegister(flagged);
    const rowIds = new Set(reg2.rows.map((r) => r.personId));
    for (const l of att.lines.filter((x) => x.key !== 'notRecorded')) {
      expect(l.personIds.every((id) => rowIds.has(id))).toBe(true);
      if (l.personIds.length) expect(l.count).toBe(reg2.rows.filter((r) => l.personIds.includes(r.personId)).length);
    }
    expect(by.notRecorded.count).toBe(reg2.notRecorded);
    expect(by.notRecorded.personIds.some((id) => rowIds.has(id))).toBe(false);
  });

  it('Your actions for team leads and managers: no Setup line; unknown setup stays unknown for HR', () => {
    const team = computeDailyRegister({ ...input, scope: 'TEAM' }).attention;
    expect(team.title).toBe('Your actions');
    expect(team.lines.map((l) => l.key)).not.toContain('setup');
    const noRun = computeDailyRegister({ ...input, blockedIds: null }).attention;
    expect(noRun.lines.find((l) => l.key === 'setup')!.count).toBeNull();
    const filtered = computeDailyRegister({ ...input, filters: { departmentId: 'd2', type: null, search: null } }).attention;
    expect(filtered.lines.find((l) => l.key === 'notRecorded')!.count).toBe(0); // D is in Dept One
  });

  it('no stored days means not processed', () => {
    expect(computeDailyRegister({ ...input, days: [] }).processed).toBe(false);
  });

  it('statuses: missing punch-out before today, still open today is not missing', () => {
    expect(dailyStatus(day('C', '2026-11-02', { punchOutAt: null }), TODAY).status).toBe('mp');
    expect(dailyStatus(day('C', TODAY, { punchOutAt: null }), TODAY).status).toBe('in');
    expect(dailyStatus(day('B', '2026-11-04', { status: 'LWP', calculationReason: 'APPROVED_UNPAID_LEAVE', lwpDeducted: 1, punchInAt: null, punchOutAt: null }), TODAY)).toEqual({
      status: 'lv',
      note: 'Unpaid leave',
    });
  });

  it('Excel rows are formula-safe', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(safeCell('+1')).toBe(`'+1`);
    expect(safeCell('@cmd')).toBe(`'@cmd`);
    expect(safeCell('-2')).toBe(`'-2`);
    expect(safeCell('Plain')).toBe('Plain');
    const evil = computeDailyRegister({ ...input, people: [person('A', { name: '=1+1' })], days: input.days.filter((x) => x.userId === 'A') });
    expect(dailyExportRows(evil)[0][0]).toBe(`'=1+1`);
  });
});

// The monthly register reads the monthly report: see hr-attendance-report-parity.spec.ts.

// Staging check 7 Dec 2026: unpaid leave equalled no-shows (147 = 147) because the
// 3-day unreported-absence LWP (absent 1, leave 0) was added to unpaid leave too.
describe('HR Attendance: unpaid leave is approved unpaid leave only', () => {
  const base = { schedule: 'Scheduled Workday', present: 0, absent: 0, halfDay: 0, leave: 0, lwpPortion: null } as const;

  it('leaveSplit: approved unpaid leave is unpaid, approved leave is paid, an absence is neither', () => {
    expect(leaveSplit({ ...base, attendanceStatus: 'LWP / Unpaid Leave', leave: 1, lwpPortion: 1 })).toEqual({ paid: 0, unpaid: 1 });
    expect(leaveSplit({ ...base, attendanceStatus: 'Approved Leave', leave: 1, leaveType: 'Unpaid Leave' })).toEqual({ paid: 0, unpaid: 1 });
    expect(leaveSplit({ ...base, attendanceStatus: 'Approved Leave', leave: 1, leaveType: 'Casual Leave' })).toEqual({ paid: 1, unpaid: 0 });
    expect(leaveSplit({ ...base, attendanceStatus: 'Approved Leave', leave: 0.5 })).toEqual({ paid: 0.5, unpaid: 0 });
    // 3-day rule: LWP with no leave behind it stays a no-show only.
    expect(leaveSplit({ ...base, attendanceStatus: 'LWP / Unpaid Leave', absent: 1, lwpPortion: 1 })).toEqual({ paid: 0, unpaid: 0 });
    expect(leaveSplit({ ...base, attendanceStatus: 'Absent', absent: 1 })).toEqual({ paid: 0, unpaid: 0 });
  });

  it('addReportDay: a day with a missing punch counts as came in, so missing punches never outnumber days in', () => {
    const a = emptyAgg();
    const review = { ...base, attendanceStatus: 'Needs Review / Unresolved' };
    addReportDay(a, { ...review, punchIn: '09:30', missingPunch: 'Punch-out missing' });
    addReportDay(a, { ...review, missingPunch: 'Punch-in missing' });
    addReportDay(a, { ...base, attendanceStatus: 'Present', present: 1 });
    addReportDay(a, { ...review, missingPunch: 'No punch recorded' });
    expect(a).toMatchObject({ cameIn: 3, inDays: 1, missingIn: 1, missingOut: 1 });
  });

  it('addReportDay: a 3-day-rule LWP counts once, as a no-show', () => {
    const a = emptyAgg();
    addReportDay(a, { ...base, attendanceStatus: 'LWP / Unpaid Leave', absent: 1, lwpPortion: 1 });
    addReportDay(a, { ...base, attendanceStatus: 'Absent', absent: 1 });
    addReportDay(a, { ...base, attendanceStatus: 'LWP / Unpaid Leave', leave: 1, lwpPortion: 1 });
    addReportDay(a, { ...base, attendanceStatus: 'Approved Leave', leave: 1 });
    expect(a.noShow).toBe(2);
    expect(a.unpaidLeave).toBe(1);
    expect(a.paidLeave).toBe(1);
  });
});

describe('hm: hours and minutes', () => {
  it('rounds the total first, so 59.6 minutes never shows as 60m', () => {
    expect(hm(8 * 60 + 59.6)).toBe('9h 00m');
    expect(hm(8 * 60 + 59.4)).toBe('8h 59m');
    expect(hm(65)).toBe('1h 05m');
    expect(hm(0)).toBe('0h 00m');
  });
});

describe('Attendance: groups under 5 people cannot be worked back from the totals', () => {
  const staff = (dept: { id: string; name: string }, n: number, over: Partial<AttPerson> = {}, tag = '') =>
    Array.from({ length: n }, (_, i) => person(`${dept.id}${tag}-${i}`, { department: dept, gender: 'Female', ...over }));
  const run = (people: AttPerson[], filters: Partial<AnalyticsInput['filters']> = {}) =>
    computeAttendanceTab(analytics({
      people,
      days: people.map((p) => day(p.id, '2026-11-02')),
      reportDays: people.map((p) => rd(p.id, '2026-11-02', 'Present', { present: 1 })) as AnalyticsInput['reportDays'],
      filters: { departmentId: null, type: null, search: null, ...filters },
    }));
  const D3 = { id: 'd3', name: 'Dept Three' };
  const seen = (rows: Array<{ label: string; people: number | null; hidden: boolean; agg: unknown }>) => rows.map((g) => [g.label, g.people, g.hidden, g.agg !== null]);

  it('departments: merged when they reach 5 together, else the next-smallest is hidden too', () => {
    const merged = run([...staff(D1, 9), ...staff(D2, 3), ...staff(D3, 2)]).byDepartment;
    expect(seen(merged)).toEqual([['Dept One', 9, false, true], ['Other small departments', 5, false, true]]);
    expect(merged[1]).toMatchObject({ includes: ['Dept Three (2)', 'Dept Two (3)'], agg: { people: 5 } });
    expect(seen(run([...staff(D1, 9), ...staff(D2, 6), ...staff(D3, 2)]).byDepartment)).toEqual([['Dept One', 9, false, true], ['Dept Three', 2, true, false], ['Dept Two', 6, true, false]]);
  });

  it('employment types follow the same rule', () => {
    const t = run([...staff(D1, 9), ...staff(D1, 3, { role: 'INTERN' }, 'i'), ...staff(D1, 3, { employmentType: 'Contract' }, 'c')]);
    expect(seen(t.byType)).toEqual([['Full time', 9, false, true], ['Other small groups', 6, false, true]]);
  });

  it('gender: a hidden group sends no head count, and one department shows no split with a small group in it', () => {
    const people = [...staff(D1, 9), ...staff(D1, 3, { gender: 'Male' }, 'm'), ...staff(D2, 8, { gender: 'Male' })];
    expect(seen(run(people).byGender!)).toEqual([['Women', 9, false, true], ['Men', 11, false, true]]);
    expect(seen(run(people, { departmentId: 'd1' }).byGender!)).toEqual([['Women', null, true, false], ['Men', null, true, false]]);
  });
});
