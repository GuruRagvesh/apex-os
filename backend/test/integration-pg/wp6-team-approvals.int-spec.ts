/**
 * Analytics -> Team -> Approvals and the "Waiting for me" cards against real
 * PostgreSQL, built by the real NestJS injector from WorkAnalyticsModule (so the
 * Tickets, Leave, Regularization and Assets modules wire in as they do in the
 * app). Synthetic people only, ids prefixed wp6, made-up names,
 * @integration.invalid addresses.
 *
 * The rule tested for every kind and every viewer: Team's count is the number of
 * rows the owning screen lists for the same person, read through that screen's
 * own public method. Plus hand-written expectations from the seed below, shared
 * items labelled as shared, the waiting time from the stored step date, the
 * corrections route switched off, and nothing written.
 *
 *   Alpha: MGR (manager), TL (team lead), E1, E2 (employees). HR (HR flag), ADM (admin).
 *   T1  E1's work, in review for 3 days           -> reviewers: TL, MGR, ADM
 *   T2  raised by E2, sign-off by MGR, 1 day      -> MGR only
 *   L1  E1's leave, with TL since 2 days          -> TL
 *   L2  E2's leave, Manager approved 1 day ago    -> HR step: HR and ADM, shared
 *   L3  E2's leave, asked 4 days ago, with MGR since 1 day (Team Lead approved) -> MGR, waits 1 day
 *   C1  E1's correction, asked 4 days ago         -> any eligible reviewer, shared
 *   A1  E1's new-item asset request, manager MGR, 2 days -> MGR
 */
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { CommonModule } from '../../src/common/common.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { USER_ROW_WITH_ROLE_AND_DEPARTMENT } from '../../src/common/prisma/user-row-select';
import { WorkAnalyticsModule } from '../../src/modules/platform/work-analytics/work-analytics.module';
import { WorkAnalyticsService } from '../../src/modules/platform/work-analytics/work-analytics.service';
import { TeamApprovalsService } from '../../src/modules/platform/work-analytics/team/team-approvals.service';
import type { ApprovalKind, TeamApprovalsData } from '../../src/modules/platform/work-analytics/team/team-approvals.types';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { LeaveService } from '../../src/modules/operations/leave/leave.service';
import { AssetTicketsService } from '../../src/modules/operations/assets/asset-tickets.service';
import { CorrectionDecisionService } from '../../src/modules/platform/attendance/regularization/correction-decision.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';
import { MANAGER_STEP } from '../../src/modules/operations/assets/asset-ticket-rules';

// The manager step is switched off in the app (owner, 29 Dec 2026); this suite also covers it, so it turns it on.
beforeAll(() => { MANAGER_STEP.on = true; });
afterAll(() => { MANAGER_STEP.on = false; });

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (days: number) => new Date(NOW - days * DAY - 3_600_000); // an hour past the whole day
const DA = 'd-wp6-alpha';
const P = (k: string) => `u-wp6-${k}`;
const [ADM, HR, MGR, TL, E1, E2] = ['adm', 'hr', 'mgr', 'tl', 'e1', 'e2'].map(P);
const PEOPLE: Record<string, { name: string; role: string; dept: string | null; isHR?: boolean }> = {
  [ADM]: { name: 'Blake Sample', role: 'ADMIN', dept: null },
  [HR]: { name: 'Casey Sample', role: 'EMPLOYEE', dept: null, isHR: true },
  [MGR]: { name: 'Drew Sample', role: 'MANAGER', dept: DA },
  [TL]: { name: 'Emery Sample', role: 'TEAM_LEAD', dept: DA },
  [E1]: { name: 'Finley Sample', role: 'EMPLOYEE', dept: DA },
  [E2]: { name: 'Gray Sample', role: 'EMPLOYEE', dept: DA },
};
const ALL_ON = {
  'analytics.team': true,
  'analytics.workProductivity': true,
  'analytics.workProductivity.tickets': true,
  'analytics.workProductivity.workday': true,
  'analytics.hrManagement': true,
  'analytics.hrManagement.attendance': true,
};

