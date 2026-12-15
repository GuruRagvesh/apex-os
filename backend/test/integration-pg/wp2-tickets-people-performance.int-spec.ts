/**
 * Tickets -> Work by person, timed over a full financial year (#356).
 * Opt-in (WP2_PERF=1): it seeds a year of synthetic workdays and timers, so it
 * does not run in CI. Same seed as wp5-productivity-performance: synthetic
 * people only, ids prefixed wp5p.
 *
 *   WP2_PERF=1 npm run test:int -- wp2-tickets-people-performance
 *
 * Results must not change with speed work: the whole answer of the people view
 * on this seed is compared with the answer the code gave before (#356, written
 * with WP2_PERF_WRITE=1 to test/integration-pg/fixtures/wp2-people-fy.json).
 */
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { WorkAccessService } from '../../src/modules/platform/work-analytics/work-access.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const run = process.env.WP2_PERF === '1' ? describe : describe.skip;
const NOW = new Date('2027-03-31T12:30:00.000Z');
const PEOPLE = 100;
const DEPTS = ['WP5P One', 'WP5P Two', 'WP5P Three', 'WP5P Four'];
const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000+05:30`);
const EXPECTED = path.join(__dirname, 'fixtures', 'wp2-people-fy.json');

function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

async function inBatches<T>(rows: T[], size: number, write: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await write(rows.slice(i, i + size));
}

/** The answer without the time it was made at. */
const stable = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === 'generatedAt' || k === 'snapshotAt' ? undefined : x)));

run('WP2 Tickets Work by person performance: full financial year (opt-in)', () => {
  let prisma: PrismaService;
  let service: TicketsAnalyticsService;
  let access: WorkAccessService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const hierarchy = new OperationalHierarchyScopeService(prisma);
    access = new WorkAccessService(new FeatureFlagsService(prisma), hierarchy, new HrScopeService(hierarchy));
    service = new TicketsAnalyticsService(prisma, tva, new TicketTimingService(prisma, tva), access);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        meetings, review_cycle_logs, ticket_time_logs, ticket_history, tickets, task_types, break_logs, work_sessions,
        hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings, operational_events,
        users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: DEPTS.map((name, i) => ({ id: `d-wp5p-${i}`, name })) as any });
    await prisma.role.create({ data: { id: 'r-wp5p-employee', name: 'EMPLOYEE', level: 4 } as any });
    const users = Array.from({ length: PEOPLE }, (_, i) => ({
      id: `u-wp5p-${i}`,
      roleId: 'r-wp5p-employee',
      name: `Person ${String(i).padStart(3, '0')}`,
      departmentId: `d-wp5p-${i % DEPTS.length}`,
      email: `u-wp5p-${i}@integration.invalid`,
      password: 'x',
    }));
    await prisma.user.createMany({ data: users as any });
    await prisma.ticket.createMany({
      data: users.map((u, i) => ({ id: `t-wp5p-${i}`, ticketId: `WP5P-${i}`, title: 'Synthetic', category: 'OPERATIONS', createdById: u.id, assignedToId: u.id, departmentId: u.departmentId, status: 'IN_PROGRESS' })) as any,
    });

    const days = weekdays('2026-04-01', '2027-03-31');
    const sessions: any[] = [];
    const breaks: any[] = [];
    const timers: any[] = [];
    users.forEach((u, i) => {
      days.forEach((date, d) => {
        const id = `ws-wp5p-${i}-${d}`;
        const autoClosed = d % 21 === i % 21;
        sessions.push({
          id, userId: u.id, date: new Date(`${date}T00:00:00Z`), loginAt: ist(date, '09:00'), startWorkAt: ist(date, '09:00'),
          logoutAt: autoClosed ? ist(date, '23:59') : ist(date, '18:00'), status: autoClosed ? 'AUTO_CLOSED' : 'LOGGED_OUT',
          autoClosed, closureReason: autoClosed ? 'AUTO_CLOSE' : null, totalWorkMinutes: autoClosed ? 869 : 510,
        });
        breaks.push({ id: `bl-wp5p-${i}-${d}-l`, userId: u.id, workSessionId: id, breakType: 'LUNCH', startAt: ist(date, '13:00'), endAt: ist(date, '13:30'), durationMinutes: 30 });
        breaks.push({ id: `bl-wp5p-${i}-${d}-m`, userId: u.id, workSessionId: id, breakType: 'MEETING', startAt: ist(date, '15:00'), endAt: ist(date, '15:45'), durationMinutes: 45 });
        for (const [k, s, e] of [[0, '09:30', '11:30'], [1, '11:00', '12:30'], [2, '14:00', '16:00'], [3, '16:30', '17:30']] as const) {
          const startedAt = ist(date, s);
          const endedAt = ist(date, e);
          timers.push({ id: `tl-wp5p-${i}-${d}-${k}`, ticketId: `t-wp5p-${i}`, userId: u.id, stage: 'WORK', ownerType: 'ASSIGNEE', source: 'SYSTEM', startedAt, endedAt, durationSeconds: (endedAt.getTime() - startedAt.getTime()) / 1000 });
        }
      });
    });
    await inBatches(sessions, 5000, (b) => prisma.workSession.createMany({ data: b }));
    await inBatches(breaks, 5000, (b) => prisma.breakLog.createMany({ data: b }));
    await inBatches(timers, 5000, (b) => prisma.ticketTimeLog.createMany({ data: b }));
    await prisma.$executeRawUnsafe('ANALYZE');
    // eslint-disable-next-line no-console
    console.log(`seeded ${users.length} people, ${sessions.length} workdays, ${breaks.length} break rows, ${timers.length} timers`);
  }, 600000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('Work by person for FY 2026-27, company scope: under 3 s (median of 5 after a warm-up), the same answer as before', async () => {
    const scope = { kind: 'COMPANY' } as any;
    const query = { from: '2026-04', to: '2027-03' };
    const t0 = performance.now();
    const first = await service.view(scope, 'people', query);
    const cold = performance.now() - t0;
    const times: number[] = [];
    let last = first;
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      last = await service.view(scope, 'people', query);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    // eslint-disable-next-line no-console
    console.log(`people view, full year: first ${Math.round(cold)} ms; median ${Math.round(times[2])} ms; runs ${times.map(Math.round).join(', ')} ms`);
    const answer = stable(last);
    if (process.env.WP2_PERF_WRITE === '1') {
      fs.mkdirSync(path.dirname(EXPECTED), { recursive: true });
      fs.writeFileSync(EXPECTED, JSON.stringify(answer, null, 1) + '\n');
    }
    expect(answer).toEqual(JSON.parse(fs.readFileSync(EXPECTED, 'utf8')));
    expect(stable(first)).toEqual(answer);
    expect(times[2]).toBeLessThan(3000);
  }, 900000);
});
