/**
 * Insights dashboards 06 (People) and 10 (Data health) agree on who is left
 * out for "sign-in off, no end date" (decision P3), against real PostgreSQL.
 *
 * People's dashboard (GET /insights/people/dashboard, Today) leaves these
 * people out of Headcount and counts them in kpis.headcount.leftOutSignInOff; Data health lists them in "Who is missing what?" with the
 * reason SIGN_IN_OFF_NO_END. Both use one rule
 * (backend/src/modules/platform/insights/shared/sign-in-off.ts), so the count
 * and the set of people must be the same: nobody left out of People is
 * missing from Data health, and Data health lists nobody People counts.
 *
 * People returns only a count, so the test learns WHICH people People leaves
 * out by asking it once per top-bar department: every department below holds
 * either one person or people with the same expected answer, so a count of 0
 * means none of them, and a count equal to the department's size means all.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Names and ids are synthetic.
 *
 * People (department):
 *   ADM     A  admin, active, open period from 1 Apr 2025          counted
 *   ACT     A  active, open period from 1 Apr 2025                 counted
 *   OFFP    C  sign-in off, open period from 1 Apr 2025            <- left out / listed
 *   OFFJ    B  sign-in off, NO period, joined 1 Apr 2025           <- left out / listed
 *   OFFP2   B  sign-in off, open period from 1 Jun 2025            <- left out / listed
 *   OFFE    E  sign-in off, period ended 31 Oct 2026               not left out (has left)
 *   OFFL    L  sign-in off, open period, last working day 10 Nov   not left out (has left)
 *   SCHED   S  sign-in off, scheduled to join 1 Dec 2026           not left out (not joined)
 *   SYSOFF  Y  system account, sign-in off, open period            never counted anywhere
 *
 * Whole company: People leftOutSignInOff = OFFP + OFFJ + OFFP2 = 3;
 *   Data health SIGN_IN_OFF_NO_END entries = the same 3 people.
 * Admin with top-bar department B (B's people plus the admin):
 *   People leftOutSignInOff = OFFJ + OFFP2 = 2; Data health lists the same 2.
 * Each other department: A 0, C 1 (OFFP), E 0, L 0, S 0, Y 0 on both pages.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { PeopleInsightsService } from '../../src/modules/platform/insights/people/people-insights.service';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const dept = (k: string) => `d-i6b-${k.toLowerCase()}`;
const id = (key: string) => `u-i6b-${key.toLowerCase()}`;
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

interface Seed {
  dept: string;
  role?: string;
  active?: boolean;
  system?: boolean;
  joining?: string | null;
  lwd?: string;
  state?: string;
  periods?: Array<[string, string | null]>;
}
const P: Record<string, Seed> = {
  ADM: { dept: 'A', role: 'ADMIN', active: true, joining: '2025-04-01', periods: [['2025-04-01', null]] },
  ACT: { dept: 'A', active: true, joining: '2025-04-01', periods: [['2025-04-01', null]] },
  OFFP: { dept: 'C', state: 'DEACTIVATED', joining: '2025-04-01', periods: [['2025-04-01', null]] },
  OFFJ: { dept: 'B', joining: '2025-04-01' },
  OFFP2: { dept: 'B', state: 'DEACTIVATED', joining: '2025-06-01', periods: [['2025-06-01', null]] },
  OFFE: { dept: 'E', joining: '2025-04-01', lwd: '2026-10-31', periods: [['2025-04-01', '2026-10-31']] },
  OFFL: { dept: 'L', joining: '2025-04-01', lwd: '2026-11-10', periods: [['2025-04-01', null]] },
  SCHED: { dept: 'S', state: 'SCHEDULED_TO_JOIN', joining: '2026-12-01', periods: [['2026-12-01', null]] },
  SYSOFF: { dept: 'Y', system: true, joining: '2025-04-01', periods: [['2025-04-01', null]] },
};
const DEPTS = [...new Set(Object.values(P).map((s) => s.dept))];
const LEFT_OUT = [id('OFFJ'), id('OFFP'), id('OFFP2')].sort();

function weekdaysOf(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let i = 1; i <= last; i += 1) {
    const date = `${month}-${String(i).padStart(2, '0')}`;
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(date);
  }
  return out;
}

describe('I6b insights People and Data health agree on sign-in off, no end date (PostgreSQL)', () => {
  let prisma: PrismaService;
  let people: PeopleInsightsService;
  let health: DataHealthInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ people: true, dataHealth: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    const calendar = {
      classifyMonth: async (year: number, month: number) => {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        const working = new Set(weekdaysOf(key));
        const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
        return {
          month: key,
          workingDays: working.size,
          sources: { holidayCalendar: 'COMPANY_DEFAULT', weeklyOffPolicy: 'COMPANY_DEFAULT' },
          days: Array.from({ length: last }, (_, i) => {
            const businessDate = `${key}-${String(i + 1).padStart(2, '0')}`;
            return { businessDate, isWorkingDay: working.has(businessDate), reason: 'WORKING', holidayName: null };
          }),
        };
      },
    };
    people = new PeopleInsightsService(prisma, tva, scopes, availability);
    health = new DataHealthInsightsService(prisma, tva, scopes, availability, calendar as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        punch_evidence_reviews, attendance_punch_evidence, attendance_regularizations, daily_attendance,
        attendance_month_closes, leave_requests, department_transfer_impacts, department_transfers,
        user_legal_holds, retention_rule_proposals, fnf_adjustment_requests, fnf_settlements,
        exit_clearance_items, exit_cases, user_setup_issues, policy_health_issues,
        attendance_import_batches, asset_import_batches, hierarchy_assignments, employee_attendance_profiles,
        shift_policies, attendance_policies, organization_reporting_lines, employment_periods, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: DEPTS.map((k) => ({ id: dept(k), name: `I6b ${k}` })) as any });
    const adminRole = await prisma.role.create({ data: { id: 'r-i6b-admin', name: 'ADMIN', level: 1 } as any });
    const employeeRole = await prisma.role.create({ data: { id: 'r-i6b-employee', name: 'EMPLOYEE', level: 4 } as any });
    for (const [key, s] of Object.entries(P)) {
      await prisma.user.create({
        data: {
          id: id(key),
          roleId: s.role === 'ADMIN' ? adminRole.id : employeeRole.id,
          name: `I6b ${key}`,
          departmentId: dept(s.dept),
          email: `${id(key)}@integration.invalid`,
          password: 'x',
          isActive: s.active === true,
          isSystemAccount: s.system === true,
          joiningDate: s.joining ? day(s.joining) : null,
          lastWorkingDate: s.lwd ? day(s.lwd) : null,
          ...(s.state ? { employmentState: s.state } : {}),
        } as any,
      });
      for (const [i, [start, end]] of (s.periods ?? []).entries()) {
        await prisma.employmentPeriod.create({
          data: {
            id: `ep-i6b-${key.toLowerCase()}-${i}`,
            userId: id(key),
            startDate: day(start),
            endDate: end ? day(end) : null,
            startReason: 'NEW_HIRE',
            endReason: end ? 'RESIGNATION' : null,
          } as any,
        });
      }
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const admin = { id: id('ADM'), role: { name: 'ADMIN' }, departmentId: dept('A'), isHR: false };
  const signInOffIds = async (viewer: any) => {
    const { data } = await health.overview(viewer);
    const rows = data!.people.filter((p) => p.missing.includes('SIGN_IN_OFF_NO_END'));
    for (const r of rows) expect(r.missing).toEqual(['SIGN_IN_OFF_NO_END']);
    return rows.map((r) => r.userId).sort();
  };
  const peopleLeftOut = async (viewer: any) => (await people.dashboard(viewer, { period: 'today' })).data!.kpis.headcount.leftOutSignInOff;

  /** Who People leaves out, learnt one top-bar department at a time. */
  const peopleLeftOutIds = async () => {
    const out: string[] = [];
    for (const k of DEPTS) {
      const members = Object.entries(P).filter(([, s]) => s.dept === k && !s.system).map(([key]) => id(key));
      const n = await peopleLeftOut({ ...admin, viewDepartmentId: dept(k) });
      if (n === members.length) out.push(...members);
      else if (n !== 0) throw new Error(`department ${k}: People left out ${n} of ${members.length}; cannot tell who`);
    }
    return out.sort();
  };

  it('whole company: People leftOutSignInOff equals the Data health sign-in-off entries (3)', async () => {
    const count = await peopleLeftOut(admin);
    const listed = await signInOffIds(admin);
    expect(count).toBe(3); // OFFP + OFFJ + OFFP2
    expect(listed).toEqual(LEFT_OUT);
    expect(count).toBe(listed.length);
  });

  it('whole company: the same people on both pages, nobody missing from Data health', async () => {
    const fromPeople = await peopleLeftOutIds();
    const fromHealth = await signInOffIds(admin);
    expect(fromPeople).toEqual(LEFT_OUT);
    expect(fromHealth).toEqual(fromPeople);
  });

  it('admin with top-bar department B: both pages give OFFJ and OFFP2 (2)', async () => {
    const viewer = { ...admin, viewDepartmentId: dept('B') };
    const count = await peopleLeftOut(viewer);
    const listed = await signInOffIds(viewer);
    expect(count).toBe(2);
    expect(listed).toEqual([id('OFFJ'), id('OFFP2')].sort());
  });

  it('every top-bar department: the counts match', async () => {
    for (const k of DEPTS) {
      const viewer = { ...admin, viewDepartmentId: dept(k) };
      expect([k, await peopleLeftOut(viewer)]).toEqual([k, (await signInOffIds(viewer)).length]);
    }
  });
});
