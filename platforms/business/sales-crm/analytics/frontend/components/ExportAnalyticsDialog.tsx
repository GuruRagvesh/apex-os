"use client";

import { useState } from "react";
import { salesCrmAnalyticsApi } from "@apex/sales-crm-shared/api";
import type { AnalyticsFilters } from "@apex/sales-crm-shared";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

function messageFrom(error: unknown): string {
  const value = error as { message?: string };
  return value?.message || "The export could not be completed.";
}

/**
 * Downloads exactly what the server generated for this person and range, as JSON. The server logs the export, removes internal ids
 * and hides amounts the person may not see; the browser only saves the response.
 */
export default function ExportAnalyticsDialog({ filters, onClose }: { filters: AnalyticsFilters; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const download = async () => {
    if (busy) return;
    setBusy(true);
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
      setError(messageFrom(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CrmDialog
      id="analytics-export"
      title="Export analytics"
      subtitle="JSON file for the selected dates and filters"
      onClose={onClose}
      busy={busy}
      requiredAction="analytics.view"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} style={{ minHeight: 44 }} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} style={{ minHeight: 44 }} onClick={() => void download()} disabled={busy} data-autofocus>{busy ? "Preparing…" : "Download JSON"}</button>
        </>
      }
    >
      <p>
        {filters.from} to {filters.to}. The file holds the overview, manager analysis and lead lifecycle you can see. It contains no internal record ids, and
        deal amounts you are not allowed to see stay empty. The export is recorded in the export log.
      </p>
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
    </CrmDialog>
  );
}
