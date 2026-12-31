// Sales CRM — Settings HTTP API (WP-18): CRM configuration, company profile and communication templates, on the
// application's single authenticated client. The server owns validation, version checks and history; nothing here
// decides who may change what. Every write carries the version the screen last read, so a stale save becomes a 409
// SALES_CRM_SETTINGS_STALE instead of overwriting someone else's change.

import { api, unwrap as r } from '@apex/shared-auth';

// ── Configuration ───────────────────────────────────────────────────────────

export interface SalesCrmPersonRef {
  id: string;
  name: string;
}

/** The editable keys. Except `journey_stuck_days`, nothing in Apex enforces them yet (D4): the screen labels them "Reference only: not yet enforced". */
export interface SalesCrmEditableConfig {
  sla_profile_sharing: number;
  sla_req_response: number;
  sla_follow_up: number;
  sla_payment_follow_up: number;
  sla_sourcing: number;
  /** In use: days before the client journey board marks a row "Stuck". */
  journey_stuck_days: { follow_up: number; proposal: number };
  sla_rules: Array<Record<string, unknown>>;
  duplicate_rules: Array<{ id: string; collection: string; fields: string[]; action: 'reject' | 'flag' }>;
  follow_up_rules: Array<{ id: string; name: string; trigger: string; interval_days: number; max_attempts: number }>;
  notification_rules: Array<{ id: string; event: string; channels: string[]; recipients: string[] }>;
  import_mappings: Array<{ id: string; source_field: string; target_field: string; collection: string }>;
  form_templates: string[];
  proposal_templates: string[];
  invoice_settings: { prefix: string; next_number: number; tax_rate: number; currency: string; payment_terms: string };
}

/** Vocabularies Apex workflows own: shown, never edited here. */
export interface SalesCrmReadOnlyConfig {
  lead_statuses: string[];
  pipeline_stages: string[];
  requirement_statuses: string[];
  deal_statuses: string[];
  payment_statuses: string[];
  service_lines: string[];
}

export interface SalesCrmConfiguration {
  key: string;
  /** 0 until the first save. */
  version: number;
  updatedAt: string | null;
  updatedBy: SalesCrmPersonRef | null;
  editable: SalesCrmEditableConfig;
  readOnly: SalesCrmReadOnlyConfig;
  /** Stored keys that were not valid and are shown with their default. */
  defaultedKeys: string[];
  /** Restore only: keys of the old version that are now read-only and were not restored. */
  droppedKeys?: string[];
}

export interface SalesCrmVersionEntry {
  version: number;
  changedAt: string;
  changedBy: SalesCrmPersonRef | null;
  reason: string | null;
  changeType: 'create' | 'update' | 'restore' | null;
  restoredFromVersion: number | null;
}

export interface SalesCrmVersionPage<T = SalesCrmVersionEntry> {
  items: T[];
  nextCursor: number | null;
}

export interface SalesCrmConfigurationVersion extends SalesCrmVersionEntry {
  snapshot: SalesCrmEditableConfig;
}

// ── Company profile ─────────────────────────────────────────────────────────

export interface SalesCrmCompanyProfileValues {
  companyName: string;
  companyAddress: string;
  timezone: string;
  currency: string;
  contactDetails: string;
}

export type SalesCrmCompanyProfile =
  | ({ exists: true; updatedAt: string; updatedBy: SalesCrmPersonRef | null } & SalesCrmCompanyProfileValues)
  | { exists: false };

export interface SalesCrmCompanyProfileVersion extends SalesCrmVersionEntry {
  snapshot: SalesCrmCompanyProfileValues;
}

// ── Templates ───────────────────────────────────────────────────────────────

export type SalesCrmTemplateChannel = 'email' | 'whatsapp' | 'teams';
export type SalesCrmTemplateStatus = 'active' | 'inactive';

export interface SalesCrmTemplateCatalog {
  channels: Array<{ key: SalesCrmTemplateChannel; label: string; hasSubject: boolean; bodyMax: number; categories: Array<{ key: string; label: string }> }>;
  placeholders: Array<{ key: string; label: string; description: string; sensitivity: 'contact' | 'money' | 'normal' }>;
  limits: { nameMax: number; subjectMax: number; placeholdersMax: number; templatesMax: number };
}

export interface SalesCrmTemplateSummary {
  id: string;
  name: string;
  channel: SalesCrmTemplateChannel;
  category: string;
  status: SalesCrmTemplateStatus;
  revision: number;
  updatedAt: string;
  updatedBy: SalesCrmPersonRef | null;
}

export interface SalesCrmTemplate extends SalesCrmTemplateSummary {
  subject: string;
  body: string;
  placeholders: string[];
  createdAt: string;
  createdBy: SalesCrmPersonRef | null;
}

