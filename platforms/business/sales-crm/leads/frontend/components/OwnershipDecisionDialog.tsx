"use client";

import { useState } from "react";
import { classifyCrmError, type OwnershipTransferRequest } from "@apex/sales-crm-shared";
import { salesCrmOwnershipApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const MAX_COMMENT = 1000;

interface OwnershipDecisionDialogProps {
  request: OwnershipTransferRequest;
  decision: "approve" | "reject";
  /** The person is deciding a request that was not assigned to them (Admin / Super Admin); the server audits it as an override. */
  override?: boolean;
  onClose: () => void;
  onDecided: (request: OwnershipTransferRequest) => void;
  /** The request is no longer decidable as seen (already decided, owner changed, access lost): reload the list. */
  onStale: (message: string) => void;
}

/** Replaces the source's window.prompt: approve or reject with an optional comment. */
export default function OwnershipDecisionDialog({ request, decision, override, onClose, onDecided, onStale }: OwnershipDecisionDialogProps) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const approving = decision === "approve";
  const company = request.lead?.company ?? "this lead";

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const body = comment.trim() || undefined;
      const result = approving ? await salesCrmOwnershipApi.approve(request.id, body) : await salesCrmOwnershipApi.reject(request.id, body);
      onDecided(result);
    } catch (err) {
      const failure = classifyCrmError(err);
      if (failure.kind === "cancelled") { setSaving(false); return; }
      // 409 (owner changed, proposed owner lost access, lost a race) and 400 ("no longer pending", "already decided")
      // mean what is on screen is out of date; 404 means the request is no longer visible.
      if (failure.kind === "conflict" || failure.kind === "not-found" || (failure.kind === "validation" && /no longer pending|already decided/i.test(failure.message))) {
        onStale(failure.message);
      }
      setError(failure.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="ownership-decision"
      title={approving ? "Approve ownership transfer" : "Reject ownership transfer"}
      subtitle={`${company}: ${request.fromOwner?.name ?? "current owner"} → ${request.toOwner?.name ?? "proposed owner"}`}
      onClose={onClose}
      busy={saving}
      requiredAction="leads.owner.approve"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button
            type="button"
            className={`${ui["ui-btn"]} ${approving ? ui["ui-btn-primary"] : ""} ${approving ? "" : styles["lead-bg-error"]}`}
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? "Saving…" : approving ? "Approve transfer" : "Reject transfer"}
          </button>
        </>
      }
    >
      {error && <div role="alert" className={`${ui["ui-alert"]} ${ui["ui-alert-danger"]} ${styles["lead-dialog-alert"]}`}>{error}</div>}
      {override && (
        <p className={styles["lead-modal-subtitle"]}>
          This request was assigned to another approver. Deciding it is recorded as an administrator override.
        </p>
      )}
      {request.reason && (
        <p className={styles["lead-modal-subtitle"]}>
          <strong>Reason given: </strong>{request.reason}
        </p>
      )}
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="ownership-decision-comment">Comment (optional)</label>
        <textarea
          id="ownership-decision-comment"
          data-autofocus
          rows={3}
          maxLength={MAX_COMMENT}
          className={ui["ui-textarea"]}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          disabled={saving}
        />
        <div className={styles["lead-modal-subtitle"]}>{comment.length} / {MAX_COMMENT}</div>
      </div>
    </CrmDialog>
  );
}
