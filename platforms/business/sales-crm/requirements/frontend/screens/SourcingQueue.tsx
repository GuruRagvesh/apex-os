"use client";

import { Select } from "@apex/shared-ui";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CrmHero, ErrorPanel, ForbiddenPanel, LoadingSkeleton, ProtectedValue, classifyCrmError, useAuth, type RequirementQueueView } from "@apex/sales-crm-shared";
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
export default function SourcingQueue({ headerActions }: { headerActions?: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  // Keyed by person: an account switch drops the cached rows and the filters of the previous person.
  return <SourcingQueueContent key={userId} userId={userId} headerActions={headerActions} />;
}

function SourcingQueueContent({ userId, headerActions }: { userId: string; headerActions?: ReactNode }) {
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canWork = actions.includes("sourcing.work");
  const [view, setView] = useState<RequirementQueueView>("all");
  const [layout, setLayout] = useState<"table" | "cards">("table");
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
  const summaryCards: ReadonlyArray<{ view: RequirementQueueView; label: string; hint: string; value: number | undefined }> = [
    { view: "unsourced", label: "Unsourced Requirements", hint: "Requires action", value: data?.summary.unsourcedRequirements },
    { view: "review", label: "Profiles Under Review", hint: "Trainer evaluation", value: data?.summary.profilesUnderReview },
    { view: "approved", label: "Approved Profiles", hint: "Ready for transfer", value: data?.summary.approvedProfiles },
    { view: "delayed", label: "Delayed Requirements", hint: "No progress in 3 days", value: data?.summary.delayedRequirements },
  ];

  return (
    <div className={styles["req-page"]}>
      <CrmHero
        label="Requirements summary and filters"
        cards={
          <section className={styles["req-sourcing-summary"]} aria-label="Sourcing summary" aria-busy={query.isPending}>
            {summaryCards.map((card) => (
              <button key={card.view} type="button" className={styles["req-summary-card"]} aria-pressed={view === card.view} onClick={() => setView(card.view)} disabled={!data}>
                <span className={styles["req-summary-copy"]}><strong>{card.label}</strong><small>{card.hint}</small></span>
                <span className={styles["req-summary-value"]}>{card.value ?? "—"}</span>
              </button>
            ))}
          </section>
        }
        filters={
          <section className={styles["req-queue-toolbar"]} aria-label="Sourcing queue controls">
            <div className={styles["req-queue-filters"]}>
              <div className={styles["req-filter-search"]}>
                <label className={ui["ui-label"]} htmlFor="requirement-search">Search</label>
                <input id="requirement-search" type="search" className={ui["ui-input"]} placeholder="Title or code" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className={styles["req-filter-status"]}>
                <label className={ui["ui-label"]} htmlFor="requirement-status-filter">Status</label>
                <Select id="requirement-status-filter" className="w-full" triggerClassName={`${ui["ui-select"]} !h-[var(--req-control-height)] !min-h-[var(--req-control-height)] !rounded-[var(--radius-md)]`} value={view} onChange={(event) => setView(event.target.value as RequirementQueueView)}>
                  {QUEUE_VIEWS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
              </div>
            </div>
            {headerActions && <div className={styles["req-queue-navigation"]}>{headerActions}</div>}
            <div role="group" aria-label="Queue layout" className={styles["req-view-toggle"]}>
              <button type="button" aria-pressed={layout === "table"} onClick={() => setLayout("table")}>Table</button>
              <button type="button" aria-pressed={layout === "cards"} onClick={() => setLayout("cards")}>Cards</button>
            </div>
          </section>
        }
      />

      <section className={styles["req-panel"]} aria-label="Sourcing queue">
        {query.isPending && <div className={styles["req-panel-body"]}><LoadingSkeleton rows={6} label="Loading requirements" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={styles["req-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="The queue could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && layout === "table" && (
          <div className={styles["req-table-wrap"]}>
            <table className={styles["req-table"]}>
              <thead><tr><th>Requirement</th><th>Client / POC</th><th>Trainer selection</th><th>PO</th><th>Status</th><th>Decision</th></tr></thead>
              <tbody>
                {data.items.length === 0 && (
                  <tr>
                    <td className={styles["req-empty"]} colSpan={6}>
                      {term || view !== "all" ? "No requirements match these filters." : "Nothing is waiting for sourcing."}
                    </td>
                  </tr>
                )}
                {data.items.map((item) => {
                  const profileCount = item.trainerCounts.selected + item.trainerCounts.reviewing + item.trainerCounts.approved;
                  const displayedStatus = item.isDelayed ? "Delayed" : item.sourcingStatus;
                  return (
                    <tr key={item.id}>
                      <td data-label="Requirement"><Link className={styles["req-link"]} href={requirementHref(item.id)}>{item.title}</Link><div className={styles["req-muted"]}>{item.code ?? "No code"}</div></td>
                      <td data-label="Client / POC"><strong>{item.client?.companyName ?? item.lead?.company ?? "No client"}</strong><div className={styles["req-muted"]}>{item.poc ? `${item.poc.firstName} ${item.poc.lastName}`.trim() : "No POC"}</div></td>
                      <td data-label="Trainer selection"><Link className={styles["req-inline-action"]} href={requirementHref(item.id)}>{profileCount > 0 ? `${profileCount} profile${profileCount === 1 ? "" : "s"}` : "Select trainers"}</Link></td>
                      <td data-label="PO"><Link className={styles["req-inline-action"]} href={requirementHref(item.id)}>{item.hasClientPo ? "View PO" : "Upload PO"}</Link></td>
                      <td data-label="Status"><span className={`${styles["req-chip"]} ${item.isDelayed ? styles["req-chip-danger"] : item.sourcingStatus === "Approved" ? styles["req-chip-success"] : styles["req-chip-warning"]}`}>{displayedStatus}</span></td>
                      <td data-label="Decision">{item.trainerCounts.reviewing + item.trainerCounts.selected > 0 ? <Link className={styles["req-inline-action"]} href={requirementHref(item.id)}>Review</Link> : item.trainerCounts.approved > 0 ? <Link className={styles["req-inline-action"]} href={requirementHref(item.id)}>View approval</Link> : <span className={styles["req-muted"]}>—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.items.length === 0 && layout === "cards" && <div className={styles["req-empty"]}>{term || view !== "all" ? "No requirements match these filters." : "Nothing is waiting for sourcing."}</div>}
        {data && data.items.length > 0 && layout === "cards" && (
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
                  <span>Budget: {item.requirementBudget === null ? <ProtectedValue /> : <strong>{formatMoney(item.requirementBudget)}</strong>}</span>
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
