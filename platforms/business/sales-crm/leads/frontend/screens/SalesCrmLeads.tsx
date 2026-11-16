"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Settings2, RefreshCw } from "lucide-react";
import { Lead, LeadStage, ColumnConfig, useAuth, classifyCrmError, LoadingSkeleton, ErrorPanel, ForbiddenPanel, NotFoundPanel } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { getLeadsStats, filterAndSearchLeads, ownerOptionsFromLeads, DEFAULT_LEAD_SORT, LeadFilterState, LeadSortState, LeadKpiFilter } from "../api/lead-calculations";
import { mapBackendLead, buildCreatePayload } from "../api/lead-adapter";
import LeadCreate from "../components/LeadCreate";
import LeadStats, { LeadKpiCardKey } from "../components/LeadStats";
import LeadFilters from "../components/LeadFilters";
import LeadList from "../components/LeadList";
import LeadDetail from "../components/LeadDetail";
import ColumnManager from "../components/ColumnManager";
import OwnershipPipeline from "../components/OwnershipPipeline";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const DEFAULT_COLUMNS: ColumnConfig[] = [
  { id: "leadOwner", label: "Lead Owner", visible: true },
  { id: "company", label: "Company", visible: true },
  { id: "poc", label: "POC", visible: true },
  { id: "contact", label: "Email / Phone", visible: true },
  { id: "stage", label: "Stage", visible: true },
  { id: "score", label: "Score", visible: true },
  { id: "activity", label: "Last Activity", visible: true },
  { id: "action", label: "Action", visible: true },
];

const KPI_VALUES = new Set<LeadKpiFilter>(["active", "pendingFollowups", "qualified"]);
const BULK_STAGES: LeadStage[] = ["Created", "Cold", "Level 0", "Level 1", "Level 2", "Closed", "Invalid"];
const NOTICE_MS = 4000;

function LeadsPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const qc = useQueryClient();

  // What the person may do comes from the session's entitlement; the server decides again on every request.
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("leads.view");
  const canCreate = actions.includes("leads.create");
  const canBulk = actions.includes("leads.bulk");
  const canReassign = actions.includes("leads.reassign");

  const querySearch = searchParams.get("search") || "";
  const queryOwner = searchParams.get("owner") || "";
  const queryStage = searchParams.get("stage") || "";
  const querySource = searchParams.get("source") || "";
  const queryAlert = searchParams.get("alert") || "";
  const queryOverdue = searchParams.get("overdue") === "1";
  const queryKpiRaw = searchParams.get("kpi") || "";
  const queryKpi = KPI_VALUES.has(queryKpiRaw as LeadKpiFilter) ? (queryKpiRaw as LeadKpiFilter) : undefined;
  const queryLeadId = searchParams.get("leadId") || "";
  const queryAction = searchParams.get("action") || "";
  const isAddLeadMode = queryAction === "add" || queryAction === "add-linkedin";

  // Every query key carries the signed-in person, so one person's rows can never be shown to the next (account switch).
  const leadsKey = ["sales-crm", "leads", userId, queryOverdue] as const;
  // Rows of the pages already loaded while the rest are still coming. Tied to the person and filter they were loaded for.
  const [partial, setPartial] = useState<{ key: string; rows: any[]; total: number } | null>(null);
  const partialKey = `${userId}|${queryOverdue}`;
  const partialRows = partial && partial.key === partialKey ? partial : null;

  const leadsQuery = useQuery({
    queryKey: leadsKey,
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      try {
        return await salesCrmLeadsApi.getAll({
          overdueOnly: queryOverdue,
          signal,
          onPage: (rows, loaded, total) => { if (loaded < total) setPartial({ key: partialKey, rows: [...rows], total }); },
        });
      } finally {
        setPartial(null);
      }
    },
  });

  const ownersQuery = useQuery({
    queryKey: ["sales-crm", "lead-owners", userId],
    enabled: Boolean(userId) && canReassign,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => salesCrmLeadsApi.getEligibleOwners(),
  });

  const columnsQuery = useQuery({
    queryKey: ["sales-crm", "lead-columns", userId],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => (await salesCrmLeadsApi.getColumns())?.columns ?? [],
  });

  const detailQuery = useQuery({
    queryKey: ["sales-crm", "lead", userId, queryLeadId],
    enabled: Boolean(userId) && canView && Boolean(queryLeadId),
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => mapBackendLead(await salesCrmLeadsApi.getOne(queryLeadId, signal)),
  });

  const loadedRows = leadsQuery.data;
  const partialList = partialRows?.rows;
  const leads = useMemo(() => ((loadedRows ?? partialList ?? []) as any[]).map(mapBackendLead), [loadedRows, partialList]);
  const eligibleOwners = ownersQuery.data ?? [];
  const ownerFilterOptions = useMemo(() => ownerOptionsFromLeads(leads), [leads]);
  const sourceChoices = useMemo(() => Array.from(new Set(leads.map((l) => l.leadSource).filter(Boolean))), [leads]);
  const columns: ColumnConfig[] = (columnsQuery.data as ColumnConfig[] | undefined)?.length ? (columnsQuery.data as ColumnConfig[]) : DEFAULT_COLUMNS;

  const [filters, setFilters] = useState<LeadFilterState>({ owner: queryOwner, stage: queryStage, source: querySource, alert: queryAlert, kpi: queryKpi });
  const [sortState, setSortState] = useState<LeadSortState>(DEFAULT_LEAD_SORT);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ message: string; type: "error" | "success" } | null>(null);
  const [showColumnManager, setShowColumnManager] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const showNotice = useCallback((message: string, type: "error" | "success") => {
    setNotice({ message, type });
    window.setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);

  // Account switch: drop everything that belonged to the previous person. The screen state is reset during
  // render (the person changed), the cached server data in an effect.
  const [seenUserId, setSeenUserId] = useState(userId);
  if (seenUserId !== userId) {
    setSeenUserId(userId);
    setSelectedIds([]);
    setNotice(null);
    setDeleteError("");
    setShowColumnManager(false);
  }
  useEffect(() => {
    qc.removeQueries({ queryKey: ["sales-crm"], predicate: (query) => query.queryKey[2] !== userId });
  }, [userId, qc]);

  const invalidateLeads = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "leads", userId] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "lead", userId] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "lead-owners", userId] });
  }, [qc, userId]);
  // The import dialog (in the shell's top bar) tells this screen when an apply has added leads.
  useEffect(() => {
    window.addEventListener("salescrm:leads-imported", invalidateLeads);
    return () => window.removeEventListener("salescrm:leads-imported", invalidateLeads);
  }, [invalidateLeads]);

  const goTo = (mutate: (params: URLSearchParams) => void, method: "push" | "replace" = "push") => {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    const query = params.toString();
    router[method](query ? `${pathname}?${query}` : pathname);
  };

  const handleCancelAdd = () => goTo((p) => p.delete("action"), "replace");
  const handleSelectLead = (leadId: string) => goTo((p) => p.set("leadId", leadId));
  const handleBackToList = () => goTo((p) => { p.delete("leadId"); p.delete("tab"); p.delete("action"); });

  const handleSaveNewLead = async (newLead: Lead, idempotencyKey?: string) => {
    const created: any = await salesCrmLeadsApi.create(buildCreatePayload(newLead, { ownerId: undefined }), idempotencyKey);
    const warnings = Array.isArray(created?.duplicateWarnings) ? created.duplicateWarnings : [];
    invalidateLeads();
    handleCancelAdd();
    if (warnings.length) {
      const text = warnings.map((w: { type: string; count: number }) => (w.type === "EMAIL" ? `${w.count} other lead(s) share this email` : `${w.count} other lead(s) have the same company and contact`)).join("; ");
      showNotice(`Lead created. Possible duplicate: ${text}.`, "success");
    } else {
      showNotice("Lead created.", "success");
    }
  };

  const handleClearFilters = () => {
    setFilters({ owner: "", stage: "", source: "", alert: "", kpi: undefined });
    setSortState(DEFAULT_LEAD_SORT);
    router.push(pathname);
  };

  const handleSelectKpi = (kpi: LeadKpiCardKey) => {
    const next = kpi === "total" ? undefined : (kpi as LeadKpiFilter);
    setFilters({ owner: "", stage: "", source: "", alert: "", kpi: next });
    setSortState(DEFAULT_LEAD_SORT);
    setSelectedIds([]);
    router.replace(next ? `${pathname}?kpi=${next}` : pathname);
  };

  const handleToggleOverdue = (next: boolean) => goTo((p) => { if (next) p.set("overdue", "1"); else p.delete("overdue"); }, "replace");

  const handleUpdateLead = (updated: Lead) => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "leads", userId] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "lead", userId, updated.id] });
  };

  const handleDeleteLead = async (leadId: string) => {
    setDeleteError("");
    try {
      await salesCrmLeadsApi.remove(leadId);
    } catch (err) {
      setDeleteError(classifyCrmError(err).message);
      return;
    }
    invalidateLeads();
    handleBackToList();
    showNotice("Lead archived.", "success");
  };

  const handleSetColumns = (next: ColumnConfig[]) => {
    qc.setQueryData(["sales-crm", "lead-columns", userId], next);
    salesCrmLeadsApi.saveColumns(next).catch((err) => showNotice(`Column preferences were not saved: ${classifyCrmError(err).message}`, "error"));
  };

  const filteredLeads = useMemo(
    () => filterAndSearchLeads(leads, querySearch, { ...filters, overdueOnly: queryOverdue }, sortState),
    [leads, querySearch, filters, queryOverdue, sortState],
  );
  const stats = useMemo(() => getLeadsStats(leads), [leads]);

  const handleToggleSelect = (leadId: string) => setSelectedIds((prev) => (prev.includes(leadId) ? prev.filter((id) => id !== leadId) : [...prev, leadId]));
  const handleToggleSelectAll = () => setSelectedIds(selectedIds.length === filteredLeads.length ? [] : filteredLeads.map((l) => l.id));

  const runBulk = async (body: { ownerId?: string; leadStage?: string }, success: string) => {
    try {
      const result: any = await salesCrmLeadsApi.bulkUpdate({ leadIds: selectedIds, ...body });
      const skipped = result?.skipped ? ` (${result.skipped} not changed)` : "";
      invalidateLeads();
      setSelectedIds([]);
      showNotice(`${success}${skipped}`, "success");
    } catch (err) {
      showNotice(classifyCrmError(err).message, "error");
      invalidateLeads(); // an ineligible owner or a changed lead: reload what the server holds
    }
  };

  const loadError = leadsQuery.error ? classifyCrmError(leadsQuery.error) : null;
  const detailError = detailQuery.error ? classifyCrmError(detailQuery.error) : null;
  const listLoading = leadsQuery.isLoading && leads.length === 0;
  const loadingMore = Boolean(partialRows) && leadsQuery.isFetching;

  const renderListError = () => {
    if (!loadError || loadError.kind === "cancelled") return null;
    if (loadError.kind === "forbidden") return <ForbiddenPanel message={loadError.message} />;
    return <ErrorPanel title="Leads could not be loaded" message={loadError.message} onRetry={() => void leadsQuery.refetch()} />;
  };

  let content: React.ReactNode;
  if (!canView) {
    content = <ForbiddenPanel title="You don't have access to Leads" message="Your Sales CRM functions don't include viewing leads." />;
  } else if (isAddLeadMode) {
    content = canCreate ? (
      <LeadCreate onCancel={handleCancelAdd} onSave={handleSaveNewLead} existingLeads={leads} linkedinMode={queryAction === "add-linkedin"} />
    ) : (
      <ForbiddenPanel title="You can't create leads" message="Your Sales CRM functions don't include creating leads." onBack={handleCancelAdd} />
    );
  } else if (queryLeadId) {
    if (detailQuery.isLoading) {
      content = <LoadingSkeleton rows={8} label="Loading lead" />;
    } else if (detailError && detailError.kind !== "cancelled") {
      content = detailError.kind === "not-found" ? <NotFoundPanel onBack={handleBackToList} />
        : detailError.kind === "forbidden" ? <ForbiddenPanel message={detailError.message} onBack={handleBackToList} />
        : <ErrorPanel title="This lead could not be loaded" message={detailError.message} onRetry={() => void detailQuery.refetch()} />;
    } else if (detailQuery.data) {
      content = (
        <LeadDetail
          lead={detailQuery.data}
          onBack={handleBackToList}
          onUpdate={handleUpdateLead}
          onDelete={handleDeleteLead}
          deleteError={deleteError}
          assignableUsers={eligibleOwners}
        />
      );
    } else {
      content = <LoadingSkeleton rows={8} label="Loading lead" />;
    }
  } else if (listLoading) {
    content = <LoadingSkeleton rows={8} label="Loading leads" />;
  } else if (loadError && loadError.kind !== "cancelled" && leads.length === 0) {
    content = renderListError();
  } else {
    content = (
      <>
        <div className={styles["lead-list-summary-row"]}>
          <LeadStats stats={stats} active={(filters.kpi as LeadKpiCardKey | undefined) ?? "total"} onSelect={handleSelectKpi} />
          <div className={styles["lead-list-toolbar"]}>
            {canCreate && (
              <>
                <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => goTo((p) => p.set("action", "add"))}>Add Lead</button>
                <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => goTo((p) => p.set("action", "add-linkedin"))}>Add LinkedIn Lead</button>
              </>
            )}
            <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["lead-list-columns-button"]}`} onClick={() => void leadsQuery.refetch()} title="Refresh" aria-label="Refresh leads">
              <RefreshCw size={18} aria-hidden="true" />
            </button>
            <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["lead-list-columns-button"]}`} onClick={() => setShowColumnManager(true)} title="Manage Columns">
              <Settings2 size={18} aria-hidden="true" />
              <span className="lead-hide-mobile">Columns</span>
            </button>
          </div>
        </div>

        <LeadFilters
          filters={filters}
          setFilters={setFilters}
          sortState={sortState}
          setSortState={setSortState}
          onClear={handleClearFilters}
          assignableUsers={ownerFilterOptions}
          overdueOnly={queryOverdue}
          onToggleOverdue={handleToggleOverdue}
          extraSources={sourceChoices}
        />

        {loadingMore && partialRows && (
          <div role="status" className={styles["lead-loading-more"]}>Loading more leads… {partialRows.rows.length} of {partialRows.total}</div>
        )}
        {loadError && loadError.kind !== "cancelled" && leads.length > 0 && (
          <div role="alert" className={styles["lead-field-error-text"]}>
            Some leads could not be loaded ({loadError.message}).{" "}
            <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => void leadsQuery.refetch()}>Retry</button>
          </div>
        )}

        {canBulk && selectedIds.length > 0 && (
          <div className={`${ui["ui-card"]} ui-p-3 ${styles["lead-mb-4"]} ${styles["lead-flex"]} ${styles["lead-align-center"]} ${styles["lead-justify-between"]} ${styles["lead-bg-hover"]} ${styles["lead-bulk-action-bar"]}`}>
            <span className={styles["lead-text-medium"]}>{selectedIds.length} Selected</span>
            <div className={`${styles["lead-flex"]} ${styles["lead-gap-3"]} ${styles["lead-align-center"]}`}>
              {canReassign && (
                <select
                  aria-label="Bulk assign owner"
                  className={`${ui["ui-select"]} ${styles["lead-bulk-select"]}`}
                  onChange={(e) => {
                    const ownerId = e.target.value;
                    e.target.value = "";
                    if (ownerId) void runBulk({ ownerId }, `Assigned ${selectedIds.length} lead(s)`);
                  }}
                >
                  <option value="">Bulk Assign Owner...</option>
                  {eligibleOwners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              )}
              <select
                aria-label="Bulk change stage"
                className={`${ui["ui-select"]} ${styles["lead-bulk-select"]}`}
                onChange={(e) => {
                  const leadStage = e.target.value;
                  e.target.value = "";
                  if (leadStage) void runBulk({ leadStage }, `Changed ${selectedIds.length} lead(s) to ${leadStage}`);
                }}
              >
                <option value="">Bulk Change Stage...</option>
                {BULK_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
              </select>
            </div>
          </div>
        )}

        <LeadList
          leads={filteredLeads}
          columns={columns}
          onSelectLead={handleSelectLead}
          onUpdateLead={handleUpdateLead}
          canBulkManage={canBulk}
          selectedIds={selectedIds}
          onToggleSelect={handleToggleSelect}
          onToggleSelectAll={handleToggleSelectAll}
          assignableUsers={eligibleOwners}
          onQuickAddActivity={(leadId) => goTo((p) => { p.set("leadId", leadId); p.set("action", "add-activity"); })}
        />
        {leads.length === 0 && !leadsQuery.isFetching && !loadError && (
          <p className={styles["lead-table-empty"]}>{canCreate ? "No leads yet. Use Add Lead to create the first one." : "No leads yet."}</p>
        )}
        {/* WP-11b: the approval pipeline sits below the list, as in the standalone CRM. Keyed by person so nothing carries over on an account switch. */}
        <OwnershipPipeline key={userId} onOpenLead={handleSelectLead} />
        {showColumnManager && <ColumnManager columns={columns} setColumns={handleSetColumns} onClose={() => setShowColumnManager(false)} />}
      </>
    );
  }

  return (
    <div className={`${styles["lead-page-container"]} ${queryLeadId ? styles["lead-page-container--detail"] : ""}`}>
      {notice && (
        <div role={notice.type === "error" ? "alert" : "status"} className={`${ui["ui-card"]} ui-p-3 ${notice.type === "error" ? "ui-badge-error" : ui["ui-badge-success"]} ${styles["lead-mb-4"]} ${styles["lead-br-md"]}`}>
          {notice.message}
        </div>
      )}
      {content}
    </div>
  );
}

export default function SalesCrmLeads() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} label="Loading" />}>
      <LeadsPageContent />
    </Suspense>
  );
}
