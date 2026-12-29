import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { TicketsService } from '../../src/modules/operations/tickets/tickets.service';

// GET /tickets/assignable-people: the ticket page's "Change assignee" list.
describe('TicketsService.getAssignablePeople', () => {
  const findMany = jest.fn();
  const service: TicketsService = Object.create(TicketsService.prototype);
  Object.assign(service as any, {
    prisma: { user: { findMany } },
    ticketAccess: { assignableDepartmentIds: jest.fn(async (u: any) => u.departments ?? []) },
  });
  beforeEach(() => findMany.mockReset().mockResolvedValue([{ id: 'p1', name: 'Person One', role: { name: 'EMPLOYEE' } }]));
  const whereFor = async (user: any) => {
    await service.getAssignablePeople(user);
    return findMany.mock.calls[0][0];
  };

  it('an Admin gets every active person, with no page limit', async () => {
    const query = await whereFor({ id: 'a', role: { name: 'ADMIN' } });
    expect(query.where).toEqual({ isActive: true, isSystemAccount: false });
    expect(query.take).toBeUndefined();
  });

  it('a lead gets the departments the save would accept; one with none, only themselves', async () => {
    expect((await whereFor({ id: 'm', role: { name: 'MANAGER' }, departments: ['d1', 'd2'] })).where).toEqual({ isActive: true, isSystemAccount: false, departmentId: { in: ['d1', 'd2'] } });
    findMany.mockClear();
    expect((await whereFor({ id: 'm', role: { name: 'MANAGER' } })).where).toEqual({ isActive: true, isSystemAccount: false, id: 'm' });
  });

  it('an employee gets only themselves, and rows hold three fields', async () => {
    expect((await whereFor({ id: 'e', role: { name: 'EMPLOYEE' } })).where).toEqual({ isActive: true, isSystemAccount: false, id: 'e' });
    expect(await service.getAssignablePeople({ id: 'e', role: { name: 'EMPLOYEE' } })).toEqual([{ id: 'p1', name: 'Person One', role: 'EMPLOYEE' }]);
  });
});

describe('TicketsService.getHistory', () => {
  it('names the people in assignee changes, whoever they are, and leaves other rows alone', async () => {
    const service: TicketsService = Object.create(TicketsService.prototype);
    Object.assign(service as any, {
      prisma: {
        ticket: { findFirst: async () => ({ id: 't' }) },
        ticketHistory: { findMany: async () => [
          { id: 'h1', field: 'assignedToId', oldValue: 'left', newValue: 'gone' },
          { id: 'h2', field: 'status', oldValue: 'OPEN', newValue: 'DONE' },
        ] },
        user: { findMany: async () => [{ id: 'left', name: 'Former Person' }] },
      },
    });
    expect(await service.getHistory('t')).toEqual([
      { id: 'h1', field: 'assignedToId', oldValue: 'left', newValue: 'gone', oldName: 'Former Person', newName: null },
      { id: 'h2', field: 'status', oldValue: 'OPEN', newValue: 'DONE' },
    ]);
  });
});

describe('AccessPolicyService.directoryUser', () => {
  it('keeps what team lists show and drops personal and employment details', () => {
    const policy = new AccessPolicyService({} as any);
    const row = policy.directoryUser({
      id: 'u', name: 'Person', email: 'p@example.com', employeeId: 'X1', isActive: true, departmentId: 'd', currentStatus: 'WORKING', availabilityStatus: 'AUTO', availabilityExpiresAt: null,
      gender: 'F', phone: '1', personalEmail: 'x', dateOfBirth: new Date(), currentAddress: 'x', emergencyPhone: '1', bloodGroup: 'O', joiningDate: new Date(), hrNotes: 'x', accountNumber: '1', columnAddedLater: 'x',
      role: { id: 'r', name: 'EMPLOYEE', permissions: ['x'] }, department: { id: 'd', name: 'Dept', budget: 1 },
    });
    expect(row).toEqual({
      id: 'u', name: 'Person', email: 'p@example.com', employeeId: 'X1', isActive: true, departmentId: 'd', currentStatus: 'WORKING', effectiveAvailabilityStatus: 'AVAILABLE',
      role: { id: 'r', name: 'EMPLOYEE' }, department: { id: 'd', name: 'Dept' },
    });
  });
});
