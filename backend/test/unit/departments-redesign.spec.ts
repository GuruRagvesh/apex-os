import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DepartmentsService } from '../../src/modules/core/departments/departments.service';
import { DepartmentsController } from '../../src/modules/core/departments/departments.controller';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { TeamsService } from '../../src/modules/operations/team/teams.service';
import {
  canDecideHierarchyRequest,
  DepartmentChangeRequestsService,
  HIERARCHY_REQUEST_PENDING,
  HIERARCHY_REQUEST_TYPES,
} from '../../src/modules/core/users/department-change-requests.service';
import { DepartmentChangeRequestsController } from '../../src/modules/core/users/department-change-requests.controller';
import { ChangeRequestsService } from '../../src/modules/core/users/change-requests.service';
import { ROLES_KEY } from '../../src/shared/decorators/roles.decorator';

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(16)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
const file = (buffer: Buffer, mimetype: string, size = buffer.length) => ({ buffer, mimetype, size } as any);

describe('Departments redesign: department service', () => {
  let prisma: any;
  let logger: any;
  let service: DepartmentsService;

  beforeEach(() => {
    prisma = {
      department: {
        findUnique: jest.fn().mockResolvedValue({ id: 'd1' }),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'd1', ...data })),
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'new', ...data })),
      },
      user: { findUnique: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) },
      project: { groupBy: jest.fn().mockResolvedValue([]) },
      ticket: { count: jest.fn().mockResolvedValue(0) },
      leaveRequest: { count: jest.fn().mockResolvedValue(0) },
      managerDeptAccess: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'm', accessLevel: 'FULL' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn((ops: any[]) => Promise.all(ops)),
    };
    logger = { log: jest.fn().mockResolvedValue(undefined) };
    service = new DepartmentsService(prisma, new AccessPolicyService(prisma), logger);
  });

  describe('delete department (owner, 2 Dec: no more bare "Internal server error")', () => {
    beforeEach(() => {
      prisma.department.findUnique.mockResolvedValue({ id: 'd1', name: 'Content' });
      prisma.department.delete = jest.fn().mockResolvedValue({ id: 'd1' });
      prisma.user.count = jest.fn().mockResolvedValue(0);
      prisma.project.count = jest.fn().mockResolvedValue(0);
      prisma.team = { findMany: jest.fn().mockResolvedValue([]) };
    });

    it('refuses while teams remain, naming them in plain words', async () => {
      prisma.team.findMany.mockResolvedValue([{ name: 'Content Team' }]);
      await expect(service.remove('d1')).rejects.toThrow('"Content" still has 1 team (Content Team). Delete it on the department page first.');
      prisma.team.findMany.mockResolvedValue([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }]);
      await expect(service.remove('d1')).rejects.toThrow('4 teams (A, B, C and 1 more). Delete them');
      expect(prisma.department.delete).not.toHaveBeenCalled();
    });

    it('counts tickets that name the department as requesting or target team too', async () => {
      prisma.ticket.count.mockResolvedValue(2);
      await expect(service.remove('d1')).rejects.toThrow(ConflictException);
      expect(prisma.ticket.count).toHaveBeenCalledWith({ where: { OR: [{ departmentId: 'd1' }, { requestingDepartmentId: 'd1' }, { targetDepartmentId: 'd1' }] } });
    });

    it('turns any other database link refusal into a plain conflict, not a 500', async () => {
      prisma.department.delete.mockRejectedValue(Object.assign(new Error('fk'), { code: 'P2003' }));
      await expect(service.remove('d1')).rejects.toThrow('"Content" is still linked to other records');
    });

    it('deletes a department with nothing left, clearing manager access in the same step', async () => {
      await expect(service.remove('d1')).resolves.toBeUndefined();
      expect(prisma.managerDeptAccess.deleteMany).toHaveBeenCalledWith({ where: { departmentId: 'd1' } });
      expect(prisma.department.delete).toHaveBeenCalledWith({ where: { id: 'd1' } });
    });
  });

  describe('photo upload', () => {
    it('stores a valid PNG as a data URL and audits it', async () => {
      const result = await service.uploadPhoto('d1', file(PNG, 'image/png'), 'admin1');
      expect(result.photoUrl).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
      expect(prisma.department.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { photoUrl: result.photoUrl } });
      expect(logger.log).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'Department', entityId: 'd1', action: 'PHOTO_UPLOADED' }));
    });

    it('accepts a JPG', async () => {
      await expect(service.uploadPhoto('d1', file(JPG, 'image/jpeg'))).resolves.toEqual({ photoUrl: expect.stringMatching(/^data:image\/jpeg;base64,/) });
    });

    it('refuses a missing file', async () => {
      await expect(service.uploadPhoto('d1', undefined)).rejects.toThrow(BadRequestException);
    });

    it('refuses a file over 5 MB', async () => {
      await expect(service.uploadPhoto('d1', file(PNG, 'image/png', 5 * 1024 * 1024 + 1))).rejects.toThrow('at most 5 MB');
      expect(prisma.department.update).not.toHaveBeenCalled();
    });

    it('refuses a non-image, and an image whose bytes do not match its declared type', async () => {
      await expect(service.uploadPhoto('d1', file(Buffer.from('%PDF-1.7 hello'), 'application/pdf'))).rejects.toThrow(BadRequestException);
      await expect(service.uploadPhoto('d1', file(Buffer.from('<svg></svg>'), 'image/png'))).rejects.toThrow(BadRequestException);
      await expect(service.uploadPhoto('d1', file(PNG, 'image/jpeg'))).rejects.toThrow(BadRequestException);
      expect(prisma.department.update).not.toHaveBeenCalled();
    });

    it('refuses an unknown department', async () => {
      prisma.department.findUnique.mockResolvedValue(null);
      await expect(service.uploadPhoto('nope', file(PNG, 'image/png'))).rejects.toThrow(NotFoundException);
    });

    it('removes the photo', async () => {
      await expect(service.removePhoto('d1', 'admin1')).resolves.toEqual({ success: true });
      expect(prisma.department.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { photoUrl: null } });
    });
  });

  describe('edit department', () => {
    it('trims name and description and ignores other fields', async () => {
      await service.update('d1', { name: '  Finance  ', description: '  Money  ', photoUrl: 'x', id: 'y' } as any);
      expect(prisma.department.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { name: 'Finance', description: 'Money' } });
    });

    it('rejects an empty name', async () => {
      await expect(service.update('d1', { name: '   ' })).rejects.toThrow('Department name is required');
      await expect(service.create({ name: '' })).rejects.toThrow(BadRequestException);
      expect(prisma.department.update).not.toHaveBeenCalled();
    });

    it('turns a duplicate name into a clear conflict', async () => {
      prisma.department.update.mockRejectedValue({ code: 'P2002' });
      await expect(service.update('d1', { name: 'Sales' })).rejects.toThrow(ConflictException);
    });

    it('creates a department without a colour', async () => {
      await service.create({ name: ' Ops ' });
      expect(prisma.department.create).toHaveBeenCalledWith({ data: { name: 'Ops', description: null } });
    });
  });

  describe('department head must be a Manager', () => {
    const userWithRole = (name: string) => ({ id: 'u1', name: 'Person', isActive: true, role: { name } });

    it.each(['ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'EMPLOYEE'])('refuses %s', async (role) => {
      prisma.user.findUnique.mockResolvedValue(userWithRole(role));
      await expect(service.addManager('d1', 'u1')).rejects.toThrow('Only a Manager can lead a department.');
      expect(prisma.managerDeptAccess.create).not.toHaveBeenCalled();
    });

    it('assigns a MANAGER', async () => {
      prisma.user.findUnique.mockResolvedValue(userWithRole('MANAGER'));
      await expect(service.addManager('d1', 'u1')).resolves.toMatchObject({ id: 'u1', accessLevel: 'FULL' });
    });

    it('still reads a legacy ADMIN head, but does not show them as the Manager', async () => {
      prisma.department.findUnique
        .mockResolvedValueOnce({ id: 'd1' })
        .mockResolvedValueOnce({ id: 'd1', name: 'Ops', photoUrl: null, description: null, users: [], tickets: [], _count: { users: 0, tickets: 0, projects: 0 } });
      prisma.managerDeptAccess.findMany.mockResolvedValue([
        { accessLevel: 'FULL', manager: { id: 'a1', name: 'CEO', photoUrl: null, isActive: true, role: { name: 'ADMIN' } } },
      ]);
      const dept = await service.findOne('d1', { id: 'admin1', role: { name: 'ADMIN' } });
      expect(dept.departmentHead).toMatchObject({ id: 'a1' });
      expect(dept.manager).toBeNull();
    });

    it('findOne returns the MANAGER head as manager { id, name, photoUrl }', async () => {
      prisma.department.findUnique
        .mockResolvedValueOnce({ id: 'd1' })
        .mockResolvedValueOnce({ id: 'd1', name: 'Ops', photoUrl: 'data:x', description: 'D', users: [], tickets: [], _count: { users: 0, tickets: 0, projects: 0 } });
      prisma.managerDeptAccess.findMany.mockResolvedValue([
        { accessLevel: 'FULL', manager: { id: 'm1', name: 'Mia', photoUrl: 'data:p', isActive: true, role: { name: 'MANAGER' } } },
      ]);
      const dept = await service.findOne('d1', { id: 'sa', role: { name: 'SUPER_ADMIN' } });
      expect(dept.manager).toEqual({ id: 'm1', name: 'Mia', photoUrl: 'data:p' });
      expect(dept).toMatchObject({ photoUrl: 'data:x', description: 'D' });
    });

    it('findAll adds manager per department', async () => {
      prisma.department.findMany.mockResolvedValue([
        { id: 'd1', name: 'Ops', photoUrl: null, description: 'x', users: [], _count: { users: 1, managerAccess: 1 } },
        { id: 'd2', name: 'Sales', photoUrl: null, description: null, users: [], _count: { users: 0, managerAccess: 0 } },
      ]);
      prisma.managerDeptAccess.findMany.mockResolvedValue([{ departmentId: 'd1', manager: { id: 'm1', name: 'Mia', photoUrl: null } }]);
      const list = await service.findAll({ id: 'admin1', role: { name: 'ADMIN' } }, true);
      expect(list[0]).toMatchObject({ id: 'd1', description: 'x', manager: { id: 'm1', name: 'Mia', photoUrl: null } });
      expect(list[1].manager).toBeNull();
      expect(prisma.managerDeptAccess.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { departmentId: { in: ['d1', 'd2'] }, manager: { isActive: true, role: { name: 'MANAGER' } } },
      }));
    });
  });
});

