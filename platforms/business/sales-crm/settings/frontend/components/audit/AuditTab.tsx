"use client";

import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton } from "@apex/sales-crm-shared";
import { salesCrmAuditApi } from "@apex/sales-crm-shared/api";
import { recordTypeLabel, safePersonName } from "@apex/sales-crm-shared/lib/display-safe";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { formatWhen, settingsFailure } from "../../lib/settings-ui";
import AuditDetailDialog from "./AuditDetailDialog";
import AuditFilters, { defaultAuditDraft, toAuditQuery, type AuditFilterDraft } from "./AuditFilters";

const PAGE = 50;

/**
 * The CRM activity log (WP-18 R12) on the scoped server reader: what a person sees, counts and can open is decided by
 * their audit scope on the server. Paging is keyset ("Load more"), so rows never repeat or shift while new activity
 * arrives. There is no export (D6).
 */
export default function AuditTab({ userId }: { userId: string }) {
  const [draft, setDraft] = useState<AuditFilterDraft>(() => defaultAuditDraft());
  const [openId, setOpenId] = useState<string | null>(null);
  const filters = toAuditQuery(draft);
  const options = useQuery({ queryKey: ["sales-crm", "audit", userId, "options"], queryFn: ({ signal }) => salesCrmAuditApi.filterOptions(signal), retry: false, refetchOnWindowFocus: false });
  const list = useInfiniteQuery({
    queryKey: ["sales-crm", "audit", userId, "list", filters],
    queryFn: ({ pageParam, signal }) => salesCrmAuditApi.list({ ...filters, cursor: pageParam || undefined, limit: PAGE }, signal),
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    refetchOnWindowFocus: false,
  });

  if (list.isPending) return <LoadingSkeleton rows={8} label="Loading activity" />;
  if (list.isError) {
    const f = settingsFailure(list.error);
    return f.kind === "forbidden" ? <ForbiddenPanel message={f.message} /> : <ErrorPanel title="Activity could not be loaded" message={f.message} onRetry={() => void list.refetch()} />;
  }
  const first = list.data.pages[0];
  const items = list.data.pages.flatMap((page) => page.items);

  return (
    <section className={ui["ui-card"]} aria-labelledby="wp18-audit-title">
      <header className={styles["wp18-tab-header"]}>
        <div>
          <h2 id="wp18-audit-title" className={ui["ui-card-title"]}>Activity log</h2>
          <p className={ui["ui-card-subtitle"]}>Sales CRM changes you are allowed to see, newest first, including the former CRM's history.</p>
        </div>
      </header>
      <AuditFilters options={options.data ?? null} value={draft} onApply={setDraft} />
      <p role="status" className={styles["wp18-muted"]}>{first.totalCapped ? `More than ${first.total.toLocaleString("en-IN")} entries` : `${first.total.toLocaleString("en-IN")} ${first.total === 1 ? "entry" : "entries"}`}</p>
      {items.length === 0 ? (
        <p className={styles["wp18-empty"]}>No activity matches these filters.</p>
      ) : (
        <div className={ui["ui-table-container"]}>
          <table className={`${ui["ui-table"]} ${styles["wp18-audit-table"]}`}>
            <caption className={styles["wp18-sr-only"]}>Activity log</caption>
            <thead>
              <tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Record</th><th scope="col"><span className={styles["wp18-sr-only"]}>Details</span></th></tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.recordId}>
                  <td data-label="When">{formatWhen(item.occurredAt)}</td>
                  <td data-label="Who">{safePersonName(item.actor.name)}{item.actor.kind === "legacy" ? " (former CRM)" : ""}</td>
                  <td data-label="Action">{item.actionLabel}{item.source === "legacy" && <span className={`${ui["ui-badge"]} ${ui["ui-badge-info"]} ${styles["wp18-inline-badge"]}`}>Former CRM</span>}</td>
                  <td data-label="Record">{recordTypeLabel(item.entityType)}</td>
                  <td><button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${styles["wp18-touch"]}`} onClick={() => setOpenId(item.recordId)} aria-label={`View details of ${item.actionLabel} at ${formatWhen(item.occurredAt)}`}>View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.hasNextPage && (
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
          {list.isFetchingNextPage ? "Loading…" : "Load more"}
        </button>
      )}
      {openId && <AuditDetailDialog userId={userId} recordId={openId} onClose={() => setOpenId(null)} />}
    </section>
  );
}
