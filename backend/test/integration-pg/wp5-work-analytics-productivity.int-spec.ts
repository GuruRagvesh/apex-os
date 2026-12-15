/**
 * Work and Productivity -> Productivity against real PostgreSQL.
 * Synthetic people only, ids prefixed wp5. Each worked example has its own
 * person, so its minutes can be read off that person's row. Expected minutes
 * are written out by hand next to each case. All times are India time.
 *
 * Rules (owner, 14 Dec 2026):
 *  - Comparable work = workday time with meetings and breaks taken out.
 *  - Days left out: auto-closed workdays and NEEDS_REVIEW workdays (open from
 *    an earlier day, or over 16 hours). Same rule as Workday.
 *  - Matched = overlap of comparable work with the UNION of the person's ticket
 *    timers. Timer overlap = the extra minutes of timers running together.
 *  - Intervals split at midnight India time; minutes, rounded only for display.
 *  - Coverage = matched ÷ comparable, added up first. No denominator: null ("—").
 *  - Meeting tickets and tickets waiting for creation approval are left out.
 *  - A timer entry over 10 hours is left out of timer overlap. It counts for
 *    matching only in the workday it started in (that workday's span, or its
 *    start day when it started outside any workday); it adds nothing to later
 *    workdays. Each one is listed in Recording gaps as "Timer ran over 10 h"
 *    (owner, 14 Dec 2026).
 *
 *   COMPANY = ADM P1..P11 (Testing and system accounts left out)
 */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import { WorkdayAnalyticsService } from '../../src/modules/platform/work-analytics/workday/workday-analytics.service';
import { ProductivityAnalyticsService } from '../../src/modules/platform/work-analytics/productivity/productivity-analytics.service';
import type {
  ProductivityCoverageData,
  ProductivityGapsData,
  ProductivityPeopleData,
  ProductivityPersonRow,
} from '../../src/modules/platform/work-analytics/productivity/productivity-analytics.types';
import type { TicketsAnalyticsData } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.types';
import { teamTodayOf } from './team-today-of';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-20T06:00:00.000Z'); // Fri 20 Nov 2026, 11:30 IST
const DA = 'd-wp5-alpha';
const DT = 'd-wp5-testing';
const ADM = 'u-wp5-adm';
const P = (n: number) => `u-wp5-p${n}`;
const TST = 'u-wp5-tst';
const SYS = 'u-wp5-sys';
const EMP = 'u-wp5-emp';
const PEOPLE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(P);
const ROLE_OF: Record<string, string> = Object.fromEntries([[ADM, 'ADMIN'], [TST, 'EMPLOYEE'], [SYS, 'EMPLOYEE'], [EMP, 'EMPLOYEE'], ...PEOPLE.map((p) => [p, 'EMPLOYEE'])]);
const DEPT_OF: Record<string, string | null> = Object.fromEntries([[ADM, null], [TST, DT], [SYS, DA], [EMP, DA], ...PEOPLE.map((p) => [p, DA])]);
const viewer = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: false });

