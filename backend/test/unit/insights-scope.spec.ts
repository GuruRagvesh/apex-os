import { ForbiddenException } from '@nestjs/common';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';

const viewer = (role: string, extra: Record<string, unknown> = {}) => ({
  id: `${role.toLowerCase()}-1`,
  role: { name: role },
  departmentId: 'home-dept',
  isHR: false,
  ...extra,
});

function build() {
  const prisma = {
    hierarchyAssignment: { findMany: jest.fn().mockResolvedValue([]) },
    team: { findMany: jest.fn().mockResolvedValue([]) },
    organizationReportingLine: { findMany: jest.fn().mockResolvedValue([]) },
    managerDeptAccess: { findMany: jest.fn().mockResolvedValue([]) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const hierarchy = new OperationalHierarchyScopeService(prisma as any);
  return { prisma, hierarchy, scope: new InsightsScopeService(hierarchy) };
}

describe('InsightsScopeService', () => {
  it('an employee or intern sees only themself, and only on "My attendance"', async () => {
    const { scope, prisma } = build();
    for (const role of ['EMPLOYEE', 'INTERN']) {
      const s = await scope.resolve(viewer(role));
      expect(s).toEqual({ audience: 'SELF', viewerId: `${role.toLowerCase()}-1`, userIds: [`${role.toLowerCase()}-1`] });
      expect(() => scope.assertTeamOrCompany(s)).toThrow(ForbiddenException);
    }
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('a team lead sees everyone below them and nobody else', async () => {
    const { scope, prisma } = build();
    prisma.organizationReportingLine.findMany
      .mockResolvedValueOnce([{ subjectUserId: 'e-1', departmentId: null, subject: { departmentId: 'home-dept', role: { name: 'EMPLOYEE' }, departmentMemberships: [] } }])
      .mockResolvedValue([]);
    prisma.user.findMany.mockResolvedValue([{ id: 'e-1' }, { id: 'e-2' }]);

    const s = await scope.resolve(viewer('TEAM_LEAD'));
    expect(s).toEqual({ audience: 'TEAM', viewerId: 'team_lead-1', userIds: ['e-1', 'e-2'], currentReportsOnly: true });
    expect(scope.rowUserFilter(s)).toEqual({ userId: { in: ['e-1', 'e-2'] } });
  });

  it('a manager follows the whole chain below them', async () => {
    const { scope, prisma } = build();
    prisma.organizationReportingLine.findMany
      .mockResolvedValueOnce([{ subjectUserId: 'lead-1', departmentId: null, subject: { departmentId: 'd-1', role: { name: 'EMPLOYEE' }, departmentMemberships: [] } }])
      .mockResolvedValueOnce([{ subjectUserId: 'e-9', departmentId: null, subject: { departmentId: 'd-1', role: { name: 'EMPLOYEE' }, departmentMemberships: [] } }])
      .mockResolvedValue([]);
    prisma.user.findMany.mockResolvedValue([{ id: 'lead-1' }, { id: 'e-9' }]);

    const s = await scope.resolve(viewer('MANAGER'));
    expect(s).toMatchObject({ audience: 'TEAM', userIds: ['lead-1', 'e-9'] });
    // Second level of the chain was walked.
    expect(prisma.organizationReportingLine.findMany).toHaveBeenCalledTimes(3);
  });

  it('team views exclude inactive and system accounts (enforced in the shared hierarchy query)', async () => {
    const { scope, prisma } = build();
    prisma.organizationReportingLine.findMany
      .mockResolvedValueOnce([{ subjectUserId: 'e-1', departmentId: null, subject: { departmentId: 'home-dept', role: { name: 'EMPLOYEE' }, departmentMemberships: [] } }])
      .mockResolvedValue([]);
    await scope.resolve(viewer('TEAM_LEAD'));
    expect(prisma.organizationReportingLine.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ subject: { isActive: true, isSystemAccount: false } }),
    }));
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ isActive: true, isSystemAccount: false }),
    }));
  });

  it('HR (a flag on any role) and admins see the company, without asking the hierarchy', async () => {
    const { scope, prisma } = build();
    for (const v of [viewer('ADMIN'), viewer('SUPER_ADMIN'), viewer('EMPLOYEE', { isHR: true }), viewer('MANAGER', { isHR: true })]) {
      const s = await scope.resolve(v);
      expect(s.audience).toBe('COMPANY');
    }
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('the company view excludes system accounts only: every role counts, including admins, and people who have left count for the days they worked', async () => {
    const { scope } = build();
    const s = await scope.resolve(viewer('ADMIN'));
    expect(scope.rowUserFilter(s)).toEqual({ user: { isSystemAccount: false } });
    const where = JSON.stringify(scope.rowUserFilter(s));
    expect(where).not.toContain('isActive');
    expect(where).not.toContain('role');
  });

  it("honours an admin's top-bar department the way existing services do", async () => {
    const { scope } = build();
    const s = await scope.resolve(viewer('ADMIN', { viewDepartmentId: 'd-7' }));
    expect(s).toMatchObject({ audience: 'COMPANY', departmentId: 'd-7' });
    expect(scope.rowUserFilter(s)).toEqual({
      user: {
        isSystemAccount: false,
        OR: [{ departmentId: 'd-7' }, { managedDepts: { some: { departmentId: 'd-7' } } }, { id: 'admin-1' }],
      },
    });
  });

  it('HR is not narrowed by a top-bar department (only admins have one)', async () => {
    const { scope } = build();
    const s = await scope.resolve(viewer('EMPLOYEE', { isHR: true, viewDepartmentId: 'd-7' }));
    expect(s).toMatchObject({ audience: 'COMPANY', departmentId: null });
  });
});
