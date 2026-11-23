/**
 * Dashboard 09 (Business Overview, GET /insights/company/dashboard): every
 * word, number and rule in one place.
 *
 * Every word below is PROPOSED and awaits owner approval. Businesses and
 * Accounts do not exist in the schema, and neither do deliverables or output
 * quantities, so every number and chart that needs them is "Not available
 * yet" (docs/insights/NOT_AVAILABLE.md).
 */
import type { NumberDefinition } from '../attendance/attendance.definitions';

export const COMPANY_KPI_KEYS = ['businesses', 'activeAccounts', 'activeProjects', 'totalHours', 'outputsDelivered', 'pendingApproval'] as const;
export const COMPANY_CHART_KEYS = [
  'hoursByMonthAndBusiness',
  'hoursByBusiness',
  'hoursByDepartmentAndBusiness',
  'hoursVsOutputsByDepartment',
  'outputsTrendByBusiness',
  'pendingByDepartment',
] as const;
export type CompanyKpiKey = (typeof COMPANY_KPI_KEYS)[number];
export type CompanyChartKey = (typeof COMPANY_CHART_KEYS)[number];

export const DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'businesses', label: 'Businesses', info: 'Not available yet: Apex does not store businesses.', rule: 'Not available yet. The schema has no Business model.' },
  { id: 'activeAccounts', label: 'Active Accounts', info: 'Not available yet: Apex does not store client accounts.', rule: 'Not available yet. The schema has no Account model.' },
  {
    id: 'activeProjects',
    label: 'Active Projects',
    info: 'Projects with status Active that have started.',
    rule: "Dashboard 05's Active Projects, for the same reader and filters: running projects (isRunning: status ACTIVE, start day today or earlier, or no start day) in view by the Projects screens' access rule (ProjectsInsightsService.projectWhere: admins and HR every project, or with the top-bar department that department's projects and their own; managers and team leads their departments' projects and their own; anyone else their own). The Department filter narrows by the project's department (\"No department\": projects with none); the Person filter to projects that person is a member of.",
  },
  {
    id: 'totalHours',
    label: 'Total Hours',
    info: 'Tracked work time on tickets in the period; running timers count to now.',
    rule: 'Elapsed Hours (TicketLedgerService.getEmployeeWorkSecondsMany): ASSIGNEE ticket_time_logs rows with countsAsWork = true, of people in view, whose timer started in the period. A closed row counts its durationSeconds; a running row counts to now. Tickets with no project are counted (group "No project").',
  },
  { id: 'outputsDelivered', label: 'Outputs Delivered', info: 'Not available yet: Apex does not store outputs.', rule: 'Not available yet. The schema has no Deliverable model and no output quantity.' },
  {
    id: 'pendingApproval',
    label: 'Pending Approval',
    info: 'Tickets in review with no finished review yet.',
    rule: "Tickets with status REVIEW whose latest review cycle has no decision (or that have no review cycle yet), owned by people in view; for a company reader with no person chosen, also tickets nobody owns. Waiting since = the latest cycle's review start, else the ticket's review start, else its submit time.",
  },
];

export const DASHBOARD_CHARTS: Array<{ id: CompanyChartKey; title: string; info: string }> = [
  { id: 'hoursByMonthAndBusiness', title: 'Hours by Month and Business', info: 'Not available yet: needs a Business on each ticket or project.' },
  { id: 'hoursByBusiness', title: 'Hours by Business', info: 'Not available yet: needs a Business on each ticket or project.' },
  { id: 'hoursByDepartmentAndBusiness', title: 'Hours by Department and Business', info: 'Not available yet: needs a Business on each ticket or project.' },
  { id: 'hoursVsOutputsByDepartment', title: 'Hours vs Outputs by Department', info: 'Not available yet: needs a Deliverable or an output quantity.' },
  { id: 'outputsTrendByBusiness', title: 'Outputs Trend by Business', info: 'Not available yet: needs a Deliverable and a Business.' },
  {
    id: 'pendingByDepartment',
    title: 'Pending Approval by Department',
    info: "Pending approvals by the owner's department (a ticket nobody owns: the ticket's own department), split by how long they have waited. Empty department: \"No department\".",
  },
];

