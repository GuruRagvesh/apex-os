"use client";

import { useCallback, useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, type DashboardData, type DashboardMode, type DashboardRange } from "@apex/sales-crm-shared";
import { salesCrmDashboardApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import ExportModal from "@apex/sales-crm-shared/components/ExportModal";
import Toast from "@apex/sales-crm-shared/components/Toast";
import { ReportArtifact, createSharePackage, downloadReportExport } from "@apex/sales-crm-shared/lib/report-output";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import DashboardHeader from "./DashboardHeader";
import QuickAdd from "./QuickAdd";
import SalesDashboard from "./SalesDashboard";
import ShareModal from "./ShareModal";
import { linksFor, moneyText } from "../lib/dashboard-view";

const MODE_KEY = "salescrm_default_dashboard";

/**
 * The Sales CRM Dashboard (`/sales-crm`, `/sales-crm/dashboard`): the standalone CRM's D01-D13 from four server reads. The
 * server decides which leads count (the caller's entitlement scope; `team` is that effective scope) and hides deal money, so
 * Export and Share package exactly what arrived. Account switches remount it, which drops the previous person's results.
 */
export default function SalesCrmDashboard() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <DashboardContent key={userId} userId={userId} userName={user?.name ?? ""} />;
}

function readSavedMode(): DashboardMode {
  try { return window.localStorage.getItem(MODE_KEY) === "team" ? "team" : "personal"; } catch { return "personal"; }
}

