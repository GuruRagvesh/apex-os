/**
 * Approved Apex OS -> Sales CRM access policy (2026-11): membership allowlist, Manager / Team Lead / Employee baselines, explicit
 * CRM scope for Tejas and Sumedh, Admin-only reservations, protected Settings, membership-only internal assignees, contact
 * privacy and Snehal's CRM department correction. Pure rules and real guards/services over in-memory doubles; no database.
 */
import 'reflect-metadata';
import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DashboardSectionsController } from '../../src/modules/business/sales-crm/dashboard/dashboard-sections.controller';
import { AuditController } from '../../src/modules/business/sales-crm/audit/audit.controller';
import { DealsController } from '../../src/modules/business/sales-crm/deals/deals.controller';
import { LeadsController } from '../../src/modules/business/sales-crm/leads.controller';
import { SalesCrmExportsController } from '../../src/modules/business/sales-crm/exports/sales-crm-exports.controller';
import { SalesCrmImportsController } from '../../src/modules/business/sales-crm/imports/sales-crm-imports.controller';
import { SalesCrmMasterDataController } from '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.controller';
import { SettingsController } from '../../src/modules/business/sales-crm/settings/settings.controller';
import { TemplatesController } from '../../src/modules/business/sales-crm/templates/templates.controller';
import { SalesCrmAccessAdminController, SalesCrmAccessUsersController } from '../../src/modules/business/sales-crm/access/sales-crm-access.controller';
import { SalesCrmAccessGuard } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { SalesCrmMembershipService } from '../../src/modules/business/sales-crm/access/sales-crm-membership.service';
import {
  ADMIN_ONLY_ACTIONS, FUNCTION_ACTIONS, ROLE_BASELINE_ACTIONS,
  EVERYONE_ACTIONS, SALES_CRM_ACTIONS, SALES_CRM_FUNCTIONS, SalesCrmAction, SalesCrmFunctionId,
} from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { EntitlementProfileInput, EntitlementUserInput, actionsFor, evaluateSalesCrmEntitlement } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';
import { LeadAccessPolicy } from '../../src/modules/business/sales-crm/leads/lead-access.policy';
import { toLeadView } from '../../src/modules/business/sales-crm/leads/lead-response.mapper';
import { RequirementCreationService } from '../../src/modules/business/sales-crm/requirements/requirement-creation.service';
import { SourcingOwnerEligibilityService } from '../../src/modules/business/sales-crm/requirements/sourcing-owner-eligibility.service';
import { CommunicationsService } from '../../src/modules/business/sales-crm/communications/communications.service';
import { analyse, ALIGNMENT_REASON, TARGETS, UserRow } from '../../scripts/sales-crm-membership-dry-run';

const NOW = new Date('2026-11-24T10:00:00.000Z');
const SD = 'dept-sales-delivery';
const CT = 'dept-corporate-training';
const QC = 'dept-qc';
const RETAIL = 'dept-retail';
const AIRD = 'dept-ai-rd';
const OPS = 'dept-ops';

const RESERVED: readonly SalesCrmAction[] = ['crm.settings.manage', 'crm.access.admin', 'database.manage', 'database.archive', 'database.import', 'database.export', 'leads.delete', 'leads.export', 'leads.sensitive.edit', 'leads.contact.view'];

const person = (over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id: 'u', roleName: 'EMPLOYEE', departmentId: SD, isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', accessEndsAt: null,
  departmentDefaultAccess: true, currentEmploymentPeriodId: null, crmMember: true, crmDepartmentId: SD, ...over,
});
const profile = (functions: string[], over: Partial<EntitlementProfileInput> = {}): EntitlementProfileInput => ({
  mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions, actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: null, version: 1, ...over,
});
const evalFor = (user: EntitlementUserInput, p: EntitlementProfileInput | null, ctx = { managedDepartmentIds: [] as string[], ledTeamIds: [] as string[] }) => evaluateSalesCrmEntitlement(user, p, ctx, NOW);

// The people exactly as approved
const krunal = () => evalFor(person({ id: 'krunal', roleName: 'MANAGER', departmentId: CT, crmDepartmentId: CT }), profile(['LEADERSHIP']), { managedDepartmentIds: [CT], ledTeamIds: [] });
const tejasProfile = profile(['LEADERSHIP'], { scopeLevel: 'DEPARTMENT', scopeDepartmentIds: [SD], reason: 'explicit' });
const tejasUser = person({ id: 'tejas', roleName: 'MANAGER', departmentId: OPS, crmDepartmentId: SD });
const tejasApexManaged = [SD, QC, RETAIL, AIRD];
const tejas = () => evalFor(tejasUser, tejasProfile, { managedDepartmentIds: tejasApexManaged, ledTeamIds: [] });
const sumedhFunctions = ['CLIENT_MEETING', 'DEAL_CLOSING', 'FOLLOW_UP', 'LEADERSHIP', 'PRE_SALES', 'SALES'];
const sumedh = () => evalFor(person({ id: 'sumedh', roleName: 'TEAM_LEAD', crmDepartmentId: SD }), profile(sumedhFunctions, { scopeLevel: 'DEPARTMENT', scopeDepartmentIds: [SD], reason: 'explicit' }));
const employee = (functions: string[]) => evalFor(person({ id: 'emp' }), profile(functions));

