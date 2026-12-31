import { DEAL_PAYMENT_STATUSES, DEAL_STAGES } from '../deals/deal.constants';
import { LEAD_STAGES } from '../leads/lead.constants';
import { REQUIREMENT_STATUSES } from '../requirements/requirement.constants';

/**
 * Sales CRM configuration defaults (WP-18, R01). Values are ported from the source `default-crm-config.ts`.
 *
 * Three groups of keys:
 *  - EDITABLE: reference settings a manager may change. Nothing in Apex enforces them yet (D4), so the UI labels them
 *    "Reference only: not yet enforced". One is in use: `journey_stuck_days` drives "Stuck" on the client journey board.
 *  - READ_ONLY: vocabularies that Apex workflows own. They are always served from the Apex constants (or, for service
 *    lines, the master data) and a write that includes them is refused.
 *  - RETIRED: `role_permissions` was role-name authorisation; it is never returned and never accepted.
 */

/** The current configuration document key, kept from the source so a migrated row lands unchanged. */
export const CONFIGURATION_DOCUMENT_KEY = 'default';

export const SLA_KEYS = ['sla_profile_sharing', 'sla_req_response', 'sla_follow_up', 'sla_payment_follow_up', 'sla_sourcing'] as const;

export const EDITABLE_CONFIG_KEYS = [
  ...SLA_KEYS,
  'journey_stuck_days',
  'sla_rules',
  'duplicate_rules',
  'follow_up_rules',
  'notification_rules',
  'import_mappings',
  'form_templates',
  'proposal_templates',
  'invoice_settings',
] as const;
export type EditableConfigKey = (typeof EDITABLE_CONFIG_KEYS)[number];

export const READ_ONLY_CONFIG_KEYS = ['lead_statuses', 'pipeline_stages', 'requirement_statuses', 'deal_statuses', 'payment_statuses', 'service_lines'] as const;
export type ReadOnlyConfigKey = (typeof READ_ONLY_CONFIG_KEYS)[number];

export const RETIRED_CONFIG_KEYS = ['role_permissions'] as const;

/**
 * The source's pipeline stages. No Apex workflow has a separate "pipeline" vocabulary (lead stages drive the funnel),
 * so this list is reference data only and is served read-only like the other vocabularies.
 */
export const SOURCE_PIPELINE_STAGES = ['New', 'Qualification', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost'] as const;

export type EditableConfig = Record<EditableConfigKey, unknown>;

/** A fresh copy of the editable defaults (callers may mutate the result). */
export function defaultEditableConfig(): EditableConfig {
  return {
    sla_profile_sharing: 24,
    sla_req_response: 48,
    sla_follow_up: 24,
    sla_payment_follow_up: 72,
    sla_sourcing: 48,
    journey_stuck_days: { follow_up: 3, proposal: 7 },
    sla_rules: [],
    duplicate_rules: [
      { id: 'dr-1', collection: 'leads', fields: ['email'], action: 'reject' },
      { id: 'dr-2', collection: 'leads', fields: ['phone'], action: 'flag' },
    ],
    follow_up_rules: [],
    notification_rules: [],
    import_mappings: [],
    form_templates: [],
    proposal_templates: [],
    invoice_settings: { prefix: 'INV-', next_number: 1001, tax_rate: 18, currency: 'INR', payment_terms: 'Net 30' },
  };
}

/** The read-only vocabularies, from the Apex constants that the workflows use. Service lines come from master data. */
export function readOnlyVocabularies(serviceLines: string[]): Record<ReadOnlyConfigKey, string[]> {
  return {
    lead_statuses: [...LEAD_STAGES],
    pipeline_stages: [...SOURCE_PIPELINE_STAGES],
    requirement_statuses: [...REQUIREMENT_STATUSES],
    deal_statuses: [...DEAL_STAGES],
    payment_statuses: [...DEAL_PAYMENT_STATUSES],
    service_lines: [...serviceLines],
  };
}
