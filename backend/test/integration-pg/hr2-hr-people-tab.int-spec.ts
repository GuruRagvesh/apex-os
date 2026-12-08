/**
 * HR Management -> People against real PostgreSQL: Headcount equals the
 * employee list counted with plain SQL, per role, and nothing is written.
 *
 * "Today" is 2026-12-04. People (synthetic):
 *   ADM admin (Alpha, joined 2020-01-01)      HR employee with the HR flag (Alpha, 2021-03-01)
 *   MGR manager (Alpha, 2019-05-01)           E1 employee (Alpha, 2026-07-15)
 *   E2 employee (Beta, 2024-02-01)            T1 employee (Testing department: never counted)
 *   L1 employee (Alpha, 2022-01-01, left 2026-08-31)      S1 system account
 *   N1 employee with no joining date (data gap)
 * MGR manages E1 and T1 through hierarchy assignments.
 */
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrPeopleService } from '../../src/modules/platform/hr-analytics/people/hr-people.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const TODAY = '2026-12-04';
const DA = 'd-hr2-alpha';
const DB = 'd-hr2-beta';
const DT = 'd-hr2-testing';
const P = (s: string) => `u-hr2-${s}`;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const PEOPLE: Record<string, { role: string; dept: string | null; joined: string | null; left?: string; isHR?: boolean; system?: boolean }> = {
  [P('adm')]: { role: 'ADMIN', dept: DA, joined: '2020-01-01' },
  [P('hr')]: { role: 'EMPLOYEE', dept: DA, joined: '2021-03-01', isHR: true },
  [P('mgr')]: { role: 'MANAGER', dept: DA, joined: '2019-05-01' },
  [P('e1')]: { role: 'EMPLOYEE', dept: DA, joined: '2026-07-15' },
  [P('e2')]: { role: 'EMPLOYEE', dept: DB, joined: '2024-02-01' },
  [P('t1')]: { role: 'EMPLOYEE', dept: DT, joined: '2023-01-01' },
  [P('l1')]: { role: 'EMPLOYEE', dept: DA, joined: '2022-01-01', left: '2026-08-31' },
  [P('s1')]: { role: 'EMPLOYEE', dept: DA, joined: '2020-01-01', system: true },
  [P('n1')]: { role: 'EMPLOYEE', dept: DB, joined: null },
};

describe('HR Management People tab (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let people: HrPeopleService;
  const viewer = (id: string) => ({ id, role: { name: PEOPLE[id].role }, isHR: PEOPLE[id].isHR === true, departmentId: PEOPLE[id].dept });
  const rowCounts = async () => ({ users: await prisma.user.count(), settings: await prisma.appSetting.count(), events: await prisma.operationalEvent.count() });
  /** The employee list with plain SQL: employed today, not a system account, not in Testing. */
  const sqlHeadcount = async (extra = '') => {
    const rows: any[] = await prisma.$queryRawUnsafe(`
      SELECT count(*)::int AS n FROM users u LEFT JOIN departments d ON d.id = u."departmentId"
      WHERE u."isSystemAccount" = false AND (d.name IS NULL OR d.name <> 'Testing')
        AND u."joiningDate" <= DATE '${TODAY}' AND (u."lastWorkingDate" IS NULL OR u."lastWorkingDate" >= DATE '${TODAY}') ${extra}`);
    return rows[0].n as number;
  };

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE exit_cases, employment_periods, hierarchy_assignments, organization_reporting_lines, manager_dept_access,
        app_settings, operational_events, users, roles, departments RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'HR2 Alpha' }, { id: DB, name: 'HR2 Beta' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-hr2-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id, roleId: roleIds[p.role], name: id.replace('u-hr2-', 'Person '), departmentId: p.dept, email: `${id}@integration.invalid`, password: 'x',
          isHR: p.isHR === true, isActive: true, isSystemAccount: p.system === true,
          joiningDate: p.joined ? d(p.joined) : null, lastWorkingDate: p.left ? d(p.left) : null, employmentType: 'Full-time',
        } as any,
      });
    }
    for (const subject of [P('e1'), P('t1')]) {
      await prisma.hierarchyAssignment.create({
        data: { id: `ha-hr2-${subject}`, scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: subject, assigneeUserId: P('mgr'), effectiveFrom: d('2026-01-01') } as any,
      });
    }
    await prisma.appSetting.create({ data: { key: 'feature_flags', value: { 'analytics.hrManagement': true, 'analytics.hrManagement.people': true } } as any });

    const scope = new HrScopeService(new OperationalHierarchyScopeService(prisma));
    const access = new HrAccessService(new FeatureFlagsService(prisma), scope, prisma);
    const tva = { companyToday: () => TODAY, financialYearBounds: () => ({ start: d('2026-04-01') }), financialYearStartMonth: () => 4, now: () => new Date(`${TODAY}T06:00:00Z`) };
    people = new HrPeopleService(prisma, tva as any, access, scope);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('HR and admin: Headcount equals the employee list counted with SQL (5: ADM HR MGR E1 E2), the person with no dates is a data gap', async () => {
    const before = await rowCounts();
    for (const id of [P('hr'), P('adm')]) {
      const data = await people.people(viewer(id));
      expect(data.kpis.headcount).toBe(await sqlHeadcount());
      expect(data.kpis.headcount).toBe(5);
      expect(data.list.everyone.total).toBe(5);
      expect(data.kpis.netChange).toEqual({ joined: 1, left: 1, net: 0 });
      expect(data.dataGaps.find((g) => g.key === 'noDates')?.count).toBe(1);
    }
    expect(await rowCounts()).toEqual(before);
  });

  it('department filter matches SQL for that department', async () => {
    const data = await people.people(viewer(P('hr')), { departmentId: DB });
    expect(data.kpis.headcount).toBe(await sqlHeadcount(`AND u."departmentId" = '${DB}'`));
  });

  it('a manager sees only their team (E1; T1 is in Testing)', async () => {
    const data = await people.people(viewer(P('mgr')));
    expect(data.scope).toBe('TEAM');
    expect(data.kpis.headcount).toBe(1);
    expect(data.list.everyone.rows.map((r) => r.id)).toEqual([P('e1')]);
    await expect(people.csv(viewer(P('mgr')))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an employee is refused', async () => {
    await expect(people.people(viewer(P('e2')))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
