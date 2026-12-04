/**
 * HR Management scope against real PostgreSQL: the "Testing" department and
 * system accounts are never counted; a manager counts only their team; a
 * manager with no team counts nobody; employees are refused; nothing is written.
 *
 * People (synthetic):
 *   ADM admin (no department) · HR employee with the HR flag (Alpha) · MGR manager (Alpha)
 *   MGR2 manager (Beta, leads nobody) · TL team lead (Beta) · E1 employee (Alpha)
 *   E2 employee (Testing) · E3 employee (no department) · LEFT employee (Alpha, inactive)
 *   SYS system account (Alpha)
 * MGR has hierarchy assignments over E1 and E2 (E2 is in Testing, so it drops out).
 *
 *   COMPANY            = ADM HR MGR MGR2 TL E1 E3 LEFT       = 8
 *   COMPANY, top bar Alpha = Alpha members HR MGR E1 LEFT   = 4
 *   TEAM (MGR)         = E1                                 = 1
 *   TEAM (MGR2)        = nobody                             = 0
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const DA = 'd-hr1-alpha';
const DB = 'd-hr1-beta';
const DT = 'd-hr1-testing';
const P = (s: string) => `u-hr1-${s}`;
const PEOPLE: Record<string, { role: string; dept: string | null; isHR?: boolean; active?: boolean; system?: boolean }> = {
  [P('adm')]: { role: 'ADMIN', dept: null },
  [P('hr')]: { role: 'EMPLOYEE', dept: DA, isHR: true },
  [P('mgr')]: { role: 'MANAGER', dept: DA },
  [P('mgr2')]: { role: 'MANAGER', dept: DB },
  [P('tl')]: { role: 'TEAM_LEAD', dept: DB },
  [P('e1')]: { role: 'EMPLOYEE', dept: DA },
  [P('e2')]: { role: 'EMPLOYEE', dept: DT },
  [P('e3')]: { role: 'EMPLOYEE', dept: null },
  [P('left')]: { role: 'EMPLOYEE', dept: DA, active: false },
  [P('sys')]: { role: 'EMPLOYEE', dept: DA, system: true },
};

describe('HR Management scope (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let scope: HrScopeService;
  let access: HrAccessService;
  const viewer = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    role: { name: PEOPLE[id].role },
    isHR: PEOPLE[id].isHR === true,
    departmentId: PEOPLE[id].dept,
    ...extra,
  });
  const count = async (v: any) => prisma.user.count({ where: scope.userWhere(await scope.resolve(v)) });
  const rowCounts = async () => ({
    users: await prisma.user.count(),
    settings: await prisma.appSetting.count(),
    events: await prisma.operationalEvent.count(),
  });

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);

    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE hierarchy_assignments, organization_reporting_lines, manager_dept_access, app_settings,
        operational_events, users, roles, departments RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'HR1 Alpha' }, { id: DB, name: 'HR1 Beta' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-hr1-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id,
          roleId: roleIds[p.role],
          name: id.replace('u-hr1-', 'Person '),
          departmentId: p.dept,
          email: `${id}@integration.invalid`,
          password: 'x',
          isHR: p.isHR === true,
          isActive: p.active !== false,
          isSystemAccount: p.system === true,
        } as any,
      });
    }
    for (const subject of [P('e1'), P('e2')]) {
      await prisma.hierarchyAssignment.create({
        data: { id: `ha-hr1-${subject}`, scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: subject, assigneeUserId: P('mgr'), effectiveFrom: new Date('2026-01-01T00:00:00Z') } as any,
      });
    }
    await prisma.appSetting.create({
      data: { key: 'feature_flags', value: { 'analytics.hrManagement': true, 'analytics.hrManagement.people': true } } as any,
    });

    scope = new HrScopeService(new OperationalHierarchyScopeService(prisma));
    access = new HrAccessService(new FeatureFlagsService(prisma), scope, prisma);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('company view: everyone but system accounts and the Testing department, leavers included', async () => {
    for (const id of [P('adm'), P('hr')]) expect(await count(viewer(id))).toBe(8);
  });

  it("an admin's top-bar department narrows to its members", async () => {
    expect(await count(viewer(P('adm'), { viewDepartmentId: DA }))).toBe(4);
  });

  it('a manager counts only their team, never someone in Testing', async () => {
    expect(await count(viewer(P('mgr')))).toBe(1);
  });

  it('a manager who leads nobody counts nobody', async () => {
    expect(await count(viewer(P('mgr2')))).toBe(0);
  });

  it('the tab endpoint: switched-on tab works by scope, employees are refused, nothing is written', async () => {
    const before = await rowCounts();
    expect(await access.tab(viewer(P('hr')), 'people')).toEqual({ tab: 'people', scope: 'COMPANY', peopleInScope: 8 });
    expect(await access.tab(viewer(P('mgr')), 'people')).toEqual({ tab: 'people', scope: 'TEAM', peopleInScope: 1 });
    await expect(access.tab(viewer(P('e1')), 'people')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(access.tab(viewer(P('hr')), 'attendance')).rejects.toThrow(); // switched off: 404
    expect(await access.access(viewer(P('e1')))).toMatchObject({ visible: false, scope: 'NONE' });
    expect(await rowCounts()).toEqual(before);
  });
});
