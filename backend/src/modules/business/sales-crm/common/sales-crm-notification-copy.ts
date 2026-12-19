import { SalesCrmLifecycleEventCode } from './sales-crm-lifecycle-events';

/**
 * Notification copy. Two layers:
 *  - `copyFor(code)`: fixed, generic copy with no record data. Used whenever the record cannot be read (it was removed in
 *    the same transaction, or a test double has no rows) and for codes without contextual wording.
 *  - `contextCopyFor(code, ctx, role)` (owner, 18 Dec 2026): names the lead the way people do in the CRM, POC first and
 *    company second ("Ayushi Bose · Persistent Systems"), plus who did it. Every value in `ctx` is read by the server from
 *    the database (lead, users, follow-up, requirement) or is a field NAME / stage label; producer metadata never supplies
 *    free text, so a producer still cannot put arbitrary text into a notification.
 * Titles and messages stay in the durable bell rows; the realtime envelope still carries ids and topics only.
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
  // D7: ownership changes notify only the people directly affected (and the new owner's leaders).
  'lead.owner_changed': { title: 'Lead ownership changed', message: 'A lead ownership change affects you.' },
  'lead.updated': { title: 'Lead details updated', message: 'Details of a lead you own were updated.' },
  'lead.note_added': { title: 'Lead details updated', message: 'A note was added to a lead you own.' },
  'requirement.updated': REQUIREMENT_UPDATE,
};

const GENERIC_COPY: SalesCrmNotificationCopy = { title: 'Sales CRM update', message: 'There is an update in Sales CRM.' };

/** Never throws: an unknown code gets the generic copy, never producer text. */
export function copyFor(code: SalesCrmLifecycleEventCode | string): SalesCrmNotificationCopy {
  return SALES_CRM_NOTIFICATION_COPY[code as SalesCrmLifecycleEventCode] ?? GENERIC_COPY;
}

/** What the server read for one event. Everything optional: a missing value falls back to plainer wording. */
export interface SalesCrmCopyContext {
  poc?: string | null;
  company?: string | null;
  actorName?: string | null;
  ownerId?: string | null;
  ownerName?: string | null;
  fromStage?: string | null;
  toStage?: string | null;
  followupType?: string | null;
  followupDueAt?: Date | string | null;
  /** A follow-up scheduled in the same step as a stage change. */
  nextFollowupType?: string | null;
  nextFollowupDueAt?: Date | string | null;
  requirementTitle?: string | null;
  requirementStage?: string | null;
  /** Field NAMES changed by a lead edit (never their values). */
  fields?: string[] | null;
  noteAdded?: boolean;
  previousOwnerId?: string | null;
  previousOwnerName?: string | null;
  newOwnerId?: string | null;
  newOwnerName?: string | null;
}

const MAX_PART = 80;
const clean = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_PART) : '');

/** "Ayushi Bose · Persistent Systems": POC first, company second; either alone when the other is blank. */
export function leadLabel(ctx: Pick<SalesCrmCopyContext, 'poc' | 'company'>): string {
  const poc = clean(ctx.poc);
  const company = clean(ctx.company);
  if (poc && company && poc.toLowerCase() !== company.toLowerCase()) return `${poc} · ${company}`;
  return poc || company;
}

/** "19 Dec, 11:00 AM" in India time, the CRM's working time zone. */
export function formatDue(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(date);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(date).toUpperCase();
  return `${day}, ${time}`;
}

const FIELD_LABELS: Record<string, string> = {
  poc: 'POC name', company: 'company', email: 'email', phone: 'phone number', phones: 'phone number', alternatePhone: 'phone number',
  designation: 'designation', technologies: 'technologies', tags: 'tags', leadSource: 'source', source: 'source', linkedinUrl: 'LinkedIn',
  linkedin: 'LinkedIn', location: 'location', city: 'city', industry: 'industry', companySize: 'company size', department: 'department',
  website: 'website', remarks: 'remarks', notes: 'notes',
};
/** Field names to words: "phone number, technologies". Unknown names are split from camelCase; nothing but letters survives. */
export function fieldsLabel(fields: readonly string[] | null | undefined): string {
  const words: string[] = [];
  for (const field of fields ?? []) {
    if (typeof field !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(field)) continue;
    const label = FIELD_LABELS[field] ?? field.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    if (!words.includes(label)) words.push(label);
  }
  if (words.length <= 3) return words.join(', ');
  return `${words.slice(0, 3).join(', ')} and ${words.length - 3} more`;
}

