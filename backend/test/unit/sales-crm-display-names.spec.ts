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
const SUDHIR = { id: 'u-sudhir', name: 'Sudhir SuperAdmin', salesCrmMember: member('Sudhir Admin') };
const SMITA = { id: 'u-smita', name: 'Smita M', salesCrmMember: member('Smita Mockwell') };
const VARSHA = { id: 'u-varsha', name: 'Varsha', salesCrmMember: member('Varsha Longsamplenameton') };
const HEMANT = { id: 'u-hemant', name: 'Hemant Exemplar', salesCrmMember: member(null) };

describe('the one CRM name rule', () => {
  it('shows the CRM display name instead of the Apex name', () => {
    expect(crmDisplayName(SUDHIR)).toBe('Sudhir Admin');
    expect(crmDisplayName(SMITA)).toBe('Smita Mockwell');
    expect(crmDisplayName(VARSHA)).toBe('Varsha Longsamplenameton');
  });
  it('falls back to the canonical Apex name when there is no member, no display name, or only blanks', () => {
    expect(crmDisplayName(HEMANT)).toBe('Hemant Exemplar');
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
      id: 'l1', owner: { ...SUDHIR, email: 'sudhir@integration.invalid' },
      activities: [{ id: 'a1', createdBy: { ...SMITA } }, { id: 'a2', createdBy: { ...HEMANT } }],
      followups: [{ id: 'f1', createdBy: { ...VARSHA } }],
      requirements: [{ id: 'r1', owner: { ...SUDHIR } }],
    };
    const out: any = applyCrmNames(body);
    expect(out.owner).toEqual({ id: 'u-sudhir', name: 'Sudhir Admin', email: 'sudhir@integration.invalid' });
    expect(out.activities.map((a: any) => a.createdBy.name)).toEqual(['Smita Mockwell', 'Hemant Exemplar']);
    expect(out.followups[0].createdBy.name).toBe('Varsha Longsamplenameton');
    expect(out.requirements[0].owner.name).toBe('Sudhir Admin');
    expect(JSON.stringify(out)).not.toMatch(/salesCrmMember|Sudhir SuperAdmin|Smita M"|"Varsha"/);
  });
  it('leaves historical, unmapped and legacy actor names exactly as stored', () => {
    const body: any = { legacyActor: { kind: 'legacy', label: 'Former CRM user' }, createdBy: null, createdByName: 'Free Text Person', actor: { id: null, name: 'Smita M' }, owner: { id: 'x', name: 'Plain Owner' } };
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
    const body: any = { user: { id: 'u', name: 'Apex Name Only' }, other: { name: 'Smita M', salesCrmMember: member('Smita Mockwell') } };
    const out = applyCrmNames(body);
    expect(out.user.name).toBe('Apex Name Only');
    expect(out.other.name).toBe('Smita Mockwell');
  });
  it('the interceptor applies the same mapper to whatever a controller returns', async () => {
    const result: any = await lastValueFrom(new SalesCrmPersonNameInterceptor().intercept({} as any, { handle: () => of({ items: [{ owner: { ...SMITA } }] }) } as any));
    expect(result.items[0].owner.name).toBe('Smita Mockwell');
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
      { owner: { id: 'u-smita', name: 'Smita M', salesCrmMember: member('Smita Mockwell'), department: { id: 'd1', name: 'Sales & Delivery' } } },
      { owner: { id: 'u-kavita', name: 'Kavita', salesCrmMember: null, department: { id: 'd2', name: 'Accounts' } } },
      { owner: null },
    ];
    const prisma: any = {
      lead: { findMany: jest.fn().mockResolvedValue(owners), groupBy: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'u-smita', name: 'Smita M', salesCrmMember: member('Smita Mockwell'), departmentId: 'd1', department: { name: 'Sales & Delivery' }, role: { name: 'EMPLOYEE' } }]) },
      team: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const access: any = { resolveEffectiveScope: jest.fn().mockResolvedValue({ level: 'COMPANY', departmentIds: [], userIds: [] }), buildLeadWhereForUser: jest.fn().mockResolvedValue({}) };
    const authz: any = { snapshot: jest.fn().mockResolvedValue({ hasWorkspaceAccess: true, status: 'ACTIVE', actions: ['leads.view', 'leads.update'] }) };
    const svc = new AnalyticsService(prisma, access, new LeadOwnerEligibilityService(prisma, authz, access), { canViewContact: () => false } as any);
    jest.spyOn(svc as any, 'scopedLeadWhere').mockResolvedValue({});
    const options: any = await svc.filterOptions({} as any, { id: 'u-sudhir' });
    expect(options.owners).toEqual([{ id: 'u-smita', name: 'Smita Mockwell' }]);
    expect(options.departments).toEqual([{ id: 'd1', name: 'Sales & Delivery' }]);
    expect(options.employees).toEqual([{ id: 'u-smita', name: 'Smita Mockwell' }]);
  });

  it('the audit reader labels actors with the CRM name in both the current and the legacy log, falling back to the Apex name', () => {
    const source = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/audit/audit-reader.service.ts'), 'utf8');
    const expression = `COALESCE(NULLIF(btrim(sm."displayName"), ''), u."name") AS actor_name`;
    expect(source.split(expression)).toHaveLength(3); // two selects
    expect(source.split('LEFT JOIN "sales_crm_members" sm ON sm."userId" = u."id"')).toHaveLength(4); // the two selects, and the name search of the Apex activity log
    expect(source).not.toMatch(/u\."name" AS actor_name/);
    expect(source).toMatch(/legacy_name/); // legacy free-text actors keep their own label path
  });

  it('crmDisplayNameOf: only an ACTIVE membership with a name is used; anything else falls back to the Apex name', async () => {
    const row = (state: string, displayName: string | null) => ({ state, displayName });
    const lookup = jest.fn();
    const svc = new SalesCrmAuthorizationService({ salesCrmMember: { findUnique: lookup } } as any, {} as any, {} as any, {} as any);
    lookup.mockResolvedValueOnce(row('ACTIVE', ' Sudhir Admin '));
    expect(await svc.crmDisplayNameOf('u1')).toBe('Sudhir Admin');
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
    const profile = { id: 'u-sudhir', name: 'Sudhir SuperAdmin', email: 'sudhir@integration.invalid' };
    const authService: any = { getProfile: jest.fn().mockResolvedValue({ ...profile }) };
    const authz: any = {
      snapshot: jest.fn().mockResolvedValue({ hasWorkspaceAccess: true, status: 'ACTIVE', accessSource: 'ROLE', startsAt: null, expiresAt: null, functions: [], actions: ['crm.workspace.open'], scope: { level: 'COMPANY', overridden: false }, evaluatedAt: 'now' }),
      crmDisplayNameOf: jest.fn().mockResolvedValue('Sudhir Admin'),
    };
    const controller: any = new (AuthController as any)(authService, authz);
    const me = await controller.getProfile({ id: 'u-sudhir' });
    expect(me.name).toBe('Sudhir SuperAdmin'); // Apex identity untouched
    expect(me.salesCrm.displayName).toBe('Sudhir Admin');
    authz.snapshot.mockResolvedValue({ hasWorkspaceAccess: false, status: 'NOT_GRANTED', accessSource: 'NONE', startsAt: null, expiresAt: null, functions: [], actions: [], scope: { level: 'OWN', overridden: false }, evaluatedAt: 'now' });
    const denied = await controller.getProfile({ id: 'u-sudhir' });
    expect(denied.salesCrm.displayName).toBeNull();
    expect(denied.name).toBe('Sudhir SuperAdmin');
  });
});
