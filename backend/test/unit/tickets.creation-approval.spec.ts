import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TicketStatus } from '@prisma/client';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';
import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { hierarchyPrismaDouble } from '../helpers/hierarchy-prisma-double';

describe('B2 Ticket Creation Approval', () => {
  let ticketsService: any;
  let prisma: any;
  let hierarchyApprovalService: any;
  let eventLoggerService: any;
  let notificationEventService: any;

  beforeEach(() => {
    prisma = {
      ticket: {
        create: jest.fn(async (args) => ({ id: 't1', ...args.data, ticketId: 'TKT-123' })),
        update: jest.fn(async (args) => ({ id: 't1', ...args.data, ticketId: 'TKT-123' })),
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ max: 122 }]),
      // create() runs in one transaction (workday policy, ticket, assignees, activity log).
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      activityLog: {
        create: jest.fn(),
      },
      ticketAssignee: {
        createMany: jest.fn(),
      },
      department: {
        findFirst: jest.fn().mockResolvedValue({ id: 'd1', name: 'Dept 1' }),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'emp1' }),
      },
    };

    hierarchyApprovalService = {
      resolveTaskCreationApprover: jest.fn(),
    };

    eventLoggerService = {
      log: jest.fn().mockReturnValue({ catch: jest.fn() }),
    };

    notificationEventService = {
      sendNotification: jest.fn().mockResolvedValue(null),
    };

    ticketsService = new TicketsService(
      prisma,
      { emitTicketCreated: jest.fn() } as any, // gateway
      notificationEventService,
      { get: jest.fn() } as any, // configService
      { emit: jest.fn() } as any, // eventEmitter
      eventLoggerService,
      { isSelfAssigned: jest.fn().mockReturnValue(true) } as any, // ticketAccess
      hierarchyApprovalService,
      { decorateTicket: jest.fn(t => Promise.resolve(t)) } as any, // ticketTiming
      {} as any, // ticketLedger
      {} as any, // ticketImport
      { assertActiveWorkdayLocked: jest.fn().mockResolvedValue({ sessionId: 'ws-1', status: 'WORKING' }) } as any, // activeWorkdayPolicy
      { now: () => new Date() } as any, // tva
    );
  });

  const empUser = { id: 'emp1', role: { name: 'EMPLOYEE' } };
  const internUser = { id: 'intern1', role: { name: 'INTERN' } };
  const tlUser = { id: 'tl1', role: { name: 'TEAM_LEAD' } };
  const mgrUser = { id: 'mgr1', role: { name: 'MANAGER' } };

  it('Employee creates self-assigned TASK → OPEN immediately, no creation approval required', async () => {
    const result = await ticketsService.create({ title: 'Test', type: 'TASK' }, empUser.id, empUser);

    expect(result.status).not.toBe(TicketStatus.PENDING_APPROVAL);
    expect(result.approvalState).toBeFalsy();
    expect(result.approvalType).toBeFalsy();
    expect(result.approverId).toBeFalsy();
    expect(hierarchyApprovalService.resolveTaskCreationApprover).not.toHaveBeenCalled();
  });

  it('Intern creates self-assigned TASK → OPEN immediately, no creation approval required', async () => {
    const result = await ticketsService.create({ title: 'Test', type: 'TASK' }, internUser.id, internUser);

    expect(result.status).not.toBe(TicketStatus.PENDING_APPROVAL);
    expect(result.approvalState).toBeFalsy();
    expect(hierarchyApprovalService.resolveTaskCreationApprover).not.toHaveBeenCalled();
  });

  it('Employee creates self-assigned TASK with no TL → succeeds as OPEN (no creation approval gate for self-assign)', async () => {
    // resolveTaskCreationApprover is never called for self-assigned tasks — no TL needed at creation
    hierarchyApprovalService.resolveTaskCreationApprover.mockResolvedValue(null);
    const result = await ticketsService.create({ title: 'Test', type: 'TASK' }, empUser.id, empUser);

    expect(result.status).not.toBe(TicketStatus.PENDING_APPROVAL);
    expect(prisma.ticket.create).toHaveBeenCalled();
    expect(hierarchyApprovalService.resolveTaskCreationApprover).not.toHaveBeenCalled();
  });

  it('Team Lead creates TASK -> existing OPEN behavior unchanged', async () => {
    // defaults to OPEN as prisma doesn't get status in data
    const result = await ticketsService.create({ title: 'Test', type: 'TASK' }, tlUser.id, tlUser);
    expect(result.status).toBeUndefined(); // undefined means it defaults to OPEN in Prisma
  });

  it('Manager/Admin creates TASK -> existing OPEN behavior unchanged', async () => {
    const result = await ticketsService.create({ title: 'Test', type: 'TASK' }, mgrUser.id, mgrUser);
    expect(result.status).toBeUndefined();
  });

  it('Employee creates QUERY -> existing behavior unchanged', async () => {
    const result = await ticketsService.create({ title: 'Test', type: 'QUERY' }, empUser.id, empUser);
    expect(result.status).toBeUndefined();
  });

  it('Employee creates HELP -> existing behavior unchanged', async () => {
    const result = await ticketsService.create({ title: 'Test', type: 'HELP' }, empUser.id, empUser);
    expect(result.status).toBeUndefined();
  });

  describe('Pending Task Approvals processing', () => {
    beforeEach(() => {
      prisma.ticket.findFirst.mockResolvedValue({
        id: 't1',
        ticketId: 'TKT-123',
        status: TicketStatus.PENDING_APPROVAL,
        approvalState: 'PENDING',
        approvalType: 'TASK_CREATION',
        approverId: 'tl1',
        createdById: 'emp1',
      });
    });

    it('Pending task approver approves -> status OPEN, approvalState APPROVED, approvedAt set', async () => {
      const result = await ticketsService.processApproval('t1', { action: 'APPROVE' }, { id: 'tl1' });
      expect(result.status).toBe(TicketStatus.OPEN);
      expect(result.approvalState).toBe('APPROVED');
      expect(result.approvedAt).toBeDefined();
    });

    it('Pending task approver rejects with reason -> status CLOSED, approvalState REJECTED, rejectedAt set, approvalReason saved', async () => {
      const result = await ticketsService.processApproval('t1', { action: 'REJECT', reason: 'Not needed' }, { id: 'tl1' });
      expect(result.status).toBe(TicketStatus.CLOSED);
      expect(result.approvalState).toBe('REJECTED');
      expect(result.rejectedAt).toBeDefined();
      expect(result.approvalReason).toBe('Not needed');
    });

    it('Reject without reason -> BadRequestException', async () => {
      await expect(ticketsService.processApproval('t1', { action: 'REJECT' }, { id: 'tl1' }))
        .rejects.toThrow(BadRequestException);
    });

    it('Non-approver attempts approval -> ForbiddenException', async () => {
      await expect(ticketsService.processApproval('t1', { action: 'APPROVE' }, { id: 'otherUser' }))
        .rejects.toThrow(ForbiddenException);
    });

    it('Invalid approval action -> BadRequestException', async () => {
      await expect(ticketsService.processApproval('t1', { action: 'INVALID' }, { id: 'tl1' }))
        .rejects.toThrow(BadRequestException);
    });
  });
});

