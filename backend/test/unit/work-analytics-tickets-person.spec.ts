/**
 * Owner, 15 Dec: Team "Open work" opens Tickets for that one person.
 * personId only narrows: it is added inside the viewer's scope filter, and
 * tickets nobody owns drop out (they belong to no person). Synthetic ids only.
 */
import { BadRequestException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';

const SCOPE_WHERE = { id: { in: ['a', 'b'] } };
const TEAM = { kind: 'TEAM' as const, viewerId: 'u-manager', userIds: ['a', 'b'] };
const COMPANY = { kind: 'COMPANY' as const, viewerId: 'u-admin', departmentId: null };

function service() {
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockReturnValue(new Date('2026-11-20T06:00:00.000Z'));
  const none = jest.fn(async (_args?: unknown) => [] as unknown[]);
  // Reads only: any write would throw.
  const prisma = {
    user: { findMany: jest.fn(async (_args?: unknown) => [{ id: 'a', name: 'Asha M.', department: { id: 'd1', name: 'Dept A' }, role: null }]) },
    ticket: { findMany: jest.fn(async (_args?: unknown) => [] as unknown[]), findFirst: jest.fn(async () => null) },
    ticketHistory: { findMany: none, groupBy: none },
    ticketTimeLog: { findMany: none, groupBy: none },
    reviewCycleLog: { findMany: none },
  };
  const timing = { getSlaConfig: jest.fn(async () => ({})), getTimingState: jest.fn(() => ({ isOverdue: false, dueAt: null })) };
  const access = { userWhere: jest.fn(() => SCOPE_WHERE) };
  return { svc: new TicketsAnalyticsService(prisma as any, tva, timing as any, access as any), prisma };
}

describe('Tickets: one person (Team "Open work")', () => {
  it('adds the person inside the scope filter, never instead of it', async () => {
    const { svc, prisma } = service();
    const res = await svc.view(TEAM, 'people', { personId: 'a' });
    expect(res.filters.personId).toBe('a');
    const peopleWhere = prisma.user.findMany.mock.calls.map((c) => JSON.stringify(c[0])).find((w) => w.includes('"id":"a"'))!;
    expect(peopleWhere).toContain(JSON.stringify(SCOPE_WHERE));
    expect(peopleWhere).toContain('{"id":"a"}');
  });

  it('company view with a person: tickets nobody owns are not added', async () => {
    const { svc, prisma } = service();
    await svc.view(COMPANY, 'people', { personId: 'a' });
    const ticketWhere = JSON.stringify(prisma.ticket.findMany.mock.calls.at(-1)![0]);
    expect(ticketWhere).not.toContain('"assignedToId":null');
    await svc.view(COMPANY, 'people', {});
    expect(JSON.stringify(prisma.ticket.findMany.mock.calls.at(-1)![0])).toContain('"assignedToId":null');
  });

  it('anything but a user id is 400', async () => {
    const { svc } = service();
    await expect(svc.view(TEAM, 'people', { personId: 'a"} OR 1=1' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
