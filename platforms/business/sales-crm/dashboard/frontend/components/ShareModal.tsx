"use client";

import { useState } from "react";
import { Users, User, LayoutGrid } from "lucide-react";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import styles from "@apex/sales-crm-shared/styles/dashboard.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface ShareModalProps {
  onClose: () => void;
  onShare: (action: { targetType: "Individual" | "Team" | "Group"; targetName: string }) => void | Promise<void>;
}

/**
 * Share packages the Dashboard exactly as the server returned it to this person (hidden amounts stay hidden). Nothing
 * here widens what they can see, so any person with workspace access may share what they already see.
 */
export default function ShareModal({ onClose, onShare }: ShareModalProps) {
  const [targetType, setTargetType] = useState<"Individual" | "Team" | "Group">("Team");
  const [targetName, setTargetName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);

  const handleShare = async () => {
    if (isSharing || !targetName.trim()) return;
    setError(null);
    setIsSharing(true);
    try {
      await onShare({ targetType, targetName: targetName.trim() });
      onClose();
    } catch {
      setError("Share failed. Please try again.");
      setIsSharing(false);
    }
  };

  return (
    <CrmDialog
      id="dashboard-share"
      title="Share Report"
      onClose={onClose}
      busy={isSharing}
      requiredAction="crm.workspace.open"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={isSharing}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void handleShare()} disabled={!targetName.trim() || isSharing}>{isSharing ? "Sharing..." : "Share Report"}</button>
        </>
      }
    >
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
      <fieldset className={ui["ui-form-group"]} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className={ui["ui-label"]}>Share with</legend>
        <div className={`${styles["analytics-flex-gap-md"]} ${styles["analytics-mt-sm"]}`}>
          <label className={styles["analytics-radio-label"]}><input type="radio" name="share-target" checked={targetType === "Individual"} onChange={() => setTargetType("Individual")} /><User size={16} aria-hidden="true" /> Individual</label>
          <label className={styles["analytics-radio-label"]}><input type="radio" name="share-target" checked={targetType === "Team"} onChange={() => setTargetType("Team")} /><Users size={16} aria-hidden="true" /> Team</label>
          <label className={styles["analytics-radio-label"]}><input type="radio" name="share-target" checked={targetType === "Group"} onChange={() => setTargetType("Group")} /><LayoutGrid size={16} aria-hidden="true" /> Group</label>
        </div>
      </fieldset>
      <div className={`${ui["ui-form-group"]} ${styles["analytics-mt-md"]}`}>
        <label className={ui["ui-label"]} htmlFor="share-target-name">Name / Email</label>
        <input id="share-target-name" data-autofocus className={ui["ui-input"]} placeholder={`Enter ${targetType.toLowerCase()} name...`} value={targetName} maxLength={200} onChange={(e) => setTargetName(e.target.value)} />
      </div>
    </CrmDialog>
  );
}
