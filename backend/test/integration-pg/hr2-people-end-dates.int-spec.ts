/**
 * People -> Upcoming: probation and contract/internship end dates (owner,
 * 9 Dec 2026), against real PostgreSQL. The chip counts equal the same rule
 * counted with plain SQL, the "Not recorded" counts equal SQL, and the dates
 * really round-trip through the new columns. Nothing is written by the read.
 *
 * "Today" is 2026-12-04; Upcoming runs to 2027-01-03. People (synthetic):
 *   HR   HR employee, full-time, nothing needed
 *   P1   on probation, ends 2026-12-10           -> Probation ending
 *   P2   on probation, ends 2027-03-01           -> outside the window
 *   P3   on probation, no end date                -> Not recorded (probation)
 *   I1   intern, contract ends 2026-12-31         -> Internships / contracts ending
 *   I2   intern, no end date                      -> Not recorded (contract)
 *   C1   "Contract" type, no end date             -> Not recorded (contract)
 *   L1   left 2026-08-31, probation end on record -> never counted
 *   T1   Testing department, probation end in window -> never counted
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { OperationalHierarchyScopeService } from '../../src/common/services/operational-hierarchy-scope.service';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrPeopleService } from '../../src/modules/platform/hr-analytics/people/hr-people.service';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const TODAY = '2026-12-04';
const UNTIL = '2027-01-03';
const DA = 'd-hr2e-alpha';
const DT = 'd-hr2e-testing';
const P = (s: string) => `u-hr2e-${s}`;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
type Seed = { role: string; dept: string; joined: string; left?: string; type?: string; isHR?: boolean; probation?: boolean; probationEnds?: string; contractEnds?: string };
const PEOPLE: Record<string, Seed> = {
  [P('hr')]: { role: 'EMPLOYEE', dept: DA, joined: '2021-03-01', isHR: true },
  [P('p1')]: { role: 'EMPLOYEE', dept: DA, joined: '2026-06-10', probation: true, probationEnds: '2026-12-10' },
  [P('p2')]: { role: 'EMPLOYEE', dept: DA, joined: '2026-09-01', probation: true, probationEnds: '2027-03-01' },
  [P('p3')]: { role: 'EMPLOYEE', dept: DA, joined: '2026-10-01', probation: true },
  [P('i1')]: { role: 'INTERN', dept: DA, joined: '2026-07-01', type: 'Intern', contractEnds: '2026-12-31' },
  [P('i2')]: { role: 'INTERN', dept: DA, joined: '2026-08-01', type: 'Intern' },
  [P('c1')]: { role: 'EMPLOYEE', dept: DA, joined: '2026-05-01', type: 'Contract' },
  [P('l1')]: { role: 'EMPLOYEE', dept: DA, joined: '2026-03-01', left: '2026-08-31', probation: true, probationEnds: '2026-12-12' },
  [P('t1')]: { role: 'EMPLOYEE', dept: DT, joined: '2026-06-01', probation: true, probationEnds: '2026-12-20' },
};

describe('People: probation and contract end dates (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let people: HrPeopleService;
  const hr = { id: P('hr'), role: { name: 'EMPLOYEE' }, isHR: true, departmentId: DA };
  /** Employed today, not a system account, not in Testing: the People tab's base rule. */
  const HERE = `u."isSystemAccount" = false AND (d.name IS NULL OR d.name <> 'Testing')
    AND u."joiningDate" <= DATE '${TODAY}' AND (u."lastWorkingDate" IS NULL OR u."lastWorkingDate" >= DATE '${TODAY}')`;
  const ON_PROBATION = `EXISTS (SELECT 1 FROM employment_periods ep WHERE ep."userId" = u.id AND ep."probationStatus" = 'PROBATION'
    AND ep."startDate" <= DATE '${TODAY}' AND (ep."endDate" IS NULL OR ep."endDate" >= DATE '${TODAY}'))`;
  const count = async (where: string) => {
    const rows: any[] = await prisma.$queryRawUnsafe(`
      SELECT count(*)::int AS n FROM users u LEFT JOIN departments d ON d.id = u."departmentId" LEFT JOIN roles r ON r.id = u."roleId"
      WHERE ${HERE} AND ${where}`);
    return rows[0].n as number;
  };
  const isIntern = `(r.name = 'INTERN' OR u."employmentType" ILIKE '%intern%')`;
  const isFullTime = `(u."employmentType" IS NULL OR btrim(u."employmentType") = '' OR u."employmentType" ~* '^full[ -]*time$')`;

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE exit_cases, employment_periods, hierarchy_assignments, organization_reporting_lines, manager_dept_access,
        app_settings, operational_events, users, roles, departments RESTART IDENTITY CASCADE
    `);
    await prisma.department.createMany({ data: [{ id: DA, name: 'HR2E Alpha' }, { id: DT, name: 'Testing' }] as any });
    const roleIds: Record<string, string> = {};
    for (const [name, level] of [['SUPER_ADMIN', 0], ['ADMIN', 1], ['MANAGER', 2], ['TEAM_LEAD', 3], ['EMPLOYEE', 4], ['INTERN', 5]] as const) {
      roleIds[name] = (await prisma.role.create({ data: { id: `r-hr2e-${name.toLowerCase()}`, name, level } as any })).id;
    }
    for (const [id, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: {
          id, roleId: roleIds[p.role], name: id.replace('u-hr2e-', 'Person '), departmentId: p.dept, email: `${id}@integration.invalid`, password: 'x',
          isHR: p.isHR === true, isActive: true, joiningDate: d(p.joined), lastWorkingDate: p.left ? d(p.left) : null,
          employmentType: p.type ?? 'Full-time',
          probationEndsOn: p.probationEnds ? d(p.probationEnds) : null, contractEndsOn: p.contractEnds ? d(p.contractEnds) : null,
        } as any,
      });
      await prisma.employmentPeriod.create({
        data: { id: `ep-${id}`, userId: id, startDate: d(p.joined), endDate: p.left ? d(p.left) : null, endReason: p.left ? 'RESIGNATION' : null, startReason: 'NEW_HIRE', probationStatus: p.probation ? 'PROBATION' : 'CONFIRMED' } as any,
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

  it('the dates are stored as nullable columns and read back as entered', async () => {
    const p1 = await prisma.user.findUnique({ where: { id: P('p1') }, select: { probationEndsOn: true, contractEndsOn: true } });
    expect(p1).toEqual({ probationEndsOn: d('2026-12-10'), contractEndsOn: null });
  });

  it('chip counts equal SQL: endings in the next 30 days among people here today', async () => {
    const before = { users: await prisma.user.count(), events: await prisma.operationalEvent.count() };
    const data = await people.people(hr);
    const sqlProbation = await count(`u."probationEndsOn" BETWEEN DATE '${TODAY}' AND DATE '${UNTIL}'`);
    const sqlContract = await count(`u."contractEndsOn" BETWEEN DATE '${TODAY}' AND DATE '${UNTIL}'`);
    expect(data.upcoming.counts.probationEnd).toBe(sqlProbation);
    expect(data.upcoming.counts.contractEnd).toBe(sqlContract);
    expect([sqlProbation, sqlContract]).toEqual([1, 1]);
    expect(data.upcoming.events.filter((e) => e.kind === 'probationEnd').map((e) => e.personId)).toEqual([P('p1')]);
    expect(data.upcoming.events.filter((e) => e.kind === 'contractEnd').map((e) => e.personId)).toEqual([P('i1')]);
    expect({ users: await prisma.user.count(), events: await prisma.operationalEvent.count() }).toEqual(before);
  });

  it('"Not recorded" counts equal SQL: on probation without a probation end, intern or non-full-time without a contract end', async () => {
    const data = await people.people(hr);
    const sqlProbation = await count(`NOT ${isIntern} AND ${ON_PROBATION} AND u."probationEndsOn" IS NULL`);
    const sqlContract = await count(`(${isIntern} OR (NOT ${ON_PROBATION} AND NOT ${isFullTime})) AND u."contractEndsOn" IS NULL`);
    expect(data.upcoming.notRecorded).toEqual({ probationEnds: sqlProbation, contractEnds: sqlContract });
    expect(data.upcoming.notRecorded).toEqual({ probationEnds: 1, contractEnds: 2 });
    expect(data.upcoming.notAvailable).toEqual([]);
  });
});
