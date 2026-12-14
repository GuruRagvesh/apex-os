"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Lead, LeadStage, ColumnConfig, Role, useAuth, classifyCrmError, LoadingSkeleton, ErrorPanel, ForbiddenPanel, NotFoundPanel } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { SearchableSelect, Select } from "@apex/shared-ui";
import { filterAndSearchLeads, LeadFilterState, LeadKpiFilter, leadListFilters, leadSummaryFilters } from "../api/lead-calculations";
import { EMPTY_LEAD_SELECTION, parseLeadFilters, sameLeadSelection, writeLeadFilters } from "../api/lead-filter-url";
import { mapBackendLead, buildCreatePayload } from "../api/lead-adapter";
import { applyBulkLeadResult, clearLeadCachePatches, insertCreatedLead, leadCacheSequence, overlayLeadPatches, refreshLeadListsAfterImport, removeArchivedLead, syncLeadAfterMutation } from "../api/lead-cache";
import LeadCreate from "../components/LeadCreate";
import LeadStats, { LeadKpiCardKey } from "../components/LeadStats";
import LeadFilters from "../components/LeadFilters";
import LeadList from "../components/LeadList";
import LeadDetail from "../components/LeadDetail";
import ColumnManager from "../components/ColumnManager";
import ArchivedLeads from "../components/ArchivedLeads";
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

const BULK_STAGES: LeadStage[] = ["Created", "Cold", "Level 0", "Level 1", "Level 2", "Closed", "Invalid"];
const NOTICE_MS = 4000;
const SORT_STORAGE_KEY = "sales-crm.leads.sortDirection";

