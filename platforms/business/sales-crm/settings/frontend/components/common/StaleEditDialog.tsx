"use client";

import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface StaleEditDialogProps {
  id: string;
  what: string;
  requiredAction: string;
  onReload: () => void;
  onKeepEditing: () => void;
}

/**
 * Shown on 409 SALES_CRM_SETTINGS_STALE: someone else saved first. Nothing was overwritten. The person either reloads
 * (losing their unsaved edits) or keeps editing to copy what they need before reloading.
 */
export default function StaleEditDialog({ id, what, requiredAction, onReload, onKeepEditing }: StaleEditDialogProps) {
  return (
    <CrmDialog
      id={id}
      title={`${what} changed`}
      kind="confirm"
      onClose={onKeepEditing}
      requiredAction={requiredAction}
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onKeepEditing}>Keep my edits open</button>
          <button type="button" data-autofocus className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={onReload}>Reload latest</button>
        </>
      }
    >
      <p>Someone else saved a newer version after you opened it, so your change was not saved and nothing was overwritten.</p>
      <p>Reload to see the latest version, then make your change again.</p>
    </CrmDialog>
  );
}
