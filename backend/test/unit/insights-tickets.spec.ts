import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { TicketsInsightsService } from '../../src/modules/platform/insights/tickets/tickets-insights.service';
import { TicketsInsightsController } from '../../src/modules/platform/insights/tickets/tickets-insights.controller';
import {
  STEP_LABELS,
  TICKET_NUMBERS,
  finishedAt,
  isDueToday,
  isOpen,
  stepOf,
} from '../../src/modules/platform/insights/tickets/tickets.definitions';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST

const row = (over: Record<string, unknown> = {}) => ({
  status: 'OPEN',
  isBlocked: false,
  scheduledStartAt: null,
  actualCompletedAt: null,
  resolvedAt: null,
  closedAt: null,
  cancelledAt: null,
  ...over,
}) as any;

describe('ticket rules', () => {
  it('open = OPEN, IN_PROGRESS, REVIEW; waiting for creation approval, done and closed are not open', () => {
    expect(['OPEN', 'IN_PROGRESS', 'REVIEW'].map((status) => isOpen({ status }))).toEqual([true, true, true]);
    expect(['PENDING_APPROVAL', 'DONE', 'CLOSED'].map((status) => isOpen({ status }))).toEqual([false, false, false]);
  });

  it('finished: DONE at the first of completed, resolved and closed', () => {
    const t1 = ist('2026-11-17', '10:00');
    const t2 = ist('2026-11-18', '10:00');
    expect(finishedAt(row({ status: 'DONE', actualCompletedAt: t2, resolvedAt: t2, closedAt: t1 }))).toEqual(t1);
    expect(finishedAt(row({ status: 'DONE', resolvedAt: t2 }))).toEqual(t2);
    // DONE with no time at all: finished, but cannot be placed on a day.
    expect(finishedAt(row({ status: 'DONE' }))).toBeNull();
    // Open work is never finished, whatever stamps it carries.
    expect(finishedAt(row({ status: 'IN_PROGRESS', actualCompletedAt: t1 }))).toBeNull();
  });

  it('closed: finished only when completed before it was closed; cancelled and refused tickets are not', () => {
    const done = ist('2026-11-17', '10:00');
    const closed = ist('2026-11-18', '10:00');
    // DONE then CLOSED: DONE stamps completed/closed/resolved; CLOSED stamps cancelled and moves resolved.
    expect(finishedAt(row({ status: 'CLOSED', actualCompletedAt: done, closedAt: done, resolvedAt: closed, cancelledAt: closed }))).toEqual(done);
    // Closed straight from open work: every stamp is the same instant -> cancelled.
    expect(finishedAt(row({ status: 'CLOSED', actualCompletedAt: closed, closedAt: closed, resolvedAt: closed, cancelledAt: closed }))).toBeNull();
    // Creation approval refused: CLOSED with no stamps.
    expect(finishedAt(row({ status: 'CLOSED' }))).toBeNull();
    // No cancelled stamp: cannot tell, not counted.
    expect(finishedAt(row({ status: 'CLOSED', actualCompletedAt: done }))).toBeNull();
  });

  it('steps: review first, then blocked, then sent back, in progress, not started', () => {
    expect(stepOf(row({ status: 'REVIEW', isBlocked: true }), false)).toBe('WAITING_FOR_REVIEW');
    expect(stepOf(row({ status: 'IN_PROGRESS', isBlocked: true }), true)).toBe('BLOCKED');
    expect(stepOf(row({ status: 'OPEN', isBlocked: true }), false)).toBe('BLOCKED');
    expect(stepOf(row({ status: 'IN_PROGRESS' }), true)).toBe('SENT_BACK');
    expect(stepOf(row({ status: 'IN_PROGRESS' }), false)).toBe('IN_PROGRESS');
    expect(stepOf(row({ status: 'OPEN' }), false)).toBe('NOT_STARTED');
    expect(stepOf(row({ status: 'DONE' }), false)).toBeNull();
  });

  it('due today: due later today, not late, not blocked, not a start time still ahead', () => {
    const end = ist('2026-11-20');
    const timing = (dueAt: Date | null, isOverdue = false) => ({ dueAt, isOverdue, overdueMs: 0 });
    expect(isDueToday(row({ status: 'IN_PROGRESS' }), timing(ist('2026-11-19', '18:00')), NOW, end)).toBe(true);
    expect(isDueToday(row({ status: 'IN_PROGRESS' }), timing(ist('2026-11-20', '00:00')), NOW, end)).toBe(false);
    expect(isDueToday(row({ status: 'IN_PROGRESS' }), timing(ist('2026-11-19', '09:00'), true), NOW, end)).toBe(false);
    expect(isDueToday(row({ status: 'IN_PROGRESS', isBlocked: true }), timing(ist('2026-11-19', '18:00')), NOW, end)).toBe(false);
    expect(isDueToday(row({ status: 'OPEN', scheduledStartAt: ist('2026-11-19', '15:00') }), timing(ist('2026-11-19', '15:00')), NOW, end)).toBe(false);
    expect(isDueToday(row({ status: 'REVIEW' }), timing(ist('2026-11-19', '23:59')), NOW, end)).toBe(true);
    expect(isDueToday(row({ status: 'IN_PROGRESS' }), timing(null), NOW, end)).toBe(false);
  });

  it('six numbers; no banned words or percent signs in their text or the step names', () => {
    expect(TICKET_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([TICKET_NUMBERS, STEP_LABELS]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b/i);
  });
});

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ tickets: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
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
    findUnique: jest.fn(async () => null),
  });
  const prisma = {
    ticket: model('ticket'),
    reviewCycleLog: model('reviewCycleLog'),
    ticketTimeLog: model('ticketTimeLog'),
    taskType: model('taskType'),
    user: model('user'),
    appSetting: model('appSetting'),
  };
  const timing = new TicketTimingService(prisma as any, tva);
  const service = new TicketsInsightsService(prisma as any, tva, scopes, availability, timing);
  const controller = new TicketsInsightsController(service, availability);
  return { controller, service, scopes, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

/** The scope part of a ticket where clause: the first AND item, or the where itself. */
const scopeOf = (w: any) => (w?.AND ? w.AND[0] : w);

describe('tickets overview: switch, roles and scope', () => {
  it('answers 404 while the tickets switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
  });

  it('an employee gets 403 when it is on; there is no employee tickets page', async () => {
    const { controller, prisma } = build({ enabled: true });
    await expect(controller.overview(employee, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.ticket.findMany).not.toHaveBeenCalled();
  });

  it('team lead and manager: only tickets their people own; nobody-owned tickets are not theirs', async () => {
    for (const user of [lead, manager]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience.kind).toBe('TEAM');
      for (const w of where.ticket) expect(scopeOf(w)).toEqual({ assignedTo: { id: { in: ['e-1', 'e-2'] } } });
      for (const w of where.reviewCycleLog.filter((x) => x.ticket)) expect(w.ticket).toEqual({ assignedTo: { id: { in: ['e-1', 'e-2'] } } });
      for (const w of where.user) expect(w.id).toEqual({ in: ['e-1', 'e-2'] });
      expect(result.data!.unassignedOpen).toBeNull();
    }
  });

  it('HR and admin: tickets owned by any non-system person, plus tickets nobody owns', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience.kind).toBe('COMPANY');
      for (const w of where.ticket) expect(scopeOf(w)).toEqual({ OR: [{ assignedTo: { isSystemAccount: false } }, { assignedToId: null }] });
      expect(where.user[0]).toEqual({ isSystemAccount: false, isActive: true });
      expect(result.data!.unassignedOpen).toBe(0);
    }
  });

  it('admin with a top-bar department: that department\'s people and its nobody-owned tickets', async () => {
    const { controller, where } = build({ enabled: true });
    await controller.overview(deptAdmin, {});
    const scope = scopeOf(where.ticket[0]);
    expect(scope.OR[1]).toEqual({ assignedToId: null, departmentId: 'd-1' });
    expect(scope.OR[0].assignedTo.isSystemAccount).toBe(false);
    expect(scope.OR[0].assignedTo.OR).toEqual(expect.arrayContaining([{ departmentId: 'd-1' }]));
  });

  it('refuses a future date; an earlier day keeps the week numbers and leaves what is open now as "—"', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.overview(admin, { date: '2026-11-20' })).rejects.toThrow('future');
    const { data } = await controller.overview(admin, { date: '2026-11-04' });
    expect(data!.isToday).toBe(false);
    expect(data!.numbers).toEqual({ open: null, dueToday: null, overdue: null, finishedThisWeek: 0, waitingForReview: null, sentBackThisWeek: 0 });
    expect(data!.steps).toBeNull();
    expect(data!.overdue).toBeNull();
    expect(data!.departments).toBeNull();
    expect(data!.week).toEqual({ from: '2026-11-02', to: '2026-11-08' });
  });

  it('with nothing stored: counts are 0, 14 flow days and 8 weeks, ending this week', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.overview(admin, {});
    expect(data!.numbers).toEqual({ open: 0, dueToday: 0, overdue: 0, finishedThisWeek: 0, waitingForReview: 0, sentBackThisWeek: 0 });
    expect(data!.flow).toHaveLength(14);
    expect(data!.flow[0].date).toBe('2026-11-06');
    expect(data!.flow[13].date).toBe('2026-11-19');
    expect(data!.sentBackByWeek).toHaveLength(8);
    expect(data!.sentBackByWeek[7]).toEqual({ from: '2026-11-16', to: '2026-11-22', count: 0 });
    expect(data!.sentBackByWeek[0].from).toBe('2026-09-28');
    expect(data!.plan).toEqual({ from: '2026-09-28', to: '2026-11-22', rows: [], withoutPlan: 0, unmeasured: 0 });
  });
});