const APPROVED_MANAGER_ACTIONS = [
  'crm.workspace.open', 'leads.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.bulk', 'leads.activity.create', 'followups.manage', 'requirements.manage',
  'deals.work', 'deals.amount.view', 'requirements.budget.view', 'sourcing.trainer_budget.view', 'clients.view', 'trainers.view', 'database.view', 'analytics.view', 'crm.audit.view',
  // Unified Dashboard (2026-11-25): every report section and the export.
  'dashboard.analytics.view', 'dashboard.reports.view', 'dashboard.data_health.view', 'dashboard.revenue.view', 'dashboard.export',
];

describe('membership and entry', () => {
  it('Apex role alone never grants CRM access, ADMIN and SUPER_ADMIN included', () => {
    for (const roleName of ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN']) {
      const e = evalFor(person({ roleName, crmMember: false }), profile(['LEADERSHIP', 'SALES']));
      expect(e).toMatchObject({ hasWorkspaceAccess: false, status: 'NOT_GRANTED', actions: [], policySource: 'membership.not_member' });
    }
    expect(evalFor(person({ roleName: 'ADMIN', crmMember: undefined }), null).hasWorkspaceAccess).toBe(false); // unresolved fails closed
  });

  it('an ACTIVE membership is required in addition to the role: admins with it get COMPANY scope and every action', () => {
    for (const roleName of ['SUPER_ADMIN', 'ADMIN']) {
      const e = evalFor(person({ roleName, crmMember: true }), null);
      expect(e).toMatchObject({ hasWorkspaceAccess: true, accessSource: 'ROLE' });
      expect(e.scope.level).toBe('COMPANY');
      expect(e.actions).toEqual([...SALES_CRM_ACTIONS]);
      for (const reserved of RESERVED) expect(e.actions).toContain(reserved);
    }
  });

  it('removing the membership denies on the next evaluation while the Apex account stays active, and the role label never grants authority', () => {
    const before = evalFor(person({ id: 'x', roleName: 'MANAGER', crmMember: true }), profile(['LEADERSHIP']));
    expect(before.hasWorkspaceAccess).toBe(true);
    const account = person({ id: 'x', roleName: 'MANAGER', crmMember: false });
    expect(account.isActive).toBe(true); // the Apex account is untouched
    expect(evalFor(account, profile(['LEADERSHIP'])).hasWorkspaceAccess).toBe(false);
    const source = require('fs').readFileSync(require.resolve('../../src/modules/business/sales-crm/access/sales-crm-entitlement.ts'), 'utf8') as string;
    expect(source).not.toMatch(/roleLabel/);
  });

  it('removing a member writes only the membership row and one audit row: never the user, role, department or any lead', async () => {
    const tx: any = {
      salesCrmMember: {
        findUnique: jest.fn(async () => ({ userId: 'm', state: 'ACTIVE', displayName: null, departmentId: SD, roleLabel: null, activatedAt: NOW, removedAt: null, removalReason: null, user: { role: { name: 'EMPLOYEE' } } })),
        update: jest.fn(async ({ data }: any) => ({ userId: 'm', displayName: null, departmentId: SD, roleLabel: null, activatedAt: NOW, ...data })),
      },
      salesCrmAccessAudit: { create: jest.fn(async () => ({})) },
      user: { update: jest.fn() }, role: { update: jest.fn() }, department: { update: jest.fn() }, lead: { updateMany: jest.fn() },
    };
    const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    const service = new SalesCrmMembershipService(prisma, { now: () => NOW } as any);
    const result = await service.remove('admin', 'm', 'No longer on the team');
    expect(result.changed).toBe(true);
    expect(tx.salesCrmMember.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ state: 'REMOVED' }) }));
    expect(tx.salesCrmAccessAudit.create).toHaveBeenCalledTimes(1);
    for (const untouched of [tx.user.update, tx.role.update, tx.department.update, tx.lead.updateMany]) expect(untouched).not.toHaveBeenCalled();
  });

  it('the allowlist holds exactly the 12 approved people', () => {
    expect(TARGETS.map((t) => t.crmName).sort()).toEqual([
      'Ajay Singh', 'Gunjan Ranglani', 'Guru Thanumoorthy', 'Harshal Tilekar', 'Krunal Mehta', 'Mitali Kamble', 'Pavan Lalwani', 'Snehal Pokharkar', 'Sumedh Sadaphal', 'Sushant Gire', 'Tejas Kadam', 'Vaishnavi Bhandarkawthekar',
    ]);
    expect(new Set(TARGETS.map((t) => t.email.toLowerCase())).size).toBe(12);
  });
});