describe('B2 resolveTaskCreationApprover — Team Lead resolution + fallbacks', () => {
  // Smart in-memory Prisma mock: interprets the where clauses the resolver uses
  // (findUnique by id, findFirst by employeeId / id+role, findMany by dept+role).
  // Team Leads come from Teams (owner rule, 9 Dec 2026); see hierarchyPrismaDouble.
  const makePrisma = (dir: any[]) => hierarchyPrismaDouble(dir);
  const svcWith = (dir: any[]) => new HierarchyApprovalService(makePrisma(dir));

  // The reported AI & R&D department: Tarun (MANAGER head), Gautam (sole TEAM_LEAD), Prakash (INTERN).
  const aiDept = () => [
    { id: 'prakash', name: 'Prakash', employeeId: 'P1', teamLeadName: null, reportingManager: null, isActive: true, departmentId: 'AI', role: { name: 'INTERN' }, teamMemberships: [] },
    { id: 'gautam', name: 'Gautam Samplename', employeeId: 'G1', isActive: true, departmentId: 'AI', role: { name: 'TEAM_LEAD' }, teamMemberships: [] },
    { id: 'tarun', name: 'Tarun Mockname', employeeId: 'T1', isActive: true, departmentId: 'AI', role: { name: 'MANAGER' }, teamMemberships: [] },
  ];

  it('Prakash (INTERN, no explicit TL) → Gautam via the single department Team Lead', async () => {
    expect(await svcWith(aiDept()).resolveTaskCreationApprover('prakash'))
      .toEqual({ id: 'gautam', name: 'Gautam Samplename', tier: 'TEAM_LEAD' });
  });

  it('the lead of their team in Teams wins over the department fallback', async () => {
    const dir: any[] = aiDept();
    dir[0].teamMemberships = [{ team: { teamLeadId: 'gautam' } }]; // Prakash is in Gautam's team
    dir.push({ id: 'gautam2', name: 'Other TL', employeeId: 'G2', isActive: true, departmentId: 'AI', role: { name: 'TEAM_LEAD' }, teamMemberships: [] });
    expect((await svcWith(dir).resolveTaskCreationApprover('prakash'))?.id).toBe('gautam');
  });

  it('structural team relation resolves when no explicit mapping (lead outside the dept)', async () => {
    const dir = [
      { id: 'p2', name: 'P2', employeeId: 'P2', isActive: true, departmentId: 'AI', role: { name: 'EMPLOYEE' }, teamMemberships: [{ team: { teamLeadId: 'gx' } }] },
      { id: 'gx', name: 'Team Lead X', employeeId: 'GX', isActive: true, departmentId: 'X', role: { name: 'TEAM_LEAD' }, teamMemberships: [] },
    ];
    expect((await svcWith(dir).resolveTaskCreationApprover('p2'))?.id).toBe('gx');
  });

  it('Employee follows the same department fallback rule', async () => {
    const dir = aiDept();
    dir[0] = { id: 'emp', name: 'Emp', employeeId: 'E1', isActive: true, departmentId: 'AI', role: { name: 'EMPLOYEE' }, teamMemberships: [] } as any;
    expect((await svcWith(dir).resolveTaskCreationApprover('emp'))?.id).toBe('gautam');
  });

  it('multiple active department Team Leads → fails clearly', async () => {
    const dir = aiDept();
    dir.push({ id: 'gautam2', name: 'Other TL', employeeId: 'G2', isActive: true, departmentId: 'AI', role: { name: 'TEAM_LEAD' }, teamMemberships: [] });
    await expect(svcWith(dir).resolveTaskCreationApprover('prakash')).rejects.toThrow(/Multiple active Team Leads/);
  });

  it('no active department Team Lead → null (caller fails clearly)', async () => {
    const dir = aiDept().filter((u) => u.role.name !== 'TEAM_LEAD');
    expect(await svcWith(dir).resolveTaskCreationApprover('prakash')).toBeNull();
  });

  it('ignores an inactive department Team Lead', async () => {
    const dir = aiDept();
    dir[1].isActive = false;
    expect(await svcWith(dir).resolveTaskCreationApprover('prakash')).toBeNull();
  });

  it('a Manager who leads their team in Teams is their Team Lead', async () => {
    const dir: any[] = aiDept().filter((u) => u.role.name !== 'TEAM_LEAD');
    dir[0].teamMemberships = [{ team: { teamLeadId: 'tarun' } }];
    expect((await svcWith(dir).resolveTaskCreationApprover('prakash'))?.id).toBe('tarun');
  });

  it('a MANAGER who does not lead their team is never chosen as the Team Lead approver', async () => {
    const dir = aiDept().filter((u) => u.role.name !== 'TEAM_LEAD'); // only Tarun (MANAGER) + Prakash
    expect(await svcWith(dir).resolveTaskCreationApprover('prakash')).toBeNull();
  });

  it('never selects the creator as their own approver (self team-lead skipped → dept TL used)', async () => {
    const dir = [
      { id: 'prakash', name: 'Prakash', employeeId: 'P1', isActive: true, departmentId: 'AI', role: { name: 'INTERN' }, teamMemberships: [{ team: { teamLeadId: 'prakash' } }] },
      { id: 'gautam', name: 'Gautam Samplename', employeeId: 'G1', isActive: true, departmentId: 'AI', role: { name: 'TEAM_LEAD' }, teamMemberships: [] },
    ];
    expect((await svcWith(dir).resolveTaskCreationApprover('prakash'))?.id).toBe('gautam');
  });
});
