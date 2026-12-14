// Sales CRM — unified Sales Analytics Dashboard response types (2026-11-25). The server decides every value: sections, scope,
// filter choices and money visibility. Money is `number | null`: `null` is an amount the viewer may not see ("Hidden"), never zero.
import type { LifecycleAnalytics, ManagerAnalytics, OverviewAnalytics } from './analytics';
import type { DashboardFunnelGroup } from './dashboard';

/**
 * Server sections. Report tabs (2026-11-30): `leads-followup`, `activity`, `requirements-clients`, `revenue`, `trainers`. The server still
 * answers the earlier `leads`, `follow-up` and `data-health` keys under their own actions; no tab shows them.
 */
export type DashboardSectionId = 'dashboard' | 'leads-followup' | 'activity' | 'requirements-clients' | 'revenue' | 'trainers' | 'leads' | 'follow-up' | 'data-health';
export type DashboardPeriod = 'today' | 'week' | 'month' | 'quarter' | 'year' | 'all';
export type DashboardGroupBy = 'day' | 'week' | 'month';

export interface DashboardCapabilities {
  sections: DashboardSectionId[];
  filters: boolean;
  export: boolean;
  import: boolean;
  quickAdd: boolean;
  scopeLevel: 'OWN' | 'TEAM' | 'DEPARTMENT' | 'COMPANY';
}

/** The main filters (Team Lead and above). `groupBy` is the local chart control and is allowed for everyone. */
export interface DashboardSectionFilters {
  departmentId?: string;
  personId?: string;
  companyKey?: string;
  stage?: string;
  source?: string;
  /** Normalized inclusive ranges: `yyyy-MM-dd:yyyy-MM-dd`, comma-separated. */
  ranges?: string;
  period?: DashboardPeriod;
  month?: string;
  from?: string;
  to?: string;
}

export interface DashboardSectionParams extends DashboardSectionFilters {
  groupBy?: DashboardGroupBy;
}

export interface DashboardFilterOptions {
  scopeLevel: string;
  departments: Array<{ id: string; name: string }>;
  people: Array<{ id: string; name: string; departmentId: string | null }>;
  companies: Array<{ key: string; name: string }>;
  stages: string[];
  sources: string[];
  periods: DashboardPeriod[];
}

export interface DashboardReportRange { from: string; to: string; basis: 'custom' | 'month' | 'period' | 'lifetime'; period: DashboardPeriod | null; month: string | null }

export interface DashboardSectionEnvelope<T> {
  section: DashboardSectionId;
  snapshotAt: string;
  scopeLevel: string;
  range: DashboardReportRange;
  groupBy: DashboardGroupBy;
  filters: Record<string, string | null>;
  data: T;
}

export type ActionCategory = 'calls' | 'followups' | 'meetings' | 'requirements';

/** One Today's Action Board row: safe fields only (no contact details). Follow-ups carry `dueAt`; requirements `createdAt`. */
export interface ActionBoardRow {
  id: string;
  kind: 'followup' | 'requirement';
  title: string;
  detail: string;
  company: string;
  /** The lead's POC: the name the CRM shows for a lead (owner 2026-12-09). Empty when not recorded. */
  poc: string;
  /** The lead's phone and email (2026-12-11), so a call can start from the board. Empty when not recorded or not visible to the viewer. */
  phone?: string;
  email?: string;
  leadId: string | null;
  stage: string | null;
  status: string;
  dueAt?: string;
  createdAt?: string;
  /** Planned Calls (2026-12-11): the follow-up was marked done; it stays on the list with a green "✓ Done". */
  done?: boolean;
}

export interface ActionBoardPage { category: ActionCategory; total: number; items: ActionBoardRow[]; nextCursor: string | null; hasMore: boolean; snapshotAt: string }

