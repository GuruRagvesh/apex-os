"use client";

import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "../styles/analytics-production.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { CardState } from "./AnalyticsCommon";

interface DrilldownDialogProps {
  title: string;
  records: Array<Record<string, string | number | null>>;
  loading: boolean;
  error: string;
  onClose: () => void;
  onLead: (leadId: string) => void;
}

/**
 * The records behind a number, as an accessible dialog (focus trap, Escape, focus returns to the control that opened it, closes if
 * Analytics access is revoked). Each row opens its lead where there is one; the server lists only leads the person may see.
 */
export default function DrilldownDialog({ title, records, loading, error, onClose, onLead }: DrilldownDialogProps) {
  return (
    <CrmDialog
      id="analytics-drilldown"
      title={title}
      subtitle="Analytics drill-down"
      onClose={onClose}
      requiredAction="analytics.view"
      footer={<button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} style={{ minHeight: 44 }} onClick={onClose} data-autofocus>Close</button>}
    >
      {loading ? (
        <CardState message="Loading matching records…" />
      ) : error ? (
        <div className={styles.errorState} role="alert">{error}</div>
      ) : !records.length ? (
        <CardState message="No matching records." />
      ) : (
        <div className={styles.drawerList}>
          {records.map((record, index) => (
            <button type="button" key={`${record.leadId ?? "row"}-${index}`} disabled={!record.leadId} onClick={() => record.leadId && onLead(String(record.leadId))}>
              <strong>{String(record.company ?? record.title ?? "CRM record")}</strong>
              <span>{String(record.poc ?? record.owner ?? "")}</span>
              <small>
                {Object.entries(record)
                  .filter(([key]) => !["leadId", "company", "poc"].includes(key))
                  .map(([key, value]) => `${key}: ${value ?? "—"}`)
                  .join(" · ")}
              </small>
            </button>
          ))}
        </div>
      )}
    </CrmDialog>
  );
}
