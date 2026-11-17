import 'reflect-metadata';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { SALES_CRM_LIFECYCLE_EVENTS } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import {
  APEX_ACTIONS,
  AUDIT_ENTITY_TYPES,
  LEGACY_ACTIONS,
  actionLabel,
  apexEntityType,
  apexEntityTypesFor,
  catalogueFilterOptions,
  isLegacyIdentityAction,
  legacyCollectionsFor,
  legacyEntityType,
} from '../../src/modules/business/sales-crm/audit/audit-catalogue';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('WP-18 audit catalogue', () => {
  const apexActions = APEX_ACTIONS.map((entry) => entry.action);

  it('contains every lifecycle event as crm.<code>', () => {
    for (const code of Object.keys(SALES_CRM_LIFECYCLE_EVENTS)) expect(apexActions).toContain(`crm.${code}`);
  });

  it('contains every crm.* action any Sales CRM code writes (completeness)', () => {
    const source = sourceFiles(join(__dirname, '../../src/modules/business/sales-crm')).map((file) => readFileSync(file, 'utf8')).join('\n');
    const written = new Set([...source.matchAll(/['`](crm\.[a-z_]+\.[a-z_]+)['`]/g)].map((m) => m[1]).filter((a) => !/^crm\.(settings\.manage|audit\.view|workspace\.open|access\.admin)$/.test(a)));
    for (const action of written) expect(apexActions).toContain(action);
  });

  it('has no duplicate actions and every Apex action carries an entity type and label', () => {
    expect(new Set(apexActions).size).toBe(apexActions.length);
    for (const entry of APEX_ACTIONS) {
      expect(entry.label).toBeTruthy();
      expect(AUDIT_ENTITY_TYPES).toContain(entry.entityType === 'system' ? 'system' : entry.entityType);
    }
  });

  it('excludes the D13 events: access changes, operational events and the department default', () => {
    expect(apexActions.some((a) => /SALES_CRM_DEPARTMENT_DEFAULT_CHANGED|REQUEST_|PROFILE_REMOVED/.test(a))).toBe(false);
    expect(apexActions.every((a) => a.startsWith('crm.'))).toBe(true);
  });

  it('carries the source vocabulary and marks identity events COMPANY-only', () => {
    expect(LEGACY_ACTIONS).toHaveLength(42);
    const identity = LEGACY_ACTIONS.filter((entry) => entry.companyOnly).map((entry) => entry.action).sort();
    expect(identity).toEqual(['auth.login', 'auth.logout', 'department.create', 'rbac.role_permissions.update', 'team.create', 'user.create', 'user.password.reset', 'user.permissions.update', 'user.status.update', 'user.update']);
    for (const action of identity) expect(isLegacyIdentityAction(action)).toBe(true);
    expect(isLegacyIdentityAction('user.anything.new')).toBe(true);
    expect(isLegacyIdentityAction('lead.create')).toBe(false);
  });

  it('maps entity types consistently across both stores', () => {
    expect(apexEntityType('sales_crm.lead')).toBe('lead');
    expect(apexEntityType('sales_crm.clients')).toBe('master_data');
    expect(apexEntityTypesFor('master_data')).toEqual(['sales_crm.clients', 'sales_crm.contacts', 'sales_crm.trainers', 'sales_crm.vendors', 'sales_crm.service-lines', 'sales_crm.leads-master']);
    expect(legacyEntityType('client_master')).toBe('client');
    expect(legacyCollectionsFor('lead').sort()).toEqual(['lead_activities', 'lead_notes', 'leads', 'ownership_transfer_requests']);
    expect(legacyCollectionsFor('identity').sort()).toEqual(['departments', 'roles', 'sessions', 'teams', 'users']);
  });

  it('labels known actions and humanises unknown legacy ones', () => {
    expect(actionLabel('apex', 'crm.template.activated')).toBe('Template activated');
    expect(actionLabel('apex', 'crm.lead.stage_changed')).toBe('Lead stage changed');
    expect(actionLabel('legacy', 'lead.call.log')).toBe('Call logged');
    expect(actionLabel('legacy', 'lead.owner_transfer.approve')).toBe('Lead owner transfer approve');
  });

  it('filter options are static and never derived from data', () => {
    const options = catalogueFilterOptions();
    expect(options.actions).toHaveLength(APEX_ACTIONS.length + LEGACY_ACTIONS.length);
    expect(options.sources.map((s) => s.key)).toEqual(['all', 'apex', 'legacy']);
    expect(options.entityTypes.map((e) => e.key)).toEqual(AUDIT_ENTITY_TYPES);
    expect(catalogueFilterOptions()).toEqual(options);
  });
});