const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000+05:30`);
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const QUERY = { from: '2026-11', to: '2026-11' };

let seq = 0;
/** A workday session from start to end (end may be on the next date: pass endDate). */
function ws(userId: string, date: string, start: string, end: string | null, data: Record<string, unknown> = {}, endDate = date) {
  seq += 1;
  return {
    id: `ws-wp5-${seq}`,
    userId,
    date: day(date),
    loginAt: ist(date, start),
    startWorkAt: ist(date, start),
    logoutAt: end ? ist(endDate, end) : null,
    status: end ? 'LOGGED_OUT' : 'WORKING',
    ...data,
  };
}
function bl(session: { id: string; userId: string; date: Date }, breakType: string, start: string, end: string, minutes: number) {
  seq += 1;
  const date = session.date.toISOString().slice(0, 10);
  return { id: `bl-wp5-${seq}`, userId: session.userId, workSessionId: session.id, breakType, startAt: ist(date, start), endAt: ist(date, end), durationMinutes: minutes };
}
function ticket(id: string, owner: string, data: Record<string, unknown> = {}) {
  seq += 1;
  return { id, ticketId: `WP5-${String(seq).padStart(3, '0')}`, title: `Synthetic ticket ${id}`, category: 'OPERATIONS', createdById: ADM, assignedToId: owner, departmentId: DA, createdAt: ist('2026-11-01', '09:00'), status: 'IN_PROGRESS', ...data };
}
/** A timer row from start to end (end null = still running). */
function timer(ticketId: string, userId: string, startDate: string, start: string, endDate: string | null, end: string | null, data: Record<string, unknown> = {}) {
  seq += 1;
  const startedAt = ist(startDate, start);
  const endedAt = endDate && end ? ist(endDate, end) : null;
  return {
    id: `tl-wp5-${seq}`,
    ticketId,
    userId,
    stage: 'WORK',
    ownerType: 'ASSIGNEE',
    source: 'SYSTEM',
    startedAt,
    endedAt,
    durationSeconds: endedAt ? Math.round((endedAt.getTime() - startedAt.getTime()) / 1000) : null,
    ...data,
  };
}

describe('WP5 Work and Productivity -> Productivity (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let views: WorkAnalyticsService;
  const get = <T>(who: string, view: string, query: Record<string, unknown> = QUERY) =>
    views.wpView(viewer(who), 'productivity', view, query) as Promise<{ state: string; data: T }>;
  const row = (rows: ProductivityPersonRow[], id: string) => rows.find((r) => r.userId === id)!;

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
    const productivity = new ProductivityAnalyticsService(prisma, tva, access, ticketsService);
    views = new WorkAnalyticsService(access, prisma, ticketsService, workdayService, teamTodayOf(prisma, tva, access, hierarchy, ticketsService, workdayService), productivity, null as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        meetings, review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types, break_logs, work_sessions,
        hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings, operational_events,
        users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'WP5 Alpha' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-wp5-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: { id, roleId: roleIds[ROLE_OF[id]], name: id.replace('u-wp5-', 'Person '), departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x', isSystemAccount: id === SYS } as any,
      });
    }
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.workProductivity': true, 'analytics.workProductivity.productivity': true } } as any });

    const tickets = PEOPLE.map((p, i) => ticket(`t-wp5-${i + 1}`, p));
    await prisma.ticket.createMany({
      data: [
        ...tickets,
        ticket('t-wp5-3b', P(3)),
        ticket('t-wp5-11b', P(11)),
        ticket('t-wp5-meet', P(1)),
        ticket('t-wp5-pend', P(1), { status: 'PENDING_APPROVAL' }),
        ticket('t-wp5-tst', TST),
        ticket('t-wp5-sys', SYS),
      ] as any,
    });
    await prisma.meeting.create({
      data: { id: 'm-wp5', topic: 'Synthetic meeting', meetingType: 'INTERNAL', timingMode: 'IMMEDIATE', organizerId: P(1), organizerNameSnapshot: 'Person p1', counterpartyId: P(2), counterpartyNameSnapshot: 'Person p2', ticketId: 't-wp5-meet' } as any,
    });

    // 1. Mon 2 Nov: workday 09:00-18:00, timer 10:00-12:00 fully inside.
    //    Also left out: a meeting-ticket timer, a creation-request timer and a reviewer's timer.
    const s1 = ws(P(1), '2026-11-02', '09:00', '18:00', { totalWorkMinutes: 540 });
    // 2. Tue 3 Nov: workday 09:00-17:00, timer 08:00-10:00 starts before it.
    const s2 = ws(P(2), '2026-11-03', '09:00', '17:00', { totalWorkMinutes: 480 });
    // 3. Wed 4 Nov: workday 09:00-17:00, timers 10:00-12:00 and 11:00-13:00 overlap.
    const s3 = ws(P(3), '2026-11-04', '09:00', '17:00', { totalWorkMinutes: 480 });
    // 4. Thu 5 Nov: workday 09:00-17:00, meeting 11:00-12:00, lunch 13:00-13:30; timer 10:30-14:00 runs through both.
    const s4 = ws(P(4), '2026-11-05', '09:00', '17:00', { totalWorkMinutes: 450, totalBreakMinutes: 30 });
    // 5. Fri 6 Nov 20:00 - Sat 7 Nov 02:00 workday; timer 23:00 - 01:00 crosses midnight too.
    const s5 = ws(P(5), '2026-11-06', '20:00', '02:00', { totalWorkMinutes: 360 }, '2026-11-07');
    // 6. Mon 9 Nov: no workday at all; timer 10:00-11:30.
    // 7. Tue 10 Nov: workday 09:00-17:00, no timer.
    const s7 = ws(P(7), '2026-11-10', '09:00', '17:00', { totalWorkMinutes: 480 });
    // 8. Wed 11 Nov auto-closed (timer 10:00-11:00), Thu 12 Nov over 16 hours (timer 10:00-11:00),
    //    Fri 13 Nov a plain day 09:00-10:00 with timer 09:00-09:30.
    const s8a = ws(P(8), '2026-11-11', '09:00', '23:59', { totalWorkMinutes: 899, status: 'AUTO_CLOSED', autoClosed: true, autoClosedAt: ist('2026-11-11', '23:59'), closureReason: 'AUTO_CLOSE' });
    const s8b = ws(P(8), '2026-11-12', '06:00', '23:00', { totalWorkMinutes: 1020 });
    const s8c = ws(P(8), '2026-11-13', '09:00', '10:00', { totalWorkMinutes: 60 });
    // 9. Today, Fri 20 Nov: workday open since 09:00; timer running since 10:00. Now = 11:30.
    const s9 = ws(P(9), '2026-11-20', '09:00', null);
    // 10. Next-day case: Tue 17 Nov workday 09:00-17:00, timer started 10:00 and never stopped;
    //     Wed 18 and Thu 19 Nov normal workdays 09:00-17:00 and no other timer. The timer still runs now (20 Nov 11:30).
    const s10a = ws(P(10), '2026-11-17', '09:00', '17:00', { totalWorkMinutes: 480 });
    const s10b = ws(P(10), '2026-11-18', '09:00', '17:00', { totalWorkMinutes: 480 });
    const s10c = ws(P(10), '2026-11-19', '09:00', '17:00', { totalWorkMinutes: 480 });
    // 11. Long timer: Mon 16 Nov workday 09:00-18:00; timer 08:00-19:00 (11 h, over 10 h) and timer 10:00-11:00.
    const s11 = ws(P(11), '2026-11-16', '09:00', '18:00', { totalWorkMinutes: 540 });
    // Never counted: the Testing department and a system account.
    const st = ws(TST, '2026-11-02', '09:00', '17:00', { totalWorkMinutes: 480 });
    const ss = ws(SYS, '2026-11-02', '09:00', '17:00', { totalWorkMinutes: 480 });
    await prisma.workSession.createMany({ data: [s1, s2, s3, s4, s5, s7, s8a, s8b, s8c, s9, s10a, s10b, s10c, s11, st, ss] as any });
    await prisma.breakLog.createMany({ data: [bl(s4, 'MEETING', '11:00', '12:00', 60), bl(s4, 'LUNCH', '13:00', '13:30', 30)] as any });

    await prisma.ticketTimeLog.createMany({
      data: [
        timer('t-wp5-1', P(1), '2026-11-02', '10:00', '2026-11-02', '12:00'),
        timer('t-wp5-meet', P(1), '2026-11-02', '13:00', '2026-11-02', '14:00'),
        timer('t-wp5-pend', P(1), '2026-11-02', '14:00', '2026-11-02', '15:00'),
        timer('t-wp5-1', P(1), '2026-11-02', '15:00', '2026-11-02', '16:00', { ownerType: 'REVIEWER', stage: 'REVIEW' }),
        timer('t-wp5-2', P(2), '2026-11-03', '08:00', '2026-11-03', '10:00'),
        timer('t-wp5-3', P(3), '2026-11-04', '10:00', '2026-11-04', '12:00'),
        timer('t-wp5-3b', P(3), '2026-11-04', '11:00', '2026-11-04', '13:00'),
        timer('t-wp5-4', P(4), '2026-11-05', '10:30', '2026-11-05', '14:00'),
        timer('t-wp5-5', P(5), '2026-11-06', '23:00', '2026-11-07', '01:00'),
        timer('t-wp5-6', P(6), '2026-11-09', '10:00', '2026-11-09', '11:30'),
        timer('t-wp5-8', P(8), '2026-11-11', '10:00', '2026-11-11', '11:00'),
        timer('t-wp5-8', P(8), '2026-11-12', '10:00', '2026-11-12', '11:00'),
        timer('t-wp5-8', P(8), '2026-11-13', '09:00', '2026-11-13', '09:30'),
        timer('t-wp5-9', P(9), '2026-11-20', '10:00', null, null),
        timer('t-wp5-10', P(10), '2026-11-17', '10:00', null, null),
        timer('t-wp5-11', P(11), '2026-11-16', '08:00', '2026-11-16', '19:00'),
        timer('t-wp5-11b', P(11), '2026-11-16', '10:00', '2026-11-16', '11:00'),
        timer('t-wp5-tst', TST, '2026-11-02', '10:00', '2026-11-02', '12:00'),
        timer('t-wp5-sys', SYS, '2026-11-02', '10:00', '2026-11-02', '12:00'),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('hand-worked examples (people view, one person per case)', () => {
    let rows: ProductivityPersonRow[];
    beforeAll(async () => {
      rows = (await get<ProductivityPeopleData>(ADM, 'people')).data.rows;
    });

    it('1. one timer fully inside the workday: 540 comparable, 120 matched (meeting-ticket, creation-request and reviewer timers left out)', () => {
      expect(row(rows, P(1))).toMatchObject({ daysCompared: 1, comparableMinutes: 540, matchedMinutes: 120, unmatchedMinutes: 420, overlapMinutes: 0, daysNoTicketWork: 0, daysLeftOut: 0 });
      expect(row(rows, P(1)).coverage.value).toBeCloseTo((120 / 540) * 100, 10);
    });

    it('2. timer starts before the workday: only 09:00-10:00 matches (60 of 120); 60 minutes are outside the workday', async () => {
      expect(row(rows, P(2))).toMatchObject({ comparableMinutes: 480, matchedMinutes: 60, overlapMinutes: 0 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps', { ...QUERY, kind: 'outsideWorkday' })).data.rows;
      expect(gaps.filter((g) => g.userId === P(2))).toEqual([expect.objectContaining({ kind: 'outsideWorkday', day: '2026-11-03', minutes: 60 })]);
    });

    it('3. two overlapping timers count once: union 10:00-13:00 = 180 matched; 60 minutes of overlap', async () => {
      expect(row(rows, P(3))).toMatchObject({ comparableMinutes: 480, matchedMinutes: 180, overlapMinutes: 60 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps', { ...QUERY, kind: 'overlappingTimers' })).data.rows;
      expect(gaps.filter((g) => g.userId === P(3))).toEqual([expect.objectContaining({ day: '2026-11-04', minutes: 60 })]);
    });

    it('4. timer through a meeting and a break: 480 - 60 meeting - 30 break = 390 comparable; matched 30 + 60 + 30 = 120; nothing "outside"', async () => {
      expect(row(rows, P(4))).toMatchObject({ comparableMinutes: 390, matchedMinutes: 120, overlapMinutes: 0 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps')).data.rows;
      expect(gaps.filter((g) => g.userId === P(4))).toEqual([]);
    });

    it('5. workday and timer both cross midnight: 240 + 120 = 360 comparable, 60 + 60 = 120 matched, one day compared', async () => {
      expect(row(rows, P(5))).toMatchObject({ daysCompared: 1, comparableMinutes: 360, matchedMinutes: 120, overlapMinutes: 0 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps')).data.rows;
      expect(gaps.filter((g) => g.userId === P(5))).toEqual([]);
    });

    it('6. ticket time on a day with no workday: nothing comparable, coverage "—" (null), a "no workday" gap of 90 minutes', async () => {
      expect(row(rows, P(6))).toMatchObject({ daysCompared: 0, comparableMinutes: 0, matchedMinutes: 0 });
      expect(row(rows, P(6)).coverage.value).toBeNull();
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps', { ...QUERY, kind: 'noWorkday' })).data.rows;
      expect(gaps.filter((g) => g.userId === P(6))).toEqual([expect.objectContaining({ day: '2026-11-09', minutes: 90 })]);
    });

    it('7. a workday with no ticket timer: 480 comparable, 0 matched, coverage 0% (not "—"), one day with no ticket work', async () => {
      expect(row(rows, P(7))).toMatchObject({ daysCompared: 1, comparableMinutes: 480, matchedMinutes: 0, daysNoTicketWork: 1 });
      expect(row(rows, P(7)).coverage.value).toBe(0);
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps', { ...QUERY, kind: 'noTicketWork' })).data.rows;
      expect(gaps.filter((g) => g.userId === P(7))).toEqual([expect.objectContaining({ day: '2026-11-10', minutes: 480 })]);
    });

    it('8. auto-closed and over-16-hours days are both left out (2 days left out); only 13 Nov is compared: 60 comparable, 30 matched', async () => {
      expect(row(rows, P(8))).toMatchObject({ daysCompared: 1, daysLeftOut: 2, comparableMinutes: 60, matchedMinutes: 30, daysNoTicketWork: 0 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps')).data.rows.filter((g) => g.userId === P(8));
      expect(gaps).toEqual([expect.objectContaining({ kind: 'autoClosed', day: '2026-11-11', minutes: null })]);
    });

    it('9. a timer still running now: workday 09:00-11:30 = 150 comparable, timer 10:00-11:30 = 90 matched', () => {
      expect(row(rows, P(9))).toMatchObject({ daysCompared: 1, comparableMinutes: 150, matchedMinutes: 90 });
    });

    it('10. next-day case: a timer over 10 hours counts only in the workday it started in; days 2 and 3 get 0 matched from it', async () => {
      // The timer runs from 17 Nov 10:00 to now (20 Nov 11:30) = 4410 minutes, so it is over 10 hours.
      // It counts in the 17 Nov workday (09:00-17:00) and up to the end of 17 Nov: 10:00-24:00.
      // 17 Nov: 420 matched (10:00-17:00), 420 outside the workday (17:00-24:00).
      // 18 and 19 Nov: workdays of 480 with 0 matched -> two days with no ticket work. 20 Nov: nothing.
      expect(row(rows, P(10))).toMatchObject({ daysCompared: 3, comparableMinutes: 1440, matchedMinutes: 420, unmatchedMinutes: 1020, overlapMinutes: 0, daysNoTicketWork: 2, daysLeftOut: 0 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps')).data.rows.filter((g) => g.userId === P(10));
      expect(gaps.map((g) => [g.kind, g.day, g.minutes])).toEqual([
        ['noTicketWork', '2026-11-19', 480],
        ['noTicketWork', '2026-11-18', 480],
        ['outsideWorkday', '2026-11-17', 420],
        ['longTimer', '2026-11-17', 4410],
      ]);
    });

    it('11. a timer over 10 hours is left out of timer overlap only: matched 540 of 540, overlap 0 (would be 60), 120 outside the workday', async () => {
      // Union of 08:00-19:00 and 10:00-11:00 = 08:00-19:00; matched = workday 09:00-18:00 = 540; outside 08-09 and 18-19 = 120.
      // Overlap without the 11 h timer: only 10:00-11:00 is left, nothing runs together -> 0.
      expect(row(rows, P(11))).toMatchObject({ daysCompared: 1, comparableMinutes: 540, matchedMinutes: 540, overlapMinutes: 0 });
      const gaps = (await get<ProductivityGapsData>(ADM, 'gaps')).data.rows.filter((g) => g.userId === P(11));
      expect(gaps.map((g) => [g.kind, g.day, g.minutes])).toEqual([
        ['outsideWorkday', '2026-11-16', 120],
        ['longTimer', '2026-11-16', 660],
      ]);
    });
  });

  it('KPIs add minutes up first; Testing and system accounts are never counted', async () => {
    const { data } = await get<ProductivityCoverageData>(ADM, 'coverage');
    // comparable 540+480+480+390+360+0+480+60+150+1440+540 = 4920; matched 120+60+180+120+120+0+0+30+90+420+540 = 1680
    expect(data.kpis.comparableHours).toMatchObject({ minutes: 4920, days: 12, people: 10 });
    expect(data.kpis.matchedHours.minutes).toBe(1680);
    expect(data.kpis.coverage.rate).toMatchObject({ numerator: 1680, denominator: 4920 });
    expect(data.kpis.unmatchedHours.minutes).toBe(3240);
    expect(data.kpis.daysNoTicketWork).toMatchObject({ count: 3, share: { numerator: 3, denominator: 12 } });
    expect(data.kpis.timerOverlap.minutes).toBe(60);
    expect(data.kpis.daysLeftOut).toMatchObject({ count: 2, share: { numerator: 2, denominator: 14 } });
    const nov = data.charts.months.find((m) => m.month === '2026-11')!;
    expect(nov).toMatchObject({ partial: true, comparableMinutes: 4920, matchedMinutes: 1680, daysCompared: 12, daysLeftOut: 2, overlapMinutes: 60, daysNoTicketWork: 3 });
  });

  it('comparable minutes reconcile with SQL over the source rows: (end - start) - meeting and break minutes, kept-apart days out', async () => {
    const sql = Number(
      (
        (await prisma.$queryRawUnsafe(`
          SELECT COALESCE(SUM(
            EXTRACT(EPOCH FROM (COALESCE(s."logoutAt", TIMESTAMP '2026-11-20 06:00:00') - s."startWorkAt")) / 60
            - COALESCE((SELECT SUM(b."durationMinutes") FROM break_logs b WHERE b."workSessionId" = s.id), 0)
          ), 0) AS n
          FROM work_sessions s JOIN users u ON u.id = s."userId"
          WHERE u."isSystemAccount" = false AND u."departmentId" = '${DA}'
            AND s."autoClosed" = false AND s."totalWorkMinutes" <= 960
            AND s.date >= DATE '2026-11-01' AND s.date < DATE '2026-12-01'`)) as Array<{ n: unknown }>
      )[0].n,
    );
    const { data } = await get<ProductivityCoverageData>(ADM, 'coverage');
    expect(data.kpis.comparableHours.minutes).toBe(sql);
  });

  it('"Approved by another person" is the Tickets service number, not counted again', async () => {
    await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: { 'analytics.workProductivity': true, 'analytics.workProductivity.productivity': true, 'analytics.workProductivity.tickets': true } } as any });
    const tickets = (await views.wpView(viewer(ADM), 'tickets', 'analytics', QUERY)) as unknown as { data: TicketsAnalyticsData };
    const { data } = await get<ProductivityCoverageData>(ADM, 'coverage');
    const t = tickets.data.kpis.selfApproved;
    expect(data.kpis.approvedByAnother.rate).toMatchObject({ numerator: t.denominator - t.numerator, denominator: t.denominator });
    if (t.value === null) expect(data.kpis.approvedByAnother.rate.value).toBeNull();
    else expect(data.kpis.approvedByAnother.rate.value).toBeCloseTo(100 - t.value, 10);
  });

  it('gaps: counts per kind, newest first, paged', async () => {
    const { data } = await get<ProductivityGapsData>(ADM, 'gaps');
    expect(data.counts).toEqual({ all: 11, noTicketWork: 3, noWorkday: 1, overlappingTimers: 1, outsideWorkday: 3, autoClosed: 1, longTimer: 2 });
    expect(data.rows.map((r) => r.day)).toEqual(['2026-11-19', '2026-11-18', '2026-11-17', '2026-11-17', '2026-11-16', '2026-11-16', '2026-11-11', '2026-11-10', '2026-11-09', '2026-11-04', '2026-11-03']);
    expect(data).toMatchObject({ page: 1, total: 11 });
    const long = (await get<ProductivityGapsData>(ADM, 'gaps', { ...QUERY, kind: 'longTimer' })).data;
    expect(long.rows.map((r) => [r.userId, r.day])).toEqual([[P(10), '2026-11-17'], [P(11), '2026-11-16']]);
    await expect(get(ADM, 'gaps', { ...QUERY, kind: 'nope' })).rejects.toThrow();
  });

  it('people view: A to Z, totals added up, needs-attention totals over only those people', async () => {
    const { data } = await get<ProductivityPeopleData>(ADM, 'people');
    // Everyone in the company scope: P1..P11, the admin and the employee (no workdays), never Testing or system accounts.
    // A to Z by name: "Person p1" < "Person p10" < "Person p11" < "Person p2".
    expect(data.rows.map((r) => r.userId)).toEqual([ADM, EMP, P(1), P(10), P(11), P(2), P(3), P(4), P(5), P(6), P(7), P(8), P(9)]);
    expect(data.totals.everyone).toMatchObject({ people: 13, comparableMinutes: 4920, matchedMinutes: 1680, daysLeftOut: 2 });
    expect(data.totals.needsAttention.people).toBe(data.rows.filter((r) => r.reasons.length).length);
  });

  it('by-person CSV: the people view\'s rows, columns and filters, formula-safe, in the viewer\'s scope', async () => {
    const HEADER = 'Person,Department,Team lead,Comparable days,Comparable hours,Matched hours,Work coverage,Unmatched hours,Days no ticket work,Timer overlap (h),Days left out,Needs a look';
    const lines = (body: string) => body.replace(/^﻿/, '').trimEnd().split('\r\n');
    const people = (who: ReturnType<typeof viewer>, query: Record<string, unknown> = QUERY) =>
      views.wpView(who, 'productivity', 'people', query) as unknown as Promise<{ data: ProductivityPeopleData }>;

    // Company scope: everyone the people view lists, A to Z, Testing and system accounts left out.
    const csv = await views.productivityPeopleCsv(viewer(ADM), QUERY);
    expect(csv.filename).toBe('productivity-by-person-2026-11-to-2026-11.csv');
    expect(csv.body.startsWith('﻿')).toBe(true);
    const all = lines(csv.body);
    expect(all[0]).toBe(HEADER);
    const { data } = await people(viewer(ADM));
    expect(all.slice(1).map((l) => l.split(',')[0])).toEqual(data.rows.map((r) => r.name));
    // Person p1 (worked example 1) as the page shows it: hours rounded, coverage in %, reasons joined.
    const p1 = data.rows.find((r) => r.userId === P(1))!;
    expect(all.find((l) => l.startsWith('Person p1,'))).toBe(
      ['Person p1', 'WP5 Alpha', '', p1.daysCompared, Math.round(p1.comparableMinutes / 60), Math.round(p1.matchedMinutes / 60), `${Math.round(p1.coverage.value!)}%`,
        Math.round(p1.unmatchedMinutes / 60), p1.daysNoTicketWork, Math.round(p1.overlapMinutes / 60), p1.daysLeftOut, p1.reasons.join('; ') || '—'].join(','),
    );
    // No comparable days: "—" for every figure, never 0.
    expect(all.find((l) => l.startsWith('Person emp,'))).toBe('Person emp,WP5 Alpha,,—,—,—,—,—,—,—,—,—');

    // The table's filters: search and department give the same rows as the people view.
    for (const q of [{ ...QUERY, q: 'p1' }, { ...QUERY, departmentId: DA }]) {
      const rows = lines((await views.productivityPeopleCsv(viewer(ADM), q)).body).slice(1).map((l) => l.split(',')[0]);
      expect(rows).toEqual((await people(viewer(ADM), q)).data.rows.map((r) => r.name));
    }

    // Team scope: a manager gets only the people below them, as in the people view.
    const MGR = { id: P(1), role: { name: 'MANAGER' }, departmentId: DA, isHR: false };
    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-wp5-csv-2', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: P(2), assigneeUserId: P(1), effectiveFrom: since },
        { id: 'ha-wp5-csv-3', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: P(3), assigneeUserId: P(1), effectiveFrom: since },
      ] as any,
    });
    try {
      const team = lines((await views.productivityPeopleCsv(MGR, QUERY)).body).slice(1).map((l) => l.split(',')[0]);
      expect(team).toEqual((await people(MGR)).data.rows.map((r) => r.name));
      expect(team).not.toContain('Person p4');
      expect(team).toEqual(expect.arrayContaining(['Person p2', 'Person p3']));
    } finally {
      await prisma.hierarchyAssignment.deleteMany({ where: { id: { in: ['ha-wp5-csv-2', 'ha-wp5-csv-3'] } } });
    }

    // Employees are refused.
    await expect(views.productivityPeopleCsv(viewer(EMP), QUERY)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('switch off: 404; employees: 403; no view writes anything', async () => {
    await expect(get(EMP, 'coverage')).rejects.toBeInstanceOf(ForbiddenException);
    const fingerprint = () =>
      prisma.$queryRawUnsafe(`SELECT
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM work_sessions t) AS ws,
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM break_logs t) AS bl,
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM ticket_time_logs t) AS tl,
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM tickets t) AS tk,
        (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM users t) AS u,
        (SELECT count(*)::int FROM operational_events) AS ev`);
    const before = await fingerprint();
    for (const v of ['coverage', 'gaps', 'people']) await get(ADM, v);
    await views.productivityPeopleCsv(viewer(ADM), QUERY);
    expect(await fingerprint()).toEqual(before);
    await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: { 'analytics.workProductivity': true, 'analytics.workProductivity.productivity': false } } as any });
    await expect(get(ADM, 'coverage')).rejects.toBeInstanceOf(NotFoundException);
    await expect(views.productivityPeopleCsv(viewer(ADM), QUERY)).rejects.toBeInstanceOf(NotFoundException);
  });
});
