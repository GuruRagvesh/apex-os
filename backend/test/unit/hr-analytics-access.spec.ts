/**
 * HR Management (Analytics): who may see it, and whom it counts. No database.
 *
 * Owner's table (build prompt Part 5, decisions of 4 Dec 2026):
 *  - Super Admin, Admin, HR flag (any role): COMPANY.
 *  - Manager, Team Lead: TEAM, the people OperationalHierarchyScopeService
 *    gives them; a manager with no team gets an empty team, never company data.
 *  - Employee, Intern: NONE; the HR endpoints answer 403.
 *  - Every switch off (the default): the endpoints answer 404 and nothing shows.
 *  - The "Testing" department is never counted (one config constant).
 */
import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { ROLES_KEY } from '../../src/shared/decorators/roles.decorator';
import { EXCLUDED_DEPARTMENT_NAMES } from '../../src/modules/platform/hr-analytics/hr-scope.constants';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrAnalyticsController } from '../../src/modules/platform/hr-analytics/hr-analytics.controller';

const user = (name: string, extra: Record<string, unknown> = {}) => ({ id: `u-${name.toLowerCase()}`, role: { name }, isHR: false, departmentId: 'd-home', ...extra });
const SUPER = user('SUPER_ADMIN');
const ADMIN = user('ADMIN');
const HR_EMPLOYEE = user('EMPLOYEE', { isHR: true });
const MANAGER = user('MANAGER');
const TEAM_LEAD = user('TEAM_LEAD');
const EMPLOYEE = user('EMPLOYEE');
const INTERN = user('INTERN');

const ALL_OFF = {
  'analytics.hrManagement': false,
  'analytics.hrManagement.people': false,
  'analytics.hrManagement.attendance': false,
  'analytics.hrManagement.assets': false,
  'selfService.myAssets': false,
};
const ALL_ON = Object.fromEntries(Object.keys(ALL_OFF).map((k) => [k, true])) as typeof ALL_OFF;

function hierarchy(teams: Record<string, string[]> = {}) {
  return { visibleUserIds: jest.fn(async (viewer: any) => ({ userIds: teams[viewer.id] ?? [] })) };
}
const flags = (map: typeof ALL_OFF) => ({ getAll: jest.fn(async () => map) });
const counting = () => ({ user: { count: jest.fn(async () => 7) } });

