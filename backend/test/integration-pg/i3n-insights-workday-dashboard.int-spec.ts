/**
 * Insights dashboard 03 (Workday), Night Blue layout, against real PostgreSQL.
 *
 * Proves:
 *  - every KPI that shows a number equals a count-only SQL query over the
 *    seeded rows for the same scope and period (the SQL is written from the
 *    rules in workday.definitions.ts, not from the code under test);
 *  - the long-running timer rule (a running ASSIGNEE work timer open more
 *    than 10 hours flags Avg Hours Tracked; exactly 10 hours does not), counted
 *    only among the timers that make up the hours shown (started on a counted
 *    day of the period), so a timer outside the period never flags it;
 *  - empty groups: a person with no department forms "No department" in the
 *    charts and the Department filter, and the groups add up to the totals;
 *  - scope: a manager sees only the people below them, a team lead only
 *    theirs, an employee is refused whatever filter they send; an admin with a
 *    top-bar department cannot reach anyone outside it through the page
 *    filters, and "No department" there keeps only people inside the view.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This week: Mon 16 to Sun 22.
 * Names and ids are synthetic.
 *
 * People: ADM admin (A), HR employee with the HR flag (A), MGR manager (A),
 * E1, E2 (A) and ND (no department) reporting to MGR, TL team lead (B),
 * E3 (B) reporting to TL, SYS system account (A), NDB (no department) who
 * manages department B (so inside an admin's top-bar view of B).
 *
 * Sessions (W = work minutes, B = break minutes; normal = ended by the person):
 *   Mon 16  E1 normal W 480 B 60, meeting 60     E3 normal W 420 B 30
 *   Tue 17  E2 closed by the system at stop time  ND normal W 400 B 20
 *   Wed 18  E1 normal W 450 B 30   E2 normal W 300   E3 normal W 360
 *           ND closed by the system at day end    SYS normal W 999 (never counted)
 *   Thu 19  E1 open working   E2 open on a lunch break   ND open working
 *           E3 open away      TL 08:00-10:00 normal W 120
 *   Thu 15 Oct  NDB normal W 300 B 10 (the only row outside November)
 *
 * Ticket timers (ASSIGNEE, count as work unless said):
 *   E1 16 10:00 3h; E1 16 not work 999s and a REVIEWER row (never counted);
 *   E1 18 2h; E3 16 7h; ND 17 1h; E2 18 5h; SYS 18 1h.
 *   Running: E2 since Wed 18 19:00 (16.5h, long-running, on a counted day);
 *            E3 since Tue 17 08:00 (long-running); E1 since 09:00 today (2.5h);
 *            ND since exactly 10 hours ago (NOT long-running); SYS since Tue 17 (system);
 *            ADM since 00:30 today (11h, long-running, but on no counted day).
 *
 * Company, This week, by hand: counted days E1 16, E3 16, ND 17, E1 18, E2 18,
 * E3 18, TL 19 = 7; present 2530 -> avg 361; tracked 124200 s -> avg 296;
 * untracked 300 + 0 + 340 + 330 + 0 + 360 + 120 = 1450; not closed 2 of 13
 * started days; long-running timers 1 (E2: E3's and ADM's are on no counted day).
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { WorkdayInsightsService } from '../../src/modules/platform/insights/workday/workday-insights.service';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const NOW_SQL = `timestamp '2026-11-19 06:00:00'`;
const DA = 'd-i3n-a';
const DB = 'd-i3n-b';
const ADM = 'u-i3n-adm';
const HR = 'u-i3n-hr';
const MGR = 'u-i3n-mgr';
const TL = 'u-i3n-tl';
const E1 = 'u-i3n-e1';
const E2 = 'u-i3n-e2';
const E3 = 'u-i3n-e3';
const ND = 'u-i3n-nd';
const SYS = 'u-i3n-sys';
const NDB = 'u-i3n-ndb';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [E3]: 'EMPLOYEE', [ND]: 'EMPLOYEE', [SYS]: 'EMPLOYEE', [NDB]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DA, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DA, [E3]: DB, [ND]: null, [SYS]: DA, [NDB]: null,
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });
const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

type Sess = { id: string; user: string; date: string; start: string | null; end: string | null; status?: string; reason?: string | null; work?: number; breakTotal?: number; breaks?: Array<{ type: string; from: string; to: string | null; minutes?: number }> };

const SESSIONS: Sess[] = [
  { id: 's16-e1', user: E1, date: '2026-11-16', start: '09:00', end: '18:00', work: 480, breakTotal: 60, breaks: [{ type: 'MEETING', from: '11:00', to: '12:00', minutes: 60 }, { type: 'LUNCH', from: '13:00', to: '14:00', minutes: 60 }] },
  { id: 's16-e3', user: E3, date: '2026-11-16', start: '09:00', end: '17:00', work: 420, breakTotal: 30 },
  { id: 's17-e2', user: E2, date: '2026-11-17', start: '09:00', end: '20:00', status: 'AUTO_CLOSED', reason: 'POLICY_AUTO_STOP', work: 600 },
  { id: 's17-nd', user: ND, date: '2026-11-17', start: '09:00', end: '16:00', work: 400, breakTotal: 20 },
  { id: 's18-e1', user: E1, date: '2026-11-18', start: '09:00', end: '17:30', work: 450, breakTotal: 30 },
  { id: 's18-e2', user: E2, date: '2026-11-18', start: '09:00', end: '14:00', work: 300 },
  { id: 's18-e3', user: E3, date: '2026-11-18', start: '10:00', end: '16:00', work: 360 },
  { id: 's18-nd', user: ND, date: '2026-11-18', start: '09:00', end: '23:59', status: 'AUTO_CLOSED', reason: 'AUTO_CLOSE', work: 800 },
  { id: 's18-sys', user: SYS, date: '2026-11-18', start: '09:00', end: '18:00', work: 999 },
  { id: 's19-e1', user: E1, date: '2026-11-19', start: '09:00', end: null, status: 'WORKING' },
  { id: 's19-e2', user: E2, date: '2026-11-19', start: '09:00', end: null, status: 'ON_BREAK', breaks: [{ type: 'LUNCH', from: '11:00', to: null }] },
  { id: 's19-nd', user: ND, date: '2026-11-19', start: '09:00', end: null, status: 'WORKING' },
  { id: 's19-e3', user: E3, date: '2026-11-19', start: '09:00', end: null, status: 'IDLE' },
  { id: 's19-tl', user: TL, date: '2026-11-19', start: '08:00', end: '10:00', work: 120 },
  { id: 's1015-ndb', user: NDB, date: '2026-10-15', start: '09:00', end: '15:00', work: 300, breakTotal: 10 },
];

const log = (id: string, userId: string, startedAt: Date, seconds: number | null, data: Record<string, unknown> = {}) => ({
  id,
  ticketId: `t-i3n-${userId.replace('u-i3n-', '')}`,
  userId,
  stage: 'WORK',
  ownerType: 'ASSIGNEE',
  source: 'SYSTEM',
  startedAt,
  endedAt: seconds == null ? null : new Date(startedAt.getTime() + seconds * 1000),
  durationSeconds: seconds,
  countsAsWork: true,
  ...data,
});

const LOGS = [
  log('l-e1-16', E1, ist('2026-11-16', '10:00'), 3 * 3600),
  log('l-e1-16-x', E1, ist('2026-11-16', '15:00'), 999, { countsAsWork: false }),
  log('l-e1-16-r', E1, ist('2026-11-16', '16:00'), 1800, { ownerType: 'REVIEWER', stage: 'REVIEW' }),
  log('l-e1-18', E1, ist('2026-11-18', '09:30'), 2 * 3600),
  log('l-e3-16', E3, ist('2026-11-16', '09:30'), 7 * 3600),
  log('l-nd-17', ND, ist('2026-11-17', '10:00'), 3600),
  log('l-e2-18', E2, ist('2026-11-18', '09:00'), 5 * 3600),
  log('l-sys-18', SYS, ist('2026-11-18', '10:00'), 3600),
  log('l-e2-run', E2, ist('2026-11-18', '19:00'), null),
  log('l-e3-run', E3, ist('2026-11-17', '08:00'), null),
  log('l-e1-run', E1, ist('2026-11-19', '09:00'), null),
  log('l-nd-run', ND, new Date(NOW.getTime() - 10 * 3_600_000), null),
  log('l-sys-run', SYS, ist('2026-11-17', '08:00'), null),
  log('l-adm-run', ADM, ist('2026-11-19', '00:30'), null),
];

describe('I3N insights workday Night Blue dashboard (PostgreSQL)', () => {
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
        ticket_time_logs, tickets, break_logs, work_sessions,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I3N Alpha' }, { id: DB, name: 'I3N Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i3n-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i3n-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: true,
          isSystemAccount: id === SYS,
        } as any,
      });
    }
    await prisma.managerDeptAccess.create({ data: { id: 'mda-i3n-ndb', managerId: NDB, departmentId: DB } as any });
    await prisma.organizationReportingLine.createMany({
      data: [
        { id: 'orl-i3n-e1', subjectUserId: E1, supervisorId: MGR, departmentId: DA },
        { id: 'orl-i3n-e2', subjectUserId: E2, supervisorId: MGR, departmentId: DA },
        { id: 'orl-i3n-nd', subjectUserId: ND, supervisorId: MGR, departmentId: DA },
        { id: 'orl-i3n-e3', subjectUserId: E3, supervisorId: TL, departmentId: DB },
      ] as any,
    });

    for (const s of SESSIONS) {
      const status = s.status ?? 'LOGGED_OUT';
      await prisma.workSession.create({
        data: {
          id: s.id,
          userId: s.user,
          date: new Date(`${s.date}T00:00:00.000Z`),
          loginAt: ist(s.date, s.start ?? '08:00'),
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
            startAt: ist(s.date, b.from),
            endAt: b.to ? ist(s.date, b.to) : null,
            durationMinutes: b.to ? b.minutes ?? null : null,
            source: b.type === 'MEETING' ? 'MEETING_ID_VERIFIED' : 'MANUAL_BREAK',
          } as any,
        });
      }
    }

    await prisma.ticket.createMany({
      data: [E1, E2, E3, ND, SYS, ADM].map((owner, i) => ({
        id: `t-i3n-${owner.replace('u-i3n-', '')}`,
        ticketId: `I3N-${String(i + 1).padStart(3, '0')}`,
        title: `Synthetic ticket ${i + 1}`,
        category: 'OPERATIONS',
        createdById: ADM,
        assignedToId: owner,
        departmentId: DEPT_OF[owner] ?? DA,
        status: 'IN_PROGRESS',
      })) as any,
    });
    await prisma.ticketTimeLog.createMany({ data: LOGS as any });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Count-only SQL, written from the rules, not from the code ───────────

  const SCOPE = {
    company: `u."isSystemAccount" = false`,
    noDepartment: `u."isSystemAccount" = false AND u."departmentId" IS NULL`,
    manager: `u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${MGR}')`,
    // A team lead sees the active employees and interns of their home department, plus their reporting tree.
    team: `u."isActive" AND u."isSystemAccount" = false AND (
      (u."departmentId" = '${DB}' AND u."roleId" IN (SELECT id FROM roles WHERE name IN ('EMPLOYEE','INTERN')))
      OR u.id IN (SELECT "subjectUserId" FROM organization_reporting_lines WHERE "supervisorId" = '${TL}'))`,
  };

  async function n(sql: string): Promise<number | null> {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: unknown }>>(sql);
    return r.n == null ? null : Number(r.n);
  }

  /** Today's latest session per person, open and started. */
  const latestOpenToday = (scope: string) => `
    FROM work_sessions ws JOIN users u ON u.id = ws."userId"
    WHERE ${scope} AND ws.date = '2026-11-19' AND ws."startWorkAt" IS NOT NULL
      AND ws."logoutAt" IS NULL AND ws.status::text NOT IN ('LOGGED_OUT','AUTO_CLOSED')
      AND ws."createdAt" = (SELECT max(w2."createdAt") FROM work_sessions w2 WHERE w2."userId" = ws."userId" AND w2.date = ws.date)`;

  /** Counted days: every started session of the person-day closed, none by the system. With tracked seconds. */
  const counted = (scope: string, from: string, to: string) => `
    WITH d AS (
      SELECT ws."userId", ws.date, SUM(ws."totalWorkMinutes") AS w
      FROM work_sessions ws JOIN users u ON u.id = ws."userId"
      WHERE ${scope} AND ws.date BETWEEN '${from}' AND '${to}' AND ws."startWorkAt" IS NOT NULL
      GROUP BY ws."userId", ws.date
      HAVING bool_and(ws."logoutAt" IS NOT NULL OR ws.status::text IN ('LOGGED_OUT','AUTO_CLOSED'))
         AND bool_and(ws.status::text <> 'AUTO_CLOSED' AND ws."autoClosed" = false)
    ), t AS (
      SELECT d."userId", d.date, d.w, COALESCE((
        SELECT SUM(CASE WHEN l."endedAt" IS NULL THEN floor(extract(epoch FROM (${NOW_SQL} - l."startedAt"))) ELSE COALESCE(l."durationSeconds", 0) END)
        FROM ticket_time_logs l
        WHERE l."userId" = d."userId" AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true
          AND (l."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date = d.date
      ), 0) AS s
      FROM d
    )`;

  interface Case {
    name: string;
    viewer: any;
    scope: string;
    query: Record<string, string>;
    /** Span of the hours KPIs, and of Sessions Not Closed. */
    hours: [string, string];
    closed: [string, string];
    today: boolean;
  }

  const CASES: Case[] = [
    { name: 'company, Today', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'today' }, hours: ['2026-11-18', '2026-11-18'], closed: ['2026-11-16', '2026-11-19'], today: true },
    { name: 'company (HR), This week', viewer: viewer(HR), scope: SCOPE.company, query: { period: 'week' }, hours: ['2026-11-16', '2026-11-19'], closed: ['2026-11-16', '2026-11-19'], today: true },
    { name: 'company, This month', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'month' }, hours: ['2026-11-01', '2026-11-19'], closed: ['2026-11-01', '2026-11-19'], today: true },
    { name: 'company, Last month', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'month', month: '2026-10' }, hours: ['2026-10-01', '2026-10-31'], closed: ['2026-10-01', '2026-10-31'], today: false },
    { name: 'company, This year', viewer: viewer(ADM), scope: SCOPE.company, query: { period: 'year' }, hours: ['2026-04-01', '2026-11-19'], closed: ['2026-04-01', '2026-11-19'], today: true },
    { name: 'company, No department, This month', viewer: viewer(ADM), scope: SCOPE.noDepartment, query: { period: 'month', departmentId: NO_DEPARTMENT_FILTER }, hours: ['2026-11-01', '2026-11-19'], closed: ['2026-11-01', '2026-11-19'], today: true },
    { name: 'manager, This week', viewer: viewer(MGR), scope: SCOPE.manager, query: { period: 'week' }, hours: ['2026-11-16', '2026-11-19'], closed: ['2026-11-16', '2026-11-19'], today: true },
    { name: 'manager, Today', viewer: viewer(MGR), scope: SCOPE.manager, query: { period: 'today' }, hours: ['2026-11-18', '2026-11-18'], closed: ['2026-11-16', '2026-11-19'], today: true },
    { name: 'team lead, This week', viewer: viewer(TL), scope: SCOPE.team, query: { period: 'week' }, hours: ['2026-11-16', '2026-11-19'], closed: ['2026-11-16', '2026-11-19'], today: true },
  ];

  describe.each(CASES)('every KPI equals a count-only SQL query: $name', (c) => {
    let data: any;
    beforeAll(async () => {
      data = (await insights.dashboard(c.viewer, c.query as any)).data;
    });

    it('Working Now and On Break (right now; "—" when the period has no today)', async () => {
      const working = await n(`SELECT count(*) n ${latestOpenToday(c.scope)} AND ws.status::text IN ('WORKING','ON_BREAK')
        AND NOT EXISTS (SELECT 1 FROM break_logs b WHERE b."workSessionId" = ws.id AND b."endAt" IS NULL)`);
      const onBreak = await n(`SELECT count(*) n ${latestOpenToday(c.scope)}
        AND EXISTS (SELECT 1 FROM break_logs b WHERE b."workSessionId" = ws.id AND b."endAt" IS NULL AND b."breakType" <> 'MEETING')`);
      expect(data.kpis.workingNow).toBe(c.today ? working : null);
      expect(data.kpis.onBreak).toBe(c.today ? onBreak : null);
    });

    it('Avg Hours Present, Avg Hours Tracked and Untracked Hours (counted days)', async () => {
      const [f, t] = c.hours;
      const days = await n(`${counted(c.scope, f, t)} SELECT count(*) n FROM t`);
      const present = await n(`${counted(c.scope, f, t)} SELECT ROUND(AVG(w)) n FROM t`);
      const tracked = await n(`${counted(c.scope, f, t)} SELECT ROUND(AVG(s) / 60) n FROM t`);
      const untracked = await n(`${counted(c.scope, f, t)} SELECT ROUND(SUM(GREATEST(0, w * 60 - s)) / 60) n FROM t`);
      expect(data.kpis.avgHoursPresent).toEqual({ minutes: present, days, span: { from: f, to: t } });
      expect(data.kpis.avgHoursTracked.minutes).toBe(tracked);
      expect(data.kpis.avgHoursTracked.days).toBe(days);
      expect(data.kpis.untrackedHours.minutes).toBe(days ? untracked : null);
      expect(data.kpis.untrackedHours.presentMinutes).toBe(days ? await n(`${counted(c.scope, f, t)} SELECT SUM(w) n FROM t`) : null);
      const share = await n(`${counted(c.scope, f, t)} SELECT CASE WHEN SUM(w) > 0 THEN ROUND(ROUND(SUM(GREATEST(0, w * 60 - s)) / 60) * 100.0 / SUM(w), 1) END n FROM t`);
      expect(data.kpis.untrackedHours.percentOfPresent).toBe(share);
    });

    it('Sessions Not Closed (the day\'s last started session closed by the system, archive excluded)', async () => {
      const [f, t] = c.closed;
      const value = await n(`SELECT count(*) n FROM work_sessions ws JOIN users u ON u.id = ws."userId"
        WHERE ${c.scope} AND ws.date BETWEEN '${f}' AND '${t}' AND ws."startWorkAt" IS NOT NULL
          AND (ws.status::text = 'AUTO_CLOSED' OR ws."autoClosed") AND COALESCE(ws."closureReason", '') <> 'USER_ARCHIVED'
          AND ws."createdAt" = (SELECT max(w2."createdAt") FROM work_sessions w2 WHERE w2."userId" = ws."userId" AND w2.date = ws.date AND w2."startWorkAt" IS NOT NULL)`);
      const started = await n(`SELECT count(DISTINCT (ws."userId", ws.date)) n FROM work_sessions ws JOIN users u ON u.id = ws."userId"
        WHERE ${c.scope} AND ws.date BETWEEN '${f}' AND '${t}' AND ws."startWorkAt" IS NOT NULL`);
      expect(data.kpis.sessionsNotClosed).toEqual({ value, daysStarted: started, span: { from: f, to: t } });
    });

    it('long-running timers: running ASSIGNEE work timers open more than 10 hours, among the timers of the counted days shown', async () => {
      const [f, t] = c.hours;
      const timers = await n(`${counted(c.scope, f, t)} SELECT count(*) n FROM t JOIN ticket_time_logs l ON l."userId" = t."userId"
        AND l."ownerType" = 'ASSIGNEE' AND l."countsAsWork" = true AND l."endedAt" IS NULL
        AND (l."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date = t.date
        AND l."startedAt" < ${NOW_SQL} - interval '10 hours'`);
      expect(data.kpis.avgHoursTracked.longRunningTimers).toBe(timers);
      expect(data.flags.avgHoursTracked).toBe((timers as number) > 0);
      expect(data.kpis.avgHoursTracked.subLabel).toBe(timers ? `includes ${timers} long-running ${timers === 1 ? 'timer' : 'timers'}` : null);
    });
  });

  describe('hand-worked numbers', () => {
    it('company This week', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'week' });
      expect(data!.kpis).toEqual({
        workingNow: 2,
        onBreak: 1,
        startedToday: 5,
        avgHoursPresent: { minutes: 361, days: 7, span: { from: '2026-11-16', to: '2026-11-19' } },
        avgHoursTracked: { minutes: 296, days: 7, span: { from: '2026-11-16', to: '2026-11-19' }, longRunningTimers: 1, subLabel: 'includes 1 long-running timer' },
        untrackedHours: { minutes: 1450, presentMinutes: 2530, percentOfPresent: 57.3, days: 7, span: { from: '2026-11-16', to: '2026-11-19' } },
        sessionsNotClosed: { value: 2, daysStarted: 13, span: { from: '2026-11-16', to: '2026-11-19' } },
      });
      expect(data!.flags).toMatchObject({ avgHoursTracked: true, untrackedHours: true, sessionsNotClosed: true });
      expect(JSON.stringify(data)).not.toContain(SYS);
    });

    it('the 10-hour boundary: ND\'s timer running exactly 10 hours is not long-running', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'week', personId: ND });
      expect(data!.kpis.avgHoursTracked.longRunningTimers).toBe(0);
      expect(data!.flags.avgHoursTracked).toBe(false);
      const e2 = await insights.dashboard(viewer(ADM), { period: 'week', personId: E2 });
      expect(e2.data!.kpis.avgHoursTracked).toMatchObject({ longRunningTimers: 1, subLabel: 'includes 1 long-running timer' });
      expect(e2.data!.flags.avgHoursTracked).toBe(true);
    });

    it("a timer outside the period's hours never flags: ADM's timer started today, period Last month", async () => {
      const lastMonth = await insights.dashboard(viewer(ADM), { period: 'month', month: '2026-10' });
      expect(lastMonth.data!.kpis.avgHoursTracked).toMatchObject({ longRunningTimers: 0, subLabel: null });
      expect(lastMonth.data!.flags.avgHoursTracked).toBe(false);
      // Today's hours are the last full day (18th): only E2's timer is in them; ADM's and E3's are not.
      const today = await insights.dashboard(viewer(ADM), { period: 'today' });
      expect(today.data!.kpis.avgHoursTracked.longRunningTimers).toBe(1);
      const adm = await insights.dashboard(viewer(ADM), { period: 'week', personId: ADM });
      expect(adm.data!.kpis.avgHoursTracked).toMatchObject({ longRunningTimers: 0, subLabel: null });
      expect(adm.data!.flags.avgHoursTracked).toBe(false);
    });

    it('empty groups: "No department" appears with the right counts and the groups add up to the totals', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'week' });
      const depts = data!.charts.hoursByDepartment.rows;
      expect(depts.map((d) => [d.name, d.days])).toEqual([['I3N Alpha', 3], ['I3N Beta', 3], ['No department', 1]]);
      expect(depts.find((d) => d.id == null)).toEqual({ id: null, name: 'No department', presentMinutes: 400, trackedMinutes: 60, days: 1 });
      expect(depts.reduce((s, d) => s + d.days, 0)).toBe(data!.kpis.avgHoursPresent.days);
      const notClosed = data!.charts.notClosedByDepartment.rows;
      expect(notClosed).toEqual([
        { id: DA, name: 'I3N Alpha', dayEnd: 0, stopTime: 1, other: 0 },
        { id: null, name: 'No department', dayEnd: 1, stopTime: 0, other: 0 },
      ]);
      expect(notClosed.reduce((s, d) => s + d.dayEnd + d.stopTime + d.other, 0)).toBe(data!.kpis.sessionsNotClosed.value);
      expect(data!.filters.departments.map((d) => d.name)).toEqual(['I3N Alpha', 'I3N Beta', 'No department']);
      const split = data!.charts.whereTheDayGoes.split!;
      expect(split.meetingMinutes + split.otherUntrackedMinutes).toBe(data!.kpis.untrackedHours.minutes);
    });

    it('the "No department" filter: only ND', async () => {
      const { data } = await insights.dashboard(viewer(ADM), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
      expect(data!.charts.hoursByPerson.rows.map((p) => p.userId)).toEqual([ND]);
      expect(data!.kpis.avgHoursPresent).toMatchObject({ minutes: 400, days: 1 });
      expect(data!.kpis.untrackedHours.minutes).toBe(340);
      expect(data!.kpis.sessionsNotClosed.value).toBe(1);
    });
  });

  describe('scope: who sees whom', () => {
    it('a manager sees only the people below them', async () => {
      const { data, audience } = await insights.dashboard(viewer(MGR), { period: 'week' });
      expect(audience.kind).toBe('TEAM');
      expect(data!.charts.hoursByPerson.rows.map((p) => p.userId).sort()).toEqual([E1, E2, ND].sort());
      expect(data!.filters.people.map((p) => p.id).sort()).toEqual([E1, E2, ND].sort());
      expect(data!.kpis.workingNow).toBe(2);
      expect(data!.kpis.onBreak).toBe(1);
    });

    it('a manager cannot reach a person outside their team through the Person or Department filter', async () => {
      const person = await insights.dashboard(viewer(MGR), { period: 'week', personId: E3 });
      expect(person.data!.kpis.avgHoursPresent).toMatchObject({ minutes: null, days: 0 });
      expect(person.data!.kpis.sessionsNotClosed.daysStarted).toBe(0);
      expect(person.data!.kpis.avgHoursTracked.longRunningTimers).toBe(0);
      const dept = await insights.dashboard(viewer(MGR), { period: 'week', departmentId: DB });
      expect(dept.data!.charts.hoursByPerson.rows).toEqual([]);
      expect(dept.data!.kpis.workingNow).toBe(0);
    });

    it('a team lead sees only E3 (their report and the employees of their home department)', async () => {
      const { data } = await insights.dashboard(viewer(TL), { period: 'week' });
      expect(data!.charts.hoursByPerson.rows.map((p) => p.userId)).toEqual([E3]);
      // E3's running timer started on Tue 17, a day E3 has no counted workday: not in the hours shown.
      expect(data!.kpis.avgHoursTracked.longRunningTimers).toBe(0);
    });

    it('an employee is refused, whatever filter they send', async () => {
      for (const q of [{}, { personId: E1 }, { departmentId: DA }, { departmentId: NO_DEPARTMENT_FILTER }]) {
        await expect(insights.dashboard(viewer(E1), { period: 'week', ...q })).rejects.toBeInstanceOf(ForbiddenException);
      }
    });

    it('the Department and Person filters narrow the company view', async () => {
      const dept = await insights.dashboard(viewer(ADM), { period: 'week', departmentId: DB });
      expect(dept.data!.charts.hoursByPerson.rows.map((p) => p.userId)).toEqual([E3, TL]);
      const person = await insights.dashboard(viewer(ADM), { period: 'week', personId: E1 });
      expect(person.data!.charts.hoursByPerson.rows.map((p) => p.userId)).toEqual([E1]);
      expect(person.data!.kpis.avgHoursPresent).toMatchObject({ minutes: 465, days: 2 });
    });
  });

  describe('admin with a top-bar department (Beta) plus page filters', () => {
    const adminB = () => viewer(ADM, { viewDepartmentId: DB });

    it("no page filter: Beta's people only", async () => {
      const { data } = await insights.dashboard(adminB(), { period: 'week' });
      expect(data!.charts.hoursByPerson.rows.map((p) => p.userId)).toEqual([E3, TL]);
    });

    it('(a) a Department outside it matches nobody from outside', async () => {
      const { data } = await insights.dashboard(adminB(), { period: 'week', departmentId: DA });
      expect(data!.charts.hoursByPerson.rows).toEqual([]);
      expect(data!.kpis.workingNow).toBe(0);
      expect(data!.kpis.onBreak).toBe(0);
      expect(data!.kpis.avgHoursPresent).toMatchObject({ minutes: null, days: 0 });
      expect(data!.kpis.sessionsNotClosed).toMatchObject({ value: 0, daysStarted: 0 });
      expect(data!.kpis.avgHoursTracked.longRunningTimers).toBe(0);
      for (const id of [E1, E2, ND, MGR]) expect(JSON.stringify(data!.charts)).not.toContain(id);
    });

    it('(b) a Person outside it matches nobody', async () => {
      for (const personId of [E1, ND]) {
        const { data } = await insights.dashboard(adminB(), { period: 'week', personId });
        expect(data!.charts.hoursByPerson.rows).toEqual([]);
        expect(data!.kpis.workingNow).toBe(0);
        expect(data!.kpis.avgHoursPresent.days).toBe(0);
        expect(data!.kpis.sessionsNotClosed.daysStarted).toBe(0);
        expect(data!.kpis.avgHoursTracked.longRunningTimers).toBe(0);
      }
    });

    it('"No department" under it: only people with no department inside the view (NDB), never ND', async () => {
      const october = await insights.dashboard(adminB(), { period: 'month', month: '2026-10', departmentId: NO_DEPARTMENT_FILTER });
      expect(october.data!.charts.hoursByPerson.rows.map((p) => p.userId)).toEqual([NDB]);
      expect(october.data!.kpis.avgHoursPresent).toMatchObject({ minutes: 300, days: 1 });
      const november = await insights.dashboard(adminB(), { period: 'month', departmentId: NO_DEPARTMENT_FILTER });
      expect(november.data!.charts.hoursByPerson.rows).toEqual([]);
      expect(november.data!.kpis.workingNow).toBe(0);
      expect(november.data!.kpis.sessionsNotClosed.daysStarted).toBe(0);
      // The choices are those of the top-bar view: NDB is offered, ND is not.
      expect(november.data!.filters.people.map((p) => p.id)).toContain(NDB);
      expect(november.data!.filters.people.map((p) => p.id)).not.toContain(ND);
      expect(november.data!.filters.departments).toContainEqual({ id: NO_DEPARTMENT_FILTER, name: 'No department' });
    });
  });

  it('never writes', async () => {
    const counts = async () => [await prisma.workSession.count(), await prisma.breakLog.count(), await prisma.ticketTimeLog.count(), await prisma.user.count()];
    const before = await counts();
    for (const c of CASES) await insights.dashboard(c.viewer, c.query as any);
    expect(await counts()).toEqual(before);
  });
});
