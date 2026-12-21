export enum SalesCrmNotificationPriority { HIGH = 'HIGH', NORMAL = 'NORMAL', LOW = 'LOW' }
export type SalesCrmLifecycleEntity = 'lead' | 'requirement' | 'followup' | 'trainer' | 'client' | 'deal' | 'system';
export interface SalesCrmLifecycleEventConfig { code: string; entityType: SalesCrmLifecycleEntity; priority: SalesCrmNotificationPriority; notifyAdmins: boolean; notifyStakeholders: boolean; includeActor: boolean; /** D7: notifies only the explicitTargetUserIds the producer names (each scope-checked). */ explicitOnly?: boolean; /** 18 Dec 2026: also the lead owner's team lead and manager (each scope-checked). */ notifyLeaders?: boolean; /** 18 Dec 2026 (owner): an administrator who made the change also gets it, without a popup. */ notifyAdminActor?: boolean; /** 19 Dec 2026 (owner): every employee who made the change gets their own bell copy, without a popup. */ notifyActor?: boolean; }
const normal = SalesCrmNotificationPriority.NORMAL;
const high = SalesCrmNotificationPriority.HIGH;
const event = (code: string, entityType: SalesCrmLifecycleEntity, priority = normal, notifyAdmins = false, notifyStakeholders = true, includeActor = false): SalesCrmLifecycleEventConfig => ({ code, entityType, priority, notifyAdmins, notifyStakeholders, includeActor });
/** Recorded in the audit trail only: no admin or stakeholder notification (D09-10). */
const explicitOnly = (code: string, entityType: SalesCrmLifecycleEntity): SalesCrmLifecycleEventConfig => ({ ...event(code, entityType, normal, false, false, false), explicitOnly: true });
/** Also tells the lead owner's team lead and manager. */
const withLeaders = (config: SalesCrmLifecycleEventConfig): SalesCrmLifecycleEventConfig => ({ ...config, notifyLeaders: true });
/** 18 Dec 2026 (owner): Sales CRM administrators (the evaluated crm.access.admin action) get every lead notification too.
 * 19 Dec 2026 (owner): whoever made the change, admin or not, also gets their own copy ("You moved…") in the bell, never a popup. */
const withAdmins = (config: SalesCrmLifecycleEventConfig): SalesCrmLifecycleEventConfig => ({ ...config, notifyAdmins: true, notifyAdminActor: true, notifyActor: true });
const auditOnly = (code: string, entityType: SalesCrmLifecycleEntity): SalesCrmLifecycleEventConfig => event(code, entityType, normal, false, false, false);

export const SALES_CRM_LIFECYCLE_EVENTS = {
  'lead.created': withAdmins(withLeaders(event('lead.created', 'lead'))),
  'lead.stage_changed': withAdmins(withLeaders(event('lead.stage_changed', 'lead'))),
  'lead.transferred': event('lead.transferred', 'lead', high),
  'followup.created': withAdmins(event('followup.created', 'followup')),
  'followup.completed': withAdmins(event('followup.completed', 'followup')),
  'requirement.received': withAdmins(withLeaders(event('requirement.received', 'requirement', high, true))),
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
  // ── Audit-only codes (complete catalogue added in WP-09) ──────────────────
  // 18 Dec 2026: lead edits and notes tell the owner ("information added"), grouped per actor and lead for 30 minutes.
  'lead.updated': withAdmins(event('lead.updated', 'lead')),
  'lead.archived': auditOnly('lead.archived', 'lead'),
  'lead.creation_rejected_duplicate': auditOnly('lead.creation_rejected_duplicate', 'lead'),
  'lead.activity_added': auditOnly('lead.activity_added', 'lead'),
  'lead.activity_updated': auditOnly('lead.activity_updated', 'lead'),
  'lead.activity_deleted': auditOnly('lead.activity_deleted', 'lead'),
  'lead.call_logged': auditOnly('lead.call_logged', 'lead'),
  // WP-19: a message recorded on the lead (LOG_ONLY, nothing delivered). Audit only: no notification is created.
  'lead.communication_logged': auditOnly('lead.communication_logged', 'lead'),
  'lead.note_added': withAdmins(event('lead.note_added', 'lead')),
  'lead.owner_changed': withAdmins(withLeaders(explicitOnly('lead.owner_changed', 'lead'))),
  'followup.updated': auditOnly('followup.updated', 'followup'),
  'followup.deleted': auditOnly('followup.deleted', 'followup'),
  'requirement.updated': auditOnly('requirement.updated', 'requirement'),
  'requirement.note_added': auditOnly('requirement.note_added', 'requirement'),
  'requirement.owner_changed': auditOnly('requirement.owner_changed', 'requirement'),
  'requirement.transferred_to_pipeline': auditOnly('requirement.transferred_to_pipeline', 'requirement'),
  'requirement.trainer_reviewed': auditOnly('requirement.trainer_reviewed', 'requirement'),
  'requirement.matches_recalculated': auditOnly('requirement.matches_recalculated', 'requirement'),
  'deal.created': auditOnly('deal.created', 'deal'),
  'deal.updated': auditOnly('deal.updated', 'deal'),
  'client.created': auditOnly('client.created', 'client'),
  'client.updated': auditOnly('client.updated', 'client'),
  'client.activity.created': auditOnly('client.activity.created', 'client'),
  'client.note.created': auditOnly('client.note.created', 'client'),
  'client.followup.created': auditOnly('client.followup.created', 'client'),
  'client.followup.completed': auditOnly('client.followup.completed', 'client'),
  'trainer.created': auditOnly('trainer.created', 'trainer'),
  'trainer.updated': auditOnly('trainer.updated', 'trainer'),
  'trainer.activity.created': auditOnly('trainer.activity.created', 'trainer'),
  'trainer.feedback.created': auditOnly('trainer.feedback.created', 'trainer'),
  'trainer.document.registered': auditOnly('trainer.document.registered', 'trainer'),
} as const;
export type SalesCrmLifecycleEventCode = keyof typeof SALES_CRM_LIFECYCLE_EVENTS;
