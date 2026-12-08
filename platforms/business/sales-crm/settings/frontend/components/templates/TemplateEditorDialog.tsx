"use client";

import { Select } from "@apex/shared-ui";
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { salesCrmSettingsApi, type SalesCrmTemplate, type SalesCrmTemplateCatalog, type SalesCrmTemplateChannel, type SalesCrmTemplatePreview } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { SETTINGS_ACTIONS, isStale, newIdempotencyKey, settingsFailure, type SettingsFailure } from "../../lib/settings-ui";

interface TemplateEditorDialogProps {
  catalog: SalesCrmTemplateCatalog;
  /** Null for a new template. */
  template: SalesCrmTemplate | null;
  onClose: () => void;
  onSaved: (template: SalesCrmTemplate, created: boolean) => void;
}

/**
 * Create or edit a communication template (WP-18 R17). Plain text only; placeholders come from the catalogue. Preview
 * uses the server's fixed sample data, rendered as text. Nothing is sent from here (outbound delivery is WP-19).
 */
export default function TemplateEditorDialog({ catalog, template, onClose, onSaved }: TemplateEditorDialogProps) {
  const [channel, setChannel] = useState<SalesCrmTemplateChannel>(template?.channel ?? catalog.channels[0]?.key ?? "email");
  const channelInfo = catalog.channels.find((c) => c.key === channel) ?? catalog.channels[0];
  const [name, setName] = useState(template?.name ?? "");
  const [category, setCategory] = useState(template?.category ?? channelInfo?.categories[0]?.key ?? "custom");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<SettingsFailure | null>(null);
  const [preview, setPreview] = useState<SalesCrmTemplatePreview | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  // One key per dialog: a retried create after a lost response returns the first template instead of a duplicate.
  const createKey = useRef(newIdempotencyKey("tpl-create"));

  const changeChannel = (next: SalesCrmTemplateChannel) => {
    setChannel(next);
    const info = catalog.channels.find((c) => c.key === next);
    if (info && !info.categories.some((c) => c.key === category)) setCategory(info.categories[0]?.key ?? "custom");
    if (next === "whatsapp") setSubject("");
    setPreview(null);
  };
  const insert = (key: string) => {
    const token = `{{${key}}}`;
    const el = bodyRef.current;
    const at = el?.selectionStart ?? body.length;
    setBody(`${body.slice(0, at)}${token}${body.slice(el?.selectionEnd ?? at)}`);
    setPreview(null);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length); });
  };

  const input = { name: name.trim(), channel, category, subject: channelInfo?.hasSubject ? subject : "", body, ...(reason.trim() ? { reason: reason.trim() } : {}) };
  const save = useMutation({
    mutationFn: () => (template ? salesCrmSettingsApi.updateTemplate(template.id, { ...input, expectedRevision: template.revision }) : salesCrmSettingsApi.createTemplate(input, createKey.current)),
    onSuccess: (saved) => onSaved(saved, !template),
    onError: (error) => setFailure(settingsFailure(error)),
  });
  const previewCall = useMutation({
    mutationFn: () => salesCrmSettingsApi.previewTemplate({ channel, subject: input.subject, body }),
    onSuccess: (result) => { setFailure(null); setPreview(result); },
    onError: (error) => { setPreview(null); setFailure(settingsFailure(error)); },
  });

  const bodyMax = channelInfo?.bodyMax ?? 5000;
  const message = !failure ? "" : isStale(failure) ? "Someone else changed this template. Close and reopen it to see the latest version; nothing was overwritten."
    : failure.code === "SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN" ? `These placeholders do not exist: ${failure.keys.map((k) => `{{${k}}}`).join(", ")}.`
    : failure.code === "SALES_CRM_TEMPLATE_NAME_TAKEN" ? "A template with this name already exists for this channel."
    : failure.fieldErrors[0] ? `${failure.fieldErrors[0].path}: ${failure.fieldErrors[0].message}` : failure.message;
  const busy = save.isPending;

  return (
    <CrmDialog
      id="wp18-template-editor"
      title={template ? `Edit template (revision ${template.revision})` : "New template"}
      subtitle={template ? undefined : "New templates start inactive. Activate one when it is ready."}
      onClose={onClose}
      busy={busy}
      requiredAction={SETTINGS_ACTIONS.manage}
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => previewCall.mutate()} disabled={busy || !body.trim() || previewCall.isPending}>Preview</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => { setFailure(null); save.mutate(); }} disabled={busy || !name.trim() || !body.trim()}>{busy ? "Saving…" : "Save template"}</button>
        </>
      }
    >
      <div className={styles["wp18-form-grid"]}>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="tpl-name">Name</label>
          <input id="tpl-name" data-autofocus className={ui["ui-input"]} maxLength={catalog.limits.nameMax} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="tpl-channel">Channel</label>
          <Select id="tpl-channel" className="w-full" triggerClassName={ui["ui-select"]} value={channel} onChange={(e) => changeChannel(e.target.value as SalesCrmTemplateChannel)}>
            {catalog.channels.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </Select>
        </div>
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="tpl-category">Category</label>
          <Select id="tpl-category" className="w-full" triggerClassName={ui["ui-select"]} value={category} onChange={(e) => setCategory(e.target.value)}>
            {channelInfo?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </Select>
        </div>
        {channelInfo?.hasSubject && (
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]} htmlFor="tpl-subject">Subject</label>
            <input id="tpl-subject" className={ui["ui-input"]} maxLength={catalog.limits.subjectMax} value={subject} onChange={(e) => { setSubject(e.target.value); setPreview(null); }} />
          </div>
        )}
        <div className={`${ui["ui-form-group"]} ${styles["wp18-span-2"]}`}>
          <label className={ui["ui-label"]} htmlFor="tpl-body">Message ({body.length}/{bodyMax})</label>
          <textarea id="tpl-body" ref={bodyRef} rows={7} className={ui["ui-textarea"]} maxLength={bodyMax} value={body} onChange={(e) => { setBody(e.target.value); setPreview(null); }} />
          <p className={styles["wp18-muted"]}>Plain text only. Insert a placeholder:</p>
          <div className={styles["wp18-chip-row"]} role="group" aria-label="Placeholders">
            {catalog.placeholders.map((p) => (
              <button key={p.key} type="button" className={`${ui["ui-chip"]} ${styles["wp18-placeholder"]}`} title={`${p.description}${p.sensitivity !== "normal" ? " (hidden from people who may not see it)" : ""}`} onClick={() => insert(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className={`${ui["ui-form-group"]} ${styles["wp18-span-2"]}`}>
          <label className={ui["ui-label"]} htmlFor="tpl-reason">Reason (optional)</label>
          <input id="tpl-reason" className={ui["ui-input"]} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
      {message && <p role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{message}</p>}
      {preview && (
        <section aria-label="Preview with sample data" className={styles["wp18-preview"]}>
          <p className={styles["wp18-muted"]}>Preview with sample data</p>
          {preview.subject && <p><strong>{preview.subject}</strong></p>}
          <p className={styles["wp18-preview-body"]}>{preview.body}</p>
        </section>
      )}
    </CrmDialog>
  );
}
