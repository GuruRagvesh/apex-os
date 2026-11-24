import type { AnalyticsFilters, FilterOptions, LifecycleAnalytics, ManagerAnalytics, OverviewAnalytics } from "@apex/sales-crm-shared";
import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { reportFileName, safePersonName } from "@apex/sales-crm-shared/lib/display-safe";
import type { ReportArtifact, ReportArtifactSection } from "@apex/sales-crm-shared/lib/report-output";
import { UNASSIGNED_PERSON_ID } from "./analytics-view";

export const ANALYTICS_REPORT_TITLE = "Sales CRM Analytics Report";
export const NO_DATA_MESSAGE = "No data available for the selected filters";
export const DEFAULT_REPORT_TIMEZONE = "Asia/Kolkata";

/** "Sales_CRM_Analytics_Report_2026-11-24" (the shared writer adds ".pdf"). */
export const analyticsReportFileName = (isoDate: string): string => reportFileName(ANALYTICS_REPORT_TITLE, isoDate);

export interface AnalyticsReportInput {
  /** The filters that are applied to the data on screen, never the draft ones. */
  filters: AnalyticsFilters;
  options: FilterOptions | null;
  overview: OverviewAnalytics | null;
  managers: ManagerAnalytics | null;
  lifecycle: LifecycleAnalytics | null;
  generatedBy: string;
  generatedAt: string;
  timezone?: string;
}

const money = (value: number | null | undefined): string => (value === null || value === undefined ? "Hidden" : formatMoney(value));
const percent = (value: number): string => `${value}%`;
const count = (value: number | null | undefined): number => value ?? 0;