/** The main Dashboard: six KPI cards, then four blocks for one person (the Person filter, else the signed-in user). */
export interface DashboardOverviewData {
  kpis: { totalLeads: number; activeLeads: number; newLeads: number; requirements: number; overdueFollowups: number; leadsWithNoTask: number };
  person: { id: string; isSelf: boolean };
  /** The graph window (inclusive local dates, Asia/Kolkata). */
  window: { from: string; to: string };
  /** New Leads chart window. By Month this is the complete selected year (Jan-Dec). */
  newLeadsWindow: { from: string; to: string };
  actionBoard: { timezone: string; counts: Record<ActionCategory, number>; preview: Record<ActionCategory, ActionBoardRow[]> };
  newLeadsOverTime: Array<{ key: string; label: string; count: number }>;
  funnel: DashboardFunnelGroup[];
  stageTransitions: Array<{ previousStage: string; newStage: string; label: string; leads: number }>;
  /** The Personal Dashboard cards' click-through (2026-12-11): Lead Owner, and the New Leads calendar days. Null for a department view. */
  cardsDrill?: { ownerId: string; newLeadsFrom: string; newLeadsTo: string } | null;
}

export interface LeadsSectionData {
  kpis: { totalLeads: number; activeLeads: number; newLeads: number; requirements: number; overdueFollowups: number; leadsWithNoTask: number; conversionRate: number };
  person: { id: string; isSelf: boolean };
  window: { from: string; to: string };
  newLeadsWindow: { from: string; to: string };
  actionBoard: DashboardOverviewData['actionBoard'];
  newLeadsOverTime: DashboardOverviewData['newLeadsOverTime'];
  stageTransitions: DashboardOverviewData['stageTransitions'];
  pipelineSnapshot: OverviewAnalytics['stageDistribution'];
  lifecycle: Omit<LifecycleAnalytics, 'filters'>;
  companies: Array<{ companyKey: string; companyName: string; leadCount: number; owners: string[]; currentStageDistribution: Record<string, number>; averageLeadScore: number }>;
}

/** One person's work in the earlier activity analysis (the legacy Follow-up report's "Activity by person" rows). */
export interface ActivityPersonRow { personId: string; personName: string; calls: number; connectedCalls: number; otherCalls: number; connectionRate: number; meetings: number; engagements: number; informationAdded: number; stageChanges: number }

/** A chart bucket of the report window (Monday–Sunday weeks, months, days); every chart series is aligned to these. */
export interface ChartBucket { key: string; label: string }
export type ActivityCategoryKey = 'otherLead' | 'call' | 'meeting' | 'followup' | 'requirement' | 'client' | 'informationAdded' | 'stageChange';
export type ActivitySourceKey = 'lead' | 'followup' | 'requirement' | 'client';

/** The eight Activity measures of the canonical activity model (KPI cards, table rows and export use the same names). */
export interface ActivityTotals {
  totalActivities: number; leadActivities: number; completedCalls: number; meetingsHeld: number;
  requirementActivities: number; followupsCompleted: number; informationFieldsAdded: number; stageChanges: number;
}

/**
 * Activity (final structure, 2026-12-01), from the server's canonical activity model: every unique user-performed CRM event (lead
 * activities, follow-up creation and completion, requirement and client activities), one primary category each. `kpis` keeps the earlier
 * figures that Overview's approved cards read; the Activity tab draws `summary`, the six visuals and `table`.
 */
export interface ActivitySectionData {
  kpis: { calls: number; connectedCalls: number; otherCalls: number; meetings: number; engagements: number; informationAdded: number; stageChanges: number; highScoreEngagements: number };
  summary: ActivityTotals;
  granularity: DashboardGroupBy;
  buckets: ChartBucket[];
  /** Column / stack order of the category charts, with labels. */
  categories: Array<{ key: ActivityCategoryKey; label: string }>;
  sources: Array<{ key: ActivitySourceKey; label: string }>;
  /** Counts aligned to `categories`. */
  typeByPerson: Array<{ personId: string; personName: string; counts: number[]; total: number }>;
  /** Counts aligned to `categories`, one row per bucket. */
  typeOverTime: Array<{ key: string; label: string; counts: number[]; total: number }>;
  stageChangeRate: Array<{ personId: string; personName: string; numerator: number; denominator: number; rate: number }>;
  informationAddedRate: Array<{ personId: string; personName: string; numerator: number; denominator: number; rate: number; fieldsAdded: number }>;
  callsMeetingsOverTime: Array<{ key: string; label: string; calls: number; meetings: number }>;
  /** Counts aligned to `sources`, sorted by total. */
  workDistribution: Array<{ personId: string; personName: string; total: number; counts: number[] }>;
  table: Array<{ personId: string; personName: string } & ActivityTotals>;
  /** Overview's eight achievement cards (2026-12-02). Optional: a payload without it shows the cards as unavailable. */
  achievements?: OverviewAchievements;
}

