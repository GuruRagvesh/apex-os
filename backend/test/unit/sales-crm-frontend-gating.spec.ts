/**
 * Phase 0E: the browser's Sales CRM gating follows the backend entitlement
 * only. Pure route rules run directly; the layouts are checked at source
 * level for the things that only exist in markup.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { CRM_ROUTES, canOpenRoute, firstOpenRoute, isRouteLive, routeForPath, seesUnmigratedPreview } from '../../../platforms/business/sales-crm/shell/frontend/lib/crm-routes';
import { evaluateSalesCrmEntitlement, publicEntitlement, EntitlementUserInput } from '../../src/modules/business/sales-crm/access/sales-crm-entitlement';

const root = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const NOW = new Date('2026-11-02T06:30:00.000Z');
const user = (over: Partial<EntitlementUserInput> = {}): EntitlementUserInput => ({
  id: 'u', roleName: 'EMPLOYEE', departmentId: 'd', isActive: true, employmentState: 'ACTIVE', accessEndsAt: null,
  isSystemAccount: false, crmMember: true, departmentDefaultAccess: true, currentEmploymentPeriodId: 'p1', ...over,
});
const withFunctions = (functions: string[], over: Partial<EntitlementUserInput> = {}) => publicEntitlement(evaluateSalesCrmEntitlement(user(over), {
  mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions,
  actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: 'p1', version: 1,
}, { managedDepartmentIds: [], ledTeamIds: [] }, NOW));
const open = (e: any) => CRM_ROUTES.filter((r) => canOpenRoute(r, e)).map((r) => r.label);

describe('Sales CRM navigation from the backend entitlement', () => {
  it('no workspace access opens nothing', () => {
    expect(open(publicEntitlement(evaluateSalesCrmEntitlement(user({ crmMember: true, departmentDefaultAccess: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, NOW)))).toEqual([]);
    expect(open(null)).toEqual([]);
  });
  it('workspace without functions opens only the dashboard and Sales Reports (for everyone since 23 Dec 2026)', () => {
    expect(open(withFunctions([]))).toEqual(['Sales Dashboard', 'Sales Reports']);
  });
  it('Pre-Sales sees Leads, Client journey, Requirements, Clients, Sales Reports, Database and Settings (for its Database tab, owner 2026-12-14), but not Deals', () => {
    expect(open(withFunctions(['PRE_SALES']))).toEqual(['Sales Dashboard', 'Leads', 'Client journey', 'Requirement Sourcing', 'Clients', 'Sales Reports', 'Database', 'Settings']);
  });
  it('Sourcing alone does not see Leads', () => {
    const labels = open(withFunctions(['SOURCING']));
    expect(labels).toContain('Requirement Sourcing');
    expect(labels).not.toContain('Leads');
  });
  it('System Administration opens no extra CRM page (its log is in the Apex Activity log), never Apex access administration', () => {
    const e = withFunctions(['SYSTEM_ADMINISTRATION']);
    expect(open(e)).toEqual(['Sales Dashboard', 'Sales Reports']);
    expect(e.actions).not.toContain('crm.access.admin');
  });
  it('Admin opens everything and keeps the labelled preview of unmigrated pages', () => {
    const admin = publicEntitlement(evaluateSalesCrmEntitlement(user({ roleName: 'ADMIN', crmMember: true, departmentDefaultAccess: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, NOW));
    expect(open(admin)).toHaveLength(CRM_ROUTES.length);
    expect(seesUnmigratedPreview(admin)).toBe(true);
    expect(seesUnmigratedPreview(withFunctions(['SALES']))).toBe(false);
  });
  it('lands non-admins on the first live page', () => {
    // The Dashboard is live since WP-16 and open to everyone with workspace access, so it is the first live page for every non-admin.
    expect(firstOpenRoute(withFunctions(['SALES']))?.href).toBe('/sales-crm/dashboard');
    expect(firstOpenRoute({ hasWorkspaceAccess: true, actions: ['clients.view', 'trainers.view'] })?.href).toBe('/sales-crm/dashboard');
    expect(firstOpenRoute({ hasWorkspaceAccess: true, actions: ['trainers.view'] })?.href).toBe('/sales-crm/dashboard');
    expect(routeForPath('/sales-crm/clients/c1')?.href).toBe('/sales-crm/clients');
    expect(routeForPath('/sales-crm/trainers/t1')?.href).toBe('/sales-crm/trainers');
    // The pipeline landing is not a menu route: it redirects.
    expect(routeForPath('/sales-crm/pipeline')).toBeNull();
    expect(routeForPath('/sales-crm')?.href).toBe('/sales-crm/dashboard');
    expect(routeForPath('/sales-crm/leads/abc')?.href).toBe('/sales-crm/leads');
    expect(routeForPath('/sales-crm/requirements-sourcing/r1')?.href).toBe('/sales-crm/requirements-sourcing');
    expect(CRM_ROUTES.filter((r) => r.migrated).map((r) => r.label)).toEqual(['Sales Dashboard', 'Leads', 'Client journey', 'Requirement Sourcing', 'Clients', 'Trainers', 'Deals', 'Sales Reports', 'Database', 'Settings']);
  });
  it('Sales Dashboard, Leads, Client journey, Requirement Sourcing, Deals, Clients, Trainers, Sales Reports, Database and Settings are live without any flag (Sales Reports, then Analytics and Reports, since #274); the other pages are still unmigrated', () => {
    const before = process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
    try {
      delete process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Leads')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Client journey')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Database')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Clients')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Trainers')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Requirement Sourcing')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Deals')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Sales Dashboard')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Settings')!)).toBe(true);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Sales Reports')!)).toBe(true);
      expect(CRM_ROUTES.filter((r) => !['Sales Dashboard', 'Leads', 'Client journey', 'Requirement Sourcing', 'Deals', 'Clients', 'Trainers', 'Sales Reports', 'Database', 'Settings'].includes(r.label)).some(isRouteLive)).toBe(false);
    } finally {
      if (before !== undefined) process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED = before;
    }
  });
});

describe('Sales CRM gating source contract', () => {
  const layout = read('frontend/app/(workspaces)/sales-crm/layout.tsx');
  const sidebar = read('frontend/components/layout/sidebar.tsx');
  const client = read('shared/auth/frontend/authenticated-api-client.ts');
  const access = read('platforms/business/sales-crm/shared/frontend/api/sales-crm-access-api.ts');

  it('the workspace layout never decides from the cached role', () => {
    expect(layout).not.toMatch(/role === 'ADMIN'|SUPER_ADMIN'/);
    expect(layout).toContain('hasWorkspaceAccess');
    // Nothing protected renders before the backend answered.
    expect(layout).toMatch(/if \(!ready\)/);
  });
  it('the Apex workspace menu shows Sales CRM only from the entitlement', () => {
    expect(sidebar).toMatch(/const showCRM\s*=\s*showsSalesCrmWorkspace\(salesCrm, user\?\.id\)/);
    // No role or department fallback next to it.
    expect(sidebar).not.toMatch(/showCRM[^\n]*(isAdmin|SUPER_ADMIN|role)/);
  });
  it('a SALES_CRM_* refusal is announced, not redirected, by the transport', () => {
    expect(client).toContain("data.code.startsWith('SALES_CRM_')");
    expect(client).toContain('SALES_CRM_FORBIDDEN_EVENT');
  });
  it('the entitlement is never persisted in the browser', () => {
    expect(access).not.toMatch(/persist\(|localStorage\.(get|set)Item|from 'zustand\/middleware'/);
  });
  it('the standalone CRM user administration is no longer rendered', () => {
    const settings = read('platforms/business/sales-crm/settings/frontend/components/SalesCrmSettings.tsx');
    expect(settings).not.toMatch(/<UserManagement|<RolePermissions/);
    expect(settings).not.toContain('User Management"'); // owner 2026-12-17: people and roles are only in Apex OS
  });
  it('Create User sends no password from the form', () => {
    const screen = read('platforms/core/users/administration/frontend/screens/UsersScreen.tsx');
    expect(screen).toMatch(/createMutation\.mutate\(\{ name: form\.name, email: form\.email, roleId/);
  });
});
