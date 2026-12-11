"use client";

import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle, AlertCircle, CalendarClock, Pencil, Trash2 } from "lucide-react";
import { Lead, FollowUp, classifyCrmError, useAuth, ErrorPanel, ForbiddenPanel, LoadingSkeleton, NotFoundPanel } from "@apex/sales-crm-shared";
import { salesCrmFollowupsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { mapBackendFollowUp } from "../api/lead-adapter";
import { getLocalTodayISO, isFutureDateTime, isTodayOrFutureDate, minTimeForDate } from "../../shared/types/date-utils";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import FollowupCompleteDialog from "./FollowupCompleteDialog";
import FollowupEditDialog from "./FollowupEditDialog";
import { VoiceNotePlayer, VoiceNoteRecorder, voiceNoteFile, type VoiceRecording } from "./VoiceNote";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const formatGroupDate = (dateString: string) => {
  if (!dateString) return "No Date";
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return dateString;

  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const formatted = d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  if (d.toDateString() === today.toDateString()) return "Today, " + formatted;
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday, " + formatted;
  if (d.toDateString() === tomorrow.toDateString()) return "Tomorrow, " + formatted;
  return formatted;
};

function AddFollowupDialog({ lead, onClose, onSaved }: { lead: Lead; onClose: () => void; onSaved: () => void }) {
  // One request id per opened form: a retry of the same save is one follow-up on the server.
  const [creationRequestId] = useState(() => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `fu-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`));
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [type, setType] = useState("Email");
  const [nextAction, setNextAction] = useState("");
  const [comment, setComment] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState<VoiceRecording | null>(null);
  // Set once the follow-up exists; a failed voice upload is then retried alone and never creates a second follow-up.
  const [createdId, setCreatedId] = useState<string | null>(null);

  const save = async () => {
    if (saving) return;
    const found: Record<string, string> = {};
    if (!date) found.date = "Date is required";
    else if (!isTodayOrFutureDate(date)) found.date = "Date cannot be in the past";
    if (!time) found.time = "Time is required";
    else if (!found.date && !isFutureDateTime(date, time)) found.time = "Pick a time later than now";
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      let id = createdId;
      if (!id) {
        const created: any = await salesCrmFollowupsApi.create(lead.id, {
          type,
          nextAction: nextAction.trim() || undefined,
          note: comment.trim() || undefined,
          followupDate: date,
          followupTime: time,
          creationRequestId,
        });
        id = created.id as string;
        setCreatedId(id);
      }
      if (voiceRecording) {
        try {
          await salesCrmFollowupsApi.uploadVoiceNote(lead.id, id, voiceNoteFile(voiceRecording), voiceRecording.durationSeconds);
        } catch (err) {
          const failure = classifyCrmError(err);
          if (failure.kind !== "cancelled") setErrors({ form: `The follow-up was saved, but its voice note was not uploaded. ${failure.message} Retry the upload, or continue without the voice note.` });
          setSaving(false);
          return;
        }
      }
      onSaved();
    } catch (err) {
      const failure = classifyCrmError(err);
      if (failure.kind !== "cancelled") setErrors({ form: failure.message });
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      id="followup-add"
      title="Add Follow-up"
      onClose={createdId ? onSaved : onClose}
      busy={saving}
      requiredAction="followups.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={createdId ? onSaved : onClose} disabled={saving}>{createdId ? "Continue without voice note" : "Cancel"}</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void save()} disabled={saving}>{saving ? (voiceRecording ? "Saving and uploading…" : "Saving…") : createdId ? "Retry voice upload" : "Save Follow-up"}</button>
        </>
      }
    >
      {errors.form && <div role="alert" className={`${ui["ui-alert"]} ${ui["ui-alert-danger"]} ${styles["lead-dialog-alert"]}`}>{errors.form}</div>}
      <div className={ui["ui-form-grid"]} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
        <div className={ui["ui-form-group"]} style={{ marginBottom: 0 }}>
          <label className={ui["ui-label"]} htmlFor="followup-date">Follow-up date *</label>
          <input id="followup-date" data-autofocus type="date" className={`${ui["ui-input"]} ${errors.date ? styles["lead-field-error-input"] : ""}`} min={getLocalTodayISO()} value={date} aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? "followup-date-error" : undefined} onChange={(e) => { setDate(e.target.value); setErrors((p) => ({ ...p, date: "" })); }} disabled={saving} />
          {errors.date && <div id="followup-date-error" role="alert" className={styles["lead-field-error-text"]}>{errors.date}</div>}
        </div>
        <div className={ui["ui-form-group"]} style={{ marginBottom: 0 }}>
          <label className={ui["ui-label"]} htmlFor="followup-time">Follow-up time *</label>
          <input id="followup-time" type="time" min={minTimeForDate(date)} className={`${ui["ui-input"]} ${errors.time ? styles["lead-field-error-input"] : ""}`} value={time} aria-invalid={Boolean(errors.time)} aria-describedby={errors.time ? "followup-time-error" : undefined} onChange={(e) => { setTime(e.target.value); setErrors((p) => ({ ...p, time: "" })); }} disabled={saving} />
          {errors.time && <div id="followup-time-error" role="alert" className={styles["lead-field-error-text"]}>{errors.time}</div>}
        </div>
        <div className={ui["ui-form-group"]} style={{ marginBottom: 0 }}>
          <label className={ui["ui-label"]} htmlFor="followup-type">Follow-up type</label>
          <Select id="followup-type" className="w-full" triggerClassName={ui["ui-select"]} value={type} onChange={(e) => setType(e.target.value)} disabled={saving}>
            <option value="Email">Email</option>
            <option value="Call">Call</option>
            <option value="Meeting">Meeting</option>
          </Select>
        </div>
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="followup-next-action">Next action</label>
        <input id="followup-next-action" type="text" maxLength={500} className={ui["ui-input"]} placeholder="Next Action" value={nextAction} onChange={(e) => setNextAction(e.target.value)} disabled={saving} />
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor="followup-comment">Comment</label>
        <input id="followup-comment" type="text" maxLength={5000} className={ui["ui-input"]} placeholder="Comment" value={comment} onChange={(e) => setComment(e.target.value)} disabled={saving} />
      </div>
      <VoiceNoteRecorder disabled={saving} onChange={setVoiceRecording} />
    </CrmDialog>
  );
}

