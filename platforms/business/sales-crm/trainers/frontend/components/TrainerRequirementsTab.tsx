"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmTrainersApi } from "@apex/sales-crm-shared/api";
import { formatDate, personName } from "@apex/sales-crm-shared/lib/crm-format";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import styles from "../styles/trainers.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 5;

/**
 * The requirements this trainer is mapped to that the person may see (the server decides which). Rates and budgets are
 * not part of the list. Choosing a trainer for a requirement belongs to the Requirements page.
 */
export default function TrainerRequirementsTab({ trainerId, userId }: { trainerId: string; userId: string }) {
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim(), 300);
  // The page belongs to the search it was chosen for: a new search starts on page 1 (no effect needed).
  const [pager, setPager] = useState({ term: "", page: 1 });
  const page = pager.term === term ? pager.page : 1;
  const setPage = (next: number) => setPager({ term, page: next });

  const query = useQuery({
    queryKey: ["sales-crm", "trainer-requirements", userId, trainerId, term, page],
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmTrainersApi.requirements(trainerId, { page, pageSize: PAGE_SIZE, search: term }, signal),
  });
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div>
      <div className={styles["trainers-section-head"]}>
        <h2>Requirements</h2>
        <div className={styles["trainers-toolbar-search"]}>
          <label className={styles["trainers-sr-only"]} htmlFor="trainer-requirement-search">Search requirements</label>
          <input id="trainer-requirement-search" type="search" className={ui["ui-input"]} placeholder="Search by title, code or status" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={200} />
        </div>
      </div>
      <p className={styles["trainers-hint"]}>You see the requirements your access allows. Rates and budgets are not shown here.</p>
      {query.isPending && <p role="status">Loading requirements…</p>}
      {query.isError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{classifyCrmError(query.error).message}</div>}
      {query.data && query.data.items.length === 0 && <p className={styles["trainers-empty"]}>{term ? "No requirements match your search." : "No requirements to show for this trainer."}</p>}
      {query.data && query.data.items.length > 0 && (
        <ul className={styles["trainers-list"]}>
          {query.data.items.map((row) => (
            <li key={row.id} className={styles["trainers-item"]}>
              <div className={styles["trainers-item-head"]}>
                <strong>{row.title}</strong>
                <span className={styles["trainers-chip"]}>{row.status}</span>
              </div>
              <div className={styles["trainers-muted"]}>
                {row.code ?? "No code"} · {row.clientName ?? "No client"} · Owner {personName({ name: row.ownerName }, "Unassigned")} · Created {formatDate(row.createdAt)}
              </div>
              <div className={styles["trainers-muted"]}>Trainer status on this requirement: {row.mappingStatus}</div>
            </li>
          ))}
        </ul>
      )}
      {query.data && query.data.total > PAGE_SIZE && (
        <div className={styles["trainers-pager"]}>
          <span aria-live="polite">Page {page} of {pageCount} · {query.data.total} requirements</span>
          <div className={styles["trainers-pager-buttons"]}>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPage(Math.max(1, page - 1))} disabled={page <= 1}>Previous</button>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPage(Math.min(pageCount, page + 1))} disabled={page >= pageCount}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
