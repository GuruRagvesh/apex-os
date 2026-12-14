"use client";

import { useEffect, useRef, useState } from "react";
import { LEAD_SOURCE_CHOICES } from "../../shared/types/lead-sources";
import styles from "../styles/leads.module.css";

const normal = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
const split = (value: string | null | undefined) => (value ?? "").split(",").map((part) => part.trim()).filter(Boolean);

/**
 * Lead Source on the lead details page (owner 2026-12-11): the same fixed list as Add Lead, no custom values. A source the lead
 * already holds that is not on the list (an older value such as "Self Source") shows ticked at the end so it can be unticked; it
 * cannot be added back once removed. The value stays the stored comma separated text.
 */
export default function LeadSourcePicker({ value, onChange, className }: { value: string | null | undefined; onChange: (value: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [legacy] = useState(() => split(value).filter((part) => !LEAD_SOURCE_CHOICES.some((choice) => normal(choice) === normal(part))));
  const box = useRef<HTMLDivElement>(null);
  const chosen = split(value);
  const has = (option: string) => chosen.some((part) => normal(part) === normal(option));
  const options = [...LEAD_SOURCE_CHOICES, ...legacy];
  const toggle = (option: string) => {
    const next = has(option) ? chosen.filter((part) => normal(part) !== normal(option)) : [...chosen, option];
    // Keep the list order, so the stored text reads the same whichever order the boxes were ticked in.
    onChange(options.filter((choice) => next.some((part) => normal(part) === normal(choice))).join(", "));
  };
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", escape); };
  }, [open]);
  return (
    <div ref={box} className={`${styles["lead-multiselect"]} ${className ?? ""}`}>
      <button type="button" className={styles["lead-multiselect-trigger"]} onClick={() => setOpen((current) => !current)} aria-expanded={open} aria-label="Lead Source">
        <span className={chosen.length ? styles["lead-multiselect-value"] : styles["lead-multiselect-placeholder"]}>{chosen.length ? chosen.join(", ") : "Select lead source"}</span>
        <span className={styles["lead-multiselect-chevron"]}>v</span>
      </button>
      {open && (
        <div className={styles["lead-multiselect-menu"]}>
          {options.map((option) => (
            <label className={styles["lead-checkbox-option"]} key={option}>
              <input type="checkbox" checked={has(option)} onChange={() => toggle(option)} />
              <span>{option}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
