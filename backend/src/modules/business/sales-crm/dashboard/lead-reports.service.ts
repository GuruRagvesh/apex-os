import { createHmac, randomBytes } from 'crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService, narrowToReporting, peerTeamUserIds } from '../../../../common/services/sales-access.service';
import { TVAService } from '../../../../common/services/tva.service';
import { CRM_ACTIVE_MEMBER_WHERE, SALES_CRM_ERROR } from '../access/sales-crm-access.constants';
import { AnalyticsService } from '../analytics/analytics.service';
import { LEAD_CREATED_ACTIVITY_TYPES } from '../analytics/analytics.constants';
import { analyticsTimezone } from '../analytics/analytics-time';
import { crmDisplayName } from '../common/sales-crm-person';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { DateFilterError } from './crm-date-presets';
import { normalizeLabel } from './dashboard-overview';
import { STAGE_CHANGE_TYPES, isGenuineTransition, isManualActivity } from './team-dashboard-rules';
import {
  DUPLICATE_FIELD_LABELS, DuplicateCandidateLead, DuplicateField, NOT_RECORDED, OwnerChange, REPORT_DATE_PRESETS, REPORT_DATE_PRESET_LABELS,
  ACTIVITY_KINDS, ACTIVITY_KIND_LABELS, ACTIVITY_LOG_KINDS, ActivityKind, ReportPeriod, UNASSIGNED, comparePoc, configuredStagesWith, duplicateGroups, emailKey, isContacted,
  isDoneFollowup, missingDataFields, ownerAt, parseOwnerChangeMessage, periodWhere, phoneKey, pocName, leadNameKey, DEFAULT_DUPLICATE_FIELD, REPORT_ACTIVITY_TYPES, OTHER_ACTIVITY_TYPES, activitySelection, stageReasonType,
  resolveReportPeriod, sourceGroups, sourceMatcher, typeMatcher, textKey, stageAt, stageCounts, stageRange,
  activityName, formatDuration, isFirstContactEntry,
} from './lead-reports-rules';
import { linkedinKey } from '../leads/lead-identity';
import { LeadReportFiltersDto } from './dto/lead-reports.dto';

/** One message for every refused report or filter, so a refusal never says whether a person or record exists. */
const REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This view is not part of your Sales CRM access' };
const FILTER_REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This filter is outside your Sales CRM access' };

export const LEAD_REPORT_SLUGS = ['follow-up-analysis', 'leads-no-contact', 'stage-changes', 'duplicates', 'leads-no-information', 'sources', 'first-contact', 'leads-no-task', 'activity', 'new-leads'] as const;
export type LeadReportSlug = (typeof LEAD_REPORT_SLUGS)[number];
export const isLeadReportSlug = (value: string): value is LeadReportSlug => (LEAD_REPORT_SLUGS as readonly string[]).includes(value);

/** Rows per page: every list and popup is cut on the server after scope and filters are applied. */
export const LEAD_REPORT_PAGE = 100;
/** The key of "no owner / owner not recorded" in person filters and rows. */
export const NONE = 'none';

/** Opaque duplicate-group ids: a group id never carries the matched email or phone (HMAC with a per-process secret). */
const GROUP_SECRET = randomBytes(32);
export const duplicateGroupId = (field: DuplicateField, key: string) => createHmac('sha256', GROUP_SECRET).update(`${field}\u0000${key}`).digest('hex').slice(0, 32);

interface Person { id: string; name: string }

export interface LeadReportContext {
  user: any;
  actions: string[];
  people: Person[];
  peopleIds: Set<string>;
  scopeLevel: string;
  /** The caller's lead scope (active leads, no former-owner grants). Applied in the database before anything is counted. */
  leadScope: Prisma.LeadWhereInput;
  created: ReportPeriod;
  activity: ReportPeriod;
  filters: LeadReportFiltersDto;
  /** The people whose work this caller's reports may credit (`workInView`); null or absent: everyone (the team Dashboard's own panels). */
  workBy?: ReadonlySet<string> | null;
}

const nameOf = (row: { id: string; name: string; salesCrmMember?: { displayName: string | null } | null }) => crmDisplayName(row as any) ?? row.name;
const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);
const page = <T>(rows: T[], offset: number) => ({ total: rows.length, offset, pageSize: LEAD_REPORT_PAGE, records: rows.slice(offset, offset + LEAD_REPORT_PAGE) });

/**
 * Whose work a report may show (owner, 23 Dec 2026: each person sees only the people they are allowed to see). A lead in a person's
 * scope can carry work by a senior, by another department's Manager or by a former owner. That work is left out of the per-person
 * reports, for a Manager as for everyone below: only people in view, the person themselves and `formerJuniors` (people who worked under
 * this scope and have since left the CRM, so their history stays) are credited. null, for an Admin or Super Admin: everyone is.
 */
export function workInView(user: any, scopeLevel: string, peopleIds: ReadonlySet<string>, formerJuniors: readonly string[] = []): ReadonlySet<string> | null {
  if (scopeLevel !== 'OWN' && ['SUPER_ADMIN', 'ADMIN'].includes(user?.role?.name)) return null;
  return new Set([...peopleIds, ...formerJuniors, user.id]);
}

/** Work with nobody recorded names no one, so it always counts. */
const mayCredit = (ctx: Pick<LeadReportContext, 'workBy'>, personId: string | null | undefined) => !ctx.workBy || !personId || personId === NONE || ctx.workBy.has(personId);

/**
 * The six lead reports of Analytics and Reports (2026-12-08). Read-only except the Duplicate Leads actions (merge and delete, which
 * are Admin / Super Admin only and live in `LeadMergeService` / `LeadsService.remove`).
 *
 * Authority, on every call: the guard (CRM membership, `crm.workspace.open`), then `dashboard.reports.view` (everyone with Sales CRM
 * access, owner 23 Dec 2026). What each person sees comes from their scope: a person with nobody under them sees only their own leads
 * and work (see `workInView` for work other people did on those leads). Person filters must belong to the caller's evaluated scope. Every
 * figure and every popup is computed from rows read inside the caller's lead scope, with the same predicate, so a popup total always
 * equals the count that was clicked. No contact value leaves the server except a duplicate's matching value the caller may already
 * see on that lead.
 */
