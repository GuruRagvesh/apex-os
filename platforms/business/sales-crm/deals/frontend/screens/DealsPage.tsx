"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { CrmHero, ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError, useAuth, Role, type DealRecord } from "@apex/sales-crm-shared";
import { salesCrmDealsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { formatDate } from "@apex/sales-crm-shared/lib/crm-format";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import { useSalesCrmShellSearch } from "@apex/sales-crm-shared";
import DealEditDialog from "../components/DealEditDialog";
import { DEAL_PAYMENT_STATUSES, DEAL_STAGES, DEAL_STATUSES, formatDealAmount, stageTone } from "../lib/deal-vocab";
import styles from "../styles/deals.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;
/** Company, Stage, Value, Payment, Status, Expected close, Action: the empty-result row spans all of them. */
const DEAL_COLUMN_COUNT = 7;
/** Who may create a project (POST /projects checks it again). */
const PROJECT_CREATORS: string[] = [Role.SUPERADMIN, Role.ADMIN, Role.MANAGER, Role.TL];

/**
 * The Deals page (`/sales-crm/deals`, `deals.work`): the deals of the leads the person's record scope reaches, newest first,
 * filterable and paged. The server redacts the amount (shown as "Hidden") and says per deal whether the person may edit it;
 * nothing is decided in the browser. Account switches remount the page so one person's rows never show for another.
 */
export default function DealsPage() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <DealsContent key={userId} userId={userId} canCreateProject={PROJECT_CREATORS.includes(user?.role ?? "")} />;
}

function DealsContent({ userId, canCreateProject }: { userId: string; canCreateProject: boolean }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("deals.work");
  const canStartProject = canCreateProject && actions.includes("clients.view");
  const [search, setSearch] = useSalesCrmShellSearch("/sales-crm/deals");
  const [stage, setStage] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [status, setStatus] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const term = useDebounce(search.trim(), 300);
  const filterKey = `${term}|${stage}|${paymentStatus}|${status}`;
  const [pager, setPager] = useState({ key: "", page: 1 });
  const page = pager.key === filterKey ? pager.page : 1;

  const query = useQuery({
    queryKey: ["sales-crm", "deals", userId, filterKey, page],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmDealsApi.list({ search: term, stage, paymentStatus, status, page, pageSize: PAGE_SIZE }, signal),
  });

  if (!canView) {
    return <div className={styles["deal-page"]}><ForbiddenPanel title="Deals are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to work on deals." /></div>;
  }

  const data = query.data;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const editing: DealRecord | undefined = data?.items.find((item) => item.id === editingId);
  const filtered = Boolean(term || stage || paymentStatus || status);

  return (
    <div className={styles["deal-page"]}>
      <CrmHero
        label="Deals filters"
        title="Deals"
        subtitle="The deals of the leads you can reach. Amounts are shown only where your access allows."
        filters={
          <div className={styles["deal-filters"]}>
            <div>
              <label className={ui["ui-label"]} htmlFor="deal-search">Search</label>
              <input id="deal-search" type="search" className={ui["ui-input"]} placeholder="Company name" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="deal-filter-stage">Stage</label>
              <Select id="deal-filter-stage" className="w-full" triggerClassName={`${ui["ui-select"]} max-lg:min-h-[44px]`} value={stage} onChange={(e) => setStage(e.target.value)}>
                <option value="">All stages</option>
                {DEAL_STAGES.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="deal-filter-payment">Payment</label>
              <Select id="deal-filter-payment" className="w-full" triggerClassName={`${ui["ui-select"]} max-lg:min-h-[44px]`} value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                <option value="">All payments</option>
                {DEAL_PAYMENT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            </div>
            <div>
              <label className={ui["ui-label"]} htmlFor="deal-filter-status">Status</label>
              <Select id="deal-filter-status" className="w-full" triggerClassName={`${ui["ui-select"]} max-lg:min-h-[44px]`} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Any status</option>
                {DEAL_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            </div>
          </div>
        }
      />
      {notice && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]}`}>{notice}</div>}

      <section className={styles["deal-panel"]} aria-label="Deals">
        {query.isPending && <div className={styles["deal-panel-body"]}><LoadingSkeleton rows={6} label="Loading deals" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={styles["deal-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="Deals could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && (
          <div className={styles["deal-table-wrap"]}>
            <table className={styles["deal-table"]} aria-label="Deal list">
              <colgroup>
                <col className={styles["deal-col-company"]} />
                <col className={styles["deal-col-stage"]} />
                <col className={styles["deal-col-value"]} />
                <col className={styles["deal-col-payment"]} />
                <col className={styles["deal-col-status"]} />
                <col className={styles["deal-col-close"]} />
                <col className={styles["deal-col-action"]} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Value</th>
                  <th scope="col">Payment</th>
                  <th scope="col">Status</th>
                  <th scope="col">Expected close</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.length === 0 ? (
                  <tr>
                    <td colSpan={DEAL_COLUMN_COUNT} className={styles["deal-empty"]}>
                      {filtered ? "No deals match these filters." : <><span>No deals have been added yet.</span> <Link href="/sales-crm/leads">Open Leads to continue the sales workflow.</Link></>}
                    </td>
                  </tr>
                ) : data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong className={styles["deal-company"]}>{item.lead.company ?? "Unknown company"}</strong>
                      <div className={styles["deal-muted"]}>Lead owner: {item.lead.ownerName ?? "–"}</div>
                    </td>
                    <td><span className={`${styles["deal-chip"]} ${styles[`deal-chip-${stageTone(item.stage)}`]}`}>{item.stage}</span></td>
                    <td>{item.value === null ? <span className={styles["deal-hidden"]}>Hidden</span> : <strong>{formatDealAmount(item.value)}</strong>}</td>
                    <td>{item.paymentStatus ?? "–"}</td>
                    <td>{item.status}</td>
                    <td>{formatDate(item.expectedCloseAt)}</td>
                    <td>
                      <div className={styles["deal-actions"]}>
                        <Link className={styles["deal-link"]} href={`/sales-crm/leads?leadId=${encodeURIComponent(item.leadId)}`}>Open lead</Link>
                        {canStartProject && item.stage === "Won" && <Link className={styles["deal-link"]} href={`/projects?create=1&deal=${encodeURIComponent(item.id)}`}>Start project</Link>}
                        {item.access.canEdit && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => { setNotice(""); setEditingId(item.id); }}>Edit deal</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > PAGE_SIZE && (
          <div className={styles["deal-pager"]}>
            <span aria-live="polite">Page {page} of {pageCount} · {data.total} deals</span>
            <div className={styles["deal-pager-buttons"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.max(1, page - 1) })} disabled={page <= 1}>Previous</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: filterKey, page: Math.min(pageCount, page + 1) })} disabled={page >= pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>

      {editing && (
        <DealEditDialog
          deal={editing}
          onClose={() => setEditingId(null)}
          onStale={() => void qc.invalidateQueries({ queryKey: ["sales-crm", "deals"] })}
          onSaved={(saved) => {
            setEditingId(null);
            setNotice(`The deal for ${saved.lead.company ?? "this lead"} was updated.`);
            void qc.invalidateQueries({ queryKey: ["sales-crm", "deals"] });
            void qc.invalidateQueries({ queryKey: ["sales-crm", "leads"] });
          }}
        />
      )}
    </div>
  );
}
