"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { classifyCrmError, type ActionBoardRow, type ActionCategory, type DashboardOverviewData } from "@apex/sales-crm-shared";
import { salesCrmDashboardApi, salesCrmFollowupsApi } from "@apex/sales-crm-shared/api";
import { syncLeadAfterMutation } from "@apex/sales-crm-leads";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import RequirementDrawer from "./RequirementDrawer";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { leadName } from "../lib/lead-name";
import styles from "../styles/sales-analytics.module.css";

// The Leads screen's own completion dialog (note required), loaded only when someone completes an item from the board.
const FollowupCompleteDialog = lazy(() => import("@apex/sales-crm-leads").then((module) => ({ default: module.FollowupCompleteDialog })));

export const ACTION_TABS: Array<[ActionCategory, string]> = [["calls", "Planned Calls"], ["followups", "Follow-ups Due"], ["meetings", "Meetings Scheduled"], ["requirements", "Requirements Pending"]];
const PREVIEW = 5;
const PAGE = 20;

export interface BoardFilters { departmentId?: string; personId?: string; companyKey?: string }

const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
const day = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "");

/** Where a call, follow-up or meeting is acted on: the existing lead screen (its follow-up tab). Requirements open in a drawer instead. */
export function actionHref(row: ActionBoardRow): string | null {
  if (row.kind === "requirement") return null;
  return row.leadId ? `/sales-crm/leads?leadId=${encodeURIComponent(row.leadId)}&tab=followup` : null;
}

interface RowActions { canComplete: boolean; onComplete: (row: ActionBoardRow) => void; onOpenRequirement?: (row: ActionBoardRow) => void }

/**
 * Owner 2026-12-11. Planned Calls: today's follow-ups on the person's leads (meetings excluded); a done one stays with a green "✓ Done" and
 * no Mark done. Follow-ups Due: open follow-ups of the last 7 days whose time has passed, each with a red border and its date and time.
 */
function ActionRowView({ row, category, canComplete, onComplete, onOpenRequirement }: RowActions & { row: ActionBoardRow; category: ActionCategory }) {
  const overdue = category === "followups";
  const href = actionHref(row);
  const phone = (row.phone ?? "").trim();
  const email = (row.email ?? "").trim();
  const name = row.kind === "requirement" && onOpenRequirement
    ? <button type="button" className={styles.link} aria-haspopup="dialog" onClick={() => onOpenRequirement(row)}>{leadName(row.poc)}</button>
    : href ? <Link className={styles.link} href={href}>{leadName(row.poc)}</Link> : <strong>{leadName(row.poc)}</strong>;
  return (
    <li className={`${styles.actionRow} ${overdue ? styles.actionRowOverdue : ""}`}>
      <span className={styles.actionWhen}>{row.kind === "requirement" || overdue ? day(row.kind === "requirement" ? row.createdAt : row.dueAt) : time(row.dueAt)}</span>
      <span className={styles.actionMain}>
        {name}
        {/* Owner 2026-12-11: the POC first, then the company, phone and email, so a call can start without opening the lead. */}
        {row.company && <small className={styles.actionCompany}>{row.company}</small>}
        {(phone || email) && (
          <small className={styles.actionContact}>
            {phone && <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} aria-label={`Call ${leadName(row.poc)} on ${phone}`}>{phone}</a>}
            {phone && email && <span aria-hidden="true"> · </span>}
            {email && <a href={`mailto:${email}`} aria-label={`Email ${leadName(row.poc)} at ${email}`}>{email}</a>}
          </small>
        )}
        <small>{row.title}{row.detail ? ` · ${row.detail}` : ""}{row.kind === "requirement" ? ` · ${row.status}` : ""}</small>
      </span>
      {row.done && <span className={styles.actionDone} aria-label="Done">✓ Done</span>}
      {row.kind === "followup" && !row.done && canComplete && (
        <button type="button" className={styles.segmentButton} onClick={() => onComplete(row)} aria-label={`Mark done: ${row.title} for ${leadName(row.poc)}`}>Mark done</button>
      )}
    </li>
  );
}

/**
 * Today's Action Board (Asia/Kolkata day) for the one person the Dashboard shows. Four cards act as tabs (Planned Calls first); the list shows
 * the first five, and "View all" opens the whole category in a dialog that loads further pages from the server as you scroll. Completing
 * a follow-up removes it and lowers its count at once, then the server's figures are fetched again. A requirement (in the preview or in
 * "View all") opens the existing requirement view in a drawer over the Dashboard, for people whose access includes requirements; closing
 * it refreshes the Dashboard's figures in case something was changed there.
 */
