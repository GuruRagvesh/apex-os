/**
 * Insights dashboard 10 (Data health) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). Financial year
 * 2026-2027 (April to March). Ended months so far: April to October (7).
 * Uploads window (90 days, today included): from 22 Aug 2026.
 *
 * Stand-ins (existing services the page only reads through): processing mode
 * = OFFICIAL, the switch = on, the company calendar = Monday to Friday
 * working days. Everything else is real: the Prisma client, the scope
 * helper, OperationalHierarchyScopeService and the rows.
 *
 * People (department A unless noted; all active unless noted):
 *   ADM  admin, employee ID TE-ADM. No reporting line, no attendance setup.
 *   HR   employee with the HR flag. Line: assignment HR -> MGR. Profile, attendance not required.
 *   MGR  manager, TE-MGR. Line: assignment MGR -> ADM. Profile with shift.
 *   E1   complete. Line: assignment E1 -> MGR. Profile with shift.
 *   E2   no joining date. Typed manager "TE-MGR" (an active person's ID: a line, and found).
 *   E3   no department, typed team lead "Ghost Person" (matches nobody), no line, profile with no shift.
 *   E4   department B. Typed manager = MGR's email (found, but not an ID). Line: org reporting line E4 -> MGR. No profile.
 *   E5   department B. Typed manager "PERSON MGR" (MGR's name, other case: found). Only line: a
 *        department-B assignment whose assignee LEFT is inactive -> no line. Profile with shift.
 *   E6   line: assignment E6 -> MGR. Profile starts 1 Dec with no end (set up, no current shift needed).
 *   LEFT inactive, left 16 Nov, no joining date, profile required from 16 Nov.  <- never in "missing details"
 *   SYS  system account, missing everything.                                     <- never counted
 *
 * 1. People with missing details = 5:
 *      E2 [joining date]; E3 [department, line, manager not found, shift];
 *      E4 [attendance setup]; E5 [line]; ADM [line, attendance setup].
 *
 * Attendance profiles requiring attendance start Mon 16 Nov (E1, E2, E3, E5, MGR, LEFT, SYS).
 * Past working days in the year with a profile: 16, 17, 18 Nov.
 * Day records:
 *   E1   16 ok, 17 waiting for review + MISSING_PUNCH_OUT, 18 ok
 *   E2   16 waiting for review (no flag); 17, 18 none          -> 2 with no result
 *   E3   16, 17, 18 ok; 19 (today) waiting for review
 *   MGR  16, 17, 18 ok
 *   E5   none                                                  -> 3 with no result
 *   LEFT none; applies on 16 only (left that day)              -> 1 with no result
 *   SYS  17 waiting for review                                 <- never counted
 *   E1   10 Mar 2026 waiting for review (last year)            <- not counted
 * 2. Attendance days to check = 3 waiting (E1 17, E2 16, E3 19) + 6 with no result = 9.
 *      Forgot to punch out 1; other days 2; no result 6.
 *
 * Requests (raised on, IST):
 *   fix    E1 PENDING 19 Nov; E2 STALE_REVIEW_REQUIRED 17 Nov; E3 MANAGER_APPROVED 12 Nov;
 *          E1 APPROVED (decided); SYS PENDING (system)                            -> 3
 *   leave  E2 PENDING 10 Nov; E4 PENDING 18 Nov; E1 APPROVED; SYS PENDING         -> 2
 *   move   E5 REVIEW_REQUIRED 1 Nov; E1 COMPLETED                                 -> 1
 *   hold   E3 REQUESTED 3 Nov; LEFT REQUESTED 15 Nov; SYS REQUESTED -> 2
 *   rule   PENDING 19 Nov; APPROVED                                               -> 1
 *   final settlement changes: none seeded (needs an exit case); read the same way as holds.
 *   punch alerts: E1 PENDING 5 Nov; E2 REVIEWED -> 1 (shown in "fix first", not a request)
 * 3. Requests waiting for a decision = 3 + 2 + 1 + 2 + 1 = 9.
 *
 * Uploads:
 *   B1 attendance APPLIED 18 Nov, 10 rows                                -> worked
 *   B2 attendance HAS_ERRORS 17 Nov, 8 rows, 2 invalid, 1 clash          -> errors (ok 5, errors 3)
 *   B3 attendance PARTIALLY_APPLIED 1 Oct, 5 rows, 1 failed              -> errors
 *   B4 attendance REVIEW_REQUIRED 15 Nov, 4 rows                         -> not an error
 *   B5 attendance HAS_ERRORS 1 Jul, 3 invalid                            <- outside 90 days
 *   B6 attendance CANCELLED 10 Nov, 1 invalid                            -> errors
 *   A1 asset 16 Nov, sheets 4 + 3 rows, 0 errors                         -> worked (ok 7)
 *   A2 asset 12 Nov, sheets 5 rows, errorCount 2 (synthetic)             -> errors (ok 3)
 * 4. Uploads had errors = B2, B3, B6, A2 = 4.
 *
 * Month close: 2026-03 OPEN (last year), Apr SENT, May FINALIZED, Jun REVIEWING, Jul OPEN,
 *   Aug none, Sep FINALIZED, Oct none, Nov OPEN (current), Dec FINALIZED (not reached).
 * 5. Months not closed = Jun, Jul, Aug, Oct = 4 of 7.
 *
 * Setup problems (first seen, IST):
 *   people  E3 OPEN 18 Nov; E4 ACKNOWLEDGED 1 Nov; no person OPEN 19 Nov; E1 RESOLVED; SYS OPEN -> 3
 *   policy  OPEN GAP 13 Nov; RESOLVED                                                          -> 1
 * 6. Setup problems = 4.
 *
 * How long have things been waiting (requests + punch alerts + setup problems = 14):
 *   today        fix E1, rule, no-person issue                     3
 *   1 to 3 days  fix E2 (2), leave E4 (1), issue E3 (1)            3
 *   4 to 7 days  fix E3 (7), hold LEFT (4), policy (6)             3
 *   over a week  leave E2 (9), move E5 (18), alert E1 (14), issue E4 (18), hold E3 (16)  5
 *   no date      none (every open item here has a raised-on date)  0
 *
 * Admin with top-bar department B (members E4, E5; no managers head it; plus the admin):
 *   missing details E4, E5, ADM = 3; days to check = E5's 3 with no result;
 *   requests = leave E4 + move E5 + rule (company-wide) = 3;
 *   setup = issue E4 + no-person issue + policy = 3; uploads 4 and months 4 of 7 are company-wide.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { DataHealthInsightsService } from '../../src/modules/platform/insights/data-health/data-health-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i10-a';
const DB = 'd-i10-b';
const ADM = 'u-i10-adm';
const HR = 'u-i10-hr';
const MGR = 'u-i10-mgr';
const E1 = 'u-i10-e1';
const E2 = 'u-i10-e2';
const E3 = 'u-i10-e3';
const E4 = 'u-i10-e4';
const E5 = 'u-i10-e5';
const E6 = 'u-i10-e6';
const LEFT = 'u-i10-left';
const SYS = 'u-i10-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [E3]: 'EMPLOYEE',
  [E4]: 'EMPLOYEE', [E5]: 'EMPLOYEE', [E6]: 'EMPLOYEE', [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string | null> = {
  [ADM]: DA, [HR]: DA, [MGR]: DA, [E1]: DA, [E2]: DA, [E3]: null, [E4]: DB, [E5]: DB, [E6]: DA, [LEFT]: DA, [SYS]: DA,
};
const EMPLOYEE_ID: Record<string, string> = { [ADM]: 'TE-ADM', [MGR]: 'TE-MGR', [E1]: 'TE-E1' };
const NO_JOINING = new Set([E2, LEFT, SYS]);
const TYPED: Record<string, { reportingManager?: string; teamLeadName?: string }> = {
  [E2]: { reportingManager: 'TE-MGR' },
  [E3]: { teamLeadName: 'Ghost Person' },
  [E4]: { reportingManager: `${MGR}@integration.invalid` },
  [E5]: { reportingManager: 'PERSON MGR' },
  [SYS]: { reportingManager: 'Nobody At All' },
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });

const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);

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

function day(userId: string, date: string, data: Record<string, unknown> = {}) {
  return {
    userId,
    date: d(date),
    status: 'PRESENT',
    evaluationState: 'CALCULATED',
    workedMinutes: 480,
    lateMinutes: 0,
    leaveDeducted: 0,
    lwpDeducted: 0,
    exceptionFlags: [],
    evaluatedAt: ist(date, '20:00'),
    ...data,
  };
}

function batch(id: string, uploadedAt: Date, data: Record<string, unknown>) {
  return {
    id,
    reference: `ATI-I10-${id}`,
    mode: 'CURRENT_CORRECTION',
    fileName: `${id}.xlsx`,
    fileByteSize: 100,
    fileSha256: 'b'.repeat(64),
    uploadedById: HR,
    uploadedAt,
    ...data,
  };
}

describe('I10 insights data health numbers (PostgreSQL)', () => {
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
        organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I10 Alpha' }, { id: DB, name: 'I10 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i10-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i10-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          employeeId: EMPLOYEE_ID[id] ?? null,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
          joiningDate: NO_JOINING.has(id) ? null : ist('2025-04-01', '00:00'),
          lastWorkingDate: id === LEFT ? ist('2026-11-16', '00:00') : null,
          ...(TYPED[id] ?? {}),
        } as any,
      });
    }

    const since = ist('2026-01-01', '00:00');
    await prisma.hierarchyAssignment.createMany({
      data: [
        { id: 'ha-i10-hr', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: HR, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i10-mgr', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: MGR, assigneeUserId: ADM, effectiveFrom: since },
        { id: 'ha-i10-e1', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E1, assigneeUserId: MGR, effectiveFrom: since },
        { id: 'ha-i10-e6', scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: E6, assigneeUserId: MGR, effectiveFrom: since },
        // Department B's manager has left: covers nobody.
        { id: 'ha-i10-db', scope: 'DEPARTMENT', role: 'MANAGER', departmentId: DB, assigneeUserId: LEFT, effectiveFrom: since },
        // Ended: covers nobody.
        { id: 'ha-i10-e3-old', scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: E3, assigneeUserId: MGR, effectiveFrom: since, effectiveTo: ist('2026-06-01', '00:00') },
      ] as any,
    });
    await prisma.organizationReportingLine.create({ data: { id: 'orl-i10-e4', subjectUserId: E4, supervisorId: MGR, departmentId: DB } as any });

    const attendancePolicy = await prisma.attendancePolicy.create({
      data: { policyKey: 'ATT-I10', version: 1, status: 'ACTIVE', effectiveFrom: d('2026-04-01'), financialYear: '2026-2027', name: 'I10 Attendance', isActive: true } as any,
    });
    const shift = await prisma.shiftPolicy.create({
      data: { policyKey: 'SHIFT-I10', version: 1, status: 'ACTIVE', effectiveFrom: d('2026-04-01'), attendancePolicyId: attendancePolicy.id, name: 'I10 Shift', category: 'REGULAR_EMPLOYEE', startTime: '09:30', endTime: '18:30' } as any,
    });
    const from = ist('2026-11-16', '00:00');
    const profile = (userId: string, data: Record<string, unknown> = {}) => ({
      userId, category: 'REGULAR_EMPLOYEE', attendanceRequired: true, assignedShiftId: shift.id, effectiveFrom: from, ...data,
    });
    await prisma.employeeAttendanceProfile.createMany({
      data: [
        profile(HR, { attendanceRequired: false, assignedShiftId: null }),
        profile(MGR, { category: 'MANAGEMENT_EXEMPT' }),
        profile(E1),
        profile(E2),
        profile(E3, { assignedShiftId: null }),
        profile(E5),
        profile(E6, { effectiveFrom: ist('2026-12-01', '00:00') }),
        profile(LEFT),
        profile(SYS, { assignedShiftId: null }),
      ] as any,
    });

    await prisma.dailyAttendance.createMany({
      data: [
        day(E1, '2026-11-16'),
        day(E1, '2026-11-17', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', exceptionFlags: ['MISSING_PUNCH_OUT'] }),
        day(E1, '2026-11-18'),
        day(E2, '2026-11-16', { status: 'ABSENT', evaluationState: 'NEEDS_REVIEW' }),
        day(E3, '2026-11-16'),
        day(E3, '2026-11-17'),
        day(E3, '2026-11-18'),
        day(E3, '2026-11-19', { status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW' }),
        day(MGR, '2026-11-16'),
        day(MGR, '2026-11-17'),
        day(MGR, '2026-11-18'),
        day(SYS, '2026-11-17', { status: 'ABSENT', evaluationState: 'NEEDS_REVIEW' }),
        day(E1, '2026-03-10', { status: 'ABSENT', evaluationState: 'NEEDS_REVIEW' }),
      ] as any,
    });

    const fix = (userId: string, date: string, status: string, createdAt: Date) => ({
      userId, date: d(date), requestType: 'LATE_CORRECTION', reason: 'synthetic', status, createdAt,
    });
    await prisma.attendanceRegularization.createMany({
      data: [
        fix(E1, '2026-11-18', 'PENDING', ist('2026-11-19')),
        fix(E2, '2026-11-16', 'STALE_REVIEW_REQUIRED', ist('2026-11-17')),
        fix(E3, '2026-11-11', 'MANAGER_APPROVED', ist('2026-11-12')),
        fix(E1, '2026-11-10', 'APPROVED', ist('2026-11-10')),
        fix(SYS, '2026-11-17', 'PENDING', ist('2026-11-17')),
      ] as any,
    });
    const leave = (id: string, userId: string, status: string, createdAt: Date) => ({
      id, userId, type: 'ANNUAL', startDate: ist('2026-11-26', '00:00'), endDate: ist('2026-11-26', '00:00'), reason: 'synthetic',
      status, approvalStage: status === 'APPROVED' ? 'COMPLETE' : 'MANAGER_REVIEW', submissionMode: 'STANDARD', createdAt,
    });
    await prisma.leaveRequest.createMany({
      data: [
        leave('L1', E2, 'PENDING', ist('2026-11-10')),
        leave('L2', E4, 'PENDING', ist('2026-11-18')),
        leave('L3', E1, 'APPROVED', ist('2026-11-01')),
        leave('L4', SYS, 'PENDING', ist('2026-11-01')),
      ] as any,
    });
    const move = (id: string, userId: string, status: string, createdAt: Date) => ({
      id, userId, fromDepartmentId: DA, toDepartmentId: DB, fromRoleId: roleIds.EMPLOYEE, toRoleId: roleIds.EMPLOYEE,
      effectiveAt: ist('2026-11-01', '00:00'), actorId: ADM, status, createdAt,
      reviewReasonCode: status === 'REVIEW_REQUIRED' ? 'SYNTHETIC' : null,
    });
    await prisma.departmentTransfer.createMany({
      data: [move('T1', E5, 'REVIEW_REQUIRED', ist('2026-11-01')), move('T2', E1, 'COMPLETED', ist('2026-10-01'))] as any,
    });
    await prisma.userLegalHold.createMany({
      data: [
        { id: 'H1', userId: E3, reasonCode: 'SYNTHETIC', status: 'REQUESTED', requestedById: ADM, requestedAt: ist('2026-11-03') },
        { id: 'H2', userId: LEFT, reasonCode: 'SYNTHETIC', status: 'REQUESTED', requestedById: ADM, requestedAt: ist('2026-11-15') },
        { id: 'H3', userId: SYS, reasonCode: 'SYNTHETIC', status: 'REQUESTED', requestedById: ADM, requestedAt: ist('2026-11-15') },
      ] as any,
    });
    await prisma.retentionRuleProposal.createMany({
      data: [
        { id: 'P1', category: 'ATTENDANCE', action: 'DEACTIVATE', reason: 'synthetic', status: 'PENDING', proposedById: ADM, proposedAt: ist('2026-11-19') },
        { id: 'P2', category: 'LEAVE', action: 'DEACTIVATE', reason: 'synthetic', status: 'APPROVED', proposedById: ADM, proposedAt: ist('2026-10-19'), decidedById: HR, decidedAt: ist('2026-10-20') },
      ] as any,
    });
    const evIn = await prisma.attendancePunchEvidence.create({
      data: { userId: E1, type: 'PUNCH_IN', businessDate: d('2026-11-05'), serverOccurredAt: ist('2026-11-05'), idempotencyKey: 'i10-e1-in', policyContextStatus: 'POLICY_SETUP_PENDING' } as any,
    });
    const evE2 = await prisma.attendancePunchEvidence.create({
      data: { userId: E2, type: 'PUNCH_IN', businessDate: d('2026-11-05'), serverOccurredAt: ist('2026-11-05'), idempotencyKey: 'i10-e2-in', policyContextStatus: 'POLICY_SETUP_PENDING' } as any,
    });
    await prisma.punchEvidenceReview.createMany({
      data: [
        { id: 'PR1', evidenceId: evIn.id, reasonCodes: ['ACCURACY_UNAVAILABLE'], status: 'PENDING', createdAt: ist('2026-11-05') },
        { id: 'PR2', evidenceId: evE2.id, reasonCodes: ['ACCURACY_UNAVAILABLE'], status: 'REVIEWED', createdAt: ist('2026-11-05') },
      ] as any,
    });

    await prisma.attendanceImportBatch.createMany({
      data: [
        batch('B1', ist('2026-11-18'), { status: 'APPLIED', totalRows: 10, appliedRows: 10 }),
        batch('B2', ist('2026-11-17'), { status: 'HAS_ERRORS', totalRows: 8, invalidRows: 2, conflictRows: 1 }),
        batch('B3', ist('2026-10-01'), { status: 'PARTIALLY_APPLIED', totalRows: 5, appliedRows: 4, failedRows: 1 }),
        batch('B4', ist('2026-11-15'), { status: 'REVIEW_REQUIRED', totalRows: 4 }),
        batch('B5', ist('2026-07-01'), { status: 'HAS_ERRORS', totalRows: 3, invalidRows: 3 }),
        batch('B6', ist('2026-11-10'), { status: 'CANCELLED', totalRows: 2, invalidRows: 1 }),
      ] as any,
    });
    await prisma.assetImportBatch.createMany({
      data: [
        { id: 'A1', fileName: 'a1.xlsx', fileSha256: 'c'.repeat(64), sheets: [{ name: 'Master', rows: 4 }, { name: 'Laptops', rows: 3 }], summary: {}, importedById: ADM, createdAt: ist('2026-11-16') },
        { id: 'A2', fileName: 'a2.xlsx', fileSha256: 'd'.repeat(64), sheets: [{ name: 'Master', rows: 5 }], summary: {}, errorCount: 2, importedById: ADM, createdAt: ist('2026-11-12') },
      ] as any,
    });

    await prisma.attendanceMonthClose.createMany({
      data: [
        { month: '2026-03', status: 'OPEN' },
        { month: '2026-04', status: 'SENT' },
        { month: '2026-05', status: 'FINALIZED' },
        { month: '2026-06', status: 'REVIEWING' },
        { month: '2026-07', status: 'OPEN' },
        { month: '2026-09', status: 'FINALIZED' },
        { month: '2026-11', status: 'OPEN' },
        { month: '2026-12', status: 'FINALIZED' },
      ] as any,
    });

    await prisma.userSetupIssue.createMany({
      data: [
        { id: 'S1', userId: E3, code: 'DEPARTMENT_MISSING', domain: 'IDENTITY', severity: 'WARNING', remediationClass: 'ADMIN_FIXABLE_FRONTEND', status: 'OPEN', dedupeKey: 's1', firstDetectedAt: ist('2026-11-18') },
        { id: 'S2', userId: E4, code: 'HIERARCHY_MISSING', domain: 'IDENTITY', severity: 'WARNING', remediationClass: 'ADMIN_FIXABLE_FRONTEND', status: 'ACKNOWLEDGED', dedupeKey: 's2', firstDetectedAt: ist('2026-11-01') },
        { id: 'S3', userId: null, code: 'COMPANY_SETUP', domain: 'IDENTITY', severity: 'WARNING', remediationClass: 'BACKEND_OPERATIONS', status: 'OPEN', dedupeKey: 's3', firstDetectedAt: ist('2026-11-19') },
        { id: 'S4', userId: E1, code: 'DEPARTMENT_MISSING', domain: 'IDENTITY', severity: 'WARNING', remediationClass: 'ADMIN_FIXABLE_FRONTEND', status: 'RESOLVED', dedupeKey: 's4', firstDetectedAt: ist('2026-10-01'), resolvedAt: ist('2026-10-02') },
        { id: 'S5', userId: SYS, code: 'DEPARTMENT_MISSING', domain: 'IDENTITY', severity: 'WARNING', remediationClass: 'ADMIN_FIXABLE_FRONTEND', status: 'OPEN', dedupeKey: 's5', firstDetectedAt: ist('2026-11-01') },
      ] as any,
    });
    await prisma.policyHealthIssue.createMany({
      data: [
        { id: 'PH1', policyFamily: 'SHIFT_POLICY', kind: 'GAP', dedupeKey: 'ph1', status: 'OPEN', detectedAt: ist('2026-11-13') },
        { id: 'PH2', policyFamily: 'SHIFT_POLICY', kind: 'OVERLAP', dedupeKey: 'ph2', status: 'RESOLVED', detectedAt: ist('2026-10-13'), resolvedAt: ist('2026-10-14') },
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin): the six numbers', async () => {
    const { data, audience } = await insights.overview(viewer(ADM));
    expect(audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
    expect(data!.numbers).toEqual({
      peopleMissing: 5,                      // E2, E3, E4, E5, ADM
      daysToCheck: 9,                        // 3 waiting for review + 6 with no result
      requestsWaiting: 9,                    // fix 3 + leave 2 + move 1 + hold 2 + rule 1
      uploadErrors: 4,                       // B2, B3, B6, A2
      monthsOpen: { value: 4, of: 7 },       // Jun, Jul, Aug, Oct of Apr-Oct
      setupProblems: 4,                      // people 3 + policy 1
    });
    expect(data!.daysToCheckNote).toBeNull();
    expect(data!.fy).toBe('2026-2027');
  });

  it('HR sees exactly what the admin sees', async () => {
    const admin = await insights.overview(viewer(ADM));
    const hr = await insights.overview(viewer(HR));
    expect(hr.data!.numbers).toEqual(admin.data!.numbers);
    expect(hr.data!.people).toEqual(admin.data!.people);
  });

  it('who is missing what: A to Z, names and departments only', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.people).toEqual([
      { userId: ADM, name: 'Person adm', department: { id: DA, name: 'I10 Alpha' }, missing: ['REPORTING_LINE', 'ATTENDANCE_SETUP'] },
      { userId: E2, name: 'Person e2', department: { id: DA, name: 'I10 Alpha' }, missing: ['JOINING_DATE'] },
      { userId: E3, name: 'Person e3', department: { id: null, name: null }, missing: ['DEPARTMENT', 'REPORTING_LINE', 'MANAGER_NOT_FOUND', 'SHIFT'] },
      { userId: E4, name: 'Person e4', department: { id: DB, name: 'I10 Beta' }, missing: ['ATTENDANCE_SETUP'] },
      { userId: E5, name: 'Person e5', department: { id: DB, name: 'I10 Beta' }, missing: ['REPORTING_LINE'] },
    ]);
    const text = JSON.stringify(data);
    expect(text).not.toContain('integration.invalid');
    expect(text).not.toContain('Ghost Person');
    expect(text).not.toContain('PERSON MGR');
  });

  it('what to fix first: biggest count first, zero rows left out', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.fixFirst.map((r) => [r.key, r.count])).toEqual([
      ['DAYS_NO_RESULT', 6],
      ['UPLOAD_ERRORS', 4],
      ['MONTHS_OPEN', 4],
      ['REPORTING_LINE', 3],
      ['FIX_REQUESTS', 3],
      ['PEOPLE_SETUP', 3],
      ['ATTENDANCE_SETUP', 2],
      ['OTHER_DAYS_TO_CHECK', 2],
      ['LEAVE_REQUESTS', 2],
      ['LEGAL_HOLDS', 2],
      ['JOINING_DATE', 1],
      ['DEPARTMENT', 1],
      ['MANAGER_NOT_FOUND', 1],
      ['SHIFT', 1],
      ['FORGOT_PUNCH_OUT', 1],
      ['TRANSFERS', 1],
      ['RECORD_RULES', 1],
      ['PUNCH_ALERTS', 1],
      ['POLICY_SETUP', 1],
    ]);
  });

  it('how long things have waited', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.waiting).toEqual({ buckets: { today: 3, oneToThree: 3, fourToSeven: 3, overAWeek: 5 }, undated: 0 });
  });

  it('months of the year and the last uploads', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.months.map((m) => `${m.month}:${m.state}`)).toEqual([
      '2026-04:SENT', '2026-05:FINALIZED', '2026-06:REVIEWING', '2026-07:OPEN', '2026-08:OPEN', '2026-09:FINALIZED',
      '2026-10:OPEN', '2026-11:OPEN', '2026-12:NOT_REACHED', '2027-01:NOT_REACHED', '2027-02:NOT_REACHED', '2027-03:NOT_REACHED',
    ]);
    expect(data!.uploads.map((u) => [u.id, u.kind, u.rowsOk, u.rowsWithErrors, u.state])).toEqual([
      ['B1', 'ATTENDANCE', 10, 0, 'WORKED'],
      ['B2', 'ATTENDANCE', 5, 3, 'ERRORS'],
      ['A1', 'ASSET', 7, 0, 'WORKED'],
      ['B4', 'ATTENDANCE', 4, 0, 'CHECK_AGAIN'],
      ['A2', 'ASSET', 3, 2, 'ERRORS'],
      ['B6', 'ATTENDANCE', 1, 1, 'CANCELLED'],
      ['B3', 'ATTENDANCE', 4, 1, 'ERRORS'],
      ['B5', 'ATTENDANCE', 0, 3, 'ERRORS'],
    ]);
    expect(data!.trend).toBeNull();
  });

  it('admin with top-bar department B: per-person sources narrow, company-wide ones do not', async () => {
    const { data, audience } = await insights.overview(viewer(ADM, { viewDepartmentId: DB }));
    expect(audience.departmentId).toBe(DB);
    expect(data!.numbers).toEqual({
      peopleMissing: 3,                      // E4, E5, ADM
      daysToCheck: 3,                        // E5's 3 days with no result
      requestsWaiting: 3,                    // leave E4 + move E5 + rule
      uploadErrors: 4,
      monthsOpen: { value: 4, of: 7 },
      setupProblems: 3,                      // E4 + no-person issue + policy
    });
    expect(data!.people.map((p) => p.userId)).toEqual([ADM, E4, E5]);
  });

  it('team lead, manager and employee are refused', async () => {
    for (const id of [MGR, E1]) {
      await expect(insights.overview(viewer(id))).rejects.toBeInstanceOf(ForbiddenException);
    }
    await expect(insights.overview({ id: 'tl-x', role: { name: 'TEAM_LEAD' }, isHR: false })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
