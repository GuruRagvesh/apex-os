"use client";

import { useMemo, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import { byName, kindLabel, type DirectoryCard } from "../../lib/report-directory";
import styles from "../../styles/report-directory.module.css";

export type DirectoryDialogMode = "create" | "edit" | "schedule" | "share" | "like" | "pin" | "dashboard" | "hide" | "delete";

export interface PreferenceChange {
  ids: string[];
  liked?: boolean;
  pinned?: boolean;
  hidden?: boolean;
}

interface Props {
  mode: DirectoryDialogMode;
  /** Every authorised item, hidden ones included (only the Hide flow lists those, behind Show Hidden). */
  cards: readonly DirectoryCard[];
  /** Items already ticked when the dialog opens (a card's own menu opens the dialog on that card). */
  preselected?: string[];
  onClose: () => void;
  /** Applies like / hide changes; resolves when the server has saved them, rejects with a message to show. */
  onApply: (changes: PreferenceChange[]) => Promise<void>;
  /** Deletes the named report definitions; rejects with the server's message. */
  onDelete: (ids: string[]) => Promise<void>;
}

const TITLE: Record<DirectoryDialogMode, string> = {
  create: "Create New Report",
  edit: "Edit Existing Report",
  schedule: "Schedule Reports",
  share: "Share Reports",
  like: "Like Reports",
  pin: "Pin Reports",
  dashboard: "Convert to Dashboard",
  hide: "Hide Reports",
  delete: "Delete Reports",
};

/** Flows the CRM does not have yet: the dialog says so and offers no action that could look like it worked. */
const UNAVAILABLE: Partial<Record<DirectoryDialogMode, { notice: string; button: string }>> = {
  create: { notice: "Creating reports is not available yet. The report builder will be added later.", button: "" },
  edit: { notice: "Editing reports is not available yet. Built-in reports and analytics pages cannot be edited.", button: "Edit (not available yet)" },
  dashboard: { notice: "Converting reports to Dashboard panels is not available yet. The Sales CRM Dashboard keeps its current panels.", button: "Convert (not available yet)" },
  share: { notice: "Sharing reports is not available yet.", button: "Share (not available yet)" },
  schedule: { notice: "Scheduling is not available yet. Schedule templates and delivery will be added later; nothing is sent.", button: "Schedule (not available yet)" },
};

const message = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message
  ?? (error instanceof Error ? error.message : "")
  ?? "";

/**
 * The Settings menu's flows over existing items (and a card menu's Schedule, Edit and Delete): an authorised selection list first,
 * then the action. Like and Hide save the person's own preferences; Hide has Show Hidden to restore items. Delete lists the selected
 * names and asks for confirmation; built-in items cannot be selected for it. Every list allows several items (Select all / Clear all).
 * Create, Edit, Share, Schedule and Convert to Dashboard are labelled entry points only: those flows do not exist yet.
 */
export default function DirectoryDialog({ mode, cards, preselected = [], onClose, onApply, onDelete }: Props) {
  const initial = useMemo(() => {
    if (mode === "like") return new Set(cards.filter((card) => card.liked).map((card) => card.id));
    if (mode === "pin") return new Set(cards.filter((card) => card.pinned).map((card) => card.id));
    if (mode === "hide") return new Set(cards.filter((card) => card.hidden).map((card) => card.id));
    if (mode === "delete") return new Set(preselected.filter((id) => cards.some((card) => card.id === id && card.canDelete)));
    return new Set(preselected);
  }, [mode, cards, preselected]);
  const [selected, setSelected] = useState<Set<string>>(initial);
  const [showHidden, setShowHidden] = useState(false);
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unavailable = UNAVAILABLE[mode];
  const dialogId = `report-directory-${mode}`;

  const listed = useMemo(() => {
    const visible = cards.filter((card) => !card.hidden || (mode === "hide" && (showHidden || selected.has(card.id) !== card.hidden)));
    return [...visible].sort(byName);
  }, [cards, mode, showHidden, selected]);
  const hiddenCount = cards.filter((card) => card.hidden).length;

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const diff = (key: "liked" | "pinned" | "hidden"): PreferenceChange[] => {
    const on = [...selected].filter((id) => !initial.has(id));
    const off = [...initial].filter((id) => !selected.has(id));
    return [...(on.length ? [{ ids: on, [key]: true }] : []), ...(off.length ? [{ ids: off, [key]: false }] : [])];
  };
  const pending = mode === "like" ? diff("liked") : mode === "pin" ? diff("pinned") : mode === "hide" ? diff("hidden") : [];

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      onClose();
    } catch (failure) {
      setError(message(failure) || "That could not be saved. Please try again.");
      setBusy(false);
    }
  };

  const selectedCards = cards.filter((card) => selected.has(card.id));

  if (mode === "delete" && confirming) {
    return (
      <CrmDialog
        id={`${dialogId}-confirm`}
        kind="confirm"
        title={`Delete ${selectedCards.length === 1 ? "this report" : `these ${selectedCards.length} reports`}?`}
        onClose={() => (busy ? undefined : setConfirming(false))}
        busy={busy}
        requiredAction="dashboard.reports.view"
        footer={(
          <>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => setConfirming(false)} disabled={busy} data-autofocus>Cancel</button>
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-danger"]}`} onClick={() => void run(() => onDelete(selectedCards.map((card) => card.id)))} disabled={busy}>
              {busy ? "Deleting…" : "Delete"}
            </button>
          </>
        )}
      >
        <ul className={styles.confirmList}>
          {selectedCards.map((card) => <li key={card.id}>{card.title}</li>)}
        </ul>
        <p className={styles.dialogNote}>Only the report definitions are deleted. Leads, activities, follow-ups and every other CRM record stay as they are.</p>
        {error && <p role="alert" className={styles.dialogError}>{error}</p>}
      </CrmDialog>
    );
  }

  const footer = (() => {
    const cancel = <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose} disabled={busy}>{unavailable ? "Close" : "Cancel"}</button>;
    if (unavailable) {
      return (
        <>
          {cancel}
          {unavailable.button ? <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} disabled aria-disabled="true">{unavailable.button}</button> : null}
        </>
      );
    }
    if (mode === "delete") {
      return (
        <>
          {cancel}
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-danger"]}`} disabled={selected.size === 0} onClick={() => setConfirming(true)}>Delete selected</button>
        </>
      );
    }
    return (
      <>
        {cancel}
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} disabled={busy || pending.length === 0} onClick={() => void run(() => onApply(pending))}>
          {busy ? "Saving…" : "Save"}
        </button>
      </>
    );
  })();

  const selectable = listed.filter((card) => !(mode === "delete" && !card.canDelete));
  const allSelected = selectable.length > 0 && selectable.every((card) => selected.has(card.id));
  const selectAll = () => setSelected((current) => {
    const next = new Set(current);
    for (const card of selectable) {
      if (allSelected) next.delete(card.id);
      else next.add(card.id);
    }
    return next;
  });
  const builtInDelete = mode === "delete" && cards.some((card) => !card.canDelete);

  return (
    <CrmDialog
      id={dialogId}
      kind={unavailable ? "info" : "form"}
      title={TITLE[mode]}
      subtitle={mode === "like" ? "Tick the reports you like; untick to unlike." : mode === "pin" ? "Tick the reports to pin; untick to unpin." : mode === "hide" ? "Ticked items are hidden from your directory." : undefined}
      onClose={onClose}
      busy={busy}
      requiredAction="dashboard.reports.view"
      className={styles.dialog}
      footer={footer}
    >
      {unavailable && <p className={styles.unavailable} role="note"><strong>Not available yet.</strong> {unavailable.notice}</p>}
      {builtInDelete && <p className={styles.dialogNote}>Built-in reports and analytics pages cannot be deleted. Only a report&apos;s owner can delete it.</p>}
      {mode === "hide" && (
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]} ${styles.showHidden}`} aria-pressed={showHidden} onClick={() => setShowHidden((value) => !value)}>
          {showHidden ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          {showHidden ? "Hide hidden items" : `Show Hidden (${hiddenCount})`}
        </button>
      )}
      {mode === "schedule" && (
        <fieldset className={styles.channels}>
          <legend>Deliver by</legend>
          <label><input type="radio" name="schedule-channel" value="email" checked={channel === "email"} onChange={() => setChannel("email")} /> Email</label>
          <label><input type="radio" name="schedule-channel" value="whatsapp" checked={channel === "whatsapp"} onChange={() => setChannel("whatsapp")} /> WhatsApp</label>
        </fieldset>
      )}
      {mode !== "create" && (
        <fieldset className={styles.pickList}>
          <legend className={styles.srOnly}>Choose reports</legend>
          {selectable.length > 0 && (
            <div className={styles.pickTools}>
              <span className={styles.pickCount} aria-live="polite">{selected.size} selected</span>
              <button type="button" className={styles.linkButton} onClick={selectAll} disabled={busy}>{allSelected ? "Clear all" : "Select all"}</button>
            </div>
          )}
          {listed.length === 0 && <p className={styles.dialogNote} role="status">No reports to choose from.</p>}
          {listed.map((card) => {
            const locked = mode === "delete" && !card.canDelete;
            return (
              <label key={card.id} className={`${styles.pickRow} ${locked ? styles.pickLocked : ""}`}>
                <input
                  type="checkbox"
                  checked={selected.has(card.id)}
                  disabled={locked || busy}
                  onChange={() => toggle(card.id)}
                />
                <span className={styles.pickName}>{card.title}</span>
                <span className={styles.pickKind}>{locked ? "Built-in" : kindLabel(card)}{mode === "hide" && card.hidden ? " · hidden" : ""}</span>
              </label>
            );
          })}
        </fieldset>
      )}
      {error && <p role="alert" className={styles.dialogError}>{error}</p>}
    </CrmDialog>
  );
}
