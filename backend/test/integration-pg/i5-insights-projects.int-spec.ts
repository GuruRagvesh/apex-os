/**
 * Insights dashboard 05 (Projects) against real PostgreSQL.
 *
 * Every expected number below is worked out by hand from the rows seeded
 * here, not from the code under test. Names and ids are synthetic.
 *
 * "Now" is Thursday 2026-11-19 11:30 IST (06:00Z). This month: 1 to 30 Nov.
 * Due soon: 19 Nov to 18 Dec. This week ends Sun 22 Nov, next week Sun 29 Nov.
 *
 * Stand-ins: the switch = on, processing mode = OFFICIAL. Everything else is
 * real: the Prisma client, the scope helper, AccessPolicyService (the
 * Projects screens' visibility rule), TicketTimingService (no `sla` rows
 * here, so every ticket below carries its own due time).
 *
 * People: ADM admin (A), HR employee with HR flag (B), MGR manager (A, no
 * extra departments), TL team lead (B), E1 (A), E2 (B), LEFT inactive (A),
 * SYS system account (A).
 *
 * Projects (dates are planned days, stored as UTC midnight like the screen does):
 *   P1 "Alpha Apps"  A  ACTIVE   end 25 Nov. Members MGR (OWNER), E1, LEFT (has left, not shown).
 *        Stages: Plan COMPLETED (1), Design ACTIVE (2, ends 22 Nov), Ship PLANNED (3).
 *        K1 IN_PROGRESS due 18 Nov 09:00  -> open, overdue
 *        K2 OPEN due 25 Nov               -> open, not overdue
 *        K3 DONE                          -> done
 *        K4 CLOSED straight from work     -> cancelled: left out
 *        K5 PENDING_APPROVAL              -> left out
 *        K6 SYS-owned, IN_PROGRESS overdue -> never counted (system account), not "left out"
 *   P2 "Beta Build"  B  ACTIVE   end 10 Nov (passed, 9 days). Members TL (OWNER), E2. No stages.
 *        K7 REVIEW review due 20 Nov      -> open, not overdue
 *        K8 DONE 12 Nov then CLOSED 13 Nov -> done
 *   P3 "Cedar Core"  A  ACTIVE   starts today 19 Nov, end 15 Dec. Members E1, ADM.
 *        K9 IN_PROGRESS blocked, due 17 Nov -> open, paused: not overdue
 *        K10 DONE with no time recorded   -> done
 *   P4 "Delta Docs"  B  ACTIVE   starts 1 Dec -> not started yet. K11 OPEN overdue (not counted).
 *   P5 "Echo Edit"   A  ON_HOLD  end 1 Nov -> paused, not counted.
 *   P6 "Fox Fin"     B  COMPLETED.
 *   P7 "Gale Grid"   A  CANCELLED -> not counted anywhere.
 *   P8 "Hub Home"    no department, ACTIVE, no end date, member TL. No tickets.
 *
 * Whole company (admin, HR):
 *   running P1 P2 P3 P8 = 4; behind P1 (overdue K1), P2 (end passed) = 2; on track P3 P8 = 2;
 *   end this month P1 (25 Nov), P2 (10 Nov) = 2; tickets still open K1 K2 K7 K9 = 4;
 *   finished this year: null (no finish day stored).
 *   not running: on hold P5 = 1, not started yet P4 = 1. Finished projects P6 = 1.
 *   progress: Alpha Apps 1 of 3, Beta Build 1 of 2, Cedar Core 1 of 2, Hub Home 0 of 0; left out K4 K5 = 2.
 *   due soon: P1 25 Nov (behind), P3 15 Dec.
 *   stage now: P1 Design (ends 22 Nov), 1 of 3 steps done; others none.
 *   overdue work: P1 1 overdue of 2 open.
 *   late: past end P2 (10 Nov, 9 days); not past P1 P3 = 2; no end date P8 = 1; finished 1.
 *   people: Alpha Apps [Person e1, Person mgr], Beta Build [Person e2, Person tl],
 *           Cedar Core [Person adm, Person e1], Hub Home [Person tl]; left out LEFT = 1.
 *
 * Manager MGR (department A, member of P1): P1 P3 P5 P7 in view.
 *   running 2, on track 1, behind 1, end this month 1, open 3; on hold 1.
 * Team lead TL (department B, member of P2 P8): P2 P4 P6 P8 in view.
 *   running 2, on track 1, behind 1, end this month 1, open 1; not started 1; finished 1.
 * Admin with top-bar department B (member of P3): P2 P3 P4 P6.
 *   running 2, on track 1, behind 1, end this month 1, open 2.
 * Employee E1: refused.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { ProjectsInsightsService } from '../../src/modules/platform/insights/projects/projects-insights.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const NOW = new Date('2026-11-19T06:00:00.000Z');
const DA = 'd-i5-a';
const DB = 'd-i5-b';
const ADM = 'u-i5-adm';
const HR = 'u-i5-hr';
const MGR = 'u-i5-mgr';
const TL = 'u-i5-tl';
const E1 = 'u-i5-e1';
const E2 = 'u-i5-e2';
const LEFT = 'u-i5-left';
const SYS = 'u-i5-sys';

const ROLE_OF: Record<string, string> = {
  [ADM]: 'ADMIN', [HR]: 'EMPLOYEE', [MGR]: 'MANAGER', [TL]: 'TEAM_LEAD', [E1]: 'EMPLOYEE', [E2]: 'EMPLOYEE',
  [LEFT]: 'EMPLOYEE', [SYS]: 'EMPLOYEE',
};
const DEPT_OF: Record<string, string> = {
  [ADM]: DA, [HR]: DB, [MGR]: DA, [TL]: DB, [E1]: DA, [E2]: DB, [LEFT]: DA, [SYS]: DA,
};
const viewer = (id: string, extra: Record<string, unknown> = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], isHR: id === HR, ...extra });

const ist = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

let seq = 0;
function ticket(id: string, projectId: string, owner: string | null, data: Record<string, unknown>) {
  seq += 1;
  return {
    id,
    ticketId: `I5-${String(seq).padStart(3, '0')}-${id}`,
    title: `Synthetic ticket ${id}`,
    category: 'OPERATIONS',
    createdById: ADM,
    assignedToId: owner,
    departmentId: owner ? DEPT_OF[owner] : DA,
    projectId,
    createdAt: ist('2026-11-01'),
    ...data,
  };
}

function project(id: string, code: string, name: string, departmentId: string | null, data: Record<string, unknown> = {}) {
  return { id, projectId: code, name, departmentId, status: 'ACTIVE', ...data };
}

describe('I5 insights projects numbers (PostgreSQL)', () => {
  let prisma: PrismaService;
  let insights: ProjectsInsightsService;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
    const scopes = new InsightsScopeService(new OperationalHierarchyScopeService(prisma));
    const availability = new InsightsAvailabilityService(
      { get: async () => ({ projects: true }) } as any,
      { mode: async () => ({ mode: 'OFFICIAL' }) } as any,
    );
    insights = new ProjectsInsightsService(prisma, tva, scopes, availability, new TicketTimingService(prisma, tva), new AccessPolicyService(prisma));

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        tickets, project_stages, project_members, project_team_assignments, projects, manager_dept_access,
        hierarchy_assignments, organization_reporting_lines, users, roles, departments
      RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'I5 Alpha' }, { id: DB, name: 'I5 Beta' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-i5-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[ROLE_OF[id]],
          name: id.replace('u-i5-', 'Person '),
          departmentId: DEPT_OF[id],
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: id === HR,
          isActive: id !== LEFT,
          isSystemAccount: id === SYS,
        } as any,
      });
    }

    await prisma.project.createMany({
      data: [
        project('P1', 'I5-P1', 'Alpha Apps', DA, { endDate: day('2026-11-25') }),
        project('P2', 'I5-P2', 'Beta Build', DB, { endDate: day('2026-11-10') }),
        project('P3', 'I5-P3', 'Cedar Core', DA, { startDate: day('2026-11-19'), endDate: day('2026-12-15') }),
        project('P4', 'I5-P4', 'Delta Docs', DB, { startDate: day('2026-12-01'), endDate: day('2026-12-10') }),
        project('P5', 'I5-P5', 'Echo Edit', DA, { status: 'ON_HOLD', endDate: day('2026-11-01') }),
        project('P6', 'I5-P6', 'Fox Fin', DB, { status: 'COMPLETED', endDate: day('2026-10-01') }),
        project('P7', 'I5-P7', 'Gale Grid', DA, { status: 'CANCELLED' }),
        project('P8', 'I5-P8', 'Hub Home', null),
      ] as any,
    });
    await prisma.projectMember.createMany({
      data: [
        { projectId: 'P1', userId: MGR, role: 'OWNER' },
        { projectId: 'P1', userId: E1, role: 'MEMBER' },
        { projectId: 'P1', userId: LEFT, role: 'MEMBER' },
        { projectId: 'P2', userId: TL, role: 'OWNER' },
        { projectId: 'P2', userId: E2, role: 'DEVELOPER' },
        { projectId: 'P3', userId: E1, role: 'MEMBER' },
        { projectId: 'P3', userId: ADM, role: 'REVIEWER' },
        { projectId: 'P8', userId: TL, role: 'OWNER' },
      ] as any,
    });
    await prisma.projectStage.createMany({
      data: [
        { id: 'S1', projectId: 'P1', name: 'Plan', order: 1, status: 'COMPLETED' },
        { id: 'S2', projectId: 'P1', name: 'Design', order: 2, status: 'ACTIVE', endDate: day('2026-11-22') },
        { id: 'S3', projectId: 'P1', name: 'Ship', order: 3, status: 'PLANNED' },
      ] as any,
    });

    const cancelled = ist('2026-11-17', '12:00');
    const k8Done = ist('2026-11-12', '10:00');
    const k8Closed = ist('2026-11-13', '10:00');
    const done = (at: Date) => ({ status: 'DONE', actualCompletedAt: at, closedAt: at, resolvedAt: at });
    await prisma.ticket.createMany({
      data: [
        ticket('K1', 'P1', E1, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-17'), executionDueAt: ist('2026-11-18', '09:00') }),
        ticket('K2', 'P1', E1, { status: 'OPEN', dueDate: ist('2026-11-25', '12:00') }),
        ticket('K3', 'P1', MGR, done(ist('2026-11-16', '10:00'))),
        ticket('K4', 'P1', E1, { status: 'CLOSED', actualCompletedAt: cancelled, closedAt: cancelled, resolvedAt: cancelled, cancelledAt: cancelled }),
        ticket('K5', 'P1', E1, { status: 'PENDING_APPROVAL', approvalState: 'PENDING' }),
        ticket('K6', 'P1', SYS, { status: 'IN_PROGRESS', actualStartAt: ist('2026-11-17'), executionDueAt: ist('2026-11-18') }),
        ticket('K7', 'P2', E2, { status: 'REVIEW', submittedAt: ist('2026-11-19', '08:00'), reviewStartedAt: ist('2026-11-19', '08:00'), reviewDueAt: ist('2026-11-20', '10:00') }),
        ticket('K8', 'P2', E2, { status: 'CLOSED', actualCompletedAt: k8Done, closedAt: k8Done, resolvedAt: k8Closed, cancelledAt: k8Closed }),
        ticket('K9', 'P3', E1, { status: 'IN_PROGRESS', isBlocked: true, blockedAt: ist('2026-11-16'), actualStartAt: ist('2026-11-03'), executionDueAt: ist('2026-11-17') }),
        ticket('K10', 'P3', null, { status: 'DONE' }),
        ticket('K11', 'P4', E2, { status: 'OPEN', dueDate: ist('2026-11-18', '12:00') }),
      ] as any,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view (admin and HR): the six numbers', async () => {
    for (const id of [ADM, HR]) {
      const { data, audience } = await insights.overview(viewer(id));
      expect(audience.kind).toBe('COMPANY');
      expect(data!.numbers).toEqual({ running: 4, onTrack: 2, behind: 2, endThisMonth: 2, openTickets: 4, finishedThisYear: null });
      expect(data!.notRunning).toEqual({ onHold: 1, notStartedYet: 1 });
    }
  });

  it('company view: progress, due soon, stage now, overdue work', async () => {
    const { data } = await insights.overview(viewer(ADM));
    expect(data!.progress.map((p) => [p.name, p.done, p.of])).toEqual([
      ['Alpha Apps', 1, 3],
      ['Beta Build', 1, 2],
      ['Cedar Core', 1, 2],
      ['Hub Home', 0, 0],
    ]);
    expect(data!.ticketsLeftOut).toBe(2);
    expect(data!.dueSoon).toEqual({
      until: '2026-12-18',
      weekTo: '2026-11-22',
      nextWeekTo: '2026-11-29',
      rows: [
        { id: 'P1', code: 'I5-P1', name: 'Alpha Apps', endDate: '2026-11-25', behind: true },
        { id: 'P3', code: 'I5-P3', name: 'Cedar Core', endDate: '2026-12-15', behind: false },
      ],
    });
    expect(data!.stages[0]).toEqual({
      id: 'P1', code: 'I5-P1', name: 'Alpha Apps', department: { id: DA, name: 'I5 Alpha' },
      stage: { name: 'Design', endDate: '2026-11-22' }, stepsDone: 1, steps: 3, endDate: '2026-11-25', behind: true,
    });
    expect(data!.stages.slice(1).map((s) => [s.name, s.stage, s.steps, s.behind])).toEqual([
      ['Beta Build', null, 0, true],
      ['Cedar Core', null, 0, false],
      ['Hub Home', null, 0, false],
    ]);
    expect(data!.overdueWork).toEqual([{ id: 'P1', code: 'I5-P1', name: 'Alpha Apps', overdue: 1, open: 2 }]);
  });

  it('company view: taking longer than planned, and who is on which project', async () => {
    const { data } = await insights.overview(viewer(HR));
    expect(data!.late).toEqual({
      pastEnd: [{ id: 'P2', code: 'I5-P2', name: 'Beta Build', endDate: '2026-11-10', daysPast: 9 }],
      notPast: 2,
      noEndDate: 1,
      finished: 1,
      finishedReason: expect.stringMatching(/does not record/),
    });
    expect(data!.members.map((m) => [m.name, m.people.map((p) => p.name)])).toEqual([
      ['Alpha Apps', ['Person e1', 'Person mgr']],
      ['Beta Build', ['Person e2', 'Person tl']],
      ['Cedar Core', ['Person adm', 'Person e1']],
      ['Hub Home', ['Person tl']],
    ]);
    expect(data!.members[0].people[1].role).toBe('OWNER');
    expect(data!.membersLeftOut).toBe(1);
  });

  it('manager: projects of their department plus projects they are in', async () => {
    const { data, audience } = await insights.overview(viewer(MGR));
    expect(audience.kind).toBe('TEAM');
    expect(data!.numbers).toEqual({ running: 2, onTrack: 1, behind: 1, endThisMonth: 1, openTickets: 3, finishedThisYear: null });
    expect(data!.progress.map((p) => p.name)).toEqual(['Alpha Apps', 'Cedar Core']);
    expect(data!.notRunning).toEqual({ onHold: 1, notStartedYet: 0 });
  });

  it('team lead: their department and the projects they are in', async () => {
    const { data } = await insights.overview(viewer(TL));
    expect(data!.numbers).toEqual({ running: 2, onTrack: 1, behind: 1, endThisMonth: 1, openTickets: 1, finishedThisYear: null });
    expect(data!.progress.map((p) => p.name)).toEqual(['Beta Build', 'Hub Home']);
    expect(data!.notRunning).toEqual({ onHold: 0, notStartedYet: 1 });
    expect(data!.late.finished).toBe(1);
  });

  it('admin with top-bar department B: its projects plus the ones the admin is in', async () => {
    const { data, audience } = await insights.overview(viewer(ADM, { viewDepartmentId: DB }));
    expect(audience.departmentId).toBe(DB);
    expect(data!.numbers).toEqual({ running: 2, onTrack: 1, behind: 1, endThisMonth: 1, openTickets: 2, finishedThisYear: null });
    expect(data!.progress.map((p) => p.name)).toEqual(['Beta Build', 'Cedar Core']);
  });

  it('an employee is refused', async () => {
    await expect(insights.overview(viewer(E1))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
