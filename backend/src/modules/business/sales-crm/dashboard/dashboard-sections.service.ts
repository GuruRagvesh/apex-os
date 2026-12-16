import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { SALES_CRM_ERROR } from '../access/sales-crm-access.constants';
import { AnalyticsService } from '../analytics/analytics.service';
import { AnalyticsQueryDto } from '../analytics/dto/analytics-query.dto';
import { ANALYTICS_STAGES } from '../analytics/analytics.constants';
import { analyticsTimezone } from '../analytics/analytics-time';
import { SalesCrmExportsService } from '../exports/sales-crm-exports.service';
import { DashboardService } from './dashboard.service';
import { DashboardMode } from './dashboard.constants';
import { DashboardQueryDto } from './dto/dashboard-query.dto';
import {
  DASHBOARD_PERIODS,
  DashboardRangeError,
  DashboardSection,
  MAIN_FILTER_KEYS,
  ResolvedRange,
  dashboardCapabilities,
  defaultGroupBy,
  isDashboardSection,
  resolveDashboardRange,
  resolveDashboardRanges,
  SALES_ANALYTICS_DEPARTMENTS,
  salesDepartmentIndex,
  servedSections,
} from './dashboard-sections';
import {
  activitySection,
  dashboardSection,
  dataHealthSection,
  exportCsv,
  exportTables,
  followupSection,
  leadsFollowupSection,
  leadsSection,
  requirementsClientsSection,
  revenueSection,
  trainersSection,
} from './dashboard-section-payloads';
import { TrainersService } from '../trainers/trainers.service';
import type { TimeBucket } from '../analytics/analytics-activity';
import { DashboardActionListQueryDto, DashboardDrilldownQueryDto, DashboardExportQueryDto, DashboardSectionQueryDto } from './dto/dashboard-section-query.dto';
import { resolvePeriod } from '../analytics/analytics-time';
import {
  ACTION_CATEGORIES,
  ActionCategory,
  DASHBOARD_TZ,
  REQUIREMENT_PENDING_WINDOW_MS,
  byDueThenId,
  byNewestThenId,
  chartBuckets,
  fillBuckets,
  followupCategory,
  isOpenFollowup,
  isPendingRequirement,
  kolkataToday,
  pageAfter,
  transitionCounts,
} from './dashboard-overview';

