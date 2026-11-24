import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { LONG_RUNNING_TIMER_HOURS, NO_DEPARTMENT_FILTER, isLongRunningTimer, longRunningTimersSubLabel } from '../../src/modules/platform/insights/insights-shared.definitions';
import { WorkdayInsightsService } from '../../src/modules/platform/insights/workday/workday-insights.service';
import { WorkdayInsightsController } from '../../src/modules/platform/insights/workday/workday-insights.controller';
import { buildWorkdayDashboard, type WorkdayDashboardInput, type WorkdayPersonDay } from '../../src/modules/platform/insights/workday/workday-dashboard';
import {
  DASHBOARD_CHARTS,
  DASHBOARD_NUMBERS,
  WORKDAY_CHART_KEYS,
  WORKDAY_FLAG_RULES,
  WORKDAY_KPI_KEYS,
  splitCountedDay,
  summarizeDay,
  trackedSecondsOf,
  workdayFlags,
  type WorkdayFlagInput,
} from '../../src/modules/platform/insights/workday/workday.definitions';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const WEEK = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];

const session = (date: string, over: Record<string, unknown> = {}) => ({
  status: 'LOGGED_OUT',
  startWorkAt: ist(date, '09:00'),
  logoutAt: ist(date, '18:00'),
  autoClosed: false,
  closureReason: 'ENDED_BY_USER',
  totalWorkMinutes: 480,
  totalBreakMinutes: 60,
  createdAt: ist(date, '09:00'),
  breakLogs: [] as any[],
  ...over,
}) as any;
const meeting = (date: string, minutes: number) => ({
  breakType: 'MEETING', source: 'MEETING_ID_VERIFIED', startAt: ist(date, '10:00'), endAt: ist(date, '11:00'), durationMinutes: minutes, estimatedMinutes: null,
});

const ALPHA = { id: 'da', name: 'Alpha' };
const NONE = { id: null, name: null };
const day = (userId: string, name: string, department: { id: string | null; name: string | null }, date: string, over: Record<string, unknown> = {}): WorkdayPersonDay => ({
  userId, name, department, businessDate: date, summary: summarizeDay([session(date, over)])!,
});

