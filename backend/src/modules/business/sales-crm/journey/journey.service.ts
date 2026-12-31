import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { CLOSED_FOLLOWUP_STATUSES, SalesAccessService } from '../../../../common/services/sales-access.service';
import { TVAService } from '../../../../common/services/tva.service';
import { CRM_PERSON } from '../common/sales-crm-person';
import { hasAction } from '../common/sales-crm-record-access';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { leadAccessInclude } from '../leads/lead-includes';
import { toActivityView, toFollowupView } from '../leads/lead-response.mapper';
import { RequirementAccessPolicy } from '../requirements/requirement-access.policy';
import { CrmConfigurationService } from '../settings/crm-configuration.service';
import { JourneyListQueryDto } from './journey.dto';
import { ENDED_DEAL_STAGES, ENDED_LEAD_STAGES, Journey, journeyOf, paidSince, PAYMENT_LOG_PREFIX, StuckLimits } from './journey.rules';

// shortcut: rows are built in memory because "stuck" and "days" are computed. The most recently changed 5,000 leads
// (and 5,000 requirements without a visible lead) are read, and the answer says when there were more.
const ROW_LIMIT = 5000;
const LOG_LIMIT = 200;
/** Log entries that only repeat a stage of the journey, when written with it. */
const CREATION_LOG = ['Lead Created', 'Created', 'CREATED', 'Follow-up Added', 'Add Requirement', 'Deal Added'];
const SAME_MOMENT_MS = 5000;

const REQUIREMENT_SELECT = { id: true, code: true, title: true, status: true, createdAt: true, owner: CRM_PERSON, client: { select: { companyName: true } } } as const;
/** No money is read: this page never shows a deal's value. */
const DEAL_SELECT = { id: true, requirementId: true, stage: true, wonAt: true, lostAt: true, paymentStatus: true, createdAt: true } as const;
const LEAD_SELECT = {
  id: true, company: true, leadStage: true, createdAt: true, owner: CRM_PERSON,
  requirements: { select: REQUIREMENT_SELECT }, deals: { select: DEAL_SELECT },
} as const;

type LeadRow = Prisma.LeadGetPayload<{ select: typeof LEAD_SELECT }>;
type RequirementRow = Prisma.RequirementGetPayload<{ select: typeof REQUIREMENT_SELECT }>;
type DealRow = LeadRow['deals'][number];
type Person = { id: string; name: string | null } | null;

export type JourneyKind = 'lead' | 'requirement';
export interface JourneyRow extends Journey {
  kind: JourneyKind;
  id: string;
  leadId: string | null;
  company: string | null;
  title: string | null;
  owner: Person;
  /** The row's lead is outside the person's scope: its lead, follow-up and deal are not shown. */
  partial: boolean;
  /** Only when the person may open the project. */
  project: { id: string; name: string } | null;
}

