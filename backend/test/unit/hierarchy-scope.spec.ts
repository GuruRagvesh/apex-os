import { ForbiddenException } from '@nestjs/common';
import { HierarchyScopeService } from '../../src/common/services/hierarchy-scope.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { AnalyticsService } from '../../src/modules/platform/analytics/analytics.service';
import { AttendanceConsoleService } from '../../src/modules/platform/attendance/console/attendance-console.service';
import { TeamInsightsService } from '../../src/modules/platform/dashboard/team-insights.service';

// H1: HierarchyAssignment is the single authority for Manager/Team Lead scope.
// The resolver answers "who does this person supervise"; the switch keeps every
// caller on its legacy rule until it is turned on.

const AT = new Date('2026-11-02T06:00:00.000Z');
const tva = { now: () => AT } as any;

function resolver(assignments: any[], users: Array<{ id: string }> = [], flag?: boolean) {
  const prisma: any = {
    appSetting: { findUnique: jest.fn().mockResolvedValue(flag === undefined ? null : { value: { hierarchyScopeEnabled: flag } }) },
    hierarchyAssignment: { findMany: jest.fn().mockResolvedValue(assignments) },
    user: { findMany: jest.fn().mockResolvedValue(users) },
  };
  return { service: new HierarchyScopeService(prisma, tva), prisma };
}

/** A resolver double: switched on, supervising exactly `ids` (or the company). */
const scopeOn = (ids: string[], company = false) => ({
  enabled: jest.fn().mockResolvedValue(true),
  supervised: jest.fn().mockResolvedValue({ company, userIds: company ? [] : ids }),
}) as any;
const scopeOff = () => ({ enabled: jest.fn().mockResolvedValue(false), supervised: jest.fn() }) as any;