describe('WP6 Team -> Approvals (real PostgreSQL, real injector)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let views: WorkAnalyticsService;
  const viewers: Record<string, any> = {};
  const approvals = async (id: string) => (await views.teamView(viewers[id], 'approvals')).data as TeamApprovalsData;
  const correctionsRoute = (on: boolean) =>
    prisma.appSetting.upsert({ where: { key: 'attendance_v2' }, update: { value: { correctionDecisionEnabled: on } as any }, create: { key: 'attendance_v2', value: { correctionDecisionEnabled: on } as any } });

  beforeAll(async () => {
    assertIsolatedDatabase();
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), EventEmitterModule.forRoot(), CommonModule, WorkAnalyticsModule],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    views = moduleRef.get(WorkAnalyticsService);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        asset_requests, attendance_regularizations, leave_requests, routing_snapshots, review_cycle_logs, ticket_history,
        tickets, hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings, operational_events,
        notifications, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.create({ data: { id: DA, name: 'WP6 Alpha' } as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-wp6-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({ data: { id, roleId: roleIds[p.role], name: p.name, departmentId: p.dept, email: `${id}@integration.invalid`, password: 'x', isHR: p.isHR === true } as any });
    }
    const since = new Date('2026-01-01T00:00:00Z');
    await prisma.hierarchyAssignment.createMany({
      data: [E1, E2].flatMap((e) => [
        { id: `ha-wp6-tl-${e}`, scope: 'EMPLOYEE', role: 'TEAM_LEAD', subjectUserId: e, assigneeUserId: TL, effectiveFrom: since },
        { id: `ha-wp6-mgr-${e}`, scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: e, assigneeUserId: MGR, effectiveFrom: since },
      ]) as any,
    });
    await prisma.managerDeptAccess.create({ data: { managerId: MGR, departmentId: DA } as any });
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: ALL_ON } as any });
    await correctionsRoute(true);

    const ticket = (id: string, data: Record<string, unknown>) => ({ id, ticketId: `WP6-${id}`, title: `Synthetic ticket ${id}`, category: 'OPERATIONS', departmentId: DA, createdAt: ago(6), ...data });
    await prisma.ticket.createMany({
      data: [
        ticket('T1', { type: 'TASK', status: 'REVIEW', createdById: MGR, assignedToId: E1, submittedAt: ago(3), reviewStartedAt: ago(3) }),
        ticket('T2', { type: 'TASK', status: 'PENDING_APPROVAL', createdById: E2, assignedToId: E2, approverId: MGR, approvalState: 'PENDING', approvalRequestedAt: ago(1) }),
        ticket('T3', { type: 'HELP', status: 'OPEN', createdById: E1, assignedToId: HR }),
      ] as any,
    });

    const snapshot = (id: string, leaveId: string, subject: string, approver: string, at: Date, tier: string, fallbackReason: string | null = null) =>
      ({ id, workflow: 'LEAVE', entityType: 'LeaveRequest', entityId: leaveId, subjectUserId: subject, originalDepartmentId: DA, resolvedApproverId: approver, tier, fallbackReason, createdAt: at });
    await (prisma as any).routingSnapshot.createMany({
      data: [
        snapshot('S1', 'L1', E1, TL, ago(2), 'EMPLOYEE_TL'),
        snapshot('S2', 'L2', E2, MGR, ago(5), 'DEPT_MANAGER'),
        snapshot('S3', 'L3', E2, MGR, ago(1), 'DEPT_MANAGER', 'Approved by Team Lead Emery Sample; now with the Manager.'),
      ],
    });
    const leave = (id: string, userId: string, snap: string, created: Date, extra: Record<string, unknown> = {}) =>
      ({ id, userId, type: 'CASUAL', startDate: new Date('2026-12-28T00:00:00Z'), endDate: new Date('2026-12-29T00:00:00Z'), reason: 'Private', status: 'PENDING', routingSnapshotId: snap, createdAt: created, ...extra });
    await prisma.leaveRequest.createMany({
      data: [
        leave('L1', E1, 'S1', ago(2)),
        leave('L2', E2, 'S2', ago(5), { approvalStage: 'HR_REVIEW', managerApprovedById: MGR, managerApprovedAt: ago(1) }),
        leave('L3', E2, 'S3', ago(4)),
      ] as any,
    });
    await prisma.attendanceRegularization.create({
      data: { id: 'C1', userId: E1, date: new Date('2026-11-17T00:00:00Z'), requestType: 'MISSING_PUNCH', reason: 'Forgot to punch out', status: 'PENDING', createdAt: ago(4) } as any,
    });
    await prisma.assetRequest.create({
      data: { id: 'A1', requestCode: 'AR-WP6-1', requestType: 'ASSET_REQUEST', employeeId: E1, employeeName: 'Finley Sample', department: 'WP6 Alpha', reason: 'New starter kit', status: 'SUBMITTED', ticketId: 'T3', managerId: MGR, requestedItems: [], createdAt: ago(2) } as any,
    });

    for (const id of Object.keys(PEOPLE)) viewers[id] = await prisma.user.findUniqueOrThrow({ where: { id }, select: USER_ROW_WITH_ROLE_AND_DEPARTMENT as any });
  });

  afterAll(async () => {
    await moduleRef?.close();
  });

  it('reads asset requests through AssetsModule exporting AssetTicketsService (the one instance, not a copy)', () => {
    const team = moduleRef.get(TeamApprovalsService);
    expect((team as any).assets).toBe(moduleRef.get(AssetTicketsService, { strict: false }));
    expect((team as any).assets).toBeInstanceOf(AssetTicketsService);
  });

  it("every count equals the rows the owning screen lists for the same person, for every viewer", async () => {
    const tickets = moduleRef.get(TicketsService, { strict: false });
    const leaveSvc = moduleRef.get(LeaveService, { strict: false });
    const corrections = moduleRef.get(CorrectionDecisionService, { strict: false });
    const assets = moduleRef.get(AssetTicketsService, { strict: false });
    for (const id of [ADM, HR, MGR, TL]) {
      const v = viewers[id];
      const data = await approvals(id);
      const screen: Record<ApprovalKind, number> = {
        review: (await tickets.findAll({ filter: 'actionable-review', page: 1, limit: 20 }, v)).total,
        signoff: (await tickets.getPendingApprovals(id)).length,
        leave: (await leaveSvc.findAll({ status: 'PENDING' as any, actionable: 'true' }, v)).total,
        correction: (await corrections.queue(id, (await corrections.counts(id)).canViewCompany ? 'company' : 'team')).total,
        asset: (await assets.managerPending(v)).length,
      };
      expect([id, data.counts]).toEqual([id, screen]);
      // The table lists the same rows: per kind, as many as the count (all fit on one page here).
      for (const k of Object.keys(screen) as ApprovalKind[]) expect([id, k, data.rows.filter((r) => r.kind === k).length]).toEqual([id, k, screen[k]]);
    }
  });

  it('lists what each person can decide (hand-written from the seed)', async () => {
    const ids = (d: TeamApprovalsData) => d.rows.map((r) => `${r.kind} ${r.id}`).sort();
    expect(ids(await approvals(MGR))).toEqual(['asset A1', 'correction C1', 'leave L3', 'review T1', 'signoff T2']);
    expect(ids(await approvals(TL))).toEqual(['correction C1', 'leave L1', 'review T1']);
    expect(ids(await approvals(HR))).toEqual(['correction C1', 'leave L2']);
    expect(ids(await approvals(ADM))).toEqual(['correction C1', 'leave L2', 'review T1']);
  });

  it('shared items say so; items only the viewer decides do not', async () => {
    const hr = await approvals(HR);
    expect(hr.rows.find((r) => r.id === 'L2')!.shared).toBe('hr');
    expect(hr.rows.find((r) => r.id === 'C1')!.shared).toBe('reviewers');
    const mgr = await approvals(MGR);
    const shared = Object.fromEntries(mgr.rows.map((r) => [r.id, r.shared]));
    expect(shared).toEqual({ A1: null, C1: 'reviewers', L3: null, T1: 'reviewers', T2: null });
  });

  it('waits from the stored time it reached this step; oldest first', async () => {
    const mgr = await approvals(MGR);
    const days = Object.fromEntries(mgr.rows.map((r) => [r.id, r.waitingDays]));
    // L3 was asked 4 days ago but reached the Manager 1 day ago (its routing snapshot).
    expect(days).toEqual({ C1: 4, T1: 3, A1: 2, T2: 1, L3: 1 });
    expect(mgr.rows.map((r) => r.waitingDays)).toEqual([4, 3, 2, 1, 1]);
    // L2 waits from the Manager's approval (1 day), not the request (5 days).
    expect((await approvals(HR)).rows.find((r) => r.id === 'L2')!.waitingDays).toBe(1);
    const a1 = mgr.rows.find((r) => r.id === 'A1')!;
    expect(a1).toMatchObject({ ticketId: 'T3', number: 'AR-WP6-1', person: 'Finley Sample', department: 'WP6 Alpha' });
    expect(mgr.rows.find((r) => r.id === 'T1')).toMatchObject({ ticketId: 'T1', number: 'WP6-T1', person: 'Finley Sample', department: 'WP6 Alpha' });
    expect(mgr.rows.find((r) => r.id === 'L3')!.leave).toMatchObject({ from: '2026-12-28', to: '2026-12-29', stage: 'MANAGER_REVIEW' });
    expect(mgr.rows.find((r) => r.id === 'C1')!.correction).toEqual({ date: '2026-11-17', type: 'MISSING_PUNCH' });
  });

  it('corrections route switched off: the kind is left out (count null, named in off), the rest unchanged', async () => {
    await correctionsRoute(false);
    try {
      const mgr = await approvals(MGR);
      expect(mgr.counts.correction).toBeNull();
      expect(mgr.off).toEqual(['correction']);
      expect(mgr.rows.some((r) => r.kind === 'correction')).toBe(false);
      expect(mgr.counts).toMatchObject({ review: 1, signoff: 1, leave: 1, asset: 1 });
    } finally {
      await correctionsRoute(true);
    }
  });

  it('employees and interns are refused; switched off it is 404', async () => {
    await expect(views.teamView(viewers[E1], 'approvals')).rejects.toMatchObject({ status: 403 });
    await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: { ...ALL_ON, 'analytics.team': false } as any } });
    try {
      await expect(views.teamView(viewers[MGR], 'approvals')).rejects.toMatchObject({ status: 404 });
    } finally {
      await prisma.appSetting.update({ where: { key: 'feature_flags' }, data: { value: ALL_ON as any } });
    }
  });

  it('writes nothing', async () => {
    const counts = async () => ({
      tickets: await prisma.ticket.count(), leave: await prisma.leaveRequest.count(), snapshots: await (prisma as any).routingSnapshot.count(),
      corrections: await prisma.attendanceRegularization.count(), assets: await prisma.assetRequest.count(), settings: await prisma.appSetting.count(),
      events: await prisma.operationalEvent.count(), notifications: await prisma.notification.count(), users: await prisma.user.count(),
      ticketUpdates: await prisma.ticket.findMany({ select: { updatedAt: true } }), leaveUpdates: await prisma.leaveRequest.findMany({ select: { updatedAt: true } }),
    });
    const before = await counts();
    for (const id of [ADM, HR, MGR, TL]) await approvals(id);
    expect(await counts()).toEqual(before);
  });
});
