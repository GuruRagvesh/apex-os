import { ForbiddenException } from '@nestjs/common';
import { ProjectsService } from '../../src/modules/operations/projects/projects.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';

const prisma: any = {
  project: {
    findFirst: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
    groupBy: jest.fn(),
  },
  projectMember: {
    upsert: jest.fn(),
    delete: jest.fn(),
  },
  user: { findUnique: jest.fn() },
  ticket: { count: jest.fn().mockResolvedValue(0) },
  operationalEvent: { findMany: jest.fn().mockResolvedValue([]) },
  managerDeptAccess: { findMany: jest.fn().mockResolvedValue([]) },
};

describe('P0 project edit access', () => {
  let service: ProjectsService;

  beforeEach(() => {
    jest.clearAllMocks();
    const mockEventLogger: any = { log: jest.fn().mockResolvedValue(undefined) };
    const access = new AccessPolicyService(prisma);
    service = new ProjectsService(prisma, access, mockEventLogger, new TicketAccessService(prisma, access, {} as any));
  });

  it('blocks a manager from editing a project outside scoped departments/membership', async () => {
    prisma.project.findFirst
      .mockResolvedValueOnce({ id: 'p1' })
      .mockResolvedValueOnce(null);

    await expect(
      service.update('p1', { name: 'Nope' }, { id: 'mgr1', role: { name: 'MANAGER' }, departmentId: 'd1' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows admin project edit', async () => {
    prisma.project.findFirst
      .mockResolvedValueOnce({ id: 'p1' })
      .mockResolvedValueOnce({ id: 'p1', departmentId: 'd2', members: [] });
    prisma.project.update.mockResolvedValue({ id: 'p1', name: 'Updated' });

    const result = await service.update('p1', { name: 'Updated' }, { id: 'admin1', role: { name: 'ADMIN' } });
    expect(result.name).toBe('Updated');
  });

  describe('Project Detail Fetching (FP-13.4A)', () => {
    it('fetches successfully by CUID/DB id', async () => {
      prisma.project.findFirst
        .mockResolvedValueOnce({ id: 'cuid-1234' })
        .mockResolvedValueOnce({ id: 'cuid-1234', name: 'Project 1', tickets: [] });

      const result = await service.findOne('cuid-1234', { id: 'admin1', role: { name: 'ADMIN' } });
      expect(result.id).toBe('cuid-1234');
      expect(prisma.project.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
        where: { OR: [{ id: 'cuid-1234' }, { projectId: 'cuid-1234' }] }
      }));
    });

    it('fetches successfully by project code (PRJ-XXX)', async () => {
      prisma.project.findFirst
        .mockResolvedValueOnce({ id: 'cuid-9999' })
        .mockResolvedValueOnce({ id: 'cuid-9999', projectId: 'PRJ-003', tickets: [] });

      const result = await service.findOne('PRJ-003', { id: 'admin1', role: { name: 'ADMIN' } });
      expect(result.id).toBe('cuid-9999');
      expect(prisma.project.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
        where: { OR: [{ id: 'PRJ-003' }, { projectId: 'PRJ-003' }] }
      }));
    });

    it('rejects unauthorized scoped user (ForbiddenException)', async () => {
      prisma.project.findFirst
        .mockResolvedValueOnce({ id: 'cuid-1234' }) // exists
        .mockResolvedValueOnce(null); // not found within scope

      await expect(
        service.findOne('cuid-1234', { id: 'emp1', role: { name: 'EMPLOYEE' } })
      ).rejects.toThrow(ForbiddenException);
    });

    it('does not crash or reject CUID/string formats in service layer', async () => {
      // The controller's removal of ParseUUIDPipe allows any string to reach the service.
      // This test confirms the service handles random strings safely.
      prisma.project.findFirst
        .mockResolvedValueOnce({ id: 'weird-string-format_123' })
        .mockResolvedValueOnce({ id: 'weird-string-format_123', tickets: [] });

      const result = await service.findOne('weird-string-format_123', { id: 'admin1', role: { name: 'ADMIN' } });
      expect(result.id).toBe('weird-string-format_123');
    });
  });

  describe('Project detail ticket scope (P0)', () => {
    const employee = { id: 'emp1', role: { name: 'EMPLOYEE' }, departmentId: 'd1' };
    const employeeTicketScope = {
      OR: [
        { assignedToId: 'emp1' },
        { createdById: 'emp1' },
        { assignees: { some: { userId: 'emp1' } } },
        { assignedToId: null, departmentId: 'd1' },
      ],
    };

    function mockMemberProject() {
      prisma.project.findFirst
        .mockResolvedValueOnce({ id: 'p1' })
        // Prisma applies the nested tickets.where; only the employee's own ticket comes back.
        .mockResolvedValueOnce({ id: 'p1', members: [{ userId: 'emp1' }], tickets: [{ id: 't-mine', status: 'IN_PROGRESS' }] });
      prisma.ticket.count.mockResolvedValueOnce(5).mockResolvedValueOnce(2);
    }

    it('lists only tickets in the EMPLOYEE ticket scope, while ticketStats/progress count all project tickets', async () => {
      mockMemberProject();

      const result: any = await service.findOne('p1', employee);

      const include = prisma.project.findFirst.mock.calls[1][0].include;
      expect(include.tickets.where).toEqual(employeeTicketScope);
      expect(result.tickets.map((t: any) => t.id)).toEqual(['t-mine']);
      expect(prisma.ticket.count).toHaveBeenCalledWith({ where: { projectId: 'p1' } });
      expect(prisma.ticket.count).toHaveBeenCalledWith({ where: { projectId: 'p1', status: { in: ['DONE', 'CLOSED'] } } });
      expect(result.ticketStats).toEqual({ total: 5, done: 2, open: 3 });
      expect(result.progress).toBe(40);
    });

    it('admin ticket list is unscoped', async () => {
      prisma.project.findFirst
        .mockResolvedValueOnce({ id: 'p1' })
        .mockResolvedValueOnce({ id: 'p1', tickets: [] });

      await service.findOne('p1', { id: 'admin1', role: { name: 'ADMIN' } });
      expect(prisma.project.findFirst.mock.calls[1][0].include.tickets.where).toEqual({});
    });

    it('activity feed carries events only for tickets the EMPLOYEE may see', async () => {
      mockMemberProject();

      await service.getActivity('p1', 50, employee);

      const where = prisma.operationalEvent.findMany.mock.calls[0][0].where;
      expect(where.OR).toEqual([
        { entityType: 'Project', entityId: 'p1' },
        { entityType: 'Ticket', entityId: { in: ['t-mine'] } },
      ]);
    });
  });
});
