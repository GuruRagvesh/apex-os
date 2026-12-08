import { ForbiddenException } from '@nestjs/common';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';

/**
 * Block / unblock rule (product owner, 2026-11-25, canvas board 12):
 * own tickets for everyone (interns included); Team Lead also their team;
 * Manager in scope and below Manager; Admin below Admin; Super Admin anything.
 */
describe('assertCanBlockTicket', () => {
  const roles: Record<string, string> = {
    intern: 'INTERN', emp: 'EMPLOYEE', tl: 'TEAM_LEAD', mgr: 'MANAGER', admin: 'ADMIN', admin2: 'ADMIN', sa: 'SUPER_ADMIN',
  };
  const prisma: any = {
    user: { findUnique: jest.fn(async ({ where }: any) => ({ role: { name: roles[where.id] } })) },
    ticket: { count: jest.fn(async () => 1) },
  };
  const service = new TicketAccessService(prisma, new AccessPolicyService(prisma), {} as any);
  // Scope is mocked: true unless a test turns it off.
  let inScope = true;
  (service as any).isTicketInUserScope = jest.fn(async () => inScope);

  const user = (id: string) => ({ id, role: { name: roles[id] } });
  const ticketOf = (ownerId: string, createdById = ownerId) => ({ id: 't1', assignedToId: ownerId, createdById, assignees: [] });
  const ok = (u: string, t: any) => expect(service.assertCanBlockTicket(user(u), t)).resolves.toBeUndefined();
  const no = (u: string, t: any) => expect(service.assertCanBlockTicket(user(u), t)).rejects.toBeInstanceOf(ForbiddenException);

  beforeEach(() => { inScope = true; });

  it('interns and employees may block their own tickets only', async () => {
    await ok('intern', ticketOf('intern'));
    await no('intern', ticketOf('emp'));
    await ok('emp', ticketOf('emp'));
    await no('emp', ticketOf('intern'));
  });

  it('a team lead may block team tickets, not tickets outside the team', async () => {
    await ok('tl', ticketOf('emp'));
    inScope = false;
    await no('tl', ticketOf('emp'));
  });

  it('a manager may block in-scope tickets of people below Manager', async () => {
    await ok('mgr', ticketOf('tl'));
    await no('mgr', ticketOf('admin'));
    inScope = false;
    await no('mgr', ticketOf('emp'));
  });

  it('an admin may block tickets of people below Admin, not other admins or the super admin', async () => {
    await ok('admin', ticketOf('mgr'));
    await no('admin', ticketOf('admin2'));
    await no('admin', ticketOf('sa'));
    await ok('admin', ticketOf('admin'));
  });

  it('the super admin may block any ticket', async () => {
    await ok('sa', ticketOf('admin'));
    inScope = false;
    await ok('sa', ticketOf('intern'));
  });
});
