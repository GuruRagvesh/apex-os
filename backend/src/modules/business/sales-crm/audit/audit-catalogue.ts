import { SALES_CRM_LIFECYCLE_EVENTS } from '../common/sales-crm-lifecycle-events';
import { SALES_CRM_MASTER_COLLECTIONS } from '../master-data/sales-crm-master-data.constants';

/**
 * The audit catalogue (WP-18 R11). `ActivityLog` is shared by all of Apex, so the CRM reader picks CRM rows by an exact
 * action list (and the `sales_crm.` entity-type prefix), never by a guess. Legacy rows come from the source audit table
 * (`SalesCrmLegacyAuditLog`) and use the source vocabulary.
 *
 * Deliberately not in the reader (D13): Sales CRM access changes (`SalesCrmAccessAudit`, about other people), Apex
 * operational events, and `SALES_CRM_DEPARTMENT_DEFAULT_CHANGED` (an Apex department setting). Legacy identity events
 * (auth, user, rbac, department and team) describe the retired source identity system and are COMPANY scope only.
 */

export const APEX_ENTITY_PREFIX = 'sales_crm.';

export interface CatalogueAction {
  action: string;
  label: string;
  source: 'apex' | 'legacy';
  /** Canonical entity type, as used by the `entityType` filter. */
  entityType: string;
  /** Legacy identity events: visible with COMPANY audit scope only. */
  companyOnly?: boolean;
}

