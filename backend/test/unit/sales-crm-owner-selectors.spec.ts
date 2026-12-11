import 'reflect-metadata';
import { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { SalesCrmAccessGuard, SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { EntitlementProfileInput, EntitlementUserInput, evaluateSalesCrmEntitlement } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { AuditReaderService } from '../../src/modules/business/sales-crm/audit/audit-reader.service';
import { LeadOwnerEligibilityService } from '../../src/modules/business/sales-crm/leads/lead-owner-eligibility.service';
import { LeadOwnersController } from '../../src/modules/business/sales-crm/leads/lead-owners.controller';
import { SourcingOwnerEligibilityService } from '../../src/modules/business/sales-crm/requirements/sourcing-owner-eligibility.service';

/**
 * The Owner selectors: who is offered where. Entitlements come from the real evaluator, so the people offered are decided
 * by live functions, never by role names, hard-coded lists, or who currently owns leads.
 */
type Person = { user: EntitlementUserInput; profile: EntitlementProfileInput | null; name: string; displayName?: string | null; member: 'ACTIVE' | 'REMOVED' | null };
const user = (over: Partial<EntitlementUserInput>): EntitlementUserInput => ({
  id: 'x', roleName: 'EMPLOYEE', departmentId: 'd1', isActive: true, employmentState: 'ACTIVE', accessEndsAt: null,
  isSystemAccount: false, crmMember: true, departmentDefaultAccess: false, currentEmploymentPeriodId: 'p1', ...over,
});
const derived = (functions: string[]): EntitlementProfileInput => ({
  mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions,
  actionOverrides: [], reason: 'test', endedAt: null, employmentPeriodId: 'p1', version: 1,
});

const people: Record<string, Person> = {};
function reset() {
  for (const key of Object.keys(people)) delete people[key];
  const add = (id: string, name: string, roleName: string, functions: string[] | null, over: Partial<Person> = {}, u: Partial<EntitlementUserInput> = {}) => {
    const member = over.member === undefined ? 'ACTIVE' : over.member;
    people[id] = { name, member, user: user({ id, roleName, crmMember: member === 'ACTIVE', departmentDefaultAccess: true, ...u }), profile: functions ? derived(functions) : null, ...over };
  };
  add('sudhir', 'Sudhir SuperAdmin', 'SUPER_ADMIN', null, { displayName: 'Sudhir Admin' });
  add('mina', 'Mina Sampleton', 'EMPLOYEE', ['PRE_SALES']); // owns no lead
  add('suresh', 'Suresh Demophal', 'TEAM_LEAD', ['PRE_SALES', 'SALES', 'LEADERSHIP']);
  add('sushil', 'Sushil Testwell', 'EMPLOYEE', ['PRE_SALES', 'SOURCING']);
  add('paresh', 'Paresh Placeman', 'EMPLOYEE', ['PRE_SALES', 'SOURCING'], { displayName: 'Paresh P' });
  add('kunal', 'Kunal Demoson', 'MANAGER', ['LEADERSHIP']); // Manager baseline: can own leads
  add('tarun', 'Tarun Mockname', 'MANAGER', ['LEADERSHIP']);
  add('viewer', 'Vera Viewer', 'EMPLOYEE', ['FOLLOW_UP']); // leads.view only: no update, no reassign
  add('removed', 'Rita Removed', 'EMPLOYEE', ['PRE_SALES'], { member: 'REMOVED' });
  add('kavita', 'Kavita', 'EMPLOYEE', null, { member: null });
  add('apexonly', 'Ana Apex', 'EMPLOYEE', ['PRE_SALES'], { member: null });
  add('inactive', 'Ian Inactive', 'EMPLOYEE', ['PRE_SALES'], {}, { isActive: false });
  add('archived', 'Ada Archived', 'EMPLOYEE', ['PRE_SALES'], {}, { employmentState: 'EXITED' as any });
}

const evaluate = (id: string) => {
  const p = people[id];
  return evaluateSalesCrmEntitlement(p ? p.user : user({ id, isActive: false }), p?.profile ?? null, { managedDepartmentIds: [], ledTeamIds: [] }, new Date());
};

function fakePrisma() {
  const matches = (p: Person, where: any) => {
    if (where.isActive !== undefined && p.user.isActive !== where.isActive) return false;
    if (where.isSystemAccount !== undefined && Boolean(p.user.isSystemAccount) !== where.isSystemAccount) return false;
    if (where.salesCrmMember?.is?.state && p.member !== where.salesCrmMember.is.state) return false;
    if (where.id?.in && !where.id.in.includes(p.user.id)) return false;
    return true;
  };
  return {
    user: {
      findUnique: jest.fn(async ({ where }: any) => { const p = people[where.id]; return p ? { id: p.user.id, isActive: p.user.isActive, isSystemAccount: Boolean(p.user.isSystemAccount) } : null; }),
      findMany: jest.fn(async ({ where }: any) => Object.values(people).filter((p) => matches(p, where)).map((p) => ({ id: p.user.id, name: p.name, department: { name: 'Sales & Delivery' }, salesCrmMember: p.member ? { displayName: p.displayName ?? null, department: null } : null }))),
    },
  };
}
const authz: any = { snapshot: jest.fn(async (id: string) => evaluate(id)) };

/** The caller's resolved record scope, as SalesAccessService would resolve it. */
type Scope = { level: 'COMPANY' | 'DEPARTMENT' | 'TEAM' | 'OWN'; departmentIds: string[]; userIds: string[] } | null;
const scopes: Record<string, Scope> = {};
const access: any = { resolveEffectiveScope: jest.fn(async (u: any) => scopes[u?.id] ?? null) };
const asCaller = (id: string) => ({ id });

describe('lead-owner selectors (Leads filter, reassign pickers)', () => {
  beforeEach(() => {
    reset();
    for (const key of Object.keys(scopes)) delete scopes[key];
    scopes.sudhir = { level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] };
  });
  const build = () => { const prisma = fakePrisma(); return { prisma, service: new LeadOwnerEligibilityService(prisma as any, authz, access) }; };
  const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name);

  it('a Super Admin gets every eligible member, including a member who owns no lead (Mina), each exactly once', async () => {
    const rows = await build().service.listForViewer(asCaller('sudhir'));
    expect(names(rows)).toEqual(['Kunal Demoson', 'Mina Sampleton', 'Paresh P', 'Sudhir Admin', 'Suresh Demophal', 'Sushil Testwell', 'Tarun Mockname']);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(['id', 'name']);
  });

  it('is the same eligible set the reassign pickers use (one definition), without hard-coded names', async () => {
    const { service } = build();
    expect(await service.listForViewer(asCaller('sudhir'))).toEqual(await service.listEligible());
  });

  it('excludes removed, inactive, archived, non-member and unrelated Apex users, and Kavita', async () => {
    const list = names(await build().service.listForViewer(asCaller('sudhir')));
    for (const excluded of ['Rita Removed', 'Ian Inactive', 'Ada Archived', 'Ana Apex', 'Kavita']) expect(list).not.toContain(excluded);
    for (const included of ['Kunal Demoson', 'Tarun Mockname']) expect(list).toContain(included); // Managers hold leads.update by role baseline
  });

  it('a person whose membership or entitlement changes drops out at once (nothing is cached)', async () => {
    const { service } = build();
    expect(names(await service.listForViewer(asCaller('sudhir')))).toContain('Mina Sampleton');
    people.mina.member = 'REMOVED';
    people.mina.user = { ...people.mina.user, crmMember: false };
    expect(names(await service.listForViewer(asCaller('sudhir')))).not.toContain('Mina Sampleton');
  });

  it('uses the CRM display name when set and the Apex name otherwise', async () => {
    const list = names(await build().service.listForViewer(asCaller('sudhir')));
    expect(list).toContain('Sudhir Admin');
    expect(list).not.toContain('Sudhir SuperAdmin');
    expect(list).toContain('Paresh P');
    expect(list).toContain('Mina Sampleton');
  });

  it('never reads leads: a historical owner who is not an active member cannot appear', async () => {
    const { prisma, service } = build();
    expect((prisma as any).lead).toBeUndefined();
    const list = names(await service.listForViewer(asCaller('sudhir')));
    expect(list).not.toContain('Rita Removed');
  });

  it.each([
    ['DEPARTMENT', ['suresh', 'mina', 'kunal']],
    ['TEAM', ['suresh', 'sushil']],
    ['OWN', ['suresh']],
  ] as const)('a %s-scope caller is offered only the eligible people inside their scope', async (level, userIds) => {
    scopes.suresh = { level, departmentIds: level === 'DEPARTMENT' ? ['d1'] : [], userIds: [...userIds] };
    const rows = names(await build().service.listForViewer(asCaller('suresh')));
    const expected = userIds.map((id) => people[id].displayName ?? people[id].name).sort();
    expect(rows).toEqual(expected);
    expect(rows).not.toContain('Sudhir Admin');
  });

  it('a scoped caller is not offered someone outside their scope even though that person is eligible', async () => {
    scopes.suresh = { level: 'TEAM', departmentIds: [], userIds: ['suresh', 'sushil'] };
    const rows = names(await build().service.listForViewer(asCaller('suresh')));
    expect(rows).not.toContain('Mina Sampleton');
    expect(rows).not.toContain('Paresh P');
  });

  it('a caller whose scope cannot be resolved (did not pass the guard) gets nothing, never the directory', async () => {
    expect(await build().service.listForViewer(asCaller('nobody'))).toEqual([]);
  });

  it('an empty scope id list asks the database nothing', async () => {
    scopes.suresh = { level: 'TEAM', departmentIds: [], userIds: [] };
    const { prisma, service } = build();
    expect(await service.listForViewer(asCaller('suresh'))).toEqual([]);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('scoping only narrows the database query by id; it does not widen membership or eligibility', async () => {
    scopes.suresh = { level: 'TEAM', departmentIds: [], userIds: ['suresh', 'kavita', 'removed'] };
    const { prisma, service } = build();
    expect(names(await service.listForViewer(asCaller('suresh')))).toEqual(['Suresh Demophal']);
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } }, id: { in: ['suresh', 'kavita', 'removed'] } }) }));
  });
});

