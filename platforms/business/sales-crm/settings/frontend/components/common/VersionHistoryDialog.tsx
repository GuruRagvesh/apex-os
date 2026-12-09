"use client";

import type { ReactNode } from "react";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { formatWhen } from "../../lib/settings-ui";

export interface HistoryRow {
  key: string;
  label: string;
  changedAt: string;
  changedBy: string;
  changeType: string | null;
  reason: string | null;
  /** Extra detail or actions for the row (for example a Restore button). */
  extra?: ReactNode;
}

interface VersionHistoryDialogProps {
  id: string;
  title: string;
  requiredAction: string;
  rows: HistoryRow[];
  loading: boolean;
  error: string;
  hasMore: boolean;
  onMore: () => void;
  onClose: () => void;
}

const CHANGE_LABEL: Record<string, string> = { create: "Created", update: "Updated", restore: "Restored", status: "Status changed" };

/** Read-only list of immutable versions, newest first, with keyset "Load older". */
export default function VersionHistoryDialog({ id, title, requiredAction, rows, loading, error, hasMore, onMore, onClose }: VersionHistoryDialogProps) {
  return (
    <CrmDialog
      id={id}
      kind="info"
      title={title}
      subtitle="Versions are kept even if the person who saved them leaves."
      onClose={onClose}
      requiredAction={requiredAction}
      footer={<button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>}
    >
      {error && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</p>}
      {!error && rows.length === 0 && !loading && <p>No versions have been saved yet.</p>}
      <ol className={styles["wp18-history-list"]} aria-label={title}>
        {rows.map((row) => (
          <li key={row.key} className={styles["wp18-history-item"]}>
            <div className={styles["wp18-history-head"]}>
              <strong>{row.label}</strong>
              <span className={`${ui["ui-badge"]} ${ui["ui-badge-info"]}`}>{CHANGE_LABEL[row.changeType ?? ""] ?? "Changed"}</span>
            </div>
            <p className={styles["wp18-muted"]}>{formatWhen(row.changedAt)} · {row.changedBy}</p>
            {row.reason && <p className={styles["wp18-history-reason"]}>“{row.reason}”</p>}
            {row.extra}
          </li>
        ))}
      </ol>
      {loading && <p role="status">Loading versions…</p>}
      {hasMore && !loading && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onMore}>Load older versions</button>}
    </CrmDialog>
  );
}
