/**
 * Work and Productivity -> Workday against real PostgreSQL.
 * Synthetic people and sessions only, ids prefixed wp3. Workday, meeting and
 * break hours and workdays recorded are checked against SQL written
 * independently of the service, over work_sessions and break_logs.
 *
 * What the seed covers:
 *  - a person-day of two sessions (added up into one workday)
 *  - a cancelled meeting row: plain work, neither meeting nor break
 *  - a CALL row: a break
 *  - an auto-closed day (midnight close) and an inactivity logout: kept apart
 *  - a session open since an earlier day (needs review: kept apart, never its live minutes)
 *  - a session open today with an open meeting (in a meeting now)
 *  - a day of more than 16 hours outside the dates (needs review all the same)
 *  - a session that ends before it starts (needs review; the app should never write one)
 *  - someone who has left (past totals keep them), the Testing department and a system account (never counted)
 *
 *   COMPANY    = ADM MGR E1 E2 E3 LEFT       (Testing and system accounts left out)
 *   TEAM (MGR) = E1 E2
 */
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { ProductivityAnalyticsService } from '../../src/modules/platform/work-analytics/productivity/productivity-analytics.service';
import type { WorkdayAttentionData, WorkdayOverviewData, WorkdayPeopleData } from '../../src/modules/platform/work-analytics/workday/workday-analytics.types';
import { teamTodayOf } from './team-today-of';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-20T06:00:00.000Z'); // 20 Nov 2026, 11:30 IST
const DA = 'd-wp3-alpha';
const DB = 'd-wp3-beta';
const DT = 'd-wp3-testing';
const ADM = 'u-wp3-adm';
const MGR = 'u-wp3-mgr';
const E1 = 'u-wp3-e1';
const E2 = 'u-wp3-e2';
const E3 = 'u-wp3-e3';
const LEFT = 'u-wp3-left';
const TST = 'u-wp3-tst';
const SYS = 'u-wp3-sys';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [MGR]: 'MANAGER', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [E3]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [TST]: 'EMPLOYEE', [SYS]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string | null> = { [ADM]: null, [MGR]: DA, [E1]: DA, [E2]: DA, [E3]: DB, [LEFT]: DA, [TST]: DT, [SYS]: DA };
const viewer = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: false });

