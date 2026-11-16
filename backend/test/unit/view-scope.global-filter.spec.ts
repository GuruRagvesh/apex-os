import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { DepartmentsService } from '../../src/modules/core/departments/departments.service';
import { UsersService } from '../../src/modules/core/users/users.service';

// Top-bar department filter (Admin / Super Admin) as a global filter:
// page-level department filters lock to it, and people lists show the
// department's people: its members, the managers who head it, and the admin.

const superAdmin = (viewDepartmentId: string | null = null) => ({ id: 'sa', role: { name: 'SUPER_ADMIN' }, departmentId: 'ops', viewDepartmentId });

describe('page department filters lock to the top-bar department', () => {
  it('people scope: the top-bar department wins over a page department filter', async () => {
    const findMany = jest.fn(async () => [{ id: 'x' }]);
    const scope = new OperationalHierarchyScopeService({ user: { findMany } } as any);
    const result = await scope.visibleUserIds(superAdmin('ai') as any, { departmentId: 'sales' });
    expect(result.departmentId).toBe('ai');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: { not: 'sa' },
        AND: [{ OR: [{ departmentId: 'ai' }, { managedDepts: { some: { departmentId: 'ai' } } }] }],
      }),
    }));
  });

  it('people scope: the viewer is added when asked for', async () => {
    const findMany = jest.fn(async () => [{ id: 'x' }]);
    const scope = new OperationalHierarchyScopeService({ user: { findMany } } as any);
    const result = await scope.visibleUserIds(superAdmin('ai') as any, { includeSelf: true });
    expect(result.userIds).toEqual(['sa', 'x']);
  });

  it('people scope: without a top-bar department the page filter still applies', async () => {
    const findMany = jest.fn(async () => []);
    const scope = new OperationalHierarchyScopeService({ user: { findMany } } as any);
    expect((await scope.visibleUserIds(superAdmin() as any, { departmentId: 'sales' })).departmentId).toBe('sales');
  });
});

describe('people lists: the department, its heads and the admin', () => {
  it('users list: replaces the page department filter with the top-bar department', async () => {
    const findMany = jest.fn(async () => []);
    const prisma = { user: { findMany, count: jest.fn(async () => 0) } };
    const users = new UsersService(prisma as any, new AccessPolicyService({} as any), {} as any, {} as any, {} as any);
    await users.findAll({ departmentId: 'sales' }, superAdmin('ai'));
    const where = (findMany.mock.calls[0] as any)[0].where;
    expect(where.departmentId).toBeUndefined();
    expect(where.AND).toEqual([{ OR: [{ departmentId: 'ai' }, { managedDepts: { some: { departmentId: 'ai' } } }, { id: 'sa' }] }]);
  });

  it('workload people: the department, its heads and the admin; everyone again when cleared', async () => {
    const findMany = jest.fn(async () => [{ id: 'x' }, { id: 'y' }]);
    const tickets = new TicketAccessService({ user: { findMany } } as any, new AccessPolicyService({} as any), {} as any);
    await expect(tickets.visibleUserIdsForWorkload(superAdmin('ai'))).resolves.toEqual(['x', 'y']);
    expect((findMany.mock.calls[0] as any)[0].where).toEqual({
      isActive: true,
      OR: [{ departmentId: 'ai' }, { managedDepts: { some: { departmentId: 'ai' } } }, { id: 'sa' }],
    });
    await expect(tickets.visibleUserIdsForWorkload(superAdmin())).resolves.toBeNull();
  });
});

describe('Departments follow the top-bar department', () => {
  function build() {
    const findMany = jest.fn(async () => []);
    // The list also counts inactive people and active projects per department.
    const prisma = {
      department: { findMany },
      user: { groupBy: jest.fn(async () => []) },
      project: { groupBy: jest.fn(async () => []) },
    };
    return { findMany, service: new DepartmentsService(prisma as any, new AccessPolicyService({} as any)) };
  }

  it('lists only the selected department', async () => {
    const { findMany, service } = build();
    await service.findAll(superAdmin('ai'));
    expect((findMany.mock.calls[0] as any)[0].where).toEqual({ id: 'ai' });
  });

  it('still lists every department for the switcher and edit forms', async () => {
    const { findMany, service } = build();
    await service.findAll(superAdmin('ai'), true);
    expect((findMany.mock.calls[0] as any)[0].where).toEqual({});
  });
});
