/**
 * Insights dashboard 10 (Data health): people whose sign-in is off and whose
 * employment has no end date (decision P3), against real PostgreSQL.
 *
 * People (dashboard 06) leaves them out of "people work here"; Data health
 * must count them under "people have missing details" and list them in
 * "Who is missing what?" so nobody is dropped silently. Same rule for both:
 * backend/src/modules/platform/insights/shared/sign-in-off.ts.
 *
 * Every expected number is worked out by hand from the rows below. Names and
 * ids are synthetic. "Now" is Thursday 2026-11-19 11:30 IST (06:00Z).
 * Processing OFFICIAL; calendar Monday to Friday; nobody has an attendance
 * profile requiring attendance, so attendance days to check = 0.
 *
 * People (department A unless noted):
 *   ADM     admin, active. No reporting line, no attendance setup.      -> [manager, attendance setup]
 *   OFF1    sign-in off, employment period from 1 Apr 2025, no end.     -> listed
 *   OFF2    department B, sign-in off, NO period, joined 1 Apr 2025,
 *           no last working day (People falls back to the profile).     -> listed
 *   OFF3    sign-in off, period ended 31 Oct 2026.                       <- not listed
 *   OFF4    sign-in off, open period, profile last working day 10 Nov.  <- not listed
 *   OFF5    sign-in off, no period, no joining date (no dates at all).  <- not listed
 *   OFF6    sign-in off, period starts 1 Dec 2026 (scheduled joiner).   <- not listed
 *   OFF7    sign-in off, open period, profile last working day 31 Dec
 *           2026, still ahead (People ends the span there).             <- not listed
 *   SYSOFF  system account, sign-in off, open period.                   <- never counted
 *
 * People have missing details = ADM + OFF1 + OFF2 = 3.
 * Who is missing what (A to Z): Person adm [manager, attendance setup];
 *   Person off1 [sign-in off, no end date]; Person off2 [sign-in off, no end date].
 * What to fix first: months not closed 7 (Apr..Oct, none closed), sign-in off 2,
 *   no manager 1, no attendance setup 1; everything else is 0 and left out.
 * Admin with top-bar department B: ADM (the viewer) + OFF2 = 2.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { PROBLEMS } from '../../src/modules/platform/insights/data-health/data-health.definitions';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i10b-a';
const DB = 'd-i10b-b';
const ADM = 'u-i10b-adm';
const OFF1 = 'u-i10b-off1';
const OFF2 = 'u-i10b-off2';
const OFF3 = 'u-i10b-off3';
const OFF4 = 'u-i10b-off4';
const OFF5 = 'u-i10b-off5';
const OFF6 = 'u-i10b-off6';
const OFF7 = 'u-i10b-off7';
const SYSOFF = 'u-i10b-sysoff';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

type Seed = { dept?: string; active?: boolean; system?: boolean; joining?: string | null; lwd?: string; periods?: Array<[string, string | null]> };
const PEOPLE: Record<string, Seed> = {
  [ADM]: { active: true, joining: '2025-04-01', periods: [['2025-04-01', null]] },
  [OFF1]: { joining: '2025-04-01', periods: [['2025-04-01', null]] },
  [OFF2]: { dept: DB, joining: '2025-04-01' },
  [OFF3]: { joining: '2025-04-01', periods: [['2025-04-01', '2026-10-31']] },
  [OFF4]: { joining: '2025-04-01', lwd: '2026-11-10', periods: [['2025-04-01', null]] },
  [OFF5]: { joining: null },
  [OFF6]: { joining: '2026-12-01', periods: [['2026-12-01', null]] },
  [OFF7]: { joining: '2025-04-01', lwd: '2026-12-31', periods: [['2025-04-01', null]] },
  [SYSOFF]: { system: true, joining: '2025-04-01', periods: [['2025-04-01', null]] },
};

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

describe('I10b insights data health: sign-in off, no end date (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: DataHealthInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ dataHealth: true }) } as any,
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
    insights = new DataHealthInsightsService(prisma, tva, scopes, availability, calendar as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        punch_evidence_reviews, attendance_punch_evidence, attendance_regularizations, daily_attendance,
        attendance_month_closes, leave_requests, department_transfers, user_legal_holds, retention_rule_proposals,
        user_setup_issues, policy_health_issues, attendance_import_batches, asset_import_batches,
        hierarchy_assignments, employee_attendance_profiles, shift_policies, attendance_policies,
        organization_reporting_lines, employment_periods, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I10b Alpha' }, { id: DB, name: 'I10b Beta' }] as any });
    const adminRole = await prisma.role.create({ data: { id: 'r-i10b-admin', name: 'ADMIN', level: 1 } as any });
    const employeeRole = await prisma.role.create({ data: { id: 'r-i10b-employee', name: 'EMPLOYEE', level: 4 } as any });
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id,
          roleId: id === ADM ? adminRole.id : employeeRole.id,
          name: id.replace('u-i10b-', 'Person '),
          departmentId: p.dept ?? DA,
          email: `${id}@integration.invalid`,
          password: 'x',
          isActive: p.active === true,
          isSystemAccount: p.system === true,
          joiningDate: p.joining ? ist(p.joining) : null,
          lastWorkingDate: p.lwd ? ist(p.lwd) : null,
        } as any,
      });
      for (const [i, [start, end]] of (p.periods ?? []).entries()) {
        await prisma.employmentPeriod.create({
          data: {
            id: `ep-${id}-${i}`,
            userId: id,
            startDate: d(start),
            endDate: end ? d(end) : null,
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

  const admin = { id: ADM, role: { name: 'ADMIN' }, departmentId: DA, isHR: false };

  it('counts them under "people have missing details"', async () => {
    const { data } = await insights.overview(admin);
    expect(data!.numbers.peopleMissing).toBe(3); // ADM + OFF1 + OFF2
  });

  it('lists them in "Who is missing what?", A to Z, with only that reason', async () => {
    const { data } = await insights.overview(admin);
    expect(data!.people).toEqual([
      { userId: ADM, name: 'Person adm', department: { id: DA, name: 'I10b Alpha' }, missing: ['REPORTING_LINE', 'ATTENDANCE_SETUP'] },
      { userId: OFF1, name: 'Person off1', department: { id: DA, name: 'I10b Alpha' }, missing: ['SIGN_IN_OFF_NO_END'] },
      { userId: OFF2, name: 'Person off2', department: { id: DB, name: 'I10b Beta' }, missing: ['SIGN_IN_OFF_NO_END'] },
    ]);
  });

  it('what to fix first: a sign-in-off row for HR, affecting People and Company today', async () => {
    const { data } = await insights.overview(admin);
    expect(data!.fixFirst.map((r) => [r.key, r.count])).toEqual([
      ['MONTHS_OPEN', 7],
      ['SIGN_IN_OFF_NO_END', 2],
      ['REPORTING_LINE', 1],
      ['ATTENDANCE_SETUP', 1],
    ]);
    expect(data!.fixFirst[1]).toEqual({ key: 'SIGN_IN_OFF_NO_END', ...PROBLEMS.SIGN_IN_OFF_NO_END, count: 2 });
    expect(PROBLEMS.SIGN_IN_OFF_NO_END).toMatchObject({ fixer: 'HR', pages: ['People', 'Company today'] });
  });

  it('admin with top-bar department B: narrowed like the other per-person sources', async () => {
    const { data } = await insights.overview({ ...admin, viewDepartmentId: DB });
    expect(data!.numbers.peopleMissing).toBe(2); // ADM (the viewer) + OFF2
    expect(data!.people.map((p) => p.userId)).toEqual([ADM, OFF2]);
  });
});
