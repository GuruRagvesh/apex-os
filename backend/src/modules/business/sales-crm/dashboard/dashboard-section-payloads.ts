import type { AnalyticsService } from '../analytics/analytics.service';
import type { DashboardService } from './dashboard.service';
import { FUNNEL_GROUPS } from './dashboard.constants';
import { CATEGORY_COLUMNS, CATEGORY_LABELS, SOURCES, computeActivitySection } from '../analytics/analytics-activity';
import type { AchievementsPayload } from '../analytics/analytics-achievements';

/**
 * The unified Dashboard's section payloads, shaped from already-computed results (pure; the service loads). Each builder picks the
 * fields its section shows, so a section never carries data meant for another one: money appears only in Revenue, and in
 * Requirements & Clients only for people who may open Revenue. Contact fields (phone, email, LinkedIn) are never read anywhere here.
 */
type Overview = Awaited<ReturnType<AnalyticsService['overview']>>;
type Managers = Awaited<ReturnType<AnalyticsService['managers']>>;
type Lifecycle = Awaited<ReturnType<AnalyticsService['lifecycle']>>;
type NoTask = Awaited<ReturnType<AnalyticsService['leadsWithNoTask']>>;
type Worklist = Awaited<ReturnType<AnalyticsService['followupWorklist']>>;
type RequirementsReport = Awaited<ReturnType<AnalyticsService['requirementsReport']>>;
type OwnerPerformance = Awaited<ReturnType<DashboardService['ownerPerformance']>>;

const UNASSIGNED_IDS = new Set(['__unassigned__', 'unassigned']);

/** The seven funnel groups from per-stage counts, with the exact stages each group holds (for the Leads drilldown). */
export function funnelFromStages(stageDistribution: Array<{ stage: string; leadCount: number }>) {
  const count = new Map(stageDistribution.map((row) => [row.stage, row.leadCount]));
  const rows = FUNNEL_GROUPS.map(([groupName, stages, meaning, color]) => ({
    groupName, stages: [...stages] as string[], meaning, color, count: stages.reduce((sum, stage) => sum + (count.get(stage) ?? 0), 0), isBottleneck: false,
  }));
  const open = rows.slice(0, -1);
  const max = Math.max(0, ...open.map((row) => row.count));
  const bottleneck = open.find((row) => row.count === max && max > 0);
  if (bottleneck) bottleneck.isBottleneck = true;
  return rows;
}

/** Sum of money values for display: null when any part is hidden from the caller (never a silent zero). */
export function sumMoney(values: Array<number | null>): number | null {
  return values.some((value) => value === null) ? null : values.reduce<number>((sum, value) => sum + (value as number), 0);
}

/** Keeps only rows for the selected Person (all rows when no Person filter is active). */
function forPeople<T>(rows: T[], idOf: (row: T) => string, people: ReadonlySet<string> | null): T[] {
  return people ? rows.filter((row) => people.has(idOf(row))) : rows;
}

