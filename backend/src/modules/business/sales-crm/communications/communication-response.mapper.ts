import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { toActivityView } from '../leads/lead-response.mapper';
import { COMMUNICATION_STATUS, COMMUNICATION_STATUS_LABEL, CommunicationChannel, channelForActivityType } from './communication.constants';
import { crmDisplayName } from '../common/sales-crm-person';

export interface CommunicationRecordView {
  id: string;
  leadId: string;
  channel: CommunicationChannel | null;
  status: typeof COMMUNICATION_STATUS;
  statusLabel: string;
  mode: 'LOG_ONLY';
  subject: string | null;
  body: string | null;
  destination: { class: string | null; masked: string | null };
  recipients?: Array<{ type: string; id: string }>;
  template: { id: string | null; revision: number | null; edited: boolean; available: boolean };
  contentHash: string | null;
  followupId: string | null;
  actor: { id: string | null; name: string | null };
  loggedAt: string;
  redacted: boolean;
}

/**
 * The `record` shape (plan section 11), built on `toActivityView` so the existing redaction rule applies: viewers who
 * are not Admin / Super Admin or the owner get no subject, body or stage details. For them the destination keeps its
 * class only (no masked value) and Teams recipient ids are withheld. The status is always `logged_not_sent`.
 */
export function toCommunicationRecord(activity: any, lead: any, user: any, policy: LeadAccessPolicy, knownTemplateIds?: ReadonlySet<string>): CommunicationRecordView {
  const view: any = toActivityView(activity, lead, user, policy);
  const details: any = view.stageDetails && typeof view.stageDetails === 'object' ? view.stageDetails : null;
  const redacted = details === null;
  const channel = (details?.channel as CommunicationChannel | undefined) ?? channelForActivityType(activity.activityType);
  const record: CommunicationRecordView = {
    id: activity.id,
    leadId: activity.leadId,
    channel,
    status: COMMUNICATION_STATUS,
    statusLabel: COMMUNICATION_STATUS_LABEL,
    mode: 'LOG_ONLY',
    subject: redacted ? null : (view.comment ?? null),
    body: redacted ? null : (view.message ?? null),
    // The destination class (e.g. lead_email) is not personal data, so it is read from the stored row for every viewer.
    destination: { class: (activity.stageDetails as any)?.destination?.class ?? (channel === 'teams' ? 'internal_recipients' : null), masked: redacted ? null : (details?.destination?.masked ?? null) },
    // `available` is false when the record used no template, or the template no longer exists ("Template no longer
    // available"). Templates are never hard-deleted (WP-18 D11), but a missing one is still handled.
    template: { id: details?.templateId ?? null, revision: details?.templateRevision ?? null, edited: Boolean(details?.templateEdited), available: Boolean(details?.templateId) && (!knownTemplateIds || knownTemplateIds.has(details.templateId)) },
    contentHash: details?.contentHash ?? null,
    followupId: details?.followupId ?? null,
    actor: { id: activity.createdBy?.id ?? activity.createdById ?? null, name: crmDisplayName(activity.createdBy) },
    loggedAt: (activity.occurredAt instanceof Date ? activity.occurredAt : new Date(activity.occurredAt)).toISOString(),
    redacted,
  };
  if (channel === 'teams' && !redacted && Array.isArray(details?.recipients)) record.recipients = details.recipients.map((r: any) => ({ type: r.type, id: r.id }));
  return record;
}