describe('sourcing-owner selector stays distinct from the lead-owner rule', () => {
  beforeEach(reset);
  it('Mina (PRE_SALES only) may own leads but is not offered as a sourcing owner; Sushil and Paresh are both', async () => {
    const prisma = fakePrisma() as any;
    const lead = new LeadOwnerEligibilityService(prisma, authz, access);
    const sourcing = new SourcingOwnerEligibilityService(prisma, authz);
    expect(await lead.isEligible('mina')).toBe(true);
    expect(await sourcing.isEligible('mina')).toBe(false);
    const sourcingNames = (await sourcing.listEligible({ limit: 50 })).map((o) => o.name);
    expect(sourcingNames).toEqual(expect.arrayContaining(['Sushil Testwell', 'Paresh P']));
    expect(sourcingNames).not.toContain('Mina Sampleton');
    for (const excluded of ['Kunal Demoson', 'Tarun Mockname', 'Kavita', 'Rita Removed', 'Ana Apex', 'Ian Inactive']) expect(sourcingNames).not.toContain(excluded);
    expect(new Set(sourcingNames).size).toBe(sourcingNames.length);
  });
  it('an explicit sourcing.work grant would make Mina eligible there, with no change to the lead rule', async () => {
    people.mina.profile = derived(['PRE_SALES', 'SOURCING']);
    const prisma = fakePrisma() as any;
    expect(await new SourcingOwnerEligibilityService(prisma, authz).isEligible('mina')).toBe(true);
  });
});

