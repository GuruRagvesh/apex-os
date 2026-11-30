"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Import, Link2, Plus, RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ErrorPanel,
  ForbiddenPanel,
  LoadingSkeleton,
  classifyCrmError,
  useAuth,
  type DashboardGroupBy,
  type DashboardSectionDataMap,
  type DashboardSectionFilters,
  type DashboardSectionId,
} from "@apex/sales-crm-shared";
import { salesCrmDashboardApi, salesCrmImportExportApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import ImportWorkflowDialog from "@apex/sales-crm-shared/components/ImportWorkflowDialog";
import Toast from "@apex/sales-crm-shared/components/Toast";
import QuickAdd from "./QuickAdd";
import FilterBar from "./FilterBar";
import { defaultCalendarRange } from "./DateRangePicker";
import SectionView from "./SectionView";
import SectionTabs from "./SectionTabs";
import ExportDialog, { type ExportFormat } from "./ExportDialog";
import RecordsDialog, { type DrillRequest } from "./RecordsDialog";
import { dashboardAccess } from "../lib/dashboard-access";
import { exportArtifact } from "../lib/dashboard-export";
import { FILTER_KEYS, SECTION_LABELS, VIEW_KEYS, parseFilters, parseGroupBy, parseView, resetFilters, resolveSection, shareUrl, writeDashboardParams, writeView, type DashboardView } from "../lib/dashboard-url";
import { linksFor } from "../lib/dashboard-view";
import { downloadReportExport } from "@apex/sales-crm-shared/lib/report-output";
import styles from "../styles/sales-analytics.module.css";

/**
 * The unified Sales Analytics Dashboard (`/sales-crm`, `/sales-crm/dashboard`; `/sales-crm/analytics` redirects here). One page,
 * role-aware through the entitlement's typed actions: Employees see their own lifetime Dashboard, Team Leads add the four report
 * sections and the filter bar, Managers add Data Health and Revenue, Admins add Import. The section and filters live in the address.
 * The server re-checks every section, filter, export and import, and every figure is calculated there. Account switches remount it.
 */
export default function SalesCrmDashboard() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <DashboardWorkspace key={userId} userId={userId} userName={user?.name ?? ""} />;
}

type Dialog = "quickAdd" | "export" | "import" | null;
const DASHBOARD_PAYLOAD_VERSION = "combined-reports-v2";

