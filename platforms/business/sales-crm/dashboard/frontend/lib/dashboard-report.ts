import type { DashboardData } from "@apex/sales-crm-shared";
import { formatDateTime } from "@apex/sales-crm-shared/lib/crm-format";
import { friendlyDashboardMode, friendlyDateRange, friendlyToken, reportFileName, safePersonName } from "@apex/sales-crm-shared/lib/display-safe";
import type { ReportArtifact } from "@apex/sales-crm-shared/lib/report-output";
import { moneyText } from "./dashboard-view";

/** The default name offered in the Export dialog: "Sales_CRM_Dashboard_Report_2026-11-23". */
export const dashboardReportFileName = (isoDate: string): string => reportFileName("Sales CRM Dashboard Report", isoDate);

const SEVERITY: Record<string, string> = { error: "Urgent", warning: "Warning", info: "Information", success: "Good news" };

export interface DashboardReportInput {
  data: DashboardData;
  dashboardType: string;
  mode: string;
  dateRange: string;
  userName?: string;
  generatedAt: string;
}

/**
 * What the dashboard report and its share package contain. Every row is built here from named, readable columns: no identifier,
 * colour code, internal field name or raw token is ever copied across from the API objects, which keep their ids for routing.
 */
export function buildDashboardArtifact({ data, dashboardType, mode, dateRange, userName, generatedAt }: DashboardReportInput): ReportArtifact {
  const { summary: s, actionBoard: board } = data;
  return {
    title: `${dashboardType} Dashboard`,
    subtitle: "Sales CRM dashboard snapshot",
    generatedBy: userName || "Sales CRM",
    generatedAt,
    context: {
      "Dashboard type": dashboardType,
      "Dashboard mode": friendlyDashboardMode(mode),
      "Date range": friendlyDateRange(dateRange),
      Timezone: s.meta.timezone,
    },
    summary: {
      "Total leads": s.totalLeads,
      "Active leads": s.activeLeads,
      "Active leads percentage": `${s.activeLeadsPercentage}%`,
      "New leads": s.newLeads,
      "Conversion rate": `${s.conversionRate}%`,
      "Opportunity pipeline": s.opportunityPipeline,
      "Opportunity value": moneyText(s.opportunityValue),
      Revenue: moneyText(s.revenue),
      "Active deals": s.activeDeals.count,
      "Active deal value": moneyText(s.activeDeals.value),
    },
    filters: { "Date range": friendlyDateRange(dateRange), "Dashboard mode": friendlyDashboardMode(mode) },
    sections: [
      {
        title: "Requirements Captured",
        rows: [{ Total: s.requirementsCaptured.total, New: s.requirementsCaptured.new, "In progress": s.requirementsCaptured.inProgress, Converted: s.requirementsCaptured.converted }],
      },
      {
        title: "Lead Funnel",
        rows: s.leadFunnel.map((row) => ({ "Stage group": row.groupName, "Included stages": row.stages.join(", "), Meaning: row.meaning, "Lead count": row.count, Bottleneck: row.isBottleneck ? "Yes" : "No" })),
      },
      {
        title: "Action Board Summary",
        rows: [{ "Calls due": board.summary.callsDue, "Follow-ups overdue": board.summary.followupsOverdue, "Follow-ups due": board.summary.followupsDue, "Meetings today": board.summary.meetingsToday, "Requirements pending": board.summary.requirementsPending }],
      },
      {
        title: "Action Board Worklist",
        rows: board.workList.map((row) => ({ Time: row.time, Type: row.type, "Lead company": row.leadCompany, Owner: safePersonName(row.owner, "Unassigned"), Action: row.action, Status: friendlyToken(row.status), Due: formatDateTime(row.dueAt) })),
      },
      {
        title: "Owner Performance",
        rows: data.ownerPerformance.map((row) => ({ Owner: safePersonName(row.ownerName), Leads: row.leads, "Follow-ups": row.followups, Requirements: row.requirements, Deals: row.deals, Risk: row.risk, "Duplicate attempts": row.duplicateAttempts })),
      },
      {
        title: "Needs Attention",
        rows: data.needsAttention.map((row) => ({ Alert: row.title, Severity: SEVERITY[row.type] ?? friendlyToken(row.type), "Action required": row.instruction })),
      },
    ],
  };
}
