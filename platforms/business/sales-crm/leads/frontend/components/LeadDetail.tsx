"use client";

import { useState } from "react";
import { Lead, Role } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import LeadInfoPanel from "./LeadInfoPanel";
import ArchiveLeadDialog from "./ArchiveLeadDialog";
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
  const canArchive = actions.includes("leads.delete") && Boolean(lead.access?.canEdit) && Boolean(onDelete);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  return (
    <div className={`${styles["lead-detail-layout"]} ${styles["lead-relative"]}`}>
      {showDeleteConfirm && (
        <ArchiveLeadDialog
          company={lead.company}
          onCancel={() => setShowDeleteConfirm(false)}
          onConfirm={async () => {
            await onDelete?.(lead.id);
            setShowDeleteConfirm(false);
          }}
        />
      )}
      <LeadInfoPanel
        lead={lead}
        onUpdate={onUpdate}
        assignableUsers={assignableUsers}
        archiveControl={(canArchive || deleteError) ? (
          <div className={styles["lead-archive-control"]}>
            {deleteError && <div role="alert" className={styles["lead-field-error-text"]}>{deleteError}</div>}
            {canArchive && (
              <button className={`${ui["ui-btn"]} ui-btn-outline ${styles["lead-text-error"]} ${styles["lead-border-error"]}`} onClick={() => setShowDeleteConfirm(true)}>
                Archive Lead
              </button>
            )}
          </div>
        ) : undefined}
      />
      <LeadTabs lead={lead} onUpdate={onUpdate} onBack={onBack} />
    </div>
  );
}