describe('Departments redesign: SUPER_ADMIN is allowed wherever ADMIN is', () => {
  const rolesOf = (target: any, method: string) => Reflect.getMetadata(ROLES_KEY, target.prototype[method]) as string[];

  it.each(['uploadPhoto', 'removePhoto', 'patch', 'update', 'addManager', 'removeManager', 'create', 'remove'])('departments %s', (method) => {
    expect(rolesOf(DepartmentsController, method)).toEqual(expect.arrayContaining(['ADMIN', 'SUPER_ADMIN']));
  });

  it.each(['createTeamLeadRequest', 'createDepartmentMoveRequest'])('%s allows ADMIN, SUPER_ADMIN and MANAGER', (method) => {
    expect(rolesOf(DepartmentChangeRequestsController, method).sort()).toEqual(['ADMIN', 'MANAGER', 'SUPER_ADMIN']);
  });
});

describe('Departments redesign: hierarchy requests', () => {
  const users: Record<string, any> = {
    admin: { id: 'admin', name: 'Ada Admin', isActive: true, isHR: false, role: { name: 'ADMIN' }, departmentId: null },
    sa: { id: 'sa', name: 'Sam Super', isActive: true, isHR: false, role: { name: 'SUPER_ADMIN' }, departmentId: null },
    hr: { id: 'hr', name: 'Hana HR', isActive: true, isHR: true, role: { name: 'ADMIN' }, departmentId: null },
    mgrD1: { id: 'mgrD1', name: 'Mia', isActive: true, isHR: false, role: { name: 'MANAGER' }, departmentId: 'd1' },
    mgrD2: { id: 'mgrD2', name: 'Max', isActive: true, isHR: false, role: { name: 'MANAGER' }, departmentId: 'd2' },
    emp: { id: 'emp', name: 'Eve', isActive: true, isHR: false, role: { name: 'EMPLOYEE' }, departmentId: 'd1', department: { id: 'd1', name: 'Design' } },
    other: { id: 'other', name: 'Olu', isActive: true, isHR: false, role: { name: 'EMPLOYEE' }, departmentId: 'd2', department: { id: 'd2', name: 'Sales' } },
    loner: { id: 'loner', name: 'Lin', isActive: true, isHR: false, role: { name: 'EMPLOYEE' }, departmentId: null, department: null },
  };
  const heads = [{ managerId: 'mgrD1', departmentId: 'd1' }, { managerId: 'mgrD2', departmentId: 'd2' }];
  const team = { id: 't1', name: 'Frontend', isActive: true, departmentId: 'd1', teamLeadId: null, department: { id: 'd1', name: 'Design' }, teamLead: null };

  let prisma: any;
  let teams: any;
  let usersService: any;
  let notifications: any;
  let service: DepartmentChangeRequestsService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(({ where }: any) => Promise.resolve(users[where.id] ?? null)),
        findMany: jest.fn(({ where }: any) => {
          const or = where.OR as any[];
          const list = Object.values(users).filter((u: any) => u.isActive && or.some((c) =>
            (c.isHR && u.isHR) || (c.role && c.role.name.in.includes(u.role.name)) || (c.id && c.id.in.includes(u.id))));
          return Promise.resolve(list.map((u: any) => ({ id: u.id })));
        }),
      },
      department: {
        findUnique: jest.fn(({ where }: any) => Promise.resolve({ d1: { id: 'd1', name: 'Design' }, d2: { id: 'd2', name: 'Sales' } }[where.id as 'd1'] ?? null)),
      },
      managerDeptAccess: {
        findMany: jest.fn(({ where }: any) => Promise.resolve(heads.filter((h) =>
          (where.managerId ? h.managerId === where.managerId : true) && (where.departmentId ? h.departmentId === where.departmentId : true)))),
      },
      // Team Leads of d1, for the record copy after an approved addition.
      team: {
        findMany: jest.fn(({ where }: any) => Promise.resolve(where.departmentId === 'd1' ? [{ teamLeadId: 'lead1' }, { teamLeadId: 'lead2' }, { teamLeadId: 'lead1' }] : [])),
      },
      employeeProfileChangeRequest: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(({ data }: any) => Promise.resolve({ id: 'req1', createdAt: new Date(), ...data })),
        update: jest.fn(({ data }: any) => Promise.resolve({ id: 'req1', ...data })),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    teams = {
      checkTeamLeadCandidate: jest.fn().mockResolvedValue(team),
      applyApprovedTeamLead: jest.fn().mockResolvedValue({ id: 't1', teamLeadId: 'emp' }),
    };
    usersService = { update: jest.fn().mockResolvedValue({}) };
    notifications = { sendNotification: jest.fn().mockResolvedValue(undefined) };
    const moduleRef: any = { get: jest.fn(() => teams) };
    service = new DepartmentChangeRequestsService(
      prisma,
      new AccessPolicyService(prisma),
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      notifications,
      { now: () => new Date('2026-11-30T10:00:00Z') } as any,
      moduleRef,
      usersService,
    );
  });

  const notified = () => notifications.sendNotification.mock.calls.map((c: any[]) => c[0]).sort();

  describe('team lead requests', () => {
    it.each(['admin', 'sa'])('%s can raise one; it routes to the department Manager and HR', async (who) => {
      const result: any = await service.createTeamLeadRequest('t1', { userId: 'emp', reason: ' leads well ' }, users[who]);
      const data = prisma.employeeProfileChangeRequest.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        targetUserId: 'emp', requestedById: who, requestType: HIERARCHY_REQUEST_TYPES.TEAM_LEAD,
        status: HIERARCHY_REQUEST_PENDING, reason: 'leads well', currentApproverId: null,
      });
      expect(data.changes[0]).toMatchObject({ kind: 'TEAM_LEAD', fieldLabel: 'Team lead of Frontend', newValue: 'Eve', teamId: 't1', departmentId: 'd1' });
      expect(result.requestTypeLabel).toBe('Team lead');
      expect(notified()).toEqual(['hr', 'mgrD1']);
    });

    it('a Manager can raise one for a team in their scope, and is not their own approver', async () => {
      await service.createTeamLeadRequest('t1', { userId: 'emp' }, users.mgrD1);
      expect(notified()).toEqual(['hr']);
    });

    it('a Manager outside the department, or an employee, is refused', async () => {
      await expect(service.createTeamLeadRequest('t1', { userId: 'emp' }, users.mgrD2)).rejects.toThrow(ForbiddenException);
      await expect(service.createTeamLeadRequest('t1', { userId: 'emp' }, users.emp)).rejects.toThrow(ForbiddenException);
      expect(prisma.employeeProfileChangeRequest.create).not.toHaveBeenCalled();
    });

    it('uses the teams service rules (person must belong to the team department)', async () => {
      teams.checkTeamLeadCandidate.mockRejectedValue(new BadRequestException("Team lead must belong to the team's department"));
      await expect(service.createTeamLeadRequest('t1', { userId: 'other' }, users.admin)).rejects.toThrow("team's department");
      expect(prisma.employeeProfileChangeRequest.create).not.toHaveBeenCalled();
    });

    it('refuses a second pending request for the same person', async () => {
      prisma.employeeProfileChangeRequest.findFirst.mockResolvedValue({ id: 'old' });
      await expect(service.createTeamLeadRequest('t1', { userId: 'emp' }, users.admin)).rejects.toThrow(ConflictException);
      expect(prisma.employeeProfileChangeRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { targetUserId: 'emp', requestType: 'TEAM_LEAD_ASSIGNMENT', status: 'PENDING_APPROVAL' },
      }));
    });

    it('refuses when the database unique index catches a race', async () => {
      prisma.employeeProfileChangeRequest.create.mockRejectedValue({ code: 'P2002' });
      await expect(service.createTeamLeadRequest('t1', { userId: 'emp' }, users.admin)).rejects.toThrow(ConflictException);
    });
  });

  describe('department move requests', () => {
    it.each(['admin', 'sa'])('%s can raise one; it routes to Admin, HR and the destination department Manager', async (who) => {
      await service.createDepartmentMoveRequest('d1', { userId: 'other' }, users[who]);
      const data = prisma.employeeProfileChangeRequest.create.mock.calls[0][0].data;
      expect(data.requestType).toBe('DEPARTMENT_MOVE');
      expect(data.changes[0]).toMatchObject({
        kind: 'DEPARTMENT_MOVE', field: 'departmentId', oldValue: 'Sales', newValue: 'Design',
        fromDepartmentId: 'd2', fromDepartmentName: 'Sales', toDepartmentId: 'd1', toDepartmentName: 'Design',
      });
      expect(notified()).toEqual(['admin', 'hr', 'mgrD1', 'sa'].filter((id) => id !== who));
    });

    it('a Manager can request a move into their own department only', async () => {
      await expect(service.createDepartmentMoveRequest('d1', { userId: 'other' }, users.mgrD1)).resolves.toBeDefined();
      await expect(service.createDepartmentMoveRequest('d2', { userId: 'emp' }, users.mgrD1)).rejects.toThrow(ForbiddenException);
    });

    it('refuses someone already in the department', async () => {
      await expect(service.createDepartmentMoveRequest('d1', { userId: 'emp' }, users.admin)).rejects.toThrow('already in this department');
    });

    it('someone with no department is a request too (owner, 7 Dec), with no "from" department', async () => {
      await service.createDepartmentMoveRequest('d1', { userId: 'loner' }, users.admin);
      const detail = prisma.employeeProfileChangeRequest.create.mock.calls[0][0].data.changes[0];
      expect(detail).toMatchObject({ kind: 'DEPARTMENT_MOVE', oldValue: 'No department', newValue: 'Design', toDepartmentId: 'd1' });
      expect(detail.fromDepartmentId).toBeUndefined();
      expect(notified()).toEqual(['hr', 'mgrD1', 'sa']);
    });

    it('refuses a duplicate pending move', async () => {
      prisma.employeeProfileChangeRequest.findFirst.mockResolvedValue({ id: 'old' });
      await expect(service.createDepartmentMoveRequest('d1', { userId: 'other' }, users.admin)).rejects.toThrow('already waiting');
    });
  });

  describe('routing rule', () => {
    const ctx = (over: Partial<{ id: string; isAdmin: boolean; isHR: boolean; heads: string[] }>) => ({
      id: over.id ?? 'x', isAdmin: over.isAdmin ?? false, isHR: over.isHR ?? false, headOf: new Set(over.heads ?? []),
    });
    const teamLeadReq = { requestType: 'TEAM_LEAD_ASSIGNMENT', requestedById: 'admin', targetUserId: 'emp', changes: [{ kind: 'TEAM_LEAD', departmentId: 'd1' }] };
    const moveReq = { requestType: 'DEPARTMENT_MOVE', requestedById: 'admin', targetUserId: 'other', changes: [{ kind: 'DEPARTMENT_MOVE', departmentId: 'd1', fromDepartmentId: 'd2', toDepartmentId: 'd1' }] };

    it('team lead: department Manager and HR decide; a plain Admin does not', () => {
      expect(canDecideHierarchyRequest(ctx({ heads: ['d1'] }), teamLeadReq)).toBe(true);
      expect(canDecideHierarchyRequest(ctx({ isHR: true }), teamLeadReq)).toBe(true);
      expect(canDecideHierarchyRequest(ctx({ isAdmin: true }), teamLeadReq)).toBe(false);
      expect(canDecideHierarchyRequest(ctx({ heads: ['d2'] }), teamLeadReq)).toBe(false);
    });

    it('addition: the destination Manager, HR, Admin and Super Admin decide; the old department Manager does not', () => {
      expect(canDecideHierarchyRequest(ctx({ isAdmin: true }), moveReq)).toBe(true);
      expect(canDecideHierarchyRequest(ctx({ isHR: true }), moveReq)).toBe(true);
      expect(canDecideHierarchyRequest(ctx({ heads: ['d1'] }), moveReq)).toBe(true);
      expect(canDecideHierarchyRequest(ctx({ heads: ['d2'] }), moveReq)).toBe(false);
    });

    it('nobody decides their own request or a request about themselves', () => {
      expect(canDecideHierarchyRequest(ctx({ id: 'admin', isHR: true }), teamLeadReq)).toBe(false);
      expect(canDecideHierarchyRequest(ctx({ id: 'other', isAdmin: true }), moveReq)).toBe(false);
    });

    it('Pending approvals keeps only what this approver may decide, with labels', async () => {
      const rows = [
        { id: 'a', ...teamLeadReq, status: 'PENDING_APPROVAL' },
        { id: 'b', ...moveReq, status: 'PENDING_APPROVAL' },
        { id: 'c', requestType: 'DESIGNATION_CHANGE', status: 'PENDING_ADMIN_APPROVAL' },
      ];
      const forSuperAdmin = await service.filterForApprover('sa', rows);
      expect(forSuperAdmin.map((r: any) => r.id)).toEqual(['b', 'c']);
      expect(forSuperAdmin[0]).toMatchObject({ kind: 'DEPARTMENT_MOVE', requestTypeLabel: 'Department move' });
      const forHr = await service.filterForApprover('hr', rows);
      expect(forHr.map((r: any) => r.id)).toEqual(['a', 'b', 'c']);
      const forMgrD1 = await service.filterForApprover('mgrD1', rows);
      expect(forMgrD1.map((r: any) => r.id)).toEqual(['a', 'b', 'c']);
      const forMgrD2 = await service.filterForApprover('mgrD2', rows);
      expect(forMgrD2.map((r: any) => r.id)).toEqual(['c']);
    });
  });

  describe('approve and reject', () => {
    const pendingTeamLead = () => ({
      id: 'req1', requestType: 'TEAM_LEAD_ASSIGNMENT', status: 'PENDING_APPROVAL', requestedById: 'admin', targetUserId: 'emp',
      changes: [{ kind: 'TEAM_LEAD', departmentId: 'd1', teamId: 't1', teamName: 'Frontend', userName: 'Eve' }],
    });
    const pendingMove = () => ({
      id: 'req2', requestType: 'DEPARTMENT_MOVE', status: 'PENDING_APPROVAL', requestedById: 'mgrD1', targetUserId: 'other',
      changes: [{ kind: 'DEPARTMENT_MOVE', departmentId: 'd1', fromDepartmentId: 'd2', toDepartmentId: 'd1', fromDepartmentName: 'Sales', toDepartmentName: 'Design', userName: 'Olu' }],
    });

    it('approving a team lead request sets the team lead through the teams service', async () => {
      const result: any = await service.approve(pendingTeamLead(), users.mgrD1);
      expect(teams.applyApprovedTeamLead).toHaveBeenCalledWith('t1', 'emp');
      expect(prisma.employeeProfileChangeRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'req1', status: 'PENDING_APPROVAL' },
        data: expect.objectContaining({ status: 'APPROVED', adminApproverId: 'mgrD1' }),
      }));
      expect(result.status).toBe('APPROVED');
      expect(notified()).toEqual(['admin', 'emp']);
    });

    it('a plain Admin cannot approve a team lead request', async () => {
      await expect(service.approve(pendingTeamLead(), users.admin)).rejects.toThrow(ForbiddenException);
      await expect(service.approve(pendingTeamLead(), users.sa)).rejects.toThrow(ForbiddenException);
      expect(teams.applyApprovedTeamLead).not.toHaveBeenCalled();
    });

    it.each(['sa', 'admin', 'hr'])('%s can approve a move; the department changes through the users service', async (who) => {
      await service.approve(pendingMove(), users[who]);
      expect(usersService.update).toHaveBeenCalledWith('other', { departmentId: 'd1' }, who);
    });

    it('the destination Manager approves; the old department Manager cannot', async () => {
      const req = { ...pendingMove(), requestedById: 'admin' };
      await expect(service.approve(req, users.mgrD2)).rejects.toThrow(ForbiddenException);
      await service.approve(req, users.mgrD1);
      expect(usersService.update).toHaveBeenCalledWith('other', { departmentId: 'd1' }, 'mgrD1');
    });

    it('after approval the department Team Leads get one record notice each', async () => {
      await service.approve(pendingMove(), users.hr);
      expect(notified()).toEqual(['lead1', 'lead2', 'mgrD1', 'other']);
      const leadCall = notifications.sendNotification.mock.calls.find((c: any[]) => c[0] === 'lead1');
      expect(leadCall[2]).toMatchObject({ title: 'New member in Design', message: expect.stringContaining('For your record') });
    });

    it('a person with no department joins on approval', async () => {
      const req = { ...pendingMove(), targetUserId: 'loner', changes: [{ kind: 'DEPARTMENT_MOVE', departmentId: 'd1', toDepartmentId: 'd1', toDepartmentName: 'Design', userName: 'Lin' }] };
      await service.approve(req, users.hr);
      expect(usersService.update).toHaveBeenCalledWith('loner', { departmentId: 'd1' }, 'hr');
    });

    it('puts the request back to pending when applying fails', async () => {
      usersService.update.mockRejectedValue(new ConflictException('Use Transfer'));
      await expect(service.approve(pendingMove(), users.admin)).rejects.toThrow('Use Transfer');
      expect(prisma.employeeProfileChangeRequest.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'req2' }, data: expect.objectContaining({ status: 'PENDING_APPROVAL' }),
      }));
    });

    it('refuses to apply a move when the person already changed department', async () => {
      users.other.departmentId = 'd3';
      try {
        await expect(service.approve(pendingMove(), users.admin)).rejects.toThrow('changed department');
        expect(usersService.update).not.toHaveBeenCalled();
      } finally {
        users.other.departmentId = 'd2';
      }
    });

    it('a request another approver already decided is refused', async () => {
      prisma.employeeProfileChangeRequest.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.approve(pendingMove(), users.admin)).rejects.toThrow('already been processed');
      expect(usersService.update).not.toHaveBeenCalled();
    });

    it('reject records the decision and tells the requester', async () => {
      await service.reject(pendingMove(), users.hr, ' not now ');
      expect(prisma.employeeProfileChangeRequest.update).toHaveBeenCalledWith({
        where: { id: 'req2' },
        data: expect.objectContaining({ status: 'REJECTED', rejectionReason: 'not now', adminApproverId: 'hr', adminDecision: 'REJECTED' }),
      });
      expect(notified()).toEqual(['mgrD1']);
      expect(usersService.update).not.toHaveBeenCalled();
    });

    it('the shared approve/reject routes hand these requests over', async () => {
      const crPrisma: any = { employeeProfileChangeRequest: { findUnique: jest.fn().mockResolvedValue(pendingMove()) } };
      const cr = new ChangeRequestsService(crPrisma, {} as any, {} as any, {} as any, {} as any, service);
      await cr.approveChangeRequest('req2', users.admin);
      expect(usersService.update).toHaveBeenCalledWith('other', { departmentId: 'd1' }, 'admin');
      crPrisma.employeeProfileChangeRequest.findUnique.mockResolvedValue(pendingTeamLead());
      await cr.rejectChangeRequest('req1', users.hr, 'no');
      expect(prisma.employeeProfileChangeRequest.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'REJECTED' }) }));
    });
  });

  describe('department pending requests', () => {
    it('lists pending requests touching the department as chips', async () => {
      prisma.employeeProfileChangeRequest.findMany.mockResolvedValue([
        { id: 'a', requestType: 'TEAM_LEAD_ASSIGNMENT', targetUserId: 'emp', requestedById: 'admin', createdAt: new Date(), changes: [{ kind: 'TEAM_LEAD', departmentId: 'd1', teamId: 't1', teamName: 'Frontend', userName: 'Eve' }] },
        { id: 'b', requestType: 'DEPARTMENT_MOVE', targetUserId: 'other', requestedById: 'admin', createdAt: new Date(), changes: [{ kind: 'DEPARTMENT_MOVE', departmentId: 'd1', fromDepartmentId: 'd2', toDepartmentId: 'd1', fromDepartmentName: 'Sales', userName: 'Olu' }] },
        { id: 'c', requestType: 'TEAM_LEAD_ASSIGNMENT', targetUserId: 'x', requestedById: 'admin', createdAt: new Date(), changes: [{ kind: 'TEAM_LEAD', departmentId: 'd9' }] },
      ]);
      const list = await service.listDepartmentPending('d1', users.sa);
      expect(list.map((r) => [r.id, r.kind])).toEqual([['a', 'TEAM_LEAD'], ['b', 'DEPARTMENT_MOVE']]);
      expect(list[0]).toMatchObject({ userId: 'emp', userName: 'Eve', teamId: 't1', teamName: 'Frontend' });
      expect(list[1]).toMatchObject({ userId: 'other', fromDepartmentName: 'Sales' });
    });

    it('refuses a Manager outside the department and an employee', async () => {
      await expect(service.listDepartmentPending('d1', users.mgrD2)).rejects.toThrow(ForbiddenException);
      await expect(service.listDepartmentPending('d1', users.emp)).rejects.toThrow(ForbiddenException);
    });
  });
});

describe('TeamsService team-lead request rules', () => {
  const prisma: any = {
    team: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({ id: 't1', teamLeadId: 'u1' }) },
    user: { findUnique: jest.fn() },
    userDepartmentMembership: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const teams = new TeamsService(prisma, new AccessPolicyService(prisma));

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.team.findUnique.mockResolvedValue({ id: 't1', name: 'Frontend', isActive: true, departmentId: 'd1', teamLeadId: null });
  });

  it('sets the team lead for a department member without touching their role', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', isActive: true, departmentId: 'd1' });
    await teams.applyApprovedTeamLead('t1', 'u1');
    expect(prisma.team.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't1' }, data: { teamLeadId: 'u1' } }));
  });

  it('refuses someone outside the department, and the current lead', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', isActive: true, departmentId: 'd2' });
    await expect(teams.checkTeamLeadCandidate('t1', 'u1')).rejects.toThrow("team's department");
    prisma.team.findUnique.mockResolvedValue({ id: 't1', isActive: true, departmentId: 'd1', teamLeadId: 'u1' });
    await expect(teams.checkTeamLeadCandidate('t1', 'u1')).rejects.toThrow('already leads');
    expect(prisma.team.update).not.toHaveBeenCalled();
  });
});
