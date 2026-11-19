import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { ProjectsInsightsService } from '../../src/modules/platform/insights/projects/projects-insights.service';
import { ProjectsInsightsController } from '../../src/modules/platform/insights/projects/projects-insights.controller';
import {
  PROJECT_NUMBERS,
  countsForProgress,
  currentStage,
  endPassed,
  isBehind,
  isOverdueOpen,
  isRunning,
  isTicketDone,
  plannedDay,
  stagesDone,
} from '../../src/modules/platform/insights/projects/projects.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const TODAY = '2026-11-19';
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

const ticket = (over: Record<string, unknown> = {}) => ({
  status: 'OPEN',
  isBlocked: false,
  scheduledStartAt: null,
  actualCompletedAt: null,
  resolvedAt: null,
  closedAt: null,
  cancelledAt: null,
  ...over,
}) as any;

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

  it('ticket done and counted: dashboard 04 words', () => {
    const at = new Date('2026-11-17T04:30:00Z');
    const later = new Date('2026-11-18T04:30:00Z');
    expect(isTicketDone(ticket({ status: 'DONE' }))).toBe(true); // done, no time recorded
    expect(isTicketDone(ticket({ status: 'CLOSED', actualCompletedAt: at, cancelledAt: later, closedAt: at }))).toBe(true);
    expect(isTicketDone(ticket({ status: 'CLOSED', actualCompletedAt: at, cancelledAt: at, closedAt: at }))).toBe(false); // cancelled
    expect(['OPEN', 'IN_PROGRESS', 'REVIEW'].map((status) => countsForProgress(ticket({ status })))).toEqual([true, true, true]);
    expect(countsForProgress(ticket({ status: 'PENDING_APPROVAL' }))).toBe(false);
    expect(countsForProgress(ticket({ status: 'CLOSED' }))).toBe(false); // refused or cancelled
  });

  it('overdue: open, and the timing rule says overdue with a due time', () => {
    const due = new Date('2026-11-18T00:00:00Z');
    expect(isOverdueOpen({ status: 'IN_PROGRESS' }, { isOverdue: true, dueAt: due })).toBe(true);
    expect(isOverdueOpen({ status: 'IN_PROGRESS' }, { isOverdue: true, dueAt: null })).toBe(false);
    expect(isOverdueOpen({ status: 'DONE' }, { isOverdue: true, dueAt: due })).toBe(false);
  });

  it('stage now: the ACTIVE stage with the lowest order; finished and skipped steps are done', () => {
    const s = (id: string, order: number, status: string) => ({ id, name: id, order, status, endDate: null });
    const stages = [s('a', 1, 'COMPLETED'), s('b', 2, 'SKIPPED'), s('c', 4, 'ACTIVE'), s('d', 3, 'ACTIVE'), s('e', 5, 'PLANNED')];
    expect(currentStage(stages)?.id).toBe('d');
    expect(stagesDone(stages)).toBe(2);
    expect(currentStage([s('x', 1, 'PLANNED')])).toBeNull();
    expect(currentStage([])).toBeNull();
  });

  it('six numbers; no banned words or percent signs in their text', () => {
    expect(PROJECT_NUMBERS).toHaveLength(6);
    const text = JSON.stringify(PROJECT_NUMBERS);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b/i);
  });
});

function build(opts: { enabled?: boolean; managed?: string[] } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ projects: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'DISABLED' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const where: Record<string, any[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return [];
    }),
    count: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return 0;
    }),
    findUnique: jest.fn(async () => null),
  });
  const prisma = {
    project: model('project'),
    ticket: model('ticket'),
    appSetting: model('appSetting'),
    managerDeptAccess: { findMany: jest.fn(async () => (opts.managed ?? []).map((departmentId) => ({ departmentId }))) },
  };
  const timing = new TicketTimingService(prisma as any, tva);
  const access = new AccessPolicyService(prisma as any);
  const service = new ProjectsInsightsService(prisma as any, tva, scopes, availability, timing, access);
  const controller = new ProjectsInsightsController(service, availability);
  return { controller, service, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true, departmentId: 'd-9' };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false, departmentId: 'd-2' };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false, departmentId: 'd-3' };

/** The scope part of a project where clause: the first AND item. */
const scopeOf = (w: any) => w.AND[0];

describe('projects overview: switch, roles and scope', () => {
  it('answers 404 while the projects switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.overview(user)).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });

  it('an employee gets 403 when it is on', async () => {
    const { controller, prisma } = build({ enabled: true });
    await expect(controller.overview(employee)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });

  it('team lead: projects of their department plus projects they are in', async () => {
    const { controller, where } = build({ enabled: true });
    const result = await controller.overview(lead);
    expect(result.audience.kind).toBe('TEAM');
    for (const w of where.project) {
      expect(scopeOf(w)).toEqual({ OR: [{ members: { some: { userId: 'tl-1' } } }, { departmentId: { in: ['d-2'] } }] });
    }
  });

  it('manager: departments they head (and their own) plus projects they are in', async () => {
    const { controller, where } = build({ enabled: true, managed: ['d-4'] });
    await controller.overview(manager);
    for (const w of where.project) {
      expect(scopeOf(w)).toEqual({ OR: [{ members: { some: { userId: 'm-1' } } }, { departmentId: { in: ['d-4', 'd-3'] } }] });
    }
  });

  it('HR and admin: every project', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user);
      expect(result.audience.kind).toBe('COMPANY');
      for (const w of where.project) expect(scopeOf(w)).toEqual({});
    }
  });

  it('admin with a top-bar department: its projects plus projects they are in', async () => {
    const { controller, where } = build({ enabled: true });
    const result = await controller.overview(deptAdmin);
    expect(result.audience.departmentId).toBe('d-1');
    for (const w of where.project) expect(scopeOf(w)).toEqual({ OR: [{ members: { some: { userId: 'a-2' } } }, { departmentId: 'd-1' }] });
  });

  it('with nothing stored: counts are 0, finished this year is "—", data is sent whatever attendance processing is', async () => {
    const { controller, prisma } = build({ enabled: true });
    const result = await controller.overview(admin);
    expect(result.processing.mode).toBe('DISABLED');
    const data = result.data!;
    expect(data.numbers).toEqual({ running: 0, onTrack: 0, behind: 0, endThisMonth: 0, openTickets: 0, finishedThisYear: null });
    expect(data.finishedThisYearReason).toMatch(/does not record/);
    expect(data.month).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(data.dueSoon).toEqual({ until: '2026-12-18', weekTo: '2026-11-22', nextWeekTo: '2026-11-29', rows: [] });
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
  });
});
