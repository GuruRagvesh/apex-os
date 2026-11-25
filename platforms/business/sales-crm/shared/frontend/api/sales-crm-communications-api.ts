// Sales CRM — Communications HTTP API (WP-19 R1–R7), on the application's single authenticated client.
//
// LOG_ONLY: dispatch records a message on the lead and nothing is delivered. This client never sends an actor, a
// sender or a raw address: the server takes the actor from the session and resolves destinations from references.
// Responses carry masked destinations only, and the status route carries no configuration names or credential state.
//
// This file must NOT: call axios.create, register an interceptor, read a token or localStorage, use fetch, open a
// window, or build mailto:/WhatsApp/Teams links. Nothing imports it into a screen until the WP-19 composer (slice 4).

import { api, unwrap as r } from '@apex/shared-auth';

// ── Shared vocabulary ───────────────────────────────────────────────────────

export type SalesCrmCommunicationChannel = 'email' | 'whatsapp' | 'teams';
export type SalesCrmCommunicationMode = 'DISABLED' | 'LOG_ONLY' | 'LIVE';
export type SalesCrmCommunicationModeReason = 'default' | 'configured' | 'disabled' | 'live_not_available' | 'invalid_configuration';
/** The only status this build can produce. Nothing is ever "sent". */
export type SalesCrmCommunicationStatus = 'logged_not_sent';
export type SalesCrmDestinationClass = 'lead_email' | 'lead_phone' | 'lead_alternate_phone' | 'lead_phone_entry' | 'internal_recipients';
export type SalesCrmPlaceholderSensitivity = 'contact' | 'money' | 'normal' | 'unknown';

/** Shown wherever a logged message appears. */
export const SALES_CRM_COMMUNICATION_STATUS_LABEL = 'Logged only — not sent';

/** A Teams recipient is an internal Apex id, never an address. */
export interface SalesCrmTeamsRecipient {
  type: 'user' | 'team' | 'department';
  id: string;
}

// ── R1 status ───────────────────────────────────────────────────────────────

export interface SalesCrmCommunicationStatusView {
  mode: SalesCrmCommunicationMode;
  reason: SalesCrmCommunicationModeReason;
  statusLabel: string;
  liveDeliveryAvailable: false;
  channels: Array<{ channel: SalesCrmCommunicationChannel; label: string; mode: SalesCrmCommunicationMode; liveAvailable: false; configured: 'not_applicable' }>;
}

// ── R2 context ──────────────────────────────────────────────────────────────

/** A destination the composer may offer. `masked` only; the raw value never reaches the browser. */
export interface SalesCrmCommunicationDestination {
  ref: string;
  class: SalesCrmDestinationClass;
  label: string;
  masked: string | null;
  valid: boolean;
}

export interface SalesCrmCommunicationContext {
  mode: SalesCrmCommunicationMode;
  statusLabel: string;
  canDispatch: boolean;
  channels: Array<{ channel: SalesCrmCommunicationChannel; label: string; hasSubject: boolean; bodyMax: number }>;
  destinations: Partial<Record<SalesCrmCommunicationChannel, SalesCrmCommunicationDestination[]>>;
  teamsRecipientsAllowed: boolean;
}

// ── R3 templates ────────────────────────────────────────────────────────────

export interface SalesCrmComposerTemplate {
  id: string;
  name: string;
  channel: SalesCrmCommunicationChannel;
  category: string;
  subject: string;
  body: string;
  revision: number;
  placeholders: Array<{ key: string; sensitivity: SalesCrmPlaceholderSensitivity }>;
}

// ── R4 preview and R5 dispatch ──────────────────────────────────────────────

/**
 * The message as the composer sends it. Manual text: `body` (and `subject` for email/Teams) without a template.
 * Template: `templateId` with the exact `templateRevision` the composer showed; `subject`/`body` only when edited.
 */
export interface SalesCrmCommunicationMessage {
  channel: SalesCrmCommunicationChannel;
  /** A reference such as `lead.email` or `lead.phones:<id>`, never an address (email and WhatsApp). */
  destinationRef?: string;
  /** Teams only: internal ids, 1–25. */
  recipients?: SalesCrmTeamsRecipient[];
  templateId?: string;
  templateRevision?: number;
  subject?: string;
  body?: string;
}

export interface SalesCrmCommunicationPreviewInput extends SalesCrmCommunicationMessage {
  /** Feeds `{{follow_up_date}}` only. */
  followupDueAt?: string;
}

