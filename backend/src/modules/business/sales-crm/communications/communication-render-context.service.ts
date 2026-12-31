import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SALES_CRM_TIMEZONE } from '../common/sales-crm-errors';
import { canSeePayments, canViewDealMoney } from '../deals/deal-view';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { containsSensitiveText } from '../leads/lead-response.mapper';
import { PLACEHOLDER_BY_KEY, PlaceholderSensitivity } from '../templates/template-catalog';
import { CommunicationChannel } from './communication.constants';
import { ResolvedDestination } from './communication-destination';
import { crmDisplayName } from '../common/sales-crm-person';

/**
 * Real-data placeholder values per viewer (plan 8.2, D-19.10, D-19.11). Every value is decided here, per placeholder
 * and from the existing policies, never assumed from the dispatch gate:
 *
 *  - contact values (email, phone, alternate_phone, whatsapp_number, owner_email) need `canViewContact` on the lead;
 *  - `sender_email` is classified contact but is the viewer's own address, so it is always theirs to see;
 *  - `payment_status` needs `canSeePayments`; `deal_value` needs that and `canViewDealMoney` (WP-14), so owning the lead is not enough;
 *  - `requirement_title` comes only from requirements inside the viewer's requirement scope (WP-12 rule); one outside
 *    it is treated as absent, so its existence is not revealed;
 *  - `latest_note` skips notes the viewer would see redacted (contact text without Admin/owner);
 *  - `meeting_link` has no Apex source field and is always unavailable.
 *
 * A hidden value is replaced by `[Hidden]` and only its key is reported; an unavailable one by
 * `[Meeting Link Unavailable]`. Raw values never leave this service except as the rendered text the viewer may see.
 */

export const HIDDEN_VALUE = '[Hidden]';
export const MEETING_LINK_UNAVAILABLE = '[Meeting Link Unavailable]';

export interface RenderLead {
  id: string;
  ownerId?: string | null;
  company?: string | null;
  poc?: string | null;
  email?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  leadStage?: string | null;
  serviceInterest?: string | null;
  initialNotes?: string | null;
  nextFollowUpAt?: Date | string | null;
  accessGrants?: Array<{ userId?: string | null; revokedAt?: Date | null }>;
  phones?: Array<{ id?: string; type?: string | null; normalizedPhone: string }> | null;
}

export interface RenderContextInput {
  lead: RenderLead;
  viewer: any;
  channel: CommunicationChannel;
  /** The resolved destination (email or WhatsApp), used for `whatsapp_number` when the lead has no WhatsApp entry. */
  destination?: ResolvedDestination | null;
  /** The follow-up in the same request, if any (`follow_up_date`). */
  followupDueAt?: Date | null;
  /** Placeholder keys the text actually uses; only those are loaded. */
  keys: readonly string[];
  now?: Date;
}

export interface RenderContext {
  values: Record<string, string>;
  /** Keys the viewer may not see (rendered `[Hidden]`). */
  hidden: string[];
  /** Keys with no Apex source (rendered `[Meeting Link Unavailable]`). */
  unavailable: string[];
  /** Keys that are visible but have no value (rendered as the WP-18 `[Label]` fallback). */
  empty: string[];
}

type Db = Prisma.TransactionClient | PrismaService;


const dateFormat = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: SALES_CRM_TIMEZONE });
const moneyFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

/** Classification of a key for responses and audit (never the value). */
export function sensitivityOf(key: string): PlaceholderSensitivity | 'unknown' {
  return PLACEHOLDER_BY_KEY.get(key)?.sensitivity ?? 'unknown';
}

