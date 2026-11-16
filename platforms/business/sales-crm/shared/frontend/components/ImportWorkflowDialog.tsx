"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, FileUp, TriangleAlert } from "lucide-react";
import type { SalesCrmImportBatch } from "@apex/sales-crm-shared/api";
import CrmDialog from "./CrmDialog";
import styles from "../styles/import-workflow.module.css";
import ui from "../styles/primitives.module.css";

const ROW_DISPLAY_LIMIT = 500;

export interface ImportWorkflowProps {
  /** Unique dialog id. */
  id: string;
  title: string;
  subtitle?: string;
  /** The Sales CRM function the person must keep: the dialog closes itself if it is revoked while open. */
  requiredAction: "leads.import" | "database.import";
  accept: string;
  fileHint: string;
  /** Anything that changes what a validated file means (for example the selected dataset): a validation made under another key is discarded. */
  contextKey?: string;
  /** Extra controls above the file field (for example a dataset picker). */
  header?: ReactNode;
  run: (file: File, dryRun: boolean) => Promise<SalesCrmImportBatch>;
  loadHistory: () => Promise<{ items: SalesCrmImportBatch[] }>;
  onApplied?: () => void;
  onClose: () => void;
}

function messageFrom(error: unknown): string {
  const value = error as { response?: { data?: { message?: string | string[] } }; message?: string };
  const text = value?.response?.data?.message ?? value?.message;
  return (Array.isArray(text) ? text.join(", ") : text) || "The import could not be completed.";
}

const STATUS_TEXT: Record<string, string> = {
  VALIDATED: "Validation finished",
  COMPLETED: "Import completed",
  PARTIAL: "Import partly completed",
  FAILED: "Import failed",
  APPLYING: "Import is still running",
  UPLOADED: "Import is starting",
};

/**
 * The single Lead and master-data import flow. The browser only chooses the file: the server parses it, validates every
 * row, and either previews (dry run) or applies it. Steps: choose file, validate, preview, confirm, apply, result,
 * with the person's recent batches below and a "corrected file" route back to the start.
 */