const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000+05:30`);
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const QUERY = { from: '2026-10', to: '2026-11' };
const NOW_SQL = `TIMESTAMP '2026-11-20 06:00:00'`;

let seq = 0;
function ws(userId: string, date: string, start: string | null, end: string | null, data: Record<string, unknown> = {}) {
  seq += 1;
  return {
    id: `ws-wp3-${seq}`,
    userId,
    date: day(date),
    loginAt: start ? ist(date, start) : null,
    startWorkAt: start ? ist(date, start) : null,
    logoutAt: end ? ist(date, end) : null,
    status: end ? 'LOGGED_OUT' : 'WORKING',
    ...data,
  };
}
function bl(session: { id: string; userId: string; date: Date }, breakType: string, start: string, end: string | null, minutes: number | null, source: string | null = null) {
  seq += 1;
  const date = session.date.toISOString().slice(0, 10);
  return {
    id: `bl-wp3-${seq}`,
    userId: session.userId,
    workSessionId: session.id,
    breakType,
    source,
    startAt: ist(date, start),
    endAt: end ? ist(date, end) : null,
    durationMinutes: minutes,
  };
}

describe('WP3 Work and Productivity -> Workday (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let views: WorkAnalyticsService;
  const n = async (sql: string) => Number(((await prisma.$queryRawUnsafe(sql)) as Array<{ n: unknown }>)[0].n ?? 0);

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const hierarchy = new OperationalHierarchyScopeService(prisma);
    const access = new WorkAccessService(new FeatureFlagsService(prisma), hierarchy, new HrScopeService(hierarchy));
    const ticketsService = new TicketsAnalyticsService(prisma, tva, new TicketTimingService(prisma, tva), access);
    const workdayService = new WorkdayAnalyticsService(prisma, tva, access);
    views = new WorkAnalyticsService(access, prisma, ticketsService, workdayService, teamTodayOf(prisma, tva, access, hierarchy, ticketsService, workdayService), new ProductivityAnalyticsService(prisma, tva, access, ticketsService), null as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        break_logs, work_sessions, meetings, hierarchy_assignments, organization_reporting_lines, manager_dept_access,
        app_settings, operational_events, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'WP3 Alpha' }, { id: DB, name: 'WP3 Beta' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-wp3-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-wp3-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isSystemAccount: id === SYS,
          isActive: id !== LEFT,
        } as any,
      });
    }
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-wp3-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-wp3-e2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E2, assigneeUserId: MGR, effectiveFrom: since },
      ] as any,
    });
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.workProductivity': true, 'analytics.workProductivity.workday': true } } as any });

    const e1a = ws(E1, '2026-11-10', '09:00', '13:00', { totalWorkMinutes: 210, totalBreakMinutes: 30 });
    const e1b = ws(E1, '2026-11-10', '14:00', '18:00', { totalWorkMinutes: 225, totalBreakMinutes: 15, continuationOfSessionId: e1a.id });
    const e1c = ws(E1, '2026-10-15', '09:30', '18:30', { totalWorkMinutes: 480, totalBreakMinutes: 60 });
    const e1d = ws(E1, '2026-11-13', '09:00', '12:00', { totalWorkMinutes: 180, closureReason: 'AUTO_LOGOUT_INACTIVE' });
    const e2a = ws(E2, '2026-11-11', '09:00', '23:59', { totalWorkMinutes: 899, status: 'AUTO_CLOSED', autoClosed: true, autoClosedAt: ist('2026-11-11', '23:59'), closureReason: 'AUTO_CLOSE' });
    const e2b = ws(E2, '2026-11-18', '09:41', null);
    const e3a = ws(E3, '2026-11-20', '09:30', null);
    const e3b = ws(E3, '2026-09-01', '06:00', '23:30', { totalWorkMinutes: 1050 });
    const e3c = ws(E3, '2026-11-12', '09:32', '08:55', { totalWorkMinutes: 0 });
    const left = ws(LEFT, '2026-10-20', '10:00', '15:00', { totalWorkMinutes: 300 });
    const tst = ws(TST, '2026-11-10', '09:00', '17:00', { totalWorkMinutes: 480 });
    const sys = ws(SYS, '2026-11-10', '09:00', '17:00', { totalWorkMinutes: 480 });
    const loginOnly = ws(E1, '2026-11-14', null, null, { status: 'LOGGED_IN' });
    await prisma.workSession.createMany({ data: [e1a, e1b, e1c, e1d, e2a, e2b, e3a, e3b, e3c, left, tst, sys, loginOnly] as any });
    await prisma.breakLog.createMany({
      data: [
        bl(e1a, 'LUNCH', '12:00', '12:30', 30),
        bl(e1a, 'MEETING', '10:00', '10:45', 45, 'MEETING_V2'),
        bl(e1b, 'CALL', '15:00', '15:15', 15, 'CALL'),
        bl(e1c, 'MEETING', '10:00', '11:00', 60, 'MEETING_CANCELLED'),
        bl(e1c, 'LUNCH', '13:00', '14:00', 60),
        bl(e3a, 'MEETING', '11:00', null, null, 'MEETING_V2'),
        bl(tst, 'LUNCH', '12:00', '13:00', 60),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  // ── Independent SQL over work_sessions and break_logs ───────────────────
  const COMPANY = `(u."isSystemAccount" = false AND (u."departmentId" IS NULL OR u."departmentId" <> '${DT}'))`;
  const TEAM_MGR = `u.id IN ('${E1}', '${E2}')`;
  const sql = (people: string) => `
    WITH s AS (
      SELECT ws.*, (ws."autoClosed" OR COALESCE(ws."closureReason", '') = 'AUTO_LOGOUT_INACTIVE') AS auto
      FROM work_sessions ws JOIN users u ON u.id = ws."userId"
      WHERE ${people} AND ws."startWorkAt" IS NOT NULL AND ws.date >= DATE '2026-10-01' AND ws.date < DATE '2026-12-01'
    ),
    b AS (
      SELECT bl."workSessionId", bl."breakType", bl.source,
        CASE WHEN bl."endAt" IS NULL THEN floor(extract(epoch FROM (${NOW_SQL} - bl."startAt")) / 60)
             ELSE COALESCE(bl."durationMinutes", floor(extract(epoch FROM (bl."endAt" - bl."startAt")) / 60)) END AS m
      FROM break_logs bl
    ),
    per AS (
      SELECT s.id, s."userId", s.date,
        CASE WHEN s."logoutAt" IS NULL AND s.date < DATE '2026-11-20' THEN s."totalWorkMinutes"
             WHEN s."logoutAt" IS NULL
             THEN GREATEST(0, floor(extract(epoch FROM (${NOW_SQL} - s."startWorkAt")) / 60) - COALESCE((SELECT sum(m) FROM b WHERE b."workSessionId" = s.id AND b."breakType" <> 'MEETING'), 0))
             ELSE s."totalWorkMinutes" END AS work,
        COALESCE((SELECT sum(m) FROM b WHERE b."workSessionId" = s.id AND b."breakType" = 'MEETING' AND b.source IS DISTINCT FROM 'MEETING_CANCELLED'), 0) AS meet,
        COALESCE((SELECT sum(m) FROM b WHERE b."workSessionId" = s.id AND b."breakType" <> 'MEETING'), 0) AS brk
      FROM s
    ),
    -- A workday: auto-closed, or NEEDS_REVIEW (a session open from an earlier day, or over 960 minutes).
    d AS (
      SELECT s."userId", s.date, bool_or(s.auto) AS auto,
        bool_or(s."logoutAt" IS NULL AND s.date < DATE '2026-11-20') OR sum(per.work) > 960 AS review
      FROM s JOIN per ON per.id = s.id GROUP BY 1, 2
    )
    SELECT
      (SELECT count(*) FROM d) AS workdays,
      (SELECT COALESCE(sum(work), 0) FROM per JOIN d USING ("userId", date) WHERE NOT d.auto AND NOT d.review) AS work,
      (SELECT COALESCE(sum(meet), 0) FROM per JOIN d USING ("userId", date) WHERE NOT d.auto AND NOT d.review) AS meet,
      (SELECT COALESCE(sum(brk), 0) FROM per JOIN d USING ("userId", date) WHERE NOT d.auto AND NOT d.review) AS brk,
      (SELECT COALESCE(sum(work), 0) FROM per JOIN d USING ("userId", date) WHERE d.auto) AS auto_work,
      (SELECT count(*) FROM d WHERE d.auto) AS auto_days,
      (SELECT COALESCE(sum(work), 0) FROM per JOIN d USING ("userId", date) WHERE NOT d.auto AND d.review) AS review_work,
      (SELECT count(*) FROM d WHERE NOT d.auto AND d.review) AS review_days`;
  const expected = async (people: string) => {
    const [r] = (await prisma.$queryRawUnsafe(sql(people))) as Array<Record<string, unknown>>;
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as Record<'workdays' | 'work' | 'meet' | 'brk' | 'auto_work' | 'auto_days' | 'review_work' | 'review_days', number>;
  };
  const h1 = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

  const get = async <T>(who: string, view: string, query: Record<string, string> = QUERY) =>
    (await views.wpView(viewer(who), 'workday', view, query)) as any as { data: T; filters: any; options: any; state: string };

  it('company: workday, meeting and break hours and workdays recorded equal the SQL', async () => {
    const { data, state, options } = await get<WorkdayOverviewData>(ADM, 'overview');
    expect(state).toBe('ready');
    const e = await expected(COMPANY);
    // Hand-worked: 8 workdays (E1 x3 + the login-only day not counted, E2 x2, E3 x2 in the dates, LEFT x1).
    // The day open since 18 Nov is kept apart for review with its stored 0 minutes (its live 2,989 are never added).
    expect(e).toEqual({ workdays: 8, work: 435 + 480 + 120 + 0 + 300, meet: 45 + 30, brk: 30 + 15 + 60, auto_work: 180 + 899, auto_days: 2, review_work: 0, review_days: 1 });
    expect(data.kpis.workdaysRecorded).toEqual({ state: 'available', count: e.workdays, sessions: 9 });
    expect(data.kpis.workdayHours.hours).toBe(h1(e.work));
    expect(data.kpis.meetingHours.hours).toBe(h1(e.meet));
    expect(data.kpis.meetingHours.share.numerator).toBe(e.meet);
    expect(data.kpis.meetingHours.share.denominator).toBe(e.work);
    expect(data.kpis.breakHours.hours).toBe(h1(e.brk));
    expect(data.kpis.autoClosed).toMatchObject({ workdays: e.auto_days, hours: h1(e.auto_work) });
    expect(data.kpis.keptApartForReview).toEqual({ state: 'available', workdays: e.review_days, hours: h1(e.review_work) });
    expect(data.kpis.workdayHours.keptApartHours).toBe(h1(e.auto_work + e.review_work));
    const counted = e.workdays - e.auto_days - e.review_days;
    expect(data.kpis.averageWorkday).toMatchObject({ minutes: Math.round(e.work / counted), workdays: counted });
    expect(data.charts.hoursByMonth.map((m) => m.month)).toEqual(['2026-10', '2026-11']);
    expect(options).toMatchObject({ firstMonth: '2026-09', currentMonth: '2026-11', financialYearStart: '2026-04' });
    expect(options.departments.map((d: any) => d.id)).toEqual([DA, DB]);
  });

  it('company: live figures and needs review', async () => {
    const { data } = await get<WorkdayAttentionData>(ADM, 'attention');
    expect(data.kpis.activeNow).toEqual({ state: 'available', total: 2, working: 1, inMeeting: 1, onBreakOrCall: 0, idle: 0 });
    expect(data.kpis.needsReviewNow).toEqual({ state: 'available', total: 3, openFromEarlierDay: 1, over16Hours: 1, endBeforeStart: 1 });
    expect(data.needsReview.map((r) => [r.kind, r.userId, r.day])).toEqual([
      ['openFromEarlierDay', E2, '2026-11-18'],
      ['over16Hours', E3, '2026-09-01'],
      ['endBeforeStart', E3, '2026-11-12'],
    ]);
    const backwards = await n(`SELECT count(*) n FROM work_sessions ws JOIN users u ON u.id = ws."userId" WHERE ${COMPANY} AND ws."logoutAt" < ws."startWorkAt"`);
    expect(data.kpis.needsReviewNow.endBeforeStart).toBe(backwards);
    expect(data.autoClosed).toMatchObject({ page: 1, pageSize: 25, pages: 1, total: 2 });
    expect(data.autoClosed.rows.map((r) => [r.userId, r.day, r.how, r.minutes])).toEqual([
      [E1, '2026-11-13', 'inactivityLogout', 180],
      [E2, '2026-11-11', 'midnightClose', 899],
    ]);
    await expect(get(ADM, 'attention', { page: '0' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('manager: their team only, by the same SQL', async () => {
    const { data } = await get<WorkdayPeopleData>(MGR, 'people');
    const e = await expected(TEAM_MGR);
    expect(data.rows.map((r) => r.userId)).toEqual([E1, E2]);
    expect(data.kpis.workdaysRecorded.count).toBe(e.workdays);
    expect(data.kpis.workdayHours.hours).toBe(h1(e.work));
    expect(data.kpis.meetingHours.hours).toBe(h1(e.meet));
    expect(data.kpis.breakHours.hours).toBe(h1(e.brk));
    expect(data.totals.everyone).toMatchObject({ people: 2, workdays: e.workdays, hours: h1(e.work), meetingHours: h1(e.meet), breakHours: h1(e.brk) });
    expect(data.rows.find((r) => r.userId === E2)).toMatchObject({ workdays: 2, autoClosed: 1, now: 'WORKING', reasons: ['workday still open'] });
    expect(data.rows.find((r) => r.userId === E1)).toMatchObject({ workdays: 3, autoClosed: 1, now: 'NO_WORKDAY_TODAY', reasons: [] });
  });

  it('filters narrow and never widen', async () => {
    await expect(get(MGR, 'overview', { ...QUERY, departmentId: DB })).rejects.toBeInstanceOf(BadRequestException);
    await expect(get(ADM, 'overview', { ...QUERY, departmentId: DT })).rejects.toBeInstanceOf(BadRequestException);
    await expect(get(ADM, 'overview', { from: '2026-12', to: '2026-12' })).rejects.toBeInstanceOf(BadRequestException);
    const beta = await get<WorkdayOverviewData>(ADM, 'overview', { ...QUERY, departmentId: DB });
    const e = await expected(`${COMPANY} AND u."departmentId" = '${DB}'`);
    expect(beta.data.kpis.workdaysRecorded.count).toBe(e.workdays);
    expect(beta.data.kpis.workdayHours.hours).toBe(h1(e.work));
    const search = await get<WorkdayPeopleData>(ADM, 'people', { ...QUERY, q: 'e3' });
    expect(search.data.rows.map((r) => r.userId)).toEqual([E3]);
  });

  it('employees are refused; unknown views are 404; no view writes anything', async () => {
    await expect(get(E1, 'overview')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(get(ADM, 'reviews')).rejects.toBeInstanceOf(NotFoundException);
    const fingerprint = () =>
      prisma.$queryRawUnsafe(`SELECT
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM work_sessions t) AS ws,
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM break_logs t) AS bl,
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM users t) AS u,
        (SELECT count(*)::int FROM operational_events) AS ev,
        (SELECT count(*)::int FROM daily_attendance) AS da`);
    const before = await fingerprint();
    for (const who of [ADM, MGR]) for (const v of ['overview', 'attention', 'people']) await get(who, v);
    const csv = await views.workdayPeopleCsv(viewer(MGR), QUERY);
    const people = await get<WorkdayPeopleData>(MGR, 'people');
    expect(csv.body.startsWith('﻿Person,Department,Team lead,Workdays')).toBe(true);
    expect(csv.body.trim().split('\r\n')).toHaveLength(1 + people.data.rows.length);
    await expect(views.workdayPeopleCsv(viewer(E1), QUERY)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await fingerprint()).toEqual(before);
  });
});
