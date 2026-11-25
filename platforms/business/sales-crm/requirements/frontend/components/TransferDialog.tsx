"use client";

import { useRef, useState } from "react";
import { classifyCrmError, type RequirementDetail } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { newRequestKey } from "@apex/sales-crm-shared/lib/crm-format";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const MISSING_LABELS: Record<string, string> = {
  CLIENT: "A client",
  CLIENT_CONTACT: "A client contact",
  APPROVED_TRAINER: "An approved trainer",
  CLIENT_PO: "A client purchase order",
  TRAINER_PO: "A trainer purchase order",
};

/** The server's ordered readiness list from a 409 not-ready response (never worked out in the browser). */
function missingOf(failure: unknown): string[] {
  const missing = (failure as { missing?: unknown } | null)?.missing;
  return Array.isArray(missing) ? missing.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Move a requirement into fulfilment (`sourcing.work` and the sourcing-lead relationship or scope). The server decides whether it
 * is ready and answers with what is missing; the dialog only shows that list. One transfer key belongs to one opened dialog, so a
 * retry or a double click is one transfer, and the button is disabled while the request runs. Closes itself if the person
 * loses `sourcing.work` while it is open.
 */
export default function TransferDialog({ requirementId, onClose, onTransferred }: { requirementId: string; onClose: () => void; onTransferred: (requirement: RequirementDetail) => void }) {
  const key = useRef(`transfer-${newRequestKey()}`);
  const [saving, setSaving] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState("");

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    setMissing([]);
    try {
      onTransferred(await salesCrmRequirementsApi.transfer(requirementId, key.current));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") {
        const list = classified.code === "SALES_CRM_TRANSFER_NOT_READY" ? missingOf(failure) : [];
        setMissing(list);
        setError(list.length ? "This requirement is not ready to transfer yet." : classified.message);
      }
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="requirement-transfer"
      title="Transfer to fulfilment"
      subtitle="Moves the requirement from sourcing to fulfilled requirements"
      onClose={onClose}
      busy={saving}
      requiredAction="sourcing.work"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Transferring…" : missing.length || error ? "Check again" : "Transfer"}</button>
        </>
      }
    >
      <p>A transfer needs a client and contact, an approved trainer, and a client and a trainer purchase order. The server checks this when you transfer.</p>
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
      {missing.length > 0 && (
        <div>
          <strong>Still missing</strong>
          <ul aria-label="Still missing" className={styles["req-list"]}>
            {missing.map((item) => <li key={item}>{MISSING_LABELS[item] ?? item}</li>)}
          </ul>
        </div>
      )}
    </CrmDialog>
  );
}
