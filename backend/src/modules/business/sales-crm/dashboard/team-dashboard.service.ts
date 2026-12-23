import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService, overdueFollowupLeadCondition, narrowToReporting, peerTeamUserIds } from '../../../../common/services/sales-access.service';
import { TVAService } from '../../../../common/services/tva.service';
import { SALES_CRM_ERROR, SalesCrmAction } from '../access/sales-crm-access.constants';
import { AnalyticsService } from '../analytics/analytics.service';
import { ANALYTICS_STAGES, LEAD_CREATED_ACTIVITY_TYPES } from '../analytics/analytics.constants';
import { analyticsTimezone } from '../analytics/analytics-time';
import { crmDisplayName } from '../common/sales-crm-person';
import { getFollowupOverdueCutoff } from '../followups/followup-logic';
import { LEAD_KPI_CONDITIONS } from '../leads/lead-kpis';
import { DateFilterError, DATE_PRESET_LABELS, ResolvedDateFilter, resolveDateFilter } from './crm-date-presets';
import { FUNNEL_GROUPS } from './dashboard.constants';
import { ANALYTICS_REPORTS, ReportDefinition, reportBySlug } from './analytics-reports';
import { pocName } from './lead-reports-rules';
import {
  ACTIVE_LEADS_DEFINITION_CONFIRMED,
  INVENTORY_DEFINITION_CONFIRMED,
  OVERDUE_DEFINITION_CONFIRMED,
  STAGE_CHANGE_TYPES,
  activitiesAcrossLeads,
  followupState,
  isDoneCall,
  callPeriodFlags,
  carryOverStart,
  isGenuineTransition,
  isManualActivity,
  isPlannedCall,
  personRows,
  sourcesOf,
  stageRows,
  tally,
} from './team-dashboard-rules';
import { ReportQueryDto, TeamFilterQueryDto, TeamRecordsQueryDto } from './dto/team-dashboard-query.dto';
import { LeadReportContext, LeadReportsService, NONE } from './lead-reports.service';
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABELS, ActivityKind, REPORT_ACTIVITY_TYPES, ReportPeriod } from './lead-reports-rules';

/** One message for every refused report, panel or filter, so a refusal never tells whether a report, person or record exists. */
const REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This view is not part of your Sales CRM access' };
const FILTER_REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This filter is outside your Sales CRM access' };

/** The panels of the team Dashboard, in layout order. */
export const TEAM_PANELS = ['leads-by-person', 'funnel', 'calls-by-person', 'new-leads', 'stage-changes', 'activities'] as const;
export type TeamPanel = (typeof TEAM_PANELS)[number];

/** Panels whose rows are leads or owners: they may name a former member, unlike the work panels. */
const OWNER_PANELS: ReadonlySet<TeamPanel> = new Set<TeamPanel>(['leads-by-person', 'funnel', 'new-leads', 'stage-changes']);

/** Rows a popup or report list returns per page (scope and filters are applied in the database before the page is cut). */
export const RECORD_PAGE = 100;

interface Person { id: string; name: string }

export interface TeamContext {
  actions: string[];
  date: ResolvedDateFilter;
  /** The authorised people (ACTIVE CRM members of the caller's evaluated scope, overrides included). */
  people: Person[];
  peopleIds: Set<string>;
  unrestricted: boolean;
  scopeLevel: string;
  /** The validated Person filter (one or more people, 2026-12-09 multi-select), if any. */
  personIds: string[] | null;
  /** The caller's lead scope (not archived, no former-owner grants) — the base of every count. */
  leadScope: Prisma.LeadWhereInput;
  /** leadScope AND the Stage / Source filters: the "associated lead" condition of every panel. */
  leadFilter: Prisma.LeadWhereInput;
  /** The lead scope of the panels: leadScope, narrowed to the leads the chosen activities were done on (the KPI cards keep leadScope). */
  panelScope: Prisma.LeadWhereInput;
  /** The Activity Type filter, as the Activity Report's own filters. */
  activity: { activityTypes?: string[]; activityKinds?: string[] };
  applied: { date: string; person: string | null; stage: string | null; source: string | null; activity: string | null };
}

/** A filter value of one or more comma-separated choices (the multi-selects), or null for All. */
export function filterList(value: string | null | undefined): string[] | null {
  const items = [...new Set((value ?? '').split(',').map((item) => item.trim()).filter(Boolean))];
  return items.length ? items : null;
}

const KIND_PREFIX = 'kind:';
/** The Activity Type choices as the Activity Report's two filters; an unknown choice is refused. */
export function activityFilter(value: string | null | undefined): { activityTypes?: string[]; activityKinds?: string[]; label: string | null } {
  const items = filterList(value) ?? [];
  const kinds = items.filter((item) => item.startsWith(KIND_PREFIX)).map((item) => item.slice(KIND_PREFIX.length));
  const types = items.filter((item) => !item.startsWith(KIND_PREFIX));
  if (kinds.some((kind) => !(ACTIVITY_KINDS as readonly string[]).includes(kind)) || types.some((type) => !REPORT_ACTIVITY_TYPES.includes(type))) throw new BadRequestException('Unknown activity type');
  return {
    ...(types.length ? { activityTypes: types } : {}), ...(kinds.length ? { activityKinds: kinds } : {}),
    label: items.length ? [...types, ...kinds.map((kind) => ACTIVITY_KIND_LABELS[kind as ActivityKind])].join(', ') : null,
  };
}

