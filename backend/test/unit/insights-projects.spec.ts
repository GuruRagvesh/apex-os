import { NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { ProjectsInsightsService } from '../../src/modules/platform/insights/projects/projects-insights.service';
import { ProjectsInsightsController } from '../../src/modules/platform/insights/projects/projects-insights.controller';
import { NO_DEPARTMENT_FILTER } from '../../src/modules/platform/insights/insights-shared.definitions';
import { OPEN_STATUSES, endPassed, isBehind, isOverdueOpen, isRunning, plannedDay } from '../../src/modules/platform/insights/projects/projects.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const TODAY = '2026-11-19';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

describe('project rules', () => {
  it('planned day: the UTC calendar day the Projects screen stored', () => {
    expect(plannedDay(day('2026-11-30'))).toBe('2026-11-30');
    expect(plannedDay(null)).toBeNull();
    expect(plannedDay(new Date('nope'))).toBeNull();
  });

  it('running: ACTIVE with no start day or a start day today or earlier', () => {
    expect(isRunning({ status: 'ACTIVE', startDate: null, endDate: null }, TODAY)).toBe(true);
    expect(isRunning({ status: 'ACTIVE', startDate: day(TODAY), endDate: null }, TODAY)).toBe(true);
    expect(isRunning({ status: 'ACTIVE', startDate: day('2026-11-20'), endDate: null }, TODAY)).toBe(false);
    for (const status of ['ON_HOLD', 'COMPLETED', 'CANCELLED', 'ARCHIVED']) {
      expect(isRunning({ status, startDate: null, endDate: null }, TODAY)).toBe(false);
    }
  });

  it('end passed: the end day before today; the end day itself is still on time', () => {
    expect(endPassed({ endDate: day('2026-11-18') }, TODAY)).toBe(true);
    expect(endPassed({ endDate: day(TODAY) }, TODAY)).toBe(false);
    expect(endPassed({ endDate: null }, TODAY)).toBe(false);
  });

  it('behind: running with overdue work or a passed end day; not running is never behind', () => {
    const p = (endDate: string | null, status = 'ACTIVE') => ({ status, startDate: null, endDate: endDate ? day(endDate) : null });
    expect(isBehind(p(null), 1, TODAY)).toBe(true);
    expect(isBehind(p('2026-11-18'), 0, TODAY)).toBe(true);
    expect(isBehind(p('2026-11-19'), 0, TODAY)).toBe(false);
    expect(isBehind(p('2026-11-18', 'ON_HOLD'), 3, TODAY)).toBe(false);
  });

  it('overdue: open, and the timing rule says overdue with a due time', () => {
    const due = new Date('2026-11-18T00:00:00Z');
    expect(isOverdueOpen({ status: 'IN_PROGRESS' }, { isOverdue: true, dueAt: due })).toBe(true);
    expect(isOverdueOpen({ status: 'IN_PROGRESS' }, { isOverdue: true, dueAt: null })).toBe(false);
    expect(isOverdueOpen({ status: 'DONE' }, { isOverdue: true, dueAt: due })).toBe(false);
  });
});

function build(opts: { enabled?: boolean; managed?: string[]; projects?: any[]; people?: any[]; peopleInScope?: number } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ projects: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'DISABLED' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const where: Record<string, any[]> = {};
  const model = (name: string, rows: any[] = [], count = 0) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return rows;
    }),
    count: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return count;
    }),
    findUnique: jest.fn(async () => null),
  });
  const prisma = {
    project: model('project', opts.projects),
    ticket: model('ticket'),
    ticketTimeLog: model('ticketTimeLog'),
    user: model('user', opts.people, opts.peopleInScope ?? 1),
    appSetting: model('appSetting'),
    managerDeptAccess: { findMany: jest.fn(async () => (opts.managed ?? []).map((departmentId) => ({ departmentId }))) },
  };
  const timing = new TicketTimingService(prisma as any, tva);
  const access = new AccessPolicyService(prisma as any);
  const service = new ProjectsInsightsService(prisma as any, tva, scopes, availability, timing, access);
  const controller = new ProjectsInsightsController(service, availability);
  return { controller, service, scopes, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true, departmentId: 'd-9' };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false, departmentId: 'd-2' };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false, departmentId: 'd-3' };

/** The reader's part of a project where clause: the first AND item. */
const scopeOf = (w: any) => w.AND[0];
const TOP_BAR_D1 = { isSystemAccount: false, OR: [{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }] };

/**
 * The Active Projects selection (activeProjectsWhere), the one place 05 and
 * Business Overview (09) pick projects. Rule (owner, 23 Nov 2026): projects
 * with a member among the people the reader can see (the insights scope's
 * userFilter, so visibleUserIds for team leads and managers); a company
 * reader with nothing chosen sees every project, and with a department
 * (top bar or Department filter) and no person also that department's projects.
 */
