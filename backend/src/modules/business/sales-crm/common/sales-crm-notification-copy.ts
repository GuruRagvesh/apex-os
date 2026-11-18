import { SalesCrmLifecycleEventCode } from './sales-crm-lifecycle-events';

/**
 * WP-20 (D3): fixed notification copy. Title and message never contain record data (names, companies, titles,
 * contacts, amounts, budgets, rates or file names); producers pass ids only and the copy and target come from here.
 */
export interface SalesCrmNotificationCopy { title: string; message: string; }
export interface SalesCrmTargetIds { leadId?: string | null; requirementId?: string | null; clientId?: string | null; trainerId?: string | null; }

const REQUIREMENT_UPDATE = { title: 'Requirement updated', message: 'A requirement you follow was updated.' };

/** Every code that can notify today, plus the audit-only codes (kept so a future switch cannot fall back to free text). */
export const SALES_CRM_NOTIFICATION_COPY: Partial<Record<SalesCrmLifecycleEventCode, SalesCrmNotificationCopy>> = {
  'lead.created': { title: 'New lead assigned', message: 'A lead was assigned to you.' },
  'lead.stage_changed': { title: 'Lead stage changed', message: 'A lead you own moved to a new stage.' },
  'lead.transferred': { title: 'Lead transferred to you', message: 'A lead was transferred to you.' },
  'followup.created': { title: 'Follow-up scheduled', message: 'A follow-up was scheduled on one of your leads.' },
  'followup.completed': { title: 'Follow-up completed', message: 'A follow-up on one of your leads was completed.' },
  'requirement.received': { title: 'New requirement', message: 'A new training requirement needs attention.' },
  'requirement.matched': { title: 'Trainer matching finished', message: 'Trainer matching finished for a requirement.' },
  'requirement.unmatched': { title: 'Trainer matching finished', message: 'Trainer matching finished for a requirement.' },
  'requirement.matching_failed': { title: 'Trainer matching could not run', message: 'Trainer matching could not run for a requirement.' },
  'requirement.trainer_selected': { title: 'Trainer selected', message: 'A trainer was selected for a requirement.' },
  'requirement.status_changed': { title: 'Requirement status changed', message: 'A requirement you follow changed status.' },
  'requirement.training_confirmed': { title: 'Training confirmed', message: 'Training was confirmed for a requirement.' },
  'requirement.activity_added': { title: 'Requirement activity', message: 'New activity was added to a requirement.' },
  'requirement.document_added': { title: 'Requirement document added', message: 'A document was added to a requirement.' },
  'requirement.client_po_added': { title: 'Purchase order added', message: 'A purchase order was added to a requirement.' },
  'requirement.trainer_po_added': { title: 'Purchase order added', message: 'A purchase order was added to a requirement.' },
  'requirement.sourcing_lead_changed': { title: 'Sourcing lead changed', message: 'The sourcing lead of a requirement changed.' },
  'system.alert': { title: 'Sales CRM alert', message: 'Sales CRM needs attention.' },
  'import.completed': { title: 'Import finished', message: 'Your import finished.' },
  // D7: ownership changes notify only the people directly affected.
  'lead.owner_changed': { title: 'Lead ownership changed', message: 'A lead ownership change affects you.' },
  'lead.owner_transfer_requested': { title: 'Ownership request needs your decision', message: 'A lead ownership request is waiting for your decision.' },
  'lead.owner_transfer_partially_approved': { title: 'Your ownership request was decided', message: 'Your lead ownership request was updated.' },
  'lead.owner_transfer_rejected': { title: 'Your ownership request was decided', message: 'Your lead ownership request was rejected.' },
  'requirement.updated': REQUIREMENT_UPDATE,
};

const GENERIC_COPY: SalesCrmNotificationCopy = { title: 'Sales CRM update', message: 'There is an update in Sales CRM.' };

/** Never throws: an unknown code gets the generic copy, never producer text. */
export function copyFor(code: SalesCrmLifecycleEventCode | string): SalesCrmNotificationCopy {
  return SALES_CRM_NOTIFICATION_COPY[code as SalesCrmLifecycleEventCode] ?? GENERIC_COPY;
}

/** Ids are opaque (cuid/uuid); anything else is dropped so a link can never carry free text. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const safe = (id?: string | null): string | null => (id && SAFE_ID.test(id) ? id : null);

/**
 * A same-origin link to a route that exists in the Sales CRM frontend. Query keys are limited to `leadId` and `tab`
 * (the Leads screen reads both; tab values are `followup` and `requirement`). Falls back to the workspace home.
 */
export function targetFor(code: SalesCrmLifecycleEventCode | string, ids: SalesCrmTargetIds = {}): string {
  const leadId = safe(ids.leadId);
  const requirementId = safe(ids.requirementId);
  if (code === 'system.alert') return '/sales-crm/dashboard';
  if (code === 'import.completed') return '/sales-crm/leads';
  if (code.startsWith('followup.')) return leadId ? `/sales-crm/leads?leadId=${leadId}&tab=followup` : '/sales-crm/leads';
  if (code.startsWith('requirement.')) return requirementId ? `/sales-crm/requirements-sourcing/${requirementId}` : '/sales-crm/requirements-sourcing';
  if (code.startsWith('lead.')) return leadId ? `/sales-crm/leads?leadId=${leadId}` : '/sales-crm/leads';
  if (code.startsWith('client.')) { const id = safe(ids.clientId); return id ? `/sales-crm/clients/${id}` : '/sales-crm/clients'; }
  if (code.startsWith('trainer.')) { const id = safe(ids.trainerId); return id ? `/sales-crm/trainers/${id}` : '/sales-crm/trainers'; }
  return '/sales-crm';
}