export interface SalesCrmCommunicationPreview {
  channel: SalesCrmCommunicationChannel;
  subject: string | null;
  body: string;
  length: number;
  limit: number;
  placeholders: Array<{ key: string; sensitivity: SalesCrmPlaceholderSensitivity }>;
  /** Keys the viewer may not see; rendered `[Hidden]`. Dispatch is refused while any remain. */
  hiddenPlaceholders: string[];
  /** Keys with no Apex value (meeting_link); rendered `[Meeting Link Unavailable]`. Dispatch is refused. */
  unavailablePlaceholders: string[];
  /** Visible keys with no value; rendered as the `[Label]` fallback. Dispatch is refused. */
  emptyPlaceholders: string[];
  unknownPlaceholders: string[];
  template: { id: string; revision: number; stale: false; edited: boolean } | null;
  mode: SalesCrmCommunicationMode;
  canDispatch: boolean;
  statusLabel: string;
}

export interface SalesCrmCommunicationFollowupInput {
  /** ISO date-time with Z or an explicit offset. */
  dueAt: string;
  nextAction: string;
  type?: string;
}

export interface SalesCrmCommunicationDispatchInput extends SalesCrmCommunicationMessage {
  /** The user confirmed "Log message". Always true when sent; the server refuses anything else. */
  confirm: true;
  followup?: SalesCrmCommunicationFollowupInput;
}

export interface SalesCrmCommunicationRecord {
  id: string;
  leadId: string;
  channel: SalesCrmCommunicationChannel | null;
  status: SalesCrmCommunicationStatus;
  statusLabel: string;
  mode: 'LOG_ONLY';
  subject: string | null;
  body: string | null;
  destination: { class: SalesCrmDestinationClass | null; masked: string | null };
  recipients?: SalesCrmTeamsRecipient[];
  template: { id: string | null; revision: number | null; edited: boolean; available: boolean };
  contentHash: string | null;
  followupId: string | null;
  actor: { id: string | null; name: string | null };
  loggedAt: string;
  /** True when the viewer may not see the subject, body or masked destination. */
  redacted: boolean;
}

export interface SalesCrmCommunicationDispatchResult {
  record: SalesCrmCommunicationRecord;
  status: SalesCrmCommunicationStatus;
  label: string;
  followup: { id: string; dueAt: string; nextAction: string; type: string } | null;
  /** True when the server returned the first result for this key (a safe retry). */
  idempotentReplay: boolean;
}

// ── R6/R7 history ───────────────────────────────────────────────────────────

export interface SalesCrmCommunicationHistoryOptions {
  channel?: SalesCrmCommunicationChannel;
  cursor?: string;
  /** 1–50, default 20 on the server. */
  limit?: number;
}

export interface SalesCrmCommunicationHistoryPage {
  items: SalesCrmCommunicationRecord[];
  nextCursor: string | null;
}

// ── Idempotency ─────────────────────────────────────────────────────────────

/**
 * One key per composer attempt. Create it when the user opens the confirmation step and keep it for every retry of
 * that same attempt (a timeout, a network error, a double click): the server then returns the first record instead
 * of logging the message twice. Start a new attempt, and a new key, only when the message itself changes.
 */
