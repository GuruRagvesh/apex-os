/**
 * Insights dashboard 03 (Workday) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This week: Mon 16 to Sun
 * 22 Nov. The last full day is Wed 18 Nov (the latest earlier day anyone worked).
 *
 * Stand-ins: the switch = on, processing mode = OFFICIAL. Everything else is
 * real: the Prisma client, the scope helper, OperationalHierarchyScopeService.
 *
 * People: ADM admin (A), HR employee with HR flag (A), MGR manager (A),
 * E1, E2 employees (A) under MGR, TL team lead (B), E3 employee (B) under TL,
 * LEFT inactive (A), SYS system account (A).
 *
 * Sessions (W = totalWorkMinutes, B = totalBreakMinutes; normal end = LOGGED_OUT, ENDED_BY_USER):
 *   Sun 15  E1  AUTO_CLOSED AUTO_CLOSE                    <- last week: never in this week
 *   Mon 16  E3  09:00-18:00 normal, W 500 B 40; LUNCH plan 30 real 40; meeting 45
 *           E1  09:00-16:00 AUTO_CLOSED POLICY_AUTO_STOP, W 400; TEA plan 10 real 10
 *               then 16:10-18:00 normal, W 110             -> not forgot (resumed), not measured
 *   Tue 17  E1  09:00-17:00 normal, W 450 B 30; LUNCH plan 30 real 30; meeting 60
 *           E2  09:00-20:00 AUTO_CLOSED POLICY_AUTO_STOP, W 600; meeting 25 -> forgot (stop time 20:00)
 *   Wed 18  E1  09:00-18:00 normal, W 480 B 60; LUNCH plan 45 real 60 (over);
 *               meeting 30; cancelled meeting 20 (not a meeting)
 *           E2  09:30-12:00 W 150 B 0, then 13:00-17:30 W 255 B 25; TEA plan 15 real 15;
 *               COFFEE (unknown kind = Other) plan 5 real 10 (over)
 *           E3  10:00 AUTO_CLOSED AUTO_CLOSE at 23:59, W 800; TEA plan 10 real 20 -> forgot (day end)
 *           HR  08:45-15:00 AUTO_CLOSED USER_ARCHIVED, W 300; meeting 15 -> not forgot, not measured
 *           LEFT 09:00-17:00 normal, W 420 B 30; PERSONAL no plan, real 30
 *           SYS 09:00-18:00 normal, W 999; meeting 100      <- system account, never counted
 *   Thu 19  E1  open WORKING since 09:00; finished meeting 09:30-10:00 (30)  -> working
 *           E2  open ON_BREAK, LUNCH running                              -> on a break
 *           E3  open ON_BREAK, meeting running                            -> in a meeting
 *           MGR open IDLE                                                 -> away
 *           TL  08:00-10:00 normal, W 120                                 -> done
 *           ADM LOGGED_IN, never started work                             -> not counted
 *           HR  ON_LEAVE, never started work                              -> not counted
 *           SYS open WORKING                                              -> never counted
 *
 * Whole company (admin, HR):
 *   now: working 1, in a meeting 1, on a break 1, away 1, done 1; started 5
 *   18 Nov started: E1 E2 E3 HR LEFT = 5; measured E1 E2 LEFT = 3, left out E3 HR = 2
 *   1. working now = 1
 *   2. on a break = 1
 *   3. worked 18 Nov = (480 + 405 + 420) / 3 = 435
 *   4. break time 18 Nov = (60 + 25 + 30) / 3 = 38.33 -> 38
 *   5. forgot this week = E2 17 Nov, E3 18 Nov = 2
 *   6. meetings this week = 45 (16) + 60 (17) + 30 (18) + 30 (19) = 165 minutes
 *   start/stop 18 Nov: starts 08:30 HR, 09:00 E1 LEFT, 09:30 E2, 10:00 E3;
 *     stops 17:00 LEFT, 17:30 E2, 18:00 E1; 08:30..18:00 = 20 half hours; 2 stops not shown
 *   week: 16 one person (E3) work 455 meetings 45 breaks 40, 1 left out (E1)
 *         17 one person (E1) work 390 meetings 60 breaks 30, 1 left out (E2)
 *         18 three people: work (450 + 405 + 420) / 3 = 425, meetings 30/3 = 10, breaks 38; 2 left out
 *         19 one person (TL) work 120, 0, 0; 4 left out (still working)
 *         20-22 ahead: null
 *   breaks: Lunch 3 breaks, planned 105, real 130, 2 over; Other 1, 5, 10, 1 over; Tea 1, 15, 15, 0 over;
 *           without a plan 1 (LEFT personal); left out 3 (E1 16 tea and E3 18 tea in system-closed days, E2 lunch running)
 *
 * Manager MGR (E1, E2): working 1, on a break 1; worked 18 Nov (480 + 405) / 2 = 442.5 -> 443;
 *   breaks (60 + 25) / 2 = 42.5 -> 43; forgot 1 (E2 17); meetings 60 + 30 + 30 = 120.
 * Team lead TL (E3): in a meeting 1, started 1; worked 18 Nov "—" (E3 left out); forgot 1; meetings 45.
 * Admin with top-bar department B (TL, E3, the admin): started 2 (E3 meeting, TL done); forgot 1.
 * Employee E1: refused.
 * Earlier day 17 Nov: day = 17; now "—"; worked 450 (E1; E2 left out); breaks 30; forgot 1; meetings 105.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { WorkdayInsightsService } from '../../src/modules/platform/insights/workday/workday-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i3-a';
const DB = 'd-i3-b';
const ADM = 'u-i3-adm';
const HR = 'u-i3-hr';
const MGR = 'u-i3-mgr';
const TL = 'u-i3-tl';
const E1 = 'u-i3-e1';
const E2 = 'u-i3-e2';
const E3 = 'u-i3-e3';
const LEFT = 'u-i3-left';
const SYS = 'u-i3-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE',
  [E3]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string> = {
  [ADM]: DA, [HR]: DA, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DA, [E3]: DB, [LEFT]: DA, [SYS]: DA,
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });

const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

type Brk = { type: string; from: string; to: string | null; minutes?: number; plan?: number | null; source?: string };
type Sess = {
  id: string;
  user: string;
  date: string;
  start: string | null;
  end: string | null;
  status?: string;
  reason?: string | null;
  work?: number;
  breakTotal?: number;
  breaks?: Brk[];
};

const SESSIONS: Sess[] = [
  { id: 's15-e1', user: E1, date: '2026-11-15', start: '09:00', end: '23:59', status: 'AUTO_CLOSED', reason: 'AUTO_CLOSE', work: 900 },
  {
    id: 's16-e3', user: E3, date: '2026-11-16', start: '09:00', end: '18:00', work: 500, breakTotal: 40,
    breaks: [
      { type: 'LUNCH', from: '13:00', to: '13:40', minutes: 40, plan: 30 },
      { type: 'MEETING', from: '15:00', to: '15:45', minutes: 45, source: 'MEETING_ID_VERIFIED' },
    ],
  },
  { id: 's16-e1a', user: E1, date: '2026-11-16', start: '09:00', end: '16:00', status: 'AUTO_CLOSED', reason: 'POLICY_AUTO_STOP', work: 400, breaks: [{ type: 'TEA', from: '11:00', to: '11:10', minutes: 10, plan: 10 }] },
  { id: 's16-e1b', user: E1, date: '2026-11-16', start: '16:10', end: '18:00', work: 110 },
  {
    id: 's17-e1', user: E1, date: '2026-11-17', start: '09:00', end: '17:00', work: 450, breakTotal: 30,
    breaks: [
      { type: 'LUNCH', from: '13:00', to: '13:30', minutes: 30, plan: 30 },
      { type: 'MEETING', from: '15:00', to: '16:00', minutes: 60, source: 'MEETING_UNCLASSIFIED' },
    ],
  },
  { id: 's17-e2', user: E2, date: '2026-11-17', start: '09:00', end: '20:00', status: 'AUTO_CLOSED', reason: 'POLICY_AUTO_STOP', work: 600, breaks: [{ type: 'MEETING', from: '11:00', to: '11:25', minutes: 25, source: 'MEETING_ID_VERIFIED' }] },
  {
    id: 's18-e1', user: E1, date: '2026-11-18', start: '09:00', end: '18:00', work: 480, breakTotal: 60,
    breaks: [
      { type: 'LUNCH', from: '13:00', to: '14:00', minutes: 60, plan: 45 },
      { type: 'MEETING', from: '10:00', to: '10:30', minutes: 30, source: 'MEETING_ID_VERIFIED' },
      { type: 'MEETING', from: '16:00', to: '16:20', minutes: 20, source: 'MEETING_CANCELLED' },
    ],
  },
  { id: 's18-e2a', user: E2, date: '2026-11-18', start: '09:30', end: '12:00', work: 150, breakTotal: 0 },
  {
    id: 's18-e2b', user: E2, date: '2026-11-18', start: '13:00', end: '17:30', work: 255, breakTotal: 25,
    breaks: [
      { type: 'TEA', from: '15:00', to: '15:15', minutes: 15, plan: 15 },
      { type: 'COFFEE', from: '16:00', to: '16:10', minutes: 10, plan: 5 },
    ],
  },
  { id: 's18-e3', user: E3, date: '2026-11-18', start: '10:00', end: '23:59', status: 'AUTO_CLOSED', reason: 'AUTO_CLOSE', work: 800, breaks: [{ type: 'TEA', from: '12:00', to: '12:20', minutes: 20, plan: 10 }] },
  { id: 's18-hr', user: HR, date: '2026-11-18', start: '08:45', end: '15:00', status: 'AUTO_CLOSED', reason: 'USER_ARCHIVED', work: 300, breaks: [{ type: 'MEETING', from: '10:00', to: '10:15', minutes: 15, source: 'MEETING_ID_VERIFIED' }] },
  { id: 's18-left', user: LEFT, date: '2026-11-18', start: '09:00', end: '17:00', work: 420, breakTotal: 30, breaks: [{ type: 'PERSONAL', from: '12:00', to: '12:30', minutes: 30, plan: null }] },
  { id: 's18-sys', user: SYS, date: '2026-11-18', start: '09:00', end: '18:00', work: 999, breaks: [{ type: 'MEETING', from: '10:00', to: '11:40', minutes: 100, source: 'MEETING_ID_VERIFIED' }] },
  { id: 's19-e1', user: E1, date: '2026-11-19', start: '09:00', end: null, status: 'WORKING', breaks: [{ type: 'MEETING', from: '09:30', to: '10:00', minutes: 30, source: 'MEETING_ID_VERIFIED' }] },
  { id: 's19-e2', user: E2, date: '2026-11-19', start: '09:00', end: null, status: 'ON_BREAK', breaks: [{ type: 'LUNCH', from: '11:00', to: null, plan: 30 }] },
  { id: 's19-e3', user: E3, date: '2026-11-19', start: '09:00', end: null, status: 'ON_BREAK', breaks: [{ type: 'MEETING', from: '11:00', to: null, source: 'MEETING_UNCLASSIFIED' }] },
  { id: 's19-mgr', user: MGR, date: '2026-11-19', start: '09:00', end: null, status: 'IDLE' },
  { id: 's19-tl', user: TL, date: '2026-11-19', start: '08:00', end: '10:00', work: 120 },
  { id: 's19-adm', user: ADM, date: '2026-11-19', start: null, end: null, status: 'LOGGED_IN' },
  { id: 's19-hr', user: HR, date: '2026-11-19', start: null, end: null, status: 'ON_LEAVE' },
  { id: 's19-sys', user: SYS, date: '2026-11-19', start: '09:00', end: null, status: 'WORKING' },
];

describe('I3 insights workday numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: WorkdayInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ workday: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    insights = new WorkdayInsightsService(prisma, tva, scopes, availability);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        break_logs, work_sessions,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I3 Alpha' }, { id: DB, name: 'I3 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i3-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i3-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
        } as any,
      });
    }
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-i3-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i3-e2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E2, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i3-e3', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: E3, assigneeUserId: TL, effectiveFrom: since },
      ] as any,
    });

    for (const s of SESSIONS) {
      const status = s.status ?? 'LOGGED_OUT';
      await prisma.workSession.create({
        data: {
          id: s.id,
          userId: s.user,
          date: new Date(`${s.date}T00:00:00.000Z`),
          loginAt: s.start ? ist(s.date, s.start) : ist(s.date, '08:00'),
          startWorkAt: s.start ? ist(s.date, s.start) : null,
          logoutAt: s.end ? ist(s.date, s.end) : null,
          status,
          autoClosed: status === 'AUTO_CLOSED',
          autoClosedAt: status === 'AUTO_CLOSED' && s.end ? ist(s.date, s.end) : null,
          closureReason: s.reason !== undefined ? s.reason : s.end ? 'ENDED_BY_USER' : null,
          totalWorkMinutes: s.work ?? 0,
          totalBreakMinutes: s.breakTotal ?? 0,
          createdAt: ist(s.date, s.start ?? '08:00'),
        } as any,
      });
      for (const [i, b] of (s.breaks ?? []).entries()) {
        await prisma.breakLog.create({
          data: {
            id: `${s.id}-b${i}`,
            userId: s.user,
            workSessionId: s.id,
            breakType: b.type,
            estimatedMinutes: b.plan ?? null,
            startAt: ist(s.date, b.from),
            endAt: b.to ? ist(s.date, b.to) : null,
            durationMinutes: b.to ? b.minutes ?? null : null,
            source: b.source ?? 'MANUAL_BREAK',
          } as any,
        });
      }
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin and HR): the six numbers and right now', async () => {
    for (const id of [ADM, HR]) {
      const { data, audience } = await insights.overview(viewer(id));
      expect(audience.kind).toBe('COMPANY');
      expect(data!.day).toBe('2026-11-18');
      expect(data!.numbers).toEqual({
        workingNow: 1,
        onBreakNow: 1,
        workedAverage: { minutes: 435, people: 3, leftOut: 2 },
        breakAverage: { minutes: 38, people: 3 },
        forgotThisWeek: 2,
        meetingMinutesThisWeek: 165,
      });
      expect(data!.now).toEqual({ working: 1, inMeeting: 1, onBreak: 1, away: 1, done: 1, started: 5 });
    }
  });

  it('company view: start and stop, the week, breaks', async () => {
    const { data } = await insights.overview(viewer(ADM));
    const b = data!.startStop.buckets;
    expect(b).toHaveLength(20);
    expect(b[0]).toEqual({ from: '08:30', started: 1, stopped: 0 });
    expect(b[19]).toEqual({ from: '18:00', started: 0, stopped: 1 });
    const used = Object.fromEntries(b.filter((x) => x.started || x.stopped).map((x) => [x.from, [x.started, x.stopped]]));
    expect(used).toEqual({ '08:30': [1, 0], '09:00': [2, 0], '09:30': [1, 0], '10:00': [1, 0], '17:00': [0, 1], '17:30': [0, 1], '18:00': [0, 1] });
    expect(data!.startStop.stopsLeftOut).toBe(2);

    expect(data!.weekDays).toEqual([
      { date: '2026-11-16', people: 1, workMinutes: 455, meetingMinutes: 45, breakMinutes: 40, leftOut: 1 },
      { date: '2026-11-17', people: 1, workMinutes: 390, meetingMinutes: 60, breakMinutes: 30, leftOut: 1 },
      { date: '2026-11-18', people: 3, workMinutes: 425, meetingMinutes: 10, breakMinutes: 38, leftOut: 2 },
      { date: '2026-11-19', people: 1, workMinutes: 120, meetingMinutes: 0, breakMinutes: 0, leftOut: 4 },
      { date: '2026-11-20', people: null, workMinutes: null, meetingMinutes: null, breakMinutes: null, leftOut: 0 },
      { date: '2026-11-21', people: null, workMinutes: null, meetingMinutes: null, breakMinutes: null, leftOut: 0 },
      { date: '2026-11-22', people: null, workMinutes: null, meetingMinutes: null, breakMinutes: null, leftOut: 0 },
    ]);

    expect(data!.breaks).toEqual({
      rows: [
        { type: 'LUNCH', label: 'Lunch', breaks: 3, plannedMinutes: 105, realMinutes: 130, ranOver: 2 },
        { type: 'OTHER', label: 'Other', breaks: 1, plannedMinutes: 5, realMinutes: 10, ranOver: 1 },
        { type: 'TEA', label: 'Tea', breaks: 1, plannedMinutes: 15, realMinutes: 15, ranOver: 0 },
      ],
      withoutPlan: 1,
      leftOut: 3,
    });
  });

  it('company view: each person\'s day (A to Z) and who forgot to end their day', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.people.map((p) => [p.userId, p.started, p.stopped, p.workedMinutes, p.breakMinutes, p.meetingMinutes, p.note])).toEqual([
      [E1, '09:00', '18:00', 480, 60, 30, null],
      [E2, '09:30', '17:30', 405, 25, 0, null],
      [E3, '10:00', '23:59', null, null, null, 'CLOSED_BY_SYSTEM'],
      [HR, '08:45', '15:00', null, null, null, 'CLOSED_BY_SYSTEM'],
      [LEFT, '09:00', '17:00', 420, 30, 0, null],
    ]);
    expect(data!.forgot.map((f) => [f.userId, f.date, f.closedAt, f.how])).toEqual([
      [E2, '2026-11-17', '20:00', 'STOP_TIME'],
      [E3, '2026-11-18', '23:59', 'DAY_END'],
    ]);
    expect(JSON.stringify(data)).not.toContain(SYS);
  });

  it('manager: only their people', async () => {
    const { data, audience } = await insights.overview(viewer(MGR));
    expect(audience.kind).toBe('TEAM');
    expect(data!.numbers).toEqual({
      workingNow: 1,
      onBreakNow: 1,
      workedAverage: { minutes: 443, people: 2, leftOut: 0 },
      breakAverage: { minutes: 43, people: 2 },
      forgotThisWeek: 1,
      meetingMinutesThisWeek: 120,
    });
    expect(data!.now!.started).toBe(2);
  });

  it('team lead: only their one person', async () => {
    const { data } = await insights.overview(viewer(TL));
    expect(data!.day).toBe('2026-11-18');
    expect(data!.numbers).toEqual({
      workingNow: 0,
      onBreakNow: 0,
      workedAverage: { minutes: null, people: 0, leftOut: 1 },
      breakAverage: { minutes: null, people: 0 },
      forgotThisWeek: 1,
      meetingMinutesThisWeek: 45,
    });
    expect(data!.now).toEqual({ working: 0, inMeeting: 1, onBreak: 0, away: 0, done: 0, started: 1 });
  });

  it('admin with top-bar department B: its people and the admin', async () => {
    const { data } = await insights.overview(viewer(ADM, { viewDepartmentId: DB }));
    expect(data!.now).toEqual({ working: 0, inMeeting: 1, onBreak: 0, away: 0, done: 1, started: 2 });
    expect(data!.numbers.forgotThisWeek).toBe(1);
  });

  it('an employee is refused', async () => {
    await expect(insights.overview(viewer(E1))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an earlier day: that day and its week so far; right now is "—"', async () => {
    const { data } = await insights.overview(viewer(ADM), '2026-11-17');
    expect(data!.day).toBe('2026-11-17');
    expect(data!.now).toBeNull();
    expect(data!.numbers).toEqual({
      workingNow: null,
      onBreakNow: null,
      workedAverage: { minutes: 450, people: 1, leftOut: 1 },
      breakAverage: { minutes: 30, people: 1 },
      forgotThisWeek: 1,
      meetingMinutesThisWeek: 105,
    });
    expect(data!.weekDays[2].people).toBeNull();
  });
});
