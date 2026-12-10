"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import styles from "../../styles/lead-reports.module.css";

/** "Cold → Level 2", "Cold, Level 1 → any", or "Any stage" (no stage is ticked on either side). */
export function stageRangeSummary(from?: string[], to?: string[]): string {
  const side = (values?: string[]) => (values?.length ? values.join(", ") : "any");
  return !from?.length && !to?.length ? "Any stage" : `${side(from)} → ${side(to)}`;
}

/**
 * Lead Stage From → To in one pop-up (owner 2026-12-09): both stage lists side by side, any number ticked on each side. The choice
 * goes into the form at once; Build Report fetches the data. Nothing ticked on a side = any stage on that side.
 */
export default function StageRangePicker({ stages, from, to, onChange, error }: {
  stages: readonly string[];
  from?: string[];
  to?: string[];
  onChange: (next: { stageFrom?: string[]; stageTo?: string[] }) => void;
  error?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const shown = stageRangeSummary(from, to);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  // Keep the ticks in the system's stage order.
  const toggle = (values: string[] | undefined, stage: string) => {
    const next = new Set(values ?? []);
    if (next.has(stage)) next.delete(stage); else next.add(stage);
    const ordered = stages.filter((value) => next.has(value));
    return ordered.length ? ordered : undefined;
  };

  const column = (side: "From" | "To", values: string[] | undefined, set: (next: string[] | undefined) => void) => (
    <fieldset className={styles.stagePickColumn}>
      <legend className={styles.stagePickLegend}>Stage {side}</legend>
      <label className={styles.stagePickOption}>
        <input type="checkbox" data-multiselect checked={!values?.length} onChange={() => set(undefined)} aria-label={`${side}: any stage`} />
        <span>Any</span>
      </label>
      {stages.map((stage) => (
        <label key={stage} className={styles.stagePickOption}>
          <input type="checkbox" data-multiselect checked={Boolean(values?.includes(stage))} onChange={() => set(toggle(values, stage))} aria-label={`${side}: ${stage}`} />
          <span>{stage}</span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <div className={styles.rangeRoot} ref={rootRef}>
      <button ref={triggerRef} id={`${id}-trigger`} type="button" className={`${styles.control} ${styles.rangeTrigger}`} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`Lead Stage: ${shown}`} aria-invalid={error ? true : undefined} title={shown} onClick={() => setOpen((current) => !current)}>
        <span className={styles.stagePickShown}>{shown}</span>
        <ChevronDown size={15} aria-hidden="true" className={styles.rangeChevron} />
      </button>
      {open && (
        <div className={`${styles.rangePanel} ${styles.stagePickPanel}`} role="dialog" aria-label="Lead Stage From → To">
          <div className={styles.stagePickColumns}>
            {column("From", from, (stageFrom) => onChange({ stageFrom, stageTo: to }))}
            <ArrowRight size={18} aria-hidden="true" className={styles.stagePickArrow} />
            {column("To", to, (stageTo) => onChange({ stageFrom: from, stageTo }))}
          </div>
          <div className={styles.stagePickFoot}>
            <button type="button" className={styles.rangeBack} onClick={() => onChange({ stageFrom: undefined, stageTo: undefined })}>Clear</button>
            <button type="button" className={styles.stagePickDone} onClick={() => { setOpen(false); triggerRef.current?.focus(); }}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