describe('Activity Log Person options', () => {
  beforeEach(reset);
  const reader = (scope: any) => {
    const prisma: any = { salesCrmLegacyUserMap: { findMany: jest.fn(async () => []) } };
    const accessStub: any = { resolveAuditScope: jest.fn(async () => scope) };
    const authorization: any = {
      workspaceUsers: jest.fn(async (ids?: string[]) => Object.values(people)
        .filter((p) => evaluate(p.user.id).hasWorkspaceAccess && (!ids || ids.includes(p.user.id)))
        .map((p) => ({ id: p.user.id, name: p.displayName ?? p.name }))),
    };
    return { service: new AuditReaderService(prisma, accessStub, authorization), authorization };
  };

  it('lists the ACTIVE CRM members with workspace access for a company viewer: Kunal and Tarun included, nobody unrelated, Kavita never', async () => {
    const { service } = reader({ level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] });
    const options: any = await service.filterOptions({ id: 'sudhir' });
    const listed = options.actors.map((a: any) => a.name);
    expect(listed).toEqual(expect.arrayContaining(['Sudhir Admin', 'Mina Sampleton', 'Kunal Demoson', 'Tarun Mockname', 'Suresh Demophal', 'Sushil Testwell', 'Paresh P']));
    for (const excluded of ['Kavita', 'Ana Apex', 'Rita Removed', 'Ian Inactive', 'Ada Archived']) expect(listed).not.toContain(excluded);
    expect(new Set(options.actors.map((a: any) => a.id)).size).toBe(options.actors.length);
  });

  it('a scoped viewer sees only the members their scope covers', async () => {
    const { service, authorization } = reader({ level: 'TEAM', departmentIds: [], userIds: ['suresh', 'sushil'] });
    const options: any = await service.filterOptions({ id: 'suresh' });
    expect(options.actors.map((a: any) => a.name).sort()).toEqual(['Suresh Demophal', 'Sushil Testwell']);
    expect(authorization.workspaceUsers).toHaveBeenCalledWith(expect.arrayContaining(['suresh', 'sushil']), expect.any(Number));
  });

  it('without the membership-aware resolver there is no list at all, never the whole directory', async () => {
    const prisma: any = { salesCrmLegacyUserMap: { findMany: jest.fn(async () => []) } };
    const service = new AuditReaderService(prisma, { resolveAuditScope: async () => ({ level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] }) } as any);
    expect(((await service.filterOptions({ id: 'sudhir' })) as any).actors).toEqual([]);
  });
});