export function newCommunicationIdempotencyKey(): string {
  const cryptoApi: { randomUUID?: () => string; getRandomValues?: (array: Uint8Array) => Uint8Array } | undefined = (globalThis as any).crypto;
  if (cryptoApi?.randomUUID) return `comm-${cryptoApi.randomUUID()}`;
  const bytes = new Uint8Array(16);
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return `comm-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** The server's rule for the header: 8–200 characters of letters, digits, dot, dash, underscore or colon. */
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;

// ── Client ──────────────────────────────────────────────────────────────────

/** Only fields with a value travel; nothing else is ever added (no actor, no address, no configuration). */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === ''))) as Partial<T>;
}

const MESSAGE_FIELDS = ['channel', 'destinationRef', 'recipients', 'templateId', 'templateRevision', 'subject', 'body'] as const;

/** Copies only the documented message fields, so a stray property (an actor id, a raw address) never travels. */
function messageBody(input: SalesCrmCommunicationMessage, extra: Record<string, unknown> = {}) {
  const picked: Record<string, unknown> = {};
  for (const field of MESSAGE_FIELDS) {
    const value = (input as any)[field];
    if (value === undefined || value === null) continue;
    picked[field] = field === 'recipients' ? (value as SalesCrmTeamsRecipient[]).map((r) => ({ type: r.type, id: r.id })) : value;
  }
  return { ...picked, ...extra };
}

const lead = (leadId: string) => `/sales-crm/leads/${encodeURIComponent(leadId)}/communications`;

export const salesCrmCommunicationsApi = {
  /** R1 (crm.settings.manage): the resolved mode. No configuration names, values, hosts or credential state. */
  status: (signal?: AbortSignal) => r<SalesCrmCommunicationStatusView>(api.get('/sales-crm/communications/status', { signal })),

  /** R2 (leads.activity.create + owner/Admin): mode, channels and masked destinations for one lead. */
  context: (leadId: string, channel?: SalesCrmCommunicationChannel, signal?: AbortSignal) =>
    r<SalesCrmCommunicationContext>(api.get(`${lead(leadId)}/context`, { params: clean({ channel }), signal })),

  /** R3 (leads.activity.create): active templates of one channel, optionally one category. */
  templates: (channel: SalesCrmCommunicationChannel, category?: string, signal?: AbortSignal) =>
    r<{ templates: SalesCrmComposerTemplate[] }>(api.get('/sales-crm/communications/templates', { params: clean({ channel, category }), signal })),

  /** R4: server preview with real data for this viewer. Read-only; no key needed. */
  preview: (leadId: string, input: SalesCrmCommunicationPreviewInput, signal?: AbortSignal) =>
    r<SalesCrmCommunicationPreview>(api.post(`${lead(leadId)}/preview`, messageBody(input, clean({ followupDueAt: input.followupDueAt })), { signal })),

  /**
   * R5: log a confirmed message (LOG_ONLY — nothing is sent). `idempotencyKey` is required: pass the same key for a
   * retry of the same attempt (see `newCommunicationIdempotencyKey`). A replay resolves with `idempotentReplay: true`.
   */
  dispatch: (leadId: string, input: SalesCrmCommunicationDispatchInput, idempotencyKey: string) => {
    if (!KEY_PATTERN.test(idempotencyKey ?? '')) return Promise.reject(new Error('A valid idempotency key is required to log a message.'));
    const followup = input.followup ? { dueAt: input.followup.dueAt, nextAction: input.followup.nextAction, ...(input.followup.type ? { type: input.followup.type } : {}) } : undefined;
    return r<SalesCrmCommunicationDispatchResult>(api.post(lead(leadId), messageBody(input, { confirm: true, ...(followup ? { followup } : {}) }), { headers: { 'X-Idempotency-Key': idempotencyKey } }));
  },

  /** R6 (leads.view): communication history, newest first, keyset-paged. Redacted for viewers who may not see it. */
  history: (leadId: string, options: SalesCrmCommunicationHistoryOptions = {}, signal?: AbortSignal) =>
    r<SalesCrmCommunicationHistoryPage>(api.get(lead(leadId), { params: clean(options), signal })),

  /** R7 (leads.view): one communication record on this lead. */
  detail: (leadId: string, activityId: string, signal?: AbortSignal) =>
    r<{ record: SalesCrmCommunicationRecord }>(api.get(`${lead(leadId)}/${encodeURIComponent(activityId)}`, { signal })),
};

/** The server error codes the composer reacts to (WP-19 slices 1–2, plus the reused template and key codes). */
export const SALES_CRM_COMMUNICATION_ERRORS = {
  DISABLED: 'SALES_CRM_COMMUNICATION_DISABLED',
  CONFIRM_REQUIRED: 'SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED',
  DESTINATION_INVALID: 'SALES_CRM_COMMUNICATION_DESTINATION_INVALID',
  PLACEHOLDER_UNRESOLVED: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNRESOLVED',
  PLACEHOLDER_FORBIDDEN: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_FORBIDDEN',
  PLACEHOLDER_UNAVAILABLE: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNAVAILABLE',
  PLACEHOLDER_EMPTY: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_EMPTY',
  IMMUTABLE: 'SALES_CRM_COMMUNICATION_IMMUTABLE',
  ACTIVITY_TYPE_RESERVED: 'SALES_CRM_ACTIVITY_TYPE_RESERVED',
  TEMPLATE_NOT_FOUND: 'SALES_CRM_TEMPLATE_NOT_FOUND',
  TEMPLATE_STALE: 'SALES_CRM_TEMPLATE_STALE',
  TEMPLATE_INACTIVE: 'SALES_CRM_TEMPLATE_INACTIVE',
  TEMPLATE_CHANNEL_MISMATCH: 'SALES_CRM_TEMPLATE_CHANNEL_MISMATCH',
  TEMPLATE_PLACEHOLDER_UNKNOWN: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN',
  TEMPLATE_CONTENT_REJECTED: 'SALES_CRM_TEMPLATE_CONTENT_REJECTED',
  IDEMPOTENCY_KEY_REQUIRED: 'SALES_CRM_IDEMPOTENCY_KEY_REQUIRED',
  IDEMPOTENCY_CONFLICT: 'SALES_CRM_IDEMPOTENCY_CONFLICT',
  ACTION_REQUIRED: 'SALES_CRM_ACTION_REQUIRED',
} as const;
export type SalesCrmCommunicationErrorCode = (typeof SALES_CRM_COMMUNICATION_ERRORS)[keyof typeof SALES_CRM_COMMUNICATION_ERRORS];