// a1 (Alpha): Tue 17 480 present (60 meeting), 300 tracked; Wed 18 420 present, 420 tracked + 1h over (timer left running).
// n1 (no department): Wed 18 400 present, 100 tracked; Tue 17 closed by the system (not counted, not closed).
const DAYS: WorkdayPersonDay[] = [
  day('a1', 'Asha Test', ALPHA, '2026-11-17', { breakLogs: [meeting('2026-11-17', 60)] }),
  day('a1', 'Asha Test', ALPHA, '2026-11-18', { totalWorkMinutes: 420, totalBreakMinutes: 30 }),
  day('n1', 'Nikhil Test', NONE, '2026-11-18', { totalWorkMinutes: 400, totalBreakMinutes: 20 }),
  day('n1', 'Nikhil Test', NONE, '2026-11-17', { status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', totalWorkMinutes: 900 }),
];
const TRACKED = new Map<string, number>([
  ['a1|2026-11-17', 300 * 60],
  ['a1|2026-11-18', 480 * 60],
  ['n1|2026-11-18', 100 * 60],
]);

function input(over: Partial<WorkdayDashboardInput> = {}): WorkdayDashboardInput {
  return {
    kind: 'week',
    key: '2026-11-16',
    from: '2026-11-16',
    to: '2026-11-22',
    until: '2026-11-19',
    today: '2026-11-19',
    series: { bucket: 'day', keys: WEEK },
    hoursSpan: { from: '2026-11-16', to: '2026-11-19' },
    closedSpan: { from: '2026-11-16', to: '2026-11-19' },
    days: DAYS,
    trackedSeconds: TRACKED,
    now: { working: 2, inMeeting: 0, onBreak: 1, away: 0, done: 0, started: 3 },
    trackedRows: [],
    at: NOW,
    ...over,
  };
}

describe('workday Night Blue dashboard: payload', () => {
  const data = buildWorkdayDashboard(input());

  it('six KPIs from counted days (present, tracked and untracked on the same days)', () => {
    // counted: a1 17 (480/300), a1 18 (420/480), n1 18 (400/100)
    expect(data.kpis).toEqual({
      workingNow: 2,
      onBreak: 1,
      startedToday: 3,
      avgHoursPresent: { minutes: 433, days: 3, span: { from: '2026-11-16', to: '2026-11-19' } }, // 1300/3
      avgHoursTracked: { minutes: 293, days: 3, span: { from: '2026-11-16', to: '2026-11-19' }, longRunningTimers: 0, subLabel: null }, // 880/3
      untrackedHours: { minutes: 480, presentMinutes: 1300, percentOfPresent: 36.9, days: 3, span: { from: '2026-11-16', to: '2026-11-19' } }, // 180 + 0 + 300; 480/1300
      sessionsNotClosed: { value: 1, daysStarted: 4, span: { from: '2026-11-16', to: '2026-11-19' } },
    });
  });

  it('charts 1 and 5 by day; days ahead and days with nothing counted are gaps (null)', () => {
    expect(data.charts.hoursByDay.rows.map((r) => [r.key, r.presentMinutes, r.trackedMinutes, r.days])).toEqual([
      ['2026-11-16', null, null, 0],
      ['2026-11-17', 480, 300, 1],
      ['2026-11-18', 410, 290, 2],
      ['2026-11-19', null, null, 0],
      ['2026-11-20', null, null, 0],
      ['2026-11-21', null, null, 0],
      ['2026-11-22', null, null, 0],
    ]);
    expect(data.charts.untrackedTrend.rows.map((r) => r.untrackedMinutes)).toEqual([null, 180, 150, null, null, null, null]);
  });

  it('chart 2: the parts add up to present time plus breaks; untracked meets meetings first', () => {
    expect(data.charts.whereTheDayGoes.split).toEqual({
      trackedMinutes: 300 + 420 + 100,
      meetingMinutes: 60,
      otherUntrackedMinutes: 120 + 0 + 300,
      breakMinutes: 60 + 30 + 20,
    });
    const s = data.charts.whereTheDayGoes.split!;
    expect(s.trackedMinutes + s.meetingMinutes + s.otherUntrackedMinutes).toBe(1300);
    expect(s.meetingMinutes + s.otherUntrackedMinutes).toBe(data.kpis.untrackedHours.minutes);
  });

  it('empty groups: "No department" is its own group, listed last, and groups add up to the totals', () => {
    expect(data.charts.hoursByDepartment.rows).toEqual([
      { id: 'da', name: 'Alpha', presentMinutes: 450, trackedMinutes: 390, days: 2 },
      { id: null, name: 'No department', presentMinutes: 400, trackedMinutes: 100, days: 1 },
    ]);
    expect(data.charts.hoursByDepartment.rows.reduce((n, d) => n + d.days, 0)).toBe(data.kpis.avgHoursPresent.days);
    expect(data.charts.notClosedByDepartment.rows).toEqual([{ id: null, name: 'No department', dayEnd: 1, stopTime: 0, other: 0 }]);
    const notClosed = data.charts.notClosedByDepartment.rows.reduce((n, d) => n + d.dayEnd + d.stopTime + d.other, 0);
    expect(notClosed).toBe(data.kpis.sessionsNotClosed.value);
    expect(data.charts.hoursByPerson.rows.find((p) => p.userId === 'n1')!.department).toEqual({ id: null, name: 'No department' });
  });

  it('chart 4: one dot per person, A to Z', () => {
    expect(data.charts.hoursByPerson.rows.map((p) => [p.name, p.presentMinutes, p.trackedMinutes, p.days])).toEqual([
      ['Asha Test', 450, 390, 2],
      ['Nikhil Test', 400, 100, 1],
    ]);
  });

  it('nothing counted: "—" averages, no split, no rows; right now null outside today', () => {
    const empty = buildWorkdayDashboard(input({ days: [], now: null }));
    expect(empty.kpis.workingNow).toBeNull();
    expect(empty.kpis.onBreak).toBeNull();
    expect(empty.kpis.avgHoursPresent.minutes).toBeNull();
    expect(empty.kpis.avgHoursTracked.minutes).toBeNull();
    expect(empty.kpis.untrackedHours.minutes).toBeNull();
    expect(empty.kpis.sessionsNotClosed).toEqual({ value: 0, daysStarted: 0, span: { from: '2026-11-16', to: '2026-11-19' } });
    expect(empty.charts.whereTheDayGoes.split).toBeNull();
    expect(empty.charts.hoursByDepartment.rows).toEqual([]);
    expect(Object.values(empty.flags).every((f) => f === false)).toBe(true);
  });

  it('six KPI keys, six chart keys, words for each, every flag key present', () => {
    expect(WORKDAY_KPI_KEYS).toHaveLength(6);
    expect(WORKDAY_CHART_KEYS).toHaveLength(6);
    expect(DASHBOARD_NUMBERS.map((n) => n.label)).toEqual(['Working Now', 'On Break', 'Avg Hours Present', 'Avg Hours Tracked', 'Untracked Hours', 'Sessions Not Closed']);
    expect(WORKDAY_CHART_KEYS.map((k) => DASHBOARD_CHARTS[k].title)).toEqual([
      'Present vs Tracked Hours by Day',
      'Where the Day Goes',
      'Present vs Tracked Hours by Department',
      'Hours Present vs Tracked by Person',
      'Untracked Hours Trend',
      'Sessions Not Closed by Department',
    ]);
    expect(Object.keys(data.flags).sort()).toEqual([...WORKDAY_KPI_KEYS, ...WORKDAY_CHART_KEYS].sort());
  });
});

describe('workday Night Blue dashboard: tracked time and counted days', () => {
  it('tracked seconds: closed rows their stored duration, a running row to now, a non-work row nothing', () => {
    expect(trackedSecondsOf({ startedAt: ist('2026-11-19', '09:00'), endedAt: ist('2026-11-19', '10:00'), durationSeconds: 3000, countsAsWork: true }, NOW)).toBe(3000);
    expect(trackedSecondsOf({ startedAt: ist('2026-11-19', '10:30'), endedAt: null, durationSeconds: null, countsAsWork: true }, NOW)).toBe(3600);
    expect(trackedSecondsOf({ startedAt: ist('2026-11-19', '10:30'), endedAt: null, durationSeconds: null, countsAsWork: false }, NOW)).toBe(0);
  });

  it('split of one counted day: tracked capped at present, untracked never below zero', () => {
    expect(splitCountedDay({ workedMinutes: 100, breakMinutes: 10, meetingMinutes: 30 }, 200 * 60)).toEqual({
      presentSeconds: 6000, trackedSeconds: 12000, untrackedSeconds: 0, trackedInDaySeconds: 6000, meetingUntrackedSeconds: 0, otherUntrackedSeconds: 0, breakSeconds: 600,
    });
    expect(splitCountedDay({ workedMinutes: 100, breakMinutes: 0, meetingMinutes: 30 }, 50 * 60).meetingUntrackedSeconds).toBe(1800);
    expect(splitCountedDay({ workedMinutes: 100, breakMinutes: 0, meetingMinutes: 30 }, 50 * 60).otherUntrackedSeconds).toBe(1200);
  });
});

describe('workday Night Blue dashboard: flag rules (boundaries)', () => {
  const base: WorkdayFlagInput = {
    longRunningTimers: 0,
    presentMinutes: 1000,
    untrackedMinutes: 400,
    sessionsNotClosed: 1,
    daysStarted: 10,
    departments: [{ presentMinutes: 100, trackedMinutes: 50 }],
    notClosedByDepartment: [{ dayEnd: 2, stopTime: 1, other: 0 }],
  };

  it('at every threshold exactly: nothing is flagged', () => {
    expect(WORKDAY_FLAG_RULES).toEqual({ untrackedAboveShare: 0.4, notClosedAboveShare: 0.1, departmentTrackedBelowShare: 0.5, departmentNotClosedAbove: 3 });
    expect(Object.values(workdayFlags(base)).some(Boolean)).toBe(false);
  });

  it('just past each threshold: that flag only', () => {
    expect(workdayFlags({ ...base, longRunningTimers: 1 }).avgHoursTracked).toBe(true);
    expect(workdayFlags({ ...base, untrackedMinutes: 401 }).untrackedHours).toBe(true);
    expect(workdayFlags({ ...base, sessionsNotClosed: 2 }).sessionsNotClosed).toBe(true);
    expect(workdayFlags({ ...base, departments: [{ presentMinutes: 100, trackedMinutes: 49 }] }).hoursByDepartment).toBe(true);
    expect(workdayFlags({ ...base, notClosedByDepartment: [{ dayEnd: 2, stopTime: 1, other: 1 }] }).notClosedByDepartment).toBe(true);
    const one = workdayFlags({ ...base, untrackedMinutes: 401 });
    expect(Object.entries(one).filter(([, v]) => v).map(([k]) => k)).toEqual(['untrackedHours']);
  });

  it('unknown numbers are never flagged', () => {
    expect(workdayFlags({ ...base, untrackedMinutes: null, presentMinutes: 0 }).untrackedHours).toBe(false);
    expect(workdayFlags({ ...base, sessionsNotClosed: 5, daysStarted: 0 }).sessionsNotClosed).toBe(false);
    expect(workdayFlags({ ...base, departments: [{ presentMinutes: null, trackedMinutes: null }] }).hoursByDepartment).toBe(false);
  });
});

describe('workday Night Blue dashboard: long-running timers (shared rule)', () => {
  const tenHours = LONG_RUNNING_TIMER_HOURS * 3_600_000;

  it('exactly 10 hours is not long-running; one millisecond more is', () => {
    expect(LONG_RUNNING_TIMER_HOURS).toBe(10);
    expect(isLongRunningTimer(new Date(NOW.getTime() - tenHours), NOW)).toBe(false);
    expect(isLongRunningTimer(new Date(NOW.getTime() - tenHours - 1), NOW)).toBe(true);
  });

  const running = (key: string, msAgo: number) => ({ key, startedAt: new Date(NOW.getTime() - msAgo), endedAt: null });

  it('the Avg Hours Tracked KPI: flag and sub-label, singular and plural', () => {
    const one = buildWorkdayDashboard(input({ trackedRows: [running('a1|2026-11-17', tenHours + 1)] }));
    expect(one.kpis.avgHoursTracked.longRunningTimers).toBe(1);
    expect(one.flags.avgHoursTracked).toBe(true);
    expect(one.kpis.avgHoursTracked.subLabel).toBe('includes 1 long-running timer');
    const two = buildWorkdayDashboard(input({ trackedRows: [running('a1|2026-11-17', tenHours + 1), running('n1|2026-11-18', tenHours + 1)] }));
    expect(two.kpis.avgHoursTracked.subLabel).toBe('includes 2 long-running timers');
    expect(longRunningTimersSubLabel(0)).toBeNull();
    expect(buildWorkdayDashboard(input()).flags.avgHoursTracked).toBe(false);
  });

  it('counts only running rows of the counted days shown: not exactly 10h, not a closed row, not a day outside the hours', () => {
    const result = buildWorkdayDashboard(
      input({
        trackedRows: [
          running('a1|2026-11-18', tenHours), // exactly 10 hours: not long-running
          { key: 'a1|2026-11-18', startedAt: new Date(NOW.getTime() - 2 * tenHours), endedAt: NOW }, // closed
          running('n1|2026-11-17', tenHours + 1), // a day the system closed: not a counted day
          running('a1|2026-11-10', tenHours + 1), // before the period's hours
          running('x9|2026-11-18', tenHours + 1), // nobody's counted day (outside scope or filters)
        ],
      }),
    );
    expect(result.kpis.avgHoursTracked).toMatchObject({ longRunningTimers: 0, subLabel: null });
    expect(result.flags.avgHoursTracked).toBe(false);
  });

  it('a timer started today does not flag Last month', () => {
    const lastMonth = buildWorkdayDashboard(
      input({
        kind: 'month',
        key: '2026-10',
        from: '2026-10-01',
        to: '2026-10-31',
        until: '2026-10-31',
        hoursSpan: { from: '2026-10-01', to: '2026-10-31' },
        closedSpan: { from: '2026-10-01', to: '2026-10-31' },
        now: null,
        trackedRows: [running('a1|2026-11-19', tenHours + 3_600_000)],
      }),
    );
    expect(lastMonth.kpis.avgHoursTracked.longRunningTimers).toBe(0);
    expect(lastMonth.flags.avgHoursTracked).toBe(false);
  });

  it('the service hands the builder its tracked rows: a timer started today on Last month is not flagged', async () => {
    const timers = [{ userId: 'e-1', startedAt: new Date(NOW.getTime() - tenHours - 3_600_000), endedAt: null, durationSeconds: null, countsAsWork: true }];
    const { service, prisma } = build({ enabled: true, timers });
    const result = await service.dashboard(admin, { period: 'month', month: '2026-10' });
    expect(result.data!.kpis.avgHoursTracked.longRunningTimers).toBe(0);
    expect(result.data!.flags.avgHoursTracked).toBe(false);
    expect(prisma.ticketTimeLog.findMany).toHaveBeenCalled();
  });
});

// ── Service and controller with a stand-in database ────────────────────────

function build(opts: { enabled?: boolean; timers?: any[]; users?: any[] } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ workday: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const where: any[] = [];
  const prisma = {
    workSession: {
      findMany: jest.fn(async (args: any) => (where.push(args?.where), [])),
      findFirst: jest.fn(async (args: any) => (where.push(args?.where), null)),
    },
    ticketTimeLog: {
      findMany: jest.fn(async (args: any) => (where.push(args?.where), opts.timers ?? [])),
    },
    user: { findMany: jest.fn(async () => opts.users ?? []) },
  };
  const service = new WorkdayInsightsService(prisma as any, tva, scopes, availability);
  const controller = new WorkdayInsightsController(service, availability);
  return { controller, service, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };

describe('workday Night Blue dashboard: switch, roles, scope and filters', () => {
  it('404 while the switch is off; 403 for an employee, whatever filter they send', async () => {
    const off = build();
    await expect(off.controller.dashboard(admin, {})).rejects.toBeInstanceOf(NotFoundException);
    const on = build({ enabled: true });
    await expect(on.controller.dashboard(employee, { personId: 'e-2', departmentId: 'd-1' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(on.service.dashboard(employee, { personId: 'e-2' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(on.prisma.workSession.findMany).not.toHaveBeenCalled();
    expect(on.prisma.ticketTimeLog.findMany).not.toHaveBeenCalled();
  });

  it('a team lead reads only their people; a Person filter outside the team leaves nobody', async () => {
    const { controller, where } = build({ enabled: true });
    await controller.dashboard(lead, { period: 'week' });
    for (const w of where.filter((x) => x?.AND)) expect(w.AND[0]).toEqual({ userId: { in: ['e-1', 'e-2'] } });
    const outside = build({ enabled: true });
    await outside.controller.dashboard(lead, { period: 'week', personId: 'x-9' });
    for (const w of outside.where.filter((x) => x?.AND)) expect(w.AND[0]).toEqual({ userId: { in: [] } });
  });

  it('"No department" narrows every read to people with an empty department, and is offered as a filter choice', async () => {
    const users = [
      { id: 'u-1', name: 'Bea Test', department: { id: 'd-1', name: 'Alpha' } },
      { id: 'u-2', name: 'Cal Test', department: null },
    ];
    const { service, where } = build({ enabled: true, users });
    const { data } = await service.dashboard(admin, { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
    for (const w of where.filter((x) => x?.AND)) expect(w.AND[1]).toEqual({ user: { departmentId: null } });
    expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
    expect(data!.filters.departments).toEqual([{ id: 'd-1', name: 'Alpha' }, { id: NO_DEPARTMENT_FILTER, name: 'No department' }]);
    expect(data!.filters.people).toEqual([
      { id: 'u-1', name: 'Bea Test', departmentId: 'd-1' },
      { id: 'u-2', name: 'Cal Test', departmentId: null },
    ]);
  });

  it('periods: Today uses the last full day for hours and Monday-to-today for sessions; a future date is refused', async () => {
    const { service } = build({ enabled: true });
    const today = await service.dashboard(admin, { period: 'today' });
    expect(today.data!.kpis.avgHoursPresent.span).toEqual({ from: '2026-11-18', to: '2026-11-18' });
    expect(today.data!.kpis.sessionsNotClosed.span).toEqual({ from: '2026-11-16', to: '2026-11-19' });
    expect(today.data!.kpis.workingNow).toBe(0);
    const lastMonth = await service.dashboard(admin, { period: 'month', month: '2026-10' });
    expect(lastMonth.data!.kpis.workingNow).toBeNull();
    expect(lastMonth.data!.charts.hoursByDay.rows).toHaveLength(31);
    const year = await service.dashboard(admin, { period: 'year' });
    expect(year.data!.charts.hoursByDay.rows.map((r) => r.key)[0]).toBe('2026-04');
    await expect(service.dashboard(admin, { period: 'today', date: '2026-11-20' })).rejects.toThrow('future');
  });
});
