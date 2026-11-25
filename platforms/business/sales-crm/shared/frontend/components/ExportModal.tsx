"use client";

import { useState } from "react";
import { Download, FileText } from "lucide-react";
import CrmDialog from "./CrmDialog";
import { localToday } from "../lib/crm-format";
import { reportFileName } from "../lib/display-safe";
import styles from "../styles/dashboard.module.css";
import ui from "../styles/primitives.module.css";

interface ExportModalProps {
  onClose: () => void;
  /** The name offered first (without the extension). Defaults to "Sales_CRM_Report_<today>". */
  defaultFileName?: string;
  onExport: (action: { format: "excel" | "pdf"; fileName: string }) => void | Promise<void>;
}

/** Export Report, on the shared accessible dialog shell (focus trap, Escape, focus return, closes when access is revoked). */
export default function ExportModal({ onClose, onExport, defaultFileName }: ExportModalProps) {
  const [format, setFormat] = useState<"excel" | "pdf">("pdf");
  const [fileName, setFileName] = useState(() => defaultFileName || reportFileName("Sales CRM Report", localToday()));
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      await onExport({ format, fileName });
      onClose();
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <CrmDialog
      id="export-report"
      title="Export Report"
      onClose={onClose}
      busy={isExporting}
      requiredAction="crm.workspace.open"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={isExporting}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void handleExport()} disabled={isExporting}>{isExporting ? "Generating..." : "Download File"}</button>
        </>
      }
    >
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="export-file-name">File Name</label>
        <input id="export-file-name" data-autofocus className={ui["ui-input"]} value={fileName} maxLength={120} onChange={(e) => setFileName(e.target.value)} />
      </div>
      <fieldset className={ui["ui-form-group"]} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className={ui["ui-label"]}>Format</legend>
        <div className={`${styles["analytics-flex-gap-md"]} ${styles["analytics-mt-sm"]}`}>
          <label className={styles["analytics-radio-label"]}>
            <input type="radio" name="format" checked={format === "excel"} onChange={() => setFormat("excel")} />
            <FileText size={16} aria-hidden="true" /> Excel (.xlsx)
          </label>
          <label className={styles["analytics-radio-label"]}>
            <input type="radio" name="format" checked={format === "pdf"} onChange={() => setFormat("pdf")} />
            <Download size={16} aria-hidden="true" /> PDF (.pdf)
          </label>
        </div>
        {format === "excel" && (
          <p className={`${styles["settings-text-muted"]} ${styles["analytics-text-sm"]} ${styles["analytics-mt-sm"]}`}>
            Excel export is disabled until the import/export package is approved. Use PDF for now.
          </p>
        )}
      </fieldset>
      <p className={`${styles["settings-text-muted"]} ${styles["analytics-text-sm"]} ${styles["analytics-mt-md"]}`}>
        The export carries exactly what this page shows you, with the filters and period currently applied.
      </p>
    </CrmDialog>
  );
}
