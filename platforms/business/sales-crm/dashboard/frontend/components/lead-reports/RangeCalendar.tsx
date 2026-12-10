"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, ChevronDown } from "lucide-react";
import type { ReportDateValue } from "@apex/sales-crm-shared/api";
import styles from "../../styles/lead-reports.module.css";

/** "2026-12-23" for a local calendar day (never shifted through UTC). */
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseDay = (value: string | undefined) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long" });
const SHORT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "2-digit" });
const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const LONG = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" });
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** The days of one month laid out by week (null = a blank cell before the 1st). */
function monthCells(year: number, month: number): Array<Date | null> {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array.from({ length: first.getDay() }, () => null), ...Array.from({ length: days }, (_, i) => new Date(year, month, i + 1))];
}

/** "3 Dec 26 – 18 Dec 26", or "3 Dec 26 – choose To" while only From is chosen. */
export function rangeSummary(from?: string, to?: string): string {
  const f = parseDay(from);
  const t = parseDay(to);
  // Within one year the year is left out so the dates fit in the control: "3 Dec – 18 Dec"; across years "28 Dec 26 – 5 Jan 27".
  const sameYear = f && t && f.getFullYear() === t.getFullYear();
  const fmt = (d: Date) => (sameYear ? DAY_MONTH.format(d) : SHORT.format(d));
  return f && t ? `${fmt(f)} – ${fmt(t)}` : f ? `${SHORT.format(f)} – choose To` : "Choose dates";
}

/** Two months side by side. The first click is From, the second is To (a click before From starts again from it). */
function RangeMonths({ label, from, to, onPick }: { label: string; from?: string; to?: string; onPick: (next: { from?: string; to?: string }, done: boolean) => void }) {
  const start = parseDay(from) ?? new Date();
  const [anchor, setAnchor] = useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const fromDate = parseDay(from);
  const toDate = parseDay(to);
  const today = dayKey(new Date());
  const months = [anchor, new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)];
  const pick = (day: string) => {
    if (!from || to || day < from) onPick({ from: day, to: undefined }, false);
    else onPick({ from, to: day }, true);
  };
  return (
    <div className={styles.rangeCalendar}>
      <div className={styles.rangeHead}>
        <span className={!from || to ? styles.rangeActive : undefined}><CalendarDays size={14} aria-hidden="true" /> {fromDate ? SHORT.format(fromDate) : "Select From date"}</span>
        <span aria-hidden="true">-</span>
        <span className={from && !to ? styles.rangeActive : undefined}><CalendarDays size={14} aria-hidden="true" /> {toDate ? SHORT.format(toDate) : "Select To date"}</span>
      </div>
      <div className={styles.rangeMonths}>
        {months.map((month, index) => (
          <div key={dayKey(month)} className={styles.rangeMonth}>
            <div className={styles.rangeMonthHead}>
              {index === 0 ? <button type="button" className={styles.rangeNav} aria-label="Previous month" onClick={() => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1))}><ArrowLeft size={16} /></button> : <span />}
              <strong>{MONTH.format(month)} <span className={styles.rangeYear}>{String(month.getFullYear()).slice(2)}</span></strong>
              {index === 1 ? <button type="button" className={styles.rangeNav} aria-label="Next month" onClick={() => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1))}><ArrowRight size={16} /></button> : <span />}
            </div>
            <div className={styles.rangeGrid} role="grid" aria-label={`${MONTH.format(month)} ${month.getFullYear()}`}>
              {WEEKDAYS.map((day) => <span key={day} className={styles.rangeWeekday} aria-hidden="true">{day}</span>)}
              {monthCells(month.getFullYear(), month.getMonth()).map((date, i) => {
                if (!date) return <span key={`blank-${i}`} />;
                const key = dayKey(date);
                const edge = key === from || key === to;
                const inside = Boolean(from && to && key > from && key < to);
                return (
                  <button key={key} type="button" className={`${styles.rangeDay} ${edge ? styles.rangeEdge : ""} ${inside ? styles.rangeInside : ""} ${key === today ? styles.rangeToday : ""}`}
                    aria-pressed={edge} aria-label={LONG.format(date)} onClick={() => pick(key)}>
                    {date.getDate()}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A report date choice whose Custom range opens the two-month calendar straight away, in the same pop-up (owner 2026-12-09): no
 * second "Choose dates" box. The closed control shows the preset, or the chosen dates for a custom range. Past, current and future
 * dates can all be chosen.
 */
export default function DatePresetCalendar({ label, value, onChange, options, error, describedBy }: {
  label: string;
  value: ReportDateValue | undefined;
  onChange: (next: ReportDateValue) => void;
  options: ReadonlyArray<{ key: string; label: string }>;
  error?: string;
  describedBy?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"list" | "calendar">("list");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const preset = value?.preset ?? options[0]?.key;
  const close = (refocus = true) => { setOpen(false); if (refocus) triggerRef.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const shown = preset === "custom" ? rangeSummary(value?.from, value?.to) : options.find((option) => option.key === preset)?.label ?? "";
  const openPanel = () => { setView(preset === "custom" ? "calendar" : "list"); setOpen((current) => !current); };

  return (
    <div className={styles.rangeRoot} ref={rootRef}>
      <button ref={triggerRef} id={`${id}-trigger`} type="button" className={`${styles.control} ${styles.rangeTrigger}`} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${label}: ${shown}`} aria-invalid={error ? true : undefined} aria-describedby={describedBy} title={shown} onClick={openPanel}>
        {preset === "custom" && <CalendarDays size={15} aria-hidden="true" />}
        <span className={preset === "custom" ? styles.rangeDates : undefined}>{shown}</span>
        <ChevronDown size={15} aria-hidden="true" className={styles.rangeChevron} />
      </button>
      {open && view === "list" && (
        <div className={`${styles.rangePanel} ${styles.rangeList}`} role="listbox" aria-label={`${label} choices`}>
          {options.map((option) => (
            <button key={option.key} type="button" role="option" aria-selected={option.key === preset} className={styles.rangeOption}
              onClick={() => {
                if (option.key === "custom") { onChange({ preset: "custom", from: value?.from, to: value?.to }); setView("calendar"); return; }
                onChange({ preset: option.key });
                close();
              }}>
              <span>{option.label}</span>
              {option.key === preset && <Check size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
      {open && view === "calendar" && (
        <div className={styles.rangePanel} role="dialog" aria-label={`${label} calendar`}>
          <button type="button" className={styles.rangeBack} onClick={() => setView("list")}><ArrowLeft size={14} aria-hidden="true" /> Other choices</button>
          <RangeMonths label={label} from={value?.from} to={value?.to}
            onPick={(next, done) => { onChange({ preset: "custom", from: next.from, to: next.to }); if (done) close(); }} />
        </div>
      )}
    </div>
  );
}
