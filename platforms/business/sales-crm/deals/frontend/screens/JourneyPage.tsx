"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CrmHero, ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, useSalesCrmShellSearch, type JourneyCell, type JourneyRow, type JourneyShow } from "@apex/sales-crm-shared";
import { salesCrmJourneyApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import JourneyDialog from "../components/JourneyDialog";
import { JOURNEY_STAGES, dateText, daysText, stageLabel } from "../lib/journey-text";
import deal from "../styles/deals.module.css";
import styles from "../styles/journey.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;

/**
 * Client journey (`/sales-crm/journey`, `leads.view`): one row per requirement, or per lead without one, from lead to payment.
 * The server decides which rows a person gets, the dates, and what is stuck. Remounts on an account switch.
 */
export default function JourneyPage() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <JourneyBoard key={userId} userId={userId} />;
}

function StageCell({ cell, current, stuck }: { cell: JourneyCell; current: boolean; stuck: boolean }) {
  if (!cell.reached) return <span className={deal["deal-muted"]}>—</span>;
  return (
    <>
      {(cell.label || !cell.enteredAt) && <strong>{cell.label ?? stageLabel(cell.stage)}</strong>}
      <span>{dateText(cell.enteredAt)}</span>
      {cell.days !== null && <span className={deal["deal-muted"]}>{cell.days > 0 ? daysText(cell.days) : current ? "Today" : "Same day"}</span>}
      {stuck && current && <span className={styles.stuck}>Stuck</span>}
    </>
  );
}

function JourneyBoard({ userId }: { userId: string }) {
  const canView = (useSalesCrmAccess((state) => state.entitlement?.actions) ?? []).includes("leads.view");
  const [search, setSearch] = useSalesCrmShellSearch("/sales-crm/journey");
  const [show, setShow] = useState<JourneyShow>("active");
  const [stage, setStage] = useState("");
  const [open, setOpen] = useState<JourneyRow | null>(null);
  const term = useDebounce(search.trim(), 300);
  const filterKey = `${term}|${show}|${stage}`;
  const [pager, setPager] = useState({ key: "", page: 1 });
  const page = pager.key === filterKey ? pager.page : 1;

  const query = useQuery({
    queryKey: ["sales-crm", "journey", userId, "list", filterKey, page],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmJourneyApi.list({ search: term, show, stage, page, pageSize: PAGE_SIZE }, signal),
  });

  if (!canView) {
    return <div className={deal["deal-page"]}><ForbiddenPanel title="The client journey is not part of your Sales CRM access" message="Ask your manager or an administrator if you need to work on leads." /></div>;
  }

  const data = query.data;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const columns = JOURNEY_STAGES.filter((item) => item.key !== "PAID" || data?.showsPayment);
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const trigger = `${ui["ui-select"]} max-lg:min-h-[44px]`;

  return (
    <div className={deal["deal-page"]}>
      <CrmHero
        label="Client journey filters"
        title="Client journey"
        subtitle="Each client from lead to payment: when each stage began and how long it took."
        filters={
          <div className={styles.filters}>
            <div>
              <label className={ui["ui-label"]} htmlFor="journey-search">Search</label>
              <input id="journey-search" type="search" className={ui["ui-input"]} placeholder="Client or requirement" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="journey-show">Show</label>
              <Select id="journey-show" aria-label="Show" className="w-full" triggerClassName={trigger} value={show} onChange={(e) => setShow(e.target.value as JourneyShow)}>
                <option value="active">Active</option>
                <option value="stuck">{data ? `Stuck (${data.stuck})` : "Stuck"}</option>
                <option value="all">All, with ended ones</option>
              </Select>
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="journey-stage">Stage</label>
              <Select id="journey-stage" aria-label="Stage" className="w-full" triggerClassName={trigger} value={stage} onChange={(e) => setStage(e.target.value)}>
                <option value="">All stages</option>
                {columns.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </Select>
            </div>
          </div>
        }
      />

      <section className={deal["deal-panel"]} aria-label="Client journey">
        {query.isPending && <div className={deal["deal-panel-body"]}><LoadingSkeleton rows={6} label="Loading the client journey" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={deal["deal-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="The client journey could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && (
          <>
            <p className={styles.legend}>
              Stuck: Follow-up over {daysText(data.limits.follow_up)}, Proposal over {daysText(data.limits.proposal)}.
              {data.truncated && " There are more clients than can be checked at once; the most recently changed ones are shown. Search to find another."}
            </p>
            <div className={deal["deal-table-wrap"]}>
              {/* The roles are repeated because phones show each row as a card (display: block drops a table's own roles). */}
              <table role="table" className={`${deal["deal-table"]} ${styles.board}`} aria-label="Client journey board">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">Client</th>
                    {columns.map((item) => <th role="columnheader" key={item.key} scope="col">{item.label}</th>)}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {data.items.length === 0 && <tr role="row"><td role="cell" colSpan={columns.length + 1} className={deal["deal-empty"]}>No clients match this view.</td></tr>}
                  {data.items.map((row) => (
                    <tr role="row" key={`${row.kind}-${row.id}`}>
                      <td role="cell" className={styles.client}>
                        <button type="button" className={styles.open} onClick={() => setOpen(row)}>{row.company ?? "Unknown client"}</button>
                        {row.title && <div>{row.title}</div>}
                        <div className={deal["deal-muted"]}>Owner: {row.owner?.name ?? "—"}</div>
                      </td>
                      {row.stages.map((cell) => (
                        <td role="cell" key={cell.stage} data-label={stageLabel(cell.stage)} className={cell.stage === row.current ? styles.current : undefined}>
                          <div className={styles.cell}><StageCell cell={cell} current={cell.stage === row.current} stuck={row.stuck} /></div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {data && data.total > PAGE_SIZE && (
          <div className={deal["deal-pager"]}>
            <span aria-live="polite">Page {page} of {pageCount} · {data.total} rows</span>
            <div className={deal["deal-pager-buttons"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: page - 1 })} disabled={page <= 1}>Previous</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: page + 1 })} disabled={page >= pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>

      {open && <JourneyDialog row={open} userId={userId} onClose={() => setOpen(null)} />}
    </div>
  );
}
