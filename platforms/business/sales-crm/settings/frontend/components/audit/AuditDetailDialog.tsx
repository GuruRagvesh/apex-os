"use client";

import { useQuery } from "@tanstack/react-query";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { SALES_CRM_AUDIT_HIDDEN, SALES_CRM_AUDIT_REDACTED, salesCrmAuditApi } from "@apex/sales-crm-shared/api";
import { friendlyToken, readableRows, recordTypeLabel, safePersonName, type ReadableRow } from "@apex/sales-crm-shared";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { SETTINGS_ACTIONS, formatWhen, settingsFailure } from "../../lib/settings-ui";

interface Change {
  label: string;
  before: string | null;
  after: string | null;
}

/**
 * The fields of one activity as people read them: a readable label and value for each, with identifiers, foreign keys,
 * idempotency and storage values, and colour codes left out. When both a before and an after exist only what changed is listed.
 */
export function changesOf(before: unknown, after: unknown): Change[] {
  const was = readableRows(before);
  const now = readableRows(after);
  const byLabel = (rows: ReadableRow[]) => new Map(rows.map((row) => [row.label, row.value]));
  const wasMap = byLabel(was);
  const nowMap = byLabel(now);
  const labels = [...new Set([...now.map((row) => row.label), ...was.map((row) => row.label)])];
  const hasBefore = was.length > 0;
  return labels
    .map((label) => ({ label, before: wasMap.get(label) ?? null, after: nowMap.get(label) ?? null }))
    .filter((change) => !hasBefore || change.before !== change.after);
}

function ChangeTable({ before, after }: { before: unknown; after: unknown }) {
  const changes = changesOf(before, after);
  if (changes.length === 0) return null;
  const showBefore = changes.some((change) => change.before !== null);
  return (
    <section className={styles["wp18-payload"]} aria-label="What changed">
      <h4>What changed</h4>
      <table className={ui["ui-table"]}>
        <thead>
          <tr><th scope="col">Field</th>{showBefore && <th scope="col">Before</th>}<th scope="col">{showBefore ? "After" : "Value"}</th></tr>
        </thead>
        <tbody>
          {changes.map((change) => (
            <tr key={change.label}>
              <th scope="row">{change.label}</th>
              {showBefore && <td>{change.before ?? "—"}</td>}
              <td>{change.after ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Details({ metadata }: { metadata: unknown }) {
  const rows = readableRows(metadata);
  if (rows.length === 0) return null;
  return (
    <section className={styles["wp18-payload"]} aria-label="Details">
      <h4>Details</h4>
      <dl className={styles["wp18-detail-list"]}>
        {rows.map((row) => (<div key={row.label} style={{ display: "contents" }}><dt>{row.label}</dt><dd>{row.value}</dd></div>))}
      </dl>
    </section>
  );
}

/** One audit record with its redacted before/after/metadata (WP-18 route 19). An out-of-scope id reads as "not found". */
export default function AuditDetailDialog({ userId, recordId, onClose }: { userId: string; recordId: string; onClose: () => void }) {
  const query = useQuery({ queryKey: ["sales-crm", "audit", userId, "detail", recordId], queryFn: ({ signal }) => salesCrmAuditApi.detail(recordId, signal), retry: false, refetchOnWindowFocus: false });
  const detail = query.data;
  const text = detail ? JSON.stringify([detail.before, detail.after, detail.metadata]) : "";
  const nothingToShow = detail ? changesOf(detail.before, detail.after).length === 0 && readableRows(detail.metadata).length === 0 : false;
  return (
    <CrmDialog
      id="wp18-audit-detail"
      kind="info"
      title={detail ? detail.actionLabel : "Activity detail"}
      subtitle={detail ? `${formatWhen(detail.occurredAt)} · ${safePersonName(detail.actor.name)}` : undefined}
      onClose={onClose}
      requiredAction={SETTINGS_ACTIONS.audit}
      footer={<button type="button" data-autofocus className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>}
    >
      {query.isPending && <p role="status">Loading…</p>}
      {query.isError && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{settingsFailure(query.error).kind === "not-found" ? "This record does not exist or is outside your audit scope." : settingsFailure(query.error).message}</p>}
      {detail && (
        <>
          <dl className={styles["wp18-detail-list"]}>
            <dt>Source</dt><dd>{detail.source === "legacy" ? "Former CRM" : "Apex"}</dd>
            <dt>Record type</dt><dd>{recordTypeLabel(detail.entityType)}</dd>
            {detail.status && (<><dt>Status</dt><dd>{friendlyToken(detail.status)}</dd></>)}
          </dl>
          {(text.includes(SALES_CRM_AUDIT_HIDDEN) || text.includes(SALES_CRM_AUDIT_REDACTED)) && (
            <p className={`${ui["ui-notice"]} ${ui["ui-notice-info"]}`}>
              {SALES_CRM_AUDIT_HIDDEN} marks values your Sales CRM access does not show (contact details, amounts or budgets). {SALES_CRM_AUDIT_REDACTED} marks credentials, which are never shown.
            </p>
          )}
          <ChangeTable before={detail.before} after={detail.after} />
          <Details metadata={detail.metadata} />
          {nothingToShow && <p className={styles["wp18-muted"]}>No further details were recorded for this activity.</p>}
        </>
      )}
    </CrmDialog>
  );
}