@Injectable()
export class CommunicationRenderContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
  ) {}

  async build(input: RenderContextInput, db: Db = this.prisma): Promise<RenderContext> {
    const { lead, viewer, keys } = input;
    const need = new Set(keys);
    const values: Record<string, string> = {};
    const hidden: string[] = [];
    const unavailable: string[] = [];
    const canContact = this.policy.canViewContact(lead, viewer);
    const owner = need.has('lead_owner') || need.has('owner_name') || need.has('owner_email') ? await this.loadUser(db, lead.ownerId) : null;
    const sender = need.has('sender_name') || need.has('sender_email') ? await this.loadUser(db, viewer?.id) : null;
    const deal = need.has('deal_value') || need.has('payment_status') ? await this.latestDeal(db, lead.id) : null;

    const set = (key: string, value: string | null | undefined) => { if (need.has(key)) values[key] = (value ?? '').trim(); };
    const setContact = (key: string, value: string | null | undefined) => {
      if (!need.has(key)) return;
      if (!canContact) { hidden.push(key); values[key] = HIDDEN_VALUE; return; }
      set(key, value);
    };

    set('lead_name', lead.company);
    set('company_name', lead.company);
    set('contact_person', lead.poc);
    set('lead_owner', crmDisplayName(owner as any) ?? undefined);
    set('owner_name', crmDisplayName(owner as any) ?? undefined);
    setContact('email', lead.email);
    setContact('phone', lead.phone);
    setContact('alternate_phone', lead.alternatePhone);
    setContact('whatsapp_number', this.whatsappNumber(lead, input));
    setContact('owner_email', owner?.email);
    set('lead_stage', lead.leadStage);
    set('service_interest', lead.serviceInterest);
    set('sender_name', crmDisplayName(sender as any) ?? viewer?.name);
    set('sender_email', sender?.email);
    set('follow_up_date', formatDate(input.followupDueAt ?? lead.nextFollowUpAt));
    set('current_date', formatDate(input.now ?? new Date()));
    const seesPayments = canSeePayments(viewer);
    if (need.has('payment_status') && !seesPayments) { hidden.push('payment_status'); values.payment_status = HIDDEN_VALUE; }
    else set('payment_status', deal?.paymentStatus);
    if (need.has('deal_value')) {
      if (!seesPayments || !canViewDealMoney(lead, viewer)) { hidden.push('deal_value'); values.deal_value = HIDDEN_VALUE; }
      else set('deal_value', deal ? moneyFormat.format(Number(deal.valueNext ?? deal.value ?? 0)) : '');
    }
    if (need.has('requirement_title') || need.has('latest_note')) {
      const requirementTitle = await this.visibleRequirementTitle(db, lead.id, viewer);
      set('requirement_title', requirementTitle);
      if (need.has('latest_note')) set('latest_note', (await this.visibleLatestNote(db, lead, viewer)) || lead.initialNotes || requirementTitle);
    }
    if (need.has('meeting_link')) { unavailable.push('meeting_link'); values.meeting_link = MEETING_LINK_UNAVAILABLE; }

    for (const key of need) if (!(key in values)) values[key] = '';
    const empty = [...need].filter((key) => values[key] === '');
    return { values, hidden: order(hidden, keys), unavailable, empty: order(empty, keys) };
  }

  private whatsappNumber(lead: RenderLead, input: RenderContextInput): string | null {
    const entry = (lead.phones ?? []).find((row) => /whatsapp/i.test(String(row.type ?? '')));
    if (entry) return entry.normalizedPhone;
    if (input.channel === 'whatsapp' && input.destination?.value) return input.destination.value;
    return null;
  }

  private async loadUser(db: Db, id: string | null | undefined): Promise<{ name: string; email: string } | null> {
    if (!id) return null;
    return db.user.findUnique({ where: { id }, select: { name: true, email: true, salesCrmMember: { select: { displayName: true } } } });
  }

  /** The latest active deal on the lead, else the latest deal. */
  private async latestDeal(db: Db, leadId: string) {
    const select = { value: true, valueNext: true, paymentStatus: true } as const;
    return (await db.deal.findFirst({ where: { leadId, status: 'Active' }, orderBy: { createdAt: 'desc' }, select }))
      ?? db.deal.findFirst({ where: { leadId }, orderBy: { createdAt: 'desc' }, select });
  }

  /** Latest requirement on the lead inside the viewer's requirement scope; nothing (not "hidden") when none is visible. */
  private async visibleRequirementTitle(db: Db, leadId: string, viewer: any): Promise<string | null> {
    const scope = await this.access.buildRequirementWhere(viewer);
    const row = await db.requirement.findFirst({ where: { AND: [{ leadId }, scope] }, orderBy: { createdAt: 'desc' }, select: { title: true } });
    return row?.title ?? null;
  }

  /** Latest note the viewer would see unredacted (same rule as `toNoteView`). */
  private async visibleLatestNote(db: Db, lead: RenderLead, viewer: any): Promise<string | null> {
    const notes = await db.salesCrmLeadNote.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: 'desc' }, take: 20, select: { body: true } });
    const sensitiveOk = this.policy.canViewActivitySensitive(lead, viewer);
    return notes.find((note) => sensitiveOk || !containsSensitiveText(note.body))?.body ?? null;
  }
}

function order(subset: string[], keys: readonly string[]): string[] {
  return keys.filter((key) => subset.includes(key));
}
