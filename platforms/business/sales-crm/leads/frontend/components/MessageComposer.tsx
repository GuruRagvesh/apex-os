"use client";

import { Select } from "@apex/shared-ui";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { MessageSquare, Info } from "lucide-react";
import { classifyCrmError, type CrmError } from "@apex/sales-crm-shared";
import {
  salesCrmCommunicationsApi,
  newCommunicationIdempotencyKey,
  useSalesCrmAccess,
  SALES_CRM_COMMUNICATION_ERRORS as E,
  SALES_CRM_COMMUNICATION_STATUS_LABEL,
  type SalesCrmCommunicationChannel,
  type SalesCrmCommunicationContext,
  type SalesCrmCommunicationDispatchResult,
  type SalesCrmCommunicationMessage,
  type SalesCrmCommunicationPreview,
  type SalesCrmComposerTemplate,
  type SalesCrmTeamsRecipient,
} from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import CommunicationTemplatePicker from "./CommunicationTemplatePicker";
import styles from "./MessageComposer.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

// WP-19 lead message composer. Layout adapted from the standalone CRM MessageComposer (channel tabs, section cards,
// template picker, preview pane, optional follow-up); every piece of data comes from the Apex server through
// salesCrmCommunicationsApi. The browser never renders a template, never sees a raw address and never delivers
// anything: "Log message" records the message on the lead (LOG_ONLY). There is no mailto:, WhatsApp or Teams link.

const CHANNEL_LABEL: Record<SalesCrmCommunicationChannel, string> = { email: "Email", whatsapp: "WhatsApp", teams: "Teams" };
const CHANNELS: SalesCrmCommunicationChannel[] = ["email", "whatsapp", "teams"];
const PLACEHOLDER_TEXT = /\{\{|\}\}/;
const PREVIEW_DELAY_MS = 400;
const MAX_RECIPIENTS = 25;

type Step = "compose" | "confirm" | "done";

interface Props {
  leadId: string;
  leadName?: string;
  onClose: () => void;
  /** Called after a message is logged (a replay included), so the caller can refresh its history. */
  onLogged?: (result: SalesCrmCommunicationDispatchResult) => void;
}

const placeholderList = (keys: string[]) => keys.map((k) => `{{${k}}}`).join(", ");