/** The deal that speaks for a row: a live one before an ended one, then the newest. */
function leadingDeal(deals: DealRow[]): DealRow | null {
  const rank = (deal: DealRow) => (ENDED_DEAL_STAGES.includes(deal.stage) ? 1 : 0);
  return [...deals].sort((a, b) => rank(a) - rank(b) || b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

/**
 * Client journey (Phase 3): one row per requirement, or per lead that has none, from first contact to payment. Read only.
 *
 * A person sees the leads in their Sales CRM scope with everything under them, and the requirements in their requirement
 * scope whose lead they cannot open, without the lead's part. Projects are named only to people who may open them.
 */
@Injectable()
export class JourneyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly access: SalesAccessService,
    private readonly accessPolicy: AccessPolicyService,
    private readonly leadPolicy: LeadAccessPolicy,
    private readonly requirementPolicy: RequirementAccessPolicy,
    private readonly configuration: CrmConfigurationService,
  ) {}

  async list(query: JourneyListQueryDto, user: any) {
    const limits = await this.limits();
    const term = query.search?.toLowerCase();
    const contains = { contains: query.search, mode: 'insensitive' as const };
    const { rows, truncated } = await this.load(user, limits, {
      lead: {
        AND: [
          term ? { OR: [{ company: contains }, { requirements: { some: { title: contains } } }] } : {},
          query.show === 'all' ? {} : { NOT: { leadStage: { in: [...ENDED_LEAD_STAGES] }, deals: { none: {} } } },
        ],
      },
      requirement: term ? { OR: [{ title: contains }, { lead: { company: contains } }, { client: { companyName: contains } }] } : {},
    });
    const matching = rows.filter((row) => (!term || [row.company, row.title].some((text) => text?.toLowerCase().includes(term))) && (!query.stage || row.current === query.stage));
    const shown = matching.filter((row) => (query.show === 'all' ? true : query.show === 'stuck' ? row.stuck : !row.ended));
    const waiting = (row: JourneyRow) => row.stages.find((s) => s.stage === row.current)?.days ?? -1;
    shown.sort((a, b) => Number(b.stuck) - Number(a.stuck) || waiting(b) - waiting(a) || a.id.localeCompare(b.id));
    const from = (query.page - 1) * query.pageSize;
    return { items: shown.slice(from, from + query.pageSize), total: shown.length, page: query.page, pageSize: query.pageSize, stuck: matching.filter((row) => row.stuck).length, limits, showsPayment: this.seesPayments(user), truncated };
  }

  async detail(kind: JourneyKind, id: string, user: any) {
    const { rows } = await this.load(user, await this.limits(), kind === 'lead' ? { lead: { id } } : { lead: { requirements: { some: { id } } }, requirement: { id } });
    const row = rows.find((r) => r.kind === kind && r.id === id);
    if (!row) throw new NotFoundException('Client journey not found');

    const milestones = row.stages.filter((s) => s.enteredAt).map((s) => ({ kind: 'stage' as const, title: s.stage as string, at: s.enteredAt!, note: s.label, by: null as Person }));
    const lead = row.partial || !row.leadId ? null : await this.prisma.lead.findUnique({
      where: { id: row.leadId },
      include: {
        ...leadAccessInclude(user), owner: CRM_PERSON,
        activities: { orderBy: { occurredAt: 'desc' }, take: LOG_LIMIT, include: { createdBy: CRM_PERSON } },
        followups: { where: { status: { notIn: [...CLOSED_FOLLOWUP_STATUSES] } }, orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], take: 1, include: { createdBy: CRM_PERSON } },
      },
    });
    const requirementLog = kind === 'requirement' && this.seesRequirements(user)
      ? await this.prisma.salesCrmRequirementActivity.findMany({ where: { requirementId: id }, orderBy: { occurredAt: 'desc' }, take: LOG_LIMIT, include: { createdBy: CRM_PERSON } })
      : [];
    const log = [...(lead?.activities ?? []).map((a) => toActivityView(a, lead, user, this.leadPolicy) as any), ...requirementLog]
      .filter((a) => !(CREATION_LOG.includes(a.activityType) && milestones.some((m) => Math.abs(m.at.getTime() - a.occurredAt.getTime()) < SAME_MOMENT_MS)))
      .map((a) => ({ kind: 'activity' as const, title: a.activityType as string, at: a.occurredAt as Date, note: (a.comment as string | null) ?? null, by: a.createdBy as Person }));

    const next = lead?.followups[0];
    const view = next ? toFollowupView(next, lead, user, this.leadPolicy, this.tva.now()) as any : null;
    return {
      ...row,
      nextStep: view ? { text: (view.nextAction || view.note || view.type) as string, dueAt: view.dueAt as Date | null, overdue: view.isOverdue as boolean, owner: (lead!.owner ?? next!.createdBy) as Person } : null,
      timeline: [...milestones, ...log].sort((a, b) => b.at.getTime() - a.at.getTime()),
      /** The log is longer than what is shown. */
      truncated: (lead?.activities.length ?? 0) === LOG_LIMIT || requirementLog.length === LOG_LIMIT,
    };
  }

  private async limits(): Promise<StuckLimits> {
    return (await this.configuration.get()).editable.journey_stuck_days as StuckLimits;
  }

  /** The actions that open a requirement's own page. */
  private seesRequirements(user: any): boolean {
    return ['requirements.manage', 'sourcing.work', 'delivery.work'].some((action) => hasAction(user, action));
  }

  /** Whether a deal was paid: for people who work on deals or may see their amounts. Pre-Sales does neither. */
  private seesPayments(user: any): boolean {
    return hasAction(user, 'deals.work') || hasAction(user, 'deals.amount.view');
  }

  private async load(user: any, limits: StuckLimits, filter: { lead: Prisma.LeadWhereInput; requirement?: Prisma.RequirementWhereInput }) {
    const scope: Prisma.LeadWhereInput = await this.access.buildLeadWhereForUser({}, user);
    const [leads, alone] = await Promise.all([
      this.prisma.lead.findMany({ where: { AND: [scope, filter.lead] }, select: LEAD_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: ROW_LIMIT + 1 }),
      filter.requirement && this.seesRequirements(user)
        ? this.prisma.requirement.findMany({
            // No lead at all, or a live lead this person cannot open. An archived lead takes its requirements with it.
            where: { AND: [await this.requirementPolicy.viewWhere(user), filter.requirement, { OR: [{ leadId: null }, { lead: { deletedAt: null, NOT: scope } }] }] },
            select: { ...REQUIREMENT_SELECT, leadId: true, lead: { select: { company: true } } }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: ROW_LIMIT + 1,
          })
        : [],
    ]);
    const truncated = leads.length > ROW_LIMIT || alone.length > ROW_LIMIT;
    leads.splice(ROW_LIMIT); alone.splice(ROW_LIMIT);

    const leadIds = leads.map((l) => l.id);
    const dealIds = leads.flatMap((l) => l.deals.map((d) => d.id));
    // The payment log does not name the deal, so its date is known only for a lead with one deal.
    const paidLeadIds = leads.filter((l) => l.deals.length === 1 && l.deals[0].paymentStatus === 'Paid').map((l) => l.id);
    const [firstFollowUps, projects, openProjects, payments] = await Promise.all([
      this.prisma.followUp.groupBy({ by: ['leadId'], where: { leadId: { in: leadIds } }, _min: { createdAt: true } }),
      this.prisma.project.findMany({ where: { dealId: { in: dealIds } }, select: { id: true, name: true, dealId: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
      this.accessPolicy.projectWhereForUser(user).then((where) => this.prisma.project.findMany({ where: { AND: [where, { dealId: { in: dealIds } }] }, select: { id: true } })),
      this.prisma.leadActivity.findMany({ where: { leadId: { in: paidLeadIds }, message: { startsWith: PAYMENT_LOG_PREFIX } }, select: { leadId: true, occurredAt: true, message: true } }),
    ]);
    const followUpAt = new Map(firstFollowUps.map((f) => [f.leadId, f._min.createdAt]));
    const projectOf = new Map<string, (typeof projects)[number]>();
    for (const project of projects) if (!projectOf.has(project.dealId!)) projectOf.set(project.dealId!, project);
    const mayOpen = new Set(openProjects.map((p) => p.id));
    const paymentsOf = new Map<string, typeof payments>();
    for (const entry of payments) paymentsOf.set(entry.leadId, [...(paymentsOf.get(entry.leadId) ?? []), entry]);

    const now = this.tva.now();
    const showsPayment = this.seesPayments(user);
    const leadRow = (lead: LeadRow, requirement: RequirementRow | null, deals: DealRow[]): JourneyRow => {
      const deal = leadingDeal(deals);
      const project = deal ? projectOf.get(deal.id) : undefined;
      return {
        kind: requirement ? 'requirement' : 'lead', id: requirement?.id ?? lead.id, leadId: lead.id, company: lead.company, title: requirement?.title ?? null,
        owner: lead.owner, partial: false, project: project && mayOpen.has(project.id) ? { id: project.id, name: project.name } : null,
        ...journeyOf({ lead, firstFollowUpAt: followUpAt.get(lead.id) ?? null, requirement, deal, projectAt: project?.createdAt ?? null, paidAt: paidSince(paymentsOf.get(lead.id) ?? []), showsPayment }, limits, now),
      };
    };
    const rows = leads.flatMap((lead) => {
      const [only, second] = lead.requirements;
      // With at most one requirement every deal of the lead belongs to the one row.
      if (!second) return [leadRow(lead, only ?? null, lead.deals)];
      const loose = lead.deals.filter((d) => !d.requirementId);
      return [...lead.requirements.map((r) => leadRow(lead, r, lead.deals.filter((d) => d.requirementId === r.id))), ...(loose.length ? [leadRow(lead, null, loose)] : [])];
    });
    for (const requirement of alone) {
      rows.push({
        kind: 'requirement', id: requirement.id, leadId: requirement.leadId, company: requirement.client?.companyName ?? requirement.lead?.company ?? null, title: requirement.title,
        owner: requirement.owner, partial: requirement.leadId !== null, project: null,
        ...journeyOf({ lead: null, firstFollowUpAt: null, requirement, deal: null, projectAt: null, paidAt: null, showsPayment }, limits, now),
      });
    }
    return { rows, truncated };
  }
}
