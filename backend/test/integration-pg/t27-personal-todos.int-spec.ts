/**
 * Personal to-dos against real PostgreSQL: only the owner ever reaches one, each
 * lands in the box its own date and mark give it, and one becomes one ticket.
 *
 * Refuses to run unless DATABASE_URL is the dedicated loopback integration
 * database (see db-guard.ts).
 */
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { ActiveWorkdayPolicyService } from '../../src/common/services/active-workday-policy.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { TicketLedgerService } from '../../src/modules/operations/tickets/ticket-ledger.service';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { MyWorkService } from '../../src/modules/operations/tickets/my-work/my-work.service';
import { TodosService } from '../../src/modules/operations/tickets/my-work/todos.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const D1 = 'd-t27-one';
const D2 = 'd-t27-two';
const DT = 'd-t27-testing';
const ADM = 'u-t27-admin';
const TL = 'u-t27-lead';
const E = 'u-t27-employee';
const E2 = 'u-t27-employee-2';
const QA = 'u-t27-tester';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [TL]: 'TEAM_LEAD', [E]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [QA]: 'EMPLOYEE' };
const DEPT_OF: Record<string, string> = { [ADM]: D2, [TL]: D1, [E]: D1, [E2]: D2, [QA]: DT };
const actor = (id: string, extra: object = {}) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id], ...extra });

// Wednesday 30 Dec 2026, 12:00 IST. No calendar is assigned, so Mon-Fri and the 1st, 3rd and 5th Saturdays work.
const NOW = new Date('2026-12-30T06:30:00.000Z');