/** A row of Today's Action Board (safe fields only; `at` is the sort key and never leaves the server). */
export interface ActionRow {
  id: string;
  at: Date;
  kind: 'followup' | 'requirement';
  title: string;
  detail: string;
  company: string;
  poc: string;
  /** The lead's phone and email, empty when not recorded or not visible to the viewer (the Leads screen's contact rule). */
  phone: string;
  email: string;
  leadId: string | null;
  stage: string | null;
  status: string;
  dueAt?: string;
  createdAt?: string;
  /** Planned Calls: the follow-up was marked done (it stays on the list with a green "✓ Done"). */
  done?: boolean;
}
export const ACTION_PAGE_MAX = 50;
const localDay = (instant: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: DASHBOARD_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
import { DASHBOARD_DRILLDOWN_KINDS } from '../analytics/analytics.service';

/**
 * Leads by Department (2026-12-01): leads created in the period, by the CURRENT owner's department, one slice for each sales department
 * the viewer's scope reaches (in SALES_ANALYTICS_DEPARTMENTS order). Leads with no owner or owned in another department belong to
 * neither slice; they are reported as `leadsOutsideSalesDepartments`, never folded into a slice. Everything else is passed through.
 */
export function visualsWithDepartments<T extends { createdByOwnerDepartment: Array<{ departmentId: string | null; departmentName: string | null; leads: number }> }>(visuals: T, scopeDepartments: Array<{ id: string; name: string }>) {
  const { createdByOwnerDepartment, ...rest } = visuals;
  const slices = SALES_ANALYTICS_DEPARTMENTS.map(() => 0);
  let outside = 0;
  for (const row of createdByOwnerDepartment) {
    const index = row.departmentId ? salesDepartmentIndex({ id: row.departmentId, name: row.departmentName }) : -1;
    if (index >= 0) slices[index] += row.leads; else outside += row.leads;
  }
  const leadsByDepartment = SALES_ANALYTICS_DEPARTMENTS.flatMap((department, index) => {
    const authorized = scopeDepartments.find((candidate) => salesDepartmentIndex(candidate) === index);
    return authorized ? [{ departmentId: authorized.id, departmentName: authorized.name || department.name, leads: slices[index] }] : [];
  });
  return { ...rest, leadsByDepartment, leadsOutsideSalesDepartments: outside };
}

/** One message for every refused section or filter, so a refusal never tells whether a section, a person or a department exists. */
const SECTION_REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This report is not part of your Sales CRM access' };
const FILTER_REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This filter is outside your Sales CRM access' };

interface SectionContext {
  section: DashboardSection;
  actions: string[];
  range: ResolvedRange;
  ranges: Array<{ from: string; to: string }>;
  groupBy: 'day' | 'week' | 'month';
  /** Owner-attributed lead filters (lead counts, stages, sources, companies, data health, pipeline). */
  leadQuery: AnalyticsQueryDto;
  /** Actor-attributed filters (new leads by creator; stage changes, calls, meetings, follow-ups and won deals by the person who did them). */
  workQuery: AnalyticsQueryDto;
  /** The person filter selection; null when no person was selected. */
  people: Set<string> | null;
  scopeLevel: string;
  applied: Record<string, string | null>;
  /** The one person the main Dashboard blocks show: the validated Person filter, else the signed-in user. */
  blockPersonId?: string;
  /** Department and Company / Lead filters used by Today's Action Board besides Person. */
  boardFilters: { departmentId?: string; companyKey?: string };
  /** The sales departments (SALES_ANALYTICS_DEPARTMENTS) the viewer's scope reaches. */
  scopeDepartments: Array<{ id: string; name: string }>;
}

/**
 * The unified Sales Analytics Dashboard (2026-11-25), strictly read-only apart from the export log. It composes the existing
 * Dashboard (D01-D13) and Analytics (A01-A13) calculations; it holds no formula of its own beyond shaping (`dashboard-section-payloads`).
 *
 * Authority, every time, on the server:
 *   - active CRM membership and workspace access (the guard), then the section's typed action (`SECTION_ACTION`);
 *   - the main filters only for people holding `dashboard.analytics.view`; anyone else sending one is refused, so a hidden parameter
 *     can neither widen nor narrow their own-data view, and they always see their lifetime totals;
 *   - Person must be inside the caller's effective scope (ACTIVE members only), otherwise the same refusal;
 *   - record scope always comes from the entitlement (`SalesAccessService`), never from the request;
 *   - money keeps the `deals.amount.view` / own-lead rule (null = hidden), and outside Revenue appears only for `dashboard.revenue.view`.
 */
@Injectable()
export class DashboardSectionsService {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly dashboard: DashboardService,
    private readonly exportsService: SalesCrmExportsService,
    private readonly trainers: TrainersService,
  ) {}

  capabilities(user: any) {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return { ...dashboardCapabilities(actions), scopeLevel: user?.salesCrmEntitlement?.scope?.level ?? 'OWN' };
  }

  /** Filter choices, all computed inside the caller's scope on the server. Only for people with the filter bar. */
  async filterOptions(user: any) {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    if (!dashboardCapabilities(actions).filters) throw new ForbiddenException(FILTER_REFUSED);
    const scope = await this.analytics.scopePeople(user);
    const today = new Date().toISOString().slice(0, 10);
    const base = await this.analytics.filterOptions({ from: today, to: today } as AnalyticsQueryDto, user);
    const companies = await this.analytics.companyOptions(user);
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    // Only the two sales departments are offered (2026-12-01), and only those the viewer's own scope reaches.
    const departmentMap = new Map(scope.people.flatMap((person) => person.departmentId && person.departmentName && salesDepartmentIndex({ id: person.departmentId, name: person.departmentName }) >= 0 ? [[person.departmentId, person.departmentName] as const] : []));
    return {
      scopeLevel: scope.level,
      departments: [...departmentMap].map(([id, name]) => ({ id, name })).sort(byName),
      people: scope.people.map(({ id, name, departmentId }) => ({ id, name, departmentId })).sort(byName),
      companies,
      stages: [...ANALYTICS_STAGES],
      sources: base.leadSources,
      periods: [...DASHBOARD_PERIODS],
    };
  }

  async section(sectionParam: string, query: DashboardSectionQueryDto, user: any) {
    const context = await this.context(sectionParam, query, user);
    const data = await this.build(context, user);
    return {
      section: context.section,
      snapshotAt: new Date().toISOString(),
      scopeLevel: context.scopeLevel,
      range: context.range,
      groupBy: context.groupBy,
      filters: context.applied,
      data,
    };
  }

  /**
   * The active section's export: the same server payload as the screen, flattened to labelled tables (no internal ids, hidden money
   * as "Hidden"), stamped with the filters, scope and snapshot time, and logged once with the CRM export logger before it is returned.
   */
  async export(sectionParam: string, query: DashboardExportQueryDto, user: any) {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    if (!dashboardCapabilities(actions).export) throw new ForbiddenException(SECTION_REFUSED);
    const { format: requested, ...sectionQuery } = query;
    const format = requested ?? 'pdf';
    const result = await this.section(sectionParam, sectionQuery, user);
    const tables = exportTables(result.section, result.data);
    const fileName = `sales-analytics-${result.section}-${result.range.from}-to-${result.range.to}`;
    const rowCount = tables.reduce((sum, table) => sum + table.rows.length, 0);
    const payload = { fileName, section: result.section, snapshotAt: result.snapshotAt, scopeLevel: result.scopeLevel, range: result.range, filters: result.filters, tables };
    // Everything that can fail runs first; the one export log row is written only for a file that is about to be returned.
    const csv = format === 'csv' ? exportCsv(payload) : null;
    await this.exportsService.recordGeneratedExport({
      collection: `dashboard.${result.section}`,
      format,
      fileName: csv === null ? fileName : `${fileName}.csv`,
      filters: { ...result.filters, from: result.range.from, to: result.range.to, scopeLevel: result.scopeLevel },
      rowCount,
      actorId: user.id,
    });
    return csv === null ? { format, ...payload } : { format, fileName: `${fileName}.csv`, csv };
  }

  /**
   * A record list behind a metric (`AnalyticsService.drilldownRecords`), under the same section, filter and scope rules as the section
   * that shows the metric: Stage Movement belongs to Leads, the follow-up lists to the Dashboard (everyone, own data for Employees),
   * High-score and Information Added to Activity.
   */
  async drilldown(kindParam: string, query: DashboardDrilldownQueryDto, user: any) {
    if (kindParam === 'stage-transition') return this.transitionDrilldown(query, user);
    const kind = DASHBOARD_DRILLDOWN_KINDS.find((candidate) => candidate === kindParam);
    if (!kind) throw new ForbiddenException(SECTION_REFUSED);
    const { previousStage, newStage, ...sectionQuery } = query;
    const reportViewer = dashboardCapabilities(user?.salesCrmEntitlement?.actions ?? []).filters;
    if (!reportViewer && (kind === 'high-score' || kind === 'information-added')) {
      throw new ForbiddenException(SECTION_REFUSED);
    }
    const host: DashboardSection = kind === 'stage-movement'
      ? 'leads'
      : kind === 'high-score' || kind === 'information-added'
        ? (reportViewer ? 'follow-up' : 'dashboard')
        : (reportViewer ? 'leads' : 'dashboard');
    const context = await this.context(host, sectionQuery, user);
    const result = await this.analytics.drilldownRecords(kind, context.workQuery, user, { previousStage, newStage });
    return { ...result, snapshotAt: new Date().toISOString(), range: context.range, filters: context.applied };
  }

  // ── main Dashboard blocks ───────────────────────────────────────────────────

  /** The window the Dashboard graphs use: the shared filter range (All time starts at the person's first lead); Employees: this month. */
  private async graphWindow(context: SectionContext, user: any, now: Date) {
    const range = dashboardCapabilities(context.actions).filters ? context.range : resolveDashboardRange({ period: 'month' }, true, DASHBOARD_TZ, now);
    let from = range.from;
    if (range.basis === 'lifetime') {
      const first = await this.analytics.firstCreatedLead(user, context.workQuery, context.blockPersonId);
      from = first ? localDay(first) : range.to;
    }
    const selected = dashboardCapabilities(context.actions).filters ? context.ranges : [{ from, to: range.to }];
    const ranges = range.basis === 'lifetime' ? [{ from, to: range.to }] : selected;
    const periods = ranges.map((item) => resolvePeriod(item.from, item.to, DASHBOARD_TZ));
    if (periods.some((period) => !period)) throw new BadRequestException('From must not be later than To');
    return { from, to: range.to, ranges, periods: periods as NonNullable<(typeof periods)[number]>[] };
  }

  /**
   * The zero-filled chart buckets of the report window (the same window the other Dashboard charts use; All time starts at the first lead),
   * by the section's grouping: Monday–Sunday weeks, calendar months, local days. Several selected ranges share one ordered bucket list.
   */
  private async chartBucketsFor(context: SectionContext, user: any): Promise<TimeBucket[]> {
    const window = await this.graphWindow(context, user, new Date());
    const all = new Map(window.ranges.flatMap((item) => chartBuckets(item.from, item.to, context.groupBy)).map((bucket) => [bucket.key, bucket]));
    return [...all.values()].sort((a, b) => a.start.getTime() - b.start.getTime()).map(({ key, label, start, end }) => ({ key, label, start, end }));
  }

  /** Today's Action Board rows for the block person, by category, in each category's stable order. */
  private async actionBoardRows(context: SectionContext, user: any, now: Date) {
    const today = kolkataToday(now);
    const rows = await this.analytics.actionBoardRows(user, { personId: context.blockPersonId, ...context.boardFilters }, today, new Date(now.getTime() - REQUIREMENT_PENDING_WINDOW_MS));
    const categories: Record<ActionCategory, ActionRow[]> = { calls: [], followups: [], meetings: [], requirements: [] };
    // Owner 2026-12-11:
    //   Planned Calls: every follow-up due today, any type except meetings, whenever it was added; done ones stay, marked done.
    //   Follow-ups Due: open follow-ups (not meetings) due in the last 7 days including today whose time has passed.
    //   Meetings Scheduled: open meeting follow-ups due today (Meeting and Meeting Set).
    for (const row of rows.followups) {
      const open = isOpenFollowup(row.status);
      const base: ActionRow = { id: row.id, at: row.dueAt, kind: 'followup', title: row.type, detail: row.nextAction, company: row.company, poc: row.poc, phone: row.phone, email: row.email, leadId: row.leadId, stage: row.stage, status: row.status, dueAt: row.dueAt.toISOString() };
      const isToday = row.dueAt >= today.start;
      if (followupCategory(row.type) === 'meetings') {
        if (open && isToday) categories.meetings.push(base);
        continue;
      }
      if (isToday) categories.calls.push({ ...base, done: !open });
      if (open && row.dueAt < now) categories.followups.push(base);
    }
    for (const row of rows.requirements) {
      if (!isPendingRequirement(row, now)) continue;
      categories.requirements.push({ id: row.id, at: row.createdAt, kind: 'requirement', title: row.title, detail: row.code ?? '', company: row.company, poc: row.poc, phone: row.phone, email: row.email, leadId: row.leadId, stage: null, status: row.status, createdAt: row.createdAt.toISOString() });
    }
    categories.calls.sort(byDueThenId); categories.followups.sort(byDueThenId); categories.meetings.sort(byDueThenId); categories.requirements.sort(byNewestThenId);
    return categories;
  }

  private async overviewBlocks(context: SectionContext, user: any, now: Date, includeFunnel = true) {
    const [rows, window] = await Promise.all([this.actionBoardRows(context, user, now), this.graphWindow(context, user, now)]);
    const annual = context.groupBy === 'month' && context.range.basis === 'lifetime';
    const year = Number(window.to.slice(0, 4));
    const annualRange = { from: `${year}-01-01`, to: `${year}-12-31` };
    const annualPeriod = resolvePeriod(annualRange.from, annualRange.to, DASHBOARD_TZ)!;
    const newLeadsWindow = annual ? { ...window, ...annualRange, ranges: [annualRange], periods: [annualPeriod] } : window;
    const newLeadsQuery = annual
      ? Object.assign(new AnalyticsQueryDto(), { ...context.workQuery, from: annualRange.from, to: annualRange.to, selectedRanges: [annualRange] })
      : context.workQuery;
    const envelopePeriod = { from: newLeadsWindow.periods[0].from, toExclusive: newLeadsWindow.periods.at(-1)!.toExclusive };
    const [instants, stages, pairs] = await Promise.all([
      this.analytics.createdLeadInstants(user, newLeadsQuery, context.blockPersonId, envelopePeriod.from, envelopePeriod.toExclusive, newLeadsWindow.periods),
      // The funnel covers the same period as the KPI cards above it (2026-12-02): All time when the cards are lifetime (always, for the
      // personal Dashboard), otherwise the selected range. It no longer follows the graphs' this-month window.
      includeFunnel ? this.analytics.funnelStageCounts(user, context.workQuery, context.blockPersonId, envelopePeriod.from, envelopePeriod.toExclusive, context.range.basis === 'lifetime' ? null : window.periods) : Promise.resolve([]),
      this.analytics.transitionPairs(user, context.workQuery, context.blockPersonId, envelopePeriod.from, envelopePeriod.toExclusive, window.periods),
    ]);
    const strip = ({ at, ...row }: ActionRow) => { void at; return row; };
    return {
      person: { id: context.blockPersonId ?? '', isSelf: context.blockPersonId === user.id },
      window: { from: window.from, to: window.to },
      newLeadsWindow: { from: newLeadsWindow.from, to: newLeadsWindow.to },
      actionBoard: {
        timezone: DASHBOARD_TZ,
        counts: { calls: rows.calls.length, followups: rows.followups.length, meetings: rows.meetings.length, requirements: rows.requirements.length },
        // Ten per category: the board shows five, and the next ones move up at once when a shown item is completed.
        preview: { calls: rows.calls.slice(0, 10).map(strip), followups: rows.followups.slice(0, 10).map(strip), meetings: rows.meetings.slice(0, 10).map(strip), requirements: rows.requirements.slice(0, 10).map(strip) },
      },
      newLeads: fillBuckets(
        [...new Map(newLeadsWindow.ranges.flatMap((item) => chartBuckets(item.from, item.to, context.groupBy)).map((bucket) => [bucket.key, bucket])).values()],
        instants,
      ).map(({ key, label, count }) => ({ key, label, count })),
      stageCounts: stages,
      transitions: transitionCounts(pairs),
    };
  }

  /**
   * One page of a Today's Action Board category (the View all list): the same Person and Company / Lead rules and the
   * same scope as the board, ordered by due time then id (requirements: newest first, then id), continued with an opaque cursor.
   */
  async actionBoardList(categoryParam: string, query: DashboardActionListQueryDto, user: any) {
    const category = ACTION_CATEGORIES.find((candidate) => candidate === categoryParam);
    if (!category) throw new ForbiddenException(SECTION_REFUSED);
    const { cursor, limit, ...filters } = query;
    const host: DashboardSection = dashboardCapabilities(user?.salesCrmEntitlement?.actions ?? []).filters ? 'leads' : 'dashboard';
    const context = await this.context(host, filters, user);
    const now = new Date();
    const rows = await this.actionBoardRows(context, user, now);
    const list = rows[category];
    let page;
    try {
      page = pageAfter(list, category === 'requirements' ? byNewestThenId : byDueThenId, cursor, Math.min(limit ?? 20, ACTION_PAGE_MAX));
    } catch {
      throw new BadRequestException('Invalid cursor');
    }
    return { category, total: list.length, items: page.items.map(({ at, ...row }) => { void at; return row; }), nextCursor: page.nextCursor, hasMore: page.hasMore, snapshotAt: now.toISOString() };
  }

  /** The unique leads behind one Stage Changes bar: the block person, the pair, the shared filters and the graph window. */
  async transitionDrilldown(query: DashboardDrilldownQueryDto, user: any) {
    const { previousStage, newStage, ...sectionQuery } = query;
    if (!previousStage || !newStage) throw new BadRequestException('previousStage and newStage are required');
    const host: DashboardSection = dashboardCapabilities(user?.salesCrmEntitlement?.actions ?? []).filters ? 'leads' : 'dashboard';
    const context = await this.context(host, sectionQuery, user);
    const window = await this.graphWindow(context, user, new Date());
    const result = await this.analytics.transitionLeads(user, context.workQuery, context.blockPersonId, window.periods[0].from, window.periods.at(-1)!.toExclusive, { previousStage, newStage }, 200, window.periods);
    return { kind: 'stage-transition', ...result, snapshotAt: new Date().toISOString(), filters: context.applied };
  }

  // ── context ───────────────────────────────────────────────────────────────

  private async context(sectionParam: string, query: DashboardSectionQueryDto, user: any): Promise<SectionContext> {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    const capabilities = dashboardCapabilities(actions);
    // The tabs plus the legacy report keys the same actions still open; anything else gets the one refusal.
    if (!isDashboardSection(sectionParam) || !servedSections(actions).includes(sectionParam)) throw new ForbiddenException(SECTION_REFUSED);
    const sent = MAIN_FILTER_KEYS.filter((key) => query[key] !== undefined && query[key] !== '');
    if (!capabilities.filters && sent.length) throw new ForbiddenException(FILTER_REFUSED);

    let range: ResolvedRange;
    let ranges: Array<{ from: string; to: string }>;
    try {
      ({ range, ranges } = resolveDashboardRanges(query, capabilities.filters, analyticsTimezone(user), new Date()));
    } catch (error) {
      if (error instanceof DashboardRangeError) throw new BadRequestException(error.message);
      throw error;
    }

    const scope = await this.analytics.scopePeople(user);
    const applied: Record<string, string | null> = {
      department: null,
      person: null,
      company: query.companyKey ?? null,
      stage: query.stage ?? null,
      source: query.source ?? null,
      ranges: ranges.map((item) => `${item.from}:${item.to}`).join(','),
    };
    if (query.departmentId) {
      const department = scope.people.find((candidate) => candidate.departmentId === query.departmentId);
      // A department outside the scope, or one that is not a sales department, is the same uniform refusal.
      if (!department || salesDepartmentIndex({ id: department.departmentId, name: department.departmentName }) < 0) throw new ForbiddenException(FILTER_REFUSED);
      applied.department = department.departmentName;
    }
    // The sales departments this viewer's scope reaches (Leads by Department draws a slice only for these).
    const scopeDepartments = [...new Map(scope.people.flatMap((p) => (p.departmentId && salesDepartmentIndex({ id: p.departmentId, name: p.departmentName }) >= 0 ? [[p.departmentId, p.departmentName ?? ''] as const] : []))).entries()].map(([id, name]) => ({ id, name }));
    let people: Set<string> | null = null;
    if (query.personId) {
      const person = scope.people.find((candidate) => candidate.id === query.personId);
      if (!person || (query.departmentId && person.departmentId !== query.departmentId)) throw new ForbiddenException(FILTER_REFUSED);
      applied.person = person.name;
      people = new Set([person.id]);
    }
    if (query.companyKey && !(await this.analytics.companyInScope(user, query.companyKey))) throw new ForbiddenException(FILTER_REFUSED);
    const shared = {
      from: range.from,
      to: range.to,
      leadSource: query.source,
      stages: query.stage ? [query.stage] : undefined,
      companyKey: query.companyKey,
      departmentId: query.departmentId,
    };
    return {
      section: sectionParam,
      actions,
      range,
      ranges,
      // The main Dashboard's New Leads chart opens By Week; the other sections keep grouping by the range length.
      // Week by default where the approved charts say so (the personal Dashboard, Leads, Leads & Follow-up and Activity).
      groupBy: query.groupBy ?? (['dashboard', 'leads', 'leads-followup', 'activity'].includes(sectionParam) ? 'week' : defaultGroupBy(range)),
      blockPersonId: query.personId ?? (query.departmentId ? undefined : user.id),
      boardFilters: { departmentId: query.departmentId, companyKey: query.companyKey },
      leadQuery: Object.assign(new AnalyticsQueryDto(), { ...shared, ownerId: query.personId, selectedRanges: ranges }),
      workQuery: Object.assign(new AnalyticsQueryDto(), { ...shared, employeeId: query.personId, selectedRanges: ranges }),
      people,
      scopeLevel: scope.level,
      scopeDepartments,
      applied,
    };
  }

  // ── sections ──────────────────────────────────────────────────────────────

  private async build(context: SectionContext, user: any) {
    const { leadQuery, workQuery, groupBy, people, actions } = context;
    // Employees (no filter bar) keep the Dashboard's personal view; everyone else sees their effective scope.
    const mode: DashboardMode = dashboardCapabilities(actions).filters ? 'team' : 'personal';
    const dashboardQuery = Object.assign(new DashboardQueryDto(), { mode, dateRange: 'all' as const });
    switch (context.section) {
      case 'dashboard': {
        // The six KPI cards are unchanged (same reads, filters and scope as before). The four blocks below them show one person.
        const noTask = await this.analytics.leadsWithNoTask(leadQuery, user);
        const [overview, managers, blocks, personal] = await Promise.all([
          this.analytics.overview(leadQuery, user),
          this.analytics.managers(workQuery, user, { granularity: groupBy, leadsWithNoTask: noTask.count }),
          this.overviewBlocks(context, user, new Date()),
          // The Personal Dashboard cards (owner 2026-12-11) describe the one person the blocks show.
          context.blockPersonId ? this.analytics.personalCards(user, context.blockPersonId) : Promise.resolve(null),
        ]);
        return dashboardSection({ overview, managers, noTask, personal, ...blocks });
      }
      case 'leads': {
        const noTask = await this.analytics.leadsWithNoTask(leadQuery, user);
        const [overview, managers, lifecycle, blocks] = await Promise.all([
          this.analytics.overview(leadQuery, user),
          this.analytics.managers(workQuery, user, { granularity: groupBy, leadsWithNoTask: noTask.count }),
          this.analytics.lifecycle(workQuery, user),
          this.overviewBlocks(context, user, new Date(), false),
        ]);
        return leadsSection({ overview, managers, noTask, lifecycle, ...blocks });
      }
      case 'leads-followup': {
        // Leads and Follow-up in one request. Both reports come from their own unchanged builders; they share the one managers read
        // (its `leadsWithNoTask` count feeds only the Leads card, so the Follow-up figures are identical to the separate section's).
        const noTask = await this.analytics.leadsWithNoTask(leadQuery, user);
        const buckets = await this.chartBucketsFor(context, user);
        const [overview, managers, lifecycle, blocks, worklist, visuals] = await Promise.all([
          this.analytics.overview(leadQuery, user),
          this.analytics.managers(workQuery, user, { granularity: groupBy, leadsWithNoTask: noTask.count }),
          this.analytics.lifecycle(workQuery, user),
          this.overviewBlocks(context, user, new Date(), false),
          this.analytics.followupWorklist(workQuery, user),
          this.analytics.leadsFollowupVisuals(leadQuery, workQuery, user, buckets),
        ]);
        return leadsFollowupSection({
          leads: leadsSection({ overview, managers, noTask, lifecycle, ...blocks }),
          followup: followupSection({ managers, worklist }),
          visuals: { granularity: groupBy, buckets: buckets.map(({ key, label }) => ({ key, label })), ...visualsWithDepartments(visuals, context.scopeDepartments) },
        });
      }
      case 'activity': {
        // The legacy figures stay for Overview's approved cards (Total Calls, Meetings, Engagements); everything the Activity tab draws
        // comes from the canonical activity model.
        const buckets = await this.chartBucketsFor(context, user);
        const [managers, report] = await Promise.all([
          this.analytics.managers(workQuery, user, { granularity: groupBy, leadsWithNoTask: 0 }),
          this.analytics.activityReport(workQuery, user, buckets),
        ]);
        return activitySection({ managers, report, granularity: groupBy, buckets: buckets.map(({ key, label }) => ({ key, label })) });
      }
      case 'trainers': {
        // Trainer records are company-wide for `trainers.view` (as on the Trainers page), so the pool figures ignore the report filters;
        // Trainer selection comes from the scoped, filtered requirements report the Requirements & Clients section already uses.
        const [pool, requirements] = await Promise.all([this.trainers.poolStats(), this.analytics.requirementsReport(workQuery, user)]);
        return trainersSection({ pool, requirements });
      }
      case 'follow-up': {
        const [managers, worklist] = await Promise.all([
          this.analytics.managers(workQuery, user, { granularity: groupBy, leadsWithNoTask: 0 }),
          this.analytics.followupWorklist(workQuery, user),
        ]);
        return followupSection({ managers, worklist });
      }
      case 'requirements-clients': {
        const [overview, requirements] = await Promise.all([this.analytics.overview(leadQuery, user), this.analytics.requirementsReport(workQuery, user)]);
        return requirementsClientsSection({ overview, requirements, includeMoney: actions.includes('dashboard.revenue.view') });
      }
      case 'data-health': {
        const [overview, noTask, owners] = await Promise.all([
          this.analytics.overview(leadQuery, user),
          this.analytics.leadsWithNoTask(leadQuery, user, 100),
          this.dashboard.ownerPerformance(dashboardQuery, user),
        ]);
        return dataHealthSection({ overview, noTask, owners, people });
      }
      case 'revenue': {
        const [overview, managers] = await Promise.all([
          this.analytics.overview(leadQuery, user),
          this.analytics.managers(workQuery, user, { granularity: groupBy, leadsWithNoTask: 0 }),
        ]);
        return revenueSection({ overview, managers });
      }
    }
  }
}
