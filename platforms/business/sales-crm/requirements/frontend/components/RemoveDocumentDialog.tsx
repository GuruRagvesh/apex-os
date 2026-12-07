"use client";

import { useState } from "react";
import { classifyCrmError, type RequirementDocument } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { documentCategoryLabel } from "../lib/requirement-view";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/**
 * Remove a document (`sourcing.work` and the sourcing-lead relationship or scope). A stored file goes through its own route
 * (the server removes the file, then the record); a link goes through the link route, which never touches storage. Asks first,
 * stays busy while it runs, and closes itself if the person loses `sourcing.work` while it is open.
 */
export default function RemoveDocumentDialog({ requirementId, document, onClose, onRemoved }: { requirementId: string; document: RequirementDocument; onClose: () => void; onRemoved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const stored = document.storageKind === "STORED_FILE";

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      if (stored) await salesCrmRequirementsApi.deleteStoredFile(requirementId, document.id);
      else await salesCrmRequirementsApi.deleteDocument(requirementId, document.id);
      onRemoved();
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind === "not-found") { onRemoved(); return; } // already gone: nothing left to remove
      if (classified.kind !== "cancelled") setError(classified.message);
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="requirement-remove-document"
      title={stored ? "Remove file" : "Remove link"}
      subtitle={`${documentCategoryLabel(document.category)} · version ${document.version} · ${document.fileName}`}
      onClose={onClose}
      kind="confirm"
      busy={saving}
      requiredAction="sourcing.work"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-danger"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Removing…" : stored ? "Remove file" : "Remove link"}</button>
        </>
      }
    >
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
      <p>{stored ? "The stored file is deleted and cannot be recovered. Its record is removed from this requirement." : "The link is removed from this requirement. The document it points to is not touched."}</p>
    </CrmDialog>
  );
}