describe('Analytics Owner options', () => {
  beforeEach(reset);
  const leadRows = (...owners: Array<{ id: string; name: string }>) => owners.map((o) => ({ owner: { id: o.id, name: o.name, salesCrmMember: { displayName: null }, department: { id: 'd1', name: 'Sales & Delivery' } } }));
  const build = (scope: { people: Array<{ id: string; name: string }> }) => {
    const prisma: any = { lead: { findMany: jest.fn(async () => leadRows({ id: 'sudhir', name: 'Sudhir Admin' }, { id: 'removed', name: 'Rita Removed' })), groupBy: jest.fn(async () => []) } };
    const eligibility = new LeadOwnerEligibilityService(fakePrisma() as any, authz, access);
    const service: any = new AnalyticsService(prisma, {} as any, eligibility, { canViewContact: () => false } as any);
    service.scope = jest.fn(async () => ({ people: scope.people }));
    service.scopedLeadWhere = jest.fn(async () => ({}));
    return service as AnalyticsService;
  };
  const members = Object.keys({ sudhir: 1, mina: 1, suresh: 1, sushil: 1, paresh: 1, kunal: 1, tarun: 1 }).map((id) => ({ id, name: people[id]?.name ?? id }));

  it('offers every eligible member in scope as an owner, including those who own no lead; never a former member who owns a lead', async () => {
    reset();
    scopes.sudhir = { level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] };
    const options: any = await build({ people: Object.keys(people).filter((id) => people[id].member === 'ACTIVE').map((id) => ({ id, name: people[id].name })) }).filterOptions({} as any, { id: 'sudhir' });
    expect(options.owners.map((o: any) => o.name)).toEqual(['Kunal Demoson', 'Mina Sampleton', 'Paresh P', 'Sudhir Admin', 'Suresh Demophal', 'Sushil Testwell', 'Tarun Mockname']);
    expect(options.owners.map((o: any) => o.name)).not.toContain('Rita Removed');
  });

  it('a person outside the caller\'s analytics scope is not offered even when eligible', async () => {
    reset();
    scopes.sudhir = { level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] };
    const options: any = await build({ people: [{ id: 'sudhir', name: 'Sudhir SuperAdmin' }, { id: 'mina', name: 'Mina Sampleton' }] }).filterOptions({} as any, { id: 'sudhir' });
    expect(options.owners.map((o: any) => o.name)).toEqual(['Mina Sampleton', 'Sudhir Admin']);
    expect(members.length).toBeGreaterThan(0);
  });
});

