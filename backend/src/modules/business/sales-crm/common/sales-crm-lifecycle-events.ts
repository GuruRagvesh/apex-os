export enum SalesCrmNotificationPriority { HIGH = 'HIGH', NORMAL = 'NORMAL', LOW = 'LOW' }
export type SalesCrmLifecycleEntity = 'lead' | 'requirement' | 'followup' | 'trainer' | 'deal' | 'system';
export interface SalesCrmLifecycleEventConfig { code: string; entityType: SalesCrmLifecycleEntity; priority: SalesCrmNotificationPriority; notifyAdmins: boolean; notifyStakeholders: boolean; includeActor: boolean; }
const normal = SalesCrmNotificationPriority.NORMAL;
const high = SalesCrmNotificationPriority.HIGH;
const event = (code: string, entityType: SalesCrmLifecycleEntity, priority = normal, notifyAdmins = false, notifyStakeholders = true, includeActor = false): SalesCrmLifecycleEventConfig => ({ code, entityType, priority, notifyAdmins, notifyStakeholders, includeActor });
export const SALES_CRM_LIFECYCLE_EVENTS = {
  'lead.created': event('lead.created', 'lead'),
  'lead.stage_changed': event('lead.stage_changed', 'lead'),
  'lead.transferred': event('lead.transferred', 'lead', high),
  'followup.created': event('followup.created', 'followup'),
  'followup.completed': event('followup.completed', 'followup'),
  'requirement.received': event('requirement.received', 'requirement', high, true),
  'requirement.matched': event('requirement.matched', 'requirement', normal, true, true, true),
  'requirement.unmatched': event('requirement.unmatched', 'requirement', normal, true, true, true),
  'requirement.matching_failed': event('requirement.matching_failed', 'requirement', high, true, true, true),
  'requirement.trainer_selected': event('requirement.trainer_selected', 'requirement', high, true),
  'requirement.status_changed': event('requirement.status_changed', 'requirement', high, true),
  'requirement.training_confirmed': event('requirement.training_confirmed', 'requirement', high, true),
  'requirement.activity_added': event('requirement.activity_added', 'requirement', normal, true),
  'requirement.document_added': event('requirement.document_added', 'requirement', normal, true),
  'requirement.client_po_added': event('requirement.client_po_added', 'requirement', high, true),
  'requirement.trainer_po_added': event('requirement.trainer_po_added', 'requirement', high, true),
  'requirement.sourcing_lead_changed': event('requirement.sourcing_lead_changed', 'requirement', high, true),
  'system.alert': event('system.alert', 'system', high, true, false, true),
  'import.completed': event('import.completed', 'system', normal, false, true, true),
} as const;
export type SalesCrmLifecycleEventCode = keyof typeof SALES_CRM_LIFECYCLE_EVENTS;
