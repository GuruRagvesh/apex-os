"use client";

import { Select } from "@apex/shared-ui";
import { useRef, useState, type ChangeEvent } from "react";
import { classifyCrmError, type RequirementDocument, type RequirementDocumentCategory } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { newRequestKey } from "@apex/sales-crm-shared/lib/crm-format";
import RequirementField from "./RequirementField";
import { DOCUMENT_CATEGORIES } from "../lib/requirement-view";
import { FILE_ACCEPT, FILE_RULE_TEXT, fileProblem, formatFileSize } from "../lib/file-rules";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface PoUploadModalProps {
  requirementId: string;
  onClose: () => void;
  onSaved: (document: RequirementDocument) => void;
}

/**
 * Upload a purchase order or other requirement file (`sourcing.work`). The browser checks type and size first and shows
 * progress; the server checks again and decides. One request key belongs to one chosen file and category, so a retry after
 * a failure is the same upload and can never create a second document. The dialog stays busy (Escape and Close ignored)
 * until the request ends, and closes by itself if the person loses `sourcing.work` while it is open.
 */
export default function PoUploadModal({ requirementId, onClose, onSaved }: PoUploadModalProps) {
  const [category, setCategory] = useState<RequirementDocumentCategory>("CLIENT_PO");
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState("");
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const requestKey = useRef(newRequestKey());

  const rekey = () => { requestKey.current = newRequestKey(); };
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    setFile(picked);
    setProblem(picked ? fileProblem(picked) ?? "" : "");
    setServerError("");
    setProgress(null);
    rekey();
  };

  const submit = async () => {
    if (saving) return;
    const found = fileProblem(file);
    setProblem(found ?? "");
    if (found || !file) return;
    setSaving(true);
    setServerError("");
    setProgress(0);
    try {
      onSaved(await salesCrmRequirementsApi.uploadDocument(requirementId, { category, file, uploadRequestId: requestKey.current }, { onProgress: setProgress }));
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setServerError(classified.message);
      setSaving(false);
      setProgress(null);
    }
  };

  const retrying = Boolean(serverError);
  return (
    <CrmDialog
      id="requirement-upload"
      title="Upload a file"
      subtitle={FILE_RULE_TEXT}
      onClose={onClose}
      busy={saving}
      requiredAction="sourcing.work"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving}>{saving ? "Uploading…" : retrying ? "Try again" : "Upload"}</button>
        </>
      }
    >
      {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}
      <RequirementField id="requirement-upload-category" label="Category" required>
        {(field) => (
          <Select id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} data-autofocus className="w-full" triggerClassName={ui["ui-select"]} value={category} onChange={(e) => { setCategory(e.target.value as RequirementDocumentCategory); rekey(); }} disabled={saving}>
            {DOCUMENT_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </Select>
        )}
      </RequirementField>
      <RequirementField id="requirement-upload-file" label="File" required error={problem} hint={file && !problem ? `${file.name} · ${formatFileSize(file.size)}` : FILE_RULE_TEXT}>
        {(field) => <input {...field} type="file" accept={FILE_ACCEPT} onChange={choose} disabled={saving} />}
      </RequirementField>
      {progress !== null && (
        <div className={styles["req-progress"]}>
          <progress value={progress} max={100} aria-label="Upload progress" />
          <span aria-live="polite">{saving ? `Uploading… ${progress}%` : ""}</span>
        </div>
      )}
    </CrmDialog>
  );
}