const humanize = (code: string) => {
  const text = code.replace(/^crm\./, '').replace(/[._-]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const apex = (action: string, entityType: string, label?: string): CatalogueAction => ({ action, label: label ?? humanize(action), source: 'apex', entityType });

const LIFECYCLE_ACTIONS: CatalogueAction[] = Object.values(SALES_CRM_LIFECYCLE_EVENTS).map((event) => apex(`crm.${event.code}`, event.entityType));

const MASTER_DATA_ACTIONS = ['created', 'updated', 'archived', 'restored'].map((verb) => ({ action: `crm.master_data.${verb}`, label: `Master data ${verb}`, source: 'apex' as const, entityType: 'master_data' }));

export const APEX_ACTIONS: readonly CatalogueAction[] = [
  ...LIFECYCLE_ACTIONS,
  ...MASTER_DATA_ACTIONS,
  apex('crm.followup.voice_note_uploaded', 'followup', 'Follow-up voice note uploaded'),
  apex('crm.followup.voice_note_replaced', 'followup', 'Follow-up voice note replaced'),
  apex('crm.followup.voice_note_removed', 'followup', 'Follow-up voice note removed'),
  apex('crm.export.generated', 'export', 'Export generated'),
  apex('crm.import.validated', 'import_batch', 'Import validated'),
  apex('crm.import.failed', 'import_batch', 'Import failed'),
  apex('crm.lead.columns_updated', 'lead_column_preference', 'Lead columns updated'),
  apex('crm.lead.merged', 'lead', 'Duplicate leads merged'),
  apex('crm.settings.configuration_updated', 'settings', 'CRM configuration updated'),
  apex('crm.settings.configuration_restored', 'settings', 'CRM configuration restored'),
  apex('crm.settings.company_profile_updated', 'settings', 'Company profile updated'),
  apex('crm.template.created', 'communication_template', 'Template created'),
  apex('crm.template.updated', 'communication_template', 'Template updated'),
  apex('crm.template.activated', 'communication_template', 'Template activated'),
  apex('crm.template.deactivated', 'communication_template', 'Template deactivated'),
];

/** Source collection -> canonical entity type. */
export const LEGACY_COLLECTION_ENTITY: Readonly<Record<string, string>> = {
  leads: 'lead',
  lead_activities: 'lead',
  lead_notes: 'lead',
  ownership_transfer_requests: 'lead',
  followups: 'followup',
  requirements: 'requirement',
  deals: 'deal',
  client_master: 'client',
  trainer_master: 'trainer',
  crm_configuration: 'settings',
  company_profile: 'settings',
  lead_column_preferences: 'lead_column_preference',
  users: 'identity',
  roles: 'identity',
  sessions: 'identity',
  departments: 'identity',
  teams: 'identity',
};

/** Source collections whose rows are identity events (COMPANY scope only). */
export const LEGACY_IDENTITY_COLLECTIONS = Object.entries(LEGACY_COLLECTION_ENTITY).filter(([, type]) => type === 'identity').map(([collection]) => collection);

const legacy = (action: string, entityType: string, label: string, companyOnly = false): CatalogueAction => ({ action, label, source: 'legacy', entityType, ...(companyOnly ? { companyOnly } : {}) });

/** The source audit vocabulary (Pre_Sales_CRM backend/src, `action:` literals). */
export const LEGACY_ACTIONS: readonly CatalogueAction[] = [
  legacy('lead.create', 'lead', 'Lead created'),
  legacy('lead.update', 'lead', 'Lead updated'),
  legacy('lead.delete', 'lead', 'Lead deleted'),
  legacy('lead.stage_change', 'lead', 'Lead stage changed'),
  legacy('lead.owner_change', 'lead', 'Lead owner changed'),
  legacy('lead.owner_transfer.request', 'lead', 'Lead transfer requested'),
  legacy('lead.create.duplicate_attempt', 'lead', 'Duplicate lead attempt'),
  legacy('lead.activity.create', 'lead', 'Lead activity added'),
  legacy('lead.activity.update', 'lead', 'Lead activity updated'),
  legacy('lead.activity.delete', 'lead', 'Lead activity deleted'),
  legacy('lead.call.log', 'lead', 'Call logged'),
  legacy('lead.note.create', 'lead', 'Lead note added'),
  legacy('lead.columns.update', 'lead_column_preference', 'Lead columns updated'),
  legacy('followup.create', 'followup', 'Follow-up created'),
  legacy('followup.update', 'followup', 'Follow-up updated'),
  legacy('followup.complete', 'followup', 'Follow-up completed'),
  legacy('followup.delete', 'followup', 'Follow-up deleted'),
  legacy('requirement.create', 'requirement', 'Requirement created'),
  legacy('requirement.update', 'requirement', 'Requirement updated'),
  legacy('requirement.transfer', 'requirement', 'Requirement transferred'),
  legacy('deal.create', 'deal', 'Deal created'),
  legacy('deal.update', 'deal', 'Deal updated'),
  legacy('client.create', 'client', 'Client created'),
  legacy('client.update', 'client', 'Client updated'),
  legacy('trainer.create', 'trainer', 'Trainer created'),
  legacy('trainer.update', 'trainer', 'Trainer updated'),
  legacy('MASTER_RECORD_CREATE', 'master_data', 'Master record created'),
  legacy('MASTER_RECORD_UPDATE', 'master_data', 'Master record updated'),
  legacy('MASTER_DATA_IMPORT', 'import_batch', 'Master data imported'),
  legacy('MASTER_DATA_EXPORT', 'export', 'Master data exported'),
  legacy('CRM_CONFIGURATION_UPDATE', 'settings', 'CRM configuration updated'),
  legacy('COMPANY_PROFILE_UPDATE', 'settings', 'Company profile updated'),
  legacy('auth.login', 'identity', 'Signed in (former CRM)', true),
  legacy('auth.logout', 'identity', 'Signed out (former CRM)', true),
  legacy('user.create', 'identity', 'User created (former CRM)', true),
  legacy('user.update', 'identity', 'User updated (former CRM)', true),
  legacy('user.status.update', 'identity', 'User status changed (former CRM)', true),
  legacy('user.password.reset', 'identity', 'Password reset (former CRM)', true),
  legacy('user.permissions.update', 'identity', 'User permissions changed (former CRM)', true),
  legacy('rbac.role_permissions.update', 'identity', 'Role permissions changed (former CRM)', true),
  legacy('department.create', 'identity', 'Department created (former CRM)', true),
  legacy('team.create', 'identity', 'Team created (former CRM)', true),
];

/** Legacy action prefixes treated as identity events even when not listed above (dynamic source actions). */
export const LEGACY_IDENTITY_PREFIXES = ['auth.', 'user.', 'rbac.'] as const;
export const LEGACY_IDENTITY_ACTIONS = ['department.create', 'team.create'] as const;

export const ENTITY_TYPE_LABELS: Readonly<Record<string, string>> = {
  lead: 'Lead',
  followup: 'Follow-up',
  requirement: 'Requirement',
  deal: 'Deal',
  client: 'Client',
  trainer: 'Trainer',
  system: 'System',
  master_data: 'Master data',
  export: 'Export',
  import_batch: 'Import',
  lead_column_preference: 'Lead columns',
  settings: 'Settings',
  communication_template: 'Communication template',
  identity: 'Former CRM identity',
};
export const recordTypeName = (entityType: string) => ENTITY_TYPE_LABELS[entityType] ?? humanize(entityType);
export const AUDIT_ENTITY_TYPES = Object.keys(ENTITY_TYPE_LABELS);

const MASTER_ENTITY_TYPES = SALES_CRM_MASTER_COLLECTIONS.map((collection) => `${APEX_ENTITY_PREFIX}${collection}`);

const APEX_BY_ACTION = new Map(APEX_ACTIONS.map((entry) => [entry.action, entry]));
const LEGACY_BY_ACTION = new Map(LEGACY_ACTIONS.map((entry) => [entry.action, entry]));

export const ALL_AUDIT_ACTIONS = [...new Set([...APEX_ACTIONS, ...LEGACY_ACTIONS].map((entry) => entry.action))];

/** Canonical entity type of an Apex row (`sales_crm.lead` -> `lead`; master-data collections -> `master_data`). */
export function apexEntityType(entityType: string): string {
  if (MASTER_ENTITY_TYPES.includes(entityType)) return 'master_data';
  return entityType.startsWith(APEX_ENTITY_PREFIX) ? entityType.slice(APEX_ENTITY_PREFIX.length) : entityType;
}

/** The raw Apex `entityType` values that map to a canonical type. */
export function apexEntityTypesFor(canonical: string): string[] {
  if (canonical === 'master_data') return [...MASTER_ENTITY_TYPES];
  return [`${APEX_ENTITY_PREFIX}${canonical}`];
}

export function legacyEntityType(collection: string): string {
  return LEGACY_COLLECTION_ENTITY[collection] ?? collection;
}

export function legacyCollectionsFor(canonical: string): string[] {
  return Object.entries(LEGACY_COLLECTION_ENTITY).filter(([, type]) => type === canonical).map(([collection]) => collection);
}

export function isLegacyIdentityAction(action: string): boolean {
  return LEGACY_IDENTITY_PREFIXES.some((prefix) => action.startsWith(prefix)) || (LEGACY_IDENTITY_ACTIONS as readonly string[]).includes(action);
}

export function actionLabel(source: 'apex' | 'legacy', action: string): string {
  const entry = source === 'apex' ? APEX_BY_ACTION.get(action) : LEGACY_BY_ACTION.get(action);
  return entry?.label ?? humanize(action);
}

/** Case-insensitive search over the words a person sees: the action's label and its record type. */
export function catalogueMatches(text: string): { actions: string[]; legacyActions: string[]; entityTypes: string[] } {
  const plain = (value: string) => value.toLowerCase().replace(/[._]+/g, ' ');
  const needle = text.trim().toLowerCase();
  // CRM follow-ups belong to leads, so a search for "lead" finds them too.
  const words = (entry: CatalogueAction) => `${entry.label} ${entry.action}${entry.entityType === 'followup' ? ' lead' : ''}`.toLowerCase();
  const hit = (entry: CatalogueAction) => words(entry).includes(needle) || plain(words(entry)).includes(plain(needle));
  return {
    actions: APEX_ACTIONS.filter(hit).map((entry) => entry.action),
    legacyActions: LEGACY_ACTIONS.filter(hit).map((entry) => entry.action),
    entityTypes: AUDIT_ENTITY_TYPES.filter((key) => ENTITY_TYPE_LABELS[key].toLowerCase().includes(needle)),
  };
}

const CRITICAL = /(^|[._])(deleted?|merged)$/;
const WARNING = /(archived|removed|failed|rejected_duplicate|duplicate_attempt|deactivated|unmatched)$/;

/** How much attention an action deserves in the Apex activity log, which shows a severity on every row. */
export function actionSeverity(action: string): 'critical' | 'warning' | 'info' {
  return CRITICAL.test(action) ? 'critical' : WARNING.test(action) ? 'warning' : 'info';
}

export function apexActionNames(): string[] {
  return APEX_ACTIONS.map((entry) => entry.action);
}

export function isApexAction(action: string): boolean {
  return APEX_BY_ACTION.has(action);
}

export function isLegacyAction(action: string): boolean {
  return LEGACY_BY_ACTION.has(action);
}

/** The static filter-options lists (never derived from data). */
export function catalogueFilterOptions() {
  const actions = [...APEX_ACTIONS, ...LEGACY_ACTIONS].map((entry) => ({ action: entry.action, label: entry.label, source: entry.source, entityType: entry.entityType }));
  return {
    actions,
    entityTypes: AUDIT_ENTITY_TYPES.map((key) => ({ key, label: ENTITY_TYPE_LABELS[key] })),
    sources: [
      { key: 'all', label: 'All' },
      { key: 'apex', label: 'Apex' },
      { key: 'legacy', label: 'Former CRM' },
    ],
  };
}
