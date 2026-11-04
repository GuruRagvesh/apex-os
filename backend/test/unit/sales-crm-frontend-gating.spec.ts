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
  isSystemAccount: false, departmentDefaultAccess: true, currentEmploymentPeriodId: 'p1', ...over,
});
const withFunctions = (functions: string[], over: Partial<EntitlementUserInput> = {}) => publicEntitlement(evaluateSalesCrmEntitlement(user(over), {
  mode: 'DERIVED', startsAt: null, expiresAt: null, scopeLevel: null, scopeDepartmentIds: [], scopeTeamIds: [], functions,
  actionOverrides: [], reason: null, endedAt: null, employmentPeriodId: 'p1', version: 1,
}, { managedDepartmentIds: [], ledTeamIds: [] }, NOW));
const open = (e: any) => CRM_ROUTES.filter((r) => canOpenRoute(r, e)).map((r) => r.label);

describe('Sales CRM navigation from the backend entitlement', () => {
  it('no workspace access opens nothing', () => {
    expect(open(publicEntitlement(evaluateSalesCrmEntitlement(user({ departmentDefaultAccess: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, NOW)))).toEqual([]);
    expect(open(null)).toEqual([]);
  });
  it('workspace without functions opens only the dashboard', () => {
    expect(open(withFunctions([]))).toEqual(['Dashboard']);
  });
  it('Pre-Sales sees Leads, Requirements and Database, but not Deals, Analytics or Settings', () => {
    expect(open(withFunctions(['PRE_SALES']))).toEqual(['Dashboard', 'Leads', 'Requirements & Sourcing', 'Database']);
  });
  it('Sourcing alone does not see Leads', () => {
    const labels = open(withFunctions(['SOURCING']));
    expect(labels).toContain('Requirements & Sourcing');
    expect(labels).not.toContain('Leads');
  });
  it('System Administration opens CRM Settings only, never Apex access administration', () => {
    const e = withFunctions(['SYSTEM_ADMINISTRATION']);
    expect(open(e)).toEqual(['Dashboard', 'Settings']);
    expect(e.actions).not.toContain('crm.access.admin');
  });
  it('Admin opens everything and keeps the labelled preview of unmigrated pages', () => {
    const admin = publicEntitlement(evaluateSalesCrmEntitlement(user({ roleName: 'ADMIN', departmentDefaultAccess: false }), null, { managedDepartmentIds: [], ledTeamIds: [] }, NOW));
    expect(open(admin)).toHaveLength(CRM_ROUTES.length);
    expect(seesUnmigratedPreview(admin)).toBe(true);
    expect(seesUnmigratedPreview(withFunctions(['SALES']))).toBe(false);
  });
  it('lands non-admins on the first live page', () => {
    const before = process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
    try {
      process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED = 'true';
      expect(firstOpenRoute(withFunctions(['SALES']))?.href).toBe('/sales-crm/leads');
      delete process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
      // WP-08 makes Database the first live page when Leads is disabled.
      expect(firstOpenRoute(withFunctions(['SALES']))?.href).toBe('/sales-crm/database');
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
      else process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED = before;
    }
    expect(routeForPath('/sales-crm')?.href).toBe('/sales-crm/dashboard');
    expect(routeForPath('/sales-crm/leads/abc')?.href).toBe('/sales-crm/leads');
    expect(CRM_ROUTES.filter((r) => r.migrated).map((r) => r.label)).toEqual(['Leads', 'Database']);
  });
  it('Leads is live only where its backend flag is on, so sample leads are never shown as real', () => {
    const leads = CRM_ROUTES.find((r) => r.label === 'Leads')!;
    const before = process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
    try {
      delete process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
      expect(isRouteLive(leads)).toBe(false);
      process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED = 'true';
      expect(isRouteLive(leads)).toBe(true);
      expect(CRM_ROUTES.filter((r) => r.label !== 'Leads' && r.label !== 'Database').some(isRouteLive)).toBe(false);
      expect(isRouteLive(CRM_ROUTES.find((r) => r.label === 'Database')!)).toBe(true);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED;
      else process.env.NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED = before;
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
    expect(settings).toContain('href="/users"');
  });
  it('Create User sends no password from the form', () => {
    const screen = read('platforms/core/users/administration/frontend/screens/UsersScreen.tsx');
    expect(screen).toMatch(/createMutation\.mutate\(\{ name: form\.name, email: form\.email, roleId/);
  });
});