function DashboardContent({ userId, userName }: { userId: string; userName: string }) {
  const qc = useQueryClient();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const actions = entitlement?.actions ?? [];
  const allowed = Boolean(entitlement?.hasWorkspaceAccess) && actions.includes("crm.workspace.open");
  const canSeeTeam = allowed && entitlement?.scope?.level !== "OWN";
  const links = linksFor(actions);

  const [savedMode, setSavedMode] = useState<DashboardMode>(readSavedMode);
  const mode: DashboardMode = canSeeTeam ? savedMode : "personal";
  const [dateRange, setDateRange] = useState<DashboardRange>("all");
  const [dashboardType, setDashboardType] = useState("Sales");
  const [dialog, setDialog] = useState<"quickAdd" | "export" | "share" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // A revocation closes every dialog at once: they only render while the person still has workspace access.
  const openDialog = allowed ? dialog : null;

  const changeMode = (next: DashboardMode) => {
    setSavedMode(next);
    try { window.localStorage.setItem(MODE_KEY, next); } catch { /* the saved choice is a convenience only */ }
  };

  const params = { mode, dateRange };
  const base = ["sales-crm", "dashboard", userId, mode, dateRange] as const;
  const common = { enabled: Boolean(userId) && allowed, retry: false, refetchOnWindowFocus: false, placeholderData: keepPreviousData } as const;
  const summary = useQuery({ ...common, queryKey: [...base, "summary"], queryFn: ({ signal }) => salesCrmDashboardApi.summary(params, signal) });
  const actionBoard = useQuery({ ...common, queryKey: [...base, "action-board"], queryFn: ({ signal }) => salesCrmDashboardApi.actionBoard(params, signal) });
  const ownerPerformance = useQuery({ ...common, queryKey: [...base, "owner-performance"], queryFn: ({ signal }) => salesCrmDashboardApi.ownerPerformance(params, signal) });
  const needsAttention = useQuery({ ...common, queryKey: [...base, "needs-attention"], queryFn: ({ signal }) => salesCrmDashboardApi.needsAttention(params, signal) });
  const queries = [summary, actionBoard, ownerPerformance, needsAttention];

  const refresh = useCallback(() => { void qc.invalidateQueries({ queryKey: ["sales-crm", "dashboard", userId] }); }, [qc, userId]);
  // The top bar's refresh button announces itself with this event.
  useEffect(() => {
    window.addEventListener("salescrm:refresh-dashboard", refresh);
    return () => window.removeEventListener("salescrm:refresh-dashboard", refresh);
  }, [refresh]);

  const header = (
    <DashboardHeader
      canSeeTeam={canSeeTeam}
      dashboardMode={mode}
      setDashboardMode={changeMode}
      dateRange={dateRange}
      setDateRange={setDateRange}
      onRefresh={refresh}
      isRefreshing={queries.some((query) => query.isFetching)}
      onQuickAdd={() => setDialog("quickAdd")}
      dashboardType={dashboardType}
      setDashboardType={setDashboardType}
      onExport={() => setDialog("export")}
      onShare={() => setDialog("share")}
      canExport={Boolean(summary.data && actionBoard.data && ownerPerformance.data && needsAttention.data)}
    />
  );

  if (!allowed) {
    return <div className={styles["dash-container"]}><ForbiddenPanel title="Dashboard is not part of your Sales CRM access" message="Ask an administrator if you need access to the Sales CRM." /></div>;
  }

  const failed = queries.find((query) => query.isError);
  const failure = failed ? classifyCrmError(failed.error) : null;
  const data: DashboardData | null = summary.data && actionBoard.data && ownerPerformance.data && needsAttention.data
    ? { summary: summary.data, actionBoard: actionBoard.data, ownerPerformance: ownerPerformance.data, needsAttention: needsAttention.data }
    : null;

  const buildArtifact = (): ReportArtifact | null => {
    if (!data) return null;
    const { summary: s, actionBoard: board } = data;
    return {
      title: `${dashboardType} Dashboard`,
      subtitle: "Sales CRM dashboard snapshot",
      generatedBy: userName || "Sales CRM",
      generatedAt: new Date().toISOString(),
      context: { dashboardType, dashboardMode: mode, dateRange, timezone: s.meta.timezone },
      summary: {
        totalLeads: s.totalLeads, activeLeads: s.activeLeads, activeLeadsPercentage: `${s.activeLeadsPercentage}%`, newLeads: s.newLeads, conversionRate: `${s.conversionRate}%`,
        opportunityPipeline: s.opportunityPipeline, opportunityValue: moneyText(s.opportunityValue), revenue: moneyText(s.revenue), activeDeals: s.activeDeals.count, activeDealValue: moneyText(s.activeDeals.value),
      },
      filters: { dateRange, dashboardMode: mode },
      sections: [
        { title: "Requirements Captured", rows: [{ ...s.requirementsCaptured }] },
        { title: "Lead Funnel", rows: s.leadFunnel.map((row) => ({ ...row })) },
        { title: "Action Board Summary", rows: [{ ...board.summary }] },
        { title: "Action Board Worklist", rows: board.workList.map((row) => ({ ...row })) },
        { title: "Owner Performance", rows: data.ownerPerformance.map((row) => ({ ...row })) },
        { title: "Needs Attention", rows: data.needsAttention.map((row) => ({ ...row })) },
      ],
    };
  };

  const empty = data && data.summary.totalLeads === 0 && data.ownerPerformance.length === 0 && data.actionBoard.workList.length === 0 && data.needsAttention.length === 0;

  return (
    <div className={styles["dash-container"]}>
      {openDialog === "quickAdd" && <QuickAdd userId={userId} onClose={() => setDialog(null)} />}
      {header}
      {failure && failure.kind !== "cancelled" && (
        failure.kind === "forbidden"
          ? <ForbiddenPanel message={failure.message} />
          : <ErrorPanel title="The dashboard could not be loaded" message={failure.message} onRetry={() => queries.filter((query) => query.isError).forEach((query) => void query.refetch())} />
      )}
      {!data && !failure && <LoadingSkeleton rows={8} label="Loading your dashboard" />}
      {data && empty && <div role="status" className={styles["dash-hidden"]}>There are no leads in this view yet. Add a lead, or choose a wider period.</div>}
      {data && !failure && <SalesDashboard data={data} dashboardType={dashboardType} links={links} />}

      {openDialog === "export" && (
        <ExportModal
          onClose={() => setDialog(null)}
          onExport={async (action) => {
            const artifact = buildArtifact();
            if (!artifact) { setToast("Dashboard data is still loading."); return; }
            try {
              const fileName = await downloadReportExport(action, artifact);
              setToast(`${fileName} downloaded successfully.`);
            } catch (err) {
              setToast(err instanceof Error ? err.message : "Export failed. Please try again.");
            }
          }}
        />
      )}
      {openDialog === "share" && (
        <ShareModal
          onClose={() => setDialog(null)}
          onShare={async (action) => {
            const artifact = buildArtifact();
            if (!artifact) { setToast("Dashboard data is still loading."); return; }
            const result = await createSharePackage(action, artifact);
            setToast(result.copied ? `${result.fileName} downloaded and copied.` : `${result.fileName} downloaded.`);
          }}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
