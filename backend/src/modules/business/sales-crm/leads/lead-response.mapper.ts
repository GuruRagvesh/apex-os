import { REDACTED } from './lead.constants';
import { canSeePayments, toDealView } from '../deals/deal-view';
import { LeadAccessPolicy } from './lead-access.policy';
import { isFollowupOverdue } from '../followups/followup-logic';

/**
 * Response shaping (D09-2): Apex field names are kept and new fields are
 * additive, so the existing client keeps working. Contact fields come back as
 * null, and sensitive activity text as '******', for actors who may not see
 * them (server-side redaction; the client is never the authority).
 */

const SENSITIVE_PATTERNS = [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i, /(?:\+?\d[\d\s().-]{6,}\d)/];

/** Ported from the standalone CRM: text that contains an email address or a phone number. */
export function containsSensitiveText(value: string | null | undefined): boolean {
  if (!value) return false;
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(value));
}

/** Lead columns that never leave the server (migration evidence and the write-only tags shadow column). */
const INTERNAL_LEAD_FIELDS = ['tagsNext', 'legacyOwnerId', 'legacyCreatedById', 'legacyId', 'migrationBatchId', 'accessGrants', 'phones'] as const;

export interface LeadView {
  [key: string]: unknown;
}

/**
 * Where the viewer stands relative to the lead's operational scope. Absent means "in scope" (every pre-directory caller).
 * `false` marks a lead the viewer sees only through the shared directory: no `leads.contact.view` shortcut, no edit rights.
 */
export interface LeadScopeFlags { inRecordScope?: boolean; inWriteScope?: boolean }

export function toLeadView(lead: any, user: any, policy: LeadAccessPolicy, extra: Record<string, unknown> = {}, flags: LeadScopeFlags = {}): LeadView {
  const shared = flags.inRecordScope === false;
  const canViewContact = shared
    ? policy.isAdmin(user) || policy.isOwner(lead, user) || policy.isFormerOwner(lead, user) || policy.leadsTheTeamOf(lead, user)
    : policy.canViewContact(lead, user);
  const canEdit = policy.canMutate(lead, user) && flags.inWriteScope !== false && !shared;
  const isFormerOwner = policy.isFormerOwner(lead, user);
  const view: LeadView = { ...lead, ...extra };
  for (const key of INTERNAL_LEAD_FIELDS) delete view[key];
  // tags: the array column is authoritative (WP-05 expand step); the Json column stays for rollback only.
  view.tags = canViewContact ? (lead.tagsNext ?? []) : [];
  if (!canViewContact) {
    view.email = null;
    view.phone = null;
    view.alternatePhone = null;
    view.linkedin = null;
  }
  if (shared && !canViewContact) {
    // Free text and custom columns can carry contact details; they stay server-side for a shared, non-contact viewer.
    if (containsSensitiveText(view.initialNotes as string)) view.initialNotes = REDACTED;
    view.customFields = null;
    // The contact person's name (poc) stays: it identifies the lead in the shared directory. Their role is withheld.
    view.designation = null;
  }
  // Operation-specific capabilities (shared-lead collaboration): in operational scope plus the operation's action. They never
  // imply canEdit, so stage, core fields, owner and archive controls stay governed by canEdit / canChangeStage.
  // The three narrow collaboration operations follow shared-directory visibility plus their own action. They deliberately do
  // not imply canEdit, operational scope, contact visibility, stage changes, calls, notes, messages or voice-note access.
  const inOperationalScope = !shared && (flags.inWriteScope === true || (flags.inWriteScope === undefined && !policy.isFormerOwner(lead, user)));
  const canChangeStage = policy.canChangeStage(lead, user) && inOperationalScope;
  view.access = {
    canViewContact,
    canEdit,
    isFormerOwner,
    isReadOnly: !canEdit,
    canChangeStage,
    canAddActivity: policy.canPerformOperation(user, 'addActivity'),
    canManageFollowups: policy.canPerformOperation(user, 'manageFollowups'),
    canAddRequirement: policy.canPerformOperation(user, 'addRequirement'),
    ...(shared ? { isSharedOnly: true } : {}),
  };
  // Deal money is redacted server-side (WP-14): deals.amount.view or the lead's owner; the Float and migration columns never leave.
  if (Array.isArray(lead.deals)) view.deals = lead.deals.map((deal: any) => toDealView(deal, lead, user, policy));
  return view;
}