describe('T27 Personal to-dos (PostgreSQL)', () => {
  let prisma: PrismaService;
  let todos: TodosService;
  let tickets: TicketsService;

  const add = (title: string, extra: object = {}, who = E) => todos.create({ title, ...extra } as any, actor(who));
  const mine = async (who = E) => (await todos.mine(actor(who))).todos;
  const punchIn = (userId: string) => prisma.workSession.create({ data: { userId, date: new Date('2026-12-30T00:00:00.000Z'), status: 'WORKING', loginAt: NOW } as any });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    jest.spyOn(tva, 'now').mockReturnValue(NOW);
    const hierarchy = new HierarchyApprovalService(prisma);
    const access = new TicketAccessService(prisma, new AccessPolicyService(prisma), hierarchy);
    tickets = new TicketsService(
      prisma, { emitTicketStatusChanged: jest.fn(), emitTicketUpdated: jest.fn(), emitTicketCreated: jest.fn() } as any, { sendNotification: jest.fn(async () => undefined) } as any,
      { get: () => undefined } as any, { emit: jest.fn() } as any,
      { log: jest.fn(async () => undefined) } as any, access, hierarchy, { decorateTicket: async (t: any) => t } as any,
      new TicketLedgerService(prisma, tva), {} as any, new ActiveWorkdayPolicyService(tva), tva,
    );
    todos = new TodosService(prisma, tva, new MyWorkService(prisma, tva, access, tickets), tickets);
  });

  const wipe = () => prisma.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, users, roles, departments RESTART IDENTITY CASCADE');
  beforeEach(async () => {
    await wipe();
    await prisma.department.createMany({ data: [{ id: D1, name: 'T27 One' }, { id: D2, name: 'T27 Two' }, { id: DT, name: 'Testing' }] as any });
    for (const [name, level] of [['ADMIN', 1], ['TEAM_LEAD', 3], ['EMPLOYEE', 4]] as const) {
      await prisma.role.create({ data: { id: `r-t27-${name}`, name, level } as any });
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({ data: { id, roleId: `r-t27-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    }
  });
  afterAll(async () => { await wipe(); await prisma?.$disconnect(); });

  it('puts each to-do in the box its date and its own mark give it, earliest date first', async () => {
    await add('drop');
    await add('hand', { dueDate: '2026-12-31' });
    await add('plan', { important: true, dueDate: '2027-01-20' });
    await add('now', { important: true, dueDate: '2027-01-01' });
    expect((await mine()).map((t) => [t.title, t.box, t.due.dueDay, t.important])).toEqual([
      ['hand', 'HAND_OVER', '2026-12-31', false], ['now', 'DO_NOW', '2027-01-01', true],
      ['plan', 'PLAN', '2027-01-20', true], ['drop', 'DROP', null, false],
    ]);
  });

  it('calls a to-do late once its day has passed, by the shared rule', async () => {
    const { id } = await add('late', { dueDate: '2026-12-30' });
    expect((await mine())[0].due.state).toBe('ON_TIME');
    await prisma.todoItem.update({ where: { id }, data: { dueAt: new Date('2026-12-29T18:29:59.000Z') } });
    expect((await mine())[0]).toMatchObject({ box: 'HAND_OVER', due: { state: 'LATE', dueDay: '2026-12-29' } });
  });

  it('shows and changes a to-do for its owner only: not a team lead, not an admin', async () => {
    const { id } = await add('private');
    for (const who of [E2, TL, ADM]) {
      expect(await mine(who)).toEqual([]);
      await expect(todos.update(id, { title: 'taken' }, actor(who))).rejects.toBeInstanceOf(NotFoundException);
      await expect(todos.toTicket(id, actor(who))).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(await mine()).toMatchObject([{ id, title: 'private' }]);
  });

  it('edits, finishes and brings back a to-do', async () => {
    const { id } = await add('old', { notes: 'first', dueDate: '2027-01-05' });
    await todos.update(id, { title: 'new', important: true, dueDate: null }, actor(E));
    expect(await mine()).toMatchObject([{ title: 'new', notes: 'first', important: true, due: { state: 'NO_DUE_DATE' } }]);
    await todos.update(id, { status: 'DONE' }, actor(E));
    expect(await mine()).toEqual([]);
    expect(await prisma.todoItem.findUnique({ where: { id } })).toMatchObject({ status: 'DONE', doneAt: NOW });
    await todos.update(id, { status: 'OPEN' }, actor(E));
    expect(await prisma.todoItem.findUnique({ where: { id } })).toMatchObject({ status: 'OPEN', doneAt: null });
    await todos.update(id, { status: 'CANCELLED' }, actor(E));
    expect(await mine()).toEqual([]);
  });

  it('refuses a new date in the past, but keeps a late to-do editable', async () => {
    await expect(add('x', { dueDate: '2026-12-29' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(add('x', { dueDate: '2027-02-30' })).rejects.toBeInstanceOf(BadRequestException);
    const { id } = await add('late');
    await prisma.todoItem.update({ where: { id }, data: { dueAt: new Date('2026-12-29T18:29:59.000Z') } });
    await todos.update(id, { title: 'still late', dueDate: '2026-12-29' }, actor(E));
    expect(await mine()).toMatchObject([{ title: 'still late', due: { dueDay: '2026-12-29' } }]);
  });

  it('turns a to-do into the owner\'s own ticket, and its mark does not raise the priority', async () => {
    await punchIn(E);
    const { id } = await add('Book the room', { notes: 'Second floor', important: true, dueDate: '2027-01-05' });
    const made = await todos.toTicket(id, actor(E));
    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: made.id } });
    expect(ticket).toMatchObject({ ticketId: made.ticketId, title: 'Book the room', description: 'Second floor', type: 'TASK', status: 'OPEN', priority: 'MEDIUM', assignedToId: E, createdById: E, departmentId: D1 });
    expect(ticket.dueDate?.toISOString().slice(0, 10)).toBe('2027-01-05');
    expect(await mine()).toEqual([]);
    expect(await prisma.todoItem.findUnique({ where: { id } })).toMatchObject({ ticketId: made.id, status: 'DONE' });
    await expect(todos.update(id, { status: 'OPEN' }, actor(E))).rejects.toBeInstanceOf(ConflictException);
  });

  it('makes one ticket from two taps at once', async () => {
    await punchIn(E);
    const { id } = await add('twice');
    const taps = await Promise.allSettled([todos.toTicket(id, actor(E)), todos.toTicket(id, actor(E))]);
    expect(taps.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await prisma.ticket.count()).toBe(1);
  });

  it('keeps the to-do open when the ticket cannot be made', async () => {
    const { id } = await add('not punched in');
    await expect(todos.toTicket(id, actor(E))).rejects.toBeInstanceOf(ConflictException);
    expect(await mine()).toMatchObject([{ id }]);
    expect(await prisma.ticket.count()).toBe(0);
  });
});
