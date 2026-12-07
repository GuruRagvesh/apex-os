"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { DashboardSectionFilters } from "@apex/sales-crm-shared";
import { withCalendarRanges } from "../lib/dashboard-url";
import styles from "../styles/sales-analytics.module.css";

type Range = { from: string; to: string };
type Pick = Range & { id: string; kind: "month" | "week" | "custom" | "preset" };
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (year: number, month: number, day = 1) => new Date(Date.UTC(year, month, day));
const monthEnd = (year: number, month: number) => iso(utc(year, month + 1, 0));
const addDays = (value: string, days: number) => { const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return iso(date); };
const monthRange = (fy: number, index: number): Range => {
  const month = (index + 3) % 12;
  const year = fy + (index >= 9 ? 1 : 0);
  return { from: iso(utc(year, month)), to: monthEnd(year, month) };
};
const parse = (value?: string): Range[] => value?.split(",").flatMap((part) => {
  const [from, to] = part.split(":");
  return from && to ? [{ from, to }] : [];
}) ?? [];
const serialize = (ranges: Range[]) => normalize(ranges).map(({ from, to }) => `${from}:${to}`).join(",");
function normalize(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))) {
    const previous = out.at(-1);
    if (previous && range.from <= addDays(previous.to, 1)) previous.to = previous.to > range.to ? previous.to : range.to;
    else out.push({ ...range });
  }
  return out;
}
function removeRange(picks: Pick[], target: Range): Pick[] {
  const out: Pick[] = [];
  for (const pick of picks) {
    if (pick.to < target.from || pick.from > target.to) { out.push(pick); continue; }
    if (pick.from < target.from) out.push({ ...pick, id: `${pick.id}-before`, to: addDays(target.from, -1) });
    if (pick.to > target.to) out.push({ ...pick, id: `${pick.id}-after`, from: addDays(target.to, 1) });
  }
  return out;
}
const financialYear = (date = new Date()) => date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
const displayDate = (value: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
const displayShortDate = (value: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

export function defaultCalendarRange(now = new Date()): string {
  const year = now.getFullYear();
  const month = now.getMonth();
  const start = utc(year, month);
  const today = utc(year, month, now.getDate());
  return `${iso(start)}:${iso(today)}`;
}

export function calendarRangeFromFilters(filters: DashboardSectionFilters, now = new Date()): string {
  if (filters.ranges) return filters.ranges;
  if (filters.from && filters.to) return `${filters.from}:${filters.to}`;
  if (filters.month) {
    const [year, month] = filters.month.split('-').map(Number);
    return `${filters.month}-01:${monthEnd(year, month - 1)}`;
  }
  if (filters.period) {
    if (filters.period === 'all') return `2000-01-01:${iso(now)}`;
    const today = iso(now);
    if (filters.period === 'today') return `${today}:${today}`;
    if (filters.period === 'week') {
      const start = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
      start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
      return `${iso(start)}:${today}`;
    }
    const year = now.getFullYear();
    if (filters.period === 'year') return `${year}-01-01:${today}`;
    if (filters.period === 'quarter') {
      const month = Math.floor(now.getMonth() / 3) * 3;
      return `${iso(utc(year, month))}:${today}`;
    }
    return `${iso(utc(year, now.getMonth()))}:${today}`;
  }
  return defaultCalendarRange(now);
}

function weeksOfMonth(range: Range): Pick[] {
  const first = new Date(`${range.from}T00:00:00Z`);
  const last = new Date(`${range.to}T00:00:00Z`);
  const weeks: Pick[] = [];
  const targetYear = first.getUTCFullYear();
  const targetMonth = first.getUTCMonth();
  const firstWeekday = first.getUTCDay();
  let monday = new Date(first);
  monday.setUTCDate(first.getUTCDate() - ((firstWeekday + 6) % 7));
  while (monday <= last) {
    const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
    const thursday = new Date(monday); thursday.setUTCDate(monday.getUTCDate() + 3);
    if (thursday.getUTCFullYear() === targetYear && thursday.getUTCMonth() === targetMonth) {
      const from = iso(monday);
      const to = iso(sunday);
      weeks.push({ id: `week-${from}`, kind: "week", from, to });
    }
    monday = new Date(monday); monday.setUTCDate(monday.getUTCDate() + 7);
  }
  return weeks;
}

function summary(ranges: Range[]): string {
  const normalized = normalize(ranges);
  if (!normalized.length) return "Last month";
  if (normalized.length === 1) {
    const range = normalized[0];
    const start = new Date(`${range.from}T00:00:00Z`);
    if (range.from.endsWith("-01") && range.to === monthEnd(start.getUTCFullYear(), start.getUTCMonth())) {
      return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(start);
    }
    return `${displayDate(range.from)} – ${displayDate(range.to)}`;
  }
  return `${normalized.length} periods selected`;
}

export default function DateRangePicker({ filters, onChange }: { filters: DashboardSectionFilters; onChange: (next: DashboardSectionFilters) => void }) {
  const currentRanges = useMemo(() => parse(calendarRangeFromFilters(filters)), [filters]);
  const [open, setOpen] = useState(false);
  const [fy, setFy] = useState(financialYear());
  const [draft, setDraft] = useState<Pick[]>(() => currentRanges.map((range, index) => ({ ...range, id: `saved-${index}`, kind: "preset" })));
  const [focusMonth, setFocusMonth] = useState(0);
  const [monthAnchor, setMonthAnchor] = useState<number | null>(null);
  const [weekAnchor, setWeekAnchor] = useState<number | null>(null);
  const [custom, setCustom] = useState<Range>({ from: "", to: "" });
  const root = useRef<HTMLDivElement>(null);
  const months = useMemo(() => MONTHS.map((label, index) => ({ label, index, ...monthRange(fy, index) })), [fy]);
  const weeks = useMemo(() => weeksOfMonth(months[focusMonth]), [months, focusMonth]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);

  const begin = () => {
    setDraft(currentRanges.map((range, index) => ({ ...range, id: `saved-${index}`, kind: "preset" })));
    setOpen((value) => !value);
  };
  const pickItems = (items: Pick[], index: number, event: MouseEvent, anchor: number | null, setAnchor: (value: number) => void) => {
    const item = items[index];
    if (event.shiftKey && anchor !== null) {
      const [start, end] = [anchor, index].sort((a, b) => a - b);
      const selected = items.slice(start, end + 1);
      setDraft(event.ctrlKey || event.metaKey ? [...draft, ...selected] : selected);
    } else if (event.ctrlKey || event.metaKey) {
      const covered = draft.some((pick) => pick.from <= item.from && pick.to >= item.to);
      setDraft(covered ? removeRange(draft, item) : [...draft, item]);
      setAnchor(index);
    } else {
      setDraft([item]);
      setAnchor(index);
    }
  };
  const preset = (kind: "last" | "three" | "six" | "fy" | "last-fy" | "all") => {
    const now = new Date();
    if (kind === "all") return setDraft([{ id: kind, kind: "preset", from: "2000-01-01", to: iso(now) }]);
    const currentFy = financialYear(now);
    if (kind === "fy" || kind === "last-fy") {
      const year = currentFy - (kind === "last-fy" ? 1 : 0);
      return setDraft([{ id: kind, kind: "preset", from: `${year}-04-01`, to: `${year + 1}-03-31` }]);
    }
    const count = kind === "last" ? 1 : kind === "three" ? 3 : 6;
    const result: Pick[] = [];
    for (let offset = count; offset >= 1; offset--) {
      const date = utc(now.getFullYear(), now.getMonth() - offset);
      result.push({ id: `${kind}-${offset}`, kind: "preset", from: iso(date), to: monthEnd(date.getUTCFullYear(), date.getUTCMonth()) });
    }
    setDraft(result);
  };
  const apply = () => {
    const value = serialize(draft);
    if (!value) return;
    onChange(withCalendarRanges(filters, value));
    setOpen(false);
  };
  const selected = (range: Range) => draft.some((pick) => pick.from <= range.from && pick.to >= range.to);

  return (
    <div className={styles.datePicker} ref={root}>
      <label>Date range
        <button type="button" className={styles.dateTrigger} onClick={begin} aria-haspopup="dialog" aria-expanded={open}>
          <CalendarDays size={15} aria-hidden="true" /><span>{summary(currentRanges)}</span>
        </button>
      </label>
      {open && <div className={styles.datePopover} role="dialog" aria-label="Choose report date ranges">
        <aside className={styles.quickPicks} aria-label="Quick picks">
          <strong>Quick pick</strong>
          {[['last', 'Last month'], ['three', 'Last 3 months'], ['six', 'Last 6 months'], ['fy', 'This financial year'], ['last-fy', 'Last financial year'], ['all', 'All time']] .map(([key, label]) =>
            <button type="button" key={key} onClick={() => preset(key as Parameters<typeof preset>[0])}>{label}</button>)}
          <button type="button" onClick={() => setDraft([])}>Custom</button>
        </aside>
        <div className={styles.calendarPanel}>
          <div className={styles.calendarHeader}>
            <button type="button" aria-label="Previous financial year" onClick={() => setFy((value) => value - 1)}><ChevronLeft size={17} /></button>
            <strong>FY {fy}–{String(fy + 1).slice(-2)}</strong>
            <button type="button" aria-label="Next financial year" onClick={() => setFy((value) => value + 1)}><ChevronRight size={17} /></button>
          </div>
          <div className={styles.monthGrid} aria-label="Months">
            {months.map((month) => <div key={month.label} className={styles.monthCell}>
              <button type="button" className={selected(month) ? styles.calendarSelected : ""} onClick={(event) => { setFocusMonth(month.index); pickItems(months.map((item) => ({ ...item, id: `month-${item.from}`, kind: "month" })), month.index, event, monthAnchor, setMonthAnchor); }}>{month.label}</button>
              <button type="button" className={styles.weekOpen} aria-label={`Choose weeks in ${month.label}`} onClick={() => setFocusMonth(month.index)}>Weeks</button>
            </div>)}
          </div>
          <div className={styles.weekPanel}>
            <strong>Weeks in {months[focusMonth].label}</strong>
            <div className={styles.weekGrid}>{weeks.map((week, index) => <button type="button" key={week.id} className={selected(week) ? styles.calendarSelected : ""} onClick={(event) => pickItems(weeks, index, event, weekAnchor, setWeekAnchor)}>
              W{index + 1}<small>{displayShortDate(week.from)}–{displayShortDate(week.to)}</small>
            </button>)}</div>
          </div>
          <div className={styles.customDates}>
            <label>From<input type="date" value={custom.from} onChange={(event) => setCustom({ ...custom, from: event.target.value })} /></label>
            <label>To<input type="date" value={custom.to} min={custom.from || undefined} onChange={(event) => setCustom({ ...custom, to: event.target.value })} /></label>
            <button type="button" disabled={!custom.from || !custom.to || custom.from > custom.to} onClick={() => setDraft([{ ...custom, id: "custom", kind: "custom" }])}>Use dates</button>
          </div>
          <p className={styles.selectionSummary}>{summary(draft)} · Ctrl selects separate periods · Shift selects a continuous range</p>
          <footer className={styles.calendarActions}><button type="button" onClick={() => setOpen(false)}>Cancel</button><button type="button" className={styles.calendarApply} onClick={apply} disabled={!draft.length}>Apply</button></footer>
        </div>
      </div>}
    </div>
  );
}
