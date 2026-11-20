/**
 * Insights dashboard 10 (Data health): leave approved but whose review step
 * was never finished (FU6), against real PostgreSQL.
 *
 * Leave counts these requests as approved (FU5); the attendance evaluator
 * does not record them as leave, because it reads only status APPROVED with
 * approval stage COMPLETE (leave-facts.service.ts). Data health counts them
 * under "requests wait for a decision" and lists them in "What should we fix
 * first?" as "Leave approved but review not finished" (HR; Leave, Attendance).
 *
 * Every expected number is worked out by hand from the rows below. Names and
 * ids are synthetic. "Now" is Thursday 2026-11-19 11:30 IST (06:00Z).
 *
 * People: ADM admin (department A); E1, E2 (A); EB (B); SYS system account.
 *
 * Leave requests:
 *   L1  E1   APPROVED, stage MANAGER_REVIEW, sent 10 Nov, approved 12 Nov  -> counted, waiting since 12 Nov (7 days)
 *   L2  EB   APPROVED, stage HR_REVIEW, sent 17 Nov, no approval time      -> counted, waiting since 17 Nov (2 days)
 *   L3  E2   APPROVED, stage COMPLETE                                      <- finished, not counted
 *   L4  E2   PENDING, stage MANAGER_REVIEW, sent 18 Nov                    -> a leave request waiting (1 day)
 *   L5  E1   REJECTED, stage MANAGER_REVIEW                                <- not counted
 *   L6  SYS  APPROVED, stage MANAGER_REVIEW                                <- never counted
 *
 * Requests wait for a decision = L1 + L2 + L4 = 3.
 * Leave approved but review not finished = 2; leave requests waiting = 1.
 * Waiting: 1-3 days = L2, L4; 4-7 days = L1.
 * Admin with top-bar department B: L2 only.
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
const DA = 'd-i10c-a';
const DB = 'd-i10c-b';
const ADM = 'u-i10c-adm';
const E1 = 'u-i10c-e1';
const E2 = 'u-i10c-e2';
const EB = 'u-i10c-eb';
const SYS = 'u-i10c-sys';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

describe('I10c insights data health: leave approved but review not finished (PostgreSQL)', () => {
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
    const calendar = { classifyMonth: async () => ({ days: [] }) };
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
    await prisma.department.createMany({ data: [{ id: DA, name: 'I10c Alpha' }, { id: DB, name: 'I10c Beta' }] as any });
    const adminRole = await prisma.role.create({ data: { id: 'r-i10c-admin', name: 'ADMIN', level: 1 } as any });
    const employeeRole = await prisma.role.create({ data: { id: 'r-i10c-employee', name: 'EMPLOYEE', level: 4 } as any });
    for (const id of [ADM, E1, E2, EB, SYS]) {
      await prisma.user.create({
        data: {
          id,
          roleId: id === ADM ? adminRole.id : employeeRole.id,
          name: id.replace('u-i10c-', 'Person '),
          departmentId: id === EB ? DB : DA,
          email: `${id}@integration.invalid`,
          password: 'x',
          isActive: true,
          isSystemAccount: id === SYS,
          joiningDate: ist('2025-04-01'),
        } as any,
      });
    }

    const leave = (id: string, userId: string, status: string, approvalStage: string, createdAt: Date, approvedAt: Date | null = null) => ({
      id, userId, type: 'ANNUAL', startDate: ist('2026-11-26'), endDate: ist('2026-11-26'), reason: 'synthetic',
      status, approvalStage, submissionMode: 'STANDARD', createdAt, approvedAt,
    });
    await prisma.leaveRequest.createMany({
      data: [
        leave('L1', E1, 'APPROVED', 'MANAGER_REVIEW', ist('2026-11-10', '10:00'), ist('2026-11-12', '10:00')),
        leave('L2', EB, 'APPROVED', 'HR_REVIEW', ist('2026-11-17', '10:00')),
        leave('L3', E2, 'APPROVED', 'COMPLETE', ist('2026-11-05', '10:00'), ist('2026-11-06', '10:00')),
        leave('L4', E2, 'PENDING', 'MANAGER_REVIEW', ist('2026-11-18', '10:00')),
        leave('L5', E1, 'REJECTED', 'MANAGER_REVIEW', ist('2026-11-01', '10:00')),
        leave('L6', SYS, 'APPROVED', 'MANAGER_REVIEW', ist('2026-11-01', '10:00'), ist('2026-11-02', '10:00')),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const admin = { id: ADM, role: { name: 'ADMIN' }, departmentId: DA, isHR: false };

  it('counts them under "requests wait for a decision"', async () => {
    const { data } = await insights.overview(admin);
    expect(data!.numbers.requestsWaiting).toBe(3); // L1 + L2 (review not finished) + L4 (pending)
  });

  it('lists them in "What should we fix first?" for HR, affecting Leave and Attendance', async () => {
    const { data } = await insights.overview(admin);
    const row = data!.fixFirst.find((r) => r.key === 'LEAVE_REVIEW_NOT_FINISHED');
    expect(row).toEqual({
      key: 'LEAVE_REVIEW_NOT_FINISHED',
      problem: 'Leave approved but review not finished',
      fixer: 'HR',
      pages: ['Leave', 'Attendance'],
      count: 2,
    });
    expect(PROBLEMS.LEAVE_REVIEW_NOT_FINISHED).toEqual({ problem: 'Leave approved but review not finished', fixer: 'HR', pages: ['Leave', 'Attendance'] });
    // Pending requests stay on their own line.
    expect(data!.fixFirst.find((r) => r.key === 'LEAVE_REQUESTS')?.count).toBe(1);
  });

  it('waits are measured from the approval, or from the request when no approval time was kept', async () => {
    const { data } = await insights.overview(admin);
    // L1 approved 12 Nov -> 7 days; L2 sent 17 Nov -> 2 days; L4 sent 18 Nov -> 1 day.
    expect(data!.waiting).toEqual({ buckets: { today: 0, oneToThree: 2, fourToSeven: 1, overAWeek: 0 }, undated: 0 });
  });

  it('admin with top-bar department B: only L2', async () => {
    const { data } = await insights.overview({ ...admin, viewDepartmentId: DB });
    expect(data!.numbers.requestsWaiting).toBe(1);
    expect(data!.fixFirst.find((r) => r.key === 'LEAVE_REVIEW_NOT_FINISHED')?.count).toBe(1);
    expect(data!.fixFirst.find((r) => r.key === 'LEAVE_REQUESTS')).toBeUndefined();
  });
});
