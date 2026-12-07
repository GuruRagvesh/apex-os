/**
 * Sales CRM display-name projection. ONE server-side rule: the name a CRM client receives is the membership display name when
 * one is set, otherwise the canonical Apex name. It is presentation only: Apex names are never changed, roleLabel is never read,
 * and a name with no mapped user (historical free text) is left exactly as stored.
 */
import { of, lastValueFrom } from 'rxjs';
import { readFileSync } from 'fs';
import { join } from 'path';
import { applyCrmNames, crmDisplayName, CRM_PERSON, SalesCrmPersonNameInterceptor } from '../../src/modules/business/sales-crm/common/sales-crm-person';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { AnalyticsService } from '../../src/modules/business/sales-crm/analytics/analytics.service';
import { LeadOwnerEligibilityService } from '../../src/modules/business/sales-crm/leads/lead-owner-eligibility.service';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { DashboardController } from '../../src/modules/business/sales-crm/dashboard/dashboard.controller';
import { DashboardSectionsController } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections.controller';
import { AuditController } from '../../src/modules/business/sales-crm/audit/audit.controller';
import { DealsController } from '../../src/modules/business/sales-crm/deals/deals.controller';
import { ClientsController } from '../../src/modules/business/sales-crm/clients/clients.controller';
import { TrainersController } from '../../src/modules/business/sales-crm/trainers/trainers.controller';
import { FollowupsController } from '../../src/modules/business/sales-crm/followups/followups.controller';
import { LeadOwnersController } from '../../src/modules/business/sales-crm/leads/lead-owners.controller';
import { UsersController } from '../../src/modules/core/users/users.controller';
import { AuthController } from '../../src/modules/core/auth/auth.controller';

const member = (displayName: string | null) => ({ displayName });
const SUBRAT = { id: 'u-subrat', name: 'Subrat SuperAdmin', salesCrmMember: member('Subrat Admin') };
const SNEHAL = { id: 'u-snehal', name: 'Snehal P', salesCrmMember: member('Snehal Pokharkar') };
const VAISHNAVI = { id: 'u-vaishnavi', name: 'Vaishnavi', salesCrmMember: member('Vaishnavi Bhandarkawthekar') };
const HARSHAL = { id: 'u-harshal', name: 'Harshal Tilekar', salesCrmMember: member(null) };

describe('the one CRM name rule', () => {
  it('shows the CRM display name instead of the Apex name', () => {
    expect(crmDisplayName(SUBRAT)).toBe('Subrat Admin');
    expect(crmDisplayName(SNEHAL)).toBe('Snehal Pokharkar');
    expect(crmDisplayName(VAISHNAVI)).toBe('Vaishnavi Bhandarkawthekar');
  });
  it('falls back to the canonical Apex name when there is no member, no display name, or only blanks', () => {
    expect(crmDisplayName(HARSHAL)).toBe('Harshal Tilekar');
    expect(crmDisplayName({ name: 'No Member' })).toBe('No Member');
    expect(crmDisplayName({ name: 'Blank', salesCrmMember: member('   ') })).toBe('Blank');
    expect(crmDisplayName({ name: 'Null member', salesCrmMember: null })).toBe('Null member');
  });
  it('trims the display name and returns null for no user', () => {
    expect(crmDisplayName({ name: 'X', salesCrmMember: member('  Spaced  ') })).toBe('Spaced');
    expect(crmDisplayName(null)).toBeNull();
    expect(crmDisplayName(undefined)).toBeNull();
  });
  it('the shared select asks for exactly the id, the Apex name and the display name (never a role label)', () => {
    expect(CRM_PERSON).toEqual({ select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } } });
    expect(JSON.stringify(CRM_PERSON)).not.toMatch(/roleLabel/);
  });
});

