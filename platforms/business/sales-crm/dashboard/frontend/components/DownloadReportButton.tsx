"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import styles from "../styles/sales-analytics.module.css";
import { downloadTable, type ExportFormat, type ExportTable } from "../lib/table-export";

/**
 * The Download button on a Sales Dashboard report card (owner, 22 Dec 2026): Excel or CSV of the report as it is shown, with the
 * filters on screen. `getTable` builds the rows when a format is picked (it may load them, for example every row of a list).
 */
export function DownloadReportButton({ title, getTable }: { title: string; getTable: () => ExportTable | null | Promise<ExportTable | null> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", escape); };
  }, [open]);

  const save = async (format: ExportFormat) => {
    setOpen(false); setError(""); setBusy(true);
    try {
      const table = await getTable();
      if (!table || !table.rows.length) { setError("Nothing to download."); return; }
      downloadTable(table, format);
    } catch {
      setError("The download failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={box} className={styles.downloadBox}>
      <button type="button" className={styles.downloadButton} aria-haspopup="menu" aria-expanded={open} disabled={busy}
        aria-label={`Download ${title}`} title={`Download ${title}`} onClick={() => setOpen((value) => !value)}>
        <Download size={14} aria-hidden="true" />{busy ? "Preparing…" : "Download"}
      </button>
      {open && (
        <div role="menu" aria-label={`Download ${title} as`} className={styles.downloadMenu}>
          <button type="button" role="menuitem" onClick={() => void save("xlsx")}>Excel (.xlsx)</button>
          <button type="button" role="menuitem" onClick={() => void save("csv")}>CSV (.csv)</button>
        </div>
      )}
      {error && <span role="status" className={styles.downloadError}>{error}</span>}
    </div>
  );
}