export default function FollowupTab({ lead, onUpdate }: { lead: Lead; onUpdate: (l: Lead) => void }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const qc = useQueryClient();

  // What the person may do comes from the session's entitlement and the lead's server-derived access; the server decides again.
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const canWrite = Boolean(lead.access?.canEdit);
  // Shared-lead operation: the server's narrow per-lead capability permits add/complete only.
  // Edit, reschedule and delete remain separately gated below.
  const canAdd = Boolean(lead.access?.canManageFollowups);
  const canComplete = canAdd;
  const canCorrect = canWrite && actions.includes("leads.sensitive.edit"); // edit, reschedule, delete: administrators on the server
  // Voice notes are deliberately outside the shared-lead slice. Preserve the existing
  // owner/manager/admin boundary instead of deriving this from canManageFollowups.
  const canManageVoiceNotes = canWrite && actions.includes("followups.manage");

  const [adding, setAdding] = useState(false);
  const [completing, setCompleting] = useState<FollowUp | null>(null);
  const [editing, setEditing] = useState<FollowUp | null>(null);
  const [deleting, setDeleting] = useState<FollowUp | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [notice, setNotice] = useState("");

  // A different account starts with no open dialog and no draft.
  const [seenUserId, setSeenUserId] = useState(userId);
  if (seenUserId !== userId) {
    setSeenUserId(userId);
    setAdding(false); setCompleting(null); setEditing(null); setDeleting(null); setDeleteError(""); setNotice("");
  }

  const sharedOnly = Boolean(lead.access?.isSharedOnly);
  const followupsKey = ["sales-crm", "followups", userId, lead.id] as const;
  const query = useQuery({
    queryKey: followupsKey,
    // A lead visible only through the shared directory has no follow-up route for this viewer; its (redacted) follow-ups arrive with the lead.
    enabled: Boolean(userId) && !sharedOnly,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => (await salesCrmFollowupsApi.list(lead.id, signal)).map(mapBackendFollowUp),
  });

  // The server holds the follow-ups and the lead's next follow-up: reload both after every change.
  const changed = (message: string) => {
    setNotice(message);
    void qc.invalidateQueries({ queryKey: followupsKey });
    // Today's Action Board reads the same follow-ups: its counts, preview and View all refetch too.
    void qc.invalidateQueries({ queryKey: ["sales-crm", "dashboard", userId] });
    onUpdate(lead);
  };

  const followups = sharedOnly ? lead.followups ?? [] : query.data ?? [];
  const failure = query.error ? classifyCrmError(query.error) : null;

  const sorted = [...followups].sort((a, b) => {
    const timeA = a.dueAt ? new Date(a.dueAt).getTime() : new Date(`${a.followupDate}T${a.followupTime || "00:00"}`).getTime();
    const timeB = b.dueAt ? new Date(b.dueAt).getTime() : new Date(`${b.followupDate}T${b.followupTime || "00:00"}`).getTime();
    return isNaN(timeA) || isNaN(timeB) ? 0 : timeB - timeA;
  });
  const grouped = sorted.reduce((acc, f) => {
    const key = formatGroupDate(f.followupDate);
    const group = acc.find((g) => g.date === key);
    if (group) group.items.push(f);
    else acc.push({ date: key, items: [f] });
    return acc;
  }, [] as { date: string; items: FollowUp[] }[]);

  const statusIcon = (status: string) => (status === "Completed" ? <CheckCircle size={14} aria-hidden="true" /> : status === "Overdue" ? <AlertCircle size={14} aria-hidden="true" /> : <CalendarClock size={14} aria-hidden="true" />);
  const statusClass = (status: string) => (status === "Completed" ? "success" : status === "Overdue" ? "danger" : "active");
  const summaryOf = (f: FollowUp) => `${f.followupType} on ${f.followupDate}${f.followupTime ? ` at ${f.followupTime}` : ""}${f.nextAction ? `: ${f.nextAction}` : ""}`;

  const confirmDelete = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await salesCrmFollowupsApi.remove(lead.id, deleting.id);
      setDeleting(null);
      changed("Follow-up deleted.");
    } catch (err) {
      const e = classifyCrmError(err);
      if (e.kind !== "cancelled") setDeleteError(e.message);
      if (e.kind === "conflict" || e.kind === "not-found") void qc.invalidateQueries({ queryKey: followupsKey });
    } finally {
      setDeleteBusy(false);
    }
  };

  const renderList = () => {
    if (query.isLoading) return <LoadingSkeleton rows={3} label="Loading follow-ups" />;
    if (failure && failure.kind !== "cancelled") {
      if (failure.kind === "forbidden") return <ForbiddenPanel title="You can't see this lead's follow-ups" message={failure.message} />;
      if (failure.kind === "not-found") return <NotFoundPanel title="Follow-ups not found" />;
      return <ErrorPanel title="Follow-ups could not be loaded" message={failure.message} onRetry={() => void query.refetch()} />;
    }
    if (sorted.length === 0) return <div className={ui["ui-empty-state"]}>No follow-ups scheduled.</div>;
    return (
      <div className={styles["lead-timeline"]}>
        {grouped.map((group) => (
          <div key={group.date} className={styles["lead-timeline-group"]}>
            <div className={styles["lead-timeline-date"]}>{group.date}</div>
            <div className={styles["lead-timeline-items"]}>
              {group.items.map((f) => {
                const cls = statusClass(f.status);
                return (
                  <div key={f.id} className={styles["lead-timeline-item"]}>
                    <div className={`${styles["lead-timeline-marker"]} ${styles[cls]}`}>{statusIcon(f.status)}</div>
                    <div className={styles["lead-timeline-content"]}>
                      <div className={`${styles["lead-timeline-card"]} ${cls === "danger" ? styles["danger"] : ""}`}>
                        <div className={styles["lead-timeline-card-header"]}>
                          <h4 className={styles["lead-timeline-title"]}>{f.followupType}</h4>
                          <span className={styles["lead-timeline-time"]}>{f.followupTime || ""}</span>
                        </div>

                        {(f.nextAction || f.comment) && (
                          <div className={styles["lead-timeline-message"]}>
                            {f.nextAction && <strong>Action: </strong>}
                            {f.nextAction}
                            {f.nextAction && f.comment && f.comment !== f.nextAction && <br />}
                            {f.comment && f.comment !== f.nextAction && <><strong>Notes: </strong>{f.comment}</>}
                          </div>
                        )}

                        {(f.voiceNote || canManageVoiceNotes) && (
                          <VoiceNotePlayer
                            hasNote={Boolean(f.voiceNote)}
                            leadId={lead.id}
                            followupId={f.id}
                            durationSeconds={f.voiceNote?.durationSeconds ?? null}
                            canRemove={canManageVoiceNotes}
                            onRemoved={() => changed("Voice note removed.")}
                            onReplaced={() => changed(f.voiceNote ? "Voice note replaced." : "Voice note added.")}
                          />
                        )}

                        <div className={styles["lead-timeline-meta"]}>
                          <div className={styles["lead-timeline-meta-item"]}>
                            <span className="ui-text-muted">Status:</span>
                            <span className={cls === "danger" ? "ui-text-danger" : cls === "success" ? "ui-text-success" : ""}>{f.status}</span>
                          </div>
                          {f.completedAt && (
                            <div className={styles["lead-timeline-meta-item"]}>
                              <span className="ui-text-muted">Completed:</span> {new Date(f.completedAt).toLocaleString()}
                            </div>
                          )}
                          {f.createdByName && (
                            <div className={styles["lead-timeline-meta-item"]}>
                              <span className="ui-text-muted">Scheduled by:</span> {f.createdByName}
                            </div>
                          )}
                        </div>

                        {((canComplete && f.status !== "Completed") || canCorrect) && (
                          <div className={styles["lead-followup-actions"]}>
                            {canComplete && f.status !== "Completed" && (
                              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} onClick={() => setCompleting(f)}>
                                <CheckCircle size={14} aria-hidden="true" /> Complete
                              </button>
                            )}
                            {canCorrect && (
                              <>
                                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={() => setEditing(f)}>
                                  <Pencil size={14} aria-hidden="true" /> Edit
                                </button>
                                <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]} ${styles["lead-text-error"]}`} onClick={() => { setDeleteError(""); setDeleting(f); }}>
                                  <Trash2 size={14} aria-hidden="true" /> Delete
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className={styles["lead-followup-tab"]}>
      <div className={styles["lead-tab-header"]}>
        {canAdd && (
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setAdding(true)}>
            + Add Follow-up
          </button>
        )}
      </div>

      {notice && <div role="status" className={styles["lead-followup-notice"]}>{notice}</div>}

      {renderList()}

      {adding && <AddFollowupDialog lead={lead} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); changed("Follow-up added."); }} />}

      {completing && (
        <FollowupCompleteDialog
          summary={summaryOf(completing)}
          onClose={() => setCompleting(null)}
          onComplete={async (note) => {
            try {
              await salesCrmFollowupsApi.complete(lead.id, completing.id, note);
            } catch (err) {
              const e = classifyCrmError(err);
              if (e.kind === "conflict" || e.kind === "not-found" || /already completed|no longer pending/i.test(e.message)) void qc.invalidateQueries({ queryKey: followupsKey });
              throw err;
            }
            setCompleting(null);
            changed("Follow-up completed.");
          }}
        />
      )}

      {editing && (
        <FollowupEditDialog
          followup={editing}
          onClose={() => setEditing(null)}
          onSave={async (changes) => {
            try {
              await salesCrmFollowupsApi.update(lead.id, editing.id, changes);
            } catch (err) {
              const e = classifyCrmError(err);
              if (e.kind === "conflict" || e.kind === "not-found") void qc.invalidateQueries({ queryKey: followupsKey });
              throw err;
            }
            setEditing(null);
            changed("Follow-up updated.");
          }}
        />
      )}

      {deleting && (
        <CrmDialog
          id="followup-delete"
          title="Delete this follow-up?"
          subtitle={summaryOf(deleting)}
          onClose={() => setDeleting(null)}
          busy={deleteBusy}
          requiredAction="leads.sensitive.edit"
          footer={
            <>
              <button type="button" data-autofocus className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setDeleting(null)} disabled={deleteBusy}>Cancel</button>
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["lead-bg-error"]}`} onClick={() => void confirmDelete()} disabled={deleteBusy}>
                {deleteBusy ? "Deleting…" : "Delete follow-up"}
              </button>
            </>
          }
        >
          {deleteError && <div role="alert" className={`${ui["ui-alert"]} ${ui["ui-alert-danger"]} ${styles["lead-dialog-alert"]}`}>{deleteError}</div>}
          <p>It will be removed from the lead and the removal is recorded in the audit trail. This cannot be undone from here.</p>
        </CrmDialog>
      )}
    </div>
  );
}
