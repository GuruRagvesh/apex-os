import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { projectHealth } from '../../src/modules/operations/projects/projects.service';
import { ticketOverduePhase, TeamInsightsService } from '../../src/modules/platform/dashboard/team-insights.service';

// P1-3. Overdue means what TicketTimingService says (blocked = paused), and
// project health is decided on the server instead of in two screens.

const NOW = new Date('2026-11-04T06:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const SLA = { execution: { MEDIUM: 24 }, review: { MEDIUM: 24 } } as any;
const timing = new TicketTimingService({} as any, { now: () => NOW } as any);
const isOverdue = (t: any) => timing.getTimingState(t, SLA, NOW).isOverdue;

const ticket = (over: any = {}) => ({
  id: 't', status: 'IN_PROGRESS', priority: 'MEDIUM', isBlocked: false, blockedAt: null,
  executionDueAt: hoursAgo(5), reviewDueAt: null, dueDate: null, cancelledAt: null,
  actualStartAt: hoursAgo(30), createdAt: hoursAgo(40), updatedAt: hoursAgo(1), history: [],
  ...over,
});

describe('project health (server)', () => {
  it('an overdue ticket puts the project at risk', () => {
    expect(projectHealth([ticket(), ticket({ status: 'DONE' })], isOverdue)).toEqual({ label: 'AT_RISK', overdue: 1, inReview: 0 });
  });

  it('a blocked ticket past its due date is paused, not overdue', () => {
    const blocked = ticket({ isBlocked: true, blockedAt: hoursAgo(10) });
    expect(projectHealth([blocked], isOverdue)).toEqual({ label: 'HEALTHY', overdue: 0, inReview: 0 });
  });

  it('then review, no work, completed and healthy, in that order', () => {
    expect(projectHealth([ticket({ status: 'REVIEW', reviewDueAt: hoursAgo(-5) })], isOverdue).label).toBe('NEEDS_REVIEW');
    expect(projectHealth([], isOverdue).label).toBe('NO_WORK');
    expect(projectHealth([ticket({ status: 'CLOSED', cancelledAt: hoursAgo(2) })], isOverdue).label).toBe('NO_WORK');
    expect(projectHealth([ticket({ status: 'DONE' }), ticket({ status: 'CLOSED', cancelledAt: hoursAgo(2) })], isOverdue).label).toBe('COMPLETED');
    expect(projectHealth([ticket({ executionDueAt: hoursAgo(-5) })], isOverdue).label).toBe('HEALTHY');
  });

  it('cancelled and done tickets are never overdue', () => {
    expect(projectHealth([ticket({ status: 'CLOSED', cancelledAt: hoursAgo(2) }), ticket({ status: 'DONE' })], isOverdue).overdue).toBe(0);
  });
});

describe('team insights overdue', () => {
  it('in the current period, asks TicketTimingService (blocked tickets paused)', () => {
    const service = new TeamInsightsService({} as any, {} as any, timing, { now: () => NOW } as any);
    const phase = (t: any) => (service as any).overduePhase(t, NOW, NOW, SLA);
    expect(phase(ticket())).toBe('EXECUTION');
    expect(phase(ticket({ isBlocked: true, blockedAt: hoursAgo(10) }))).toBeNull();
    expect(phase(ticket({ status: 'REVIEW', submittedAt: hoursAgo(30), reviewDueAt: hoursAgo(6) }))).toBe('REVIEW');
  });

  it('counts a ticket as completed in the period only when it is DONE, never CLOSED (cancelled)', async () => {
    const closedAt = hoursAgo(3);
    const prisma: any = {
      ticket: { findMany: jest.fn(async () => [
        ticket({ id: 'done', status: 'DONE', closedAt, assignedToId: 'u1', assignees: [] }),
        ticket({ id: 'cancelled', status: 'CLOSED', closedAt, cancelledAt: closedAt, assignedToId: 'u1', assignees: [] }),
      ]) },
      reviewCycleLog: { findMany: jest.fn(async () => []) },
    };
    const service = new TeamInsightsService(prisma, {} as any, timing, { now: () => NOW } as any);
    jest.spyOn(timing, 'getSlaConfig').mockResolvedValue(SLA);
    const range = { start: hoursAgo(24), end: new Date(NOW.getTime() + 3_600_000) };

    const metrics = await (service as any).ticketMetrics(['u1'], range);

    expect(metrics.completed).toBe(1);
  });

  it('for a past period, reconstructs from history and treats a block already in place as paused', () => {
    const asOf = hoursAgo(2);
    expect(ticketOverduePhase(ticket(), asOf)).toBe('EXECUTION');
    expect(ticketOverduePhase(ticket({ isBlocked: true, blockedAt: hoursAgo(10) }), asOf)).toBeNull();
    // Blocked only after asOf: it was still running then, so it was overdue then.
    expect(ticketOverduePhase(ticket({ isBlocked: true, blockedAt: hoursAgo(1) }), asOf)).toBe('EXECUTION');
  });
});
