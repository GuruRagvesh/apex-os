// Sales CRM — unified Sales Analytics Dashboard response types (2026-11-25). The server decides every value: sections, scope,
// filter choices and money visibility. Money is `number | null`: `null` is an amount the viewer may not see ("Hidden"), never zero.
import type { LifecycleAnalytics, ManagerAnalytics, OverviewAnalytics } from './analytics';
import type { DashboardFunnelGroup } from './dashboard';

export type DashboardSectionId = 'dashboard' | 'leads' | 'activity' | 'follow-up' | 'requirements-clients' | 'data-health' | 'revenue';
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
  personId?: string;
  businessUnitId?: string;
  companyKey?: string;
  stage?: string;
  source?: string;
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
  people: Array<{ id: string; name: string }>;
  businessUnits: Array<{ id: string; name: string }>;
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
  leadId: string | null;
  stage: string | null;
  status: string;
  dueAt?: string;
  createdAt?: string;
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
}

export interface LeadsSectionData {
  kpis: { leadsAdded: number; totalLeads: number; activeLeads: number; stageChanges: number; conversionRate: number };
  leadsAddedOverTime: Array<{ date: string; value: number }>;
  pipelineSnapshot: OverviewAnalytics['stageDistribution'];
  progression: DashboardFunnelGroup[];
  lifecycle: Omit<LifecycleAnalytics, 'filters'>;
  sources: Array<{ source: string; leads: number; active: number; advanced: number; converted: number; advanceRate: number }>;
  people: Array<{ personId: string; personName: string; newLeads: number; stageChanges: number; conversionsPerformed: number; currentLeadPortfolio: number }>;
  companies: Array<{ companyKey: string; companyName: string; leadCount: number; owners: string[]; currentStageDistribution: Record<string, number>; averageLeadScore: number }>;
}

export interface ActivitySectionData {
  kpis: { calls: number; connectedCalls: number; otherCalls: number; meetings: number; engagements: number; informationAdded: number; stageChanges: number; highScoreEngagements: number };
  pattern: ManagerAnalytics['recentPattern'];
  leaders: ManagerAnalytics['leaders'];
  people: Array<{ personId: string; personName: string; calls: number; connectedCalls: number; otherCalls: number; connectionRate: number; meetings: number; engagements: number; informationAdded: number; stageChanges: number }>;
}

export interface FollowupSectionData {
  kpis: { pending: number; dueToday: number; overdue: number; missed: number; completedOnTime: number; completedLate: number; onTimeRate: number };
  followups: ManagerAnalytics['followups'];
  people: Array<{ personId: string; personName: string; onTime: number; completedLate: number; pending: number; overdue: number; missed: number }>;
  overdueList: Array<{ followupId: string; leadId: string; company: string; type: string; nextAction: string; dueAt: string; responsible: string; status: 'overdue' | 'missed' }>;
  overdueTotal: number;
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

export interface DashboardSectionDataMap {
  dashboard: DashboardOverviewData;
  leads: LeadsSectionData;
  activity: ActivitySectionData;
  'follow-up': FollowupSectionData;
  'requirements-clients': RequirementsClientsSectionData;
  'data-health': DataHealthSectionData;
  revenue: RevenueSectionData;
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
  records: Array<Record<string, string | number | null | string[]> & { id: string; leadId: string; company: string }>;
  snapshotAt: string;
  filters: Record<string, string | null>;
}

/** Chart and table options kept in the address (presentation only; never sent to the server). */
export type CompanyMetric = 'leads' | 'requirements' | 'pipeline' | 'revenue';
