import { keepPreviousData } from "@tanstack/react-query";
import type { DashboardSectionId, DashboardSectionParams } from "@apex/sales-crm-shared";
import { salesCrmDashboardApi } from "@apex/sales-crm-shared/api";

/**
 * The one query definition for a Dashboard section. The section tab and the Overview summary both use it, so they share one cache
 * entry per section and filter set: opening a tab after Overview (or the other way round) reuses the same server response, and nothing
 * is fetched twice or invalidated broadly. The server decides scope and every figure on each request.
 */
// Keep pre-consolidation Dashboard/Leads responses out of the page after a hot reload.
export const DASHBOARD_PAYLOAD_VERSION = "combined-reports-v2";
export const dashboardQueryBase = (userId: string) => ["sales-crm", "dashboard", DASHBOARD_PAYLOAD_VERSION, userId] as const;

export function sectionQueryOptions(userId: string, section: DashboardSectionId | null, params: DashboardSectionParams) {
  return {
    queryKey: [...dashboardQueryBase(userId), "section", section, JSON.stringify(params)] as const,
    enabled: Boolean(userId) && Boolean(section),
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const response = await salesCrmDashboardApi.section(section as DashboardSectionId, params, signal);
      assertCurrentSectionPayload(response.section, response.data);
      return response;
    },
  };
}

export function assertCurrentSectionPayload(section: DashboardSectionId, data: unknown): void {
  if (!data || typeof data !== "object") throw dashboardPayloadError("The Dashboard API returned an invalid report. Refresh and try again.");
  const value = data as Record<string, unknown>;
  if (section === "leads-followup") {
    if (!value.leads || !value.followup) throw dashboardPayloadError("The Dashboard API returned an outdated Leads & Follow-up report. Refresh after the backend has reloaded.");
    assertCurrentSectionPayload("leads", value.leads);
    assertCurrentSectionPayload("follow-up", value.followup);
  }
  if (section === "leads") {
    const person = value.person as Record<string, unknown> | undefined;
    const valid = person && typeof person.isSelf === "boolean"
      && value.actionBoard && Array.isArray(value.newLeadsOverTime)
      && Array.isArray(value.stageTransitions) && Array.isArray(value.pipelineSnapshot)
      && value.lifecycle && Array.isArray(value.companies);
    if (!valid) throw dashboardPayloadError("The Dashboard API returned an outdated Leads report. Refresh after the backend has reloaded.");
  }
  if (section === "follow-up" && !Array.isArray(value.activityPeople)) {
    throw dashboardPayloadError("The Dashboard API returned an outdated Follow-up report. Refresh after the backend has reloaded.");
  }
  if (section === "trainers" && (!value.kpis || !Array.isArray(value.trainerSelection))) {
    throw dashboardPayloadError("The Dashboard API returned an outdated Trainers report. Refresh after the backend has reloaded.");
  }
}

function dashboardPayloadError(message: string): Error & { status: number; code: string } {
  return Object.assign(new Error(message), {
    status: 409,
    code: "SALES_CRM_DASHBOARD_PAYLOAD_OUTDATED",
  });
}
