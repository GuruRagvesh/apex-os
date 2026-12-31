import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';

const setup = (requests: Array<{ ticketId: string }>) => {
  const prisma: any = {
    assetRequest: { findMany: jest.fn().mockResolvedValue(requests) },
    managerDeptAccess: { findMany: jest.fn().mockResolvedValue([]) },
  };
  return { prisma, access: new TicketAccessService(prisma, new AccessPolicyService(prisma), {} as any) };
};
const employee = { id: 'emp-1', role: { name: 'EMPLOYEE' } };

describe('My tickets', () => {
  it('includes the requests I raised, which are assigned to HR, and keeps the status filter', async () => {
    const { prisma, access } = setup([{ ticketId: 't-9' }]);
    const where = JSON.stringify(await access.buildTicketWhereForUser({ mine: 'true', status: 'DONE' }, employee));
    expect(where).toContain(JSON.stringify({ OR: [{ assignedToId: 'emp-1' }, { id: { in: ['t-9'] } }] }));
    expect(where).toContain('"status":"DONE"');
    expect(prisma.assetRequest.findMany.mock.calls[0][0].where).toEqual({ employeeId: 'emp-1', ticketId: { not: null } });
  });

  it('keeps the viewer scope, so it can only narrow what they may see', async () => {
    const { access } = setup([{ ticketId: 't-9' }]);
    const scope = await access.buildTicketWhereForUser({}, employee);
    const mine = await access.buildTicketWhereForUser({ mine: 'true' }, employee);
    expect(JSON.stringify(mine)).toContain(JSON.stringify(scope));
  });

  it('is not applied unless asked for', async () => {
    const { prisma, access } = setup([]);
    await access.buildTicketWhereForUser({ status: 'DONE' }, employee);
    expect(prisma.assetRequest.findMany).not.toHaveBeenCalled();
  });
});