export type SalesCrmCopyRole = 'owner' | 'newOwner' | 'previousOwner' | 'other';

/**
 * Contextual copy for one recipient, or null when this code has none or the lead cannot be named (then copyFor applies).
 */
export function contextCopyFor(code: SalesCrmLifecycleEventCode | string, ctx: SalesCrmCopyContext, role: SalesCrmCopyRole = 'other'): SalesCrmNotificationCopy | null {
  const lead = leadLabel(ctx);
  if (!lead) return null;
  const actor = clean(ctx.actorName) || 'Someone';
  const sentence = (text: string) => text.replace(/\s+/g, ' ').trim();
  switch (code) {
    case 'lead.created': {
      const owner = role === 'owner' ? 'you' : clean(ctx.ownerName);
      return { title: `New lead: ${lead}`, message: sentence(owner ? `${actor} added this lead and assigned it to ${owner}.` : `${actor} added this lead.`) };
    }
    case 'lead.stage_changed': {
      const to = clean(ctx.toStage);
      const from = clean(ctx.fromStage);
      const next = clean(ctx.nextFollowupType) && formatDue(ctx.nextFollowupDueAt) ? ` Next follow-up: ${clean(ctx.nextFollowupType)} on ${formatDue(ctx.nextFollowupDueAt)}.` : '';
      if (!to) return { title: `Stage changed: ${lead}`, message: sentence(`${actor} changed the stage.${next}`) };
      return { title: `${lead} moved to ${to}`, message: sentence(`${actor} moved it ${from ? `from ${from} ` : ''}to ${to}.${next}`) };
    }
    case 'followup.created': {
      const type = clean(ctx.followupType) || 'follow-up';
      const due = formatDue(ctx.followupDueAt);
      return { title: `Follow-up scheduled: ${lead}`, message: sentence(`${actor} scheduled a ${type}${due ? ` for ${due}` : ''}.`) };
    }
    case 'followup.completed': {
      const type = clean(ctx.followupType) || 'follow-up';
      const due = formatDue(ctx.followupDueAt);
      return { title: `Follow-up done: ${lead}`, message: sentence(`${actor} marked the ${type}${due ? ` due ${due}` : ''} as done.`) };
    }
    case 'requirement.received': {
      const title = clean(ctx.requirementTitle);
      const stage = clean(ctx.requirementStage);
      return { title: `New requirement: ${lead}`, message: sentence(`${actor} captured ${title ? `"${title}"` : 'a requirement'}${stage ? ` at ${stage}` : ''}.`) };
    }
    case 'lead.owner_changed': {
      const previous = clean(ctx.previousOwnerName);
      const next = clean(ctx.newOwnerName);
      if (role === 'newOwner') return { title: `Lead assigned to you: ${lead}`, message: sentence(`${actor} moved it to you${previous ? ` from ${previous}` : ''}.`) };
      if (role === 'previousOwner') return { title: `Lead moved: ${lead}`, message: sentence(`${actor} moved it${next ? ` to ${next}` : ' to someone else'}.`) };
      return { title: `Lead reassigned: ${lead}`, message: sentence(`${actor} moved it${previous ? ` from ${previous}` : ''}${next ? ` to ${next}` : ''}.`) };
    }
    case 'lead.updated':
    case 'lead.note_added': {
      const parts: string[] = [];
      const fields = fieldsLabel(ctx.fields);
      if (fields) parts.push(`updated ${fields}`);
      if (ctx.noteAdded || code === 'lead.note_added') parts.push('added a note');
      return { title: `Lead details updated: ${lead}`, message: sentence(`${actor} ${parts.length ? parts.join(' and ') : 'updated this lead'}.`) };
    }
    default:
      return null;
  }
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