describe('Active Projects selection (activeProjectsWhere)', () => {
  const select = async (user: any, filter: { departmentId?: string; personId?: string } = {}, managed: string[] = []) => {
    const { service, scopes, prisma } = build({ enabled: true, managed });
    const base = await scopes.resolve(user);
    const noDepartment = filter.departmentId === NO_DEPARTMENT_FILTER;
    const scope = scopes.narrow(base, { departmentId: noDepartment ? null : filter.departmentId, personId: filter.personId });
    return { where: await service.activeProjectsWhere(user, base, scope, noDepartment), prisma };
  };
  const membersOf = (user: Record<string, unknown>) => ({ members: { some: { user } } });

  it('team lead: projects with a member among the people they see (visibleUserIds); ACTIVE only', async () => {
    const { where } = await select(lead);
    expect(where).toEqual({ AND: [membersOf({ id: { in: ['e-1', 'e-2'] } }), { status: 'ACTIVE' }] });
  });

  it('manager: the people they see, not the departments they head (no department grant read)', async () => {
    const { where, prisma } = await select(manager, {}, ['d-4']);
    expect(scopeOf(where)).toEqual(membersOf({ id: { in: ['e-1', 'e-2'] } }));
    expect(prisma.managerDeptAccess.findMany).not.toHaveBeenCalled();
  });

  it('team reader with a Department filter: members among the people they see in that department', async () => {
    const { where } = await select(manager, { departmentId: 'd-7' });
    expect(where).toEqual({ AND: [membersOf({ id: { in: ['e-1', 'e-2'] }, departmentId: 'd-7' }), { status: 'ACTIVE' }] });
  });

  it('HR and admin: every project', async () => {
    for (const user of [hr, admin]) expect(scopeOf((await select(user)).where)).toEqual({});
  });

  it('admin with a top-bar department: projects with a member in the top-bar view, or in that department', async () => {
    const { where } = await select(deptAdmin);
    expect(scopeOf(where)).toEqual({ OR: [membersOf(TOP_BAR_D1), { AND: [{ departmentId: 'd-1' }] }] });
  });

  it('company reader with a Department filter: members in view from it, or projects in it', async () => {
    expect(scopeOf((await select(admin, { departmentId: 'd-7' })).where)).toEqual({
      OR: [membersOf({ isSystemAccount: false, departmentId: 'd-7' }), { AND: [{ departmentId: 'd-7' }] }],
    });
    expect(scopeOf((await select(deptAdmin, { departmentId: 'd-7' })).where)).toEqual({
      OR: [membersOf({ ...TOP_BAR_D1, departmentId: 'd-7' }), { AND: [{ departmentId: 'd-1' }, { departmentId: 'd-7' }] }],
    });
  });

  it(`"No department" only narrows: the reader's own projects, AND no department`, async () => {
    const none = (await select(deptAdmin, { departmentId: NO_DEPARTMENT_FILTER })).where!;
    expect(none).toEqual({ AND: [{ OR: [membersOf(TOP_BAR_D1), { AND: [{ departmentId: 'd-1' }] }] }, { status: 'ACTIVE' }, { departmentId: null }] });
    const team = (await select(lead, { departmentId: NO_DEPARTMENT_FILTER })).where!;
    expect(team).toEqual({ AND: [membersOf({ id: { in: ['e-1', 'e-2'] } }), { status: 'ACTIVE' }, { departmentId: null }] });
  });

  it('the Person filter: projects that person is a member of, or nothing (null) when outside the reader scope', async () => {
    const inside = await select(admin, { personId: 'p-1' });
    expect(scopeOf(inside.where)).toEqual(membersOf({ isSystemAccount: false, id: 'p-1' }));
    const topBar = await select(deptAdmin, { personId: 'p-1' });
    expect(scopeOf(topBar.where)).toEqual(membersOf({ ...TOP_BAR_D1, id: 'p-1' }));
    const team = await select(lead, { personId: 'e-2' });
    expect(scopeOf(team.where)).toEqual(membersOf({ id: { in: ['e-2'] } }));
    const { service, scopes, prisma } = build({ enabled: true, peopleInScope: 0 });
    const base = await scopes.resolve(admin);
    expect(await service.activeProjectsWhere(admin, base, scopes.narrow(base, { personId: 'p-9' }))).toBeNull();
    expect(prisma.user.count).toHaveBeenCalled();
  });
});

describe('projects dashboard: switch and reads', () => {
  it('answers 404 while the projects switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.dashboard(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });

  it('overdue tickets: only open tickets of running projects are read, never every ticket', async () => {
    const { controller, prisma, where } = build({ enabled: true, projects: [{ id: 'P1', status: 'ACTIVE', startDate: null, endDate: null, createdAt: NOW, department: null }] });
    await controller.dashboard(admin, {});
    expect(prisma.ticket.findMany).toHaveBeenCalledTimes(1);
    expect(where.ticket[0]).toMatchObject({ projectId: { in: ['P1'] }, status: { in: [...OPEN_STATUSES] } });
  });

  it('no running project: no ticket read at all', async () => {
    const { controller, prisma } = build({ enabled: true });
    await controller.dashboard(admin, {});
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
  });

  it('"No department" is offered when someone in scope has none, and narrows the hours to people with none', async () => {
    const people = [
      { id: 'p-1', name: 'Ada', department: { id: 'd-1', name: 'Alpha' } },
      { id: 'p-2', name: 'Bo', department: null },
    ];
    const { controller, where } = build({ enabled: true, people });
    const { data } = await controller.dashboard(deptAdmin, { departmentId: NO_DEPARTMENT_FILTER });
    expect(data!.filters.departmentId).toBe(NO_DEPARTMENT_FILTER);
    expect(data!.filters.departments).toEqual([{ id: 'd-1', name: 'Alpha' }, { id: NO_DEPARTMENT_FILTER, name: 'No department' }]);
    // Added on top of the reader's scope with AND: the top-bar clause is kept.
    const logs = where.ticketTimeLog[0];
    expect(logs.AND[0]).toEqual({ user: { isSystemAccount: false, OR: [{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }] } });
    expect(logs.AND).toContainEqual({ user: { departmentId: null } });
  });
});