describe('applyCrmNames (the canonical response mapper)', () => {
  it('rewrites names in lead rows, activities, follow-ups and requirements, and removes the helper field', () => {
    const body = {
      id: 'l1', owner: { ...SUBRAT, email: 'subrat@technoedgels.com' },
      activities: [{ id: 'a1', createdBy: { ...SNEHAL } }, { id: 'a2', createdBy: { ...HARSHAL } }],
      followups: [{ id: 'f1', createdBy: { ...VAISHNAVI } }],
      requirements: [{ id: 'r1', owner: { ...SUBRAT } }],
    };
    const out: any = applyCrmNames(body);
    expect(out.owner).toEqual({ id: 'u-subrat', name: 'Subrat Admin', email: 'subrat@technoedgels.com' });
    expect(out.activities.map((a: any) => a.createdBy.name)).toEqual(['Snehal Pokharkar', 'Harshal Tilekar']);
    expect(out.followups[0].createdBy.name).toBe('Vaishnavi Bhandarkawthekar');
    expect(out.requirements[0].owner.name).toBe('Subrat Admin');
    expect(JSON.stringify(out)).not.toMatch(/salesCrmMember|Subrat SuperAdmin|Snehal P"|"Vaishnavi"/);
  });
  it('leaves historical, unmapped and legacy actor names exactly as stored', () => {
    const body: any = { legacyActor: { kind: 'legacy', label: 'Former CRM user' }, createdBy: null, createdByName: 'Free Text Person', actor: { id: null, name: 'Snehal P' }, owner: { id: 'x', name: 'Plain Owner' } };
    const copy = JSON.parse(JSON.stringify(body));
    expect(applyCrmNames(body)).toEqual(copy);
  });
  it('leaves Dates, class instances and primitives alone', () => {
    const when = new Date('2026-11-23T00:00:00Z');
    class Money { constructor(public v: string) {} }
    const money = new Money('1.50');
    const out: any = applyCrmNames({ when, money, n: 3, s: 'x', nested: { when } });
    expect(out.when).toBe(when);
    expect(out.money).toBe(money);
    expect(out.nested.when).toBe(when);
  });
  it('does not touch the Apex name anywhere else: only objects that carry the helper change', () => {
    const body: any = { user: { id: 'u', name: 'Apex Name Only' }, other: { name: 'Snehal P', salesCrmMember: member('Snehal Pokharkar') } };
    const out = applyCrmNames(body);
    expect(out.user.name).toBe('Apex Name Only');
    expect(out.other.name).toBe('Snehal Pokharkar');
  });
  it('the interceptor applies the same mapper to whatever a controller returns', async () => {
    const result: any = await lastValueFrom(new SalesCrmPersonNameInterceptor().intercept({} as any, { handle: () => of({ items: [{ owner: { ...SNEHAL } }] }) } as any));
    expect(result.items[0].owner.name).toBe('Snehal Pokharkar');
  });
});

describe('the projection is attached to every Sales CRM controller, and to nothing outside Sales CRM', () => {
  const interceptors = (controller: any): any[] => Reflect.getMetadata('__interceptors__', controller) ?? [];
  it.each([
    ['leads', LeadsController], ['dashboard', DashboardController], ['dashboard sections', DashboardSectionsController], ['audit', AuditController],
    ['deals', DealsController], ['clients', ClientsController], ['trainers', TrainersController], ['follow-ups', FollowupsController], ['lead owners', LeadOwnersController],
  ])('%s controller carries the interceptor', (_name, controller) => {
    expect(interceptors(controller)).toContain(SalesCrmPersonNameInterceptor);
  });
  it('Apex users and auth controllers do not, so no other Apex page changes names', () => {
    expect(interceptors(UsersController)).not.toContain(SalesCrmPersonNameInterceptor);
    expect(interceptors(AuthController)).not.toContain(SalesCrmPersonNameInterceptor);
  });
});

describe('server projections that build names themselves', () => {
  it('analytics filter options: owners are ACTIVE members only, shown by CRM name', async () => {
    const owners = [
      { owner: { id: 'u-snehal', name: 'Snehal P', salesCrmMember: member('Snehal Pokharkar'), department: { id: 'd1', name: 'Sales & Delivery' } } },
      { owner: { id: 'u-komal', name: 'Komal', salesCrmMember: null, department: { id: 'd2', name: 'Accounts' } } },
      { owner: null },
    ];
    const prisma: any = {
      lead: { findMany: jest.fn().mockResolvedValue(owners), groupBy: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'u-snehal', name: 'Snehal P', salesCrmMember: member('Snehal Pokharkar'), departmentId: 'd1', department: { name: 'Sales & Delivery' }, role: { name: 'EMPLOYEE' } }]) },
      team: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const access: any = { resolveEffectiveScope: jest.fn().mockResolvedValue({ level: 'COMPANY', departmentIds: [], userIds: [] }), buildLeadWhereForUser: jest.fn().mockResolvedValue({}) };
    const authz: any = { snapshot: jest.fn().mockResolvedValue({ hasWorkspaceAccess: true, status: 'ACTIVE', actions: ['leads.view', 'leads.update'] }) };
    const svc = new AnalyticsService(prisma, access, new LeadOwnerEligibilityService(prisma, authz, access));
    jest.spyOn(svc as any, 'scopedLeadWhere').mockResolvedValue({});
    const options: any = await svc.filterOptions({} as any, { id: 'u-subrat' });
    expect(options.owners).toEqual([{ id: 'u-snehal', name: 'Snehal Pokharkar' }]);
    expect(options.departments).toEqual([{ id: 'd1', name: 'Sales & Delivery' }]);
    expect(options.employees).toEqual([{ id: 'u-snehal', name: 'Snehal Pokharkar' }]);
  });

  it('the audit reader labels actors with the CRM name in both the current and the legacy log, falling back to the Apex name', () => {
    const source = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/audit/audit-reader.service.ts'), 'utf8');
    const expression = `COALESCE(NULLIF(btrim(sm."displayName"), ''), u."name") AS actor_name`;
    expect(source.split(expression)).toHaveLength(3); // two selects
    expect(source.split('LEFT JOIN "sales_crm_members" sm ON sm."userId" = u."id"')).toHaveLength(3);
    expect(source).not.toMatch(/u\."name" AS actor_name/);
    expect(source).toMatch(/legacy_name/); // legacy free-text actors keep their own label path
  });

  it('crmDisplayNameOf: only an ACTIVE membership with a name is used; anything else falls back to the Apex name', async () => {
    const row = (state: string, displayName: string | null) => ({ state, displayName });
    const lookup = jest.fn();
    const svc = new SalesCrmAuthorizationService({ salesCrmMember: { findUnique: lookup } } as any, {} as any, {} as any, {} as any);
    lookup.mockResolvedValueOnce(row('ACTIVE', ' Subrat Admin '));
    expect(await svc.crmDisplayNameOf('u1')).toBe('Subrat Admin');
    lookup.mockResolvedValueOnce(row('REMOVED', 'Old Name'));
    expect(await svc.crmDisplayNameOf('u1')).toBeNull();
    lookup.mockResolvedValueOnce(row('ACTIVE', '   '));
    expect(await svc.crmDisplayNameOf('u1')).toBeNull();
    lookup.mockResolvedValueOnce(row('ACTIVE', null));
    expect(await svc.crmDisplayNameOf('u1')).toBeNull();
    lookup.mockResolvedValueOnce(null);
    expect(await svc.crmDisplayNameOf('u1')).toBeNull();
    expect(await svc.crmDisplayNameOf('')).toBeNull();
  });

  it('/auth/me returns the CRM name with the CRM summary only, and the Apex profile unchanged', async () => {
    const profile = { id: 'u-subrat', name: 'Subrat SuperAdmin', email: 'subrat@technoedgels.com' };
    const authService: any = { getProfile: jest.fn().mockResolvedValue({ ...profile }) };
    const authz: any = {
      snapshot: jest.fn().mockResolvedValue({ hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'ROLE', startsAt: null, expiresAt: null, functions: [], actions: ['crm.workspace.open'], scope: { level: 'COMPANY', overridden: false }, evaluatedAt: 'now' }),
      crmDisplayNameOf: jest.fn().mockResolvedValue('Subrat Admin'),
    };
    const controller: any = new (AuthController as any)(authService, authz);
    const me = await controller.getProfile({ id: 'u-subrat' });
    expect(me.name).toBe('Subrat SuperAdmin'); // Apex identity untouched
    expect(me.salesCrm.displayName).toBe('Subrat Admin');
    authz.snapshot.mockResolvedValue({ hasWorkspaceAccess: false, status: 'NOT_GRANTED', accessSource: 'NONE', startsAt: null, expiresAt: null, functions: [], actions: [], scope: { level: 'OWN', overridden: false }, evaluatedAt: 'now' });
    const denied = await controller.getProfile({ id: 'u-subrat' });
    expect(denied.salesCrm.displayName).toBeNull();
    expect(denied.name).toBe('Subrat SuperAdmin');
  });
});