describe('route', () => {
  // Several HTTP round-trips through a real Nest app: allow for a loaded machine when the whole suite runs in parallel.
  jest.setTimeout(90_000);
  let app: INestApplication;
  class HeaderJwtGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const req = context.switchToHttp().getRequest();
      const id = req.headers['x-test-user'];
      if (!id || !people[id]) return false;
      req.user = { id, role: { name: people[id].user.roleName } };
      return true;
    }
  }
  beforeAll(async () => {
    reset();
    scopes.sudhir = { level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] };
    scopes.suresh = { level: 'TEAM', departmentIds: [], userIds: ['suresh', 'sushil'] };
    scopes.mina = { level: 'OWN', departmentIds: [], userIds: ['mina'] };
    scopes.viewer = { level: 'OWN', departmentIds: [], userIds: ['viewer'] };
    const service = new LeadOwnerEligibilityService(fakePrisma() as any, authz, access);
    const moduleRef = await Test.createTestingModule({
      controllers: [LeadOwnersController],
      providers: [{ provide: LeadOwnerEligibilityService, useValue: service }, { provide: SalesCrmAuthorizationService, useValue: authz }, SalesCrmAccessGuard],
    }).overrideGuard(JwtAuthGuard).useClass(HeaderJwtGuard).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  const http = () => request(app.getHttpServer());

  it('the filter route needs leads.view, not leads.reassign; the picker route still needs leads.reassign', () => {
    const view = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, LeadOwnersController.prototype.filterOptions) as any[];
    expect(view.flatMap((r) => r.actions ?? [])).toEqual(['leads.view']);
    const pick = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, LeadOwnersController.prototype.list) as any[];
    expect(pick.flatMap((r) => r.actions ?? [])).toEqual(['leads.reassign']);
  });

  it('a Super Admin gets the full eligible list; every leads.view holder (own scope or not) gets the same full list for the shared directory', async () => {
    reset();
    const full = await http().get('/sales-crm/lead-owners/filter-options').set('x-test-user', 'sudhir').expect(200);
    expect(full.body.map((o: any) => o.name)).toEqual(['Kunal Demoson', 'Mina Sampleton', 'Paresh P', 'Sudhir Admin', 'Suresh Demophal', 'Sushil Testwell', 'Tarun Mockname']);
    const team = await http().get('/sales-crm/lead-owners/filter-options').set('x-test-user', 'suresh').expect(200);
    expect(team.body).toEqual(full.body);
    const own = await http().get('/sales-crm/lead-owners/filter-options').set('x-test-user', 'mina').expect(200);
    expect(own.body).toEqual(full.body);
    // a view-only person (no reassign right) cannot open the picker list, and may use the filter, which lists every eligible member (the Leads page is a shared directory)
    await http().get('/sales-crm/lead-owners').set('x-test-user', 'viewer').expect(403);
    const viewOnly = await http().get('/sales-crm/lead-owners/filter-options').set('x-test-user', 'viewer').expect(200);
    expect(viewOnly.body).toEqual(full.body);
  });

  it('refuses a non-member, an unauthenticated caller, and returns no data to them', async () => {
    reset();
    await http().get('/sales-crm/lead-owners/filter-options').set('x-test-user', 'kavita').expect(403);
    await http().get('/sales-crm/lead-owners/filter-options').set('x-test-user', 'apexonly').expect(403);
    await http().get('/sales-crm/lead-owners/filter-options').expect(403);
  });
});

describe('module wiring', () => {
  it('the SalesAccessService the eligibility service needs and the Analytics owner source are real injectable dependencies', () => {
    const params = Reflect.getMetadata('design:paramtypes', LeadOwnerEligibilityService) as unknown[];
    expect(params).toContain(SalesAccessService);
    const analytics = Reflect.getMetadata('design:paramtypes', AnalyticsService) as unknown[];
    expect(analytics).toContain(LeadOwnerEligibilityService);
  });
  describe('listForDirectory (the shared Leads directory Owner filter)', () => {
    beforeEach(() => {
      reset();
      for (const key of Object.keys(scopes)) delete scopes[key];
      scopes.sudhir = { level: 'COMPANY', departmentIds: [], userIds: ['sudhir'] };
    });
    const build = () => { const prisma = fakePrisma(); return { prisma, service: new LeadOwnerEligibilityService(prisma as any, authz, access) }; };
    const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name);
    const caller = (id: string, actions: string[] = ['leads.view'], hasWorkspaceAccess = true) => ({ id, salesCrmEntitlement: { userId: id, hasWorkspaceAccess, actions } });
    it('offers an OWN-scope leads.view holder every eligible member, so she can filter down to Sudhir', async () => {
      scopes.suresh = { level: 'OWN', departmentIds: [], userIds: ['suresh'] };
      const rows = await build().service.listForDirectory(caller('suresh'));
      expect(names(rows)).toEqual(await build().service.listEligible().then(names));
      expect(names(rows)).toContain('Sudhir Admin');
      for (const row of rows) expect(Object.keys(row).sort()).toEqual(['id', 'name']);
    });
    it('still excludes removed, inactive, archived and non-member accounts', async () => {
      const rows = names(await build().service.listForDirectory(caller('suresh')));
      for (const excluded of ['Rita Removed', 'Ian Inactive', 'Ada Archived', 'Kavita', 'Ana Apex']) expect(rows).not.toContain(excluded);
    });
    it('fails closed without workspace access, without leads.view or without an entitlement', async () => {
      const { service, prisma } = build();
      expect(await service.listForDirectory(caller('suresh', ['leads.view'], false))).toEqual([]);
      expect(await service.listForDirectory(caller('suresh', ['leads.create']))).toEqual([]);
      expect(await service.listForDirectory(asCaller('suresh'))).toEqual([]);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });
    it('leaves the scoped listForViewer (Analytics) unchanged', async () => {
      scopes.suresh = { level: 'OWN', departmentIds: [], userIds: ['suresh'] };
      expect(names(await build().service.listForViewer(asCaller('suresh')))).toEqual(['Suresh Demophal']);
    });
  });
});