/** The main Dashboard: the six unchanged KPI cards, then the four person blocks (built in `DashboardSectionsService.overviewBlocks`). */
export function dashboardSection(input: {
  overview: Overview; managers: Managers; noTask: NoTask;
  /** The one person's cards (`AnalyticsService.personalCards`); absent when the view is a whole department. */
  personal?: { total: number; active: number; newLeads: number; requirements: number; overdue: number; noTask: number; newLeadsFrom: string; newLeadsTo: string } | null;
  person: { id: string; isSelf: boolean };
  window: { from: string; to: string };
  newLeadsWindow: { from: string; to: string };
  actionBoard: { timezone: string; counts: Record<string, number>; preview: Record<string, unknown[]> };
  newLeads: Array<{ key: string; label: string; count: number }>;
  stageCounts: Array<{ stage: string; leadCount: number }>;
  transitions: Array<{ previousStage: string; newStage: string; label: string; leads: number }>;
}) {
  const { overview, managers, noTask, personal } = input;
  return {
    kpis: personal ? {
      totalLeads: personal.total,
      activeLeads: personal.active,
      newLeads: personal.newLeads,
      requirements: personal.requirements,
      overdueFollowups: personal.overdue,
      leadsWithNoTask: personal.noTask,
    } : {
      totalLeads: overview.stageDistribution.reduce((sum, row) => sum + row.leadCount, 0),
      activeLeads: overview.activeLeads,
      newLeads: managers.kpis.newLeadsAdded,
      requirements: overview.kpis.requirementsAdded,
      overdueFollowups: managers.attentionCounts.overdueTasks + managers.attentionCounts.missedTasks,
      leadsWithNoTask: noTask.count,
    },
    person: input.person,
    window: input.window,
    newLeadsWindow: input.newLeadsWindow,
    actionBoard: input.actionBoard,
    newLeadsOverTime: input.newLeads,
    funnel: funnelFromStages(input.stageCounts),
    stageTransitions: input.transitions,
    /** The cards' click-through: Lead Owner = this person, New Leads = these calendar days. */
    cardsDrill: personal ? { ownerId: input.person.id, newLeadsFrom: personal.newLeadsFrom, newLeadsTo: personal.newLeadsTo } : null,
  };
}

export function leadsSection(input: {
  overview: Overview; managers: Managers; noTask: NoTask; lifecycle: Lifecycle;
  person: { id: string; isSelf: boolean };
  window: { from: string; to: string };
  newLeadsWindow: { from: string; to: string };
  actionBoard: { timezone: string; counts: Record<string, number>; preview: Record<string, unknown[]> };
  newLeads: Array<{ key: string; label: string; count: number }>;
  transitions: Array<{ previousStage: string; newStage: string; label: string; leads: number }>;
}) {
  const { overview, managers, noTask, lifecycle } = input;
  return {
    kpis: {
      totalLeads: overview.stageDistribution.reduce((sum, row) => sum + row.leadCount, 0),
      activeLeads: overview.activeLeads,
      newLeads: managers.kpis.newLeadsAdded,
      requirements: overview.kpis.requirementsAdded,
      overdueFollowups: managers.attentionCounts.overdueTasks + managers.attentionCounts.missedTasks,
      leadsWithNoTask: noTask.count,
      conversionRate: overview.kpis.conversionRate,
    },
    person: input.person,
    window: input.window,
    newLeadsWindow: input.newLeadsWindow,
    actionBoard: input.actionBoard,
    newLeadsOverTime: input.newLeads,
    stageTransitions: input.transitions,
    pipelineSnapshot: overview.stageDistribution,
    lifecycle: { totalMovements: lifecycle.totalMovements, stages: lifecycle.stages, transitions: lifecycle.transitions },
    companies: overview.companyWiseLeads.slice(0, 100).map(({ companyId, companyName, leadCount, owners, currentStageDistribution, averageLeadScore }) => ({ companyKey: companyId, companyName, leadCount, owners, currentStageDistribution, averageLeadScore })),
  };
}

type ActivityReport = ReturnType<typeof computeActivitySection> & { achievements?: AchievementsPayload };

/**
 * Activity (final structure, 2026-12-01). `summary`, the six visuals and `table` come from the canonical activity model
 * (`analytics-activity`), one classification for all of them. `kpis` keeps the earlier activity figures only because Overview's approved
 * cards (Total Calls, Total Meetings, Total Engagements) read them; the Activity tab does not draw them.
 */
