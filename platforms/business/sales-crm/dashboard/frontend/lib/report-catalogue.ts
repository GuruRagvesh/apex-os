import type { DashboardTab } from "./dashboard-url";

/**
 * The Analytics and Reports catalogue as the browser lists it (2026-12-07). Titles, slugs and statuses mirror the server's
 * `ANALYTICS_REPORTS` (backend/src/modules/business/sales-crm/dashboard/analytics-reports.ts); a unit test keeps them identical.
 * The server returns each report's full definition, date basis and open questions with its data.
 */
export const REPORT_CATALOGUE = [
  { slug: "activity", title: "Activity Report", status: "ready", summary: "Activities by person, lead, type and date." },
  { slug: "leads-no-contact", title: "Leads with No Contact", status: "pending", summary: "Leads not contacted. Definition pending owner confirmation." },
  { slug: "leads-no-task", title: "Leads with No Task", status: "ready", summary: "Leads with no manually added activity, task or follow-up, ever." },
  { slug: "last-connect", title: "Last Connect Report by Days", status: "pending", summary: "Days since the last recorded communication. Definition pending owner confirmation." },
  { slug: "stage-changes", title: "Lead Stage Change Analysis", status: "ready", summary: "Stage transitions, who made them and when." },
  { slug: "leads-no-information", title: "Leads with No Information", status: "pending", summary: "Leads missing required information. Definition pending owner confirmation." },
  { slug: "new-leads", title: "New Lead Addition Report", status: "ready", summary: "Leads created in the period and who created them." },
  { slug: "first-contact", title: "First Contact Report", status: "pending", summary: "Time from creation to first contact. Definition pending owner confirmation." },
  { slug: "lead-stages", title: "Lead Stage Analysis", status: "ready", summary: "Leads in each stage right now." },
  { slug: "pipeline", title: "Lead Pipeline Report", status: "partial", summary: "Leads per pipeline stage group. Further measures pending owner confirmation." },
  { slug: "follow-ups", title: "Lead Follow-up Report", status: "ready", summary: "Planned, pending, completed and overdue follow-ups." },
  { slug: "duplicates", title: "Lead Duplicate Report", status: "pending", summary: "Possible duplicate groups (never merged). Definition pending owner confirmation." },
  { slug: "sources", title: "Lead Source Report", status: "ready", summary: "Leads created in the period, by recorded source." },
] as const;

export type ReportSlug = (typeof REPORT_CATALOGUE)[number]["slug"];
export const isReportSlug = (value: string): value is ReportSlug => REPORT_CATALOGUE.some((report) => report.slug === value);

/** Reports that describe the current state: the Date filter does not apply to them and is not offered. */
export const SNAPSHOT_REPORTS: ReadonlySet<string> = new Set(["leads-no-task", "lead-stages", "pipeline"]);

/** The six analytic pages (the former Dashboard sections), with what each covers. */
export const ANALYTICS_SECTION_CATALOGUE: Array<{ section: DashboardTab; title: string; summary: string }> = [
  { section: "overview", title: "Overview", summary: "Headline figures from every report section." },
  { section: "leads-followup", title: "Leads & Follow-up", summary: "Leads, stages, owners and follow-up work." },
  { section: "activity", title: "Activity", summary: "Calls, meetings, engagements and achievements." },
  { section: "requirements-clients", title: "Requirements & Clients", summary: "Requirements by status, client and owner." },
  { section: "revenue", title: "Revenue", summary: "Pipeline value and won revenue." },
  { section: "trainers", title: "Trainers", summary: "Trainer pool and trainer selection." },
];