export default function ImportWorkflowDialog({ id, title, subtitle, requiredAction, accept, fileHint, contextKey = "", header, run, loadHistory, onApplied, onClose }: ImportWorkflowProps) {
  const [file, setFile] = useState<File | null>(null);
  const [validated, setValidated] = useState<{ key: string; batch: SalesCrmImportBatch } | null>(null);
  const [applied, setApplied] = useState<{ key: string; batch: SalesCrmImportBatch } | null>(null);
  const [busy, setBusy] = useState<"validate" | "apply" | null>(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<SalesCrmImportBatch[] | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  const [loader] = useState(() => loadHistory);
  const headlineRef = useRef<HTMLParagraphElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    loader().then((value) => { if (live) setHistory(value.items); }).catch(() => { if (live) setHistoryFailed(true); });
    return () => { live = false; };
  }, [loader]);

  const preview = validated?.key === contextKey ? validated.batch : null;
  const result = applied?.key === contextKey ? applied.batch : null;
  const shown = result ?? preview;
  const problems = (shown?.rows ?? []).filter((row) => row.status === "FAILED" || row.status === "DUPLICATE");
  const acceptable = preview?.rowsSucceeded ?? 0;
  const shownId = shown ? `${shown.id}:${shown.dryRun}` : "";
  // Each step replaces the button that was just pressed, so focus follows to what is new instead of dropping to the page.
  useEffect(() => { if (shownId) headlineRef.current?.focus(); }, [shownId]);
  useEffect(() => { if (inputKey > 0) inputRef.current?.focus(); }, [inputKey]);

  const start = () => { setFile(null); setValidated(null); setApplied(null); setError(""); setInputKey((value) => value + 1); };

  const execute = async (dryRun: boolean) => {
    if (!file || busy) return;
    setBusy(dryRun ? "validate" : "apply"); setError("");
    try {
      const batch = await run(file, dryRun);
      if (dryRun) { setValidated({ key: contextKey, batch }); setApplied(null); }
      else {
        setApplied({ key: contextKey, batch });
        setHistory((current) => [batch, ...(current ?? []).filter((item) => item.id !== batch.id)]);
        onApplied?.();
      }
    } catch (failure) {
      setError(messageFrom(failure));
    } finally {
      setBusy(null);
    }
  };

  const footer = result ? (
    <>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["iw-btn"]}`} onClick={start}>Import a corrected file</button>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["iw-btn"]}`} onClick={onClose}>Close</button>
    </>
  ) : preview ? (
    <>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["iw-btn"]}`} onClick={start} disabled={busy !== null}>Choose a different file</button>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["iw-btn"]}`} onClick={() => void execute(false)} disabled={busy !== null || acceptable === 0}>
        {busy === "apply" ? "Importing…" : `Import ${acceptable} ${acceptable === 1 ? "row" : "rows"}`}
      </button>
    </>
  ) : (
    <>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["iw-btn"]}`} onClick={onClose} disabled={busy !== null}>Cancel</button>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["iw-btn"]}`} onClick={() => void execute(true)} disabled={!file || busy !== null}>{busy === "validate" ? "Checking…" : "Validate file"}</button>
    </>
  );

  return (
    <CrmDialog id={id} title={title} subtitle={subtitle} onClose={onClose} busy={busy !== null} requiredAction={requiredAction} footer={footer}>
      {header}
      {!result && (
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor={`${id}-file`}>{fileHint}</label>
          <input
            key={inputKey}
            ref={inputRef}
            id={`${id}-file`}
            data-autofocus
            className={`${ui["ui-input"]} ${styles["iw-input"]}`}
            type="file"
            accept={accept}
            disabled={busy !== null || preview !== null}
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setValidated(null); setError(""); }}
          />
          {file && <p className={styles["iw-file"]}><FileUp size={14} aria-hidden="true" /> <span>{file.name}</span></p>}
        </div>
      )}
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
      {busy && <p role="status" className={styles["iw-progress"]}>{busy === "validate" ? "Checking every row on the server…" : "Importing on the server. Please keep this window open."}</p>}
      {shown && (
        <section className={styles["iw-summary"]} aria-label="Import summary">
          <p role="status" tabIndex={-1} ref={headlineRef} className={styles["iw-headline"]}>
            {shown.status === "FAILED" || shown.status === "PARTIAL" ? <TriangleAlert size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
            <strong>{STATUS_TEXT[shown.status] ?? shown.status}</strong>
          </p>
          <p>
            {shown.dryRun ? `${shown.rowsSucceeded} of ${shown.rowsTotal} rows are ready to import` : `${shown.rowsSucceeded} of ${shown.rowsTotal} rows were imported`}
            {shown.rowsFailed > 0 ? `, ${shown.rowsFailed} need attention.` : "."}
            {shown.dryRun && " Nothing has been saved yet."}
          </p>
          {problems.length > 0 && (
            <div className={styles["iw-scroll"]} role="region" aria-label="Rows that need attention" tabIndex={0}>
              <table className={styles["iw-table"]}>
                <thead><tr><th scope="col">Row</th><th scope="col">Result</th><th scope="col">Reason</th></tr></thead>
                <tbody>
                  {problems.slice(0, ROW_DISPLAY_LIMIT).map((row) => (
                    <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.status === "DUPLICATE" ? "Duplicate" : "Failed"}</td><td>{row.message}</td></tr>
                  ))}
                </tbody>
              </table>
              {problems.length > ROW_DISPLAY_LIMIT && <p className={styles["iw-note"]}>Showing the first {ROW_DISPLAY_LIMIT} of {problems.length} rows that need attention.</p>}
            </div>
          )}
          {result && result.rowsFailed > 0 && <p className={styles["iw-note"]}>Fix the rows above in your file and import the corrected file; rows that were imported are skipped as duplicates.</p>}
        </section>
      )}
      <details className={styles["iw-history"]}>
        <summary>Your recent imports</summary>
        {historyFailed ? <p className={styles["iw-note"]}>Import history could not be loaded.</p> : history === null ? <p className={styles["iw-note"]}>Loading…</p> : history.length === 0 ? <p className={styles["iw-note"]}>No imports yet.</p> : (
          <ul>
            {history.slice(0, 10).map((item) => (
              <li key={item.id}><span className={styles["iw-file"]}>{item.fileName}</span> — {item.dryRun ? "validation" : "import"}, {STATUS_TEXT[item.status] ?? item.status} ({item.rowsSucceeded}/{item.rowsTotal} rows)</li>
            ))}
          </ul>
        )}
      </details>
    </CrmDialog>
  );
}