export interface SalesCrmTemplatePage {
  items: SalesCrmTemplateSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SalesCrmTemplateInput {
  name: string;
  channel: SalesCrmTemplateChannel;
  category: string;
  subject?: string;
  body: string;
  reason?: string;
}

export interface SalesCrmTemplateListOptions {
  channel?: SalesCrmTemplateChannel;
  category?: string;
  status?: SalesCrmTemplateStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface SalesCrmTemplateRevision {
  revision: number | null;
  changedAt: string;
  changedBy: SalesCrmPersonRef | null;
  changeType: 'create' | 'update' | 'status' | null;
  reason: string | null;
  name?: string;
  channel?: SalesCrmTemplateChannel;
  category?: string;
  subject?: string;
  body?: string;
  status?: SalesCrmTemplateStatus;
}

export interface SalesCrmTemplatePreview {
  subject: string;
  body: string;
  placeholdersUsed: string[];
}

// ── Client ──────────────────────────────────────────────────────────────────

/** Only the parameters that have a value travel; blank text never becomes `?search=`. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === ''))) as Partial<T>;
}

/** The header every Sales CRM write uses for a safe retry (the WP-18 plan calls it Idempotency-Key). */
const withKey = (key?: string) => (key ? { headers: { 'X-Idempotency-Key': key } } : undefined);

const base = '/sales-crm/settings';

export const salesCrmSettingsApi = {
  /** GET configuration (any CRM user, D5). Version 0 and the defaults before the first save. */
  configuration: (signal?: AbortSignal) => r<SalesCrmConfiguration>(api.get(`${base}/configuration`, { signal })),
  /**
   * PUT configuration (crm.settings.manage). Send only the keys that changed. `expectedVersion` and a reason are required;
   * a stale version is 409 SALES_CRM_SETTINGS_STALE with `currentVersion`.
   */
  saveConfiguration: (input: { expectedVersion: number; reason: string; config: Partial<SalesCrmEditableConfig> }) =>
    r<SalesCrmConfiguration>(api.put(`${base}/configuration`, input)),
  configurationVersions: (options: { cursor?: number; limit?: number } = {}, signal?: AbortSignal) =>
    r<SalesCrmVersionPage>(api.get(`${base}/configuration/versions`, { params: clean(options), signal })),
  configurationVersion: (version: number, signal?: AbortSignal) => r<SalesCrmConfigurationVersion>(api.get(`${base}/configuration/versions/${version}`, { signal })),
  /** Restores version K as a new version; history is never rewritten. Pass an idempotency key so a retry is safe. */
  restoreConfiguration: (version: number, input: { expectedVersion: number; reason: string }, idempotencyKey?: string) =>
    r<SalesCrmConfiguration>(api.post(`${base}/configuration/versions/${version}/restore`, input, withKey(idempotencyKey))),

  companyProfile: (signal?: AbortSignal) => r<SalesCrmCompanyProfile>(api.get(`${base}/company-profile`, { signal })),
  /** `expectedUpdatedAt` is the `updatedAt` last read, or null when no profile existed yet. */
  saveCompanyProfile: (input: SalesCrmCompanyProfileValues & { expectedUpdatedAt: string | null; reason: string }) =>
    r<SalesCrmCompanyProfile>(api.put(`${base}/company-profile`, input)),
  companyProfileVersions: (options: { cursor?: number; limit?: number } = {}, signal?: AbortSignal) =>
    r<SalesCrmVersionPage<SalesCrmCompanyProfileVersion>>(api.get(`${base}/company-profile/versions`, { params: clean(options), signal })),

  templateCatalog: (signal?: AbortSignal) => r<SalesCrmTemplateCatalog>(api.get(`${base}/templates/catalog`, { signal })),
  templates: (options: SalesCrmTemplateListOptions = {}, signal?: AbortSignal) => r<SalesCrmTemplatePage>(api.get(`${base}/templates`, { params: clean(options), signal })),
  template: (id: string, signal?: AbortSignal) => r<SalesCrmTemplate>(api.get(`${base}/templates/${encodeURIComponent(id)}`, { signal })),
  /** New templates start inactive. */
  createTemplate: (input: SalesCrmTemplateInput, idempotencyKey?: string) => r<SalesCrmTemplate>(api.post(`${base}/templates`, input, withKey(idempotencyKey))),
  updateTemplate: (id: string, input: SalesCrmTemplateInput & { expectedRevision: number }) => r<SalesCrmTemplate>(api.put(`${base}/templates/${encodeURIComponent(id)}`, input)),
  setTemplateStatus: (id: string, input: { status: SalesCrmTemplateStatus; expectedRevision: number; reason?: string }) =>
    r<SalesCrmTemplate>(api.post(`${base}/templates/${encodeURIComponent(id)}/status`, input)),
  templateVersions: (id: string, options: { cursor?: number; limit?: number } = {}, signal?: AbortSignal) =>
    r<{ items: SalesCrmTemplateRevision[]; nextCursor: number | null }>(api.get(`${base}/templates/${encodeURIComponent(id)}/versions`, { params: clean(options), signal })),
  /** Sample data only, never a record; nothing is written or sent. */
  previewTemplate: (input: { templateId: string } | { channel: SalesCrmTemplateChannel; subject?: string; body: string }) =>
    r<SalesCrmTemplatePreview>(api.post(`${base}/templates/preview`, input)),
};

/** The server error codes the settings screens react to. */
export const SALES_CRM_SETTINGS_ERRORS = {
  STALE: 'SALES_CRM_SETTINGS_STALE',
  INVALID: 'SALES_CRM_SETTINGS_INVALID',
  READ_ONLY_KEY: 'SALES_CRM_SETTINGS_READ_ONLY_KEY',
  REASON_REQUIRED: 'SALES_CRM_REASON_REQUIRED',
  VERSION_NOT_FOUND: 'SALES_CRM_VERSION_NOT_FOUND',
  TEMPLATE_NOT_FOUND: 'SALES_CRM_TEMPLATE_NOT_FOUND',
  TEMPLATE_NAME_TAKEN: 'SALES_CRM_TEMPLATE_NAME_TAKEN',
  TEMPLATE_PLACEHOLDER_UNKNOWN: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN',
  TEMPLATE_CONTENT_REJECTED: 'SALES_CRM_TEMPLATE_CONTENT_REJECTED',
} as const;