export function activitySection(input: { managers: Managers; report: ActivityReport; granularity: 'day' | 'week' | 'month'; buckets: Array<{ key: string; label: string }> }) {
  const { managers, report } = input;
  return {
    kpis: {
      calls: managers.kpis.callCount,
      connectedCalls: managers.kpis.connectedCalls,
      otherCalls: managers.kpis.otherCalls,
      meetings: managers.kpis.meetings,
      engagements: managers.kpis.engagements,
      informationAdded: managers.kpis.informationAdded,
      stageChanges: managers.kpis.stageChanges,
      highScoreEngagements: managers.attentionCounts.highScoreEngagements,
    },
    summary: report.kpis,
    granularity: input.granularity,
    buckets: input.buckets,
    categories: CATEGORY_COLUMNS.map((key) => ({ key, label: CATEGORY_LABELS[key] })),
    sources: SOURCES.map((key) => ({ key, label: SOURCE_LABELS[key] })),
    typeByPerson: report.typeByPerson,
    typeOverTime: report.typeOverTime,
    stageChangeRate: report.stageChangeRate,
    informationAddedRate: report.informationAddedRate,
    callsMeetingsOverTime: report.callsMeetingsOverTime,
    workDistribution: report.workDistribution,
    table: report.table,
    // Overview's eight achievement cards (2026-12-02); optional, so a payload without it still reads.
    ...(report.achievements ? { achievements: report.achievements } : {}),
  };
}

const SOURCE_LABELS: Record<(typeof SOURCES)[number], string> = { lead: 'Lead work', followup: 'Follow-up work', requirement: 'Requirement work', client: 'Client work' };

export function followupSection(input: { managers: Managers; worklist: Worklist }) {
  const { managers, worklist } = input;
  return {
    kpis: {
      pending: managers.attentionCounts.pendingTasks,
      dueToday: worklist.dueToday,
      overdue: managers.attentionCounts.overdueTasks,
      missed: managers.attentionCounts.missedTasks,
      completedOnTime: managers.followups.onTime,
      completedLate: managers.followups.completedLate,
      onTimeRate: managers.followups.onTimeRate,
    },
    followups: managers.followups,
    activityPeople: managers.personPerformance
      .filter((row) => !UNASSIGNED_IDS.has(row.personId))
      .map((row) => ({
        personId: row.personId, personName: row.personName, calls: row.calls, connectedCalls: row.connectedCalls, otherCalls: row.otherCalls, connectionRate: row.connectionRate,
        meetings: row.meetings, engagements: row.engagementActivities, informationAdded: row.informationAdded, stageChanges: row.stageChanges,
      })),
  };
}

/**
 * Leads & Follow-up (2026-11-30): the two existing reports side by side, each exactly as its own builder shapes it. Nothing is
 * recalculated, merged or dropped here; choosing the final cards and blocks is a later, confirmed decision.
 */
export function leadsFollowupSection(input: { leads: ReturnType<typeof leadsSection>; followup: ReturnType<typeof followupSection>; visuals: LeadsFollowupVisuals }) {
  return { leads: input.leads, followup: input.followup, visuals: input.visuals };
}

/** The six approved Leads & Follow-up visuals (2026-12-01), chart-ready (`AnalyticsService.leadsFollowupVisuals`). */
type LeadsFollowupVisuals = Omit<Awaited<ReturnType<AnalyticsService['leadsFollowupVisuals']>>, 'createdByOwnerDepartment'> & {
  granularity: 'day' | 'week' | 'month';
  buckets: Array<{ key: string; label: string }>;
  /** Leads created in the period by the current owner's department, one entry per sales department the viewer's scope reaches. */
  leadsByDepartment: Array<{ departmentId: string; departmentName: string; leads: number }>;
  /** Leads created in the period whose owner is in neither sales department (or who have no owner): in no slice. */
  leadsOutsideSalesDepartments: number;
};

type TrainerPool = { empanelledTrainers: number; readyAvailable: number; assignedOnRole: number; averageRating: number | null };

/**
 * Trainers (2026-11-30): the trainer pool figures the Trainers page already shows (company-wide, as every `trainers.view` read is),
 * and Trainer selection from the scoped, filtered requirements report. No trainer-performance metric is invented here.
 */
export function trainersSection(input: { pool: TrainerPool; requirements: RequirementsReport }) {
  return {
    poolScope: 'company' as const,
    kpis: {
      empanelledTrainers: input.pool.empanelledTrainers,
      readyAvailable: input.pool.readyAvailable,
      assignedOnRole: input.pool.assignedOnRole,
      averageRating: input.pool.averageRating,
    },
    trainerSelection: input.requirements.trainerSelection,
  };
}