const nameOf = (row: { id: string; name: string; salesCrmMember?: { displayName: string | null } | null }) => crmDisplayName(row as any) ?? row.name;

/**
 * The team Dashboard (Team Lead and above) and the Analytics reports (2026-12-07). Read-only.
 *
 * Authority, on every call, on the server:
 *   - the guard (active CRM membership, workspace access, `crm.workspace.open`), then `dashboard.analytics.view` (Team Lead, Manager,
 *     Admin, Super Admin by role) for the Dashboard, or `dashboard.reports.view` (everyone, owner 23 Dec 2026) for a report;
 *   - the Person filter must be one of the people of the caller's EVALUATED scope (`AnalyticsService.scopePeople`, which reads the
 *     entitlement scope, so an approved scope override applies, not an assumed hierarchy). Anything else is refused with one message;
 *   - every record is read inside the caller's lead scope, applied in the database before counting or paging;
 *   - only safe fields leave the server: the lead id (for the authorised link) and company label, stages, names, dates and counts.
 *     No contact field, amount or note text.
 *
 * Person means: the creator for Leads by Person; the owner for Funnel, stage and source reports, the creator for new leads, the
 * actor for stage changes and activities, and the follow-up's creator (the CRM's canonical follow-up assignee) for planned calls.
 */