describe('Manager policy (Krunal and Tejas)', () => {
  it('holds exactly the approved Manager operations, from the role baseline plus LEADERSHIP', () => {
    for (const manager of [krunal(), tejas()]) expect([...manager.actions].sort()).toEqual([...APPROVED_MANAGER_ACTIONS].sort());
    expect([...(ROLE_BASELINE_ACTIONS.MANAGER ?? []), ...EVERYONE_ACTIONS].sort()).toEqual([...APPROVED_MANAGER_ACTIONS].sort());
    expect(actionsFor('MANAGER', [])).toEqual(actionsFor('MANAGER', ['LEADERSHIP'])); // LEADERSHIP adds nothing a Manager lacks
  });

  it('can open Deals, create and update leads, reassign and bulk-manage, and see Analytics and Activity Logs', () => {
    for (const manager of [krunal(), tejas()]) {
      for (const action of ['deals.work', 'deals.amount.view', 'leads.create', 'leads.update', 'leads.reassign', 'leads.bulk', 'analytics.view', 'crm.audit.view', 'requirements.manage', 'clients.view', 'trainers.view', 'database.view'] as SalesCrmAction[]) {
        expect(manager.actions).toContain(action);
      }
    }
  });

  it('never holds a reserved action, company scope, or the contact override', () => {
    for (const manager of [krunal(), tejas()]) {
      for (const reserved of RESERVED) expect(manager.actions).not.toContain(reserved);
      expect(manager.scope.level).toBe('DEPARTMENT');
    }
  });

  it('Krunal keeps Corporate Training as his scope', () => {
    expect(krunal().scope).toMatchObject({ level: 'DEPARTMENT', departmentIds: [CT], overridden: false });
  });

  it('Tejas: CRM scope is Sales & Delivery only, while Apex manager mappings are only inputs and stay intact', () => {
    const e = tejas();
    expect(e.scope).toMatchObject({ level: 'DEPARTMENT', departmentIds: [SD], overridden: true });
    for (const other of [QC, RETAIL, AIRD, OPS]) expect(e.scope.departmentIds).not.toContain(other);
    // Without the explicit CRM scope the Apex mappings would have widened it: the explicit profile is what narrows it.
    expect(evalFor(tejasUser, profile(['LEADERSHIP']), { managedDepartmentIds: tejasApexManaged, ledTeamIds: [] }).scope.departmentIds.sort()).toEqual([AIRD, QC, RETAIL, SD].sort());
    expect(tejasApexManaged).toEqual([SD, QC, RETAIL, AIRD]); // the Apex-side list is read, never written
    expect(tejasUser.departmentId).toBe(OPS);
  });

  it('a Manager can mutate in-scope leads and still sees contact details only on leads they own', () => {
    const policy = new LeadAccessPolicy({ isAdmin: (u: any) => ['ADMIN', 'SUPER_ADMIN'].includes(u?.role?.name) } as any);
    const manager = { id: 'krunal', role: { name: 'MANAGER' }, salesCrmEntitlement: krunal() };
    const someoneElses: any = { id: 'l1', ownerId: 'other', email: 'a@b.test', phone: '+911', alternatePhone: '+912', linkedin: 'https://linkedin.com/in/x', accessGrants: [] };
    const own: any = { ...someoneElses, id: 'l2', ownerId: 'krunal' };
    expect(policy.canMutate(someoneElses, manager)).toBe(true);
    expect(policy.canViewContact(someoneElses, manager)).toBe(false);
    expect(policy.canViewContact(own, manager)).toBe(true);
    const redacted: any = toLeadView(someoneElses, manager, policy);
    expect(redacted).toMatchObject({ email: null, phone: null, alternatePhone: null, linkedin: null });
    expect(redacted.access).toMatchObject({ canViewContact: false, canEdit: true });
    const visible: any = toLeadView(own, manager, policy);
    expect(visible).toMatchObject({ email: 'a@b.test', phone: '+911', linkedin: 'https://linkedin.com/in/x' });
    // sensitive activity text also stays with the owner
    expect(policy.canViewActivitySensitive(someoneElses, manager)).toBe(false);
  });

  it('only Managers (never Employees or Team Leads) gain the non-owner mutation rule', () => {
    const policy = new LeadAccessPolicy({ isAdmin: () => false } as any);
    const lead: any = { id: 'l', ownerId: 'other', accessGrants: [] };
    expect(policy.canMutate(lead, { id: 'e', role: { name: 'EMPLOYEE' }, salesCrmEntitlement: employee(['PRE_SALES']) })).toBe(false);
    expect(policy.canMutate(lead, { id: 's', role: { name: 'TEAM_LEAD' }, salesCrmEntitlement: sumedh() })).toBe(false);
    expect(policy.canMutate(lead, { id: 'm', role: { name: 'MANAGER' }, salesCrmEntitlement: { actions: ['leads.view'] } })).toBe(false); // needs leads.update
  });
});