function readSortDirection(): "asc" | "desc" {
  try { return window.localStorage.getItem(SORT_STORAGE_KEY) === "asc" ? "asc" : "desc"; } catch { return "desc"; }
}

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
  // Archived Leads is for the same administrators who may archive (leads.delete); the server enforces it on the list too.
  const canSeeArchived = canView && actions.includes("leads.delete");

  const querySearch = searchParams.get("search") || "";
  const urlSelection = parseLeadFilters(searchParams);
  const queryOverdue = urlSelection.overdueOnly;
  const queryLeadId = searchParams.get("leadId") || "";
  const queryAction = searchParams.get("action") || "";
  const isAddLeadMode = queryAction === "add" || queryAction === "add-linkedin";

  // The address is durable state; this mirror makes a filter request start in the same interaction, before navigation settles.
  const [filters, setFilterState] = useState<LeadFilterState>(urlSelection.filters);
  const [overdueOnly, setOverdueState] = useState(queryOverdue);
  const urlKey = writeLeadFilters(new URLSearchParams(), urlSelection).toString();
  useEffect(() => {
    let cancelled = false;
    // Navigation owns the durable filter state. Reconcile its mirror after the current render so browser
    // back/forward works without a synchronous state cascade inside the effect.
    queueMicrotask(() => {
      if (cancelled) return;
      setFilterState((current) => (sameLeadSelection({ filters: current, overdueOnly }, urlSelection) ? current : urlSelection.filters));
      setOverdueState(queryOverdue);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);

  // The server owns search and every filter. Only pages actually brought into view are downloaded.
  const listFilters = leadListFilters(filters, overdueOnly, querySearch);
  // List order by last activity; the server sorts. Kept for this browser so the choice survives a reload.
  // Read after mount so the server render and the first client render agree.
  const [sortDirection, setSortDirectionState] = useState<"asc" | "desc">("desc");
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setSortDirectionState(readSortDirection()); });
    return () => { cancelled = true; };
  }, []);
  const setSortDirection = (next: "asc" | "desc") => {
    setSortDirectionState(next);
    try { window.localStorage.setItem(SORT_STORAGE_KEY, next); } catch { /* storage unavailable: the choice lasts this visit */ }
  };
  const leadsKey = ["sales-crm", "leads", userId, "infinite", listFilters, sortDirection] as const;
  const leadsQuery = useInfiniteQuery({
    queryKey: leadsKey,
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    initialPageParam: 1,
    queryFn: async ({ signal, pageParam }) => {
      const since = leadCacheSequence();
      const page = await salesCrmLeadsApi.getPage(pageParam, { ...listFilters, sortDirection, signal });
      return { ...page, items: overlayLeadPatches(userId, overdueOnly, page.items, since) };
    },
    getNextPageParam: (last) => last.page * last.pageSize < last.total ? last.page + 1 : undefined,
  });

  const ownersQuery = useQuery({
    queryKey: ["sales-crm", "lead-owners", userId],
    enabled: Boolean(userId) && canReassign,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => salesCrmLeadsApi.getEligibleOwners(),
  });

  // Who the Owner filter offers: every eligible member inside the caller's scope, including people who own no lead yet.
  const ownerFilterQuery = useQuery({
    queryKey: ["sales-crm", "lead-owners", userId, "filter"],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => salesCrmLeadsApi.getOwnerFilterOptions(),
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

  const leads = useMemo(() => (leadsQuery.data?.pages ?? []).flatMap((page) => page.items).map(mapBackendLead), [leadsQuery.data]);
  const eligibleOwners = ownersQuery.data ?? [];
  const ownerFilterOptions = useMemo(() => ownerFilterQuery.data ?? [], [ownerFilterQuery.data]);
  const columns: ColumnConfig[] = (columnsQuery.data as ColumnConfig[] | undefined)?.length ? (columnsQuery.data as ColumnConfig[]) : DEFAULT_COLUMNS;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ message: string; type: "error" | "success" } | null>(null);
  const [showColumnManager, setShowColumnManager] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Which list is showing. Switching only changes this: the Active filters (address and state) are left exactly as they were.
  const [listView, setListView] = useState<"active" | "archived">("active");

  const showNotice = useCallback((message: string, type: "error" | "success") => {
    setNotice({ message, type });
    window.setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);

  // Account switch: drop the screen state that belonged to the previous person (reset during render). The cached server
  // data is purged by the workspace's session guard (WP-20 S5), not here.
  const [seenUserId, setSeenUserId] = useState(userId);
  if (seenUserId !== userId) {
    setSeenUserId(userId);
    setSelectedIds([]);
    setNotice(null);
    setDeleteError("");
    setShowColumnManager(false);
    setListView("active");
    clearLeadCachePatches();
  }
  // After an archive the lead moves between lists, and every number built from active leads changes.
  // The Active lists and the detail are patched in place (removeArchivedLead); the Archived list is paged by archive date
  // and search, so it is asked again (one page, only if it is on screen), as are the figures built from active leads.
  const invalidateAfterArchive = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "leads-archived"] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "dashboard"] });
    void qc.invalidateQueries({ queryKey: ["sales-crm", "analytics"] });
  }, [qc]);
  // The import dialog (in the shell's top bar) tells this screen when an apply has added leads: an unknown set, so the
  // lists are read again once (a read the realtime hint already started is kept, not restarted).
  useEffect(() => {
    const onImported = () => refreshLeadListsAfterImport(qc, userId);
    window.addEventListener("salescrm:leads-imported", onImported);
    return () => window.removeEventListener("salescrm:leads-imported", onImported);
  }, [qc, userId]);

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
    insertCreatedLead(qc, userId, created); // the new row joins the cached lists; no list download
    handleCancelAdd();
    if (warnings.length) {
      const text = warnings.map((w: { type: string; count: number }) => (w.type === "EMAIL" ? `${w.count} other lead(s) share this email` : `${w.count} other lead(s) have the same company and contact`)).join("; ");
      showNotice(`Lead created. Possible duplicate: ${text}.`, "success");
    } else {
      showNotice("Lead created.", "success");
    }
  };

  /** Applies a new filter selection: state and address change together, as one history entry, other address keys kept. */
  const applySelection = (nextFilters: LeadFilterState, overdueOnly: boolean) => {
    setFilterState(nextFilters);
    setOverdueState(overdueOnly);
    setSelectedIds([]);
    const query = writeLeadFilters(new URLSearchParams(searchParams.toString()), { filters: nextFilters, overdueOnly }).toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };
  const setFilters = (next: LeadFilterState) => applySelection(next, overdueOnly);

  const handleClearFilters = () => {
    setFilterState(EMPTY_LEAD_SELECTION.filters);
    setOverdueState(false);
    setSelectedIds([]);
    router.push(pathname);
  };

  // A KPI card is one more filter: it replaces the previously chosen card and nothing else.
  const handleSelectKpi = (kpi: LeadKpiCardKey) => {
    const next = kpi === "total" ? undefined : (kpi as LeadKpiFilter);
    applySelection({ ...filters, kpi: next }, overdueOnly);
  };

  const handleToggleOverdue = (next: boolean) => applySelection(filters, next);

  /**
   * After any change to one lead: that lead alone is reconciled into the lists and its detail (one read of that lead, or
   * none when `serverRow` is the server's list row). Filters, KPI counts and order follow from the patched list.
   */
  const handleUpdateLead = (updated: Lead, serverRow?: unknown) => {
    void syncLeadAfterMutation(qc, userId, updated.id, { serverRow });
  };

  /** The one archive mutation (the lead page and the row menu both use it). Returns the failure message, or null on success. */
  const archiveLead = async (leadId: string): Promise<string | null> => {
    try {
      await salesCrmLeadsApi.remove(leadId);
    } catch (err) {
      return classifyCrmError(err).message;
    }
    removeArchivedLead(qc, userId, leadId);
    invalidateAfterArchive();
    showNotice("Lead archived. It can now be reviewed in Archived Leads.", "success");
    return null;
  };

  const handleDeleteLead = async (leadId: string) => {
    setDeleteError("");
    const failure = await archiveLead(leadId);
    if (failure) { setDeleteError(failure); return; }
    handleBackToList();
  };

  const handleArchiveFromList = async (leadId: string) => {
    const failure = await archiveLead(leadId);
    if (failure) showNotice(`The lead was not archived: ${failure}`, "error");
    setSelectedIds((ids) => ids.filter((id) => id !== leadId));
  };

  const handleSetColumns = (next: ColumnConfig[]) => {
    qc.setQueryData(["sales-crm", "lead-columns", userId], next);
    salesCrmLeadsApi.saveColumns(next).catch((err) => showNotice(`Column preferences were not saved: ${classifyCrmError(err).message}`, "error"));
  };

  // While a new server page is in flight, narrow the previous visible page locally so controls remain stable and no stale
  // row contradicts the chosen filter. The server answer replaces it; totals always come from the server summary.
  const filteredLeads = useMemo(
    () => leadsQuery.isPlaceholderData ? filterAndSearchLeads(leads, querySearch, { ...filters, overdueOnly }) : leads,
    [leadsQuery.isPlaceholderData, leads, querySearch, filters, overdueOnly],
  );
  // KPI cards: the server totals the same filtered result the table shows (owner, stage or funnel group, source, created
  // day, alert, overdue only) inside the same scope, over every lead, never only the rows on screen. The selected card is
  // not one of its own inputs, so each card keeps its count for the other filters and clicking one narrows only the table.
  const summaryFilters = useMemo(() => leadSummaryFilters(filters, overdueOnly, querySearch), [filters, overdueOnly, querySearch]);
  const summaryQuery = useQuery({
    queryKey: ["sales-crm", "leads", userId, "summary", summaryFilters],
    enabled: Boolean(userId) && canView && listView === "active",
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmLeadsApi.getSummary(summaryFilters, signal),
  });
  // A change to one lead is patched into the cached list in place (../api/lead-cache), with no list download; the server's
  // counts are then asked for again (four counts, not the list), so the cards never keep the totals from before the change.
  const stats = summaryQuery.data ?? { totalLeads: 0, activeLeads: 0, pendingFollowups: 0, qualifiedLeads: 0 };

  const handleToggleSelect = (leadId: string) => setSelectedIds((prev) => (prev.includes(leadId) ? prev.filter((id) => id !== leadId) : [...prev, leadId]));
  const handleToggleSelectAll = () => setSelectedIds(selectedIds.length === filteredLeads.length ? [] : filteredLeads.map((l) => l.id));

  const runBulk = async (body: { ownerId?: string; leadStage?: string }, success: string) => {
    try {
      const result: any = await salesCrmLeadsApi.bulkUpdate({ leadIds: selectedIds, ...body });
      const skipped = result?.skipped ? ` (${result.skipped} not changed)` : "";
      applyBulkLeadResult(qc, userId, result, selectedIds); // the changed rows come back with the answer
      setSelectedIds([]);
      showNotice(`${success}${skipped}`, "success");
    } catch (err) {
      showNotice(classifyCrmError(err).message, "error");
      // Nothing was written (the bulk change is one transaction). An ineligible owner means the owner list is stale.
      void qc.invalidateQueries({ queryKey: ["sales-crm", "lead-owners", userId] });
    }
  };

  const loadError = leadsQuery.error ? classifyCrmError(leadsQuery.error) : null;
  const detailError = detailQuery.error ? classifyCrmError(detailQuery.error) : null;
  const listLoading = leadsQuery.isLoading && leads.length === 0;
  const loadingMore = leadsQuery.isFetchingNextPage;
  const hasNextPage = leadsQuery.hasNextPage;
  const isFetchingNextPage = leadsQuery.isFetchingNextPage;
  const fetchNextPage = leadsQuery.fetchNextPage;
  const loadMoreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === "undefined" || !hasNextPage) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage({ cancelRefetch: false });
    }, { rootMargin: "300px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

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
    const effectiveView = canSeeArchived ? listView : "active";
    const viewSwitch = canSeeArchived ? (
      <div role="group" aria-label="Leads list" className={styles["lead-view-switch"]}>
        <button type="button" aria-pressed={effectiveView === "active"} onClick={() => setListView("active")}>Active</button>
        <button type="button" aria-pressed={effectiveView === "archived"} onClick={() => setListView("archived")}>Archived</button>
      </div>
    ) : null;
    content = effectiveView === "archived" ? (
      <>
        {viewSwitch}
        <ArchivedLeads userId={userId} />
      </>
    ) : (
      <>
        {viewSwitch}
        <div className={styles["lead-list-summary-row"]}>
          <LeadStats stats={stats} active={(filters.kpi as LeadKpiCardKey | undefined) ?? "total"} onSelect={handleSelectKpi} />
        </div>

        <LeadFilters
          filters={filters}
          setFilters={setFilters}
          onClear={handleClearFilters}
          assignableUsers={ownerFilterOptions}
          overdueOnly={overdueOnly}
          onToggleOverdue={handleToggleOverdue}
          singleOwnerStage={user?.role === Role.EMPLOYEE}
          sortDirection={sortDirection}
          onSortDirectionChange={setSortDirection}
          onOpenSettings={() => setShowColumnManager(true)}
        />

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
                <SearchableSelect
                  aria-label="Bulk assign owner"
                  className={styles["lead-bulk-select"]}
                  triggerClassName={ui["ui-select"]}
                  // Always back on the placeholder after a pick, like the old select that reset itself.
                  value=""
                  onChange={(e) => {
                    const ownerId = e.target.value;
                    if (ownerId) void runBulk({ ownerId }, `Assigned ${selectedIds.length} lead(s)`);
                  }}
                >
                  <option value="">Bulk Assign Owner...</option>
                  {eligibleOwners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </SearchableSelect>
              )}
              <Select
                aria-label="Bulk change stage"
                className={styles["lead-bulk-select"]}
                triggerClassName={ui["ui-select"]}
                value=""
                onChange={(e) => {
                  const leadStage = e.target.value;
                  if (leadStage) void runBulk({ leadStage }, `Changed ${selectedIds.length} lead(s) to ${leadStage}`);
                }}
              >
                <option value="">Bulk Change Stage...</option>
                {BULK_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
              </Select>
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
          onArchiveLead={canSeeArchived ? handleArchiveFromList : undefined}
          onReorderColumns={handleSetColumns}
          onQuickAddActivity={(leadId) => goTo((p) => { p.set("leadId", leadId); p.set("action", "add-activity"); })}
        />
        {/* Owner 2026-12-11: the progress line sits below the table, so rows never jump down while more leads load. */}
        {loadingMore && (
          <div role="status" className={styles["lead-loading-more"]}>Loading more leads… {leads.length} of {leadsQuery.data?.pages[0]?.total ?? leads.length}</div>
        )}
        <div ref={loadMoreRef} aria-hidden="true" className={styles["lead-load-sentinel"]} />
        {leadsQuery.hasNextPage && !loadingMore && (
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["lead-load-more-button"]}`} onClick={() => void leadsQuery.fetchNextPage({ cancelRefetch: false })}>Load more leads</button>
        )}
        {leads.length === 0 && !leadsQuery.isFetching && !loadError && (
          <p className={styles["lead-table-empty"]}>{canCreate ? "No leads yet. Use Add Lead to create the first one." : "No leads yet."}</p>
        )}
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
