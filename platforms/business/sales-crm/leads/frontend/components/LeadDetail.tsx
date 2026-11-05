"use client";

import { useState } from "react";
import { Lead, Role } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import LeadInfoPanel from "./LeadInfoPanel";
import LeadTabs from "./LeadTabs";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface LeadDetailProps {
  lead: Lead;
  onBack: () => void;
  /** "Something changed, reload this lead." */
  onUpdate: (updatedLead: Lead) => void;
  /** Archives the lead (soft delete on the server). */
  onDelete?: (leadId: string) => void | Promise<void>;
  assignableUsers?: { id: string; name: string; role?: Role }[];
  /** Why the last archive attempt failed, if it did. */
  deleteError?: string;
}

export default function LeadDetail({ lead, onBack, onUpdate, onDelete, assignableUsers, deleteError }: LeadDetailProps) {
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  // Archiving is an admin-only action on the server (leads.delete); the button is a convenience.
  const canArchive = actions.includes("leads.delete") && Boolean(onDelete);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  return (
    <div className={`${styles["lead-detail-layout"]} ${styles["lead-relative"]}`}>
      {canArchive && (
        <div className={styles["lead-absolute-top-right"]}>
          <button className={`${ui["ui-btn"]} ui-btn-outline ${styles["lead-text-error"]} ${styles["lead-border-error"]}`} onClick={() => setShowDeleteConfirm(true)}>
            Archive Lead
          </button>
        </div>
      )}

      {deleteError && <div role="alert" className={styles["lead-field-error-text"]}>{deleteError}</div>}

      {showDeleteConfirm && (
        <div className="lead-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="archive-lead-title">
          <div className="lead-modal-content">
            <h3 id="archive-lead-title" className="lead-text-lg lead-font-medium">Archive this lead?</h3>
            <p className="ui-text-muted ui-mb-4">The lead will disappear from every list. This cannot be undone from here.</p>
            <div className={`${styles["lead-flex"]} ${styles["lead-gap-4"]} ${styles["lead-justify-end"]}`}>
              <button className={`${ui["ui-btn"]} ui-btn-outline`} onClick={() => setShowDeleteConfirm(false)}>Cancel</button>
              <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["lead-bg-error"]}`} onClick={async () => {
                await onDelete?.(lead.id);
                setShowDeleteConfirm(false);
              }}>Archive</button>
            </div>
          </div>
        </div>
      )}
      <LeadInfoPanel lead={lead} onUpdate={onUpdate} assignableUsers={assignableUsers} />
      <LeadTabs lead={lead} onUpdate={onUpdate} onBack={onBack} />
    </div>
  );
}
