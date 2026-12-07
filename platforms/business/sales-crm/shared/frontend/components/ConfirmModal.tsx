"use client";

// SalesCRM — Reusable confirmation modal for destructive actions.
// WP-20 S7: rendered through CrmDialog, so it has the same dialog semantics as every other Sales CRM dialog: role="dialog" with
// aria-modal and a labelled title, focus moves in on open, Tab stays inside, Escape cancels, and focus returns to the control
// that opened it. Its buttons get the shared 44px footer sizing below 1024px.

import { useId, useState } from "react";
import CrmDialog from "./CrmDialog";
import styles from "../styles/confirm-modal.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface ConfirmModalProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "default";
  requireType?: string; // If set, user must type this string to confirm
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  requireType,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const [typed, setTyped] = useState("");
  const id = `confirm-${useId().replace(/:/g, "")}`;

  const canConfirm = requireType ? typed === requireType : true;

  const variantClass = variant === "danger" ? ui["ui-btn-danger"] : variant === "warning" ? ui["ui-btn-danger"] : ui["ui-btn-primary"];

  return (
    <CrmDialog
      id={id}
      title={title}
      onClose={onCancel}
      kind="confirm"
      className={styles["settings-confirm-modal"]}
      footer={
        <>
          {/* The safe choice takes focus first (a typed-confirmation field, when there is one, comes earlier and wins). */}
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onCancel} data-autofocus>
            {cancelLabel}
          </button>
          <button type="button" className={`${ui["ui-btn"]} ${variantClass}`} onClick={onConfirm} disabled={!canConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className={styles["settings-confirm-message"]}>{message}</p>

      {requireType && (
        <div className={styles["settings-confirm-type-section"]}>
          <p className={styles["settings-confirm-type-label"]}>
            Type <strong>{requireType}</strong> to confirm:
          </p>
          <input type="text" className={ui["ui-input"]} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={requireType} aria-label={`Type ${requireType} to confirm`} data-autofocus />
        </div>
      )}
    </CrmDialog>
  );
}