describe('Sumedh (Team Lead acting as Sales & Delivery department lead)', () => {
  it('has explicit Sales & Delivery DEPARTMENT scope and no team', () => {
    expect(sumedh().scope).toMatchObject({ level: 'DEPARTMENT', departmentIds: [SD], teamIds: [], overridden: true });
  });

  it('can open Deals, Analytics, Activity Logs, Requirements, Clients, Trainers and Database view; keeps his approved functions', () => {
    const e = sumedh();
    expect(e.functions).toEqual(SALES_CRM_FUNCTIONS.filter((f) => sumedhFunctions.includes(f)));
    for (const action of ['deals.work', 'deals.amount.view', 'analytics.view', 'crm.audit.view', 'requirements.manage', 'clients.view', 'trainers.view', 'database.view', 'leads.view'] as SalesCrmAction[]) expect(e.actions).toContain(action);
  });

  it('holds no reserved action, no bulk, no contact override, no company scope', () => {
    const e = sumedh();
    for (const reserved of RESERVED) expect(e.actions).not.toContain(reserved);
    expect(e.actions).not.toContain('leads.bulk');
    expect(e.scope.level).not.toBe('COMPANY');
  });

  it('sees contact details only on leads he owns and cannot mutate another owner\'s lead', () => {
    const policy = new LeadAccessPolicy({ isAdmin: () => false } as any);
    const user = { id: 'sumedh', role: { name: 'TEAM_LEAD' }, salesCrmEntitlement: sumedh() };
    const other: any = { id: 'l', ownerId: 'other', email: 'a@b.test', accessGrants: [] };
    expect(policy.canViewContact(other, user)).toBe(false);
    expect(policy.canViewContact({ ...other, ownerId: 'sumedh' }, user)).toBe(true);
    expect(policy.canMutate(other, user)).toBe(false);
  });
});

describe('Employees', () => {
  const sets: Array<[string, string[]]> = [['PRE_SALES', ['PRE_SALES']], ['PRE_SALES+SOURCING', ['PRE_SALES', 'SOURCING']], ['DELIVERY_OPERATION+PRE_SALES+SOURCING', ['DELIVERY_OPERATION', 'PRE_SALES', 'SOURCING']]];
  it.each(sets)('%s: OWN scope, no Deals, no Analytics, no Activity Logs, no Settings, no reserved action', (_name, functions) => {
    const e = employee(functions);
    expect(e.scope).toMatchObject({ level: 'OWN', departmentIds: [], teamIds: [] });
    for (const denied of ['deals.work', 'analytics.view', 'crm.audit.view', 'crm.settings.manage', 'crm.access.admin', 'leads.bulk', ...RESERVED] as SalesCrmAction[]) expect(e.actions).not.toContain(denied);
  });
  it('keeps the function-based operations', () => {
    expect(employee(['PRE_SALES']).actions).toEqual(expect.arrayContaining(['leads.create', 'leads.update', 'leads.activity.create', 'followups.manage', 'requirements.manage', 'clients.view', 'database.view', 'leads.import']));
    expect(employee(['PRE_SALES', 'SOURCING']).actions).toEqual(expect.arrayContaining(['sourcing.work', 'trainers.view', 'trainers.manage', 'sourcing.trainer_budget.view']));
    expect(employee(['DELIVERY_OPERATION']).actions).toEqual(expect.arrayContaining(['delivery.work', 'trainers.view', 'clients.view']));
  });
});

describe('reserved Admin-only actions cannot be obtained by a non-admin', () => {
  const nonAdminRoles = ['MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN'];
  it('through any function, the role baselines, or an ALLOW override', () => {
    const allow = RESERVED.map((action) => ({ action, effect: 'ALLOW' as const }));
    for (const role of nonAdminRoles) {
      expect(actionsFor(role, [...SALES_CRM_FUNCTIONS], allow).filter((a) => RESERVED.includes(a))).toEqual([]);
      for (const fn of SALES_CRM_FUNCTIONS as readonly SalesCrmFunctionId[]) expect(actionsFor(role, [fn]).filter((a) => RESERVED.includes(a))).toEqual([]);
    }
    expect(ADMIN_ONLY_ACTIONS).toEqual(expect.arrayContaining([...RESERVED]));
    expect(FUNCTION_ACTIONS.SYSTEM_ADMINISTRATION).toEqual(['crm.audit.view']);
  });

  it('through a stored override that already exists (it is stripped at evaluation)', () => {
    const e = evalFor(person({ roleName: 'MANAGER' }), profile(['LEADERSHIP'], { actionOverrides: RESERVED.map((action) => ({ action, effect: 'ALLOW' as const })), reason: 'x' }));
    for (const reserved of RESERVED) expect(e.actions).not.toContain(reserved);
  });

  it('the administration API refuses to store an ALLOW override for any of them (manually submitted payloads included)', async () => {
    const service: any = Object.create(SalesCrmAuthorizationService.prototype);
    service.prisma = { department: { count: jest.fn(async () => 0) }, team: { count: jest.fn(async () => 0) } };
    for (const reserved of RESERVED) {
      await expect(service.validateConfig('MANAGER', { mode: 'DERIVED', functions: ['LEADERSHIP'], actionOverrides: [{ action: reserved, effect: 'ALLOW' }], reason: 'try' })).rejects.toThrow(/reserved for Admin and Super Admin/);
    }
    await expect(service.validateConfig('EMPLOYEE', { mode: 'DERIVED', functions: ['SYSTEM_ADMINISTRATION'], reason: 'x' })).resolves.toBeDefined(); // the function exists but carries nothing reserved
  });

  it('Admin and Super Admin keep every reserved operation', () => {
    for (const roleName of ['ADMIN', 'SUPER_ADMIN']) for (const reserved of RESERVED) expect(actionsFor(roleName, [])).toContain(reserved);
  });
});

