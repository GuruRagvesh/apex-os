import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEntity, SalesCrmLifecycleEventCode } from './sales-crm-lifecycle-events';

/**
 * WP-20: the fixed vocabulary of the `sales-crm:changed` socket envelope.
 * A topic only tells the client which cached screens to refetch through the
 * authorized API; it never carries record data.
 */
export const SALES_CRM_TOPICS = [
  'leads', 'lead-owners', 'followups', 'ownership', 'requirements', 'deals', 'clients', 'trainers',
  'database', 'dashboard', 'analytics', 'settings', 'audit', 'communications', 'access',
] as const;
export type SalesCrmTopic = typeof SALES_CRM_TOPICS[number];

const TOPIC_SET: ReadonlySet<string> = new Set(SALES_CRM_TOPICS);
export const isSalesCrmTopic = (value: unknown): value is SalesCrmTopic => typeof value === 'string' && TOPIC_SET.has(value);

/** Default topics per lifecycle entity. */
export const SALES_CRM_ENTITY_TOPICS: Readonly<Record<SalesCrmLifecycleEntity, readonly SalesCrmTopic[]>> = {
  lead: ['leads', 'dashboard', 'analytics'],
  followup: ['followups', 'leads', 'dashboard'],
  requirement: ['requirements', 'dashboard'],
  deal: ['deals', 'dashboard', 'analytics'],
  client: ['clients'],
  trainer: ['trainers'],
  system: ['dashboard'],
};

/** Per-code topics where the plan's catalogue (section 6) differs from the entity default. */
const EVENT_TOPICS: Partial<Record<SalesCrmLifecycleEventCode, readonly SalesCrmTopic[]>> = {
  'lead.transferred': ['leads', 'ownership'],
  'lead.owner_changed': ['ownership', 'leads', 'lead-owners'],
  'lead.owner_transfer_requested': ['ownership', 'leads'],
  'lead.owner_transfer_partially_approved': ['ownership', 'leads'],
  'lead.owner_transfer_rejected': ['ownership', 'leads'],
  'lead.communication_logged': ['leads', 'communications'],
  'requirement.received': ['requirements', 'leads', 'dashboard'],
  'requirement.matched': ['requirements'],
  'requirement.unmatched': ['requirements'],
  'requirement.matching_failed': ['requirements'],
  'requirement.status_changed': ['requirements', 'dashboard', 'analytics'],
  'requirement.training_confirmed': ['requirements', 'deals', 'dashboard'],
  'requirement.activity_added': ['requirements'],
  'requirement.document_added': ['requirements'],
  'requirement.client_po_added': ['requirements', 'deals'],
  'requirement.trainer_po_added': ['requirements', 'deals'],
  'requirement.sourcing_lead_changed': ['requirements'],
  'import.completed': ['leads', 'database'],
};

/** Topics for a lifecycle code: a fresh array, always inside the vocabulary. */
export function topicsForEvent(code: SalesCrmLifecycleEventCode | string): SalesCrmTopic[] {
  const own = EVENT_TOPICS[code as SalesCrmLifecycleEventCode];
  const config = (SALES_CRM_LIFECYCLE_EVENTS as Record<string, { entityType: SalesCrmLifecycleEntity }>)[code];
  const topics = own ?? (config ? SALES_CRM_ENTITY_TOPICS[config.entityType] : []);
  return [...new Set(topics)].filter(isSalesCrmTopic);
}
