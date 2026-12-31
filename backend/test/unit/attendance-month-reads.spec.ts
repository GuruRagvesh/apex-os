import { monthReads, readingThrough } from '../../src/modules/platform/attendance/evaluation/month-reads';

const at = (d: string) => new Date(`${d}T00:00:00.000Z`);

function client() {
  const table = (rows: any[]) => ({
    findMany: jest.fn().mockResolvedValue(rows),
    findFirst: jest.fn().mockResolvedValue('from database'),
    findUnique: jest.fn().mockResolvedValue('from database'),
    update: jest.fn().mockResolvedValue('written'),
  });
  return {
    workSession: table([{ id: 's1', userId: 'u1', date: at('2026-12-01') }, { id: 's2', userId: 'u1', date: at('2026-12-02') }]),
    shiftPolicy: table([
      { id: 'new', status: 'ACTIVE', effectiveFrom: at('2026-12-10'), effectiveTo: null },
      { id: 'old', status: 'SUPERSEDED', effectiveFrom: at('2026-01-01'), effectiveTo: at('2026-12-09') },
    ]),
    unreportedAbsenceDecision: table([{ userId: 'u1', businessDate: at('2026-12-03'), outcome: 'APPLIED' }]),
    user: table([]),
    ticket: table([]),
  };
}
const reads = (c: any) => monthReads(c, 'u1', '2026-12-01', '2026-12-31') as any;
const shiftOn = (d: string) => ({
  where: { status: { in: ['ACTIVE', 'SUPERSEDED'] }, effectiveFrom: { lte: at(d) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: at(d) } }] },
  orderBy: [{ effectiveFrom: 'desc' }],
  select: { id: true },
});

describe('attendance month reads', () => {
  it('answers every day of the month from one read', async () => {
    const c = client();
    const r = reads(c);
    const [a, b] = await Promise.all(['2026-12-01', '2026-12-02'].map((d) => r.workSession.findMany({ where: { userId: 'u1', date: at(d) } })));
    expect([a[0].id, b[0].id]).toEqual(['s1', 's2']);
    expect(await r.workSession.findMany({ where: { userId: 'u1', date: at('2026-12-05') } })).toEqual([]);
    expect(c.workSession.findMany).toHaveBeenCalledTimes(1);
  });

  it('gives each day the version in force on that day, with only the asked fields', async () => {
    const r = reads(client());
    expect(await r.shiftPolicy.findFirst(shiftOn('2026-12-09'))).toEqual({ id: 'old' });
    expect(await r.shiftPolicy.findFirst(shiftOn('2026-12-10'))).toEqual({ id: 'new' });
    expect(await r.shiftPolicy.findFirst(shiftOn('2025-06-01'))).toBeNull();
  });

  it('reads a two-part key as its parts', async () => {
    const find = (d: string) => reads(client()).unreportedAbsenceDecision.findUnique({
      where: { userId_businessDate: { userId: 'u1', businessDate: at(d) } }, select: { outcome: true },
    });
    expect(await find('2026-12-03')).toEqual({ outcome: 'APPLIED' });
    expect(await find('2026-12-04')).toBeNull();
  });

  it('asks the database for another person, a day outside the range, and any filter it does not know', async () => {
    const c = client();
    const r = reads(c);
    for (const where of [
      { userId: 'u2', date: at('2026-12-01') },
      { userId: 'u1', date: at('2027-01-01') },
      { userId: 'u1', date: at('2026-12-01'), id: { contains: 's' } },
    ]) expect(await r.workSession.findFirst({ where })).toBe('from database');
  });

  it('repeats no single-row lookup, and leaves writes and other tables alone', async () => {
    const c = client();
    const r = reads(c);
    await r.user.findUnique({ where: { id: 'u1' } });
    await r.user.findUnique({ where: { id: 'u1' } });
    expect(c.user.findUnique).toHaveBeenCalledTimes(1);
    expect(await r.workSession.update({})).toBe('written');
    expect(r.ticket).toBe(c.ticket);
  });

  it('swaps what a service reads through without touching the service', () => {
    const service = { prisma: 'live', read() { return this.prisma; } };
    expect(readingThrough(service, { prisma: 'month' }).read()).toBe('month');
    expect(service.read()).toBe('live');
  });
});