describe('backend guards: Settings and every reserved route are closed to non-admins', () => {
  const reflector = new Reflector();
  const guardFor = (entitlement: any) => new SalesCrmAccessGuard(reflector, { snapshot: async () => entitlement } as any);
  const context = (controller: any, method: string, roleName: string): ExecutionContext => ({
    getHandler: () => controller.prototype[method],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u', role: { name: roleName } } }) }),
  } as any);
  const routes = (controller: any) => Object.getOwnPropertyNames(controller.prototype).filter((n) => n !== 'constructor' && typeof controller.prototype[n] === 'function' && Reflect.getMetadata('path', controller.prototype[n]) !== undefined);
  const required = (controller: any, method: string): string[] => {
    const merged = [...(Reflect.getMetadata('salesCrmRequirements', controller) ?? []), ...(Reflect.getMetadata('salesCrmRequirements', controller.prototype[method]) ?? [])];
    return [...new Set(merged.flatMap((r: any) => r.actions ?? []))];
  };
  const call = async (entitlement: any, controller: any, method: string, roleName: string) => {
    try { return await guardFor(entitlement).canActivate(context(controller, method, roleName)); } catch (error) { return error; }
  };

  it('every Settings, Templates, Database-management, import, export and archive route requires an Admin-only action', () => {
    const adminOnly = new Set<string>(RESERVED);
    for (const controller of [SettingsController, TemplatesController]) for (const method of routes(controller)) expect(required(controller, method).some((a) => adminOnly.has(a))).toBe(true);
    for (const method of routes(SalesCrmExportsController)) expect(required(SalesCrmExportsController, method).some((a) => adminOnly.has(a))).toBe(true);
    // Lead import stays with the approved PRE_SALES function; every Database import route is reserved.
    for (const method of routes(SalesCrmImportsController)) {
      const actions = required(SalesCrmImportsController, method);
      expect(actions.some((a) => adminOnly.has(a)) || actions.every((a) => a === 'leads.import')).toBe(true);
    }
    expect(required(SettingsController, 'getConfiguration')).toEqual(['crm.settings.manage']);
    expect(required(SettingsController, 'getCompanyProfile')).toEqual(['crm.settings.manage']);
    expect(required(LeadsController, 'remove')).toEqual(['leads.delete']);
    expect(required(LeadsController, 'updateActivity')).toEqual(['leads.sensitive.edit']);
    expect(required(LeadsController, 'deleteActivity')).toEqual(['leads.sensitive.edit']);
    const dbWrites = routes(SalesCrmMasterDataController).filter((m) => required(SalesCrmMasterDataController, m).some((a) => ['database.manage', 'database.archive'].includes(a)));
    expect(dbWrites.length).toBeGreaterThan(0);
  });

  it('Managers, the Team Lead and Employees are refused on every one of those routes; Settings reads included', async () => {
    const people: Array<[string, any, string]> = [['Krunal', { ...krunal(), userId: 'u' }, 'MANAGER'], ['Tejas', { ...tejas(), userId: 'u' }, 'MANAGER'], ['Sumedh', { ...sumedh(), userId: 'u' }, 'TEAM_LEAD'], ['Employee', { ...employee(['PRE_SALES', 'SOURCING']), userId: 'u' }, 'EMPLOYEE']];
    const reservedRoutes: Array<[any, string]> = [];
    for (const controller of [SettingsController, TemplatesController, SalesCrmImportsController, SalesCrmExportsController]) for (const method of routes(controller)) if (required(controller, method).some((a) => (RESERVED as readonly string[]).includes(a))) reservedRoutes.push([controller, method]);
    for (const method of routes(SalesCrmMasterDataController)) if (required(SalesCrmMasterDataController, method).some((a) => ['database.manage', 'database.archive'].includes(a))) reservedRoutes.push([SalesCrmMasterDataController, method]);
    reservedRoutes.push([LeadsController, 'remove'], [LeadsController, 'updateActivity'], [LeadsController, 'deleteActivity']);
    for (const [, entitlement, role] of people) {
      for (const [controller, method] of reservedRoutes) {
        const outcome: any = await call(entitlement, controller, method, role);
        expect(outcome).toBeInstanceOf(ForbiddenException);
      }
    }
  });

  it('CRM access administration is refused to every non-admin, even a Manager holding every function', async () => {
    const everything = evalFor(person({ roleName: 'MANAGER' }), profile([...SALES_CRM_FUNCTIONS]));
    for (const controller of [SalesCrmAccessAdminController, SalesCrmAccessUsersController]) {
      for (const method of routes(controller)) {
        const outcome: any = await call({ ...everything, userId: 'u' }, controller, method, 'MANAGER');
        expect(outcome).toBeInstanceOf(ForbiddenException);
        expect(outcome.getResponse().code).toBe('SALES_CRM_ADMIN_REQUIRED');
      }
    }
  });

  it('Admin and Super Admin pass the same routes', async () => {
    const adminEntitlement = { ...evalFor(person({ roleName: 'SUPER_ADMIN' }), null), userId: 'u' };
    for (const [controller, method] of [[SettingsController, 'getConfiguration'], [SettingsController, 'updateConfiguration'], [SalesCrmExportsController, routes(SalesCrmExportsController)[0]], [LeadsController, 'remove']] as Array<[any, string]>) {
      expect(await call(adminEntitlement, controller, method, 'SUPER_ADMIN')).toBe(true);
    }
    expect(await call({ ...evalFor(person({ roleName: 'ADMIN' }), null), userId: 'u' }, SalesCrmAccessAdminController, routes(SalesCrmAccessAdminController)[0], 'ADMIN')).toBe(true);
  });

  it('Deals and the Dashboard report filters: Admins, Managers and Sumedh pass; Employees are refused', async () => {
    const dealRoute = routes(DealsController)[0];
    const analyticsRoute = 'filterOptions';
    const admin = { ...evalFor(person({ roleName: 'ADMIN' }), null), userId: 'u' };
    for (const entitlement of [admin, { ...krunal(), userId: 'u' }, { ...tejas(), userId: 'u' }, { ...sumedh(), userId: 'u' }]) {
      expect(await call(entitlement, DealsController, dealRoute, 'MANAGER')).toBe(true);
      expect(await call(entitlement, DashboardSectionsController, analyticsRoute, 'MANAGER')).toBe(true);
    }
    for (const functions of [['PRE_SALES'], ['PRE_SALES', 'SOURCING'], ['DELIVERY_OPERATION', 'PRE_SALES', 'SOURCING']]) {
      const entitlement = { ...employee(functions), userId: 'u' };
      expect(await call(entitlement, DealsController, dealRoute, 'EMPLOYEE')).toBeInstanceOf(ForbiddenException);
      expect(await call(entitlement, DashboardSectionsController, analyticsRoute, 'EMPLOYEE')).toBeInstanceOf(ForbiddenException);
      expect(await call(entitlement, AuditController, routes(AuditController)[0], 'EMPLOYEE')).toBeInstanceOf(ForbiddenException);
    }
  });
});