export type AchievementKey = 'leadGeneration' | 'topCalling' | 'meetingMaker' | 'meetingCompletion' | 'topRequirement' | 'trainingCompletion' | 'leadClosure' | 'repeatBusiness';
export interface AchievementCallBreakdown { total: number; completedFollowups: number; scheduledDue: number; scheduledCompleted: number; unscheduled: number }
export interface AchievementLeader { personId: string; personName: string; count: number; numerator: number; denominator: number; percent: number | null; calls?: AchievementCallBreakdown }
/** One achievement card, ranked on the server by count (a tie keeps every leader, each with their own percentage). */
export interface AchievementCard {
  key: AchievementKey;
  title: string;
  unit: 'lead' | 'call';
  status: 'ok' | 'none' | 'unavailable';
  leaders: AchievementLeader[];
  /** The lagging side ("vs", 2026-12-02): lowest count among people with at least one item; absent in older payloads. */
  laggards?: AchievementLeader[];
  definition: string;
  formula: string;
  denominatorLabel: string;
  transition: string | null;
  notes: string[];
  reason?: string;
}
export interface OverviewAchievements { cards: AchievementCard[] }

export interface FollowupSectionData {
  kpis: { pending: number; dueToday: number; overdue: number; missed: number; completedOnTime: number; completedLate: number; onTimeRate: number };
  followups: ManagerAnalytics['followups'];
  activityPeople: ActivityPersonRow[];
}

/** A per-person series aligned to the section's buckets. */
export interface PersonSeries { personId: string; personName: string; counts: number[]; total: number }

/** The six Leads & Follow-up visuals (2026-12-01), aggregated on the server. */
export interface LeadsFollowupVisuals {
  granularity: DashboardGroupBy;
  buckets: ChartBucket[];
  /** Distinct leads created per bucket (`Lead.createdAt`). */
  leadsOverTime: number[];
  /** Distinct leads by current owner, every authorized person (zeros kept), highest first. */
  leadsByPerson: Array<{ personId: string; personName: string; leads: number }>;
  /** All 17 stages in CRM order, zeros kept. */
  leadsByStage: Array<{ stage: string; leads: number; percent: number }>;
  stageTotal: number;
  /** Follow-ups created per bucket, by creator. */
  followupsCreated: PersonSeries[];
  /** Open follow-ups due per bucket, by the responsible person. */
  followupsDue: PersonSeries[];
  /** Converted ÷ worked × 100 per bucket (see the server's conversion rule). */
  conversion: Array<{ personId: string; personName: string; converted: number[]; worked: number[]; rate: number[] }>;
  /** Leads created in the period by the current owner's department: one entry per sales department the viewer's scope reaches. */
  leadsByDepartment: Array<{ departmentId: string; departmentName: string; leads: number }>;
  /** Leads created in the period owned outside the two sales departments (or unowned): in no slice. */
  leadsOutsideSalesDepartments: number;
}

export interface RequirementsClientsSectionData {
  kpis: { total: number; addedInPeriod: number; pending: number; converted: number; fulfilled: number; cancelled: number };
  byStatus: Array<{ status: string; count: number }>;
  byClient: Array<{ clientName: string; requirements: number; pending: number; converted: number; fulfilled: number }>;
  byOwner: Array<{ personId: string; personName: string; requirements: number; pending: number; converted: number; fulfilled: number }>;
  trainerSelection: Array<{ status: string; label: string; count: number }>;
  companies: Array<{ companyKey: string; companyName: string; leadCount: number; requirementsCount: number; informationCompleteness: number; pipelineValue?: number | null; revenueAdded?: number | null }>;
  clientActivity: Array<{ companyKey: string; companyName: string; requirementCount: number; requirementOwner: string | null; currentLeadOwners: string[]; lastRequirementAt: string | null; openPipeline?: number | null; wonRevenue?: number | null }>;
  clientPipeline: Array<{ companyKey: string; companyName: string; leadCount: number; currentStageDistribution: Record<string, number> }>;
  moneyIncluded: boolean;
}

