"use client";

import { useState } from "react";
import { Download, FileText } from "lucide-react";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../styles/sales-analytics.module.css";

export type ExportFormat = "pdf" | "csv";

/**
 * Export the active section: PDF or CSV only (approved 2026-11-26; no JSON, no Excel). The server authorises the export, applies the
 * current filters and the viewer's scope, writes the file contents and logs it once; this dialog only asks which format.
 */
export default function ExportDialog({ sectionLabel, onExport, onClose }: { sectionLabel: string; onExport: (format: ExportFormat) => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const run = async (format: ExportFormat) => {
    if (busy) return;
    setBusy(format);
    try { await onExport(format); } finally { setBusy(null); }
  };
  return (
    <CrmDialog
      id="dashboard-export"
      title={`Export ${sectionLabel}`}
      subtitle="Uses the current filters and your access. The file shows when the data was taken, the filters and the scope."
      onClose={onClose}
      busy={busy !== null}
      requiredAction="dashboard.export"
      footer={<button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={busy !== null}>Cancel</button>}
    >
      <div className={styles.exportChoices}>
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void run("pdf")} disabled={busy !== null} data-autofocus>
          <Download size={16} aria-hidden="true" /> {busy === "pdf" ? "Preparing…" : "Download PDF"}
        </button>
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void run("csv")} disabled={busy !== null}>
          <FileText size={16} aria-hidden="true" /> {busy === "csv" ? "Preparing…" : "Download CSV"}
        </button>
      </div>
    </CrmDialog>
  );
}