export function requirementsClientsSection(input: { overview: Overview; requirements: RequirementsReport; includeMoney: boolean }) {
  const { overview, requirements, includeMoney } = input;
  return {
    kpis: requirements.kpis,
    byStatus: requirements.byStatus,
    byClient: requirements.byClient,
    byOwner: requirements.byOwner,
    trainerSelection: requirements.trainerSelection,
    companies: overview.companyAnalysis.slice(0, 100).map((row) => ({
      companyKey: row.companyId, companyName: row.companyName, leadCount: row.leadCount, requirementsCount: row.requirementsCount, informationCompleteness: row.informationCompleteness,
      ...(includeMoney ? { pipelineValue: row.pipelineValue, revenueAdded: row.revenueAdded } : {}),
    })),
    clientActivity: overview.requirementContributors.slice(0, 100).map((row) => ({
      companyKey: row.companyId, companyName: row.companyName, requirementCount: row.requirementCount, requirementStatusDistribution: row.requirementStatusDistribution,
      requirementOwner: row.requirementOwner, currentLeadOwners: row.currentLeadOwners, lastRequirementAt: row.lastRequirementAt,
      ...(includeMoney ? { openPipeline: row.openPipeline, wonRevenue: row.wonRevenue } : {}),
    })),
    clientPipeline: overview.companyWiseLeads.slice(0, 100).map(({ companyId, companyName, leadCount, currentStageDistribution }) => ({ companyKey: companyId, companyName, leadCount, currentStageDistribution })),
    moneyIncluded: includeMoney,
  };
}

export function dataHealthSection(input: { overview: Overview; noTask: NoTask; owners: OwnerPerformance; people: ReadonlySet<string> | null }) {
  const { overview, noTask, owners, people } = input;
  const duplicates = forPeople(owners, (row) => row.ownerId, people).filter((row) => row.duplicateAttempts > 0).map((row) => ({ personId: row.ownerId, personName: row.ownerName, duplicateAttempts: row.duplicateAttempts }));
  const totalLeads = overview.stageDistribution.reduce((sum, row) => sum + row.leadCount, 0);
  return {
    kpis: {
      informationCompleteness: overview.kpis.leadInformationRatio,
      completeLeads: overview.ownerQuality.reduce((sum, row) => sum + row.completeLeads, 0),
      totalLeads,
      leadsWithNoTask: noTask.count,
      duplicateAttempts: duplicates.reduce((sum, row) => sum + row.duplicateAttempts, 0),
    },
    missingFields: overview.missingFields,
    ownerQuality: overview.ownerQuality.map(({ ownerId, ownerName, leads, averageCompleteness, completeLeads }) => ({ personId: ownerId, personName: ownerName, leads, averageCompleteness, completeLeads })),
    companyQuality: [...overview.companyWiseLeads].sort((a, b) => a.informationCompleteness - b.informationCompleteness || b.leadCount - a.leadCount).slice(0, 100)
      .map(({ companyId, companyName, leadCount, informationCompleteness }) => ({ companyKey: companyId, companyName, leadCount, informationCompleteness })),
    duplicates,
    leadsWithNoTask: noTask.records,
  };
}

export function revenueSection(input: { overview: Overview; managers: Managers }) {
  const { overview, managers } = input;
  const business = overview.newBusinessVsRepeatBusiness;
  return {
    kpis: {
      pipelineValue: overview.kpis.pipelineValue,
      wonRevenue: overview.kpis.revenueAdded,
      newBusinessPipeline: sumMoney(business.map((row) => row.newBusinessPipeline)),
      repeatRevenue: sumMoney(business.map((row) => row.repeatRevenue)),
    },
    trend: managers.revenueTrend,
    business: business.map(({ companyId, companyName, leadId, ownerName, stage, clientType, businessValue, newBusinessPipeline, repeatRevenue, requirementsCount, activityCount }) => ({
      companyKey: companyId, companyName, leadId, ownerName, stage, clientType, businessValue, newBusinessPipeline, repeatRevenue, requirementsCount, activityCount,
    })),
    companies: overview.companyAnalysis.filter((row) => row.pipelineValue !== 0 || row.revenueAdded !== 0).slice(0, 100)
      .map(({ companyId, companyName, pipelineValue, revenueAdded, leadCount }) => ({ companyKey: companyId, companyName, leadCount, pipelineValue, revenueAdded })),
    people: managers.personPerformance.filter((row) => !UNASSIGNED_IDS.has(row.personId)).map((row) => ({ personId: row.personId, personName: row.personName, pipelineOwned: row.pipelineOwned, revenueGenerated: row.revenueGenerated })),
  };
}