export interface DataHealthSectionData {
  kpis: { informationCompleteness: number; completeLeads: number; totalLeads: number; leadsWithNoTask: number; duplicateAttempts: number };
  missingFields: Array<{ field: string; label: string; missing: number; percentageMissing: number }>;
  ownerQuality: Array<{ personId: string; personName: string; leads: number; averageCompleteness: number; completeLeads: number }>;
  companyQuality: Array<{ companyKey: string; companyName: string; leadCount: number; informationCompleteness: number }>;
  duplicates: Array<{ personId: string; personName: string; duplicateAttempts: number }>;
  leadsWithNoTask: Array<{ leadId: string; company: string; poc: string; owner: string; stage: string }>;
}

export interface RevenueSectionData {
  kpis: { pipelineValue: number | null; wonRevenue: number | null; newBusinessPipeline: number | null; repeatRevenue: number | null };
  trend: Array<{ date: string; value: number | null; deals: number }>;
  business: Array<{ companyKey: string; companyName: string; leadId: string; ownerName: string; stage: string; clientType: string; businessValue: number | null; newBusinessPipeline: number | null; repeatRevenue: number | null; requirementsCount: number; activityCount: number }>;
  companies: Array<{ companyKey: string; companyName: string; leadCount: number; pipelineValue: number | null; revenueAdded: number | null }>;
  people: Array<{ personId: string; personName: string; pipelineOwned: number | null; revenueGenerated: number | null }>;
}

/** Leads & Follow-up: the existing Leads and Follow-up reports, each exactly as its own section shapes it (one request). */
export interface LeadsFollowupSectionData {
  leads: LeadsSectionData;
  followup: FollowupSectionData;
  visuals: LeadsFollowupVisuals;
}

/**
 * Trainers: the trainer pool figures the Trainers page shows (company-wide for `trainers.view`, so the report filters do not apply to
 * them) and Trainer selection from the scoped, filtered requirements report. No rate or contact detail is ever included.
 */
export interface TrainersSectionData {
  poolScope: 'company';
  kpis: { empanelledTrainers: number; readyAvailable: number; assignedOnRole: number; averageRating: number | null };
  trainerSelection: RequirementsClientsSectionData['trainerSelection'];
}

export interface DashboardSectionDataMap {
  dashboard: DashboardOverviewData;
  'leads-followup': LeadsFollowupSectionData;
  activity: ActivitySectionData;
  'requirements-clients': RequirementsClientsSectionData;
  revenue: RevenueSectionData;
  trainers: TrainersSectionData;
  leads: LeadsSectionData;
  'follow-up': FollowupSectionData;
  'data-health': DataHealthSectionData;
}

export interface DashboardExportPayload {
  fileName: string;
  section: DashboardSectionId;
  snapshotAt: string;
  scopeLevel: string;
  range: DashboardReportRange;
  filters: Record<string, string | null>;
  tables: Array<{ title: string; rows: Array<Record<string, unknown>> }>;
}

/** The record lists behind a metric (2026-11-26). Rows hold only safe fields: no contact details, amounts or scope ids. */
export type DashboardDrilldownKind = 'stage-transition' | 'stage-movement' | 'followups-pending' | 'followups-overdue' | 'followups-missed' | 'high-score' | 'information-added';

export interface DashboardDrilldownResponse {
  kind: DashboardDrilldownKind;
  total: number;
  records: Array<Record<string, string | number | null | string[]> & { id: string; leadId: string; company: string; poc?: string }>;
  snapshotAt: string;
  filters: Record<string, string | null>;
}

/** Chart and table options kept in the address (presentation only; never sent to the server). */
export type CompanyMetric = 'leads' | 'requirements' | 'pipeline' | 'revenue';
