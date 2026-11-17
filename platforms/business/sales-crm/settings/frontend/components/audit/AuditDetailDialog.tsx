"use client";

import { useQuery } from "@tanstack/react-query";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { SALES_CRM_AUDIT_HIDDEN, SALES_CRM_AUDIT_REDACTED, salesCrmAuditApi } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { SETTINGS_ACTIONS, formatWhen, settingsFailure } from "../../lib/settings-ui";

/** Renders a payload as indented text. Never HTML: values are shown exactly as text. */
function Payload({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined || (typeof value === "object" && Object.keys(value as object).length === 0)) return null;
  return (
    <section className={styles["wp18-payload"]} aria-label={label}>
      <h4>{label}</h4>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </section>
  );
}

/** One audit record with its redacted before/after/metadata (WP-18 route 19). An out-of-scope id reads as "not found". */
export default function AuditDetailDialog({ userId, recordId, onClose }: { userId: string; recordId: string; onClose: () => void }) {
  const query = useQuery({ queryKey: ["sales-crm", "audit", userId, "detail", recordId], queryFn: ({ signal }) => salesCrmAuditApi.detail(recordId, signal), retry: false, refetchOnWindowFocus: false });
  const detail = query.data;
  const text = detail ? JSON.stringify([detail.before, detail.after, detail.metadata]) : "";
  return (
    <CrmDialog
      id="wp18-audit-detail"
      title={detail ? detail.actionLabel : "Activity detail"}
      subtitle={detail ? `${formatWhen(detail.occurredAt)} · ${detail.actor.name}` : undefined}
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
            <dt>Record type</dt><dd>{detail.entityType}</dd>
            <dt>Record</dt><dd>{detail.entityId ?? "—"}</dd>
            {detail.status && (<><dt>Status</dt><dd>{detail.status}</dd></>)}
            {detail.ipAddress && (<><dt>IP address</dt><dd>{detail.ipAddress}</dd></>)}
            {detail.userAgent && (<><dt>Browser</dt><dd>{detail.userAgent}</dd></>)}
          </dl>
          {(text.includes(SALES_CRM_AUDIT_HIDDEN) || text.includes(SALES_CRM_AUDIT_REDACTED)) && (
            <p className={`${ui["ui-notice"]} ${ui["ui-notice-info"]}`}>
              {SALES_CRM_AUDIT_HIDDEN} marks values your Sales CRM access does not show (contact details, amounts or budgets). {SALES_CRM_AUDIT_REDACTED} marks credentials, which are never shown.
            </p>
          )}
          <Payload label="Before" value={detail.before} />
          <Payload label="After" value={detail.after} />
          <Payload label="Details" value={detail.metadata} />
        </>
      )}
    </CrmDialog>
  );
}