// ── export tables ──────────────────────────────────────────────────────────

export interface ExportTable { title: string; rows: Array<Record<string, unknown>> }

/** The eight Activity measures, in the order the KPI cards and the table show them. */
const ACTIVITY_KPI_LABELS: Record<string, string> = {
  totalActivities: 'Total activities', leadActivities: 'Lead activities', completedCalls: 'Completed calls', meetingsHeld: 'Meetings held',
  requirementActivities: 'Requirement activities', followupsCompleted: 'Follow-ups completed', informationFieldsAdded: 'Information fields added', stageChanges: 'Stage changes',
};

const money = (value: number | null | undefined) => (value === null || value === undefined ? 'Hidden' : value);

/** The tables a section export contains: labelled columns only, never internal ids, money as "Hidden" when it is hidden. */
export function exportTables(section: string, payload: any): ExportTable[] {
  const kpiTable = (labels: Record<string, string>, moneyKeys: string[] = []): ExportTable => ({
    title: 'Headline figures',
    rows: Object.entries(labels).map(([key, label]) => ({ Measure: label, Value: moneyKeys.includes(key) ? money(payload.kpis[key]) : payload.kpis[key] })),
  });
  switch (section) {
    case 'leads-followup':
      // The two reports' own tables, each title marked with its part.
      return [
        ...exportTables('leads', payload.leads).map((table) => ({ ...table, title: `Leads: ${table.title}` })),
        ...exportTables('follow-up', payload.followup).map((table) => ({ ...table, title: `Follow-up: ${table.title}` })),
      ];
    case 'trainers':
      return [
        kpiTable({ empanelledTrainers: 'Empanelled trainers (company-wide)', readyAvailable: 'Ready and available', assignedOnRole: 'Assigned on a role', averageRating: 'Average rating' }),
        { title: 'Trainer selection', rows: payload.trainerSelection.map((row: any) => ({ Status: row.label, Requirements: row.count })) },
      ];
    case 'dashboard':
      return [
        kpiTable({ totalLeads: 'Total leads', activeLeads: 'Active leads', newLeads: 'New leads', requirements: 'Requirements', overdueFollowups: 'Overdue follow-ups', leadsWithNoTask: 'Leads with no task' }),
        { title: "Today's Action Board (Asia/Kolkata)", rows: [['calls', 'Calls due'], ['followups', 'Follow-ups due'], ['meetings', 'Meetings scheduled'], ['requirements', 'Requirements pending (last 7 days)']].map(([key, label]) => ({ Category: label, Count: payload.actionBoard.counts[key] })) },
        { title: 'Lead funnel (leads created in the period, by current stage)', rows: payload.funnel.map((row: any) => ({ Group: row.groupName, Leads: row.count, Bottleneck: row.isBottleneck ? 'Yes' : '' })) },
        { title: 'New leads over time', rows: payload.newLeadsOverTime.map((row: any) => ({ Period: row.label, 'Starts on': row.key, 'New leads': row.count })) },
        { title: 'Stage changes (unique leads per transition)', rows: payload.stageTransitions.map((row: any) => ({ Transition: row.label, Leads: row.leads })) },
      ];
    case 'leads':
      return [
        kpiTable({ totalLeads: 'Total leads', activeLeads: 'Active leads', newLeads: 'New leads', requirements: 'Requirements', overdueFollowups: 'Overdue follow-ups', leadsWithNoTask: 'Leads with no task', conversionRate: 'Reached Level 5/6 - lifetime share (%)' }),
        { title: "Today's Action Board (Asia/Kolkata)", rows: [['calls', 'Calls due'], ['followups', 'Follow-ups due'], ['meetings', 'Meetings scheduled'], ['requirements', 'Requirements pending (last 7 days)']].map(([key, label]) => ({ Category: label, Count: payload.actionBoard.counts[key] })) },
        { title: 'New leads over time', rows: payload.newLeadsOverTime.map((row: any) => ({ Period: row.label, 'Starts on': row.key, 'New leads': row.count })) },
        { title: 'Company breakdown', rows: payload.companies.map((row: any) => ({ Company: row.companyName, Leads: row.leadCount, Owners: row.owners, 'Average score': row.averageLeadScore })) },
        { title: 'Stage changes by person (unique leads per transition)', rows: payload.stageTransitions.map((row: any) => ({ Transition: row.label, Leads: row.leads })) },
        { title: 'Pipeline snapshot', rows: payload.pipelineSnapshot.map((row: any) => ({ Stage: row.stage, Leads: row.leadCount, 'Share (%)': row.percentageOfTotal, Requirements: row.requirementsCount, 'Average days in stage': row.averageStageAgeDays })) },
        { title: 'Stage changes', rows: payload.lifecycle.transitions.map((row: any) => ({ Person: row.employeeName, From: row.previousStage, To: row.newStage, Direction: row.direction, Movements: row.movementCount })) },
      ];
    case 'activity':
      // The canonical activity model, exactly as the Activity tab shows it.
      return [
        { title: 'Headline figures', rows: Object.entries(ACTIVITY_KPI_LABELS).map(([key, label]) => ({ Measure: label, Value: payload.summary[key] })) },
        { title: 'Activity by person', rows: payload.table.map((row: any) => ({ Person: row.personName, ...Object.fromEntries(Object.entries(ACTIVITY_KPI_LABELS).map(([key, label]) => [label, row[key]])) })) },
      ];
    case 'follow-up':
      return [
        kpiTable({ pending: 'Pending', dueToday: 'Due today', overdue: 'Overdue', missed: 'Missed', completedOnTime: 'Completed on time', completedLate: 'Completed late', onTimeRate: 'On-time rate (%)' }),
        { title: 'Follow-up trend', rows: payload.followups.timeline.map((row: any) => ({ Period: row.date, 'On time': row.onTime, Late: row.completedLate, Pending: row.pending, Overdue: row.overdue, Missed: row.missed })) },
        { title: 'Activity by person', rows: payload.activityPeople.map((row: any) => ({ Person: row.personName, Calls: row.calls, Connected: row.connectedCalls, Other: row.otherCalls, 'Connection rate (%)': row.connectionRate, Meetings: row.meetings, Engagements: row.engagements, 'Information added': row.informationAdded, 'Stage changes': row.stageChanges })) },
      ];
    case 'requirements-clients':
      return [
        kpiTable({ total: 'Requirements', addedInPeriod: 'Added in period', pending: 'Pending', converted: 'Converted to deal', fulfilled: 'Fulfilled', cancelled: 'Cancelled' }),
        { title: 'Requirements by client', rows: payload.byClient.map((row: any) => ({ Client: row.clientName, Requirements: row.requirements, Pending: row.pending, Converted: row.converted, Fulfilled: row.fulfilled })) },
        { title: 'Requirements by owner', rows: payload.byOwner.map((row: any) => ({ Owner: row.personName, Requirements: row.requirements, Pending: row.pending, Converted: row.converted, Fulfilled: row.fulfilled })) },
        { title: 'Trainer selection', rows: payload.trainerSelection.map((row: any) => ({ Status: row.label, Requirements: row.count })) },
        { title: 'Company analysis', rows: payload.companies.map((row: any) => ({ Company: row.companyName, Leads: row.leadCount, Requirements: row.requirementsCount, 'Information completeness (%)': row.informationCompleteness, ...(payload.moneyIncluded ? { 'Open pipeline': money(row.pipelineValue), 'Won revenue': money(row.revenueAdded) } : {}) })) },
      ];
    case 'data-health':
      return [
        kpiTable({ informationCompleteness: 'Information completeness (%)', completeLeads: 'Complete leads', totalLeads: 'Leads', leadsWithNoTask: 'Leads with no task', duplicateAttempts: 'Duplicate attempts' }),
        { title: 'Missing fields', rows: payload.missingFields.map((row: any) => ({ Field: row.label, 'Leads missing it': row.missing, 'Share (%)': row.percentageMissing })) },
        { title: 'Owner quality', rows: payload.ownerQuality.map((row: any) => ({ Owner: row.personName, Leads: row.leads, 'Average completeness (%)': row.averageCompleteness, 'Complete leads': row.completeLeads })) },
        { title: 'Duplicate attempts', rows: payload.duplicates.map((row: any) => ({ Person: row.personName, Attempts: row.duplicateAttempts })) },
        { title: 'Leads with no task', rows: payload.leadsWithNoTask.map((row: any) => ({ Company: row.company, Owner: row.owner, Stage: row.stage })) },
      ];
    case 'revenue':
      return [
        kpiTable({ pipelineValue: 'Pipeline value', wonRevenue: 'Won revenue', newBusinessPipeline: 'New business pipeline', repeatRevenue: 'Repeat revenue' }, ['pipelineValue', 'wonRevenue', 'newBusinessPipeline', 'repeatRevenue']),
        { title: 'Revenue trend', rows: payload.trend.map((row: any) => ({ Period: row.date, 'Won revenue': money(row.value), 'Deals won': row.deals })) },
        { title: 'Company performance', rows: payload.companies.map((row: any) => ({ Company: row.companyName, Leads: row.leadCount, 'Pipeline value': money(row.pipelineValue), 'Won revenue': money(row.revenueAdded) })) },
        { title: 'Owner performance', rows: payload.people.map((row: any) => ({ Person: row.personName, 'Pipeline owned': money(row.pipelineOwned), 'Revenue won': money(row.revenueGenerated) })) },
      ];
    default:
      return [];
  }
}

