"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQueryClient, keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { CrmHero, ErrorPanel, ForbiddenPanel, LoadingSkeleton, ProtectedValue, classifyCrmError, useAuth } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { formatDate, formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { useDebounce } from "@apex/shared-utilities/use-debounce";
import { useSalesCrmShellSearch } from "@apex/sales-crm-shared";
import RequirementForm from "../components/RequirementForm";
import { personLabel } from "../lib/requirement-view";
import { requirementHref } from "./SourcingQueue";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PAGE_SIZE = 25;

/** The fields every fulfilled requirement shows (the same ones the result cards carry). The empty state keeps this schema. */
export const FULFILLED_COLUMNS = ["Requirement", "Client", "Owner", "Training dates", "Value", "Status"] as const;

/**
 * Fulfilled requirements (`delivery.work` or `requirements.manage`). Direct entry needs `requirements.manage`. The
 * client "New requirement" button and the lead stage capture are separate controls that stay off until activation.
 */
export default function FulfilledRequirements({ headerActions }: { headerActions?: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <FulfilledContent key={userId} userId={userId} headerActions={headerActions} />;
}

function FulfilledContent({ userId, headerActions }: { userId: string; headerActions?: ReactNode }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canView = actions.includes("delivery.work") || actions.includes("requirements.manage");
  const canCreate = actions.includes("requirements.manage");
  const [search, setSearch] = useSalesCrmShellSearch("/sales-crm/requirements-sourcing");
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ id: string; title: string } | null>(null);
  const term = useDebounce(search.trim(), 300);
  const [pager, setPager] = useState({ key: "", page: 1 });
  const page = pager.key === term ? pager.page : 1;

  const query = useQuery({
    queryKey: ["sales-crm", "requirements", "fulfilled", userId, term, page],
    enabled: Boolean(userId) && canView,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmRequirementsApi.listFulfilled({ search: term, page, pageSize: PAGE_SIZE }, signal),
  });

  if (!canView) return <div className={styles["req-page"]}><ForbiddenPanel title="Fulfilled requirements are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to see them." /></div>;

  const data = query.data;
  const failure = query.isError ? classifyCrmError(query.error) : null;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className={styles["req-page"]}>
      <CrmHero
        label="Fulfilled requirements filters"
        filters={
          <div className={styles["req-fulfilled-toolbar"]}>
            <div className={styles["req-fulfilled-search"]}>
              <label className={ui["ui-label"]} htmlFor="fulfilled-search">Search</label>
              <input id="fulfilled-search" type="search" className={ui["ui-input"]} placeholder="Title or code" value={search} maxLength={200} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className={styles["req-fulfilled-actions"]}>
              {headerActions}
              {canCreate && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> New requirement</button>}
            </div>
          </div>
        }
      />
      {notice && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]}`}>{notice.title} was created. <Link className={styles["req-link"]} href={requirementHref(notice.id)}>Open it</Link></div>}

      <section className={styles["req-panel"]} aria-label="Fulfilled requirements">
        {query.isPending && <div className={styles["req-panel-body"]}><LoadingSkeleton rows={6} label="Loading requirements" /></div>}
        {failure && failure.kind !== "cancelled" && (
          <div className={styles["req-panel-body"]}>
            {failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} /> : <ErrorPanel title="Fulfilled requirements could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
          </div>
        )}
        {data && data.items.length === 0 && (
          <div className={styles["req-table-wrap"]}>
            <table className={styles["req-table"]} aria-label="Fulfilled requirements">
              <thead><tr>{FULFILLED_COLUMNS.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
              <tbody>
                <tr>
                  <td className={styles["req-empty"]} colSpan={FULFILLED_COLUMNS.length}>{term ? "No requirements match this search." : "No requirements have been fulfilled yet."}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {data && data.items.length > 0 && (
          <div className={styles["req-list"]}>
            {data.items.map((item) => (
              <article className={styles["req-card"]} key={item.id}>
                <div className={styles["req-card-heading"]}>
                  <div>
                    <Link className={styles["req-link"]} href={requirementHref(item.id)}>{item.title}</Link>
                    <div className={styles["req-muted"]}>{item.code ?? "No code"} · {item.client?.companyName ?? "No client"}</div>
                  </div>
                  <span className={`${styles["req-chip"]} ${styles["req-chip-warning"]}`}>{item.status}</span>
                </div>
                <div className={styles["req-card-meta"]}>
                  <span>Owner: {personLabel(item.owner)}</span>
                  <span>{formatDate(item.trainingStartDate)} to {formatDate(item.trainingEndDate)}</span>
                  <span>Value: {item.commercialValue === null ? <ProtectedValue /> : <strong>{formatMoney(item.commercialValue)}</strong>}</span>
                </div>
              </article>
            ))}
          </div>
        )}
        {data && data.total > PAGE_SIZE && (
          <div className={styles["req-pager"]}>
            <span aria-live="polite">Page {page} of {pageCount} · {data.total} requirements</span>
            <div className={styles["req-pager-buttons"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: term, page: Math.max(1, page - 1) })} disabled={page <= 1}>Previous</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setPager({ key: term, page: Math.min(pageCount, page + 1) })} disabled={page >= pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>

      {creating && (
        <RequirementForm
          mode="create"
          onClose={() => setCreating(false)}
          onSaved={(created) => { setCreating(false); setNotice({ id: created.id, title: created.title }); void qc.invalidateQueries({ queryKey: ["sales-crm", "requirements"] }); }}
        />
      )}
    </div>
  );
}
