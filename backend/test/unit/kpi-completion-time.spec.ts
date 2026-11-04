import { TicketStatus } from '@prisma/client';
import { completedWithinWhere, newestCompleted, ticketCompletedAt } from '../../src/common/constants/ticket-outcomes';

// P1-2. One completion time for every KPI (docs/product/KPI_CONTRACT_TICKET_OUTCOMES.md).
// Analytics used actualCompletedAt first (client-settable), team insights and
// home used closedAt, recognition used resolvedAt (rewritten on later saves).

const at = (iso: string) => new Date(iso);
const h = (changedAt: string, newValue: string) => ({ field: 'status', newValue, changedAt: at(changedAt) });

describe('ticketCompletedAt', () => {
  it('only a DONE ticket has a completion time; CLOSED (cancelled) and open tickets never do', () => {
    const stamps = { closedAt: at('2026-11-01T10:00:00Z'), resolvedAt: at('2026-11-01T10:00:00Z'), actualCompletedAt: at('2026-11-01T10:00:00Z') };
    expect(ticketCompletedAt({ status: 'DONE', ...stamps })).toEqual(at('2026-11-01T10:00:00Z'));
    for (const status of ['CLOSED', 'OPEN', 'IN_PROGRESS', 'REVIEW', 'PENDING_APPROVAL']) {
      expect(ticketCompletedAt({ status, ...stamps })).toBeNull();
    }
  });

  it('prefers closedAt, then resolvedAt, then actualCompletedAt', () => {
    // A re-save of a DONE ticket rewrites resolvedAt; a client may set actualCompletedAt.
    expect(ticketCompletedAt({ status: 'DONE', closedAt: at('2026-11-01T10:00:00Z'), resolvedAt: at('2026-11-03T09:00:00Z'), actualCompletedAt: at('2026-10-20T00:00:00Z') }))
      .toEqual(at('2026-11-01T10:00:00Z'));
    expect(ticketCompletedAt({ status: 'DONE', closedAt: null, resolvedAt: at('2026-11-03T09:00:00Z'), actualCompletedAt: at('2026-10-20T00:00:00Z') }))
      .toEqual(at('2026-11-03T09:00:00Z'));
    expect(ticketCompletedAt({ status: 'DONE', closedAt: null, resolvedAt: null, actualCompletedAt: at('2026-10-20T00:00:00Z') }))
      .toEqual(at('2026-10-20T00:00:00Z'));
  });

  it('without stamps, uses the LATEST change to DONE (after a reopen), never a change to CLOSED', () => {
    const history = [h('2026-10-01T09:00:00Z', 'DONE'), h('2026-10-02T09:00:00Z', 'IN_PROGRESS'), h('2026-10-05T09:00:00Z', 'DONE'), h('2026-10-06T09:00:00Z', 'CLOSED')];
    expect(ticketCompletedAt({ status: 'DONE', history: history.slice(0, 3) })).toEqual(at('2026-10-05T09:00:00Z'));
    expect(ticketCompletedAt({ status: 'CLOSED', history })).toBeNull();
  });

  it('keeps an unknown completion time unknown', () => {
    expect(ticketCompletedAt({ status: 'DONE' })).toBeNull();
    expect(ticketCompletedAt({ status: 'DONE', history: [h('2026-10-01T09:00:00Z', 'REVIEW')] })).toBeNull();
  });

  it('DONE then CLOSED is cancelled: the earlier completion stamps no longer count', () => {
    expect(ticketCompletedAt({ status: 'CLOSED', closedAt: at('2026-11-01T10:00:00Z'), actualCompletedAt: at('2026-11-01T10:00:00Z') })).toBeNull();
  });
});

describe('completedWithinWhere agrees with ticketCompletedAt', () => {
  // A stand-in for how PostgreSQL evaluates the filter, so the filter and the
  // per-ticket resolver are compared on the same tickets.
  const matches = (t: any, where: any): boolean => {
    if (t.status !== where.status) return false;
    return where.OR.some((clause: any) => Object.entries(clause).every(([field, cond]: [string, any]) => {
      const v = t[field] ?? null;
      if (cond === null) return v === null;
      if (v === null) return false;
      return v >= cond.gte && (cond.lt === undefined || v < cond.lt);
    }));
  };
  // IST week of Mon 2026-11-02: 2026-11-01T18:30Z to 2026-11-08T18:30Z.
  const start = at('2026-11-01T18:30:00Z');
  const end = at('2026-11-08T18:30:00Z');
  const tickets = [
    { id: 'starts-inclusive', status: 'DONE', closedAt: start },
    { id: 'end-exclusive', status: 'DONE', closedAt: end },
    { id: 'just-before', status: 'DONE', closedAt: at('2026-11-01T18:29:59Z') },
    { id: 'resolved-only', status: 'DONE', closedAt: null, resolvedAt: at('2026-11-03T10:00:00Z') },
    { id: 'closedAt-wins', status: 'DONE', closedAt: at('2026-10-01T10:00:00Z'), resolvedAt: at('2026-11-03T10:00:00Z') },
    { id: 'actual-only', status: 'DONE', closedAt: null, resolvedAt: null, actualCompletedAt: at('2026-11-07T23:00:00Z') },
    { id: 'cancelled', status: 'CLOSED', closedAt: at('2026-11-03T10:00:00Z') },
    { id: 'no-stamps', status: 'DONE' },
  ];

  it('selects exactly the tickets whose completion time is in [start, end)', () => {
    const where = completedWithinWhere(start, end);
    const byFilter = tickets.filter((t) => matches(t, where)).map((t) => t.id);
    const byResolver = tickets.filter((t) => { const c = ticketCompletedAt(t as any); return !!c && c >= start && c < end; }).map((t) => t.id);
    expect(byFilter).toEqual(byResolver);
    expect(byFilter).toEqual(['starts-inclusive', 'resolved-only', 'actual-only']);
  });

  it('an open-ended filter (since) has no upper bound', () => {
    const where = completedWithinWhere(start);
    expect(where.status).toBe(TicketStatus.DONE);
    expect(tickets.filter((t) => matches(t, where)).map((t) => t.id)).toContain('end-exclusive');
  });
});

describe('newestCompleted', () => {
  it('orders by completion time, drops tickets without one, and keeps the time for display', () => {
    const out = newestCompleted([
      { id: 'a', status: 'DONE', closedAt: at('2026-11-01T10:00:00Z'), resolvedAt: at('2026-11-04T10:00:00Z') },
      { id: 'b', status: 'DONE', closedAt: at('2026-11-03T10:00:00Z') },
      { id: 'c', status: 'DONE' },
      { id: 'd', status: 'CLOSED', closedAt: at('2026-11-04T11:00:00Z') },
    ], 5);
    expect(out.map((t) => [t.id, t.completedAt.toISOString()])).toEqual([
      ['b', '2026-11-03T10:00:00.000Z'],
      ['a', '2026-11-01T10:00:00.000Z'],
    ]);
  });
});
