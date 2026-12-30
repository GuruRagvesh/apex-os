/**
 * My work against real PostgreSQL: only the caller's own tickets, in the right
 * box; planning a date, with the history it leaves; dropping under today's
 * cancel rules; and the one company figure.
 *
 * Refuses to run unless DATABASE_URL is the dedicated loopback integration
 * database (see db-guard.ts).
 */
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { ActiveWorkdayPolicyService } from '../../src/common/services/active-workday-policy.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { TicketLedgerService } from '../../src/modules/operations/tickets/ticket-ledger.service';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { MyWorkService } from '../../src/modules/operations/tickets/my-work/my-work.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const D1 = 'd-t23-one';
const D2 = 'd-t23-two';
const DT = 'd-t23-testing';
const ADM = 'u-t23-admin';
const TL = 'u-t23-lead';
const E = 'u-t23-employee';
const E2 = 'u-t23-employee-2';
const QA = 'u-t23-tester';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [TL]: 'TEAM_LEAD', [E]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [QA]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string> = { [ADM]: D2, [TL]: D1, [E]: D1, [E2]: D2, [QA]: DT };
const actor = (id: string, extra: object = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], ...extra });

// Wednesday 30 Dec 2026, 12:00 IST. No calendar is assigned, so Mon-Fri and the 1st, 3rd and 5th Saturdays work.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const day = (d: string) => new Date(`${d}T13:00:00.000Z`);
const FAR = day('2027-01-20');