@Injectable()
export class TeamDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly analytics: AnalyticsService,
    private readonly tva: TVAService,
    private readonly reports: LeadReportsService,
  ) {}

  // ── context ───────────────────────────────────────────────────────────────

  async context(query: TeamFilterQueryDto, user: any, action: SalesCrmAction = 'dashboard.analytics.view'): Promise<TeamContext> {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    if (!actions.includes('crm.workspace.open') || !actions.includes(action)) throw new ForbiddenException(REFUSED);
    let date: ResolvedDateFilter;
    try {
      date = resolveDateFilter(query, analyticsTimezone(user), this.tva.financialYearStartMonth(), new Date());
    } catch (error) {
      if (error instanceof DateFilterError) throw new BadRequestException(error.message);
      throw error;
    }
    const scope = await this.analytics.scopePeople(user);
    const people = scope.people.map(({ id, name }) => ({ id, name }));
    const peopleIds = new Set(people.map((person) => person.id));
    let personName: string | null = null;
    const personIds = filterList(query.personId);
    const stages = filterList(query.stage);
    const sources = filterList(query.source);
    const { label: activityLabel, ...activity } = activityFilter(query.activityType);
    if (stages && stages.some((stage) => !(ANALYTICS_STAGES as readonly string[]).includes(stage))) throw new BadRequestException('Unknown stage');
    if (personIds) {
      // A person outside the evaluated scope (a tampered address) is refused, never answered with someone else's data.
      const chosen = personIds.map((id) => people.find((candidate) => candidate.id === id));
      if (chosen.some((person) => !person)) throw new ForbiddenException(FILTER_REFUSED);
      personName = chosen.map((person) => person!.name).join(', ');
    }
    const leadScope = (narrowToReporting(await this.access.buildLeadWhereForUser({}, user, { includeGrants: false }), user, await peerTeamUserIds(this.prisma, user))) as Prisma.LeadWhereInput;
    // Activity Type narrows the panels' leads to those the chosen activities were done on in the period (by the Activity Report's rule).
    let panelScope = leadScope;
    if (activityLabel && date.status === 'ok') {
      const { events } = await this.reports.activityEvents(this.reportContext({ actions, date, people, peopleIds, scopeLevel: scope.level, panelScope: leadScope }, user, activity));
      panelScope = { AND: [leadScope, { id: { in: [...new Set(events.map((event) => event.leadId))] } }] };
    }
    const leadFilter: Prisma.LeadWhereInput = {
      AND: [
        panelScope,
        ...(stages ? [{ leadStage: { in: stages } }] : []),
        // Sources are stored comma separated; the same contains rule as every other Analytics source filter.
        ...(sources ? [{ OR: sources.map((source) => ({ leadSource: { contains: source, mode: 'insensitive' as const } })) }] : []),
      ],
    };
    return {
      actions,
      date,
      people,
      peopleIds,
      unrestricted: scope.unrestricted,
      scopeLevel: scope.level,
      personIds,
      leadScope,
      leadFilter,
      panelScope,
      activity,
      applied: { date: date.label, person: personName, stage: stages?.join(', ') ?? null, source: sources?.join(', ') ?? null, activity: activityLabel },
    };
  }

  /** The shared filter bar's choices, all computed on the server inside the caller's evaluated scope. */
  async options(user: any, action: SalesCrmAction = 'dashboard.analytics.view') {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    if (!actions.includes(action)) throw new ForbiddenException(REFUSED);
    const scope = await this.analytics.scopePeople(user);
    const leadScope = narrowToReporting(await this.access.buildLeadWhereForUser({}, user, { includeGrants: false }), user, await peerTeamUserIds(this.prisma, user));
    const sourceRows = await this.prisma.lead.groupBy({ by: ['leadSource'], where: leadScope });
    const sources = new Map<string, string>();
    for (const row of sourceRows) for (const source of sourcesOf(row.leadSource)) if (!sources.has(source.toLocaleLowerCase('en-US'))) sources.set(source.toLocaleLowerCase('en-US'), source);
    return {
      scopeLevel: scope.level,
      people: scope.people.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
      stages: [...ANALYTICS_STAGES],
      activityTypes: [...REPORT_ACTIVITY_TYPES],
      sources: [...sources.values()].sort((a, b) => a.localeCompare(b)),
      datePresets: Object.entries(DATE_PRESET_LABELS).map(([key, label]) => ({ key, label })),
    };
  }

  // ── team Dashboard ───────────────────────────────────────────────────────

  async dashboard(query: TeamFilterQueryDto, user: any) {
    const ctx = await this.context(query, user);
    const [kpis, panels] = await Promise.all([this.kpis(ctx), ctx.date.status === 'ok' ? this.panels(ctx, user) : Promise.resolve(null)]);
    return {
      snapshotAt: new Date().toISOString(),
      scopeLevel: ctx.scopeLevel,
      range: this.rangeOut(ctx.date),
      filters: ctx.applied,
      kpis,
      panels,
    };
  }

  /**
   * The four cards. Total, Active and Overdue ignore the filter bar (current scoped inventory). New Leads follows ONLY the Date filter
   * (owner decision 2026-12-07; whether Person / Stage / Source should also apply to it is open); Activity Type changes none of them. Each card carries the exact Leads-page
   * parameters that reproduce it (`inScope` keeps the Leads list to the same scope).
   */
  private async kpis(ctx: TeamContext) {
    const now = new Date();
    const count = (where: Prisma.LeadWhereInput) => this.prisma.lead.count({ where: { AND: [ctx.leadScope, where] } });
    const created = ctx.date.status === 'ok' ? { createdAt: { gte: ctx.date.fromInstant, lt: ctx.date.toExclusive } } : null;
    const [total, active, newLeads, overdue] = await Promise.all([
      count({}),
      count(LEAD_KPI_CONDITIONS.activeLeads as unknown as Prisma.LeadWhereInput),
      created ? count(created) : Promise.resolve(null),
      count(overdueFollowupLeadCondition(now) as Prisma.LeadWhereInput),
    ]);
    const leads = (params: Record<string, string>) => ({ inScope: '1', ...params });
    return {
      totalLeads: { value: total, drill: leads({}), confirmed: INVENTORY_DEFINITION_CONFIRMED },
      activeLeads: { value: active, drill: leads({ kpi: 'active' }), confirmed: ACTIVE_LEADS_DEFINITION_CONFIRMED && INVENTORY_DEFINITION_CONFIRMED },
      newLeads: ctx.date.status === 'ok'
        ? { value: newLeads, drill: leads({ createdFrom: ctx.date.from, createdTo: ctx.date.to }), confirmed: true, period: ctx.date.label }
        : { value: null, drill: null, confirmed: true, period: ctx.date.label, pending: true },
      overdueFollowups: { value: overdue, drill: leads({ overdueFollowups: '1' }), confirmed: OVERDUE_DEFINITION_CONFIRMED },
    };
  }

  private inRange(ctx: TeamContext, field: string): any {
    if (ctx.date.status !== 'ok') return { id: { in: [] } };
    return { [field]: { gte: ctx.date.fromInstant, lt: ctx.date.toExclusive } };
  }

  /** People the work panels may name: the Person filter, else everyone in the evaluated scope. */
  private actorWhere(ctx: TeamContext, field: string): any {
    if (ctx.personIds) return { [field]: { in: ctx.personIds } };
    return ctx.unrestricted ? { [field]: { not: null } } : { [field]: { in: [...ctx.peopleIds] } };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!unique.length) return new Map();
    const rows = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } } });
    return new Map(rows.map((row) => [row.id, nameOf(row)]));
  }

  private directory(ctx: TeamContext): Person[] {
    return ctx.personIds ? ctx.people.filter((person) => ctx.personIds!.includes(person.id)) : ctx.people;
  }

  /**
   * Leads by Person (owner 2026-12-11): the leads each person OWNS, every stage (Closed and Invalid included), created in the period,
   * inside the Stage and Source filters: the same leads the Leads page lists for that Lead Owner.
   */
  private ownedLeadWhere(ctx: TeamContext, subject?: string | null): Prisma.LeadWhereInput {
    return { AND: [ctx.leadFilter, this.inRange(ctx, 'createdAt'),
      ctx.personIds ? { ownerId: { in: ctx.personIds } } : {},
      subject !== undefined ? { ownerId: subject } : {}] };
  }

  /**
   * The Lead Stage Change Report and Activity Report context for the Dashboard's filters (owner 2026-12-11: the person panels run the
   * reports' own code). The Dashboard date is the report's Date Range; Lead Created is All time; Source applies; Person is the report's
   * Lead Owner on Stage Changes and the person who did the work on Activities; Stage applies to Activities (the lead's current stage) and
   * not to Stage Changes, whose report filters by From/To stage instead.
   */
  private reportContext(ctx: Pick<TeamContext, 'actions' | 'date' | 'people' | 'peopleIds' | 'scopeLevel' | 'panelScope'>, user: any, filters: LeadReportContext['filters']): LeadReportContext {
    if (ctx.date.status !== 'ok') throw new Error('Report range unavailable');
    const activity: ReportPeriod = { bounded: true, preset: ctx.date.preset as any, label: ctx.date.label, from: ctx.date.from, to: ctx.date.to, fromInstant: ctx.date.fromInstant, toExclusive: ctx.date.toExclusive, timezone: ctx.date.timezone };
    const created: ReportPeriod = { bounded: false, preset: 'all-time', label: 'All time', timezone: ctx.date.timezone };
    return { user, actions: ctx.actions, people: ctx.people, peopleIds: ctx.peopleIds, scopeLevel: ctx.scopeLevel, leadScope: ctx.panelScope, created, activity, filters };
  }

  private sourceList(ctx: TeamContext): string[] | undefined {
    return filterList(ctx.applied.source) ?? undefined;
  }

  /** Stage Changes by Person = the Lead Stage Change Report's transitions (owner at the time, creations included). */
  private async reportTransitions(ctx: TeamContext, user: any) {
    const { transitions } = await this.reports.stageChangeData(this.reportContext(ctx, user, { ownerIds: ctx.personIds ?? undefined, sources: this.sourceList(ctx) }));
    return transitions;
  }

  /** Activities by Person = the Activity Report's entries (every kind of work, by who did it). */
  private async reportActivities(ctx: TeamContext, user: any) {
    const { events } = await this.reports.activityEvents(this.reportContext(ctx, user, { ...ctx.activity, stages: filterList(ctx.applied.stage) ?? undefined, sources: this.sourceList(ctx) }));
    return ctx.personIds ? events.filter((event) => event.createdById && ctx.personIds!.includes(event.createdById)) : events;
  }

  private async panels(ctx: TeamContext, user: any) {
    const created = this.inRange(ctx, 'createdAt');
    const owner = ctx.personIds ? { ownerId: { in: ctx.personIds } } : {};
    const [byOwner, byStage, calls, newLeads, transitions, activities] = await Promise.all([
      this.prisma.lead.groupBy({ by: ['ownerId'], where: this.ownedLeadWhere(ctx), _count: { _all: true } }),
      // Lead Funnel (owner 2026-12-14): the same leads as Leads by Person (owned, created in the period, every stage), by current stage.
      this.prisma.lead.groupBy({ by: ['leadStage'], where: this.ownedLeadWhere(ctx), _count: { _all: true } }),
      this.callRows(ctx),
      this.newLeadRows(ctx, 0, 10),
      this.reportTransitions(ctx, user),
      this.reportActivities(ctx, user),
    ]);
    const owners = new Map(byOwner.map((row) => [row.ownerId, { count: row._count._all }]));
    const directory = this.directory(ctx);
    const ownerNames = await this.names(byOwner.map((row) => row.ownerId));

    const callTally = new Map<string | null, { count: number; leads: number; extra: Record<string, number> }>();
    for (const row of calls) {
      const entry = callTally.get(row.createdById) ?? { count: 0, leads: 0, extra: { planned: 0, pending: 0 } };
      if (row.plannedInPeriod) entry.extra.planned++;
      if (row.doneInPeriod) entry.count++;
      if (row.plannedInPeriod && !isDoneCall(row)) entry.extra.pending++;
      callTally.set(row.createdById, entry);
    }
    const callNames = await this.names([...callTally.keys()]);
    // Stage changes: the owner at the time; Leads = the leads changed, as in the Lead Stage Change Report.
    const transitionTally = new Map<string | null, { count: number; leads: number }>();
    const leadsByOwner = new Map<string | null, Set<string>>();
    for (const row of transitions) {
      const key = row.ownerKey === NONE ? null : row.ownerKey;
      const entry = transitionTally.get(key) ?? { count: 0, leads: 0 };
      entry.count++;
      const set = leadsByOwner.get(key) ?? new Set<string>();
      set.add(row.leadId);
      leadsByOwner.set(key, set);
      entry.leads = set.size;
      transitionTally.set(key, entry);
    }
    // Activities: who did the work; Leads = unique leads, as in the Activity Report.
    const activityTally = tally(activities, (row) => row.createdById, (row) => row.leadId);
    const workNames = await this.names([...transitionTally.keys(), ...activityTally.keys()]);
    const activityLeads = new Set(activities.map((row) => row.leadId)).size;

    return {
      leadsByPerson: { basis: 'Leads created in the period, by lead owner, every stage', rows: personRows(directory, owners, ownerNames), total: byOwner.reduce((sum, row) => sum + row._count._all, 0) },
      funnel: { basis: 'Leads created in the period, by current stage (counts only)', rows: stageRows(new Map(byStage.map((row) => [row.leadStage, row._count._all]))) },
      callsByPerson: {
        basis: 'Every scheduled call and follow-up, by assignee. Planned: due in the period, or in the 7 days before it and not yet done; done by completion date',
        rows: personRows(directory, callTally, callNames),
        done: calls.filter((row) => row.doneInPeriod).length,
        planned: calls.filter((row) => row.plannedInPeriod).length,
      },
      newLeads: { basis: 'Leads created in the period, by creator', total: newLeads.total, rows: newLeads.records, byCreator: newLeads.byCreator },
      stageChanges: { basis: 'Lead Stage Change Report: stage changes and creations in the period, by the lead owner at the time', rows: personRows(directory, transitionTally, workNames), total: transitions.length },
      activities: {
        basis: 'Activity Report: every kind of work on a lead in the period, by who did it',
        rows: personRows(directory, activityTally, workNames),
        total: activities.length,
        leads: activityLeads,
        label: activitiesAcrossLeads(activities.length, activityLeads),
      },
    };
  }

  // ── shared row readers (one predicate for a count and its popup) ───────────

  /** Union of scheduled and completed calls, with independent date flags; each follow-up occurs once. */
  private async callRows(ctx: TeamContext, subject?: string | null) {
    if (ctx.date.status !== 'ok') return [];
    const due = { dueAt: { gte: carryOverStart(ctx.date.fromInstant), lt: ctx.date.toExclusive } };
    const rows = await this.prisma.followUp.findMany({
      where: { AND: [{ lead: ctx.leadFilter }, { OR: [due, this.inRange(ctx, 'completedAt')] }, subject !== undefined ? { createdById: subject } : this.actorWhere(ctx, 'createdById')] },
      select: { id: true, leadId: true, type: true, nextAction: true, status: true, dueAt: true, completedAt: true, createdById: true, lead: { select: { company: true, poc: true } } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
    return rows.filter((row) => isPlannedCall(row)).map((row) => {
      if (ctx.date.status !== 'ok') throw new Error('Call range unavailable');
      const flags = callPeriodFlags(row, ctx.date.fromInstant, ctx.date.toExclusive);
      return { ...row, plannedInPeriod: flags.planned, doneInPeriod: flags.done };
    }).filter((row) => row.plannedInPeriod || row.doneInPeriod);
  }

  /** Genuine stage transitions in the period by the actors in view. */
  private async transitionRows(ctx: TeamContext, subject?: string | null) {
    const rows = await this.prisma.leadActivity.findMany({
      where: { AND: [{ activityType: { in: [...STAGE_CHANGE_TYPES] } }, this.inRange(ctx, 'occurredAt'), { lead: ctx.leadFilter }, subject !== undefined ? { createdById: subject } : this.actorWhere(ctx, 'createdById')] },
      select: { id: true, leadId: true, previousStage: true, newStage: true, occurredAt: true, createdById: true, lead: { select: { company: true, poc: true, leadStage: true } } },
      orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
    });
    return rows.filter((row) => isGenuineTransition(row.previousStage, row.newStage));
  }

  /** Manually recorded activities in the period by the actors in view. */
  private async activityRows(ctx: TeamContext, subject?: string | null) {
    const rows = await this.prisma.leadActivity.findMany({
      where: { AND: [this.inRange(ctx, 'occurredAt'), { lead: ctx.leadFilter }, subject !== undefined ? { createdById: subject } : this.actorWhere(ctx, 'createdById')] },
      select: { id: true, leadId: true, activityType: true, occurredAt: true, createdById: true, lead: { select: { company: true, poc: true } } },
      orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
    });
    return rows.filter((row) => isManualActivity(row.activityType));
  }

  /** New leads in the period, credited to the creator (the earliest creation activity when the lead has no creator recorded). */
  private async newLeadRows(ctx: TeamContext, offset: number, limit: number, subject?: string | null) {
    const creator = subject !== undefined ? { createdById: subject } : ctx.personIds ? { createdById: { in: ctx.personIds } } : {};
    const where: Prisma.LeadWhereInput = { AND: [ctx.leadFilter, this.inRange(ctx, 'createdAt'), creator] };
    const [total, grouped, rows] = await Promise.all([
      this.prisma.lead.count({ where }),
      this.prisma.lead.groupBy({ by: ['createdById'], where, _count: { _all: true } }),
      this.prisma.lead.findMany({ where, select: { id: true, company: true, poc: true, createdAt: true, createdById: true, ownerId: true, leadStage: true, leadSource: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: offset, take: limit }),
    ]);
    const missing = rows.filter((row) => !row.createdById).map((row) => row.id);
    const fallback = new Map<string, string>();
    if (missing.length) {
      const found = await this.prisma.leadActivity.findMany({ where: { leadId: { in: missing }, activityType: { in: [...LEAD_CREATED_ACTIVITY_TYPES] }, createdById: { not: null } }, select: { leadId: true, createdById: true }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });
      for (const row of found) if (!fallback.has(row.leadId) && row.createdById) fallback.set(row.leadId, row.createdById);
    }
    const names = await this.names([...rows.flatMap((row) => [row.createdById, row.ownerId, fallback.get(row.id)]), ...grouped.map((row) => row.createdById)]);
    return {
      total,
      byCreator: grouped.map((row) => ({ personId: row.createdById, personName: row.createdById ? names.get(row.createdById) ?? 'Former member' : 'Not recorded', count: row._count._all }))
        .sort((a, b) => b.count - a.count || a.personName.localeCompare(b.personName)),
      records: rows.map((row) => {
        const creatorId = row.createdById ?? fallback.get(row.id) ?? null;
        return {
          leadId: row.id, lead: pocName(row.poc), company: row.company, createdAt: row.createdAt.toISOString(),
          creator: creatorId ? names.get(creatorId) ?? 'Former member' : 'Not recorded',
          owner: row.ownerId ? names.get(row.ownerId) ?? 'Former member' : 'Unassigned',
          stage: row.leadStage, source: row.leadSource ?? '',
        };
      }),
    };
  }

  // ── popups ────────────────────────────────────────────────────────────────

  /**
   * The records behind one panel row, under the panel's own predicate and the same filters, so the popup always matches the count.
   * `subjectId` is the clicked person (validated: the Person filter, a person of the evaluated scope, a former owner the panel itself
   * names, or `unassigned`); `subjectStage` is a funnel row.
   */
  async records(panelParam: string, query: TeamRecordsQueryDto, user: any) {
    const panel = TEAM_PANELS.find((candidate) => candidate === panelParam);
    if (!panel) throw new NotFoundException(REFUSED);
    const { subjectId, subjectStage, measure, offset: rawOffset, ...filters } = query;
    const ctx = await this.context(filters, user);
    if (ctx.date.status !== 'ok') return { panel, status: 'pending', range: this.rangeOut(ctx.date), total: 0, records: [] };
    const offset = rawOffset ?? 0;
    const subject = subjectId === undefined ? undefined : subjectId === 'unassigned' ? null : subjectId;
    if (typeof subject === 'string') {
      if (ctx.personIds && !ctx.personIds.includes(subject)) throw new ForbiddenException(FILTER_REFUSED);
      // The work panels (calls, stage changes, activities) only ever name people of the evaluated scope, so any other person there is
      // a tampered value and is refused. The lead panels may name a former owner or creator; their rows are still read inside the
      // caller's lead scope, so nothing outside it can be reached through the person.
      if (!ctx.unrestricted && !ctx.peopleIds.has(subject) && !OWNER_PANELS.has(panel)) throw new ForbiddenException(FILTER_REFUSED);
    }
    const page = <T>(rows: T[]) => ({ total: rows.length, records: rows.slice(offset, offset + RECORD_PAGE), offset, pageSize: RECORD_PAGE });
    const out = (body: Record<string, unknown>) => ({ panel, status: 'ok', range: this.rangeOut(ctx.date), filters: ctx.applied, ...body });

    switch (panel) {
      case 'leads-by-person':
      case 'funnel': {
        const where: Prisma.LeadWhereInput = panel === 'leads-by-person' ? this.ownedLeadWhere(ctx, subject)
          : { AND: [this.ownedLeadWhere(ctx, subject), subjectStage ? { leadStage: subjectStage } : {}] };
        const [total, rows] = await Promise.all([
          this.prisma.lead.count({ where }),
          this.prisma.lead.findMany({ where, select: { id: true, company: true, poc: true, leadStage: true, entryType: true, createdAt: true, ownerId: true, createdById: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: offset, take: RECORD_PAGE }),
        ]);
        const names = await this.names(rows.flatMap((row) => [row.ownerId, row.createdById]));
        return out({ total, offset, pageSize: RECORD_PAGE, records: rows.map((row) => ({ leadId: row.id, lead: pocName(row.poc), company: row.company, addedThrough: row.entryType === 'LINKEDIN' ? 'Add LinkedIn Lead' : 'Add Lead', stage: row.leadStage, createdAt: row.createdAt.toISOString(), owner: row.ownerId ? names.get(row.ownerId) ?? 'Former member' : 'Unassigned', creator: row.createdById ? names.get(row.createdById) ?? 'Former member' : 'Not recorded' })) });
      }
      case 'calls-by-person': {
        const rows = await this.callRows(ctx, subject);
        const done = rows.filter((row) => row.doneInPeriod).length;
        return out({
          done, planned: rows.filter((row) => row.plannedInPeriod).length, pending: rows.filter((row) => row.plannedInPeriod && !isDoneCall(row)).length,
          ...page(rows.filter((row) => (measure === 'done' ? row.doneInPeriod : measure === 'planned' ? row.plannedInPeriod : true)).map((row) => ({
            id: row.id, leadId: row.leadId, lead: pocName(row.lead.poc), company: row.lead.company, description: row.nextAction?.trim() || row.type,
            scheduledAt: row.dueAt?.toISOString() ?? null, status: isDoneCall(row) ? 'Done' : row.status, completedAt: row.completedAt?.toISOString() ?? null,
          }))),
        });
      }
      case 'new-leads': {
        const result = await this.newLeadRows(ctx, offset, RECORD_PAGE, subject);
        return out({ total: result.total, offset, pageSize: RECORD_PAGE, records: result.records });
      }
      case 'stage-changes': {
        // The Lead Stage Change Report's own entries for the clicked owner (creations included), newest first.
        const rows = (await this.reportTransitions(ctx, user)).filter((row) => subject === undefined || (row.ownerKey === NONE ? null : row.ownerKey) === subject);
        if (measure === 'leads') return out(await this.leadsBehind(rows, offset));
        const cut = rows.slice(offset, offset + RECORD_PAGE);
        const leads = await this.leadLabels(cut.map((row) => row.leadId));
        return out({ total: rows.length, offset, pageSize: RECORD_PAGE, records: cut.map((row) => ({
          id: row.id, leadId: row.leadId, lead: pocName(leads.get(row.leadId)?.poc), company: leads.get(row.leadId)?.company ?? '',
          previousStage: row.previousStage || (row.creation ? 'New lead' : ''), newStage: row.newStage, currentStage: leads.get(row.leadId)?.leadStage ?? '', changedAt: row.occurredAt.toISOString(),
        })) });
      }
      case 'activities': {
        // The Activity Report's own entries for the clicked person, newest first.
        const rows = (await this.reportActivities(ctx, user)).filter((row) => subject === undefined || row.createdById === subject);
        if (measure === 'leads') return out(await this.leadsBehind(rows, offset));
        const cut = rows.slice(offset, offset + RECORD_PAGE);
        const leads = await this.leadLabels(cut.map((row) => row.leadId));
        return out({ label: activitiesAcrossLeads(rows.length, new Set(rows.map((row) => row.leadId)).size), activities: rows.length,
          total: rows.length, offset, pageSize: RECORD_PAGE,
          records: cut.map((row) => ({ id: row.id, leadId: row.leadId, lead: pocName(leads.get(row.leadId)?.poc), company: leads.get(row.leadId)?.company ?? '', activityType: row.activityType, occurredAt: row.occurredAt.toISOString() })) });
      }
    }
  }

  /** The Leads column's popup: each lead behind the entries once, with how many entries it has and the latest one. Entries come newest first. */
  private async leadsBehind(rows: ReadonlyArray<{ leadId: string; occurredAt: Date }>, offset: number) {
    const byLead = new Map<string, { entries: number; lastAt: Date }>();
    for (const row of rows) {
      const entry = byLead.get(row.leadId);
      if (entry) entry.entries++;
      else byLead.set(row.leadId, { entries: 1, lastAt: row.occurredAt });
    }
    const cut = [...byLead].slice(offset, offset + RECORD_PAGE);
    const leads = await this.leadLabels(cut.map(([id]) => id));
    return { total: byLead.size, offset, pageSize: RECORD_PAGE, records: cut.map(([id, value]) => ({
      leadId: id, lead: pocName(leads.get(id)?.poc), company: leads.get(id)?.company ?? '', currentStage: leads.get(id)?.leadStage ?? '', entries: value.entries, lastAt: value.lastAt.toISOString(),
    })) };
  }

  /** POC, company and current stage of the leads on one popup page. */
  private async leadLabels(ids: string[]) {
    if (!ids.length) return new Map<string, { poc: string; company: string; leadStage: string }>();
    const rows = await this.prisma.lead.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, poc: true, company: true, leadStage: true } });
    return new Map(rows.map((row) => [row.id, row]));
  }

  // ── reports ───────────────────────────────────────────────────────────────

  catalogue(user: any) {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    if (!actions.includes('dashboard.reports.view')) throw new ForbiddenException(REFUSED);
    return { reports: ANALYTICS_REPORTS };
  }

  async report(slug: string, query: ReportQueryDto, user: any) {
    if (!user?.salesCrmEntitlement?.actions?.includes('dashboard.reports.view')) throw new ForbiddenException(REFUSED);
    const definition = reportBySlug(slug);
    if (!definition) throw new NotFoundException('Report not found');
    const { basis, offset: rawOffset, ...filters } = query;
    const ctx = await this.context(filters, user, 'dashboard.reports.view');
    const offset = rawOffset ?? 0;
    const base = { report: definition, snapshotAt: new Date().toISOString(), scopeLevel: ctx.scopeLevel, range: this.rangeOut(ctx.date), filters: ctx.applied };
    if (definition.status === 'pending') return { ...base, status: 'pending' as const };
    const usesDate = !['leads-no-task', 'lead-stages', 'pipeline'].includes(definition.slug);
    if (usesDate && ctx.date.status !== 'ok') return { ...base, status: 'date-pending' as const };
    const data = await this.reportData(definition, ctx, basis ?? 'scheduled', offset);
    return { ...base, status: definition.status === 'partial' ? ('partial' as const) : ('ok' as const), dateApplied: usesDate, ...data };
  }

  private async reportData(definition: ReportDefinition, ctx: TeamContext, basis: 'scheduled' | 'completed' | 'overdue', offset: number) {
    const page = <T>(rows: T[]) => ({ total: rows.length, records: rows.slice(offset, offset + RECORD_PAGE), offset, pageSize: RECORD_PAGE });
    const directory = this.directory(ctx);
    const ownerFilter = ctx.personIds ? { ownerId: { in: ctx.personIds } } : {};
    switch (definition.slug) {
      case 'activity': {
        const rows = await this.activityRows(ctx);
        const people = tally(rows, (row) => row.createdById, (row) => row.leadId);
        const names = await this.names([...people.keys()]);
        const types = tally(rows, (row) => row.activityType.trim(), (row) => row.leadId);
        const leads = new Set(rows.map((row) => row.leadId)).size;
        return {
          summary: { activities: rows.length, leads, label: activitiesAcrossLeads(rows.length, leads) },
          byPerson: personRows(directory, people, names),
          byType: [...types].map(([type, value]) => ({ type, count: value.count, leads: value.leads })).sort((a, b) => b.count - a.count || String(a.type).localeCompare(String(b.type))),
          ...page(rows.map((row) => ({ id: row.id, leadId: row.leadId, lead: pocName(row.lead.poc), company: row.lead.company, type: row.activityType, actor: row.createdById ? names.get(row.createdById) ?? 'Former member' : 'Not recorded', occurredAt: row.occurredAt.toISOString() }))),
        };
      }
      case 'stage-changes': {
        const rows = await this.transitionRows(ctx);
        const people = tally(rows, (row) => row.createdById, (row) => row.leadId);
        const names = await this.names([...people.keys()]);
        const pairs = tally(rows, (row) => `${row.previousStage?.trim()} → ${row.newStage?.trim()}`, (row) => row.leadId);
        const leads = new Set(rows.map((row) => row.leadId)).size;
        return {
          summary: { transitions: rows.length, leads, label: `${rows.length} ${rows.length === 1 ? 'stage change' : 'stage changes'} across ${leads} ${leads === 1 ? 'lead' : 'leads'}` },
          byPerson: personRows(directory, people, names),
          byTransition: [...pairs].map(([pair, value]) => ({ transition: pair, count: value.count, leads: value.leads })).sort((a, b) => b.count - a.count || String(a.transition).localeCompare(String(b.transition))),
          ...page(rows.map((row) => ({ id: row.id, leadId: row.leadId, lead: pocName(row.lead.poc), company: row.lead.company, previousStage: row.previousStage, newStage: row.newStage, currentStage: row.lead.leadStage, actor: row.createdById ? names.get(row.createdById) ?? 'Former member' : 'Not recorded', changedAt: row.occurredAt.toISOString() }))),
        };
      }
      case 'new-leads': {
        const result = await this.newLeadRows(ctx, offset, RECORD_PAGE);
        return { summary: { leads: result.total }, byCreator: result.byCreator, total: result.total, records: result.records, offset, pageSize: RECORD_PAGE };
      }
      case 'lead-stages':
      case 'pipeline': {
        // Current snapshot: no date window. Person = owner.
        const found = await this.prisma.lead.findMany({ where: { AND: [ctx.leadFilter, ownerFilter] }, select: { id: true, leadStage: true } });
        const counts = new Map<string, number>();
        for (const row of found) counts.set(row.leadStage, (counts.get(row.leadStage) ?? 0) + 1);
        const stages = stageRows(counts);
        const total = stages.reduce((sum, row) => sum + row.leads, 0);
        if (definition.slug === 'lead-stages') return { summary: { leads: total }, byStage: stages.map((row) => ({ ...row, percent: total ? Math.round((row.leads / total) * 1000) / 10 : 0 })) };
        return {
          summary: { leads: total },
          byGroup: FUNNEL_GROUPS.map(([label, members, meaning]) => ({ group: label, meaning, stages: [...members], leads: members.reduce((sum, stage) => sum + (counts.get(stage) ?? 0), 0) })),
          pendingMeasures: definition.openQuestions,
        };
      }
      case 'sources': {
        const rows = await this.prisma.lead.findMany({ where: { AND: [ctx.leadFilter, this.inRange(ctx, 'createdAt'), ownerFilter] }, select: { id: true, leadSource: true } });
        const counts = new Map<string, { label: string; leads: number }>();
        for (const row of rows) {
          const sources = sourcesOf(row.leadSource);
          for (const source of sources.length ? sources : ['No source']) {
            const key = source.toLocaleLowerCase('en-US');
            const entry = counts.get(key) ?? { label: source, leads: 0 };
            entry.leads++;
            counts.set(key, entry);
          }
        }
        return { summary: { leads: rows.length }, bySource: [...counts.values()].map(({ label, leads }) => ({ source: label, leads })).sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source)) };
      }
      case 'leads-no-task': {
        // Owner 2026-12-09: the lead is still at Created and nothing was done on it after creation: no stage change, activity, follow-up
        // or requirement, ever; only the automatic creation entry. Snapshot. Same rule as the dashboard card (AnalyticsService.leadsWithNoTask).
        const where: Prisma.LeadWhereInput = {
          AND: [ctx.leadFilter, ownerFilter, { leadStage: { equals: 'Created', mode: 'insensitive' } }, { followups: { none: {} } }, { requirements: { none: {} } }, { activities: { none: { activityType: { notIn: [...LEAD_CREATED_ACTIVITY_TYPES] } } } }],
        };
        const [total, rows] = await Promise.all([
          this.prisma.lead.count({ where }),
          this.prisma.lead.findMany({ where, select: { id: true, company: true, poc: true, leadStage: true, ownerId: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], skip: offset, take: RECORD_PAGE }),
        ]);
        const names = await this.names(rows.map((row) => row.ownerId));
        return { summary: { leads: total }, total, offset, pageSize: RECORD_PAGE, records: rows.map((row) => ({ leadId: row.id, lead: pocName(row.poc), company: row.company, stage: row.leadStage, owner: row.ownerId ? names.get(row.ownerId) ?? 'Former member' : 'Unassigned', createdAt: row.createdAt.toISOString() })) };
      }
      case 'follow-ups': {
        const now = new Date();
        const cutoff = getFollowupOverdueCutoff(now);
        const dateWhere = basis === 'completed' ? { AND: [this.inRange(ctx, 'completedAt'), { status: 'Completed' }] } : this.inRange(ctx, 'dueAt');
        const rows = await this.prisma.followUp.findMany({
          where: { AND: [{ lead: ctx.leadFilter }, dateWhere, this.actorWhere(ctx, 'createdById')] },
          select: { id: true, leadId: true, type: true, status: true, dueAt: true, completedAt: true, createdById: true, lead: { select: { company: true, poc: true } } },
          orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        });
        const withState = rows.map((row) => ({ row, state: followupState(row, cutoff) })).filter(({ state }) => (basis === 'overdue' ? state === 'overdue' : state !== 'cancelled'));
        const states = { planned: withState.length, pending: 0, completed: 0, overdue: 0 };
        for (const { state } of withState) if (state !== 'cancelled') states[state]++;
        const people = tally(withState, ({ row }) => row.createdById, ({ row }) => row.leadId);
        const names = await this.names([...people.keys()]);
        return {
          basis,
          summary: states,
          byPerson: personRows(directory, people, names),
          ...page(withState.map(({ row, state }) => ({ id: row.id, leadId: row.leadId, lead: pocName(row.lead.poc), company: row.lead.company, type: row.type, dueAt: row.dueAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null, state, assignee: row.createdById ? names.get(row.createdById) ?? 'Former member' : 'Not recorded' }))),
        };
      }
      default:
        return {};
    }
  }

  private rangeOut(date: ResolvedDateFilter) {
    return date.status === 'ok'
      ? { status: 'ok' as const, preset: date.preset, label: date.label, from: date.from, to: date.to, toExclusive: date.toExclusive.toISOString(), timezone: date.timezone }
      : { status: 'pending' as const, preset: date.preset, label: date.label, timezone: date.timezone, message: 'Definition pending owner confirmation' };
  }
}
