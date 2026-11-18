import { CHANNEL_LABELS, TEMPLATE_CHANNELS, TEMPLATE_LIMITS, TemplateChannel } from '../templates/template-catalog';

/**
 * WP-19 communication contract (plan sections 6, 7 and 10). Communications are LOG_ONLY in this build: a message is
 * recorded on the lead and nothing is delivered. No value in this file is a provider name, host or credential.
 */

export const COMMUNICATION_CHANNELS = TEMPLATE_CHANNELS;
export type CommunicationChannel = TemplateChannel;
export const COMMUNICATION_CHANNEL_LABELS = CHANNEL_LABELS;

export const COMMUNICATION_MODES = ['DISABLED', 'LOG_ONLY', 'LIVE'] as const;
export type CommunicationMode = (typeof COMMUNICATION_MODES)[number];

/** The only delivery status WP-19 can produce. Nothing is ever marked sent. */
export const COMMUNICATION_STATUS = 'logged_not_sent' as const;
export const COMMUNICATION_STATUS_LABEL = 'Logged only — not sent';
export const COMMUNICATION_PROVIDER_NONE = 'none' as const;

/** Marker inside `LeadActivity.stageDetails` for records written by the communications service. */
export const COMMUNICATION_RECORD_KIND = 'communication' as const;
export const COMMUNICATION_RECORD_VERSION = 1;

/** Activity types written by WP-19 (D-19.1). Reserved on the generic activity route (D-19.7). */
export const COMMUNICATION_ACTIVITY_TYPES: Readonly<Record<CommunicationChannel, string>> = {
  email: 'Email Logged',
  whatsapp: 'WhatsApp Logged',
  teams: 'Teams Logged',
};
export const COMMUNICATION_ACTIVITY_TYPE_LIST: readonly string[] = Object.values(COMMUNICATION_ACTIVITY_TYPES);

/** Source CRM communication type names, also reserved so the generic route cannot forge a "sent" record (D-19.7). */
export const SOURCE_COMMUNICATION_ACTIVITY_TYPES = ['Email Sent', 'Email Failed', 'WhatsApp Sent', 'WhatsApp Opened', 'WhatsApp Failed', 'Teams Share', 'Teams Failed'] as const;

export const RESERVED_COMMUNICATION_ACTIVITY_TYPES: readonly string[] = [...COMMUNICATION_ACTIVITY_TYPE_LIST, ...SOURCE_COMMUNICATION_ACTIVITY_TYPES];

const normaliseType = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const RESERVED_NORMALISED = new Set(RESERVED_COMMUNICATION_ACTIVITY_TYPES.map(normaliseType));

/** True for any reserved communication type, ignoring case and repeated whitespace ("email  logged" included). */
export function isReservedCommunicationActivityType(value: unknown): boolean {
  return typeof value === 'string' && RESERVED_NORMALISED.has(normaliseType(value));
}

/** True when stage details claim to be a communication record (only the communications service may write one). */
export function claimsCommunicationRecord(stageDetails: unknown): boolean {
  return Boolean(stageDetails) && typeof stageDetails === 'object' && !Array.isArray(stageDetails) && (stageDetails as Record<string, unknown>).kind === COMMUNICATION_RECORD_KIND;
}

/** A communication record is immutable through the generic activity routes (D-19.8). */
export function isCommunicationRecord(activity: { activityType?: string | null; stageDetails?: unknown }): boolean {
  return isReservedCommunicationActivityType(activity.activityType) || claimsCommunicationRecord(activity.stageDetails);
}

export function channelForActivityType(activityType: string): CommunicationChannel | null {
  const entry = Object.entries(COMMUNICATION_ACTIVITY_TYPES).find(([, type]) => type === activityType);
  return entry ? (entry[0] as CommunicationChannel) : null;
}

export const COMMUNICATION_LIMITS = {
  subjectMax: TEMPLATE_LIMITS.subjectMax,
  bodyMax: TEMPLATE_LIMITS.bodyMax,
  /** DTO ceiling before the channel-specific limit applies. */
  bodyInputMax: 5000,
  destinationRefMax: 100,
  teamsRecipientsMin: 1,
  teamsRecipientsMax: 25,
  followupNextActionMax: 500,
  followupTypeMax: 100,
  historyLimitDefault: 20,
  historyLimitMax: 50,
} as const;

export const DESTINATION_CLASSES = ['lead_email', 'lead_phone', 'lead_alternate_phone', 'lead_phone_entry', 'internal_recipients'] as const;
export type DestinationClass = (typeof DESTINATION_CLASSES)[number];

export const TEAMS_RECIPIENT_TYPES = ['user', 'team', 'department'] as const;
export type TeamsRecipientType = (typeof TEAMS_RECIPIENT_TYPES)[number];

/** Idempotency scope for dispatch; the stored key is `lead-communication:<leadId>:<actorId>:<client key>`. */
export const COMMUNICATION_IDEMPOTENCY_SCOPE = 'lead-communication';

/** The only keys allowed in the `crm.lead.communication_logged` audit metadata (plan 10.2). No text, no address. */
export const COMMUNICATION_AUDIT_METADATA_KEYS = ['activityId', 'channel', 'mode', 'status', 'templateId', 'templateRevision', 'templateEdited', 'placeholderKeys', 'contentHash', 'destinationClass', 'recipientCount', 'followupId'] as const;
