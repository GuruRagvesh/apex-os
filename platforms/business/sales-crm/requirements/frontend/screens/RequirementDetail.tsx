"use client";

import { BackButton } from "@apex/shared-ui";
import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, NotFoundPanel, ProtectedValue, classifyCrmError, useAuth, type RequirementDocument, type RequirementTrainerMapping } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { formatDate, formatDateTime, formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import RequirementForm from "../components/RequirementForm";
import PoUploadModal from "../components/PoUploadModal";
import RemoveDocumentDialog from "../components/RemoveDocumentDialog";
import TransferDialog from "../components/TransferDialog";
import { RequirementActivityDialog, RequirementDocumentLinkDialog, RequirementNoteDialog, ReviewTrainerDialog, SelectTrainersDialog } from "../components/RequirementDialogs";
import TrainerMatches from "../components/TrainerMatches";
import { saveBlobAsFile } from "../lib/download-file";
import { formatFileSize } from "../lib/file-rules";
import { approvedMappingId, documentCategoryLabel, mappingStatusLabel, mappingTone, personLabel, priorityTone } from "../lib/requirement-view";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

type Dialog = "edit" | "note" | "activity" | "document" | "upload" | "transfer" | { remove: RequirementDocument } | "select" | { review: RequirementTrainerMapping; mode: "approve" | "reject" } | null;

/**
 * One requirement: its facts, the trainers under review, the stored matches, notes, activities and document links.
 * Every button comes from the server's `access` answers for THIS requirement and from the session's actions; the
 * server decides again on every request. Money the server hid is written "Hidden".
 * `embedded` is for hosts that show it over their own page (the Dashboard's drawer): the link back to the sourcing queue is left out.
 */
export default function RequirementDetail({ requirementId, embedded = false }: { requirementId: string; embedded?: boolean }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  // Keyed by person and requirement: an account switch drops the loaded record, every dialog and every draft.
  return <RequirementDetailContent key={`${userId}:${requirementId}`} userId={userId} requirementId={requirementId} embedded={embedded} />;
}

function RequirementDetailContent({ userId, requirementId, embedded }: { userId: string; requirementId: string; embedded: boolean }) {
  const qc = useQueryClient();
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const [requested, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState("");
  const [editNotice, setEditNotice] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState("");
  const queryKey = ["sales-crm", "requirements", "detail", userId, requirementId];

  const query = useQuery({
    queryKey,
    enabled: Boolean(userId),
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmRequirementsApi.get(requirementId, signal),
  });
  const requirement = query.data;
  const access = requirement?.access;
  const hasAction = (action: string) => actions.includes(action);
  const canEdit = Boolean(access?.canEdit) && hasAction("requirements.manage");
  const canContribute = Boolean(access?.canContribute) && (hasAction("requirements.manage") || hasAction("sourcing.work"));
  const canSource = Boolean(access?.canSource) && hasAction("sourcing.work");

  // Losing the function a dialog needs (mid-session revocation) closes it: it is derived, so a dialog is never shown without the right.
  const allowed = requested === null ? true : requested === "edit" ? canEdit : requested === "note" || requested === "activity" ? canContribute : canSource;
  const dialog: Dialog = allowed ? requested : null;

  const download = async (document: { id: string; fileName: string }) => {
    if (downloading) return;
    setDownloading(document.id);
    setDownloadError("");
    try {
      saveBlobAsFile(await salesCrmRequirementsApi.downloadDocument(requirementId, document.id), document.fileName);
    } catch (failure) {
      const classified = classifyCrmError(failure);
      if (classified.kind !== "cancelled") setDownloadError(classified.kind === "not-found" ? "This file is no longer available." : classified.message);
    } finally {
      setDownloading(null);
    }
  };

  const refresh = () => qc.invalidateQueries({ queryKey: ["sales-crm", "requirements"] });
  const afterChange = (message: string) => { setDialog(null); setEditNotice(""); setNotice(message); void refresh(); };
  const reload = async () => { await qc.invalidateQueries({ queryKey }); };

  if (query.isPending) return <div className={styles["req-page"]}><LoadingSkeleton rows={8} label="Loading requirement" /></div>;
  if (query.isError) {
    const failure = classifyCrmError(query.error);
    return (
      <div className={styles["req-page"]}>
        {failure.kind === "not-found" ? <NotFoundPanel title="Requirement not found" message="It may have been removed, or it may not be part of your access." />
          : failure.kind === "forbidden" ? <ForbiddenPanel message={failure.message} />
          : <ErrorPanel title="The requirement could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />}
      </div>
    );
  }
  if (!requirement) return null;

  // Offered while the requirement is still in sourcing; the server decides readiness and answers what is missing.
  const canTransfer = canSource && !requirement.transferredAt && requirement.origin !== "DIRECT_PIPELINE";
  const mappedIds = requirement.trainers.map((mapping) => mapping.trainerId ?? mapping.trainer.id);
  const currentApproved = approvedMappingId(requirement);
  const trainingDates = requirement.trainingStartDate || requirement.trainingEndDate
    ? `${requirement.trainingStartDate ? formatDate(requirement.trainingStartDate) : "Not scheduled"} to ${requirement.trainingEndDate ? formatDate(requirement.trainingEndDate) : "Not scheduled"}`
    : "Not scheduled";

  return (
    <div className={styles["req-page"]}>
      <div className={styles["req-header"]}>
        <div>
          {!embedded && <BackButton to="sourcing queue" href="/sales-crm/requirements-sourcing" />}
          <h1 className={styles["req-title"]}>{requirement.title}</h1>
          <p className={styles["req-subtitle"]}>{requirement.code ?? "No code"} · {requirement.client?.companyName ?? "No client"} · {requirement.status}</p>
        </div>
        <div className={styles["req-toolbar-actions"]}>
          {canEdit && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog("edit")}>Edit</button>}
          {canTransfer && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("transfer")}>Transfer to fulfilment</button>}
          {canContribute && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog("note")}>Add note</button>}
          {canContribute && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog("activity")}>Log activity</button>}
        </div>
      </div>
      {notice && <div role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]}`}>{notice}</div>}

      <section className={styles["req-panel"]} aria-label="Requirement details">
        <header className={styles["req-panel-head"]}><h2>Details</h2><span className={`${styles["req-chip"]} ${styles[`req-chip-${priorityTone(requirement.priority)}`]}`}>{requirement.priority} priority</span></header>
        <div className={styles["req-panel-body"]}>
          {requirement.details && <p>{requirement.details}</p>}
          <dl className={styles["req-form-grid"]}>
            <div><dt className={styles["req-muted"]}>Owner</dt><dd>{personLabel(requirement.owner)}</dd></div>
            <div><dt className={styles["req-muted"]}>Sourcing lead</dt><dd>{personLabel(requirement.sourcingLead)}</dd></div>
            <div><dt className={styles["req-muted"]}>Contact</dt><dd>{requirement.poc ? `${requirement.poc.firstName} ${requirement.poc.lastName}`.trim() : "Not recorded"}</dd></div>
            <div><dt className={styles["req-muted"]}>Technologies</dt><dd>{requirement.technologies.length ? requirement.technologies.join(", ") : "Not recorded"}</dd></div>
            <div><dt className={styles["req-muted"]}>Training dates</dt><dd>{trainingDates}</dd></div>
            <div><dt className={styles["req-muted"]}>Location</dt><dd>{requirement.location ?? "Not recorded"}</dd></div>
            <div><dt className={styles["req-muted"]}>Requirement budget</dt><dd>{requirement.requirementBudget === null ? <ProtectedValue className={styles["req-hidden"]} /> : formatMoney(requirement.requirementBudget)}</dd></div>
            <div><dt className={styles["req-muted"]}>Trainer budget</dt><dd>{requirement.trainerBudget === null ? <ProtectedValue className={styles["req-hidden"]} /> : formatMoney(requirement.trainerBudget)}</dd></div>
          </dl>
          {requirement.lead && <p className={styles["req-muted"]}>From lead: <Link className={styles["req-link"]} href={`/sales-crm/leads?leadId=${encodeURIComponent(requirement.lead.id)}`}>{requirement.lead.company ?? requirement.lead.id}</Link></p>}
        </div>
      </section>

      <section className={styles["req-panel"]} aria-label="Trainers">
        <header className={styles["req-panel-head"]}>
          <h2>Trainers</h2>
          {canSource && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog("select")}>Select trainers</button>}
        </header>
        <div className={styles["req-panel-body"]}>
          {requirement.trainers.length === 0 && <div className={styles["req-empty"]}>No trainers have been selected yet.</div>}
          <ul className={styles["req-list"]} aria-label="Selected trainers">
            {requirement.trainers.map((mapping) => (
              <li key={mapping.id} className={styles["req-match-row"]}>
                <div>
                  <strong>{`${mapping.trainer.firstName} ${mapping.trainer.lastName}`.trim()}</strong>
                  <div className={styles["req-muted"]}>
                    Rate: {mapping.approvedRate ?? mapping.proposedRate ? formatMoney(mapping.approvedRate ?? mapping.proposedRate) : <ProtectedValue className={styles["req-hidden"]} />}
                    {mapping.rejectionReason ? ` · ${mapping.rejectionReason}` : ""}
                  </div>
                </div>
                <span className={`${styles["req-chip"]} ${styles[`req-chip-${mappingTone(mapping.status)}`]}`}>{mappingStatusLabel(mapping.status)}</span>
                {canSource && mapping.status !== "APPROVED" && mapping.status !== "REJECTED" && (
                  <div className={styles["req-toolbar-actions"]}>
                    <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setDialog({ review: mapping, mode: "approve" })}>Approve</button>
                    <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog({ review: mapping, mode: "reject" })}>Reject</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {canSource && <TrainerMatches requirementId={requirement.id} userId={userId} mappedIds={mappedIds} onChanged={() => void refresh()} />}
        </div>
      </section>

      <section className={styles["req-panel"]} aria-label="Documents">
        <header className={styles["req-panel-head"]}>
          <h2>Documents</h2>
          {canSource && (
            <div className={styles["req-toolbar-actions"]}>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog("upload")}>Upload file</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog("document")}>Add link</button>
            </div>
          )}
        </header>
        <div className={styles["req-panel-body"]}>
          {downloadError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{downloadError}</div>}
          {requirement.documents.length === 0 && <div className={styles["req-empty"]}>No documents yet.</div>}
          <ul className={styles["req-list"]}>
            {requirement.documents.map((document) => (
              <li key={document.id} className={styles["req-match-row"]}>
                <span>{documentCategoryLabel(document.category)} · version {document.version} · {document.fileName}{document.storageKind === "STORED_FILE" && document.sizeBytes > 0 ? ` · ${formatFileSize(document.sizeBytes)}` : ""}</span>
                {document.storageKind === "EXTERNAL_LINK" && document.url && <a className={styles["req-doc-link"]} href={document.url} target="_blank" rel="noopener noreferrer">Open link</a>}
                {document.storageKind === "STORED_FILE" && document.canDownload && (
                  <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void download(document)} disabled={downloading !== null} aria-label={`Download ${document.fileName}`}>{downloading === document.id ? "Downloading…" : "Download"}</button>
                )}
                {document.storageKind === "STORED_FILE" && !document.canDownload && <span className={styles["req-hidden"]}>Restricted</span>}
                {canSource && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDialog({ remove: document })} aria-label={`Remove ${document.fileName}`}>Remove</button>}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={styles["req-panel"]} aria-label="Notes and activity">
        <header className={styles["req-panel-head"]}><h2>Notes and activity</h2></header>
        <div className={styles["req-panel-body"]}>
          {requirement.notes.length === 0 && requirement.activities.length === 0 && <div className={styles["req-empty"]}>Nothing has been recorded yet.</div>}
          <ul className={styles["req-list"]} aria-label="Notes">
            {requirement.notes.map((note) => <li key={note.id} className={styles["req-item"]}><div>{note.body}</div><div className={styles["req-muted"]}>{personLabel(note.createdBy, "Someone")} · {formatDateTime(note.createdAt)}</div></li>)}
          </ul>
          <ul className={styles["req-list"]} aria-label="Activity">
            {requirement.activities.map((activity) => <li key={activity.id} className={styles["req-item"]}><div><strong>{activity.activityType.replace(/_/g, " ")}</strong> {activity.comment}</div><div className={styles["req-muted"]}>{personLabel(activity.createdBy, "System")} · {formatDateTime(activity.occurredAt)}</div></li>)}
          </ul>
        </div>
      </section>

      {dialog === "edit" && (
        <RequirementForm
          key={requirement.updatedAt}
          mode="edit"
          requirement={requirement}
          notice={editNotice}
          onClose={() => { setDialog(null); setEditNotice(""); }}
          onSaved={() => afterChange("Requirement updated.")}
          onStale={(message) => { setEditNotice(`${message} The form below shows the latest saved version.`); void reload(); }}
        />
      )}
      {dialog === "note" && <RequirementNoteDialog requirementId={requirement.id} onClose={() => setDialog(null)} onSaved={() => afterChange("Note added.")} />}
      {dialog === "activity" && <RequirementActivityDialog requirementId={requirement.id} onClose={() => setDialog(null)} onSaved={() => afterChange("Activity logged.")} />}
      {dialog === "transfer" && <TransferDialog requirementId={requirement.id} onClose={() => setDialog(null)} onTransferred={() => afterChange("Requirement transferred to fulfilment.")} />}
      {dialog !== null && typeof dialog === "object" && "remove" in dialog && <RemoveDocumentDialog requirementId={requirement.id} document={dialog.remove} onClose={() => setDialog(null)} onRemoved={() => afterChange("Document removed.")} />}
      {dialog === "upload" && <PoUploadModal requirementId={requirement.id} onClose={() => setDialog(null)} onSaved={() => afterChange("File uploaded.")} />}
      {dialog === "document" && <RequirementDocumentLinkDialog requirementId={requirement.id} onClose={() => setDialog(null)} onSaved={() => afterChange("Document link added.")} />}
      {dialog === "select" && <SelectTrainersDialog requirementId={requirement.id} alreadyMapped={mappedIds} onClose={() => setDialog(null)} onSaved={(result) => afterChange(`${result.count} trainer${result.count === 1 ? "" : "s"} added.`)} />}
      {dialog !== null && typeof dialog === "object" && "review" in dialog && (
        <ReviewTrainerDialog
          requirementId={requirement.id}
          mapping={dialog.review}
          mode={dialog.mode}
          expectedApprovedMappingId={currentApproved}
          canSeeRate={dialog.review.proposedRate !== null || dialog.review.approvedRate !== null}
          onClose={() => setDialog(null)}
          onSaved={() => afterChange(dialog.mode === "approve" ? "Trainer approved." : "Trainer rejected.")}
        />
      )}
    </div>
  );
}