/** "2026-11-05" → "5 Nov 2026", read as a calendar day so no time zone can move it. */
export function reportDay(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return "Not specified";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

const named = (list: Array<{ id: string; name: string }> | undefined, id: string | undefined, all: string): string => {
  if (!id) return all;
  const found = list?.find((item) => item.id === id)?.name;
  return found ? safePersonName(found, "Selected filter") : "Selected filter";
};

/** The applied filters in words. An identifier is never written: an unknown choice reads "Selected filter". */
export function appliedFilterRows(filters: AnalyticsFilters, options: FilterOptions | null): Record<string, string> {
  return {
    "Department": named(options?.departments, filters.departmentId, "All departments"),
    Manager: named(options?.owners, filters.ownerId, "All managers"),
    "Employee": named(options?.employees, filters.employeeId, "All employees"),
    "Lead source": filters.leadSource?.trim() ? filters.leadSource.trim() : "All sources",
    "Lead stages": filters.stages?.length ? filters.stages.join(", ") : "All stages",
  };
}

const section = (title: string, rows: Record<string, unknown>[]): ReportArtifactSection => ({ title, rows, emptyMessage: NO_DATA_MESSAGE });
const facts = (title: string, keyValue: Record<string, unknown> | null): ReportArtifactSection => ({ title, rows: [], keyValue: keyValue ?? {}, emptyMessage: NO_DATA_MESSAGE });

const LEADER_LABELS: Array<[string, string, string]> = [
  ["leadGeneration", "Lead generation", "New leads added"],
  ["calling", "Calling", "Calls made"],
  ["stageMovement", "Stage movement", "Stage changes"],
  ["information", "Information added", "Fields added"],
];

/**
 * The Analytics report, built from the three views the person was already allowed to read. Every column is named here in plain words;
 * nothing is copied across from the API objects, so an identifier, a colour code or an amount the person may not see
 * (the API sends it as null, shown "Hidden") cannot reach the document.
 */
export function buildAnalyticsReportArtifact(input: AnalyticsReportInput): ReportArtifact {
  const { filters, options, overview, managers, lifecycle } = input;
  const people = managers?.personPerformance ?? [];
  const sections: ReportArtifactSection[] = [];

  // Lead metrics
  sections.push(
    facts("Lead Metrics", overview ? {
      "New leads added": overview.kpis.newClientsAdded,
      "New leads approached": overview.kpis.newClientsApproached,
      "Active leads": overview.activeLeads,
      "Conversion rate": percent(overview.kpis.conversionRate),
      "Lead information completeness": overview.kpis.leadInformationRatio,
      ...(managers ? { "New leads without a known creator": count(managers.kpis.newLeadsUnassigned) } : {}),
    } : null),
    section("Lead Stage Distribution", (overview?.stageDistribution ?? []).map((row) => ({
      Stage: row.stage, "Leads": row.leadCount, "Share of leads": percent(row.percentageOfTotal), Requirements: row.requirementsCount, "Average days in stage": row.averageStageAgeDays,
    }))),
  );

  // Follow-up performance
  sections.push(
    facts("Follow-up Performance", managers ? {
      "On time": managers.followups.onTime, "Completed late": managers.followups.completedLate, Missed: managers.followups.missed,
      Overdue: managers.followups.overdue, Pending: managers.followups.pending, "On-time rate": percent(managers.followups.onTimeRate),
      "Overdue tasks": managers.attentionCounts.overdueTasks, "Missed tasks": managers.attentionCounts.missedTasks, "Leads with no task": managers.attentionCounts.leadsWithNoTask,
    } : null),
  );

  // Team activity leaders
  sections.push(section("Team Activity Leaders", managers ? LEADER_LABELS.map(([key, category, metric]) => {
    const leader = managers.leaders[key];
    return { Category: category, Leader: leader ? safePersonName(leader.personName, "Unassigned") : "No leader in this period", Measure: metric, Value: leader ? leader.value : 0 };
  }) : []));

  // Employee performance details: split in three tables so no column is squeezed
  const named_ = people.map((row) => ({ ...row, label: row.personId === UNASSIGNED_PERSON_ID ? "Unassigned" : safePersonName(row.personName, "Unassigned") }));
  sections.push(
    section("Employee Performance: Activity", named_.map((row) => ({
      Employee: row.label, Role: row.role ?? "Not recorded", Department: row.department ?? "Not recorded", "New leads": row.newLeads, Calls: row.calls, "Connected calls": row.connectedCalls,
      "Connection rate": percent(row.connectionRate), "Stage changes": row.stageChanges, "Information added": row.informationAdded, "Total activity": row.totalActivity,
    }))),
    section("Employee Performance: Follow-ups", named_.map((row) => ({
      Employee: row.label, "On time": row.onTimeFollowups, "Completed late": row.completedLateFollowups, Pending: row.pendingFollowups, Overdue: row.overdueFollowups, Missed: row.missedFollowups,
    }))),
    section("Employee Performance: Portfolio and Value", named_.map((row) => ({
      Employee: row.label, "Current leads": row.currentLeadPortfolio, Conversions: row.conversionsPerformed, "Pipeline owned": money(row.pipelineOwned), "Revenue generated": money(row.revenueGenerated),
    }))),
  );

  // Company-based analysis
  sections.push(
    section("Company Analysis", (overview?.companyAnalysis ?? []).map((row) => ({
      Company: row.companyName, Leads: row.leadCount, Requirements: row.requirementsCount, "Information completeness": percent(row.informationCompleteness), "Pipeline value": money(row.pipelineValue), "Revenue added": money(row.revenueAdded),
    }))),
    section("New and Repeat Business", (overview?.newBusinessVsRepeatBusiness ?? []).map((row) => ({
      Company: row.companyName, Owner: safePersonName(row.ownerName, "Unassigned"), Stage: row.stage, "Client type": row.clientType, "New pipeline": money(row.newBusinessPipeline), "Repeat revenue": money(row.repeatRevenue), "Business value": money(row.businessValue),
    }))),
  );

  // Lead lifecycle
  const moves = lifecycle?.transitions ?? [];
  const forward = moves.filter((row) => row.direction === "forward").reduce((sum, row) => sum + row.movementCount, 0);
  const backward = moves.filter((row) => row.direction === "backward").reduce((sum, row) => sum + row.movementCount, 0);
  const pairs = new Map<string, { from: string; to: string; direction: string; moves: number }>();
  for (const row of moves) {
    const key = `${row.previousStage}\u0000${row.newStage}`;
    const entry = pairs.get(key) ?? { from: row.previousStage, to: row.newStage, direction: row.direction === "forward" ? "Forward" : "Backward", moves: 0 };
    entry.moves += row.movementCount;
    pairs.set(key, entry);
  }
  const order = (stage: string) => { const index = lifecycle?.stages.indexOf(stage) ?? -1; return index < 0 ? 999 : index; };
  sections.push(
    facts("Lead Lifecycle Summary", lifecycle ? { "Total stage movements": lifecycle.totalMovements, "Forward movements": forward, "Backward movements": backward, "People who moved leads": new Set(moves.map((row) => row.employeeName)).size } : null),
    section("Stage Movement", [...pairs.values()].sort((a, b) => order(a.from) - order(b.from) || order(a.to) - order(b.to)).map((row) => ({ "From stage": row.from, "To stage": row.to, Direction: row.direction, Movements: row.moves }))),
    section("Stage Movement by Employee", moves.map((row) => ({
      Employee: safePersonName(row.employeeName, "Unassigned"), Department: row.departmentName || "Not recorded", "From stage": row.previousStage, "To stage": row.newStage, Direction: row.direction === "forward" ? "Forward" : "Backward", Movements: row.movementCount,
    }))),
  );

  // Requirements and sourcing
  sections.push(section("Requirements and Sourcing", (overview?.requirementContributors ?? []).map((row) => ({
    Company: row.companyName, Requirements: row.requirementCount,
    "Status breakdown": Object.entries(row.requirementStatusDistribution).map(([status, total]) => `${status}: ${total}`).join(", ") || "Not recorded",
    "Requirement owner": row.requirementOwner ? safePersonName(row.requirementOwner, "Unassigned") : "Not recorded", "Open pipeline": money(row.openPipeline), "Won revenue": money(row.wonRevenue),
  }))));

  const kpis = overview?.kpis;
  const executive = facts("Executive Summary", kpis ? {
      "New leads added": kpis.newClientsAdded, "Active leads": overview!.activeLeads, "Conversion rate": percent(kpis.conversionRate),
      "Pipeline value": money(kpis.pipelineValue), "Revenue added": money(kpis.revenueAdded), "Requirements added": kpis.requirementsAdded,
      ...(managers ? { "Calls made": managers.kpis.callCount, "On-time follow-up rate": percent(managers.followups.onTimeRate) } : {}),
    } : null);
  return {
    title: ANALYTICS_REPORT_TITLE,
    subtitle: `Sales CRM analytics for ${reportDay(filters.from)} to ${reportDay(filters.to)}`,
    generatedBy: input.generatedBy || "Sales CRM",
    generatedAt: input.generatedAt,
    metadataFirst: true,
    context: { "Date range": `${reportDay(filters.from)} to ${reportDay(filters.to)}`, Timezone: input.timezone || DEFAULT_REPORT_TIMEZONE },
    filters: appliedFilterRows(filters, options),
    sections: [executive, ...sections],
  };
}