describe('internal assignees must be ACTIVE Sales CRM members', () => {
  it('a requirement owner who is not an active member is rejected (a manually supplied Apex user id included)', async () => {
    const service: any = Object.create(RequirementCreationService.prototype);
    const findFirst = jest.fn(async ({ where }: any) => (where.salesCrmMember?.is?.state === 'ACTIVE' && where.id === 'member' ? { id: 'member' } : null));
    const tx: any = { user: { findFirst } };
    await expect(service.assertActiveUser(tx, 'member', 'ownerId')).resolves.toBeUndefined();
    await expect(service.assertActiveUser(tx, 'apex-only-user', 'ownerId')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.assertActiveUser(tx, 'apex-only-user', 'ownerId')).rejects.toThrow(/active Sales CRM member/);
    expect(findFirst.mock.calls[0][0].where).toMatchObject({ isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } } });
  });

  it('a sourcing owner who is not an active member is not eligible: entitlement is evaluated, membership first', async () => {
    const nonMember = evalFor(person({ id: 'komal', roleName: 'ADMIN', crmMember: false }), null);
    const member = evalFor(person({ id: 'ajay' }), profile(['PRE_SALES', 'SOURCING']));
    const prisma: any = { user: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, isActive: true, isSystemAccount: false })) } };
    const authz: any = { snapshot: jest.fn(async (id: string) => (id === 'ajay' ? member : nonMember)) };
    const service = new SourcingOwnerEligibilityService(prisma, authz);
    expect(await service.isEligible('ajay')).toBe(true);
    expect(await service.isEligible('komal')).toBe(false);
    await expect(service.assertEligible('komal', 'The sourcing lead')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('internal user destinations must be active members; team and department destinations are unchanged, and no external contact is read here', async () => {
    const service: any = Object.create(CommunicationsService.prototype);
    const userFind = jest.fn(async () => [{ id: 'member' }]);
    service.prisma = { user: { findMany: userFind }, team: { findMany: jest.fn(async () => [{ id: 't1' }]) }, department: { findMany: jest.fn(async () => [{ id: 'd1' }]) } };
    await service.validateTeamsRecipients([{ type: 'user', id: 'member' }, { type: 'team', id: 't1' }, { type: 'department', id: 'd1' }]);
    expect((userFind.mock.calls[0] as any)[0].where).toMatchObject({ isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } } });
    await expect(service.validateTeamsRecipients([{ type: 'user', id: 'not-a-member' }])).rejects.toBeDefined();
    expect((service.prisma.team.findMany.mock.calls[0] as any)[0].where).toEqual({ id: { in: ['t1'] }, isActive: true }); // groups keep their rule
  });
});

