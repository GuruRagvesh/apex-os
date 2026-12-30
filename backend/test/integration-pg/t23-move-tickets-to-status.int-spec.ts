/**
 * Tickets page "Select → Move to" a status, and "Select all", against real
 * PostgreSQL: who may move, which moves are possible, the required note for
 * Done, the skipped Start Review and ratings, and what stays and why.
 *
 * Refuses to run unless DATABASE_URL is the dedicated loopback integration
 * database (see db-guard.ts).
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TVAService } from '../../src/common/services/tva.service';
import { ActiveWorkdayPolicyService } from '../../src/common/services/active-workday-policy.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { TicketLedgerService } from '../../src/modules/operations/tickets/ticket-ledger.service';
import { MOVE_STATUS_MAX, TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const D1 = 'd-t23-one';
const D2 = 'd-t23-two';
const ADM = 'u-t23-admin';
const TL = 'u-t23-lead';
const E = 'u-t23-employee';
const E2 = 'u-t23-employee-2';
const EX = 'u-t23-employee-other';
const MG = 'u-t23-manager';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [MG]: 'MANAGER', [TL]: 'TEAM_LEAD', [E]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EX]: 'INTERN' };
const DEPT_OF: Record<string, string> = { [ADM]: D2, [MG]: D1, [TL]: D1, [E]: D1, [E2]: D1, [EX]: D2 };
const actor = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id] });

describe('T23 move selected tickets to a status (PostgreSQL)', () => {
  let prisma: PrismaService;
  let tickets: TicketsService;

  const ticket = (id: string, data: Record<string, unknown> = {}) => prisma.ticket.create({
    data: { id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, category: 'IT', type: 'TASK', priority: 'MEDIUM', status: 'OPEN', departmentId: D1, assignedToId: E, createdById: TL, ...data } as any,
  });
  const status = async (id: string) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;
  const reasons = (rows: Array<{ id: string; reason: string | null }>) => Object.fromEntries(rows.map((r) => [r.id, r.reason]));

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    const hierarchy = new HierarchyApprovalService(prisma);
    const access = new TicketAccessService(prisma, new AccessPolicyService(prisma), hierarchy);
    tickets = new TicketsService(
      prisma, { emitTicketStatusChanged: jest.fn() } as any, { sendNotification: jest.fn(async () => null) } as any,
      { get: () => undefined } as any, { emit: jest.fn() } as any,
      { log: jest.fn(async () => undefined) } as any, access, hierarchy, new TicketTimingService(prisma, tva),
      new TicketLedgerService(prisma, tva), {} as any, new ActiveWorkdayPolicyService(tva), tva,
    );
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, users, roles, departments RESTART IDENTITY CASCADE');
    await prisma.department.createMany({ data: [{ id: D1, name: 'T23 One' }, { id: D2, name: 'T23 Two' }] as any });
    for (const [name, level] of [['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      await prisma.role.create({ data: { id: `r-t23-${name}`, name, level } as any });
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({ data: { id, roleId: `r-t23-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    }
  });

  afterAll(async () => {
    await prisma?.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, users, roles, departments RESTART IDENTITY CASCADE');
    await prisma?.$disconnect();
  });

  it('lets a Team Lead, Manager and Admin move Open tickets to In progress, and refuses employees and interns', async () => {
    for (const [n, who] of [TL, MG, ADM].entries()) {
      await ticket(`o${n}`, { assignedToId: [E, E2, EX][n] });
      expect(await tickets.moveToStatus([`o${n}`], 'IN_PROGRESS', undefined, actor(who))).toEqual({ moved: [`o${n}`], notMoved: [] });
      expect(await status(`o${n}`)).toBe('IN_PROGRESS');
    }
    await ticket('own');
    for (const who of [E, EX]) {
      await expect(tickets.moveToStatus(['own'], 'IN_PROGRESS', undefined, actor(who))).rejects.toThrow(ForbiddenException);
      await expect(tickets.checkStatusMove(['own'], 'IN_PROGRESS', actor(who))).rejects.toThrow(ForbiddenException);
    }
    expect(await status('own')).toBe('OPEN');
    expect(await prisma.comment.count()).toBe(0);
  });

  it('never moves Open straight to Under review, and does once the ticket is In progress', async () => {
    await ticket('open');
    await ticket('work', { status: 'IN_PROGRESS', assignedToId: E2 });
    const { tickets: rows } = await tickets.checkStatusMove(['open', 'work'], 'REVIEW', actor(TL));
    expect(rows.map((r: any) => [r.id, r.openFirst, r.reason])).toEqual([['open', true, null], ['work', false, null]]);
    const first = await tickets.moveToStatus(['open', 'work'], 'REVIEW', 'please check', actor(TL));
    expect(first.moved).toEqual(['work']);
    expect(reasons(first.notMoved)).toEqual({ open: 'Move this ticket to In progress first.' });
    expect(await status('open')).toBe('OPEN');
    await tickets.moveToStatus(['open'], 'IN_PROGRESS', undefined, actor(TL));
    expect((await tickets.moveToStatus(['open'], 'REVIEW', undefined, actor(TL))).moved).toEqual(['open']);
    const comments = await prisma.comment.findMany({ select: { ticketId: true, content: true, authorId: true } });
    expect(comments).toEqual([{ ticketId: 'work', content: 'Note on move to Under review: please check', authorId: TL }]);
  });

  it('moves Open, In progress and Under review to Done together with one note, without Start Review or ratings', async () => {
    await ticket('o');
    await ticket('p', { status: 'IN_PROGRESS', assignedToId: E2 });
    await ticket('r', { status: 'IN_PROGRESS' });
    await tickets.moveToStatus(['r'], 'REVIEW', undefined, actor(TL));
    for (const note of [undefined, '', '   ']) {
      await expect(tickets.moveToStatus(['o', 'p', 'r'], 'DONE', note, actor(TL))).rejects.toThrow('Write a note');
    }
    expect(await status('r')).toBe('REVIEW');
    expect(await tickets.moveToStatus(['o', 'p', 'r'], 'DONE', ' all good ', actor(TL))).toEqual({ moved: ['o', 'p', 'r'], notMoved: [] });
    for (const id of ['o', 'p', 'r']) expect(await status(id)).toBe('DONE');
    const comments = await prisma.comment.findMany({ select: { ticketId: true, content: true }, orderBy: { ticketId: 'asc' } });
    expect(comments).toEqual(['o', 'p', 'r'].map((ticketId) => ({ ticketId, content: 'Note on move to Done: all good' })));
    const cycle = await prisma.reviewCycleLog.findFirstOrThrow({ where: { ticketId: 'r' } });
    expect([cycle.decision, cycle.reviewerId, cycle.ratingComment, cycle.taskEfficiencyRating]).toEqual(['APPROVED', TL, 'all good', null]);
  });

  it('still needs Start Review when a single ticket is approved on its own page', async () => {
    await ticket('r', { status: 'IN_PROGRESS' });
    await tickets.moveToStatus(['r'], 'REVIEW', undefined, actor(TL));
    await expect(tickets.approve('r', TL, actor(TL), {})).rejects.toThrow();
    expect(await status('r')).toBe('REVIEW');
  });

  it('keeps every other rule, and the check gives the same reasons as the move', async () => {
    await ticket('ok', { status: 'IN_PROGRESS' });
    await ticket('closed', { status: 'CLOSED' });
    await ticket('done', { status: 'DONE' });
    await ticket('query', { status: 'REVIEW', type: 'QUERY', createdById: E2 });
    await ticket('help', { status: 'REVIEW', type: 'HELP', createdById: E2 });
    await ticket('mine', { status: 'REVIEW', assignedToId: TL, createdById: MG });
    await ticket('claimed', { status: 'REVIEW' });
    await prisma.reviewCycleLog.create({ data: { ticketId: 'claimed', cycleNo: 1, assigneeId: E, reviewerId: MG } });
    await ticket('hidden', { departmentId: D2, assignedToId: EX, createdById: EX });
    const ids = ['ok', 'closed', 'done', 'query', 'help', 'mine', 'claimed', 'hidden', 'nope'];
    const check = reasons((await tickets.checkStatusMove(ids, 'DONE', actor(TL))).tickets as any);
    expect(check).toEqual({
      ok: null,
      closed: 'Closed tickets cannot be changed.',
      done: 'Already Done.',
      query: 'Only the Query creator can approve a Query.',
      help: 'Only the Help requester can approve a Help ticket.',
      mine: expect.stringContaining('The assignee cannot approve or close their own work'),
      claimed: 'Another reviewer has already started reviewing this ticket.',
      hidden: 'This ticket is not available to you.',
      nope: 'This ticket is not available to you.',
    });
    const res = await tickets.moveToStatus(ids, 'DONE', 'n', actor(TL));
    expect(res.moved).toEqual(['ok']);
    const { ok, ...rest } = check;
    expect(reasons(res.notMoved)).toEqual(rest);
    expect(await prisma.comment.count()).toBe(1);

    await ticket('pool', { assignedToId: null });
    expect(reasons((await tickets.moveToStatus(['pool'], 'IN_PROGRESS', undefined, actor(TL))).notMoved).pool).toContain('primary owner');
    await prisma.user.update({ where: { id: TL }, data: { currentStatus: 'ON_BREAK' } as any });
    await ticket('resting', { status: 'IN_PROGRESS' });
    expect(reasons((await tickets.moveToStatus(['resting'], 'REVIEW', undefined, actor(TL))).notMoved).resting).toContain('Resume your work');
  });

  it('names the person of each ticket and marks the overdue ones', async () => {
    const past = new Date(Date.now() - 5 * 86_400_000);
    await ticket('late', { status: 'IN_PROGRESS', dueDate: past, createdAt: past });
    await ticket('fine', { assignedToId: null });
    const { tickets: rows } = await tickets.checkStatusMove(['late', 'fine'], 'DONE', actor(TL));
    expect(rows.map((r: any) => [r.id, r.person?.name ?? null, r.overdue])).toEqual([['late', E, true], ['fine', null, false]]);
  });

  it('Select all gives exactly the tickets the same filters list, for each role', async () => {
    const past = new Date(Date.now() - 5 * 86_400_000);
    await ticket('1');
    await ticket('2', { status: 'IN_PROGRESS', dueDate: past, createdAt: past });
    await ticket('3', { status: 'REVIEW', assignedToId: E2 });
    await ticket('4', { departmentId: D2, assignedToId: EX, createdById: EX });
    for (const who of [TL, MG, ADM, E, EX]) {
      for (const query of [{}, { status: 'OPEN' }, { overdue: 'true' }, { filter: 'actionable-review' }, { filter: 'personal-review' }, { search: 'Ticket 1' }]) {
        const list: any = await tickets.findAll({ ...query, limit: 100 }, actor(who));
        const all = await tickets.selectAllIds({ ...query }, actor(who));
        expect([who, query, all.tickets.map((t) => t.id).sort()]).toEqual([who, query, list.tickets.map((t: any) => t.id).sort()]);
      }
    }
    expect((await tickets.selectAllIds({}, actor(ADM))).tickets).toHaveLength(4);
    expect((await tickets.selectAllIds({ overdue: 'true' }, actor(TL))).tickets.map((t) => t.id)).toContain('2');
  });

  it('refuses an unknown status, an empty or oversized selection and a note that is not text', async () => {
    await ticket('1');
    for (const to of ['OPEN', 'CLOSED', 'x', undefined, { not: 'x' }]) {
      await expect(tickets.moveToStatus(['1'], to, 'n', actor(TL))).rejects.toThrow(BadRequestException);
    }
    for (const ids of [[], undefined, [{ not: 'x' }], Array.from({ length: MOVE_STATUS_MAX + 1 }, (_, n) => `x${n}`)]) {
      await expect(tickets.moveToStatus(ids, 'DONE', 'n', actor(TL))).rejects.toThrow(BadRequestException);
    }
    await expect(tickets.moveToStatus(['1'], 'DONE', { not: 'x' }, actor(TL))).rejects.toThrow(BadRequestException);
    expect(await status('1')).toBe('OPEN');
  });
});
