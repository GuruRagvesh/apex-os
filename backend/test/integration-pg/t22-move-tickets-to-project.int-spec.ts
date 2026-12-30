/**
 * Tickets page "Select → Move to" against real PostgreSQL: which projects each
 * role is offered, which tickets move, which stay and why, that the old
 * project's stage is cleared, and that every move is in the ticket's history.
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
import { TicketLedgerService } from '../../src/modules/operations/tickets/ticket-ledger.service';
import { MOVE_TICKETS_MAX, TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const D1 = 'd-t22-one';
const D2 = 'd-t22-two';
const ADM = 'u-t22-admin';
const TL = 'u-t22-lead';
const E = 'u-t22-employee';
const E2 = 'u-t22-employee-2';
const EX = 'u-t22-employee-other';
const ROLE_OF: Record<string, string> = { [ADM]: 'ADMIN', [TL]: 'TEAM_LEAD', [E]: 'EMPLOYEE', [E2]: 'EMPLOYEE', [EX]: 'INTERN' };
const DEPT_OF: Record<string, string> = { [ADM]: D2, [TL]: D1, [E]: D1, [E2]: D1, [EX]: D2 };
const actor = (id: string) => ({ id, role: { name: ROLE_OF[id] }, departmentId: DEPT_OF[id] });

describe('T22 move selected tickets to a project (PostgreSQL)', () => {
  let prisma: PrismaService;
  let tickets: TicketsService;

  const ticket = (id: string, data: Record<string, unknown> = {}) => prisma.ticket.create({
    data: { id, ticketId: `TKT-${id}`, title: `Ticket ${id}`, category: 'IT', type: 'TASK', priority: 'MEDIUM', status: 'OPEN', departmentId: D1, assignedToId: E, createdById: TL, ...data } as any,
  });
  const stored = (id: string) => prisma.ticket.findUniqueOrThrow({ where: { id }, select: { projectId: true, projectStageId: true, status: true } });
  const offered = async (id: string) => (await tickets.getMoveProjects(actor(id))).map((p) => p.id);

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    const tva = new TVAService({ get: () => undefined } as any);
    const hierarchy = new HierarchyApprovalService(prisma);
    const access = new TicketAccessService(prisma, new AccessPolicyService(prisma), hierarchy);
    tickets = new TicketsService(
      prisma, {} as any, {} as any, { get: () => undefined } as any, { emit: jest.fn() } as any,
      { log: jest.fn(async () => undefined) } as any, access, hierarchy, {} as any,
      new TicketLedgerService(prisma, tva), {} as any, new ActiveWorkdayPolicyService(tva), tva,
    );
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, users, roles, departments RESTART IDENTITY CASCADE');
    await prisma.department.createMany({ data: [{ id: D1, name: 'T22 One' }, { id: D2, name: 'T22 Two' }] as any });
    for (const [name, level] of [['ADMIN', 1], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      await prisma.role.create({ data: { id: `r-t22-${name}`, name, level } as any });
    }
    for (const id of Object.keys(ROLE_OF)) {
      await prisma.user.create({ data: { id, roleId: `r-t22-${ROLE_OF[id]}`, name: id, departmentId: DEPT_OF[id], email: `${id}@integration.invalid`, password: 'x' } as any });
    }
    await prisma.project.createMany({
      data: [
        { id: 'p-a', projectId: 'PRJ-A', name: 'Alpha', departmentId: D1 },
        { id: 'p-b', projectId: 'PRJ-B', name: 'Beta', departmentId: D1, status: 'ON_HOLD' },
        { id: 'p-old', projectId: 'PRJ-OLD', name: 'Old', departmentId: D1, status: 'ARCHIVED' },
        { id: 'p-x', projectId: 'PRJ-X', name: 'Other', departmentId: D2 },
        { id: 'p-m', projectId: 'PRJ-M', name: 'Shared', departmentId: D2 },
      ] as any,
    });
    await prisma.projectMember.create({ data: { projectId: 'p-m', userId: E } });
    await prisma.projectStage.create({ data: { id: 's-b', projectId: 'p-b', name: 'Draft' } });
  });

  afterAll(async () => {
    await prisma?.$executeRawUnsafe('TRUNCATE TABLE tickets, projects, users, roles, departments RESTART IDENTITY CASCADE');
    await prisma?.$disconnect();
  });

  it('offers each role the projects of their department and the ones they are a member of, never archived ones', async () => {
    expect(await offered(E)).toEqual(['p-a', 'p-b', 'p-m']);
    expect(await offered(E2)).toEqual(['p-a', 'p-b']);
    expect(await offered(TL)).toEqual(['p-a', 'p-b']);
    expect(await offered(EX)).toEqual(['p-x', 'p-m']);
    expect(await offered(ADM)).toEqual(['p-a', 'p-b', 'p-x', 'p-m']);
  });

  it('moves an employee\'s own tickets, clears the old stage, keeps the status and records the history', async () => {
    await ticket('1', { status: 'IN_PROGRESS' });
    await ticket('2', { projectId: 'p-b', projectStageId: 's-b' });
    await ticket('3', { projectId: 'p-a' });
    await ticket('4', { status: 'REVIEW' });
    await ticket('5', { status: 'DONE' });
    const res = await tickets.moveToProject(['1', '2', '3', '1', '4', '5'], 'p-a', actor(E));
    expect(res).toEqual({ project: { id: 'p-a', projectId: 'PRJ-A', name: 'Alpha' }, moved: 4, alreadyThere: 1, notMoved: [] });
    expect(await stored('1')).toEqual({ projectId: 'p-a', projectStageId: null, status: 'IN_PROGRESS' });
    expect(await stored('2')).toEqual({ projectId: 'p-a', projectStageId: null, status: 'OPEN' });
    expect(await stored('4')).toEqual({ projectId: 'p-a', projectStageId: null, status: 'REVIEW' });
    expect(await stored('5')).toEqual({ projectId: 'p-a', projectStageId: null, status: 'DONE' });
    const history = await prisma.ticketHistory.findMany({ orderBy: { ticketId: 'asc' }, select: { ticketId: true, field: true, oldValue: true, newValue: true, changedById: true } });
    expect(history).toEqual([
      { ticketId: '1', field: 'project', oldValue: null, newValue: 'PRJ-A · Alpha', changedById: E },
      { ticketId: '2', field: 'project', oldValue: 'PRJ-B · Beta', newValue: 'PRJ-A · Alpha', changedById: E },
      { ticketId: '4', field: 'project', oldValue: null, newValue: 'PRJ-A · Alpha', changedById: E },
      { ticketId: '5', field: 'project', oldValue: null, newValue: 'PRJ-A · Alpha', changedById: E },
    ]);
  });

  it('moves what it may and says why the rest stayed', async () => {
    await ticket('ok');
    await ticket('closed', { status: 'CLOSED' });
    await ticket('pool', { assignedToId: null });
    await ticket('hidden', { departmentId: D2, assignedToId: EX, createdById: EX });
    const res = await tickets.moveToProject(['ok', 'closed', 'pool', 'hidden', 'nope'], 'p-a', actor(E));
    expect(res.moved).toBe(1);
    expect(res.notMoved).toEqual([
      { id: 'closed', ticketId: 'TKT-closed', title: 'Ticket closed', reason: 'Closed tickets cannot be changed.' },
      { id: 'pool', ticketId: 'TKT-pool', title: 'Ticket pool', reason: 'Only the assignee, reporter, or scoped lead/manager can update this ticket' },
      { id: 'hidden', ticketId: null, title: null, reason: 'This ticket is not available to you.' },
      { id: 'nope', ticketId: null, title: null, reason: 'This ticket is not available to you.' },
    ]);
    for (const id of ['closed', 'pool', 'hidden']) expect((await stored(id)).projectId).toBeNull();
    // Their Team Lead may file the unassigned one.
    expect((await tickets.moveToProject(['pool'], 'p-a', actor(TL))).moved).toBe(1);
  });

  it('refuses a project outside the person\'s list, an archived one, and an empty or oversized selection', async () => {
    await ticket('1');
    for (const id of ['p-x', 'p-old', 'missing']) {
      await expect(tickets.moveToProject(['1'], id, actor(E))).rejects.toThrow(ForbiddenException);
    }
    await expect(tickets.moveToProject([], 'p-a', actor(E))).rejects.toThrow(BadRequestException);
    await expect(tickets.moveToProject(undefined, 'p-a', actor(E))).rejects.toThrow(BadRequestException);
    await expect(tickets.moveToProject([{ not: 'x' }], 'p-a', actor(E))).rejects.toThrow(BadRequestException);
    await expect(tickets.moveToProject(['1'], { not: 'x' }, actor(E))).rejects.toThrow(BadRequestException);
    await expect(tickets.moveToProject(Array.from({ length: MOVE_TICKETS_MAX + 1 }, (_, n) => `x${n}`), 'p-a', actor(E))).rejects.toThrow(BadRequestException);
    expect((await stored('1')).projectId).toBeNull();
  });
});