describe('Snehal Pokharkar: CRM department aligned with her Apex department', () => {
  const dept = [
    { id: SD, name: 'Sales & Delivery', salesCrmDefaultAccess: true },
    { id: CT, name: 'Corporate Training', salesCrmDefaultAccess: true },
  ];
  const snehal: UserRow = { id: 'u-snehal', name: 'Snehal P', email: 'Snehal.P@technoedgels.com', isActive: true, isSystemAccount: false, employmentState: 'ACTIVE', role: 'EMPLOYEE', department: 'Sales & Delivery' };
  const member = (departmentId: string) => ({ userId: 'u-snehal', state: 'ACTIVE', reason: 'x', displayName: 'Snehal Pokharkar', departmentId, roleLabel: null });
  const plan = (departmentId: string) => analyse({ users: [snehal], departments: dept, membershipTableExists: true, existingMembers: [member(departmentId)] }, '', true);
  const row = (report: ReturnType<typeof analyse>) => report.rows.find((r) => r.crmName === 'Snehal Pokharkar')!;

  it('the plan changes only her CRM department (Corporate Training -> Sales & Delivery); name, role and Apex department are untouched', () => {
    const r = row(plan(CT));
    expect(r.willChange).toBe(true);
    expect(r.desired).toMatchObject({ departmentId: SD, displayName: 'Snehal Pokharkar', roleLabel: null }); // her CRM display name is preserved
    expect(r.globalDepartmentUnchanged).toBe(true);
    expect(r.account).toMatchObject({ globalRole: 'EMPLOYEE', globalDepartment: 'Sales & Delivery' });
  });

  it('once aligned, the plan is a no-op', () => {
    expect(row(plan(SD)).willChange).toBe(false);
    expect(plan(SD).totals.planned).toBe(0);
  });

  it('the canonical membership service writes exactly one MEMBER_UPDATED audit row (before Corporate Training, after Sales & Delivery) and nothing else; a repeat writes nothing', async () => {
    let stored: any = { id: 'm1', userId: 'u-snehal', state: 'ACTIVE', displayName: 'Snehal Pokharkar', departmentId: CT, roleLabel: null, reason: 'x', activatedAt: NOW, removedAt: null, removalReason: null };
    const audits: any[] = [];
    const tx: any = {
      user: { findUnique: jest.fn(async () => ({ id: 'u-snehal', isActive: true, isSystemAccount: false })), update: jest.fn() },
      department: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) },
      salesCrmMember: {
        findUnique: jest.fn(async () => stored),
        update: jest.fn(async ({ data }: any) => { stored = { ...stored, ...data }; return stored; }),
        create: jest.fn(),
      },
      salesCrmAccessAudit: { create: jest.fn(async ({ data }: any) => { audits.push(data); return data; }) },
      lead: { updateMany: jest.fn() }, salesCrmLeadOwnershipHistory: { create: jest.fn() },
    };
    const service = new SalesCrmMembershipService({ $transaction: jest.fn(async (fn: any) => fn(tx)) } as any, { now: () => NOW } as any);
    const first = await service.upsert('admin', 'u-snehal', { departmentId: SD, displayName: 'Snehal Pokharkar', roleLabel: null, reason: ALIGNMENT_REASON });
    expect(first.changed).toBe(true);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'MEMBER_UPDATED', reason: 'Align Sales CRM department with the approved Apex department change.' });
    expect(audits[0].before).toMatchObject({ departmentId: CT, displayName: 'Snehal Pokharkar', state: 'ACTIVE' });
    expect(audits[0].after).toMatchObject({ departmentId: SD, displayName: 'Snehal Pokharkar', state: 'ACTIVE' });
    expect(tx.salesCrmMember.create).not.toHaveBeenCalled(); // not recreated
    expect(tx.user.update).not.toHaveBeenCalled(); // account, department, password and employment untouched
    expect(tx.lead.updateMany).not.toHaveBeenCalled(); // historical ownership untouched
    expect(tx.salesCrmLeadOwnershipHistory.create).not.toHaveBeenCalled();
    const second = await service.upsert('admin', 'u-snehal', { departmentId: SD, displayName: 'Snehal Pokharkar', roleLabel: null, reason: ALIGNMENT_REASON });
    expect(second.changed).toBe(false);
    expect(audits).toHaveLength(1); // the repeat writes nothing
  });

  it('her entitlement keeps EMPLOYEE, PRE_SALES + SOURCING and OWN scope with the new CRM department, and stays active', () => {
    const e = evalFor(person({ id: 'u-snehal', crmDepartmentId: SD }), profile(['PRE_SALES', 'SOURCING']));
    expect(e).toMatchObject({ hasWorkspaceAccess: true, status: 'ACTIVE', functions: ['PRE_SALES', 'SOURCING'] });
    expect(e.scope.level).toBe('OWN');
  });

  it('the dry-run target and the department scope helpers place her in Sales & Delivery, no longer in Corporate Training', () => {
    expect(TARGETS.find((t) => t.crmName === 'Snehal Pokharkar')!.crmDepartment).toBe('Sales & Delivery');
    expect(TARGETS.filter((t) => t.crmDepartment === 'Corporate Training').map((t) => t.crmName).sort()).toEqual(['Ajay Singh', 'Krunal Mehta', 'Vaishnavi Bhandarkawthekar']);
    expect(TARGETS.filter((t) => t.crmDepartment === 'Sales & Delivery').map((t) => t.crmName)).toContain('Snehal Pokharkar');
  });
});

