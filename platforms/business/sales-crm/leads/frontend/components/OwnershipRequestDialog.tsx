"use client";

import { useState } from "react";
import { classifyCrmError, type OwnershipTransferRequest } from "@apex/sales-crm-shared";
import { salesCrmOwnershipApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const MAX_REASON = 1000;

interface OwnershipRequestDialogProps {
  leadId: string;
  company: string;
  currentOwnerId: string;
  /** People the server says may own a lead (GET /sales-crm/lead-owners). The server checks the choice again. */
  owners: Array<{ id: string; name: string }>;
  ownersLoading?: boolean;
  ownersError?: string;
  onClose: () => void;
  onCreated: (request: OwnershipTransferRequest) => void;
  /** The server said the lead or its requests changed (409): reload what is on screen. */
  onConflict?: () => void;
}

/** Ask for a lead to be handed to someone else through the approval workflow (the current owner only). */
export default function OwnershipRequestDialog({ leadId, company, currentOwnerId, owners, ownersLoading, ownersError, onClose, onCreated, onConflict }: OwnershipRequestDialogProps) {
  const [newOwnerId, setNewOwnerId] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const choices = owners.filter((owner) => owner.id !== currentOwnerId);

  const submit = async () => {
    if (saving) return;
    const found: Record<string, string> = {};
    if (!newOwnerId) found.owner = "Choose who should receive this lead";
    if (!reason.trim()) found.reason = "A reason is required";
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    setServerError("");
    try {
      const created = await salesCrmOwnershipApi.createRequest(leadId, { newOwnerId, reason: reason.trim() });
      onCreated(created);
    } catch (err) {
      const failure = classifyCrmError(err);
      if (failure.kind !== "cancelled") setServerError(failure.message);
      if (failure.kind === "conflict" || failure.kind === "not-found") onConflict?.();
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="ownership-request"
      title="Request ownership transfer"
      subtitle={`${company}: a manager must approve before the lead moves.`}
      onClose={onClose}
      busy={saving}
      requiredAction="leads.reassign"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving || ownersLoading}>
            {saving ? "Sending…" : "Send request"}
          </button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-alert"]} ${ui["ui-alert-danger"]} ${styles["lead-dialog-alert"]}`}>{serverError}</div>}
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="ownership-new-owner">Proposed new owner *</label>
        <select
          id="ownership-new-owner"
          data-autofocus
          className={`${ui["ui-select"]} ${errors.owner ? styles["lead-field-error-input"] : ""}`}
          value={newOwnerId}
          aria-invalid={Boolean(errors.owner)}
          aria-describedby={errors.owner ? "ownership-owner-error" : undefined}
          onChange={(e) => { setNewOwnerId(e.target.value); setErrors((p) => ({ ...p, owner: "" })); }}
          disabled={saving || ownersLoading}
        >
          <option value="">{ownersLoading ? "Loading people…" : "Select a person"}</option>
          {choices.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
        </select>
        {errors.owner && <div id="ownership-owner-error" role="alert" className={styles["lead-field-error-text"]}>{errors.owner}</div>}
        {ownersError && <div role="alert" className={styles["lead-field-error-text"]}>{ownersError}</div>}
        {!ownersLoading && !ownersError && choices.length === 0 && <div className={styles["lead-modal-subtitle"]}>No one else is eligible to own leads right now.</div>}
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="ownership-reason">Reason *</label>
        <textarea
          id="ownership-reason"
          rows={4}
          maxLength={MAX_REASON}
          className={`${ui["ui-textarea"]} ${errors.reason ? styles["lead-field-error-input"] : ""}`}
          value={reason}
          aria-invalid={Boolean(errors.reason)}
          aria-describedby={errors.reason ? "ownership-reason-error ownership-reason-count" : "ownership-reason-count"}
          onChange={(e) => { setReason(e.target.value); setErrors((p) => ({ ...p, reason: "" })); }}
          disabled={saving}
        />
        <div id="ownership-reason-count" className={styles["lead-modal-subtitle"]}>{reason.length} / {MAX_REASON}</div>
        {errors.reason && <div id="ownership-reason-error" role="alert" className={styles["lead-field-error-text"]}>{errors.reason}</div>}
      </div>
    </CrmDialog>
  );
}