export default function ActionBoard({ data, filters, userId, canComplete, canOpenRequirements = false }: { data: DashboardOverviewData["actionBoard"]; filters: BoardFilters; userId: string; canComplete: boolean; canOpenRequirements?: boolean }) {
  const qc = useQueryClient();
  const [active, setActive] = useState<ActionCategory>("calls");
  // Completed here, not yet gone from the server's figures: id → category.
  const [removed, setRemoved] = useState<Map<string, ActionCategory>>(() => new Map());
  const [viewAll, setViewAll] = useState(false);
  const [completing, setCompleting] = useState<ActionBoardRow | null>(null);
  const [requirement, setRequirement] = useState<ActionBoardRow | null>(null);
  const onOpenRequirement = canOpenRequirements ? setRequirement : undefined;
  const closeRequirement = () => {
    setRequirement(null);
    void qc.invalidateQueries({ queryKey: ["sales-crm", "dashboard", userId] });
  };
  const tabRefs = useRef(new Map<ActionCategory, HTMLButtonElement>());
  const viewAllRef = useRef<HTMLButtonElement>(null);

  // A fresh server payload replaces the optimistic removals (completed items are no longer in it).
  const [seen, setSeen] = useState(data);
  // Planned Calls completed here: shown "✓ Done" at once, until the next server payload marks them done itself.
  const [doneHere, setDoneHere] = useState<ReadonlySet<string>>(() => new Set());
  if (seen !== data) { setSeen(data); setRemoved(new Map()); setDoneHere(new Set()); }

  const removedIn = (category: ActionCategory) => [...removed.values()].filter((value) => value === category).length;
  const count = (category: ActionCategory) => Math.max(0, data.counts[category] - removedIn(category));
  const preview = data.preview[active].filter((row) => !removed.has(row.id)).slice(0, PREVIEW);

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const order = ACTION_TABS.map(([key]) => key);
    const at = order.indexOf(active);
    const next = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? order.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const key = order[(next + order.length) % order.length];
    setActive(key);
    tabRefs.current.get(key)?.focus();
  };

  // Everything that shows this follow-up reads the same FollowUp row: refetch the Dashboard (counts, preview, View all), the
  // lead's Follow-up tab and detail (its next follow-up) and the Leads list. No completion state is kept here beyond the
  // optimistic removal, which the next server payload replaces.
  const refreshAfterCompletion = (row: ActionBoardRow) => {
    void qc.invalidateQueries({ queryKey: ["sales-crm", "dashboard", userId] });
    if (row.leadId) {
      void qc.invalidateQueries({ queryKey: ["sales-crm", "followups", userId, row.leadId] });
      // Re-read this lead once and patch its loaded list page/detail/summary. Never refetch the Leads prefix.
      void syncLeadAfterMutation(qc, userId, row.leadId);
    }
  };

  // The category the item was opened from (the View all dialog keeps its own category in view).
  const completingCategory = useRef<ActionCategory | null>(null);
  const [notice, setNotice] = useState("");
  // The canonical completion: the Leads screen's dialog (note required, one submission at a time) and the same endpoint the
  // lead's Follow-up tab uses (POST /sales-crm/leads/:id/followups/:followupId/complete). No completion rule lives here.
  const complete = async (row: ActionBoardRow, note: string) => {
    if (!row.leadId) throw new Error("This follow-up is not linked to a lead.");
    const category = completingCategory.current ?? active;
    try {
      await salesCrmFollowupsApi.complete(row.leadId, row.id, note);
    } catch (err) {
      const failure = classifyCrmError(err);
      // Completed elsewhere first (409), or gone (404): the item is no longer actionable. Drop it and reload the figures.
      const alreadyDone = failure.kind === "validation" && /already completed/i.test(failure.message);
      if (failure.kind === "conflict" || failure.kind === "not-found" || alreadyDone) {
        setRemoved((current) => new Map(current).set(row.id, category));
        setCompleting(null);
        setNotice("This item was already completed or removed elsewhere. The board has been refreshed.");
        refreshAfterCompletion(row);
        return;
      }
      throw err; // the dialog stays open and shows the server's reason
    }
    // A Planned Call stays on the board once done (the refreshed payload marks it "✓ Done"); elsewhere the item leaves the list.
    if (category !== "calls") setRemoved((current) => new Map(current).set(row.id, category));
    else setDoneHere((current) => new Set(current).add(row.id));
    setCompleting(null);
    setNotice("");
    refreshAfterCompletion(row);
  };
  const openCompletion = (row: ActionBoardRow) => {
    completingCategory.current = active;
    setNotice("");
    setCompleting(row);
  };

  return (
    <section className={`${styles.card} ${styles.boardCard}`} aria-labelledby="action-board-title">
      <div className={styles.cardHead}>
        <h3 id="action-board-title">Today&apos;s Action Board</h3>
        <span className={styles.cardNote}>Today in Asia/Kolkata</span>
      </div>
      <div role="tablist" aria-label="Today's actions" className={styles.boardTabs} onKeyDown={onTabKey}>
        {ACTION_TABS.map(([key, label]) => (
          <button
            key={key}
            ref={(node) => { if (node) tabRefs.current.set(key, node); }}
            type="button"
            role="tab"
            id={`action-tab-${key}`}
            aria-selected={active === key}
            aria-controls="action-board-panel"
            tabIndex={active === key ? 0 : -1}
            className={`${styles.boardTab} ${active === key ? styles.boardTabActive : ""}`}
            onClick={() => setActive(key)}
          >
            <strong>{count(key)}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div id="action-board-panel" role="tabpanel" aria-labelledby={`action-tab-${active}`}>
        {notice && <p role="status" className={styles.state}>{notice}</p>}
        {preview.length === 0 ? (
          <p className={styles.state} role="status">{active === "requirements" ? "No pending requirements from the last 7 days." : active === "followups" ? "No missed follow-ups from the last 7 days." : "Nothing in this category for today."}</p>
        ) : (
          <ul className={styles.actionList} aria-label={`${ACTION_TABS.find(([key]) => key === active)?.[1]}, first ${preview.length}`}>
            {preview.map((row) => <ActionRowView key={row.id} row={doneHere.has(row.id) ? { ...row, done: true } : row} category={active} canComplete={canComplete} onComplete={openCompletion} onOpenRequirement={onOpenRequirement} />)}
          </ul>
        )}
        {count(active) > PREVIEW && (
          <button ref={viewAllRef} type="button" className={styles.viewAll} onClick={() => setViewAll(true)}>View all {count(active)}</button>
        )}
      </div>
      {viewAll && (
        <ActionListDialog
          category={active}
          filters={filters}
          userId={userId}
          removed={removed}
          doneHere={doneHere}
          count={count(active)}
          canComplete={canComplete}
          onComplete={openCompletion}
          onOpenRequirement={onOpenRequirement}
          onClose={() => { setViewAll(false); viewAllRef.current?.focus(); }}
        />
      )}
      {requirement && (
        <RequirementDrawer requirementId={requirement.id} summary={`${leadName(requirement.poc)} · ${requirement.title}`} onClose={closeRequirement} />
      )}
      {completing && (
        <Suspense fallback={null}>
          <FollowupCompleteDialog summary={`${completing.title} for ${leadName(completing.poc)}`} onClose={() => setCompleting(null)} onComplete={(note: string) => complete(completing, note)} />
        </Suspense>
      )}
    </section>
  );
}

/** The whole category, page by page from the server (cursor), while the dialog keeps its title and category in view. */
export function ActionListDialog({ category, filters, userId, removed, doneHere, count, canComplete, onComplete, onOpenRequirement, onClose }: {
  category: ActionCategory; filters: BoardFilters; userId: string; removed: ReadonlyMap<string, ActionCategory>; doneHere?: ReadonlySet<string>; count: number; onClose: () => void;
} & RowActions) {
  const label = ACTION_TABS.find(([key]) => key === category)?.[1] ?? "";
  const query = useInfiniteQuery({
    queryKey: ["sales-crm", "dashboard", userId, "action-board", category, JSON.stringify(filters)],
    initialPageParam: undefined as string | undefined,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ pageParam, signal }) => salesCrmDashboardApi.actionBoardPage(category, { ...filters, cursor: pageParam, limit: PAGE }, signal),
    getNextPageParam: (last) => (last?.hasMore ? last.nextCursor ?? undefined : undefined),
  });
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages ?? []).flatMap((page) => page.items).filter((row) => !removed.has(row.id) && !seen.has(row.id) && (seen.add(row.id), true));
  }, [query.data, removed]);
  const sentinel = useRef<HTMLLIElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  // One request per page, even when the end of the list is reported visible several times before the page arrives.
  const loading = useRef(false);
  const loadMore = useCallback(() => {
    if (loading.current || !hasNextPage) return;
    loading.current = true;
    void fetchNextPage({ cancelRefetch: false }).finally(() => { loading.current = false; });
  }, [hasNextPage, fetchNextPage]);

  // Load the next page as the end of the list comes into view.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMore();
    }, { rootMargin: "120px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMore, rows.length]);

  // The page behind the dialog does not scroll while it is open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);

  const total = query.data?.pages[0]?.total;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  return (
    <CrmDialog
      id="action-board-all"
      kind="info"
      title={label}
      subtitle={total === undefined ? "Loading…" : `${count} ${category === "requirements" ? "from the last 7 days" : "today"} · Asia/Kolkata`}
      onClose={onClose}
      requiredAction="crm.workspace.open"
      className={styles.recordsDialog}
      footer={<button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>}
    >
      {query.isPending && <p role="status" className={styles.state}>Loading…</p>}
      {failure && failure.kind !== "cancelled" && (
        <div role="alert" className={styles.state}>{failure.message || "The list could not be loaded."} <button type="button" className={styles.link} onClick={() => void query.refetch()}>Retry</button></div>
      )}
      {query.data && rows.length === 0 && <p role="status" className={styles.state}>Nothing in this category.</p>}
      {rows.length > 0 && (
        <ul className={`${styles.actionList} ${styles.actionListScroll}`} aria-label={label} aria-busy={isFetchingNextPage || undefined}>
          {rows.map((row) => <ActionRowView key={row.id} row={doneHere?.has(row.id) ? { ...row, done: true } : row} category={category} canComplete={canComplete} onComplete={onComplete} onOpenRequirement={onOpenRequirement} />)}
          <li ref={sentinel} className={styles.actionEnd} aria-live="polite">
            {isFetchingNextPage ? "Loading more…" : hasNextPage
              ? <button type="button" className={styles.link} onClick={loadMore}>Load more</button>
              : "End of list"}
          </li>
        </ul>
      )}
    </CrmDialog>
  );
}
