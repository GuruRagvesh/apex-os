"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi } from "@apex/sales-crm-shared/api";
import { formatDate } from "@apex/sales-crm-shared/lib/crm-format";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;

/** The archived-lead table schema. It stays on screen when the list is empty, loading or failed. */
export const ARCHIVED_COLUMNS = ["Company", "POC", "Former owner", "Stage", "Archived on", "Status"] as const;

interface ArchivedLeadRow {
  id: string;
  company: string;
  poc: string;
  formerOwner: string | null;
  leadStage: string;
  archivedAt: string;
  status: "Archived";
}

/**
 * Not shown anywhere since 17 Dec 2026 (the owner removed the Active / Archived switch from the Leads page); kept for a later place.
 * The read-only Archived Leads view (administrators: leads.view + leads.delete, checked again by the server). It offers
 * search and paging only: no edit, call, message, transfer, follow-up or restore control, and a row never opens the
 * editable lead page. Internal ids are used only as React keys, never shown.
 */
export default function ArchivedLeads({ userId }: { userId: string }) {
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim(), 300);
  const [pager, setPager] = useState({ key: "", page: 1 });
  const page = pager.key === term ? pager.page : 1;

  const query = useQuery({
    queryKey: ["sales-crm", "leads-archived", userId, term, page],
    enabled: Boolean(userId),
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmLeadsApi.listArchived({ search: term || undefined, page, pageSize: PAGE_SIZE }, signal),
  });

  const items = (query.data?.items ?? []) as ArchivedLeadRow[];
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const failure = query.isError ? classifyCrmError(query.error) : null;

  let body: React.ReactNode;
  if (failure && failure.kind !== "cancelled") {
    body = (
      <tr><td colSpan={ARCHIVED_COLUMNS.length} className={`${styles["lead-table-empty"]} ${styles["lead-text-center"]}`} role="alert">
        Archived leads could not be loaded ({failure.message}).{" "}
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => void query.refetch()}>Retry</button>
      </td></tr>
    );
  } else if (query.isPending) {
    body = <tr><td colSpan={ARCHIVED_COLUMNS.length} className={`${styles["lead-table-empty"]} ${styles["lead-text-center"]}`} role="status">Loading archived leads…</td></tr>;
  } else if (items.length === 0) {
    body = (
      <tr><td colSpan={ARCHIVED_COLUMNS.length} className={`${styles["lead-table-empty"]} ${styles["lead-text-center"]}`}>
        {term ? "No archived leads match this search." : "No archived leads exist."}
      </td></tr>
    );
  } else {
    body = items.map((lead) => (
      <tr key={lead.id} className={styles["lead-archived-row"]}>
        <td className={styles["wrap-cell"]}>{lead.company}</td>
        <td className={styles["wrap-cell"]}>{lead.poc}</td>
        <td>{lead.formerOwner ?? "—"}</td>
        <td>{lead.leadStage}</td>
        <td>{formatDate(lead.archivedAt)}</td>
        <td><span className={`${ui["ui-badge"]} ui-badge-secondary`}>Archived</span></td>
      </tr>
    ));
  }

  return (
    <section className={styles["lead-archived-view"]} aria-label="Archived leads">
      <p className={styles["lead-archived-note"]}>Archived leads are read-only. They have left the active CRM lists, their history is retained, and restoring them is not currently available.</p>
      <div className={styles["lead-archived-search"]}>
        <label className={ui["ui-label"]} htmlFor="archived-leads-search">Search archived leads</label>
        <input id="archived-leads-search" type="search" className={ui["ui-input"]} placeholder="Company, POC or location" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className={`${styles["lead-table-container"]} ${ui["ui-card"]} ${styles["lead-overflow-x"]}`}>
        <table className={`${ui["ui-table"]} ${styles["lead-table"]} ${styles["lead-archived-table"]}`} aria-label="Archived leads">
          <thead><tr>{ARCHIVED_COLUMNS.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      {total > PAGE_SIZE && (
        <div className={styles["lead-archived-pager"]}>
          <span aria-live="polite">Page {page} of {pageCount} · {total} archived leads</span>
          <div className={styles["lead-archived-pager-buttons"]}>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: term, page: Math.max(1, page - 1) })} disabled={page <= 1}>Previous</button>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: term, page: Math.min(pageCount, page + 1) })} disabled={page >= pageCount}>Next</button>
          </div>
        </div>
      )}
    </section>
  );
}