function DashboardWorkspace({ userId, userName }: { userId: string; userName: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const access = useMemo(() => dashboardAccess(entitlement), [entitlement]);
  const links = useMemo(() => linksFor(entitlement?.actions ?? []), [entitlement]);
  const allowed = access.sections.length > 0;

  // An unknown or refused section never renders or loads: the first allowed one is used and the address is corrected.
  const section = resolveSection(params, access.sections);
  const filters = useMemo(() => {
    const parsed = parseFilters(params, access.filters);
    if (access.filters && !parsed.ranges && !parsed.period && !parsed.month && !parsed.from && !parsed.to) parsed.ranges = defaultCalendarRange();
    return parsed;
  }, [params, access.filters]);
  const chosenGroupBy = parseGroupBy(params);
  const view = useMemo(() => parseView(params), [params]);
  const resetDisabled = ![...FILTER_KEYS, ...VIEW_KEYS].some((key) => params.has(key));
  useEffect(() => {
    if (section && params.get("section") !== section) router.replace(`${pathname}?${writeDashboardParams(new URLSearchParams(params.toString()), { section }).toString()}`, { scroll: false });
  }, [section, params, pathname, router]);

  const navigate = useCallback((next: URLSearchParams) => router.push(`${pathname}?${next.toString()}`, { scroll: false }), [router, pathname]);
  const current = () => new URLSearchParams(params.toString());
  const setSection = (next: DashboardSectionId) => navigate(writeDashboardParams(current(), { section: next }));
  const setFilters = (next: DashboardSectionFilters) => navigate(writeDashboardParams(current(), { filters: next }));
  const setGroupBy = (next: DashboardGroupBy) => navigate(writeDashboardParams(current(), { groupBy: next }));
  const setView = (next: Partial<DashboardView>) => navigate(writeView(current(), next));
  // Drilldowns apply a filter and stay on the current section; the server revalidates the person or company for this viewer.
  const onPerson = access.filters ? (personId: string) => setFilters({ ...filters, personId }) : undefined;
  const onCompany = access.filters ? (companyKey: string) => setFilters({ ...filters, companyKey }) : undefined;
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [shareMessage, setShareMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const requestParams = { ...filters, ...(chosenGroupBy ? { groupBy: chosenGroupBy } : {}) };
  // Keep pre-consolidation Dashboard/Leads responses out of this component after a hot reload.
  const base = ["sales-crm", "dashboard", DASHBOARD_PAYLOAD_VERSION, userId] as const;
  const sectionQuery = useQuery({
    queryKey: [...base, "section", section, JSON.stringify(requestParams)],
    enabled: Boolean(userId) && Boolean(section),
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const response = await salesCrmDashboardApi.section(section as DashboardSectionId, requestParams, signal);
      assertCurrentSectionPayload(response.section, response.data);
      return response;
    },
  });
  const optionsQuery = useQuery({
    queryKey: [...base, "filter-options"],
    enabled: Boolean(userId) && access.filters,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
    queryFn: ({ signal }) => salesCrmDashboardApi.filterOptions(signal),
  });

  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState<string | null>(null);
  // A revocation closes every dialog at once: each renders only while its own capability still holds.
  const openDialog = dialog === "export" && !access.export ? null : dialog === "import" && !access.import ? null : allowed ? dialog : null;

  /** Share: copy a link to exactly this view (section, validated filters, grouping, Company Analytics options); nothing else. */
  const copyLink = async () => {
    if (!section) return;
    const options = optionsQuery.data;
    const url = shareUrl(window.location.origin, pathname, {
      section, filters, groupBy: chosenGroupBy, view,
      allowedPeople: new Set(options?.people.map((p) => p.id) ?? []),
    });
    try {
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(url); } catch { copyWithSelection(url); }
      } else {
        copyWithSelection(url);
      }
      setShareMessage({ ok: true, text: "Link copied. Whoever opens it sees only what their own access allows." });
    } catch {
      setShareMessage({ ok: false, text: "The link could not be copied. Copy it from the address bar instead." });
    }
  };

  const runExport = async (format: ExportFormat) => {
    if (!section) return;
    try {
      if (format === "csv") {
        const { blob, fileName } = await salesCrmDashboardApi.exportSectionCsv(section, requestParams);
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url; anchor.download = fileName; anchor.click();
        URL.revokeObjectURL(url);
        setToast(`${fileName} downloaded.`);
      } else {
        const payload = await salesCrmDashboardApi.exportSection(section, requestParams, "pdf");
        const fileName = await downloadReportExport({ format: "pdf", fileName: payload.fileName }, exportArtifact(payload, SECTION_LABELS[section]));
        setToast(`${fileName} downloaded.`);
      }
      setDialog(null);
    } catch (error) {
      setToast(classifyCrmError(error).message || "Export failed. Please try again.");
    }
  };

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "dashboard", DASHBOARD_PAYLOAD_VERSION, userId] });
  }, [qc, userId]);
  useEffect(() => {
    window.addEventListener("salescrm:refresh-dashboard", refresh);
    return () => window.removeEventListener("salescrm:refresh-dashboard", refresh);
  }, [refresh]);

  if (!allowed || !section) {
    return <main className={styles.workspace}><ForbiddenPanel title="Dashboard is not part of your Sales CRM access" message="Ask an administrator if you need access to the Sales CRM." /></main>;
  }

  // Data that belongs to another section (kept while the next one loads) is never drawn under the wrong tab.
  const envelope = sectionQuery.data && sectionQuery.data.section === section ? sectionQuery.data : null;
  const failure = sectionQuery.isError ? classifyCrmError(sectionQuery.error) : null;
  const groupBy = envelope?.groupBy ?? chosenGroupBy ?? "day";
  const asOf = envelope ? new Date(envelope.snapshotAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <main className={styles.workspace}>
      <header className={styles.hero}>
        <div className={styles.heroTop}>
          <div>
            <p className={styles.eyebrow}>Sales CRM</p>
            <h1 className={styles.title}>Sales Analytics</h1>
            <p className={styles.shareStatus} role={shareMessage && !shareMessage.ok ? "alert" : "status"}>{shareMessage?.text ?? ""}</p>
            <p className={styles.asOf} aria-live="polite">{asOf ? `Data as of ${asOf}` : "Loading the latest data…"}{access.filters ? "" : " · Your own leads and work, all time"}</p>
          </div>
          <div className={styles.heroActions}>
            <button type="button" className={styles.heroButton} onClick={refresh} disabled={sectionQuery.isFetching} aria-label="Refresh data">
              <RefreshCw size={16} aria-hidden="true" className={sectionQuery.isFetching ? "animate-spin" : ""} /> Refresh
            </button>
            {access.import && <button type="button" className={styles.heroButton} onClick={() => setDialog("import")}><Import size={16} aria-hidden="true" /> Import</button>}
            {access.export && <button type="button" className={styles.heroButton} onClick={() => setDialog("export")} disabled={!envelope}><Download size={16} aria-hidden="true" /> Export</button>}
            <button type="button" className={styles.heroButton} onClick={() => void copyLink()}><Link2 size={16} aria-hidden="true" /> Share</button>
            {access.quickAdd && <button type="button" className={styles.heroPrimary} onClick={() => setDialog("quickAdd")}><Plus size={16} aria-hidden="true" /> Quick Add</button>}
          </div>
        </div>
        {access.sections.length > 1 && <SectionTabs sections={access.sections} active={section} onSelect={setSection} />}
        {access.filters && (
          <FilterBar filters={filters} options={optionsQuery.data ?? null} loading={optionsQuery.isPending} onChange={setFilters} onReset={() => navigate(resetFilters(current()))} resetDisabled={resetDisabled} self={section === "dashboard" || section === "leads" ? { id: userId, name: userName } : undefined} />
        )}
      </header>

      {failure && failure.kind !== "cancelled" && (
        failure.kind === "forbidden"
          ? <ForbiddenPanel message={failure.message} />
          : <ErrorPanel title="This report could not be loaded" message={failure.message} onRetry={() => void sectionQuery.refetch()} />
      )}
      {!envelope && !failure && <LoadingSkeleton rows={8} label={`Loading ${SECTION_LABELS[section]}`} />}
      {envelope && !failure && (
        <SectionView
          section={section}
          data={envelope.data as DashboardSectionDataMap[typeof section]}
          links={links}
          groupBy={groupBy}
          onGroupBy={setGroupBy}
          onPerson={onPerson}
          onCompany={onCompany}
          onDrill={setDrill}
          view={view}
          onView={setView}
          canFilter={access.filters}
          overview={{
            boardFilters: { departmentId: filters.departmentId, personId: filters.personId, companyKey: filters.companyKey },
            userId,
            personName: optionsQuery.data?.people.find((person) => person.id === filters.personId)?.name
              ?? optionsQuery.data?.departments.find((department) => department.id === filters.departmentId)?.name
              ?? "your scope",
            canComplete: (entitlement?.actions ?? []).includes("followups.manage"),
          }}
        />
      )}

      {openDialog === "quickAdd" && <QuickAdd userId={userId} onClose={() => setDialog(null)} />}
      {openDialog === "import" && (
        <ImportWorkflowDialog
          id="dashboard-lead-import"
          title="Import leads"
          subtitle="The server checks every row first. Nothing is saved until you confirm."
          requiredAction="leads.import"
          accept=".csv,text/csv"
          fileHint="CSV file (maximum 5 MB, 1,000 rows)"
          run={(file, dryRun) => salesCrmImportExportApi.leadImport(file, dryRun)}
          loadHistory={() => salesCrmImportExportApi.history("leads")}
          onApplied={() => { window.dispatchEvent(new Event("salescrm:leads-imported")); refresh(); }}
          onClose={() => setDialog(null)}
        />
      )}
      {openDialog === "export" && <ExportDialog sectionLabel={SECTION_LABELS[section]} onExport={runExport} onClose={() => setDialog(null)} />}
      {drill && allowed && <RecordsDialog request={drill} params={filters} userId={userId} canOpenLeads={links.leads} onClose={() => setDrill(null)} />}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </main>
  );
}

/** Fallback copy for browsers or embedded views that refuse the async clipboard: select the text and copy it. Throws if that fails too. */
function copyWithSelection(text: string) {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("copy refused");
}

function assertCurrentSectionPayload(section: DashboardSectionId, data: unknown): void {
  if (!data || typeof data !== "object") throw dashboardPayloadError("The Dashboard API returned an invalid report. Refresh and try again.");
  const value = data as Record<string, unknown>;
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
}

function dashboardPayloadError(message: string): Error & { status: number; code: string } {
  return Object.assign(new Error(message), {
    status: 409,
    code: "SALES_CRM_DASHBOARD_PAYLOAD_OUTDATED",
  });
}