// ── CSV ────────────────────────────────────────────────────────────────────

/**
 * One CSV cell. Text that a spreadsheet would read as a formula (starting with =, +, -, @, a tab or a carriage return) is prefixed with
 * an apostrophe; a cell holding a comma, a quote or a line break is quoted, with quotes doubled (RFC 4180). Numbers stay numbers.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = Array.isArray(value) ? value.join(', ') : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const SCOPE_TEXT: Record<string, string> = { OWN: 'Own records', TEAM: 'Team', DEPARTMENT: 'Department', COMPANY: 'Company' };

/**
 * The CSV download: a header block (report, snapshot time, scope, period and every applied filter), then each table under its title
 * with readable column labels. UTF-8 with a byte-order mark so spreadsheets read non-ASCII names correctly; CRLF line endings.
 */
export function exportCsv(payload: { section: string; snapshotAt: string; scopeLevel: string; range: { from: string; to: string; basis: string }; filters: Record<string, string | null>; tables: ExportTable[] }): string {
  const lines: string[] = [];
  const row = (cells: unknown[]) => lines.push(cells.map(csvCell).join(','));
  row(['Report', `Sales Analytics: ${payload.section}`]);
  row(['Data as of', payload.snapshotAt]);
  row(['Scope', SCOPE_TEXT[payload.scopeLevel] ?? payload.scopeLevel]);
  row(['Period', payload.range.basis === 'lifetime' ? 'All time' : `${payload.range.from} to ${payload.range.to}`]);
  for (const [key, value] of Object.entries(payload.filters)) if (value) row([key[0].toUpperCase() + key.slice(1), value]);
  for (const table of payload.tables) {
    lines.push('');
    row([table.title]);
    const columns = [...new Set(table.rows.flatMap((item) => Object.keys(item)))];
    if (!columns.length) { row(['Nothing to show for these filters.']); continue; }
    row(columns);
    for (const item of table.rows) row(columns.map((column) => item[column]));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}