describe('leads.contact.view is reserved for Admin and Super Admin; owners keep their own leads\' contact details', () => {
  const adminPolicy = { isAdmin: (u: any) => ['ADMIN', 'SUPER_ADMIN'].includes(u?.role?.name) } as any;
  const policy = new LeadAccessPolicy(adminPolicy);
  const lead = (ownerId: string): any => ({ id: `lead-${ownerId}`, ownerId, email: 'who@example.test', phone: '+919000000001', alternatePhone: '+919000000002', linkedin: 'https://linkedin.com/in/someone', accessGrants: [] });
  const CONTACT_FIELDS = ['email', 'phone', 'alternatePhone', 'linkedin'] as const;
  const actor = (id: string, role: string, entitlement: any) => ({ id, role: { name: role }, salesCrmEntitlement: entitlement });

  it('1. a non-admin ALLOW override for leads.contact.view is rejected by the administration API, for every non-admin role', async () => {
    const service: any = Object.create(SalesCrmAuthorizationService.prototype);
    service.prisma = { department: { count: jest.fn(async () => 0) }, team: { count: jest.fn(async () => 0) } };
    for (const role of ['MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN']) {
      await expect(service.validateConfig(role, { mode: 'DERIVED', functions: ['LEADERSHIP'], actionOverrides: [{ action: 'leads.contact.view', effect: 'ALLOW' }], reason: 'try' })).rejects.toThrow(/leads\.contact\.view is reserved for Admin and Super Admin/);
    }
  });

  it('2. a previously stored ALLOW override is stripped during entitlement evaluation, and no function or baseline carries it', () => {
    for (const roleName of ['MANAGER', 'TEAM_LEAD', 'EMPLOYEE', 'INTERN']) {
      const stored = evalFor(person({ roleName }), profile([...SALES_CRM_FUNCTIONS], { actionOverrides: [{ action: 'leads.contact.view', effect: 'ALLOW' }], reason: 'old' }));
      expect(stored.actions).not.toContain('leads.contact.view');
      expect(actionsFor(roleName, [...SALES_CRM_FUNCTIONS])).not.toContain('leads.contact.view');
    }
    for (const fn of SALES_CRM_FUNCTIONS) expect(FUNCTION_ACTIONS[fn]).not.toContain('leads.contact.view'); // SYSTEM_ADMINISTRATION included
    for (const baseline of Object.values(ROLE_BASELINE_ACTIONS)) expect(baseline).not.toContain('leads.contact.view');
    expect(ADMIN_ONLY_ACTIONS).toContain('leads.contact.view');
  });

  const people: Array<[string, any, string]> = [
    ['Manager (Krunal)', actor('krunal', 'MANAGER', krunal()), 'krunal'],
    ['Manager (Tejas)', actor('tejas', 'MANAGER', tejas()), 'tejas'],
    ['Team Lead (Sumedh, Sales & Delivery)', actor('sumedh', 'TEAM_LEAD', sumedh()), 'sumedh'],
    ['Employee (PRE_SALES + SOURCING)', actor('emp', 'EMPLOYEE', employee(['PRE_SALES', 'SOURCING'])), 'emp'],
  ];

  it.each(people)('3-5, 7. %s: phone, email, alternate phone and LinkedIn are visible on their own lead and redacted on another owner\'s', (_label, user, id) => {
    expect(user.salesCrmEntitlement.actions).not.toContain('leads.contact.view');
    const own: any = toLeadView(lead(id), user, policy);
    for (const field of CONTACT_FIELDS) expect(own[field]).not.toBeNull();
    expect(own.access.canViewContact).toBe(true);
    const other: any = toLeadView(lead('someone-else-in-scope'), user, policy);
    for (const field of CONTACT_FIELDS) expect(other[field]).toBeNull();
    expect(other.access.canViewContact).toBe(false);
  });

  it('6, 7. Admin and Super Admin see all four contact fields on any lead', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      const user = actor('boss', role, evalFor(person({ id: 'boss', roleName: role }), null));
      expect(user.salesCrmEntitlement.actions).toContain('leads.contact.view');
      const view: any = toLeadView(lead('anyone'), user, policy);
      for (const field of CONTACT_FIELDS) expect(view[field]).not.toBeNull();
      expect(view.access.canViewContact).toBe(true);
    }
  });

  it('former-owner behaviour is unchanged: a live grant keeps contact visible read-only, a revoked one does not, and neither widens anyone else', () => {
    const user = actor('former', 'EMPLOYEE', employee(['PRE_SALES']));
    const granted: any = { ...lead('new-owner'), accessGrants: [{ userId: 'former', revokedAt: null }] };
    const revoked: any = { ...lead('new-owner'), accessGrants: [{ userId: 'former', revokedAt: new Date() }] };
    expect(policy.canViewContact(granted, user)).toBe(true);
    expect(policy.canMutate(granted, user)).toBe(false);
    expect(policy.canViewContact(revoked, user)).toBe(false);
  });

  it('8. no other Manager operation was removed: the approved action set is exactly as before', () => {
    for (const manager of [krunal(), tejas()]) expect([...manager.actions].sort()).toEqual([...APPROVED_MANAGER_ACTIONS].sort());
    expect(sumedh().actions).toEqual(expect.arrayContaining(['deals.work', 'analytics.view', 'crm.audit.view', 'leads.update', 'leads.reassign']));
    expect(krunal().scope).toMatchObject({ level: 'DEPARTMENT', departmentIds: [CT] });
    expect(tejas().scope).toMatchObject({ level: 'DEPARTMENT', departmentIds: [SD] });
    const manager = actor('krunal', 'MANAGER', krunal());
    expect(policy.canMutate(lead('other'), manager)).toBe(true); // departmental work still allowed, contact still redacted
  });
});
