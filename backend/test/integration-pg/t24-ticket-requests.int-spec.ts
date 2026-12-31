/**
 * Ticket requests against real PostgreSQL: who may ask, who decides, what an
 * approval changes, the first committed due date, the date of a late ticket,
 * and "the project has a client" as a reason a ticket is important.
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
import { TicketRequestsService } from '../../src/modules/operations/tickets/my-work/ticket-requests.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const D1 = 'd-t24-one';
const D2 = 'd-t24-two';
const ADM = 'u-t24-admin';
const TL = 'u-t24-lead';
const TL2 = 'u-t24-lead-2';
const E = 'u-t24-employee';
const MATE = 'u-t24-mate';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [TL]: 'TEAM_LEAD', [TL2]: 'TEAM_LEAD', [E]: 'EMPLOYEE', [MATE]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string> = { [ADM]: D2, [TL]: D1, [TL2]: D2, [E]: D1, [MATE]: D1 };
const actor = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id] });

// Wednesday 30 Dec 2026, 12:00 IST.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const day = (d: string) => new Date(`${d}T13:00:00.000Z`);
const LATE = day('2026-12-28');

describe('T24 ticket requests (PostgreSQL)', () => {
  let prisma: PrismaService;
  let work: MyWorkService;
  let requests: TicketRequestsService;
  let tickets: TicketsService;
  const sent = jest.fn(async (..._args: any[]) => undefined);

  const ticket = (id: string, data: Record<string, unknown> = {}) => prisma.ticket.create({
    data: {
      id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, category: 'IT', type: 'TASK', priority: 'MEDIUM', status: 'OPEN',
      departmentId: D1, assignedToId: E, createdById: TL, createdAt: day('2026-12-20'), dueDate: day('2027-01-20'), ...data,
    } as any,
  });
  const stored = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id }, select: { status: true, dueDate: true, firstDueDate: true, assignedToId: true } });
  const request = (id: string) => prisma.ticketRequest.findUniqueOrThrow({ where: { id } });
  const notified = (event: string) => sent.mock.calls.filter((c) => c[1] === event).map((c) => c[0]);

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockReturnValue(NOW);
    const hierarchy = new HierarchyApprovalService(prisma);
    const access = new TicketAccessService(prisma, new AccessPolicyService(prisma), hierarchy);
    const notifications = { sendNotification: sent } as any;
    tickets = new TicketsService(
      prisma, { emitTicketStatusChanged: jest.fn(), emitTicketUpdated: jest.fn() } as any, notifications,
      { get: () => undefined } as any, { emit: jest.fn() } as any,
      { log: jest.fn(async () => undefined) } as any, access, hierarchy, { decorateTicket: async (t: any) => t } as any,
      new TicketLedgerService(prisma, tva), {} as any, new ActiveWorkdayPolicyService(tva), tva,
    );
    work = new MyWorkService(prisma, tva, access, tickets);
    requests = new TicketRequestsService(prisma, tva, access, tickets, notifications);
  });

  const wipe = () => prisma.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, sales_crm_clients, users, roles, departments RESTART IDENTITY CASCADE');
  beforeEach(async () => {
    await wipe();
    sent.mockClear();
    await prisma.department.createMany({ data: [{ id: D1, name: 'T24 One' }, { id: D2, name: 'T24 Two' }] as any });
    for (const [name, level] of [['ADMIN', 1], ['TEAM_LEAD', 3], ['EMPLOYEE', 4]] as const) {
      await prisma.role.create({ data: { id: `r-t24-${name}`, name, level } as any });
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({ data: { id, roleId: `r-t24-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    }
  });
  afterAll(async () => { await wipe(); await prisma?.$disconnect(); });

  describe('asking', () => {
    it('saves the request, tells the team lead of that department only, and marks the ticket for the asker', async () => {
      await ticket('a');
      const { id } = await requests.ask('a', { kind: 'REASSIGN', reason: ' Another job came first ' }, actor(E));
      expect(await request(id)).toMatchObject({ kind: 'REASSIGN', status: 'PENDING', reason: 'Another job came first', requestedById: E });
      expect(notified('ticketRequest')).toEqual([TL]);
      const mine = (await work.mine(actor(E))).boxes.DROP.find((t) => t.id === 'a');
      expect(mine?.requests).toEqual([{ id, kind: 'REASSIGN' }]);
      expect((await stored('a')).assignedToId).toBe(E);
    });

    it('asks an admin when the assignee is the only team lead', async () => {
      await ticket('lead', { assignedToId: TL, createdById: ADM });
      await requests.ask('lead', { kind: 'CANCEL', reason: 'x' }, actor(TL));
      expect(notified('ticketRequest')).toEqual([ADM]);
    });

    it('takes one waiting request of each kind, also when two arrive together', async () => {
      await ticket('a');
      const both = await Promise.allSettled([1, 2].map(() => requests.ask('a', { kind: 'CANCEL', reason: 'x' }, actor(E))));
      expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect((both.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
      await requests.ask('a', { kind: 'REASSIGN', reason: 'x' }, actor(E));
      expect(await prisma.ticketRequest.count()).toBe(2);
    });

    it('refuses someone else\'s ticket, finished work, no reason and an unknown kind', async () => {
      await ticket('a');
      await ticket('review', { status: 'REVIEW' });
      await expect(requests.ask('a', { kind: 'CANCEL', reason: 'x' }, actor(MATE))).rejects.toThrow(ForbiddenException);
      await expect(requests.ask('a', { kind: 'CANCEL', reason: 'x' }, actor(TL))).rejects.toThrow(ForbiddenException);
      await expect(requests.ask('review', { kind: 'CANCEL', reason: 'x' }, actor(E))).rejects.toThrow(ConflictException);
      for (const body of [{ kind: 'CANCEL', reason: ' ' }, { kind: 'CANCEL' }, { kind: 'DELETE', reason: 'x' }]) {
        await expect(requests.ask('a', body, actor(E))).rejects.toThrow(BadRequestException);
      }
      expect(await prisma.ticketRequest.count()).toBe(0);
    });

    it('takes a new date only for a late ticket, and only a real date from today on', async () => {
      await ticket('late', { dueDate: LATE });
      await ticket('ontime');
      await expect(requests.ask('ontime', { kind: 'DUE_DATE', reason: 'x', dueDate: '2027-01-11' }, actor(E))).rejects.toThrow(ConflictException);
      for (const dueDate of [undefined, '2026-12-29', '2027-02-31']) {
        await expect(requests.ask('late', { kind: 'DUE_DATE', reason: 'x', dueDate }, actor(E))).rejects.toThrow(BadRequestException);
      }
      const { id } = await requests.ask('late', { kind: 'DUE_DATE', reason: 'x', dueDate: '2027-01-11' }, actor(E));
      expect((await request(id)).proposedDueDate).toEqual(day('2027-01-11'));
      expect((await stored('late')).dueDate).toEqual(LATE);
    });
  });

  describe('deciding', () => {
    const ask = async (kind: string, data: Record<string, unknown> = {}, body: object = {}) => {
      await ticket('a', data);
      return (await requests.ask('a', { kind, reason: 'Because', ...body }, actor(E))).id;
    };

    it('lists the waiting requests of the team lead\'s own department only', async () => {
      const id = await ask('CANCEL');
      expect((await requests.toDecide(actor(TL))).requests).toEqual([expect.objectContaining({ id, kind: 'CANCEL', reason: 'Because', requestedBy: { id: E, name: E } })]);
      expect((await requests.toDecide(actor(ADM))).requests).toHaveLength(1);
      for (const id2 of [TL2, E, MATE]) expect((await requests.toDecide(actor(id2))).requests).toEqual([]);
    });

    it('refuses the asker, a colleague and another department\'s team lead', async () => {
      const id = await ask('CANCEL');
      for (const who of [E, MATE, TL2]) await expect(requests.decide(id, { approve: true }, actor(who))).rejects.toThrow(ForbiddenException);
      expect((await request(id)).status).toBe('PENDING');
      expect((await stored('a')).status).toBe('OPEN');
    });

    it('leaves the decision with the assignee\'s lead when another department created the ticket', async () => {
      const id = await ask('CANCEL', { createdById: TL2 });
      expect(notified('ticketRequest')).toEqual([TL]);
      expect((await requests.toDecide(actor(TL2))).requests).toEqual([]);
      await expect(requests.decide(id, { approve: true }, actor(TL2))).rejects.toThrow(ForbiddenException);
      expect((await requests.toDecide(actor(TL))).requests).toHaveLength(1);
    });

    it('hands the ticket to the person the team lead chooses', async () => {
      const id = await ask('REASSIGN');
      await expect(requests.decide(id, { approve: true }, actor(TL))).rejects.toThrow(BadRequestException);
      await expect(requests.decide(id, { approve: true, assigneeId: E }, actor(TL))).rejects.toThrow(BadRequestException);
      await requests.decide(id, { approve: true, assigneeId: MATE }, actor(TL));
      expect((await stored('a')).assignedToId).toBe(MATE);
      expect(await request(id)).toMatchObject({ status: 'APPROVED', decidedById: TL, decidedAt: NOW, proposedAssigneeId: MATE });
      expect(notified('ticketRequestDecided')).toEqual([E]);
    });

    it('keeps the request waiting when the ticket refuses the change', async () => {
      const id = await ask('REASSIGN');
      // Outside the team lead's department.
      await expect(requests.decide(id, { approve: true, assigneeId: TL2 }, actor(TL))).rejects.toThrow(ForbiddenException);
      expect(await request(id)).toMatchObject({ status: 'PENDING', decidedById: null, decidedAt: null, proposedAssigneeId: null });
      expect((await stored('a')).assignedToId).toBe(E);
      expect(notified('ticketRequestDecided')).toEqual([]);
    });

    it('cancels the ticket with the asker\'s reason as the asker\'s comment', async () => {
      const id = await ask('CANCEL');
      await requests.decide(id, { approve: true }, actor(TL));
      expect((await stored('a')).status).toBe('CLOSED');
      expect(await prisma.comment.findMany({ select: { authorId: true, content: true } })).toEqual([{ authorId: E, content: '[DROPPED] Because' }]);
    });

    it('moves a late date, logs it, and keeps the first date', async () => {
      const id = await ask('DUE_DATE', { dueDate: LATE, firstDueDate: day('2026-12-22') }, { dueDate: '2027-01-11' });
      await requests.decide(id, { approve: true }, actor(TL));
      expect(await stored('a')).toMatchObject({ dueDate: day('2027-01-11'), firstDueDate: day('2026-12-22') });
      expect(await prisma.ticketHistory.findMany({ select: { field: true, oldValue: true, newValue: true, changedById: true } }))
        .toEqual([{ field: 'dueDate', oldValue: LATE.toISOString(), newValue: day('2027-01-11').toISOString(), changedById: TL }]);
    });

    it('declines only with a reason, and changes nothing on the ticket', async () => {
      const id = await ask('CANCEL');
      await expect(requests.decide(id, { approve: false }, actor(TL))).rejects.toThrow(BadRequestException);
      await requests.decide(id, { approve: false, note: 'Still needed' }, actor(TL));
      expect(await request(id)).toMatchObject({ status: 'REJECTED', decisionNote: 'Still needed' });
      expect((await stored('a')).status).toBe('OPEN');
      await requests.ask('a', { kind: 'CANCEL', reason: 'Again' }, actor(E));
    });

    it('is decided once, also when two people decide together', async () => {
      const id = await ask('CANCEL');
      const both = await Promise.allSettled([requests.decide(id, { approve: true }, actor(TL)), requests.decide(id, { approve: false, note: 'No' }, actor(ADM))]);
      expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const { status } = await request(id);
      expect((await stored('a')).status).toBe(status === 'APPROVED' ? 'CLOSED' : 'OPEN');
    });

    it('cannot approve once the ticket went to someone else or was finished', async () => {
      const id = await ask('CANCEL');
      await prisma.ticket.update({ where: { id: 'a' }, data: { assignedToId: MATE } });
      await expect(requests.decide(id, { approve: true }, actor(TL))).rejects.toThrow(ConflictException);
      await requests.decide(id, { approve: false, note: 'Moved on' }, actor(TL));
    });

    it('lets the new assignee ask after the ticket changed hands', async () => {
      const old = await ask('CANCEL');
      await prisma.ticket.update({ where: { id: 'a' }, data: { assignedToId: MATE } });
      expect((await work.mine(actor(MATE))).boxes.DROP[0].requests).toEqual([]);
      await requests.ask('a', { kind: 'CANCEL', reason: 'Mine now' }, actor(MATE));
      expect((await request(old)).status).toBe('WITHDRAWN');
    });

    it('is withdrawn by the asker only, and only while it waits', async () => {
      const id = await ask('CANCEL');
      await expect(requests.withdraw(id, actor(TL))).rejects.toThrow(ConflictException);
      await requests.withdraw(id, actor(E));
      expect((await request(id)).status).toBe('WITHDRAWN');
      await expect(requests.decide(id, { approve: true }, actor(TL))).rejects.toThrow(ConflictException);
      expect((await stored('a')).status).toBe('OPEN');
    });
  });

  describe('due dates on the ticket itself', () => {
    it('stops the assignee moving a late date with an ordinary edit, but not other edits', async () => {
      await ticket('late', { dueDate: LATE, createdById: E });
      await expect(tickets.update('late', { dueDate: '2027-01-11' }, E, actor(E))).rejects.toThrow('This ticket is late');
      await expect(tickets.update('late', { dueDate: null }, E, actor(E))).rejects.toThrow('This ticket is late');
      await tickets.update('late', { title: 'Better title', dueDate: '2026-12-28' }, E, actor(E));
      expect((await stored('late')).dueDate).toEqual(LATE);
      await tickets.update('late', { dueDate: '2027-01-11' }, TL, actor(TL));
      expect((await stored('late')).dueDate).toEqual(day('2027-01-11'));
    });

    it('does not free the date of a late ticket by submitting it for review', async () => {
      await ticket('review', { dueDate: LATE, status: 'REVIEW', submittedAt: NOW, createdById: E });
      await expect(tickets.update('review', { dueDate: '2027-01-11' }, E, actor(E))).rejects.toThrow('This ticket is late');
      expect((await stored('review')).dueDate).toEqual(LATE);
    });

    it('stores the first date once, never from the request body', async () => {
      await ticket('none', { dueDate: null, createdById: E });
      await tickets.update('none', { dueDate: '2027-01-11', firstDueDate: '2020-01-01' }, E, actor(E));
      expect((await stored('none')).firstDueDate).toEqual(day('2027-01-11'));
      await tickets.update('none', { dueDate: '2027-01-15', firstDueDate: '2020-01-01' }, E, actor(E));
      expect(await stored('none')).toMatchObject({ dueDate: day('2027-01-15'), firstDueDate: day('2027-01-11') });
    });

    it('leaves the first date empty for a ticket that had a date before it was recorded', async () => {
      await ticket('old', { createdById: E });
      await tickets.update('old', { dueDate: '2027-01-11' }, E, actor(E));
      expect((await stored('old')).firstDueDate).toBeNull();
    });
  });

  it('counts a ticket as important when its project has a client, without naming the client', async () => {
    await prisma.salesCrmClient.create({ data: { id: 'client', companyName: 'Sample Client', normalizedCompanyName: 'sample client' } as any });
    for (const [id, clientId] of [['with', 'client'], ['without', null]] as const) {
      await prisma.project.create({ data: { id, projectId: `PRJ-${id}`, name: `Project ${id}`, departmentId: D1, clientId } as any });
      await ticket(id, { projectId: id });
    }
    const { boxes } = await work.mine(actor(E));
    expect(boxes.PLAN.map((t) => t.id)).toEqual(['with']);
    expect(boxes.DROP.map((t) => t.id)).toEqual(['without']);
    expect(boxes.PLAN[0].project).toEqual({ id: 'with', projectId: 'PRJ-with', name: 'Project with' });
  });
});
