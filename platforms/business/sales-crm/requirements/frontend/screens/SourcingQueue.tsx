"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, type RequirementQueueView } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { formatDate, formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import { useSalesCrmShellSearch } from "@apex/sales-crm-shared";
import { QUEUE_VIEWS, personLabel, priorityTone } from "../lib/requirement-view";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;
/** Where a requirement opens. The route itself is activated in a later slice; the screen only builds the link. */
export const requirementHref = (id: string) => `/sales-crm/requirements-sourcing/${id}`;

/** The sourcing queue (`sourcing.work`). Budgets and rates are shown exactly as the server sent them: "Hidden" when null. */
export default function SourcingQueue() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  // Keyed by person: an account switch drops the cached rows and the filters of the previous person.
  return <SourcingQueueContent key={userId} userId={userId} />;
}

function SourcingQueueContent({ userId }: { userId: string }) {
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canWork = actions.includes("sourcing.work");
  const [view, setView] = useState<RequirementQueueView>("all");
  const [search, setSearch] = useSalesCrmShellSearch("/sales-crm/requirements-sourcing");
  const term = useDebounce(search.trim(), 300);
  const [pager, setPager] = useState({ key: "", page: 1 });
  const filterKey = `${view}|${term}`;
  const page = pager.key === filterKey ? pager.page : 1;

  const query = useQuery({
    queryKey: ["sales-crm", "requirements", "queue", userId, view, term, page],
    enabled: Boolean(userId) && canWork,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmRequirementsApi.queue({ view, search: term, page, pageSize: PAGE_SIZE }, signal),
  });

  if (!canWork) return <div className={styles["req-page"]}><ForbiddenPanel title="Sourcing is not part of your Sales CRM access" message="Ask your manager or an administrator if you need to work on requirement sourcing." /></div>;

  const data = query.data;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className={styles["req-page"]}>
      <div className={styles["req-header"]}>
        <div>
          <h1 className={styles["req-title"]}>Requirements &amp; Sourcing</h1>
          <p className={styles["req-subtitle"]}>Requirements waiting for trainers, and the trainers under review</p>
        </div>
      </div>

      <section className={styles["req-panel"]} aria-label="Sourcing queue">
        <div className={`${styles["req-panel-body"]} ${styles["req-filter-row"]}`}>
          <div role="group" aria-label="Queue view" className={styles["req-view-tabs"]}>
            {QUEUE_VIEWS.map((item) => <button key={item.value} type="button" aria-pressed={view === item.value} onClick={() => setView(item.value)}>{item.label}</button>)}
          </div>
          <div>
            <label className={ui["ui-label"]} htmlFor="requirement-search">Search</label>
            <input id="requirement-search" type="search" className={ui["ui-input"]} placeholder="Title or code" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        {query.isPending && <div className={styles["req-panel-body"]}><LoadingSkeleton rows={6} label="Loading requirements" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={styles["req-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="The queue could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && data.items.length === 0 && <div className={styles["req-empty"]}>{term || view !== "all" ? "No requirements match these filters." : "Nothing is waiting for sourcing."}</div>}
        {data && data.items.length > 0 && (
          <div className={styles["req-list"]}>
            {data.items.map((item) => (
              <article className={styles["req-card"]} key={item.id}>
                <div className={styles["req-card-heading"]}>
                  <div>
                    <Link className={styles["req-link"]} href={requirementHref(item.id)}>{item.title}</Link>
                    <div className={styles["req-muted"]}>{item.code ?? "No code"} · {item.client?.companyName ?? "No client"}</div>
                  </div>
                  <span className={`${styles["req-chip"]} ${styles[`req-chip-${priorityTone(item.priority)}`]}`}>{item.priority}</span>
                </div>
                <div className={styles["req-card-meta"]}>
                  <span>{item.status}</span>
                  <span>Owner: {personLabel(item.owner)}</span>
                  <span>Sourcing lead: {personLabel(item.sourcingLead)}</span>
                  <span>Starts {formatDate(item.trainingStartDate)}</span>
                </div>
                <div className={styles["req-card-meta"]}>
                  <span>Selected {item.trainerCounts.selected}</span>
                  <span>In review {item.trainerCounts.reviewing}</span>
                  <span>Approved {item.trainerCounts.approved}</span>
                  <span>Budget: {item.requirementBudget === null ? <span className={styles["req-hidden"]}>Hidden</span> : <strong>{formatMoney(item.requirementBudget)}</strong>}</span>
                </div>
              </article>
            ))}
          </div>
        )}
        {data && data.total > PAGE_SIZE && (
          <div className={styles["req-pager"]}>
            <span aria-live="polite">Page {page} of {pageCount} · {data.total} requirements</span>
            <div className={styles["req-pager-buttons"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.max(1, page - 1) })} disabled={page <= 1}>Previous</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.min(pageCount, page + 1) })} disabled={page >= pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
