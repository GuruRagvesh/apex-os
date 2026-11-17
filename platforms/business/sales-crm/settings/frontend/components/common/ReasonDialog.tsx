"use client";

import { useState } from "react";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { reasonProblem } from "../../lib/settings-ui";

interface ReasonDialogProps {
  id: string;
  title: string;
  /** What is about to change, in a sentence. */
  summary: string;
  confirmLabel: string;
  /** Closes itself if the person loses this action while it is open. */
  requiredAction: string;
  /** Optional reasons (templates) may be left blank. */
  optional?: boolean;
  busy: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

/** Every settings change is saved with a reason that goes into the version history and the audit trail. */
export default function ReasonDialog({ id, title, summary, confirmLabel, requiredAction, optional = false, busy, error, onCancel, onConfirm }: ReasonDialogProps) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const problem = optional && !reason.trim() ? null : reasonProblem(reason);
  const submit = () => {
    setTouched(true);
    if (!problem) onConfirm(reason.trim());
  };
  return (
    <CrmDialog
      id={id}
      title={title}
      onClose={onCancel}
      busy={busy}
      requiredAction={requiredAction}
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={submit} disabled={busy}>{busy ? "Saving…" : confirmLabel}</button>
        </>
      }
    >
      <p>{summary}</p>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor={`${id}-reason`}>Reason{optional ? " (optional)" : ""}</label>
        <input
          id={`${id}-reason`}
          data-autofocus
          className={ui["ui-input"]}
          value={reason}
          maxLength={500}
          aria-invalid={touched && Boolean(problem)}
          aria-describedby={touched && problem ? `${id}-reason-error` : undefined}
          onChange={(event) => setReason(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); submit(); } }}
        />
        {touched && problem && <p id={`${id}-reason-error`} role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{problem}</p>}
      </div>
      {error && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</p>}
    </CrmDialog>
  );
}