describe('HR scope: who counts for each role', () => {
  it('Super Admin, Admin and the HR flag get COMPANY without asking the hierarchy', async () => {
    const h = hierarchy();
    const scope = new HrScopeService(h as any);
    for (const viewer of [SUPER, ADMIN, HR_EMPLOYEE, user('MANAGER', { isHR: true })]) {
      expect(await scope.resolve(viewer)).toEqual({ kind: 'COMPANY', viewerId: viewer.id, departmentId: null });
    }
    expect(h.visibleUserIds).not.toHaveBeenCalled();
  });

  it("an admin's top-bar department narrows COMPANY; an HR non-admin's stored department does not", async () => {
    const scope = new HrScopeService(hierarchy() as any);
    expect(await scope.resolve({ ...ADMIN, viewDepartmentId: 'd-sales' })).toMatchObject({ kind: 'COMPANY', departmentId: 'd-sales' });
    expect(await scope.resolve({ ...HR_EMPLOYEE, viewDepartmentId: 'd-sales' })).toMatchObject({ kind: 'COMPANY', departmentId: null });
  });

  it('Manager and Team Lead get TEAM: exactly the people the scope helper gives them', async () => {
    const scope = new HrScopeService(hierarchy({ 'u-manager': ['a', 'b'], 'u-team_lead': ['c'] }) as any);
    expect(await scope.resolve(MANAGER)).toEqual({ kind: 'TEAM', viewerId: 'u-manager', userIds: ['a', 'b'] });
    expect(await scope.resolve(TEAM_LEAD)).toEqual({ kind: 'TEAM', viewerId: 'u-team_lead', userIds: ['c'] });
  });

  it('a manager with no team gets an empty TEAM, never company data', async () => {
    const scope = new HrScopeService(hierarchy() as any);
    const result = await scope.resolve(MANAGER);
    expect(result).toEqual({ kind: 'TEAM', viewerId: 'u-manager', userIds: [] });
    expect(scope.userWhere(result)).toMatchObject({ AND: expect.arrayContaining([{ id: { in: [] } }]) });
  });

  it('Employee and Intern get NONE; no user is refused', async () => {
    const scope = new HrScopeService(hierarchy() as any);
    expect(await scope.resolve(EMPLOYEE)).toEqual({ kind: 'NONE', viewerId: 'u-employee' });
    expect(await scope.resolve(INTERN)).toEqual({ kind: 'NONE', viewerId: 'u-intern' });
    await expect(scope.resolve(undefined)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(scope.resolve({ role: { name: 'ADMIN' } })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('kindOf answers the same without the database', () => {
    const scope = new HrScopeService(hierarchy() as any);
    expect([SUPER, ADMIN, HR_EMPLOYEE, MANAGER, TEAM_LEAD, EMPLOYEE, INTERN].map((u) => scope.kindOf(u)))
      .toEqual(['COMPANY', 'COMPANY', 'COMPANY', 'TEAM', 'TEAM', 'NONE', 'NONE']);
    expect(scope.kindOf({ id: 'x', role: 'ADMIN' })).toBe('COMPANY');
  });
});

describe('HR scope: the people filter', () => {
  const scope = new HrScopeService(hierarchy() as any);
  const notTesting = { OR: [{ departmentId: null }, { department: { is: { name: { notIn: [...EXCLUDED_DEPARTMENT_NAMES] } } } }] };

  it('the Testing department is the one excluded department', () => {
    expect([...EXCLUDED_DEPARTMENT_NAMES]).toEqual(['Testing']);
  });

  it('COMPANY: every non-system person outside Testing, leavers included', () => {
    expect(scope.userWhere({ kind: 'COMPANY', viewerId: 'v', departmentId: null })).toEqual({ AND: [{ isSystemAccount: false }, notTesting] });
  });

  it('COMPANY narrowed by the top bar: that department and the managers heading it', () => {
    expect(scope.userWhere({ kind: 'COMPANY', viewerId: 'v', departmentId: 'd1' })).toEqual({
      AND: [{ isSystemAccount: false }, notTesting, { OR: [{ departmentId: 'd1' }, { managedDepts: { some: { departmentId: 'd1' } } }] }],
    });
  });

  it('TEAM: only the given ids, still without system accounts or Testing', () => {
    expect(scope.userWhere({ kind: 'TEAM', viewerId: 'v', userIds: ['a'] })).toEqual({ AND: [{ isSystemAccount: false }, notTesting, { id: { in: ['a'] } }] });
  });

  it('NONE matches nobody', () => {
    expect(scope.userWhere({ kind: 'NONE', viewerId: 'v' })).toEqual({ id: { in: [] } });
  });
});

describe('HR access: what the sidebar may show', () => {
  const access = (map: typeof ALL_OFF, teams: Record<string, string[]> = {}) =>
    new HrAccessService(flags(map) as any, new HrScopeService(hierarchy(teams) as any), counting() as any);

  it('every switch off: nothing visible for anyone (the default)', async () => {
    for (const viewer of [SUPER, ADMIN, HR_EMPLOYEE, MANAGER, EMPLOYEE]) {
      expect(await access(ALL_OFF).access(viewer)).toEqual({
        visible: false,
        scope: expect.any(String),
        tabs: { people: false, attendance: false, assets: false },
        selfService: { myAssets: false },
        retireOldPages: false,
        retireInventory: false,
      });
    }
  });

  it('the old pages retire only with the main switch, for everyone', async () => {
    expect((await access({ ...ALL_ON, 'analytics.hrManagement': false }).access(SUPER)).retireOldPages).toBe(false);
    for (const viewer of [SUPER, MANAGER, EMPLOYEE]) expect((await access({ ...ALL_OFF, 'analytics.hrManagement': true }).access(viewer)).retireOldPages).toBe(true);
  });

  it('Inventory Management retires only when the main switch AND the Assets switch are on', async () => {
    const main = { ...ALL_OFF, 'analytics.hrManagement': true };
    for (const viewer of [SUPER, HR_EMPLOYEE, MANAGER, EMPLOYEE]) {
      expect(await access(main).access(viewer)).toMatchObject({ retireOldPages: true, retireInventory: false });
      expect(await access({ ...main, 'analytics.hrManagement.assets': true }).access(viewer)).toMatchObject({ retireOldPages: true, retireInventory: true });
      expect(await access({ ...ALL_ON, 'analytics.hrManagement': false }).access(viewer)).toMatchObject({ retireOldPages: false, retireInventory: false });
    }
  });

  it('tab switches without the main switch show nothing', async () => {
    const result = await access({ ...ALL_ON, 'analytics.hrManagement': false }).access(SUPER);
    expect(result.visible).toBe(false);
    expect(result.tabs).toEqual({ people: false, attendance: false, assets: false });
    expect(result.selfService.myAssets).toBe(true);
  });

  it('main switch plus one tab: only that tab', async () => {
    const result = await access({ ...ALL_OFF, 'analytics.hrManagement': true, 'analytics.hrManagement.people': true }).access(MANAGER);
    expect(result).toMatchObject({ visible: true, scope: 'TEAM', tabs: { people: true, attendance: false, assets: false } });
  });

  it('all on: employees and interns still see no HR Management, but do see My assets', async () => {
    for (const viewer of [EMPLOYEE, INTERN]) {
      expect(await access(ALL_ON).access(viewer)).toEqual({
        visible: false,
        scope: 'NONE',
        tabs: { people: false, attendance: false, assets: false },
        selfService: { myAssets: true },
        retireOldPages: true,
        retireInventory: true,
      });
    }
  });

  it('all on: company viewers see all three tabs; team viewers see People and Attendance, not Assets (manager step not approved)', async () => {
    for (const [viewer, kind] of [[SUPER, 'COMPANY'], [ADMIN, 'COMPANY'], [HR_EMPLOYEE, 'COMPANY'], [MANAGER, 'TEAM'], [TEAM_LEAD, 'TEAM']] as const) {
      expect(await access(ALL_ON).access(viewer)).toEqual({
        visible: true,
        scope: kind,
        tabs: { people: true, attendance: true, assets: kind === 'COMPANY' },
        selfService: { myAssets: true },
        retireOldPages: true,
        retireInventory: true,
      });
    }
  });

  it('the Assets endpoint refuses managers and team leads (403) until the manager step is approved', async () => {
    const service = new HrAccessService(flags(ALL_ON) as any, new HrScopeService(hierarchy() as any), counting() as any);
    for (const viewer of [MANAGER, TEAM_LEAD]) {
      await expect(service.assertTab(viewer, 'assets')).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.assertTab(viewer, 'people')).resolves.toMatchObject({ kind: 'TEAM' });
    }
  });
});

describe('HR access: a tab endpoint', () => {
  it('404 while the switch is off, for every role (the product is as today)', async () => {
    const service = new HrAccessService(flags(ALL_OFF) as any, new HrScopeService(hierarchy() as any), counting() as any);
    for (const viewer of [SUPER, MANAGER, EMPLOYEE]) await expect(service.tab(viewer, 'people')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('403 for employees and interns once it is on', async () => {
    const service = new HrAccessService(flags(ALL_ON) as any, new HrScopeService(hierarchy() as any), counting() as any);
    await expect(service.tab(EMPLOYEE, 'attendance')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.tab(INTERN, 'assets')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.tab(HR_EMPLOYEE, 'assets')).resolves.toMatchObject({ scope: 'COMPANY' });
  });

  it('an unknown tab is 404', async () => {
    const service = new HrAccessService(flags(ALL_ON) as any, new HrScopeService(hierarchy() as any), counting() as any);
    await expect(service.tab(SUPER, 'leadership' as any)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("counts people in scope on the server, with the scope's filter, and writes nothing", async () => {
    const prisma = counting();
    const service = new HrAccessService(flags(ALL_ON) as any, new HrScopeService(hierarchy({ 'u-manager': ['a', 'b'] }) as any), prisma as any);
    expect(await service.tab(MANAGER, 'people')).toEqual({ tab: 'people', scope: 'TEAM', peopleInScope: 7 });
    expect(prisma.user.count).toHaveBeenCalledWith({ where: expect.objectContaining({ AND: expect.arrayContaining([{ id: { in: ['a', 'b'] } }]) }) });
    expect(Object.keys(prisma)).toEqual(['user']);
    expect(Object.keys(prisma.user)).toEqual(['count']);
  });

  it('a manager with no team counts nobody (no company fallback)', async () => {
    const prisma = { user: { count: jest.fn(async ({ where }: any) => (JSON.stringify(where).includes('"in":[]') ? 0 : 99)) } };
    const service = new HrAccessService(flags(ALL_ON) as any, new HrScopeService(hierarchy() as any), prisma as any);
    expect(await service.tab(TEAM_LEAD, 'attendance')).toEqual({ tab: 'attendance', scope: 'TEAM', peopleInScope: 0 });
  });
});

describe('HR access: routes', () => {
  it('the controller requires sign-in and leaves role checks to the service (the HR flag cannot be expressed in @Roles)', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, HrAnalyticsController)).toEqual(expect.arrayContaining([JwtAuthGuard]));
    const proto = HrAnalyticsController.prototype as any;
    for (const name of ['access', 'tab']) expect(Reflect.getMetadata(ROLES_KEY, proto[name])).toBeUndefined();
  });
});