/** What the deals module writes in the lead's log. */
const isPaymentText = (value: unknown) => typeof value === 'string' && value.startsWith('Payment status:');
/** A logged message made from a template that prints the deal's value or payment status. */
const printsDealMoney = (activity: any) => [activity.stageDetails?.placeholdersUsed].flat().some((key) => key === 'deal_value' || key === 'payment_status');

export function toActivityView(activity: any, lead: any, user: any, policy: LeadAccessPolicy): LeadView {
  const hidePayments = !canSeePayments(user);
  const redact = (Boolean(activity.containsSensitiveData) && !policy.canViewActivitySensitive(lead, user)) || (hidePayments && printsDealMoney(activity));
  const view: LeadView = { ...activity };
  delete view.legacyCreatedById;
  delete view.legacyId;
  delete view.migrationBatchId;
  if (redact) {
    view.comment = REDACTED;
    if (view.message) view.message = REDACTED;
    view.stageDetails = null;
  }
  if (hidePayments) for (const key of ['comment', 'message']) if (isPaymentText(view[key])) view[key] = REDACTED;
  return view;
}

export function toFollowupView(followup: any, lead: any, user: any, policy: LeadAccessPolicy, now = new Date()): LeadView {
  const canSeeSensitive = policy.canViewActivitySensitive(lead, user) || followup.createdById === user?.id;
  const view: LeadView = { ...followup };
  delete view.legacyCreatedById;
  delete view.legacyId;
  delete view.migrationBatchId;
  delete view.voiceNoteFileId;
  const voiceFile = followup.voiceNoteFile;
  delete view.voiceNoteFile;
  delete view.voiceNoteDurationSec;
  // Voice recordings follow the same redaction rule as the follow-up text: no availability hint for other viewers.
  view.voiceNote = voiceFile && canSeeSensitive ? {
    fileName: voiceFile.fileName,
    mimeType: voiceFile.mimeType,
    sizeBytes: Number(voiceFile.sizeBytes),
    durationSeconds: followup.voiceNoteDurationSec ?? null,
  } : null;
  view.isOverdue = followup.dueAt ? isFollowupOverdue({ status: followup.status, dueAt: followup.dueAt }, now) : false;
  if (!canSeeSensitive) {
    if (containsSensitiveText(followup.note)) view.note = REDACTED;
    if (containsSensitiveText(followup.nextAction)) view.nextAction = REDACTED;
  }
  return view;
}

export function toNoteView(note: any, lead: any, user: any, policy: LeadAccessPolicy): LeadView {
  const view: LeadView = { ...note };
  delete view.legacyCreatedById;
  delete view.legacyId;
  delete view.migrationBatchId;
  if (containsSensitiveText(note.body) && !policy.canViewActivitySensitive(lead, user)) view.body = REDACTED;
  return view;
}

/** Detail view: the lead plus its redacted children. */
export function toLeadDetailView(lead: any, user: any, policy: LeadAccessPolicy, now = new Date(), flags: LeadScopeFlags = {}): LeadView {
  const view = toLeadView(lead, user, policy, {}, flags);
  if (flags.inRecordScope === false) {
    // Shared directory detail: no commercial children (requirement budgets, deal values) leave the server.
    delete view.requirements;
    delete view.deals;
  }
  if (Array.isArray(lead.activities)) view.activities = lead.activities.map((a: any) => toActivityView(a, lead, user, policy));
  if (Array.isArray(lead.followups)) view.followups = lead.followups.map((f: any) => toFollowupView(f, lead, user, policy, now));
  if (Array.isArray(lead.notes)) view.notes = lead.notes.map((n: any) => toNoteView(n, lead, user, policy));
  if ((view.access as any).canViewContact && Array.isArray(lead.phones)) {
    view.phones = lead.phones.map((p: any) => ({ type: p.type, normalizedPhone: p.normalizedPhone }));
  }
  return view;
}
