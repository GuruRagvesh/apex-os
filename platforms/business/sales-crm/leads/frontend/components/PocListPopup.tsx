"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Pencil, Trash2, X } from "lucide-react";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/** The extra contact names a lead can hold (owner 2026-12-11): POC 2 to POC 5, kept in the lead's additional information. */
export const EXTRA_POC_KEYS = ["POC 2", "POC 3", "POC 4", "POC 5"] as const;
export type ExtraPocs = Partial<Record<(typeof EXTRA_POC_KEYS)[number], string>>;

/** The extra POCs a lead's additional information holds (blank ones left out). */
export function extraPocsOf(customFields: Record<string, unknown> | null | undefined): ExtraPocs {
  const out: ExtraPocs = {};
  for (const key of EXTRA_POC_KEYS) {
    const value = customFields?.[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim();
  }
  return out;
}

/** The additional information with the extra POCs replaced (other entries kept as they are). */
export function withExtraPocs(customFields: Record<string, string> | null | undefined, pocs: ExtraPocs): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(customFields ?? {})) if (!(EXTRA_POC_KEYS as readonly string[]).includes(key)) out[key] = value;
  for (const key of EXTRA_POC_KEYS) if (pocs[key]?.trim()) out[key] = pocs[key]!.trim();
  return out;
}

const WIDTH = 480;

/**
 * The POCs pop-up (owner 2026-12-11): opened by "+ Add More" (no extra POCs yet) or "Show All", next to the POC name. It floats over the
 * page under the contact block, centred and at most 480px wide, above the tiles beside it, without moving anything. POC 1 is the
 * lead's main POC. Each saved name reads "POC 2: Name" with edit and delete icons (double-click also edits); empty slots are text
 * fields. Save writes the changes; Cancel, ✕, Escape or a click outside close it without saving. Read-only for people who cannot edit.
 */
export default function PocListPopup({ anchor, mainPoc, initial, canEdit, onSave, onClose }: {
  anchor: RefObject<HTMLElement | null>;
  mainPoc: string;
  initial: ExtraPocs;
  canEdit: boolean;
  onSave: (pocs: ExtraPocs) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<ExtraPocs>(initial);
  const [editing, setEditing] = useState<Set<string>>(() => new Set(EXTRA_POC_KEYS.filter((key) => !initial[key])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(WIDTH, window.innerWidth - 24);
      const centre = rect.left + rect.width / 2;
      const left = Math.max(12, Math.min(centre - width / 2, window.innerWidth - width - 12));
      setPlace({ top: rect.bottom + 6, left, width });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [anchor]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (box.current && !box.current.contains(target) && !anchor.current?.contains(target)) onClose();
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("mousedown", outside);
    box.current?.querySelector<HTMLElement>("input, button")?.focus();
    return () => { document.removeEventListener("keydown", escape); document.removeEventListener("mousedown", outside); };
  }, [anchor, onClose]);

  const edit = (key: string) => { if (canEdit) setEditing((current) => new Set(current).add(key)); };
  const remove = (key: (typeof EXTRA_POC_KEYS)[number]) => { setValues((current) => ({ ...current, [key]: "" })); edit(key); };
  const save = async () => {
    setSaving(true); setError("");
    try { await onSave(values); onClose(); } catch (err) { setError(err instanceof Error && err.message ? err.message : "The POCs could not be saved."); } finally { setSaving(false); }
  };

  if (typeof document === "undefined" || !place) return null;
  return createPortal(
    <div ref={box} role="dialog" aria-modal="false" aria-label="POCs" className={styles["lead-poc-popup"]} style={{ top: place.top, left: place.left, width: place.width }}
      onDoubleClick={(event) => event.stopPropagation()}>
      <div className={styles["lead-poc-popup-head"]}>
        <span>POCs</span>
        <button type="button" className={styles["lead-poc-icon"]} aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>
      <div className={styles["lead-poc-popup-body"]}>
        <div className={styles["lead-poc-line"]}><span className={styles["lead-poc-key"]}>POC 1:</span><span className={styles["lead-poc-name"]}>{mainPoc || "—"}</span></div>
        {EXTRA_POC_KEYS.map((key) => {
          const value = values[key] ?? "";
          if (canEdit && editing.has(key)) {
            return (
              <label key={key} className={styles["lead-poc-line"]}>
                <span className={styles["lead-poc-key"]}>{key}:</span>
                <input className={`${ui["ui-input"]} ui-input-sm ${styles["lead-flex-1"]}`} value={value} maxLength={200} aria-label={key}
                  onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
              </label>
            );
          }
          if (!value) return null;
          return (
            <div key={key} className={styles["lead-poc-line"]} onDoubleClick={() => edit(key)}>
              <span className={styles["lead-poc-key"]}>{key}:</span>
              <span className={styles["lead-poc-name"]}>{value}</span>
              {canEdit && (
                <span className={styles["lead-poc-actions"]}>
                  <button type="button" className={styles["lead-poc-icon"]} aria-label={`Edit ${key}`} onClick={() => edit(key)}><Pencil size={14} /></button>
                  <button type="button" className={styles["lead-poc-icon"]} aria-label={`Delete ${key}`} onClick={() => remove(key)}><Trash2 size={14} /></button>
                </span>
              )}
            </div>
          );
        })}
        {error && <p role="alert" className={styles["lead-field-error-text"]}>{error}</p>}
      </div>
      <div className={styles["lead-poc-popup-foot"]}>
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${ui["ui-btn-sm"]}`} onClick={onClose}>{canEdit ? "Cancel" : "Close"}</button>
        {canEdit && <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${ui["ui-btn-sm"]}`} disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button>}
      </div>
    </div>,
    document.body,
  );
}
