"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmClientsApi } from "@apex/sales-crm-shared/api";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import { formatDate, personName } from "../lib/client-view";
import styles from "../styles/clients.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 5;

interface ClientRequirementsTabProps {
  clientId: string;
  userId: string;
}

/**
 * The requirements of this client that the person may see (the server decides which). Budgets and rates are not part
 * of the list. Starting a requirement for the client belongs to the Requirements page and is not offered here yet.
 */
export default function ClientRequirementsTab({ clientId, userId }: ClientRequirementsTabProps) {
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim(), 300);
  // The page belongs to the search it was chosen for: a new search starts on page 1 (no effect needed).
  const [pager, setPager] = useState({ term: "", page: 1 });
  const page = pager.term === term ? pager.page : 1;
  const setPage = (next: number) => setPager({ term, page: next });

  const query = useQuery({
    queryKey: ["sales-crm", "client-requirements", userId, clientId, term, page],
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmClientsApi.requirements(clientId, { page, pageSize: PAGE_SIZE, search: term }, signal),
  });

  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div>
      <div className={styles["clients-section-head"]}>
        <h2>Client requirements</h2>
        <div className={styles["clients-toolbar-search"]}>
          <label className={styles["clients-sr-only"]} htmlFor="client-requirement-search">Search requirements</label>
          <input id="client-requirement-search" type="search" className={ui["ui-input"]} placeholder="Search by title, code or status" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={200} />
        </div>
      </div>
      <p className={styles["clients-hint"]}>You see the requirements your access allows. Budgets and trainer rates are not shown here.</p>
      {query.isPending && <p role="status">Loading requirements…</p>}
      {query.isError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{classifyCrmError(query.error).message}</div>}
      {query.data && query.data.items.length === 0 && <p className={styles["clients-empty"]}>{term ? "No requirements match your search." : "No requirements to show for this client."}</p>}
      {query.data && query.data.items.length > 0 && (
        <ul className={styles["clients-list"]}>
          {query.data.items.map((row) => (
            <li key={row.id} className={styles["clients-item"]}>
              <div className={styles["clients-item-head"]}>
                <strong>{row.title}</strong>
                <span className={styles["clients-chip"]}>{row.status}</span>
              </div>
              <div className={styles["clients-muted"]}>{row.code ?? "No code"} · Owner {personName({ id: row.ownerId ?? "", name: row.ownerName ?? "" })} · Created {formatDate(row.createdAt)}</div>
            </li>
          ))}
        </ul>
      )}
      {query.data && query.data.total > PAGE_SIZE && (
        <div className={styles["clients-pager"]}>
          <span aria-live="polite">Page {page} of {pageCount} · {query.data.total} requirements</span>
          <div className={styles["clients-pager-buttons"]}>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1}>Previous</button>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPage(Math.min(pageCount, page + 1))} disabled={page >= pageCount}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
