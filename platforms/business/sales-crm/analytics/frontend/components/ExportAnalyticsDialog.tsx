"use client";

import { useState } from "react";
import { salesCrmAnalyticsApi } from "@apex/sales-crm-shared/api";
import { useAuth, type AnalyticsFilters, type FilterOptions } from "@apex/sales-crm-shared";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { downloadReportExport } from "@apex/sales-crm-shared/lib/report-output";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../styles/analytics.module.css";
import { analyticsReportFileName, buildAnalyticsReportArtifact } from "../lib/analytics-report";
import { timelineDates } from "../lib/analytics-view";

function messageFrom(error: unknown, fallback: string): string {
  const value = error as { message?: string };
  return value?.message || fallback;
}

type Format = "pdf" | "json" | null;

/**
 * Export report. The PDF is the formatted, human-readable report built in the browser from the same server-scoped analytics the
 * screen shows (nothing the person may not see is ever sent, and amounts they may not see arrive as null and read "Hidden").
 * The JSON is the machine-readable export the server generates, scrubs of internal ids and records in the export log; the browser
 * only saves that response. The filters are the APPLIED ones, never the draft values in the filter bar.
 */
export default function ExportAnalyticsDialog({ filters, options = null, onClose }: { filters: AnalyticsFilters; options?: FilterOptions | null; onClose: () => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState<Format>(null);
  const [error, setError] = useState("");

  const downloadPdf = async () => {
    if (busy) return;
    setBusy("pdf");
    setError("");
    try {
      const [overview, managers, lifecycle] = await Promise.all([salesCrmAnalyticsApi.overview(filters), salesCrmAnalyticsApi.managers(filters), salesCrmAnalyticsApi.lifecycle(filters)]);
      const artifact = buildAnalyticsReportArtifact({ filters, options, overview, managers, lifecycle, generatedBy: user?.name ?? "Sales CRM", generatedAt: new Date().toISOString() });
      await downloadReportExport({ format: "pdf", fileName: analyticsReportFileName(timelineDates("today").to) }, artifact);
      onClose();
    } catch (failure) {
      setError(`The PDF report could not be created. ${messageFrom(failure, "Please try again.")}`);
    } finally {
      setBusy(null);
    }
  };

  const downloadJson = async () => {
    if (busy) return;
    setBusy("json");
    setError("");
    try {
      const result = await salesCrmAnalyticsApi.export(filters);
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
      onClose();
    } catch (failure) {
      setError(messageFrom(failure, "The export could not be completed."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <CrmDialog
      id="analytics-export"
      title="Export analytics"
      subtitle="Report for the selected dates and filters"
      onClose={onClose}
      busy={busy !== null}
      requiredAction="analytics.view"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} style={{ minHeight: 44 }} onClick={onClose} disabled={busy !== null}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} style={{ minHeight: 44 }} onClick={() => void downloadJson()} disabled={busy !== null}>{busy === "json" ? "Preparing…" : "Download JSON"}</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} style={{ minHeight: 44 }} onClick={() => void downloadPdf()} disabled={busy !== null} data-autofocus>{busy === "pdf" ? "Preparing…" : "Download PDF"}</button>
        </>
      }
    >
      <div className={styles["analytics-export-summary"]}>
        <div className={styles["analytics-export-row"]}><span>Date range</span><strong>{filters.from} to {filters.to}</strong></div>
        <div className={styles["analytics-export-row"]}><span>Included views</span><strong>Overview, manager analysis, lead lifecycle</strong></div>
      </div>
      <div className={`${ui["ui-notice"]} ${ui["ui-notice-info"]}`}>
        <span>
        <strong>PDF</strong> is a formatted report for reading and sharing. <strong>JSON</strong> is the machine-readable export: the server generates it and records the download in the export log. Both contain only analytics you can access, no internal record ids, and restricted deal amounts stay hidden.
        </span>
      </div>
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
    </CrmDialog>
  );
}
