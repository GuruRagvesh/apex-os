"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import styles from "../styles/leads.module.css";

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

const WIDTH = 520;

/**
 * The POCs pop-up (owner 2026-12-11, layout 2026-12-14): opened by "+ Add More" / "Show All" next to the POC name. A white card titled
 * "POCs": POC 1 is the lead's main POC; POC 2 to POC 5 are text fields (clear one to delete it), one row each with a divider. Cancel and a
 * green Save (enabled once something changed) sit at the bottom right. Escape or a click outside close it without saving. People who
 * cannot edit see the saved names only. It is drawn on document.body, outside the CRM theme, so its colours do not depend on theme
 * variables (that is what left the old header, fields and buttons invisible).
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const changed = EXTRA_POC_KEYS.some((key) => (values[key] ?? "").trim() !== (initial[key] ?? "").trim());

  useLayoutEffect(() => {
    const measure = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(WIDTH, window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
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
    box.current?.querySelector<HTMLElement>("input")?.focus();
    return () => { document.removeEventListener("keydown", escape); document.removeEventListener("mousedown", outside); };
  }, [anchor, onClose]);

  const save = async () => {
    setSaving(true); setError("");
    try { await onSave(values); onClose(); } catch (err) { setError(err instanceof Error && err.message ? err.message : "The POCs could not be saved."); } finally { setSaving(false); }
  };

  if (typeof document === "undefined" || !place) return null;
  return createPortal(
    <div ref={box} role="dialog" aria-modal="false" aria-labelledby="lead-poc-popup-title" className={styles["lead-poc-popup"]} style={{ top: place.top, left: place.left, width: place.width }}
      onDoubleClick={(event) => event.stopPropagation()}>
      <h3 id="lead-poc-popup-title" className={styles["lead-poc-popup-title"]}>POCs</h3>
      <div className={styles["lead-poc-popup-body"]}>
        <div className={styles["lead-poc-line"]}><span className={styles["lead-poc-key"]}>POC 1:</span><span className={styles["lead-poc-name"]}>{mainPoc || "—"}</span></div>
        {EXTRA_POC_KEYS.map((key) => {
          const value = values[key] ?? "";
          if (canEdit) {
            return (
              <label key={key} className={styles["lead-poc-line"]}>
                <span className={styles["lead-poc-key"]}>{key}:</span>
                <input className={styles["lead-poc-input"]} value={value} maxLength={200} aria-label={key}
                  onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                  onKeyDown={(event) => { if (event.key === "Enter" && changed && !saving) void save(); }} />
              </label>
            );
          }
          if (!value) return null;
          return <div key={key} className={styles["lead-poc-line"]}><span className={styles["lead-poc-key"]}>{key}:</span><span className={styles["lead-poc-name"]}>{value}</span></div>;
        })}
        {error && <p role="alert" className={styles["lead-poc-error"]}>{error}</p>}
      </div>
      <div className={styles["lead-poc-popup-foot"]}>
        <button type="button" className={styles["lead-poc-cancel"]} onClick={onClose}>{canEdit ? "Cancel" : "Close"}</button>
        {canEdit && <button type="button" className={styles["lead-poc-save"]} disabled={saving || !changed} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button>}
      </div>
    </div>,
    document.body,
  );
}