export default function MessageComposer({ leadId, leadName, onClose, onLogged }: Props) {
  const uid = useId().replace(/:/g, "");
  const id = (name: string) => `msg-${uid}-${name}`;

  // Account switch or sign-out while open: close without keeping anything. Authorisation is never cached here: the
  // server decides on every request, and CrmDialog closes when the action disappears from the live entitlement.
  const accessUserId = useSalesCrmAccess((s) => s.userId);
  const hasEntitlement = useSalesCrmAccess((s) => Boolean(s.entitlement));
  const openedFor = useRef(accessUserId);
  useEffect(() => {
    if (accessUserId !== openedFor.current || !hasEntitlement) onClose();
  }, [accessUserId, hasEntitlement, onClose]);

  const [context, setContext] = useState<SalesCrmCommunicationContext | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [channel, setChannel] = useState<SalesCrmCommunicationChannel>("email");
  const [destinationChoice, setDestinationChoice] = useState("");
  const [recipients, setRecipients] = useState<SalesCrmTeamsRecipient[]>([{ type: "user", id: "" }]);
  const [templates, setTemplates] = useState<SalesCrmComposerTemplate[]>([]);
  const [category, setCategory] = useState("");
  const [template, setTemplate] = useState<SalesCrmComposerTemplate | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [followDate, setFollowDate] = useState("");
  const [followTime, setFollowTime] = useState("");
  const [followAction, setFollowAction] = useState("");
  const [preview, setPreview] = useState<SalesCrmCommunicationPreview | null>(null);
  const [previewFor, setPreviewFor] = useState("");
  const [previewError, setPreviewError] = useState<CrmError | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("compose");
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<CrmError | null>(null);
  const [result, setResult] = useState<SalesCrmCommunicationDispatchResult | null>(null);
  const pendingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const controllers = useRef(new Set<AbortController>());

  const track = () => {
    const controller = new AbortController();
    controllers.current.add(controller);
    return controller;
  };
  const release = (controller: AbortController) => controllers.current.delete(controller);
  // Closing the dialog aborts every read still in flight.
  useEffect(() => () => { controllers.current.forEach((c) => c.abort()); controllers.current.clear(); }, []);

  /** Revocation, a lost lead or a refused relationship: drop every piece of lead content and say why. */
  const block = useCallback((error: CrmError) => {
    setPreview(null);
    setBody("");
    setSubject("");
    setTemplates([]);
    setContext(null);
    setBlocked(error.kind === "not-found" ? "This lead is no longer available." : "You no longer have access to message this lead.");
  }, []);

  // ── R2 context ────────────────────────────────────────────────────────────
  useEffect(() => {
    const controller = track();
    salesCrmCommunicationsApi.context(leadId, undefined, controller.signal)
      .then((ctx) => setContext(ctx))
      .catch((error) => {
        const e = classifyCrmError(error);
        if (e.kind === "cancelled") return;
        if (e.kind === "forbidden" || e.kind === "not-found") block(e);
        else setNotice(e.message);
      })
      .finally(() => release(controller));
  }, [leadId, block]);

  // The chosen destination, or by default the first valid one for the channel (derived, not stored).
  const destinations = useMemo(() => context?.destinations?.[channel] ?? [], [context, channel]);
  const destinationRef = channel === "teams" ? "" : destinations.some((d) => d.ref === destinationChoice && d.valid) ? destinationChoice : destinations.find((d) => d.valid)?.ref ?? "";

  // ── R3 templates ──────────────────────────────────────────────────────────
  const loadTemplates = useCallback(async (forChannel: SalesCrmCommunicationChannel) => {
    const controller = track();
    try {
      const { templates: list } = await salesCrmCommunicationsApi.templates(forChannel, undefined, controller.signal);
      setTemplates(list);
      return list;
    } catch (error) {
      const e = classifyCrmError(error);
      if (e.kind === "forbidden") block(e);
      else if (e.kind !== "cancelled") setNotice("Templates could not be loaded. You can still write a message.");
      return null;
    } finally {
      release(controller);
    }
  }, [block]);

  // Templates for the current channel (the selection is reset in switchChannel, not here).
  useEffect(() => {
    if (blocked) return;
    const controller = track();
    salesCrmCommunicationsApi.templates(channel, undefined, controller.signal)
      .then(({ templates: list }) => setTemplates(list))
      .catch((error) => {
        const e = classifyCrmError(error);
        if (e.kind === "forbidden") block(e);
        else if (e.kind !== "cancelled") setNotice("Templates could not be loaded. You can still write a message.");
      })
      .finally(() => release(controller));
    return () => controller.abort();
  }, [channel, blocked, block]);

  const chooseTemplate = (next: SalesCrmComposerTemplate | null) => {
    setTemplate(next);
    setNotice(null);
    // The template text (with its {{placeholders}}) goes into the editor as-is; the server renders it.
    setSubject(next ? next.subject : "");
    setBody(next ? next.body : "");
  };

  const switchChannel = (next: SalesCrmCommunicationChannel) => {
    if (next === channel) return;
    setChannel(next);
    setTemplate(null);
    setCategory("");
    setTemplates([]);
    setSubject("");
    setBody("");
    setPreview(null);
    setPreviewError(null);
    setNotice(null);
  };

  // ── The message as the server will see it ───────────────────────────────
  const cleanRecipients = recipients.map((r) => ({ type: r.type, id: r.id.trim() })).filter((r) => r.id);
  const message: SalesCrmCommunicationMessage = useMemo(() => {
    const edited = (value: string, original: string) => (value !== original ? value : undefined);
    return {
      channel,
      ...(channel !== "teams" && destinationRef ? { destinationRef } : {}),
      ...(channel === "teams" ? { recipients: cleanRecipients } : {}),
      ...(template ? { templateId: template.id, templateRevision: template.revision } : {}),
      ...(channel === "whatsapp" ? {} : template ? (edited(subject, template.subject) !== undefined ? { subject } : {}) : subject.trim() ? { subject } : {}),
      ...(template ? (edited(body, template.body) !== undefined ? { body } : {}) : body.trim() ? { body } : {}),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, destinationRef, JSON.stringify(cleanRecipients), template, subject, body]);
  const messageKey = JSON.stringify(message);

  const manualPlaceholders = !template && (PLACEHOLDER_TEXT.test(body) || PLACEHOLDER_TEXT.test(subject));
  const hasContent = Boolean(template) || Boolean(body.trim());

  // ── R4 server preview (debounced; the previous one is aborted) ───────────
  const refreshAfterTemplateChange = useCallback(async (code: string | null) => {
    const list = await loadTemplates(channel);
    const fresh = list?.find((t) => t.id === template?.id) ?? null;
    if (code === E.TEMPLATE_STALE && fresh) {
      chooseTemplate(fresh);
      setNotice("This template changed. Review the updated preview.");
    } else {
      chooseTemplate(null);
      setNotice(code === E.TEMPLATE_INACTIVE ? "This template is no longer active. Choose another or write a message." : "That template no longer exists. Choose another or write a message.");
    }
  }, [channel, template, loadTemplates]);

  // A preview is only shown for the message it was made for (see `shownPreview`), so nothing needs clearing here.
  useEffect(() => {
    if (blocked || step !== "compose") return;
    if (!hasContent || manualPlaceholders) return;
    const controller = track();
    const timer = setTimeout(() => {
      setPreviewing(true);
      const dueAt = followDueAt();
      salesCrmCommunicationsApi.preview(leadId, { ...message, ...(dueAt ? { followupDueAt: dueAt } : {}) }, controller.signal)
        .then((p) => { setPreview(p); setPreviewFor(messageKey); setPreviewError(null); })
        .catch((error) => {
          const e = classifyCrmError(error);
          if (e.kind === "cancelled") return;
          setPreview(null);
          if (e.code === E.TEMPLATE_STALE || e.code === E.TEMPLATE_INACTIVE || e.code === E.TEMPLATE_NOT_FOUND) { void refreshAfterTemplateChange(e.code); return; }
          if (e.kind === "forbidden" && e.code !== E.PLACEHOLDER_FORBIDDEN) { block(e); return; }
          if (e.kind === "not-found") { block(e); return; }
          setPreviewError(e);
        })
        .finally(() => { setPreviewing(false); release(controller); });
    }, PREVIEW_DELAY_MS);
    return () => { clearTimeout(timer); controller.abort(); release(controller); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageKey, followDate, followTime, blocked, step]);

  // ── Follow-up validation ──────────────────────────────────────────────────
  function followDueAt(): string | null {
    if (!followDate || !followTime) return null;
    const when = new Date(`${followDate}T${followTime}`);
    return Number.isNaN(when.getTime()) ? null : when.toISOString();
  }
  const followupError = (() => {
    if (!followDate && !followTime && !followAction.trim()) return null;
    if (!followDate || !followTime) return "Add both a follow-up date and time, or leave the follow-up empty.";
    const dueAt = followDueAt();
    if (!dueAt || new Date(dueAt).getTime() <= Date.now()) return "The follow-up must be in the future.";
    if (!followAction.trim()) return "Add the next action for the follow-up.";
    return null;
  })();
  const followup = followDate && followTime && !followupError ? { dueAt: followDueAt() as string, nextAction: followAction.trim() } : undefined;

  const destinationOk = channel === "teams" ? cleanRecipients.length > 0 : Boolean(destinationRef);
  // What the composer shows: nothing for an empty message or manual text with placeholders (no stored state to clear).
  const shownPreview = hasContent && !manualPlaceholders ? preview : null;
  const shownPreviewError = hasContent && !manualPlaceholders ? previewError : null;
  const previewCurrent = Boolean(preview) && previewFor === messageKey && !previewing;
  const canReview = Boolean(context?.canDispatch) && previewCurrent && Boolean(preview?.canDispatch) && destinationOk && !followupError && !manualPlaceholders && !shownPreviewError;

  // ── Confirmation and dispatch ─────────────────────────────────────────────
  const dispatchInput = { ...message, confirm: true as const, ...(followup ? { followup } : {}) };
  const goToConfirm = () => {
    if (!canReview) return;
    // One key per attempt: the same content keeps its key (a retry); changed content is a new attempt.
    const fingerprint = JSON.stringify(dispatchInput);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newCommunicationIdempotencyKey() };
    setSubmitError(null);
    setStep("confirm");
  };

  const logMessage = async () => {
    if (pendingRef.current || !attempt.current) return; // double-click protection
    pendingRef.current = true;
    setPending(true);
    setSubmitError(null);
    try {
      const outcome = await salesCrmCommunicationsApi.dispatch(leadId, dispatchInput, attempt.current.key);
      setResult(outcome);
      setStep("done");
      onLogged?.(outcome);
    } catch (error) {
      const e = classifyCrmError(error);
      if (e.code === E.TEMPLATE_STALE || e.code === E.TEMPLATE_INACTIVE || e.code === E.TEMPLATE_NOT_FOUND) {
        attempt.current = null;
        setStep("compose");
        await refreshAfterTemplateChange(e.code);
      } else if ([E.PLACEHOLDER_EMPTY, E.PLACEHOLDER_FORBIDDEN, E.PLACEHOLDER_UNAVAILABLE, E.PLACEHOLDER_UNRESOLVED, E.DESTINATION_INVALID, E.TEMPLATE_PLACEHOLDER_UNKNOWN, E.TEMPLATE_CONTENT_REJECTED].includes(e.code as any)) {
        attempt.current = null;
        setStep("compose");
        setPreviewError(e);
      } else if (e.kind === "forbidden" || e.kind === "not-found") {
        block(e);
      } else {
        // Timeout, network or server trouble: nothing is confirmed, and the same key makes a retry safe.
        setSubmitError(e);
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  // If the focused control disappeared (a step change, or a button disabled while logging), keep focus inside the
  // dialog so Escape, Tab and screen readers keep working.
  useEffect(() => {
    const active = document.activeElement;
    if (!pending && (!active || active === document.body)) rootRef.current?.closest<HTMLElement>('[role="dialog"]')?.focus();
  }, [pending, step, blocked]);

  // ── Render ────────────────────────────────────────────────────────────────
  const selectedDestination = destinations.find((d) => d.ref === destinationRef);
  const disabledMode = context?.mode === "DISABLED";

  const footer = blocked || step === "done" ? (
    // Focus moves to the new primary control when the step changes, so Escape and Tab keep working inside the dialog.
    <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={onClose} autoFocus>Close</button>
  ) : step === "confirm" ? (
    <>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setStep("compose")} disabled={pending}>Back</button>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={logMessage} disabled={pending} aria-describedby={id("status")} autoFocus>
        {pending ? "Logging…" : submitError ? "Retry log message" : "Log message"}
      </button>
    </>
  ) : (
    <>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Cancel</button>
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={goToConfirm} disabled={!canReview}>Review message</button>
    </>
  );

  return (
    <CrmDialog id={`msg-${uid}`} title={leadName ? `Message ${leadName}` : "Message lead"} subtitle={SALES_CRM_COMMUNICATION_STATUS_LABEL} onClose={onClose} busy={pending} requiredAction="leads.activity.create" footer={footer}>
      <div className={styles.composer} ref={rootRef}>
        <p className={styles.banner} id={id("status")} role="status">
          <Info size={16} aria-hidden="true" />
          <span><strong>{SALES_CRM_COMMUNICATION_STATUS_LABEL}.</strong> Messages are recorded on this lead; nothing is delivered by email, WhatsApp or Teams.</span>
        </p>

        {blocked ? (
          <p className={styles.error} role="alert">{blocked}</p>
        ) : step === "done" && result ? (
          <section className={styles.section} aria-labelledby={id("done")}>
            <h4 className={styles.sectionTitle} id={id("done")}>{CHANNEL_LABEL[result.record.channel ?? channel]} message logged</h4>
            <p role="status"><span className={`${ui["ui-badge"]} ${ui["ui-badge-warning"]}`}>{result.label}</span></p>
            {result.followup && <p className={styles.muted}>Follow-up scheduled: {new Date(result.followup.dueAt).toLocaleString()} — {result.followup.nextAction}</p>}
          </section>
        ) : step === "confirm" ? (
          <section className={styles.section} aria-labelledby={id("confirm")}>
            <h4 className={styles.sectionTitle} id={id("confirm")}>Confirm: log this message (not sent)</h4>
            <dl className={styles.summary}>
              <dt>Channel</dt><dd>{CHANNEL_LABEL[channel]}</dd>
              <dt>{channel === "teams" ? "Recipients" : "To"}</dt>
              <dd>{channel === "teams" ? `${cleanRecipients.length} internal recipient${cleanRecipients.length === 1 ? "" : "s"}` : `${selectedDestination?.label ?? ""}${selectedDestination?.masked ? ` (${selectedDestination.masked})` : ""}`}</dd>
              {preview?.subject && (<><dt>Subject</dt><dd>{preview.subject}</dd></>)}
              <dt>Length</dt><dd>{preview?.length ?? 0} of {preview?.limit ?? 0} characters</dd>
              {template && (<><dt>Template</dt><dd>{template.name} (revision {template.revision}{preview?.template?.edited ? ", edited" : ""})</dd></>)}
              {followup && (<><dt>Follow-up</dt><dd>{new Date(followup.dueAt).toLocaleString()} — {followup.nextAction}</dd></>)}
            </dl>
            {preview && <div className={styles.preview} aria-label="Message to be logged">{preview.body}</div>}
            {submitError && <p className={styles.error} role="alert">{submitError.kind === "network" || submitError.kind === "server" ? "The message may not have been logged yet. Retry safely: the same attempt will not be recorded twice." : submitError.message}</p>}
          </section>
        ) : (
          <>
            {notice && <p className={styles.muted} role="status">{notice}</p>}
            {disabledMode && <p className={styles.error} role="alert">Messaging is turned off. You can look, but nothing can be logged.</p>}

            <div className={styles.tabs} role="tablist" aria-label="Channel">
              {CHANNELS.map((c) => (
                <button key={c} type="button" role="tab" aria-selected={channel === c} className={styles.tab} onClick={() => switchChannel(c)}>
                  {CHANNEL_LABEL[c]}
                </button>
              ))}
            </div>

            <section className={styles.section} aria-labelledby={id("to")}>
              <h4 className={styles.sectionTitle} id={id("to")}>{channel === "teams" ? "Internal recipients" : "Destination"}</h4>
              {channel === "teams" ? (
                <>
                  <p className={styles.muted}>Apex user, team or department ids only. No address is used or stored.</p>
                  {recipients.map((r, i) => (
                    <div key={i} className={styles.recipientRow}>
                      <div className={ui["ui-form-group"]}>
                        <label className={ui["ui-label"]} htmlFor={id(`rtype-${i}`)}>Recipient {i + 1} type</label>
                        <Select id={id(`rtype-${i}`)} className="w-full" triggerClassName={ui["ui-select"]} value={r.type} onChange={(e) => setRecipients((all) => all.map((x, j) => (j === i ? { ...x, type: e.target.value as SalesCrmTeamsRecipient["type"] } : x)))}>
                          <option value="user">User</option>
                          <option value="team">Team</option>
                          <option value="department">Department</option>
                        </Select>
                      </div>
                      <div className={ui["ui-form-group"]}>
                        <label className={ui["ui-label"]} htmlFor={id(`rid-${i}`)}>Recipient {i + 1} Apex id</label>
                        <input id={id(`rid-${i}`)} className={ui["ui-input"]} value={r.id} onChange={(e) => setRecipients((all) => all.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))} autoComplete="off" />
                      </div>
                      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]}`} onClick={() => setRecipients((all) => (all.length > 1 ? all.filter((_, j) => j !== i) : [{ type: "user", id: "" }]))} aria-label={`Remove recipient ${i + 1}`}>Remove</button>
                    </div>
                  ))}
                  {recipients.length < MAX_RECIPIENTS && (
                    <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setRecipients((all) => [...all, { type: "user", id: "" }])}>Add recipient</button>
                  )}
                </>
              ) : (
                <div className={ui["ui-form-group"]}>
                  <label className={ui["ui-label"]} htmlFor={id("dest")}>{channel === "email" ? "Lead email" : "WhatsApp number"}</label>
                  <Select id={id("dest")} className="w-full" triggerClassName={ui["ui-select"]} value={destinationRef} onChange={(e) => setDestinationChoice(e.target.value)}>
                    {destinations.length === 0 && <option value="">No destination available</option>}
                    {destinations.map((d) => (
                      <option key={d.ref} value={d.ref} disabled={!d.valid}>{d.label}{d.masked ? ` — ${d.masked}` : ""}{d.valid ? "" : " (not valid)"}</option>
                    ))}
                  </Select>
                </div>
              )}
            </section>

            <section className={styles.section} aria-labelledby={id("msg")}>
              <h4 className={styles.sectionTitle} id={id("msg")}><MessageSquare size={14} aria-hidden="true" /> Message</h4>
              <CommunicationTemplatePicker idPrefix={id("tpl")} templates={templates} category={category} onCategory={setCategory} selectedId={template?.id ?? null} onSelect={chooseTemplate} />
              {channel !== "whatsapp" && (
                <div className={ui["ui-form-group"]}>
                  <label className={ui["ui-label"]} htmlFor={id("subject")}>Subject{channel === "email" ? " *" : ""}</label>
                  <input id={id("subject")} className={ui["ui-input"]} value={subject} maxLength={250} onChange={(e) => setSubject(e.target.value)} />
                </div>
              )}
              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor={id("body")}>Message *</label>
                <textarea id={id("body")} className={ui["ui-textarea"]} rows={6} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} aria-describedby={id("body-help")} />
                <span id={id("body-help")} className={styles.muted}>
                  {template ? "Placeholders like {{contact_person}} are filled in by the server for you." : "Write the message as it should be recorded. Choose a template to use placeholders."}
                </span>
              </div>
              {manualPlaceholders && <p className={styles.error} role="alert">Placeholders can only be used with a template. Replace them with the actual text.</p>}
            </section>

            <section className={styles.section} aria-labelledby={id("preview")} aria-live="polite">
              <h4 className={styles.sectionTitle} id={id("preview")}>Preview {previewing && <span className={styles.muted}>(updating…)</span>}</h4>
              {!hasContent && <p className={styles.muted}>Choose a template or write a message to see the preview.</p>}
              {shownPreview && (
                <>
                  {shownPreview.subject && <p className={styles.previewSubject}>{shownPreview.subject}</p>}
                  <div className={styles.preview}>{shownPreview.body}</div>
                  <p className={styles.muted}>{shownPreview.length} of {shownPreview.limit} characters</p>
                  {shownPreview.hiddenPlaceholders.length > 0 && <p className={styles.error} role="alert">Hidden from you: {placeholderList(shownPreview.hiddenPlaceholders)}. This message cannot be logged.</p>}
                  {shownPreview.unavailablePlaceholders.length > 0 && <p className={styles.error} role="alert">Not available in Apex yet: {placeholderList(shownPreview.unavailablePlaceholders)}. Edit the text or choose another template.</p>}
                  {shownPreview.emptyPlaceholders.length > 0 && <p className={styles.error} role="alert">Empty on this lead: {placeholderList(shownPreview.emptyPlaceholders)}. Fill them in or edit the text.</p>}
                </>
              )}
              {shownPreviewError && <p className={styles.error} role="alert">{shownPreviewError.message}{shownPreviewError.keys?.length ? ` (${placeholderList(shownPreviewError.keys)})` : ""}</p>}
            </section>

            <section className={styles.section} aria-labelledby={id("fu")}>
              <h4 className={styles.sectionTitle} id={id("fu")}>Follow-up (optional)</h4>
              <div className={styles.row}>
                <div className={ui["ui-form-group"]}>
                  <label className={ui["ui-label"]} htmlFor={id("fu-date")}>Date</label>
                  <input id={id("fu-date")} type="date" className={ui["ui-input"]} value={followDate} onChange={(e) => setFollowDate(e.target.value)} />
                </div>
                <div className={ui["ui-form-group"]}>
                  <label className={ui["ui-label"]} htmlFor={id("fu-time")}>Time</label>
                  <input id={id("fu-time")} type="time" className={ui["ui-input"]} value={followTime} onChange={(e) => setFollowTime(e.target.value)} />
                </div>
              </div>
              <div className={ui["ui-form-group"]}>
                <label className={ui["ui-label"]} htmlFor={id("fu-action")}>Next action</label>
                <input id={id("fu-action")} className={ui["ui-input"]} value={followAction} maxLength={500} onChange={(e) => setFollowAction(e.target.value)} />
              </div>
              {followupError && <p className={styles.error} role="alert">{followupError}</p>}
            </section>
          </>
        )}
      </div>
    </CrmDialog>
  );
}