describe('T23 My work (PostgreSQL)', () => {
  let prisma: PrismaService;
  let work: MyWorkService;

  const ticket = (id: string, data: Record<string, unknown> = {}) => prisma.ticket.create({
    data: {
      id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, category: 'IT', type: 'TASK', priority: 'MEDIUM', status: 'OPEN',
      departmentId: D1, assignedToId: E, createdById: TL, createdAt: day('2026-12-20'), dueDate: FAR, ...data,
    } as any,
  });
  const ids = (list: Array<{ id: string }>) => list.map((t) => t.id).sort();
  const stored = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id }, select: { status: true, dueDate: true } });
  const history = (ticketId: string) => prisma.ticketHistory.findMany({ where: { ticketId }, orderBy: { changedAt: 'asc' }, select: { field: true, oldValue: true, newValue: true, changedById: true } });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockReturnValue(NOW);
    const hierarchy = new HierarchyApprovalService(prisma);
    const access = new TicketAccessService(prisma, new AccessPolicyService(prisma), hierarchy);
    const tickets = new TicketsService(
      prisma, { emitTicketStatusChanged: jest.fn(), emitTicketUpdated: jest.fn() } as any, { sendNotification: jest.fn(async () => undefined) } as any,
      { get: () => undefined } as any, { emit: jest.fn() } as any,
      { log: jest.fn(async () => undefined) } as any, access, hierarchy, { decorateTicket: async (t: any) => t } as any,
      new TicketLedgerService(prisma, tva), {} as any, new ActiveWorkdayPolicyService(tva), tva,
    );
    work = new MyWorkService(prisma, tva, access, tickets);
  });

  const wipe = () => prisma.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, users, roles, departments RESTART IDENTITY CASCADE');
  beforeEach(async () => {
    await wipe();
    await prisma.department.createMany({ data: [{ id: D1, name: 'T23 One' }, { id: D2, name: 'T23 Two' }, { id: DT, name: 'Testing' }] as any });
    for (const [name, level] of [['ADMIN', 1], ['TEAM_LEAD', 3], ['EMPLOYEE', 4]] as const) {
      await prisma.role.create({ data: { id: `r-t23-${name}`, name, level } as any });
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({ data: { id, roleId: `r-t23-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    }
  });
  afterAll(async () => { await wipe(); await prisma?.$disconnect(); });

  it('puts the caller\'s own open tickets in the four boxes and leaves everyone else\'s out', async () => {
    await ticket('now', { priority: 'HIGH', dueDate: day('2027-01-01') });
    await ticket('late', { priority: 'URGENT', dueDate: day('2026-12-29'), isBlocked: true });
    await ticket('plan', { priority: 'HIGH' });
    await ticket('sentback', { reworkCount: 1 });
    await ticket('hand', { dueDate: day('2026-12-31') });
    await ticket('drop');
    await ticket('nodate', { dueDate: null });
    await ticket('review', { status: 'REVIEW', priority: 'HIGH' });
    await ticket('done', { status: 'DONE' });
    await ticket('closed', { status: 'CLOSED' });
    await ticket('other', { assignedToId: E2, priority: 'HIGH' });
    await ticket('created-by-me', { assignedToId: E2, createdById: E });

    const res = await work.mine(actor(E));
    expect(ids(res.boxes.DO_NOW)).toEqual(['late', 'now']);
    expect(ids(res.boxes.PLAN)).toEqual(['plan', 'sentback']);
    expect(ids(res.boxes.HAND_OVER)).toEqual(['hand']);
    expect(ids(res.boxes.DROP)).toEqual(['drop', 'nodate']);
    expect(ids(res.boxes.WAITING)).toEqual(['review']);
    expect(res.counts).toEqual({ late: 1, stale: 0, noDueDate: 1, dueThisWeek: 2 });
    expect(res.boxes.DO_NOW[0]).toMatchObject({ id: 'late', due: { state: 'LATE', blocked: true, dueDay: '2026-12-29' } });
  });

  it('shows a team lead and an admin only their own tickets too, whatever department is chosen in the top bar', async () => {
    await ticket('team');
    await ticket('lead', { assignedToId: TL });
    await ticket('admin', { assignedToId: ADM, departmentId: D2 });
    expect(ids((await work.mine(actor(TL))).boxes.DROP)).toEqual(['lead']);
    expect(ids((await work.mine(actor(ADM, { viewDepartmentId: D1 }))).boxes.DROP)).toEqual(['admin']);
  });

  it('calls a late ticket stale only when nothing happened on it for 30 days', async () => {
    const old = { dueDate: day('2026-11-10'), createdAt: day('2026-11-01') };
    await ticket('quiet', old);
    await ticket('commented', old);
    await prisma.comment.create({ data: { ticketId: 'commented', authorId: TL, content: 'Any news?', createdAt: day('2026-12-15') } });
    await ticket('worked', old);
    await prisma.ticketTimeLog.create({ data: { ticketId: 'worked', userId: E, stage: 'EXECUTION', ownerType: 'ASSIGNEE', source: 'TEST', startedAt: day('2026-11-02'), endedAt: day('2026-12-16') } });
    const res = await work.mine(actor(E));
    expect(res.counts).toMatchObject({ late: 2, stale: 1 });
    expect(res.boxes.HAND_OVER.find((t) => t.id === 'quiet')?.due.state).toBe('STALE');
  });

  describe('planning a date', () => {
    it('sets it on the caller\'s own ticket and writes the change to the history', async () => {
      await ticket('p', { priority: 'HIGH' });
      await work.planDate('p', '2027-01-11', actor(E));
      expect((await stored('p')).dueDate).toEqual(day('2027-01-11'));
      expect(await history('p')).toEqual([{ field: 'dueDate', oldValue: FAR.toISOString(), newValue: day('2027-01-11').toISOString(), changedById: E }]);
    });

    it('records nothing when the date stays the same', async () => {
      await ticket('p', { priority: 'HIGH' });
      await work.planDate('p', '2027-01-20', actor(E));
      expect(await history('p')).toEqual([]);
    });

    it('refuses a late ticket, and one that is in review', async () => {
      await ticket('late', { priority: 'HIGH', dueDate: day('2026-12-29') });
      await ticket('review', { priority: 'HIGH', status: 'REVIEW' });
      await expect(work.planDate('late', '2027-01-11', actor(E))).rejects.toThrow(ConflictException);
      await expect(work.planDate('review', '2027-01-11', actor(E))).rejects.toThrow(ConflictException);
      expect((await stored('late')).dueDate).toEqual(day('2026-12-29'));
    });

    it('refuses someone else\'s ticket, even for the team lead who can edit it', async () => {
      await ticket('p', { priority: 'HIGH' });
      await expect(work.planDate('p', '2027-01-11', actor(TL))).rejects.toThrow(ForbiddenException);
      await expect(work.planDate('p', '2027-01-11', actor(E2))).rejects.toThrow(ForbiddenException);
    });

    it('refuses a past date and anything that is not a date', async () => {
      await ticket('p', { priority: 'HIGH' });
      for (const bad of ['2026-12-29', '2027-02-31', '', undefined, { gt: 1 }, '2027-01-11T00:00']) {
        await expect(work.planDate('p', bad, actor(E))).rejects.toThrow(BadRequestException);
      }
      expect((await stored('p')).dueDate).toEqual(FAR);
    });
  });

  describe('dropping a ticket', () => {
    it('closes the caller\'s own self-created task and keeps the reason as a comment', async () => {
      await ticket('mine', { createdById: E });
      await work.drop('mine', '  No longer needed ', actor(E));
      expect((await stored('mine')).status).toBe('CLOSED');
      const comments = await prisma.comment.findMany({ where: { ticketId: 'mine' }, select: { authorId: true, content: true } });
      expect(comments).toEqual([{ authorId: E, content: '[DROPPED] No longer needed' }]);
    });

    it('refuses a ticket somebody else gave them, and leaves no comment behind', async () => {
      await ticket('given');
      await expect(work.drop('given', 'Not needed', actor(E))).rejects.toThrow(ForbiddenException);
      expect((await stored('given')).status).toBe('OPEN');
      expect(await prisma.comment.count()).toBe(0);
    });

    it('needs a reason, and only takes the caller\'s own open work', async () => {
      await ticket('mine', { createdById: E });
      await ticket('team', { createdById: E2, assignedToId: E });
      await ticket('review', { createdById: E, status: 'REVIEW' });
      for (const bad of ['', '   ', undefined, 5]) await expect(work.drop('mine', bad, actor(E))).rejects.toThrow(BadRequestException);
      await expect(work.drop('team', 'x', actor(TL))).rejects.toThrow(ForbiddenException);
      await expect(work.drop('review', 'x', actor(E))).rejects.toThrow(ConflictException);
    });

    it('tells the page which tickets in Drop the caller may drop', async () => {
      await ticket('mine', { createdById: E });
      await ticket('given');
      const { DROP } = (await work.mine(actor(E))).boxes;
      expect(Object.fromEntries(DROP.map((t) => [t.id, t.canDrop]))).toEqual({ mine: true, given: false });
    });
  });

  describe('the company figure', () => {
    const OLD = { priority: 'HIGH', createdAt: day('2026-12-01') };
    it('counts important tickets waiting in Plan it for more than 14 days, oldest first', async () => {
      await ticket('old', OLD);
      await ticket('older', { ...OLD, createdAt: day('2026-11-20'), assignedToId: E2 });
      await ticket('recent', { priority: 'HIGH' });
      await ticket('replanned', OLD);
      await prisma.ticketHistory.create({ data: { ticketId: 'replanned', field: 'dueDate', newValue: 'x', changedById: E, changedAt: day('2026-12-22') } });
      await ticket('unimportant', { ...OLD, priority: 'LOW' });
      await ticket('urgent-now', { ...OLD, dueDate: day('2026-12-31') });
      await ticket('unassigned', { ...OLD, assignedToId: null });
      await ticket('tester', { ...OLD, assignedToId: QA });
      const res = await work.companyStale(actor(ADM));
      expect(res.count).toBe(2);
      expect(res.tickets.map((t) => t.id)).toEqual(['older', 'old']);
      expect(res.tickets[1]).toMatchObject({ waitingDays: 28, assignee: { name: E } });
    });

    it('starts after 14 full days, not on the 14th', async () => {
      await ticket('exact', { priority: 'HIGH', createdAt: new Date(NOW.getTime() - 14 * 86_400_000) });
      await ticket('over', { priority: 'HIGH', createdAt: new Date(NOW.getTime() - 14 * 86_400_000 - 1000) });
      expect((await work.companyStale(actor(ADM))).tickets.map((t) => t.id)).toEqual(['over']);
    });

    it('follows the department chosen in the top bar', async () => {
      await ticket('one', OLD);
      await ticket('two', { ...OLD, assignedToId: E2, departmentId: D2, createdById: E2 });
      expect((await work.companyStale(actor(ADM, { viewDepartmentId: D2 }))).tickets.map((t) => t.id)).toEqual(['two']);
    });

    it('is refused to everyone but admins', async () => {
      for (const id of [TL, E]) await expect(work.companyStale(actor(id))).rejects.toThrow(ForbiddenException);
    });
  });
});
