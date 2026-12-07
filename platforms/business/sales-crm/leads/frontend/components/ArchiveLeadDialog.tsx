"use client";

import { useEffect, useRef, useState } from "react";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/**
 * What archiving does, in one place so the lead page and the Leads row menu say the same thing. Restoring an archived lead is
 * NOT available (the server has no restore), so this copy never promises it, and never points to the Database workspace.
 */
export const ARCHIVE_LEAD_TITLE = "Archive this lead?";
export const ARCHIVE_LEAD_COPY =
  "The lead leaves the active CRM lists. Its history is retained, and it can be reviewed in Archived Leads. Restoring an archived lead is not currently available.";

interface ArchiveLeadDialogProps {
  /** The lead's company, shown so the person knows which lead they are archiving. */
  company?: string;
  onCancel: () => void;
  /** Runs the one archive mutation. The dialog calls it once per click and ignores a second click while it runs. */
  onConfirm: () => void | Promise<void>;
}

export default function ArchiveLeadDialog({ company, onCancel, onConfirm }: ArchiveLeadDialogProps) {
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // The safe choice has focus first; Escape cancels.
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={ui["ui-modal-overlay"]} data-dialog-kind="confirm">
      <div className={ui["ui-modal"]} role="dialog" aria-modal="true" aria-labelledby="archive-lead-title" aria-describedby="archive-lead-copy">
        <div className={ui["ui-modal-header"]}>
          <h2 id="archive-lead-title" className={ui["ui-modal-title"]}>{ARCHIVE_LEAD_TITLE}</h2>
        </div>
        <div className={ui["ui-modal-body"]}>
          {company && <p><strong>{company}</strong></p>}
          <p id="archive-lead-copy">{ARCHIVE_LEAD_COPY}</p>
        </div>
        <div className={ui["ui-modal-footer"]}>
          <button type="button" ref={cancelRef} className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-danger"]}`} onClick={() => void confirm()} disabled={busy}>
            {busy ? "Archiving…" : "Archive"}
          </button>
        </div>
      </div>
    </div>
  );
}