/** Parts of the page the stored data cannot give, with the exact missing field or model. */
export const NOT_AVAILABLE: Partial<Record<CompanyKpiKey | CompanyChartKey, string>> = {
  businesses: 'needs a Business model',
  activeAccounts: 'needs an Account (client account) model',
  outputsDelivered: 'needs a Deliverable model or an output quantity on Ticket',
  hoursByMonthAndBusiness: 'needs a Business model and a business link on Ticket or Project',
  hoursByBusiness: 'needs a Business model and a business link on Ticket or Project',
  hoursByDepartmentAndBusiness: 'needs a Business model and a business link on Ticket or Project',
  hoursVsOutputsByDepartment: 'needs a Deliverable model or an output quantity on Ticket',
  outputsTrendByBusiness: 'needs a Deliverable model or an output quantity, and a Business model',
};

/** The review-cycle fields these rules read (ReviewCycleLog). */
export interface ReviewCycleRow {
  cycleNo: number;
  decision: string | null;
  reviewStartedAt: Date | null;
}

/**
 * Pending Approval (task definition): status REVIEW with no finished review.
 * A review is finished when its cycle has a decision (ticket-ledger.service.ts
 * endReviewCycle writes decision and reviewEndedAt together). Only the latest
 * cycle counts: earlier cycles of a ticket sent back for rework are finished.
 */
export function isPendingApproval(status: string, latest: ReviewCycleRow | null): boolean {
  return status === 'REVIEW' && (latest == null || latest.decision == null);
}

/** The latest cycle (highest cycleNo) of each ticket. */
export function latestCycles<T extends ReviewCycleRow & { ticketId: string }>(cycles: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const c of cycles) {
    const seen = out.get(c.ticketId);
    if (!seen || c.cycleNo > seen.cycleNo) out.set(c.ticketId, c);
  }
  return out;
}

/** When a pending ticket started waiting, or null when no time is stored. */
export function waitingSince(latest: ReviewCycleRow | null, ticket: { reviewStartedAt: Date | null; submittedAt: Date | null }): Date | null {
  return latest?.reviewStartedAt ?? ticket.reviewStartedAt ?? ticket.submittedAt ?? null;
}

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval.
 *  - Total Hours: at least one long-running timer in view
 *    (insights-shared.definitions.ts LONG_RUNNING_TIMER_HOURS, owner request).
 *  - Pending Approval: at least one has waited MORE than reviewWaitDays.
 *  - Pending Approval by Department: a department has one waiting more than reviewWaitDays.
 */
export const COMPANY_FLAG_RULES = {
  /** Days a pending approval may wait before it needs attention (exactly 2 days is not flagged). */
  reviewWaitDays: 2,
} as const;

export const COMPANY_FLAG_TEXT: Partial<Record<CompanyKpiKey | CompanyChartKey, string>> = {
  totalHours: 'Includes at least one timer running for more than 10 hours.',
  pendingApproval: 'At least one approval has waited more than 2 days.',
  pendingByDepartment: 'A department has an approval waiting more than 2 days.',
};

/** True when a ticket waiting since `since` has waited more than reviewWaitDays at `now`. */
export function isOverWait(since: Date | null, now: Date): boolean {
  return since != null && now.getTime() - since.getTime() > COMPANY_FLAG_RULES.reviewWaitDays * 86_400_000;
}

export interface CompanyFlagInput {
  longRunningTimers: number;
  pendingOverWait: number;
  pendingByDepartment: Array<{ overWait: number }>;
}

/** Applies the flag rules. Parts that are not available are never flagged. */
export function companyFlags(input: CompanyFlagInput): Record<CompanyKpiKey | CompanyChartKey, boolean> {
  return {
    businesses: false,
    activeAccounts: false,
    activeProjects: false,
    totalHours: input.longRunningTimers > 0,
    outputsDelivered: false,
    pendingApproval: input.pendingOverWait > 0,
    hoursByMonthAndBusiness: false,
    hoursByBusiness: false,
    hoursByDepartmentAndBusiness: false,
    hoursVsOutputsByDepartment: false,
    outputsTrendByBusiness: false,
    pendingByDepartment: input.pendingByDepartment.some((d) => d.overWait > 0),
  };
}

export const COMPANY_DASHBOARD_DEFINITIONS = {
  numbers: DASHBOARD_NUMBERS,
  charts: DASHBOARD_CHARTS,
  notAvailable: NOT_AVAILABLE,
  flagRules: COMPANY_FLAG_RULES,
  status: 'PROPOSED' as const,
};
