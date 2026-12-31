import { boxOf, planningSince, PlanningInput, WorkTicket } from '../../src/modules/operations/tickets/my-work/my-work.rules';

// Wednesday 30 Dec 2026, 12:00 IST. Two working days on: Friday 1 Jan.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const URGENT_UNTIL = '2027-01-01';
const t = (over: Partial<WorkTicket> = {}): WorkTicket => ({
  status: 'OPEN', dueDate: new Date('2027-01-20T13:00:00.000Z'), isBlocked: false, lastActivityAt: NOW, priority: 'MEDIUM', reworkCount: 0, hasClient: false, ...over,
});
const soon = { dueDate: new Date('2027-01-01T13:00:00.000Z') };

describe('boxOf: urgent and important decide the box', () => {
  it('important and due within two working days: Do now', () => {
    expect(boxOf(t({ priority: 'HIGH', ...soon }), NOW, URGENT_UNTIL)).toBe('DO_NOW');
  });
  it('important, with time left: Plan it', () => {
    expect(boxOf(t({ priority: 'URGENT' }), NOW, URGENT_UNTIL)).toBe('PLAN');
    expect(boxOf(t({ priority: 'HIGH', dueDate: new Date('2027-01-02T13:00:00.000Z') }), NOW, URGENT_UNTIL)).toBe('PLAN');
  });
  it('soon but not important: Hand over', () => expect(boxOf(t(soon), NOW, URGENT_UNTIL)).toBe('HAND_OVER'));
  it('neither: Drop', () => expect(boxOf(t({ priority: 'LOW' }), NOW, URGENT_UNTIL)).toBe('DROP'));
  it('late counts as urgent, stale and blocked included', () => {
    const past = { dueDate: new Date('2026-11-01T13:00:00.000Z') };
    expect(boxOf(t(past), NOW, URGENT_UNTIL)).toBe('HAND_OVER');
    expect(boxOf(t({ ...past, priority: 'HIGH', isBlocked: true, lastActivityAt: new Date('2026-10-01T00:00:00.000Z') }), NOW, URGENT_UNTIL)).toBe('DO_NOW');
  });
  it('sent back makes it important', () => expect(boxOf(t({ reworkCount: 1 }), NOW, URGENT_UNTIL)).toBe('PLAN'));
  it('no due date is never urgent', () => {
    expect(boxOf(t({ dueDate: null, priority: 'HIGH' }), NOW, URGENT_UNTIL)).toBe('PLAN');
    expect(boxOf(t({ dueDate: null }), NOW, URGENT_UNTIL)).toBe('DROP');
  });
  it('waiting for a review or an approval is on others, not in a box', () => {
    expect(boxOf(t({ status: 'REVIEW', priority: 'HIGH' }), NOW, URGENT_UNTIL)).toBe('WAITING');
    expect(boxOf(t({ status: 'PENDING_APPROVAL' }), NOW, URGENT_UNTIL)).toBe('WAITING');
  });
});

describe('planningSince: when the 14 days start', () => {
  const at = (d: string) => new Date(`${d}T06:00:00.000Z`);
  const p = (over: Partial<PlanningInput> = {}): PlanningInput => ({ createdAt: at('2026-12-01'), history: [], reviewCycles: [], ...over });
  it('is the creation date when nothing else happened', () => expect(planningSince(p())).toEqual(at('2026-12-01')));
  it('restarts when the priority is raised, not when it is lowered', () => {
    expect(planningSince(p({ history: [{ field: 'priority', oldValue: 'LOW', newValue: 'HIGH', changedAt: at('2026-12-10') }] }))).toEqual(at('2026-12-10'));
    expect(planningSince(p({ history: [{ field: 'priority', oldValue: 'URGENT', newValue: 'HIGH', changedAt: at('2026-12-10') }] }))).toEqual(at('2026-12-01'));
  });
  it('restarts when the date changes and when the work is sent back', () => {
    expect(planningSince(p({ history: [{ field: 'dueDate', oldValue: null, newValue: 'x', changedAt: at('2026-12-12') }] }))).toEqual(at('2026-12-12'));
    expect(planningSince(p({ reviewCycles: [{ decision: 'REWORK', reviewEndedAt: at('2026-12-15') }, { decision: 'WITHDRAWN', reviewEndedAt: at('2026-12-20') }] }))).toEqual(at('2026-12-15'));
  });
  it('ignores other edits', () => {
    expect(planningSince(p({ history: [{ field: 'title', oldValue: 'a', newValue: 'b', changedAt: at('2026-12-20') }] }))).toEqual(at('2026-12-01'));
  });
});