@Injectable()
export class LeadReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly analytics: AnalyticsService,
    private readonly tva: TVAService,
    private readonly policy: LeadAccessPolicy,
  ) {}

  // ── context and options ───────────────────────────────────────────────────

  assertEntitled(user: any): string[] {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    for (const action of ['crm.workspace.open', 'dashboard.reports.view']) {
      if (!actions.includes(action)) throw new ForbiddenException(REFUSED);
    }
    return actions;
  }

  async context(filters: LeadReportFiltersDto, user: any, now = new Date()): Promise<LeadReportContext> {
    const actions = this.assertEntitled(user);
    const timezone = analyticsTimezone(user);
    const fy = this.tva.financialYearStartMonth();
    let created: ReportPeriod;
    let activity: ReportPeriod;
    try {
      created = resolveReportPeriod(filters.created, timezone, fy, now);
      activity = resolveReportPeriod(filters.activity, timezone, fy, now);
    } catch (error) {
      if (error instanceof DateFilterError) throw new BadRequestException(error.message);
      throw error;
    }
    const scope = await this.analytics.scopePeople(user);
    const people = scope.people.map(({ id, name }) => ({ id, name }));
    const peopleIds = new Set(people.map((person) => person.id));
    // A person outside the evaluated scope (a tampered request) is refused, never answered with someone else's data.
    for (const id of [...(filters.personIds ?? []), ...(filters.ownerIds ?? [])]) {
      if (id !== NONE && !peopleIds.has(id)) throw new ForbiddenException(FILTER_REFUSED);
    }
    const leadScope = (narrowToReporting(await this.access.buildLeadWhereForUser({}, user, { includeGrants: false }), user, await peerTeamUserIds(this.prisma, user))) as Prisma.LeadWhereInput;
    return { user, actions, people, peopleIds, scopeLevel: scope.level, leadScope, created, activity, filters, workBy: workInView(user, scope.level, peopleIds, await this.formerJuniors(user, scope.level)) };
  }

  /** People below the caller in the departments of their scope who no longer use the CRM. They are not filter choices, but their past work still counts. */
  private async formerJuniors(user: any, scopeLevel: string): Promise<string[]> {
    const level = user?.role?.level;
    const departmentIds: string[] = user?.salesCrmEntitlement?.scope?.departmentIds ?? [];
    if (scopeLevel !== 'DEPARTMENT' || typeof level !== 'number' || !departmentIds.length) return [];
    const rows = await this.prisma.user.findMany({
      where: { departmentId: { in: departmentIds }, role: { level: { gt: level } }, NOT: { isActive: true, ...CRM_ACTIVE_MEMBER_WHERE } },
      select: { id: true },
    });
    const peers = new Set(await peerTeamUserIds(this.prisma, user));
    return rows.map((row) => row.id).filter((id) => !peers.has(id));
  }

  /** The filter choices, computed on the server inside the caller's scope. */
  async options(user: any) {
    const actions = this.assertEntitled(user);
    const scope = await this.analytics.scopePeople(user);
    const leadScope = (narrowToReporting(await this.access.buildLeadWhereForUser({}, user, { includeGrants: false }), user, await peerTeamUserIds(this.prisma, user))) as Prisma.LeadWhereInput;
    const [stageRows, sourceRows, activityRows, followupRows] = await Promise.all([
      this.prisma.lead.groupBy({ by: ['leadStage'], where: leadScope }),
      this.prisma.lead.groupBy({ by: ['leadSource'], where: leadScope }),
      this.prisma.leadActivity.groupBy({ by: ['activityType'], where: { lead: leadScope } }),
      this.prisma.followUp.groupBy({ by: ['type'], where: { lead: leadScope } }),
    ]);
    const saved = [...activityRows.map((row) => row.activityType).filter((type) => isManualActivity(type)), ...followupRows.map((row) => row.type)];
    const sources = new Map<string, string>();
    for (const row of sourceRows) for (const group of sourceGroups(row.leadSource)) if (!sources.has(group.key)) sources.set(group.key, group.label);
    const collate = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
    return {
      scopeLevel: scope.level,
      people: scope.people.map(({ id, name }) => ({ id, name })).sort((a, b) => collate(a.name, b.name) || a.id.localeCompare(b.id)),
      stages: configuredStagesWith(stageRows.map((row) => row.leadStage)),
      sources: [...sources.values()].sort(collate),
      activityTypes: [...REPORT_ACTIVITY_TYPES],
      otherActivityTypes: OTHER_ACTIVITY_TYPES.filter((type) => saved.some(typeMatcher([type]))),
      datePresets: REPORT_DATE_PRESETS.map((key) => ({ key, label: REPORT_DATE_PRESET_LABELS[key] })),
      capabilities: {
        merge: this.policy.isAdmin(user),
        delete: this.policy.isAdmin(user),
        export: actions.includes('dashboard.export'),
      },
      email: { available: false },
    };
  }

  // ── shared readers ────────────────────────────────────────────────────────

  async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== NONE))];
    if (!unique.length) return new Map();
    const rows = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } } });
    return new Map(rows.map((row) => [row.id, nameOf(row)]));
  }

  private personName(ctx: LeadReportContext, names: Map<string, string>, key: string, missing = NOT_RECORDED): string {
    if (key === NONE) return missing;
    return ctx.people.find((person) => person.id === key)?.name ?? names.get(key) ?? 'Former member';
  }

  /** `ownerId IN (...)`, with `none` meaning no owner. */
  private ownerWhere(ids: readonly string[] | undefined): Prisma.LeadWhereInput {
    if (!ids?.length) return {};
    const real = ids.filter((id) => id !== NONE);
    const or: Prisma.LeadWhereInput[] = [];
    if (real.length) or.push({ ownerId: { in: real } });
    if (ids.includes(NONE)) or.push({ ownerId: null });
    return { OR: or };
  }

  private cohortWhere(ctx: LeadReportContext, opts: { owner?: boolean; stage?: boolean; leadName?: boolean } = {}): Prisma.LeadWhereInput {
    const f = ctx.filters;
    return {
      AND: [
        ctx.leadScope,
        periodWhere(ctx.created, 'createdAt') as Prisma.LeadWhereInput,
        opts.owner ? this.ownerWhere(f.ownerIds) : {},
        opts.stage && f.stages?.length ? { leadStage: { in: f.stages } } : {},
        opts.leadName && f.leadName?.trim() ? { poc: { contains: f.leadName.trim(), mode: 'insensitive' as const } } : {},
      ],
    };
  }

  /** Lead rows for popups: POC, Lead Owner, Current Stage, Source, Created On, in the requested order. */
  async leadRecords(leadIds: readonly string[], offset: number, order: 'poc-asc' | 'poc-desc' | 'created-desc' = 'poc-asc') {
    if (!leadIds.length) return page([], offset);
    const rows = await this.prisma.lead.findMany({ where: { id: { in: [...leadIds] } }, select: { id: true, poc: true, ownerId: true, leadStage: true, leadSource: true, createdAt: true } });
    const sorted = order === 'created-desc'
      ? rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      : rows.sort(comparePoc(order === 'poc-desc' ? 'desc' : 'asc'));
    const cut = page(sorted, offset);
    const names = await this.names(cut.records.map((row) => row.ownerId));
    return {
      ...cut,
      total: leadIds.length,
      records: cut.records.map((row) => ({
        leadId: row.id, lead: pocName(row.poc), owner: row.ownerId ? names.get(row.ownerId) ?? 'Former member' : UNASSIGNED,
        stage: row.leadStage, source: sourceGroups(row.leadSource).map((group) => group.label).join(', '), createdAt: iso(row.createdAt),
      })),
    };
  }

  /** The type selection resolved to the raw stored labels it covers (types are compared on their normalised label). */
  private typeFilter(ctx: LeadReportContext) {
    return typeMatcher(ctx.filters.activityTypes);
  }

  // ── 1. Lead Follow-up Analysis by User ───────────────────────────────────

  /**
   * Person = the lead's creator (the earliest creation activity when the creator column is empty, as on the Dashboard). Lead-based
   * figures count distinct lead ids of the creator's cohort (created in the Leads Created period, current stage in the selection).
   * Activities: manually recorded activities on those leads in the Activity period (types in the selection), each record once.
   * Not Contacted: cohort leads with no qualifying follow-up marked Done in the Activity period. Email figures: unavailable (no
   * confirmed sends exist; see `email`).
   */
  async followUpAnalysisData(ctx: LeadReportContext) {
    const leads = await this.prisma.lead.findMany({ where: this.cohortWhere(ctx, { stage: true }), select: { id: true, createdById: true } });
    const missing = leads.filter((lead) => !lead.createdById).map((lead) => lead.id);
    const fallback = new Map<string, string>();
    if (missing.length) {
      const found = await this.prisma.leadActivity.findMany({ where: { leadId: { in: missing }, activityType: { in: [...LEAD_CREATED_ACTIVITY_TYPES] }, createdById: { not: null } }, select: { leadId: true, createdById: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });
      for (const row of found) if (!fallback.has(row.leadId) && row.createdById) fallback.set(row.leadId, row.createdById);
    }
    const selected = new Set(ctx.filters.personIds ?? []);
    const creatorOf = new Map<string, string>();
    for (const lead of leads) {
      const creator = lead.createdById ?? fallback.get(lead.id) ?? NONE;
      if (selected.size && !selected.has(creator)) continue;
      if (!mayCredit(ctx, creator)) continue;
      creatorOf.set(lead.id, creator);
    }
    const ids = [...creatorOf.keys()];
    const matches = this.typeFilter(ctx);
    const [activityRows, doneRows] = ids.length ? await Promise.all([
      this.prisma.leadActivity.findMany({
        where: { leadId: { in: ids }, ...(periodWhere(ctx.activity, 'occurredAt') as Prisma.LeadActivityWhereInput) },
        select: { id: true, leadId: true, activityType: true, occurredAt: true, createdById: true },
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
      }),
      this.prisma.followUp.findMany({ where: { leadId: { in: ids }, status: { equals: 'Completed', mode: 'insensitive' } }, select: { leadId: true, type: true, status: true, completedAt: true } }),
    ]) : [[], []];
    const activities = activityRows.filter((row) => isManualActivity(row.activityType) && matches(row.activityType) && mayCredit(ctx, row.createdById));
    const doneByLead = new Map<string, typeof doneRows>();
    for (const row of doneRows) doneByLead.set(row.leadId, [...(doneByLead.get(row.leadId) ?? []), row]);
    const contacted = new Set(ids.filter((id) => isContacted(doneByLead.get(id) ?? [], matches, ctx.activity)));
    return { creatorOf, activities, contacted };
  }

  async followUpAnalysis(ctx: LeadReportContext) {
    const { creatorOf, activities, contacted } = await this.followUpAnalysisData(ctx);
    const rows = new Map<string, { total: Set<string>; withActivity: Set<string>; activities: number; notContacted: Set<string> }>();
    const row = (key: string) => {
      let entry = rows.get(key);
      if (!entry) rows.set(key, (entry = { total: new Set(), withActivity: new Set(), activities: 0, notContacted: new Set() }));
      return entry;
    };
    const selected = ctx.filters.personIds ?? [];
    for (const person of selected.length ? selected : ctx.people.map((p) => p.id)) if (person !== NONE) row(person);
    for (const [leadId, creator] of creatorOf) {
      const entry = row(creator);
      entry.total.add(leadId);
      if (!contacted.has(leadId)) entry.notContacted.add(leadId);
    }
    for (const activity of activities) {
      const entry = row(creatorOf.get(activity.leadId)!);
      entry.activities++;
      entry.withActivity.add(activity.leadId);
    }
    const names = await this.names([...rows.keys()]);
    const out = [...rows].map(([key, value]) => ({
      personId: key, name: this.personName(ctx, names, key),
      totalLeads: value.total.size, leadsWithActivity: value.withActivity.size, activities: value.activities,
      leadsContactedByEmail: null, emails: null, notContacted: value.notContacted.size,
    })).sort((a, b) => Number(a.personId === NONE) - Number(b.personId === NONE) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.personId.localeCompare(b.personId));
    return {
      rows: out,
      totals: { totalLeads: creatorOf.size, leadsWithActivity: new Set(activities.map((row) => row.leadId)).size, activities: activities.length, leadsContactedByEmail: null, emails: null, notContacted: [...creatorOf.keys()].filter((id) => !contacted.has(id)).length },
      email: { available: false, message: 'Email sends are not confirmed by the current email integration' },
    };
  }

  // ── 2. Leads with No Contact ──────────────────────────────────────────────

  /** Cohort (created period, owner, current stage) split by the all-time completed-follow-up rule. */
  async noContactData(ctx: LeadReportContext) {
    const leads = await this.prisma.lead.findMany({ where: this.cohortWhere(ctx, { owner: true, stage: true }), select: { id: true, poc: true, leadStage: true, leadSource: true, ownerId: true, createdAt: true } });
    const ids = leads.map((lead) => lead.id);
    const done = ids.length ? await this.prisma.followUp.findMany({ where: { leadId: { in: ids }, status: { equals: 'Completed', mode: 'insensitive' } }, select: { leadId: true, type: true, status: true, completedAt: true } }) : [];
    const matches = this.typeFilter(ctx);
    const contacted = new Set(done.filter((row) => isDoneFollowup(row.status) && matches(row.type)).map((row) => row.leadId));
    return { leads, contacted };
  }

  async noContact(ctx: LeadReportContext, offset: number) {
    const { leads, contacted } = await this.noContactData(ctx);
    const status = ctx.filters.status ?? 'not-contacted';
    const visible = leads.filter((lead) => status === 'all' || (status === 'contacted') === contacted.has(lead.id)).sort(comparePoc(ctx.filters.sort ?? 'asc'));
    const cut = page(visible, offset);
    const pageIds = cut.records.map((lead) => lead.id);
    const history = pageIds.length ? await this.prisma.leadActivity.findMany({ where: { leadId: { in: pageIds } }, select: { leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true } }) : [];
    const lastStage = new Map<string, Date>();
    const lastActivity = new Map<string, Date>();
    for (const row of history) {
      if ((STAGE_CHANGE_TYPES as readonly string[]).includes(row.activityType) && isGenuineTransition(row.previousStage, row.newStage)) {
        if (!lastStage.has(row.leadId) || row.occurredAt > lastStage.get(row.leadId)!) lastStage.set(row.leadId, row.occurredAt);
      }
      // Last activity = the newest activity of any kind, stage changes too, as on the Leads page (owner 2026-12-09).
      if (!lastActivity.has(row.leadId) || row.occurredAt > lastActivity.get(row.leadId)!) lastActivity.set(row.leadId, row.occurredAt);
    }
    return {
      counts: { notContacted: leads.length - contacted.size, contacted: contacted.size, all: leads.length },
      status,
      ...cut,
      records: cut.records.map((lead) => ({
        leadId: lead.id, lead: pocName(lead.poc), status: contacted.has(lead.id) ? 'Contacted' : 'Not Contacted', stage: lead.leadStage,
        lastStageChangeAt: iso(lastStage.get(lead.id)), lastActivityAt: iso(lastActivity.get(lead.id) ?? lead.createdAt), // no activity: its creation
        source: sourceGroups(lead.leadSource).map((group) => group.label).join(', '),
      })),
    };
  }

  // ── 3. Lead Stage Change Report ───────────────────────────────────────────

  /**
   * Genuine transitions (both stages recorded and different; repeats count separately) on leads of the cohort (created period,
   * CURRENT stage in the selection), all time. Each carries the owner at the moment of the change, from the owner-change trail
   * (`ownerAt`); a trail that names an unresolvable person makes it "Not recorded". The Lead Owner filter selects those owners.
   */
  /** Each lead's owner-change trail (history rows and "Owner changed" activities, one entry per change). */
  private async ownerTrails(ids: string[]) {
    const [ownerActivities, history] = await Promise.all([
      this.prisma.leadActivity.findMany({ where: { leadId: { in: ids }, activityType: 'Owner Changed' }, select: { leadId: true, message: true, occurredAt: true } }),
      this.prisma.salesCrmLeadOwnershipHistory.findMany({ where: { leadId: { in: ids } }, select: { leadId: true, previousOwnerId: true, legacyPreviousOwnerId: true, newOwnerId: true, changedAt: true } }),
    ]);
    const parsed = ownerActivities.map((row) => ({ row, ids: parseOwnerChangeMessage(row.message) }));
    const mentioned = [...new Set(parsed.flatMap(({ ids }) => (ids ? [ids.from, ids.to] : [])).filter((id) => id !== 'unassigned'))];
    const known = new Set(mentioned.length ? (await this.prisma.user.findMany({ where: { id: { in: mentioned } }, select: { id: true } })).map((user) => user.id) : []);
    const resolve = (id: string) => (id === 'unassigned' ? null : known.has(id) ? id : undefined);
    const trail = new Map<string, OwnerChange[]>();
    const seen = new Set<string>();
    const add = (leadId: string, change: OwnerChange) => {
      // The recorder writes a history row and an activity for the same change: keep one.
      const key = `${leadId}|${change.at.getTime()}|${change.toId ?? '?'}`;
      if (seen.has(key)) return;
      seen.add(key);
      trail.set(leadId, [...(trail.get(leadId) ?? []), change]);
    };
    for (const row of history) add(row.leadId, { at: row.changedAt, fromId: row.previousOwnerId ?? (row.legacyPreviousOwnerId ? undefined : null), toId: row.newOwnerId ?? undefined });
    for (const { row, ids: change } of parsed) {
      // An owner-change entry whose message cannot be read leaves that moment unknown.
      add(row.leadId, change ? { at: row.occurredAt, fromId: resolve(change.from), toId: resolve(change.to) } : { at: row.occurredAt, fromId: undefined, toId: undefined });
    }
    return trail;
  }

  /**
   * Lead Stage Change Report (owner 2026-12-09). Inside the caller's scope and the Source filter:
   *   - Date Range: the period looked at. A lead's stage is its stage at the end of the period (now for an open period); the Stage
   *     From → To filter keeps the leads whose stage then lies in the range. Stage changes are the genuine stage changes made in the period.
   *   - Lead Owner: the owner at the moment of each change (the owner-change trail); a Created lead counts for its current owner.
   *   - Created (owner 2026-12-09): a lead's creation is its first stage change, into Created. The creations inside the Date Range (and
   *     the Lead Created period) are listed with the stage changes, so Total Stage Change always includes them. Created counts every entry
   *     into Created (creations and moves back); the Stages chips show the other stages, so Created + chips = Total Stage Change.
   *   - Lead: every saved lead with an entry, LinkedIn leads too (owner 2026-12-19); repeats are stopped when a lead is added.
   */
  async stageChangeData(ctx: LeadReportContext, now = new Date()) {
    type Transition = { id: string; leadId: string; previousStage: string; newStage: string; occurredAt: Date; createdById: string | null; ownerKey: string; creation: boolean };
    const f = ctx.filters;
    const sources = sourceMatcher(f.sources);
    const all = (await this.prisma.lead.findMany({ where: ctx.leadScope, select: { id: true, ownerId: true, leadStage: true, leadSource: true, createdAt: true, createdById: true } }))
      .filter((lead) => sources.matches(lead.leadSource));
    const ids = all.map((lead) => lead.id);
    if (!ids.length) return { transitions: [] as Transition[] };
    const [rows, trail] = await Promise.all([
      this.prisma.leadActivity.findMany({ where: { leadId: { in: ids }, activityType: { in: [...STAGE_CHANGE_TYPES] } }, select: { id: true, leadId: true, previousStage: true, newStage: true, occurredAt: true, createdById: true } }),
      this.ownerTrails(ids),
    ]);
    const genuine = rows.filter((row) => isGenuineTransition(row.previousStage, row.newStage))
      .map((row) => ({ ...row, previousStage: row.previousStage!.trim(), newStage: row.newStage!.trim() }));
    const moves = new Map<string, typeof genuine>();
    for (const row of genuine) moves.set(row.leadId, [...(moves.get(row.leadId) ?? []), row]);
    const period = ctx.activity;
    const end = period.bounded ? period.toExclusive! : now;
    const range = stageRange(f.stageFrom, f.stageTo);
    const kept = all.filter((lead) => !range || range.has(stageAt(moves.get(lead.id) ?? [], end, lead.leadStage)));
    const keptIds = new Set(kept.map((lead) => lead.id));
    const owners = new Set(f.ownerIds ?? []);
    const inPeriod = (at: Date) => !period.bounded || (at >= period.fromInstant! && at < period.toExclusive!);
    const currentOwner = new Map(kept.map((lead) => [lead.id, lead.ownerId]));
    // Owner 2026-12-10: every lead has an owner, so a change whose past owner cannot be identified (an imported trail naming an unknown
    // person) is credited to the lead's current owner instead of "Not recorded".
    const ownerKeyAt = (leadId: string, at: Date) => {
      const owner = ownerAt(trail.get(leadId) ?? [], at, currentOwner.get(leadId) ?? null);
      return (owner.known && owner.ownerId) || currentOwner.get(leadId) || NONE;
    };
    const createdPeriod = ctx.created;
    const inCreated = (at: Date) => !createdPeriod.bounded || (at >= createdPeriod.fromInstant! && at < createdPeriod.toExclusive!);
    const creations: Transition[] = kept
      .filter((lead) => inPeriod(lead.createdAt) && inCreated(lead.createdAt))
      .map((lead) => ({ id: `created:${lead.id}`, leadId: lead.id, previousStage: '', newStage: 'Created', occurredAt: lead.createdAt, createdById: lead.createdById, ownerKey: ownerKeyAt(lead.id, lead.createdAt), creation: true }));
    const changes: Transition[] = genuine
      // A move back into Created counts with the creations (owner 2026-12-09), so the Lead Created period applies to it too.
      .filter((row) => keptIds.has(row.leadId) && inPeriod(row.occurredAt) && (row.newStage !== 'Created' || inCreated(row.occurredAt)))
      .map((row) => ({ id: row.id, leadId: row.leadId, previousStage: row.previousStage, newStage: row.newStage, occurredAt: row.occurredAt, createdById: row.createdById, ownerKey: ownerKeyAt(row.leadId, row.occurredAt), creation: false }));
    const transitions = [...creations, ...changes]
      .filter((row) => (!owners.size || owners.has(row.ownerKey)) && mayCredit(ctx, row.ownerKey))
      .sort((x, y) => y.occurredAt.getTime() - x.occurredAt.getTime() || (x.id < y.id ? -1 : 1));
    return { transitions };
  }

  async stageChanges(ctx: LeadReportContext) {
    const { transitions } = await this.stageChangeData(ctx);
    const groups = new Map<string, { changes: number; leads: Set<string>; created: number; stages: Map<string, number> }>();
    const group = (key: string) => {
      let entry = groups.get(key);
      if (!entry) groups.set(key, (entry = { changes: 0, leads: new Set(), created: 0, stages: new Map() }));
      return entry;
    };
    const selected = ctx.filters.ownerIds ?? [];
    for (const id of selected.length ? selected.filter((owner) => owner !== NONE) : ctx.people.map((person) => person.id)) group(id);
    const totalStages = new Map<string, number>();
    for (const row of transitions) {
      const entry = group(row.ownerKey);
      entry.changes++;
      entry.leads.add(row.leadId);
      // Created = every entry into Created in the period: creations and moves back (owner 2026-12-09). It has its own column, so the
      // Stages chips leave it out: Created + the chips = Total Stage Change.
      if (row.newStage === 'Created') { entry.created++; continue; }
      entry.stages.set(row.newStage, (entry.stages.get(row.newStage) ?? 0) + 1);
      totalStages.set(row.newStage, (totalStages.get(row.newStage) ?? 0) + 1);
    }
    const names = await this.names([...groups.keys()]);
    const direction = ctx.filters.sort === 'asc' ? 1 : -1;
    const rows = [...groups].map(([key, value]) => ({ key, label: this.personName(ctx, names, key, UNASSIGNED), leads: value.leads.size, changes: value.changes, created: value.created, stages: stageCounts(value.stages) }))
      .sort((x, y) => (x.changes - y.changes) * direction || x.label.localeCompare(y.label, 'en', { sensitivity: 'base' }) || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
    return {
      rows,
      totals: { leads: new Set(transitions.map((row) => row.leadId)).size, changes: transitions.length, created: transitions.filter((row) => row.newStage === 'Created').length, stages: stageCounts(totalStages) },
    };
  }

  // ── 4. Duplicate Leads Report ─────────────────────────────────────────────

  /** Every active lead in scope with the values the selected field compares (never returned as such). */
  async duplicateLeads(ctx: LeadReportContext) {
    const rows = await this.prisma.lead.findMany({
      where: ctx.leadScope,
      select: {
        id: true, company: true, poc: true, email: true, linkedin: true, phone: true, alternatePhone: true, ownerId: true, leadStage: true, createdAt: true,
        phones: { select: { normalizedPhone: true } },
        accessGrants: { select: { userId: true, revokedAt: true } },
      },
    });
    return rows.map((row) => ({ ...row, indexedPhones: row.phones.map((phone) => phone.normalizedPhone) }));
  }

  /** The raw value of a lead that produced `key` for the field (what the lead itself shows), or null. */
  private matchingValue(lead: DuplicateCandidateLead, field: DuplicateField, key: string): string | null {
    if (field === 'poc') return leadNameKey(lead.poc, lead.company) === key ? `${lead.poc?.trim()} · ${lead.company?.trim()}` : null;
    if (field === 'email') return emailKey(lead.email) === key ? lead.email?.trim() ?? null : null;
    if (field === 'linkedin') return linkedinKey(lead.linkedin) === key ? lead.linkedin?.trim() ?? null : null;
    for (const value of [lead.phone, lead.alternatePhone]) if (value && phoneKey(value) === key) return value.trim();
    return lead.indexedPhones.find((value) => phoneKey(value) === key) ?? null;
  }

  private isContactField(field: DuplicateField) {
    return field !== 'poc';
  }

  async duplicates(ctx: LeadReportContext, offset: number) {
    const field = ctx.filters.field ?? DEFAULT_DUPLICATE_FIELD;
    const leads = await this.duplicateLeads(ctx);
    const byId = new Map(leads.map((lead) => [lead.id, lead]));
    const groups = duplicateGroups(leads, field);
    const cut = page(groups, offset);
    return {
      field, fieldLabel: DUPLICATE_FIELD_LABELS[field],
      totals: { groups: groups.length, leads: new Set(groups.flatMap((g) => g.leadIds)).size },
      ...cut,
      records: cut.records.map((group) => {
        const members = group.leadIds.map((id) => byId.get(id)!);
        const viewable = this.isContactField(field) ? members.find((lead) => this.policy.canViewContact(lead, ctx.user)) : members[0];
        const value = viewable ? this.matchingValue(viewable, field, group.key) : null;
        return { groupId: duplicateGroupId(field, group.key), value: value ?? 'Restricted', restricted: !value, count: group.leadIds.length };
      }),
    };
  }

  /** The group behind an opaque id, recomputed from the database inside the caller's scope (a client never names the members). */
  async findDuplicateGroup(ctx: LeadReportContext, field: DuplicateField, groupId: string) {
    const leads = await this.duplicateLeads(ctx);
    const group = duplicateGroups(leads, field).find((candidate) => duplicateGroupId(field, candidate.key) === groupId);
    if (!group) throw new NotFoundException('This duplicate group no longer exists. Build the report again.');
    const byId = new Map(leads.map((lead) => [lead.id, lead]));
    return { group, members: group.leadIds.map((id) => byId.get(id)!) };
  }

  async duplicateGroup(ctx: LeadReportContext, field: DuplicateField, groupId: string) {
    const { group, members } = await this.findDuplicateGroup(ctx, field, groupId);
    const names = await this.names(members.map((lead) => lead.ownerId));
    const contact = this.isContactField(field);
    const records = members.map((lead) => {
      const value = !contact || this.policy.canViewContact(lead, ctx.user) ? this.matchingValue(lead, field, group.key) : null;
      return {
        leadId: lead.id, lead: pocName(lead.poc), company: lead.company?.trim() || '', owner: lead.ownerId ? names.get(lead.ownerId) ?? 'Former member' : UNASSIGNED,
        stage: lead.leadStage, createdAt: iso(lead.createdAt), matchingValue: value ?? 'Restricted',
      };
    }).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.leadId.localeCompare(b.leadId));
    const viewable = contact ? members.find((lead) => this.policy.canViewContact(lead, ctx.user)) : members[0];
    return { groupId, field, fieldLabel: DUPLICATE_FIELD_LABELS[field], value: (viewable && this.matchingValue(viewable, field, group.key)) || 'Restricted', count: members.length, records };
  }

  /** Every group with its leads, for the permitted CSV export (the same redaction as the screen). */
  async duplicateExportRows(ctx: LeadReportContext) {
    const field = ctx.filters.field ?? DEFAULT_DUPLICATE_FIELD;
    const leads = await this.duplicateLeads(ctx);
    const byId = new Map(leads.map((lead) => [lead.id, lead]));
    const groups = duplicateGroups(leads, field);
    const names = await this.names(leads.map((lead) => lead.ownerId));
    const contact = this.isContactField(field);
    const rows: Array<Record<string, string | number>> = [];
    for (const group of groups) {
      const members = group.leadIds.map((id) => byId.get(id)!);
      const viewable = contact ? members.find((lead) => this.policy.canViewContact(lead, ctx.user)) : members[0];
      const groupValue = (viewable && this.matchingValue(viewable, field, group.key)) || 'Restricted';
      for (const lead of members) {
        const own = !contact || this.policy.canViewContact(lead, ctx.user) ? this.matchingValue(lead, field, group.key) : null;
        rows.push({
          'Selected Field Value': groupValue, 'Number of Duplicates': members.length, 'Lead Name': pocName(lead.poc), Company: lead.company?.trim() ?? '',
          'Lead Owner': lead.ownerId ? names.get(lead.ownerId) ?? 'Former member' : UNASSIGNED, 'Lead Stage': lead.leadStage,
          'Created On': lead.createdAt.toISOString().slice(0, 10), [DUPLICATE_FIELD_LABELS[field]]: own ?? 'Restricted',
        });
      }
    }
    return { field, rows };
  }

  // ── 5. Leads with Incomplete Information ──────────────────────────────────

  /**
   * Leads with Incomplete Information (owner 2026-12-09). Inside the scope, Created At, Lead Owner, Stage From → To (current stage) and
   * Source: the leads missing at least one picked data field (all fields when none are picked). Date Range keeps the leads whose last
   * manual activity falls in it (an open range keeps every lead, with or without activity).
   */
  async incompleteData(ctx: LeadReportContext) {
    const f = ctx.filters;
    const sources = sourceMatcher(f.sources);
    const range = stageRange(f.stageFrom, f.stageTo);
    const leads = (await this.prisma.lead.findMany({
      where: this.cohortWhere(ctx, { owner: true }),
      select: {
        id: true, poc: true, company: true, createdAt: true, ownerId: true, leadStage: true, phone: true, alternatePhone: true, email: true, linkedin: true,
        headquarters: true, location: true, leadSource: true, designation: true, companySize: true, phones: { select: { normalizedPhone: true } },
      },
    }))
      .filter((lead) => sources.matches(lead.leadSource) && (!range || range.has(lead.leadStage.trim())))
      .map((lead) => ({ lead, missing: missingDataFields({ ...lead, indexedPhones: lead.phones.map((phone) => phone.normalizedPhone) }, f.dataFields) }))
      .filter(({ missing }) => missing.length > 0);
    const last = new Map<string, { type: string; at: Date }>();
    if (leads.length) {
      const ids = leads.map(({ lead }) => lead.id);
      for (let i = 0; i < ids.length; i += 5000) {
        const rows = await this.prisma.leadActivity.findMany({ where: { leadId: { in: ids.slice(i, i + 5000) } }, select: { leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true } });
        for (const row of rows) {
          // Every activity counts, stage changes too, as on the Leads page (owner 2026-12-09): the newest one is the lead's last activity.
          const prior = last.get(row.leadId);
          if (!prior || row.occurredAt > prior.at) last.set(row.leadId, { type: activityName(row.activityType, row.previousStage, row.newStage), at: row.occurredAt });
        }
      }
    }
    const period = ctx.activity;
    return leads
      // No activity recorded: the lead's creation is its last activity, as on the Leads page.
      .map((row) => ({ ...row, lastActivity: last.get(row.lead.id) ?? { type: 'Lead Created', at: row.lead.createdAt } }))
      .filter(({ lastActivity }) => !period.bounded || (lastActivity.at >= period.fromInstant! && lastActivity.at < period.toExclusive!));
  }

  /**
   * Contact Report (owner 2026-12-09, First Contact reworked 2026-12-10), two views of one lead list:
   *   - First Contact: leads with a first contact (`isFirstContactEntry`: the first genuine stage change to any stage, or the first
   *     activity added while the lead stays at Created, by anyone); the Date Range picks leads whose first contact falls in it. Each row
   *     shows that first activity, its date and time, and the time from creation to it. A table of each lead owner's average time to
   *     first contact sits below the list.
   *   - Last Contact: every lead; the Date Range picks leads whose latest activity falls in it.
   * Last activity = the newest activity of any kind, stage changes too, as on the Leads page; a lead with none shows its creation.
   * Created At filters the creation date; Lead Owner, Stage (the current stage) and Source narrow the leads. Every stage is ticked by
   * default, Hold, Closed and Invalid included (owner 2026-12-11).
   */
  async contactData(ctx: LeadReportContext) {
    const f = ctx.filters;
    const sources = sourceMatcher(f.sources);
    const leads = (await this.prisma.lead.findMany({
      where: this.cohortWhere(ctx, { owner: true, stage: true }),
      select: { id: true, poc: true, ownerId: true, leadStage: true, leadSource: true, createdAt: true },
    })).filter((lead) => sources.matches(lead.leadSource));
    const last = new Map<string, { type: string; at: Date }>();
    const first = new Map<string, { type: string; at: Date }>();
    const ids = leads.map((lead) => lead.id);
    for (let i = 0; i < ids.length; i += 5000) {
      const rows = await this.prisma.leadActivity.findMany({
        where: { leadId: { in: ids.slice(i, i + 5000) } },
        select: { leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true },
      });
      for (const row of rows) {
        const name = activityName(row.activityType, row.previousStage, row.newStage);
        const prior = last.get(row.leadId);
        if (!prior || row.occurredAt > prior.at) last.set(row.leadId, { type: name, at: row.occurredAt });
        if (!isFirstContactEntry(row, isManualActivity)) continue;
        const earliest = first.get(row.leadId);
        if (!earliest || row.occurredAt < earliest.at) first.set(row.leadId, { type: name, at: row.occurredAt });
      }
    }
    const period = ctx.activity;
    const inPeriod = (at: Date) => !period.bounded || (at >= period.fromInstant! && at < period.toExclusive!);
    const view = f.contact === 'last' ? 'last' : 'first';
    return leads
      .map((lead) => ({ lead, lastActivity: last.get(lead.id) ?? { type: 'Lead Created', at: lead.createdAt }, firstActivity: first.get(lead.id) ?? null }))
      .filter((row) => (view === 'first' ? Boolean(row.firstActivity && inPeriod(row.firstActivity.at)) : inPeriod(row.lastActivity.at)))
      .sort((a, b) => comparePoc('asc')(a.lead, b.lead));
  }

  async contacts(ctx: LeadReportContext, offset: number) {
    const rows = await this.contactData(ctx);
    const view = ctx.filters.contact === 'last' ? 'last' : 'first';
    const cut = page(rows, offset);
    const elapsed = (row: (typeof rows)[number]) => (row.firstActivity ? Math.max(0, row.firstActivity.at.getTime() - row.lead.createdAt.getTime()) : null);
    // First Contact: each lead owner's average time from creation to first contact, over every listed lead (not only this page).
    const owners = new Map<string, { leads: number; ms: number }>();
    if (view === 'first') {
      for (const row of rows) {
        const key = row.lead.ownerId ?? NONE;
        const entry = owners.get(key) ?? { leads: 0, ms: 0 };
        entry.leads++;
        entry.ms += elapsed(row) ?? 0;
        owners.set(key, entry);
      }
    }
    const names = await this.names([...cut.records.map(({ lead }) => lead.ownerId), ...owners.keys()]);
    const average = (ms: number, leads: number) => (leads ? Math.round(ms / leads) : 0);
    const ownerRows = [...owners].map(([key, value]) => ({
      key, label: this.personName(ctx, names, key, UNASSIGNED), leads: value.leads, averageMs: average(value.ms, value.leads), average: formatDuration(average(value.ms, value.leads)),
    })).sort((a, b) => b.leads - a.leads || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
    const allMs = rows.reduce((sum, row) => sum + (elapsed(row) ?? 0), 0);
    return {
      view,
      totals: { leads: rows.length, averageMs: average(allMs, rows.length), average: formatDuration(average(allMs, rows.length)) },
      owners: view === 'first' ? ownerRows : [],
      ...cut,
      records: cut.records.map((row) => {
        const ms = elapsed(row);
        return {
          leadId: row.lead.id, lead: pocName(row.lead.poc), owner: row.lead.ownerId ? names.get(row.lead.ownerId) ?? 'Former member' : UNASSIGNED,
          createdAt: iso(row.lead.createdAt), stage: row.lead.leadStage, lastActivity: { type: row.lastActivity.type, at: iso(row.lastActivity.at) },
          firstActivity: row.firstActivity ? { type: row.firstActivity.type, at: iso(row.firstActivity.at) } : null,
          timeToFirstContact: ms === null ? null : formatDuration(ms),
        };
      }),
    };
  }

  /**
   * Leads with No Task (owner 2026-12-09, shown in the lead-report layout from 2026-12-10): leads still at Created that nobody has
   * worked on, so no stage change, activity, follow-up or requirement of any kind; only the automatic creation entry. The same rule as
   * the dashboard card (AnalyticsService.leadsWithNoTask). Filters (owner 2026-12-10): Date Range (on the lead's last activity, which
   * for these leads is always its creation), Created At, Lead Owner, Stage (only Created can match) and Source. Sorted A-Z by lead.
   */
  async noTaskData(ctx: LeadReportContext) {
    const sources = sourceMatcher(ctx.filters.sources);
    const rows = await this.prisma.lead.findMany({
      where: {
        AND: [
          this.cohortWhere(ctx, { owner: true, stage: true }),
          periodWhere(ctx.activity, 'createdAt') as Prisma.LeadWhereInput,
          { leadStage: { equals: 'Created', mode: 'insensitive' } },
          { followups: { none: {} } },
          { requirements: { none: {} } },
          { activities: { none: { activityType: { notIn: [...LEAD_CREATED_ACTIVITY_TYPES] } } } },
        ],
      },
      select: { id: true, poc: true, ownerId: true, leadSource: true, createdAt: true },
    });
    return rows.filter((lead) => sources.matches(lead.leadSource)).sort(comparePoc('asc'));
  }

  /**
   * Table (owner 2026-12-10): one row per Person (the lead owner) with the number of unique leads with no task, Created At (the newest
   * of those leads) and Last Activity (name, date and time: the newest activity of any kind on those leads; with none, the creation).
   * The count opens the list of those leads.
   */
  async noTask(ctx: LeadReportContext, offset: number) {
    const rows = await this.noTaskData(ctx);
    const last = new Map<string, { type: string; at: Date }>();
    const ids = rows.map((lead) => lead.id);
    for (let i = 0; i < ids.length; i += 5000) {
      const activities = await this.prisma.leadActivity.findMany({ where: { leadId: { in: ids.slice(i, i + 5000) } }, select: { leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true } });
      for (const row of activities) {
        const prior = last.get(row.leadId);
        if (!prior || row.occurredAt > prior.at) last.set(row.leadId, { type: activityName(row.activityType, row.previousStage, row.newStage), at: row.occurredAt });
      }
    }
    const groups = new Map<string, { leads: number; createdAt: Date; lastActivity: { type: string; at: Date } }>();
    for (const lead of rows) {
      const key = lead.ownerId ?? NONE;
      const activity = last.get(lead.id) ?? { type: 'Lead Created', at: lead.createdAt };
      const entry = groups.get(key);
      if (!entry) { groups.set(key, { leads: 1, createdAt: lead.createdAt, lastActivity: activity }); continue; }
      entry.leads++;
      if (lead.createdAt > entry.createdAt) entry.createdAt = lead.createdAt;
      if (activity.at > entry.lastActivity.at) entry.lastActivity = activity;
    }
    const names = await this.names([...groups.keys()].filter((key) => key !== NONE));
    const people = [...groups].map(([key, value]) => ({
      key, label: this.personName(ctx, names, key, UNASSIGNED), leads: value.leads, createdAt: iso(value.createdAt),
      lastActivity: { type: value.lastActivity.type, at: iso(value.lastActivity.at) },
    })).sort((a, b) => b.leads - a.leads || a.label.localeCompare(b.label));
    const cut = page(people, offset);
    return { totals: { leads: rows.length }, ...cut };
  }

  // ── Activity Report (lead-report layout, owner 2026-12-10) ──────────────────

  /**
   * Every piece of work on a lead in the Date Range, one entry each (see ACTIVITY_KINDS). Leads: inside the caller's scope, Created At,
   * Lead Owner, current Stage and Source. Person = who did the work. Newest first.
   * Activity Type (owner 2026-12-19) is the Add Activity list. None = every kind of work. A choice counts the activities recorded under
   * it, a move to Closed or Hold made with that reason, and, for Requirement Received, the requirements added to the lead.
   * `activityKinds` are the previous names, under "Other" (see activitySelection for how the two work together).
   */
  async activityEvents(ctx: LeadReportContext) {
    const selection = activitySelection(ctx.filters.activityTypes, ctx.filters.activityKinds);
    const typed = Boolean(ctx.filters.activityTypes?.length);
    const kinds = new Set<ActivityKind>(ACTIVITY_KINDS.filter((kind) => selection.reads(kind)));
    const sources = sourceMatcher(ctx.filters.sources);
    const lead = this.cohortWhere(ctx, { owner: true, stage: true });
    const leadSel = { select: { leadSource: true, createdAt: true } };
    const logKind = new Map<string, ActivityKind>();
    for (const [kind, types] of ACTIVITY_LOG_KINDS) for (const type of types) logKind.set(type, kind);
    const fromLog = kinds.has('activity') || ACTIVITY_LOG_KINDS.some(([kind]) => kinds.has(kind));
    const [logs, followups, requirements, requirementEdits, created] = await Promise.all([
      fromLog ? this.prisma.leadActivity.findMany({
        where: { AND: [periodWhere(ctx.activity, 'occurredAt') as Prisma.LeadActivityWhereInput, { lead }] },
        select: { id: true, leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true, createdById: true, stageDetails: typed, lead: leadSel },
      }) : [],
      kinds.has('follow-up') ? this.prisma.followUp.findMany({
        where: { AND: [periodWhere(ctx.activity, 'createdAt') as Prisma.FollowUpWhereInput, { lead }] },
        select: { id: true, leadId: true, type: true, createdAt: true, createdById: true, lead: leadSel },
      }) : [],
      kinds.has('requirement') ? this.prisma.requirement.findMany({
        where: { AND: [periodWhere(ctx.activity, 'createdAt') as Prisma.RequirementWhereInput, { leadId: { not: null } }, { lead }] },
        select: { id: true, leadId: true, createdAt: true, createdById: true, lead: leadSel },
      }) : [],
      kinds.has('requirement-edited') ? this.prisma.salesCrmRequirementActivity.findMany({
        where: { AND: [periodWhere(ctx.activity, 'occurredAt') as Prisma.SalesCrmRequirementActivityWhereInput, { activityType: { in: ['UPDATED', 'STATUS_CHANGED'] } }, { requirement: { leadId: { not: null }, lead } }] },
        select: { id: true, activityType: true, occurredAt: true, createdById: true, requirement: { select: { leadId: true, lead: leadSel } } },
      }) : [],
      kinds.has('lead-created') ? this.prisma.lead.findMany({
        where: { AND: [lead, periodWhere(ctx.activity, 'createdAt') as Prisma.LeadWhereInput] },
        select: { id: true, createdAt: true, createdById: true, leadSource: true },
      }) : [],
    ]);
    type Event = { id: string; leadId: string; kind: ActivityKind; activityType: string; occurredAt: Date; createdById: string | null; leadCreatedAt: Date };
    const events: Event[] = [];
    const add = (event: Event, source: string | null | undefined) => { if (sources.matches(source) && mayCredit(ctx, event.createdById)) events.push(event); };
    for (const row of logs) {
      const type = row.activityType.trim();
      const kind = logKind.get(type) ?? (isManualActivity(type) ? 'activity' : null);
      if (!kind || !selection.counts(kind, kind === 'stage-change' ? stageReasonType(row.newStage, row.stageDetails) : kind === 'activity' ? type : null)) continue;
      // A stage change names both stages (owner 2026-12-11): "Stage Change (Level 1) → Closed".
      const label = kind === 'activity' ? type : kind === 'stage-change' ? activityName(type, row.previousStage, row.newStage) : ACTIVITY_KIND_LABELS[kind];
      add({ id: row.id, leadId: row.leadId, kind, activityType: label, occurredAt: row.occurredAt, createdById: row.createdById, leadCreatedAt: row.lead.createdAt }, row.lead.leadSource);
    }
    for (const row of followups) {
      add({ id: `followup:${row.id}`, leadId: row.leadId, kind: 'follow-up', activityType: `Add Follow-up: ${row.type.trim()}`, occurredAt: row.createdAt, createdById: row.createdById, leadCreatedAt: row.lead.createdAt }, row.lead.leadSource);
    }
    for (const row of requirements) {
      if (!row.leadId || !row.lead) continue;
      add({ id: `requirement:${row.id}`, leadId: row.leadId, kind: 'requirement', activityType: 'Add Requirement', occurredAt: row.createdAt, createdById: row.createdById, leadCreatedAt: row.lead.createdAt }, row.lead.leadSource);
    }
    for (const row of requirementEdits) {
      const target = row.requirement;
      if (!target.leadId || !target.lead) continue;
      add({ id: `requirement-activity:${row.id}`, leadId: target.leadId, kind: 'requirement-edited', activityType: row.activityType === 'STATUS_CHANGED' ? 'Requirement Status Changed' : 'Requirement Edited', occurredAt: row.occurredAt, createdById: row.createdById, leadCreatedAt: target.lead.createdAt }, target.lead.leadSource);
    }
    for (const row of created) {
      add({ id: `lead:${row.id}`, leadId: row.id, kind: 'lead-created', activityType: 'Lead Created', occurredAt: row.createdAt, createdById: row.createdById, leadCreatedAt: row.createdAt }, row.leadSource);
    }
    return { kinds: ACTIVITY_KINDS.filter((kind) => kinds.has(kind)), events: events.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || (a.id < b.id ? -1 : 1)) };
  }

  /**
   * Cards: all activities and unique leads. Table (owner 2026-12-10): one row per User (who did the work) with Leads (unique leads),
   * Total Activity, Created (the work done while the lead was still at Created: see atCreated), Created At (the newest of the user's
   * leads) and Last Activity (name, date and time of the newest entry).
   */
  /**
   * Created column (owner 2026-12-10): the work done on a lead after it was added and while it was still at the Created stage, so up to
   * and including the stage change that moved it out of Created (a lead never moved counts all its work). The creation itself is not
   * counted. Returns the ids of those entries.
   */
  private async atCreated(events: ReadonlyArray<{ id: string; leadId: string; kind: ActivityKind; occurredAt: Date }>): Promise<Set<string>> {
    const ids = [...new Set(events.map((event) => event.leadId))];
    const stage = new Map<string, string>();
    const firstMove = new Map<string, Date>();
    for (let i = 0; i < ids.length; i += 5000) {
      const chunk = ids.slice(i, i + 5000);
      const [leads, moves] = await Promise.all([
        this.prisma.lead.findMany({ where: { id: { in: chunk } }, select: { id: true, leadStage: true } }),
        this.prisma.leadActivity.findMany({ where: { leadId: { in: chunk }, activityType: { in: [...STAGE_CHANGE_TYPES] } }, select: { leadId: true, occurredAt: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] }),
      ]);
      for (const lead of leads) stage.set(lead.id, lead.leadStage ?? '');
      for (const move of moves) if (!firstMove.has(move.leadId)) firstMove.set(move.leadId, move.occurredAt);
    }
    const out = new Set<string>();
    for (const event of events) {
      if (event.kind === 'lead-created') continue;
      const move = firstMove.get(event.leadId);
      if (move ? event.occurredAt <= move : (stage.get(event.leadId) ?? '').trim().toLowerCase() === 'created') out.add(event.id);
    }
    return out;
  }

  async activityReport(ctx: LeadReportContext, offset: number) {
    const { kinds, events } = await this.activityEvents(ctx);
    const atCreated = await this.atCreated(events);
    const allLeads = new Set(events.map((event) => event.leadId));
    const totals = { activities: events.length, leads: allLeads.size, created: atCreated.size };
    const groups = new Map<string, { leads: Set<string>; activities: number; created: number; createdAt: Date; last: { type: string; at: Date } }>();
    for (const event of events) {
      const key = event.createdById ?? NONE;
      const entry = groups.get(key);
      const created = atCreated.has(event.id) ? 1 : 0;
      if (!entry) { groups.set(key, { leads: new Set([event.leadId]), activities: 1, created, createdAt: event.leadCreatedAt, last: { type: event.activityType, at: event.occurredAt } }); continue; }
      entry.leads.add(event.leadId);
      entry.activities++;
      entry.created += created;
      if (event.leadCreatedAt > entry.createdAt) entry.createdAt = event.leadCreatedAt;
      // Events are newest first, so the first one seen is already the last activity.
    }
    // Stages (owner 2026-12-10): each user's unique leads by their CURRENT stage, Created left out; the Total row counts every lead once.
    const stageOf = await this.currentStages(allLeads);
    const stagesFor = (leadIds: Iterable<string>) => {
      const counts = new Map<string, number>();
      for (const id of leadIds) {
        const stage = (stageOf.get(id) ?? '').trim();
        if (!stage || stage.toLowerCase() === 'created') continue;
        counts.set(stage, (counts.get(stage) ?? 0) + 1);
      }
      return stageCounts(counts);
    };
    const names = await this.names([...groups.keys()]);
    const rows = [...groups].map(([key, value]) => ({
      key, label: this.personName(ctx, names, key), leads: value.leads.size, activities: value.activities, created: value.created, createdAt: iso(value.createdAt),
      lastActivity: { type: value.last.type, at: iso(value.last.at) },
      stages: stagesFor(value.leads),
    })).sort((a, b) => b.activities - a.activities || a.label.localeCompare(b.label));
    return { kinds, totals: { ...totals, stages: stagesFor(allLeads) }, ...page(rows, offset) };
  }

  /** Each lead's current stage. */
  private async currentStages(leadIds: Iterable<string>): Promise<Map<string, string>> {
    const ids = [...new Set(leadIds)];
    const out = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 5000) {
      const rows = await this.prisma.lead.findMany({ where: { id: { in: ids.slice(i, i + 5000) } }, select: { id: true, leadStage: true } });
      for (const row of rows) out.set(row.id, row.leadStage ?? '');
    }
    return out;
  }

  // ── New Lead Addition Report (lead-report layout, owner 2026-12-10) ─────────

  /**
   * Leads added in the Created At period (default Today), with Lead Owner, current Stage and Source, newest first. Created By = the
   * lead's creator, or the author of its creation entry when the creator column is empty (as on the Dashboard).
   */
  async newLeadsData(ctx: LeadReportContext) {
    const sources = sourceMatcher(ctx.filters.sources);
    const rows = await this.prisma.lead.findMany({
      where: this.cohortWhere(ctx, { owner: true, stage: true }),
      select: { id: true, poc: true, company: true, createdAt: true, createdById: true, leadStage: true, leadSource: true },
    });
    return rows.filter((lead) => sources.matches(lead.leadSource)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  }

  async newLeads(ctx: LeadReportContext, offset: number) {
    const rows = await this.newLeadsData(ctx);
    const cut = page(rows, offset);
    const missing = cut.records.filter((row) => !row.createdById).map((row) => row.id);
    const fallback = new Map<string, string>();
    if (missing.length) {
      const found = await this.prisma.leadActivity.findMany({ where: { leadId: { in: missing }, activityType: { in: [...LEAD_CREATED_ACTIVITY_TYPES] }, createdById: { not: null } }, select: { leadId: true, createdById: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });
      for (const row of found) if (!fallback.has(row.leadId) && row.createdById) fallback.set(row.leadId, row.createdById);
    }
    const creatorOf = (row: { id: string; createdById: string | null }) => row.createdById ?? fallback.get(row.id) ?? null;
    const names = await this.names(cut.records.map(creatorOf));
    return {
      totals: { leads: rows.length },
      ...cut,
      records: cut.records.map((row) => {
        const creator = creatorOf(row);
        return {
          leadId: row.id, lead: pocName(row.poc), company: row.company ?? '', createdAt: iso(row.createdAt),
          createdBy: creator ? names.get(creator) ?? 'Former member' : NOT_RECORDED,
          stage: row.leadStage, source: sourceGroups(row.leadSource).map((group) => group.label).join(', '),
        };
      }),
    };
  }

  async incomplete(ctx: LeadReportContext, offset: number) {
    const rows = (await this.incompleteData(ctx)).sort((a, b) => comparePoc(ctx.filters.sort ?? 'asc')(a.lead, b.lead));
    const cut = page(rows, offset);
    const names = await this.names(cut.records.map(({ lead }) => lead.ownerId));
    return {
      totals: { leads: rows.length },
      ...cut,
      records: cut.records.map(({ lead, missing, lastActivity }) => ({
        leadId: lead.id, lead: pocName(lead.poc), createdAt: iso(lead.createdAt), missing,
        owner: lead.ownerId ? names.get(lead.ownerId) ?? 'Former member' : UNASSIGNED,
        lastActivity: { type: lastActivity.type, at: iso(lastActivity.at) },
        source: sourceGroups(lead.leadSource).map((group) => group.label).join(', '),
      })),
    };
  }

  // ── 6. Lead Source Report ─────────────────────────────────────────────────

  async sourceData(ctx: LeadReportContext) {
    const sources = sourceMatcher(ctx.filters.sources);
    const leads = await this.prisma.lead.findMany({
      where: this.cohortWhere(ctx, { owner: true, stage: true, leadName: true }),
      select: { id: true, poc: true, leadSource: true, leadStage: true, score: true, updatedAt: true, createdAt: true },
    });
    return { sources, leads: leads.filter((lead) => sources.matches(lead.leadSource)) };
  }

  /** The source groups of a lead that are in view (every group when no source is selected). */
  private groupsInView(value: string | null, sources: ReturnType<typeof sourceMatcher>) {
    return sourceGroups(value).filter((group) => sources.any || sources.wanted.has(group.key));
  }

  async sourceReport(ctx: LeadReportContext, offset: number) {
    const { sources, leads } = await this.sourceData(ctx);
    const stages = ctx.filters.stages ?? [];
    const bySource = new Map<string, { label: string; leads: Set<string>; stages: Map<string, Set<string>> }>();
    for (const lead of leads) {
      for (const group of this.groupsInView(lead.leadSource, sources)) {
        const entry = bySource.get(group.key) ?? { label: group.label, leads: new Set<string>(), stages: new Map(stages.map((stage) => [stage, new Set<string>()])) };
        entry.leads.add(lead.id);
        if (stages.length) entry.stages.get(lead.leadStage)?.add(lead.id);
        bySource.set(group.key, entry);
      }
    }
    // A selected source with no lead still has its row (zero), so the selection is visible.
    for (const key of sources.wanted) if (!bySource.has(key)) {
      const label = (ctx.filters.sources ?? []).find((source) => source.trim().toLocaleLowerCase('en-US') === key)?.trim() ?? key;
      bySource.set(key, { label, leads: new Set(), stages: new Map(stages.map((stage) => [stage, new Set<string>()])) });
    }
    const rows = [...bySource].map(([key, value]) => ({
      key, source: value.label, totalLeads: value.leads.size,
      stages: stages.length ? stages.map((stage) => ({ stage, leads: value.stages.get(stage)?.size ?? 0 })) : null,
    })).sort((a, b) => b.totalLeads - a.totalLeads || a.source.localeCompare(b.source, 'en', { sensitivity: 'base' }));
    const multiSource = leads.filter((lead) => this.groupsInView(lead.leadSource, sources).length > 1).length;
    const detail = ctx.filters.leadName?.trim() ? await this.leadDetailRows(leads.map((lead) => lead.id), offset) : null;
    return { rows, totals: { distinctLeads: leads.length, multiSourceLeads: multiSource }, stageApplied: stages.length > 0, detail };
  }

  /** The Lead Name detail columns: POC, Lead Score, Lead Stage, Modified On, Source, Created On, Last Activity (name, date and time). */
  async leadDetailRows(leadIds: readonly string[], offset: number) {
    if (!leadIds.length) return page([], offset);
    const rows = (await this.prisma.lead.findMany({ where: { id: { in: [...leadIds] } }, select: { id: true, poc: true, score: true, leadStage: true, updatedAt: true, leadSource: true, createdAt: true } }))
      .sort(comparePoc('asc'));
    const cut = page(rows, offset);
    const ids = cut.records.map((row) => row.id);
    const activities = ids.length ? await this.prisma.leadActivity.findMany({ where: { leadId: { in: ids } }, select: { leadId: true, activityType: true, previousStage: true, newStage: true, occurredAt: true, id: true }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }] }) : [];
    const last = new Map<string, { type: string; at: Date }>();
    // The newest activity of any kind, as on the Leads page; a lead with none shows its creation (owner 2026-12-09).
    for (const row of activities) if (!last.has(row.leadId)) last.set(row.leadId, { type: activityName(row.activityType, row.previousStage, row.newStage), at: row.occurredAt });
    return {
      ...cut,
      total: leadIds.length,
      records: cut.records.map((row) => ({
        leadId: row.id, lead: pocName(row.poc), score: row.score, stage: row.leadStage, modifiedAt: iso(row.updatedAt),
        source: sourceGroups(row.leadSource).map((group) => group.label).join(', '), createdAt: iso(row.createdAt),
        lastActivity: last.get(row.id) ? { type: last.get(row.id)!.type, at: iso(last.get(row.id)!.at) } : { type: 'Lead Created', at: iso(row.createdAt) },
      })),
    };
  }

  // ── build and popups ──────────────────────────────────────────────────────

  async build(slug: string, filters: LeadReportFiltersDto & { offset?: number }, user: any) {
    if (!isLeadReportSlug(slug)) throw new NotFoundException('Report not found');
    const { offset: rawOffset, ...rest } = filters;
    const ctx = await this.context(rest, user);
    const offset = rawOffset ?? 0;
    const applied = { created: ctx.created.label, activity: ctx.activity.label, timezone: ctx.created.timezone };
    const base = { report: slug, builtAt: new Date().toISOString(), scopeLevel: ctx.scopeLevel, applied };
    switch (slug) {
      case 'follow-up-analysis': return { ...base, ...(await this.followUpAnalysis(ctx)) };
      case 'leads-no-contact': return { ...base, ...(await this.noContact(ctx, offset)) };
      case 'stage-changes': return { ...base, ...(await this.stageChanges(ctx)) };
      case 'duplicates': return { ...base, ...(await this.duplicates(ctx, offset)) };
      case 'leads-no-information': return { ...base, ...(await this.incomplete(ctx, offset)) };
      case 'sources': return { ...base, ...(await this.sourceReport(ctx, offset)) };
      case 'first-contact': return { ...base, ...(await this.contacts(ctx, offset)) };
      case 'leads-no-task': return { ...base, ...(await this.noTask(ctx, offset)) };
      case 'activity': return { ...base, ...(await this.activityReport(ctx, offset)) };
      case 'new-leads': return { ...base, ...(await this.newLeads(ctx, offset)) };
    }
  }

  /**
   * The records behind one clicked count, recomputed with the report's own predicate, its filters, the clicked row and metric, and
   * the caller's scope, then paged. Lead counts list distinct leads; activity and stage-change counts list each event.
   */
  async records(slug: string, body: { filters: LeadReportFiltersDto; metric: string; row?: string; stage?: string; offset?: number }, user: any) {
    if (!isLeadReportSlug(slug)) throw new NotFoundException('Report not found');
    const ctx = await this.context(body.filters ?? {}, user);
    const offset = body.offset ?? 0;
    const row = body.row;
    const refused = () => { throw new BadRequestException('This count cannot be opened'); };
    const leads = async (ids: Iterable<string>, order: 'poc-asc' | 'poc-desc' = 'poc-asc') => ({ kind: 'leads' as const, ...(await this.leadRecords([...ids], offset, order)) });

    switch (slug) {
      case 'follow-up-analysis': {
        const { creatorOf, activities, contacted } = await this.followUpAnalysisData(ctx);
        const mine = [...creatorOf].filter(([, creator]) => row === undefined || creator === row).map(([leadId]) => leadId);
        const mineSet = new Set(mine);
        if (body.metric === 'totalLeads') return leads(mine);
        if (body.metric === 'notContacted') return leads(mine.filter((id) => !contacted.has(id)));
        const own = activities.filter((activity) => mineSet.has(activity.leadId));
        if (body.metric === 'leadsWithActivity') return leads(new Set(own.map((activity) => activity.leadId)));
        if (body.metric === 'activities') return { kind: 'activities' as const, ...(await this.activityRecords(own, offset)) };
        return refused();
      }
      case 'leads-no-contact': {
        const { leads: cohort, contacted } = await this.noContactData(ctx);
        const order = ctx.filters.sort === 'desc' ? 'poc-desc' : 'poc-asc';
        if (body.metric === 'contacted') return leads(cohort.filter((lead) => contacted.has(lead.id)).map((lead) => lead.id), order);
        if (body.metric === 'notContacted') return leads(cohort.filter((lead) => !contacted.has(lead.id)).map((lead) => lead.id), order);
        if (body.metric === 'all') return leads(cohort.map((lead) => lead.id), order);
        return refused();
      }
      case 'stage-changes': {
        const { transitions } = await this.stageChangeData(ctx);
        const mine = transitions.filter((t) => row === undefined || t.ownerKey === row);
        if (body.metric === 'leads') return leads(new Set(mine.map((t) => t.leadId)));
        if (body.metric === 'changes') return { kind: 'stage-changes' as const, ...(await this.transitionRecords(ctx, mine, offset)) };
        if (body.metric === 'stage') {
          if (!body.stage) return refused();
          return { kind: 'stage-changes' as const, ...(await this.transitionRecords(ctx, mine.filter((t) => t.newStage === body.stage), offset)) };
        }
        if (body.metric === 'created') return leads([...new Set(mine.filter((t) => t.newStage === 'Created').map((t) => t.leadId))]);
        return refused();
      }
      case 'duplicates': {
        if (body.metric !== 'group' || !row) return refused();
        const field = ctx.filters.field ?? DEFAULT_DUPLICATE_FIELD;
        return { kind: 'duplicate-group' as const, ...(await this.duplicateGroup(ctx, field, row)) };
      }
      case 'leads-no-information': {
        if (body.metric !== 'leads') return refused();
        const order = ctx.filters.sort === 'desc' ? 'poc-desc' : 'poc-asc';
        return leads((await this.incompleteData(ctx)).map(({ lead }) => lead.id), order);
      }
      case 'first-contact': {
        if (body.metric !== 'leads') return refused();
        // row: a lead owner of the First Contact averages table (absent = every listed lead).
        return leads((await this.contactData(ctx)).filter(({ lead }) => row === undefined || (lead.ownerId ?? NONE) === row).map(({ lead }) => lead.id));
      }
      case 'leads-no-task': {
        if (body.metric !== 'leads') return refused();
        return leads((await this.noTaskData(ctx)).filter((lead) => row === undefined || (lead.ownerId ?? NONE) === row).map((lead) => lead.id));
      }
      case 'activity': {
        // metric: 'leads' (unique leads), 'all' (every entry) or one kind; row: a person key (absent = everyone).
        const { events } = await this.activityEvents(ctx);
        const mine = events.filter((event) => row === undefined || (event.createdById ?? NONE) === row);
        const mineLeads = new Set(mine.map((event) => event.leadId));
        if (body.metric === 'leads') return leads(mineLeads);
        // A Stages chip: the user's unique leads now at that stage.
        if (body.metric === 'stage') {
          if (!body.stage) return refused();
          const stageOf = await this.currentStages(mineLeads);
          return leads([...stageOf].filter(([, stage]) => stage.trim() === body.stage).map(([id]) => id));
        }
        if (body.metric === 'all') return { kind: 'activities' as const, ...(await this.activityRecords(mine, offset)) };
        // Created: the work done while the lead was still at Created.
        if (body.metric === 'created') { const at = await this.atCreated(mine); return { kind: 'activities' as const, ...(await this.activityRecords(mine.filter((event) => at.has(event.id)), offset)) }; }
        return refused();
      }
      case 'new-leads': {
        if (body.metric !== 'leads') return refused();
        return leads((await this.newLeadsData(ctx)).map((lead) => lead.id));
      }
      case 'sources': {
        const { sources, leads: cohort } = await this.sourceData(ctx);
        const inRow = cohort.filter((lead) => row === undefined || this.groupsInView(lead.leadSource, sources).some((group) => group.key === row));
        if (body.metric === 'source') return { kind: 'lead-detail' as const, ...(await this.leadDetailRows(inRow.map((lead) => lead.id), offset)) };
        if (body.metric === 'source-stage') {
          if (!body.stage || !(ctx.filters.stages ?? []).includes(body.stage)) return refused();
          return { kind: 'lead-detail' as const, ...(await this.leadDetailRows(inRow.filter((lead) => lead.leadStage === body.stage).map((lead) => lead.id), offset)) };
        }
        return refused();
      }
    }
  }

  private async activityRecords(rows: Array<{ id: string; leadId: string; activityType: string; occurredAt: Date; createdById: string | null }>, offset: number) {
    const cut = page(rows, offset);
    const leads = await this.prisma.lead.findMany({ where: { id: { in: [...new Set(cut.records.map((r) => r.leadId))] } }, select: { id: true, poc: true } });
    const poc = new Map(leads.map((lead) => [lead.id, lead.poc]));
    const names = await this.names(cut.records.map((r) => r.createdById));
    return {
      ...cut,
      records: cut.records.map((r) => ({ id: r.id, leadId: r.leadId, lead: pocName(poc.get(r.leadId)), activityType: r.activityType.trim(), performedBy: r.createdById ? names.get(r.createdById) ?? 'Former member' : NOT_RECORDED, occurredAt: iso(r.occurredAt) })),
    };
  }

  private async transitionRecords(ctx: LeadReportContext, rows: Array<{ id: string; leadId: string; previousStage: string; newStage: string; occurredAt: Date; createdById: string | null; ownerKey: string }>, offset: number) {
    const cut = page(rows, offset);
    const leads = await this.prisma.lead.findMany({ where: { id: { in: [...new Set(cut.records.map((r) => r.leadId))] } }, select: { id: true, poc: true, leadStage: true } });
    const byId = new Map(leads.map((lead) => [lead.id, lead]));
    const names = await this.names(cut.records.flatMap((r) => [r.createdById, r.ownerKey]));
    return {
      ...cut,
      records: cut.records.map((r) => ({
        id: r.id, leadId: r.leadId, lead: pocName(byId.get(r.leadId)?.poc), previousStage: r.previousStage, newStage: r.newStage, currentStage: byId.get(r.leadId)?.leadStage ?? '',
        ownerAtTransition: this.personName(ctx, names, r.ownerKey, UNASSIGNED), changedBy: r.createdById ? names.get(r.createdById) ?? 'Former member' : NOT_RECORDED, changedAt: iso(r.occurredAt),
      })),
    };
  }

}
