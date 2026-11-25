// Sales CRM — Dashboard types (WP-16). Everything here is what the server returns: counts, work lists and money already scoped
// and redacted for the person asking. A money figure is `null` ("Hidden") when any deal in it is hidden from them, never 0.

export type DashboardMode = "personal" | "team";
export type DashboardRange = "today" | "week" | "month" | "all";

export interface DashboardQueryParams {
  mode: DashboardMode;
  dateRange: DashboardRange;
}

export interface DashboardMeta {
  mode: DashboardMode;
  dateRange: DashboardRange;
  timezone: string;
  rangeStart: string | null;
}

export interface DashboardFunnelGroup {
  groupName: string;
  /** Exact backend stages counted in this row; used when opening the filtered Leads list. */
  stages: string[];
  count: number;
  meaning: string;
  color: string;
  isBottleneck: boolean;
}

export interface DashboardSummary {
  totalLeads: number;
  activeLeads: number;
  activeLeadsPercentage: number;
  newLeads: number;
  conversionRate: number;
  convertedLeads: number;
  opportunityPipeline: number;
  opportunityValue: number | null;
  revenue: number | null;
  /** Won revenue dated inside the server's current UTC calendar year. A null bucket is hidden by the money rule. */
  revenueTrendYear: number;
  revenueTrend: Array<{ label: string; value: number | null }>;
  /** Won deals outside the chart year, or without wonAt, remain in total revenue but not in the chart. */
  revenueTrendExcludedDeals: number;
  requirementsCaptured: { total: number; new: number; inProgress: number; converted: number };
  activeDeals: { count: number; value: number | null };
  leadFunnel: DashboardFunnelGroup[];
  moneyHidden: boolean;
  meta: DashboardMeta;
}

export interface DashboardWorkItem {
  id: string;
  time: string;
  type: string;
  leadCompany: string;
  owner: string;
  action: string;
  leadId: string;
  status: "Overdue" | "Pending";
  dueAt: string;
}

export interface DashboardOverdueFollowup {
  followupId: string;
  leadId: string;
  company: string;
  poc: string;
  followupType: string;
  nextAction: string;
  dueAt: string;
  createdById: string | null;
  createdByName: string | null;
  overdueSince: string;
}

export interface DashboardActionBoard {
  summary: { callsDue: number; followupsOverdue: number; followupsDue: number; meetingsToday: number; requirementsPending: number };
  overdueFollowups: DashboardOverdueFollowup[];
  workList: DashboardWorkItem[];
  meta: DashboardMeta;
}

export interface DashboardOwnerRow {
  ownerId: string;
  ownerName: string;
  leads: number;
  followups: number;
  requirements: number;
  deals: number;
  risk: number;
  duplicateAttempts: number;
}

export interface DashboardAttentionItem {
  id: string;
  title: string;
  instruction: string;
  type: "warning" | "error";
  leadId: string;
}

/** The four endpoints put together, as the widgets use them. */
export interface DashboardData {
  summary: DashboardSummary;
  actionBoard: DashboardActionBoard;
  ownerPerformance: DashboardOwnerRow[];
  needsAttention: DashboardAttentionItem[];
}