describe('HierarchyScopeService', () => {
  it('is off unless attendance_v2.hierarchyScopeEnabled is exactly true', async () => {
    expect(await resolver([]).service.enabled()).toBe(false);
    expect(await resolver([], [], false).service.enabled()).toBe(false);
    expect(await resolver([], [], true).service.enabled()).toBe(true);
  });

  it('reads only primary TL/Manager rows in force on the date', async () => {
    const { service, prisma } = resolver([]);
    await service.supervised('tl-1');
    expect(prisma.hierarchyAssignment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        assigneeUserId: 'tl-1',
        role: { in: ['TEAM_LEAD', 'MANAGER'] },
        isPrimary: true,
        effectiveFrom: { lte: AT },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: AT } }],
      },
    }));
  });

  it('a COMPANY assignment means everyone', async () => {
    const { service, prisma } = resolver([{ scope: 'COMPANY', subjectUserId: null, departmentId: null }]);
    expect(await service.supervised('m-1')).toEqual({ company: true, userIds: [] });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('EMPLOYEE subjects plus active members of DEPARTMENT assignments, never the actor', async () => {
    const { service, prisma } = resolver(
      [
        { scope: 'EMPLOYEE', subjectUserId: 'e1', departmentId: null },
        { scope: 'DEPARTMENT', subjectUserId: null, departmentId: 'd1' },
      ],
      [{ id: 'e1' }, { id: 'e2' }],
    );
    expect(await service.supervised('m-1')).toEqual({ company: false, userIds: ['e1', 'e2'] });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { isActive: true, isSystemAccount: false, id: { not: 'm-1' }, OR: [{ id: { in: ['e1'] } }, { departmentId: { in: ['d1'] } }] },
      select: { id: true },
    });
  });

  it('no assignment means nobody, without querying users', async () => {
    const { service, prisma } = resolver([]);
    expect(await service.supervised('tl-1')).toEqual({ company: false, userIds: [] });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe('ticket analytics scope under H1', () => {
  const TL = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, departmentId: 'd1' };

  function analytics(hierarchyScope: any) {
    const prisma: any = {
      managerDeptAccess: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findUnique: jest.fn().mockResolvedValue({ departmentId: 'd1' }) },
    };
    const access = new AccessPolicyService(prisma);
    const service = new AnalyticsService(prisma, {} as any, {} as any, access, tva, {} as any, hierarchyScope);
    return service as any;
  }

  it('switched on, a Team Lead sees only assigned reports, not the whole department', async () => {
    const service = analytics(scopeOn(['e1']));
    expect(await service.peopleWhere(TL)).toEqual({ where: { OR: [{ id: 'tl-1' }, { id: { in: ['e1'] } }] }, scope: 'team' });
    await expect(service.assertCanViewUser('e1', TL)).resolves.toBeUndefined();
    // Same department, not assigned: refused.
    await expect(service.assertCanViewUser('colleague', TL)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('switched on with no assignments, a Team Lead sees only themselves', async () => {
    const service = analytics(scopeOn([]));
    expect(await service.peopleWhere(TL)).toEqual({ where: { id: 'tl-1' }, scope: 'self' });
  });

  it('switched off, the legacy department rule still applies', async () => {
    const off = scopeOff();
    const service = analytics(off);
    expect(await service.peopleWhere(TL)).toEqual({ where: { OR: [{ id: 'tl-1' }, { departmentId: { in: ['d1'] } }] }, scope: 'team' });
    await expect(service.assertCanViewUser('colleague', TL)).resolves.toBeUndefined();
    expect(off.supervised).not.toHaveBeenCalled();
  });
});

describe('attendance console scope under H1', () => {
  function consoleWith(role: string, hierarchyScope: any) {
    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'me', employeeId: 'AP-1', departmentId: 'd1', role: { name: role } }),
        findMany: jest.fn().mockResolvedValue([{ id: 'legacy' }]),
      },
    };
    const access: any = { isHrOrAdmin: () => false, managedDepartmentIds: jest.fn().mockResolvedValue(['d1']) };
    const none = {} as any;
    return new AttendanceConsoleService(prisma, tva, access, none, none, none, none, none, none, hierarchyScope);
  }

  it('switched on, a Team Lead gets exactly their assigned reports', async () => {
    expect(await consoleWith('TEAM_LEAD', scopeOn(['e1', 'e2'])).resolveScope({ id: 'me' }))
      .toEqual({ userIds: ['e1', 'e2'], isHr: false, eligible: true });
  });

  it('switched on, a COMPANY-scope Manager sees everyone but is not treated as HR', async () => {
    expect(await consoleWith('MANAGER', scopeOn([], true)).resolveScope({ id: 'me' }))
      .toEqual({ userIds: null, isHr: false, eligible: true });
  });

  it('an EMPLOYEE is still refused, whatever the assignments', async () => {
    const scope = scopeOn(['e1']);
    expect(await consoleWith('EMPLOYEE', scope).resolveScope({ id: 'me' }))
      .toEqual({ userIds: [], isHr: false, eligible: false });
    expect(scope.supervised).not.toHaveBeenCalled();
  });

  it('switched off, the legacy free-text and department rule still applies', async () => {
    expect(await consoleWith('TEAM_LEAD', scopeOff()).resolveScope({ id: 'me' }))
      .toEqual({ userIds: ['legacy'], isHr: false, eligible: true });
  });
});

describe('team insights scope under H1', () => {
  it('switched on, a Team Lead population is their assigned EMPLOYEE/INTERN reports', async () => {
    const prisma: any = { user: { findMany: jest.fn().mockResolvedValue([{ id: 'e1' }]) }, team: { findMany: jest.fn() } };
    const access = new AccessPolicyService(prisma);
    const service: any = new TeamInsightsService(prisma, access, {} as any, tva, undefined, undefined, undefined, scopeOn(['e1', 'tl-2']));

    expect(await service.allowedScope({ id: 'tl-1', role: { name: 'TEAM_LEAD' } })).toEqual({ role: 'TEAM_LEAD', departmentId: null, userIds: ['e1'] });
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: {
        isActive: true,
        isSystemAccount: false,
        id: { in: ['e1', 'tl-2'], not: 'tl-1' },
        role: { name: { in: ['EMPLOYEE', 'INTERN'] } },
      },
      select: { id: true },
    });
    // The legacy Team/TeamMember source is no longer consulted.
    expect(prisma.team.findMany).not.toHaveBeenCalled();
  });
});
