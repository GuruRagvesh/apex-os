import { LeaveRoutingService } from '../../src/modules/operations/leave/leave-routing.service';

/** Comp off: Team Lead first, then the department Manager (owner, 7 Dec 2026). */
describe('comp off two-step routing', () => {
  const emp = { id: 'emp', departmentId: 'd1', teamLeadName: null, role: { name: 'EMPLOYEE', level: 5 } };
  const tl = { id: 'tl', name: 'Tia', isActive: true, isHR: false, role: { name: 'TEAM_LEAD', level: 4 } };
  const mgr = { id: 'mgr', name: 'Mo', isActive: true, isHR: false, role: { name: 'MANAGER', level: 3 } };

  const client = (hasTl: boolean) => ({
    user: {
      findUnique: jest.fn(async () => emp),
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async ({ where }: any) => {
        if (where?.role?.name === 'TEAM_LEAD') return hasTl ? [tl] : [];
        if (where?.role?.name === 'MANAGER') return [mgr];
        return [];
      }),
    },
    hierarchyAssignment: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.scope === 'DEPARTMENT' && where.role === 'TEAM_LEAD') return hasTl ? { assigneeUser: tl } : null;
        if (where.scope === 'DEPARTMENT' && where.role === 'MANAGER') return { assigneeUser: mgr };
        return null;
      }),
      findMany: jest.fn(async () => []),
    },
  });

  const svc = new LeaveRoutingService({} as any);

  it('goes to the Team Lead first when the department has one', async () => {
    const route = await svc.resolve('emp', client(true));
    expect(route.approverId).toBe('tl');
    expect(svc.isTeamLeadStep('COMP_OFF', { tier: route.tier })).toBe(true);
  });

  it('goes to the Manager at the second step', async () => {
    const route = await svc.resolve('emp', client(true), new Date(), { skipTeamLead: true });
    expect(route.approverId).toBe('mgr');
    expect(svc.atManagerStep('COMP_OFF', { tier: route.tier })).toBe(true);
  });

  it('goes straight to the Manager when there is no Team Lead', async () => {
    const route = await svc.resolve('emp', client(false));
    expect(route.approverId).toBe('mgr');
    expect(svc.isTeamLeadStep('COMP_OFF', { tier: route.tier })).toBe(false);
  });

  it('other leave types keep one approver', () => {
    expect(svc.isTeamLeadStep('ANNUAL', { tier: 'DEPT_TL' })).toBe(false);
    expect(svc.atManagerStep('ANNUAL', { tier: 'DEPT_MANAGER' })).toBe(false);
  });
});
