'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { pageRect, pageViewport } from '@apex/shared-utilities';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';

/** One created-date range, both ends 'yyyy-MM-dd' and inclusive. */
export type DateRange = { from: string; to: string };

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const dayAfter = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
};

/** Sorted, with touching or overlapping ranges joined into one. */
export function normalizeRanges(ranges: DateRange[]): DateRange[] {
  const sorted = ranges
    .filter((r) => DATE_ONLY.test(r.from) && DATE_ONLY.test(r.to))
    .map((r) => (r.from <= r.to ? r : { from: r.to, to: r.from }))
    .sort((a, b) => a.from.localeCompare(b.from));
  const out: DateRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.from <= dayAfter(last.to)) {
      if (r.to > last.to) last.to = r.to;
    } else out.push({ ...r });
  }
  return out;
}

const dayBefore = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

/** The ranges with these days taken out of them. */
export function removeDays(ranges: DateRange[], gone: DateRange): DateRange[] {
  return ranges.flatMap((r) => (r.to < gone.from || r.from > gone.to ? [r] : [
    ...(r.from < gone.from ? [{ from: r.from, to: dayBefore(gone.from) }] : []),
    ...(r.to > gone.to ? [{ from: dayAfter(gone.to), to: r.to }] : []),
  ]));
}

/** The URL's dateRanges value ('from..to;from..to') as ranges. */
export function parseDateRanges(value: string): DateRange[] {
  if (!value) return [];
  return normalizeRanges(value.split(';').map((piece) => {
    const [from, to = from] = piece.trim().split('..');
    return { from: (from ?? '').trim(), to: (to ?? '').trim() };
  }));
}

export const serializeDateRanges = (ranges: DateRange[]) => ranges.map((r) => (r.from === r.to ? r.from : `${r.from}..${r.to}`)).join(';');

/** The ranges a ticket filter holds: several in dateRanges, or one in dateFrom / dateTo. */
export function rangesFromFilter(dateFrom: string, dateTo: string, dateRanges: string): DateRange[] {
  const many = parseDateRanges(dateRanges);
  if (many.length) return many;
  if (dateFrom || dateTo) return [{ from: dateFrom || dateTo, to: dateTo || dateFrom }];
  return [];
}

const shortDay = (date: string, withYear: boolean) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTH_SHORT[m - 1]}${withYear ? ` ${y}` : ''}`;
};

/** Text for one range: "2026", "November 2026", "5 Nov", "1–10 Nov", "28 Oct – 3 Nov". */
function rangeLabel(r: DateRange, currentYear: number) {
  const year = r.from.slice(0, 4);
  if (r.from === `${year}-01-01` && r.to === `${year}-12-31`) return year;
  const month = r.from.slice(0, 7);
  if (r.from === `${month}-01` && r.to === `${month}-${pad2(lastDayOf(month))}`) {
    return `${MONTH_LONG[Number(month.slice(5)) - 1]} ${year}`;
  }
  const withYear = Number(year) !== currentYear || r.to.slice(0, 4) !== year;
  if (r.from === r.to) return shortDay(r.from, withYear);
  if (r.from.slice(0, 7) === r.to.slice(0, 7)) return `${Number(r.from.slice(8))}–${shortDay(r.to, withYear)}`;
  return `${shortDay(r.from, withYear)} – ${shortDay(r.to, withYear)}`;
}

function buttonLabel(ranges: DateRange[], currentYear: number) {
  if (!ranges.length) return 'Any time';
  if (ranges.length === 1) {
    const r = ranges[0];
    // A single day keeps its year, as the old filter showed it.
    if (r.from === r.to) return shortDay(r.from, true);
    return rangeLabel(r, currentYear);
  }
  const shown = ranges.slice(0, 2).map((r) => rangeLabel(r, currentYear)).join(', ');
  return ranges.length > 2 ? `${shown} +${ranges.length - 2}` : shown;
}

/**
 * Created-date filter (owner, 2026-11-25, canvas board 1b): step 1 picks a month
 * (or "Whole year"), step 2 its days. Drag across days to add a range, drag again
 * to add another — e.g. 1–10 and 15–20 leaves 11–14 out. Ranges show as chips
 * with ×; Apply filters, Clear empties. One range still travels as dateFrom /
 * dateTo, exactly like the old month filter.
 */
export type DatePreset = { id: string; label: string };

export function CreatedRangeFilter({
  ranges,
  onApply,
  label = 'Date',
  subject = 'tickets by created date',
  presets,
  activePreset,
  onPreset,
  emptyLabel,
  startMonth,
  allowFuture = false,
  weeks = false,
  triggerClassName,
}: {
  ranges: DateRange[];
  onApply: (ranges: DateRange[]) => void;
  label?: string;
  /** Words for the screen-reader label: "Filter <subject>". */
  subject?: string;
  /** Optional quick choices (Activity log: Today, Last 7 days…); picking one applies at once. */
  presets?: DatePreset[];
  activePreset?: string | null;
  onPreset?: (id: string) => void;
  /** Words on the button when no dates are picked (Calendar: "December 2026"). */
  emptyLabel?: string;
  /** 'yyyy-MM' the pop-up opens on when no dates are picked. */
  startMonth?: string;
  /** Days after today can be picked too. */
  allowFuture?: boolean;
  /** A "Week 1" button before each row of days, and clicking a picked day takes it out again. */
  weeks?: boolean;
  /** Replaces the button's own look; it then shows a calendar icon instead of the label. */
  triggerClassName?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  /** Phones: neither side has room, so the pop-up is moved left by this much. */
  const [shift, setShift] = useState<number | null>(null);
  const [step, setStep] = useState<'months' | 'days'>('months');
  const [draft, setDraft] = useState<DateRange[]>(ranges);
  const [drag, setDrag] = useState<{ anchor: string; over: string } | null>(null);
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const today = `${thisMonth}-${pad2(now.getDate())}`;
  const thisYear = now.getFullYear();
  const maxMonth = allowFuture ? '9999-12' : thisMonth;
  const maxYear = allowFuture ? 9999 : thisYear;
  const maxDay = allowFuture ? '9999-12-31' : today;
  const firstMonth = ranges[0]?.from.slice(0, 7) || startMonth || thisMonth;
  const [viewYear, setViewYear] = useState(Number(firstMonth.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(firstMonth);
  const active = ranges.length > 0;

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const toggle = () => {
    if (!open) {
      // Open towards whichever side has room, so the pop-up never leaves the screen.
      const rect = rootRef.current ? pageRect(rootRef.current) : null;
      const screenWidth = pageViewport().width;
      const width = Math.min(320, screenWidth - 32);
      setAlignRight(Boolean(rect && rect.left + 336 > screenWidth));
      setShift(rect && rect.left + 336 > screenWidth && rect.right - width < 0 ? screenWidth - 16 - width - rect.left : null);
      setStep('months');
      setDraft(ranges);
      setDrag(null);
      setViewYear(Number(firstMonth.slice(0, 4)));
      setViewMonth(firstMonth);
    }
    setOpen((value) => !value);
  };
  const apply = (next: DateRange[]) => { onApply(normalizeRanges(next)); setOpen(false); };
  const addRange = (r: DateRange) => setDraft((current) => normalizeRanges([...current, r]));
  const removeRange = (r: DateRange) => setDraft((current) => current.filter((x) => x.from !== r.from || x.to !== r.to));

  const [vy, vm] = viewMonth.split('-').map(Number);
  const daysInMonth = new Date(vy, vm, 0).getDate();
  const lead = new Date(vy, vm - 1, 1).getDay();
  const shiftView = (delta: number) => {
    const d = new Date(vy, vm - 1 + delta, 1);
    setViewMonth(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  };
  const nextViewMonth = (() => { const d = new Date(vy, vm, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; })();

  // Drag across days (mouse, pen or finger). The day under the pointer is read
  // from the point itself, so a finger dragging across the grid works too.
  const dayAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-day]') as HTMLElement | null;
    const date = el?.dataset.day;
    return date && date <= maxDay ? date : null;
  };
  const onGridDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const date = dayAt(e.clientX, e.clientY);
    if (!date) return;
    e.preventDefault();
    setDrag({ anchor: date, over: date });
  };
  const onGridMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const date = dayAt(e.clientX, e.clientY);
    if (date && date !== drag.over) setDrag({ ...drag, over: date });
  };
  const finishDrag = () => {
    if (!drag) return;
    const [from, to] = drag.anchor <= drag.over ? [drag.anchor, drag.over] : [drag.over, drag.anchor];
    // With weeks on, one click on a picked day takes it out, so days can be dropped from a picked week.
    if (weeks && from === to && inDraft(from)) setDraft((current) => removeDays(current, { from, to }));
    else addRange({ from, to });
    setDrag(null);
  };
  useEffect(() => {
    if (!drag) return;
    const end = () => finishDrag();
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); };
  });

  const dragRange = drag ? (drag.anchor <= drag.over ? { from: drag.anchor, to: drag.over } : { from: drag.over, to: drag.anchor }) : null;
  const inDraft = (date: string) => draft.some((r) => date >= r.from && date <= r.to);
  const edgeOf = (date: string) => {
    const r = (dragRange && date >= dragRange.from && date <= dragRange.to) ? dragRange : draft.find((x) => date >= x.from && date <= x.to);
    return r ? { start: date === r.from, end: date === r.to } : null;
  };
  const monthHasRange = (month: string) => draft.some((r) => r.from.slice(0, 7) <= month && r.to.slice(0, 7) >= month);
  const changed = serializeDateRanges(normalizeRanges(draft)) !== serializeDateRanges(ranges);

  const navBtn = 'inline-flex h-8 w-8 items-center justify-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40';
  const textBtn = 'inline-flex h-8 items-center gap-1 rounded-[12px] px-1 text-[14px] font-semibold text-[var(--accent)] hover:underline';
  const outlineBtn = 'inline-flex h-8 items-center rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50';
  const fillBtn = 'inline-flex h-8 items-center rounded-[12px] bg-[var(--accent)] px-3 text-[14px] font-semibold text-[#FFFFFF] disabled:cursor-not-allowed disabled:opacity-50';
  /** The Sunday to Saturday week a row of days belongs to; the first and last can reach into the next month. */
  const weekOf = (row: number): DateRange => {
    const day = (n: number) => new Date(Date.UTC(vy, vm - 1, n)).toISOString().slice(0, 10);
    const first = row * 7 + 1 - lead;
    return { from: day(first), to: day(first + 6) };
  };
  const weekPicked = (w: DateRange) => draft.some((r) => r.from <= w.from && r.to >= w.to);
  const toggleWeek = (w: DateRange) => (weekPicked(w) ? setDraft((current) => removeDays(current, w)) : addRange(w));
  const presetLabel = !ranges.length && activePreset ? presets?.find((p) => p.id === activePreset)?.label : undefined;
  const shownLabel = presetLabel ?? (!ranges.length && emptyLabel ? emptyLabel : buttonLabel(ranges, thisYear));

  const chips = draft.length > 0 && (
    <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Picked ranges">
      {draft.map((r) => (
        <span key={`${r.from}${r.to}`} className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--accent)] pl-2.5 pr-1 text-[12px] font-semibold text-[#FFFFFF]">
          {rangeLabel(r, thisYear)}
          <button type="button" onClick={() => removeRange(r)} className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-[rgba(255,255,255,.2)]" aria-label={`Remove ${rangeLabel(r, thisYear)}`}>
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </span>
      ))}
    </div>
  );

  const footer = (extra: ReactNode) => (
    <div className="-mx-3 -mb-3 mt-3 flex items-center gap-2 rounded-b-[20px] border-t border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2">
      {extra}
      <span className="flex-1" />
      <button type="button" className={outlineBtn} onClick={() => setDraft([])} disabled={!draft.length}>Clear</button>
      <button type="button" className={fillBtn} onClick={() => apply(draft)} disabled={!changed}>Apply</button>
    </div>
  );

  return (
    <div ref={rootRef} className="relative max-w-full">
      <button
        type="button"
        onClick={toggle}
        className={triggerClassName ?? 'inline-flex h-8 max-w-full items-center gap-2 rounded-[12px] border bg-[var(--surface-card)] px-3 text-[14px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]'}
        style={triggerClassName ? undefined : { borderColor: active || open ? 'var(--accent)' : 'var(--border-primary)' }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Filter ${subject}: ${shownLabel}`}
        title={active ? ranges.map((r) => (r.from === r.to ? r.from : `${r.from} to ${r.to}`)).join(', ') : `Filter ${subject}`}
      >
        {triggerClassName ? <CalendarDays size={16} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
          : <span className="text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]">{label}</span>}
        <span className="min-w-0 max-w-[220px] truncate whitespace-nowrap">{shownLabel}</span>
        <ChevronDown size={16} strokeWidth={1.8} className={`shrink-0 ${triggerClassName ? '' : 'text-[var(--text-secondary)]'}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          className={`absolute top-full z-30 mt-2 w-[320px] max-w-[calc(100vw-32px)] rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3 shadow-[0_16px_40px_rgba(0,11,43,.16)] ${alignRight ? 'right-0' : 'left-0'}`}
          style={shift === null ? undefined : { left: shift, right: 'auto' }}
          role="dialog"
          data-dropdown-panel=""
          aria-label={step === 'months' ? 'Choose month' : 'Choose days'}
        >
          {step === 'months' ? (
            <>
              {presets && presets.length > 0 && <div className="mb-3 flex flex-wrap gap-1.5 border-b border-[var(--border-primary)] pb-3" role="group" aria-label="Quick choices">
                {presets.map((p) => {
                  const on = !ranges.length && activePreset === p.id && !draft.length;
                  return <button key={p.id} type="button" aria-pressed={on} onClick={() => { onPreset?.(p.id); setOpen(false); }}
                    className="inline-flex h-7 items-center rounded-full border px-3 text-[12px] font-semibold transition-colors"
                    style={on ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: '#FFFFFF' } : { borderColor: 'var(--border-primary)', color: 'var(--text-primary)' }}>{p.label}</button>;
                })}
              </div>}
              <div className="mb-3 grid grid-cols-[32px_1fr_32px] items-center gap-2">
                <button type="button" className={navBtn} onClick={() => setViewYear((y) => y - 1)} aria-label="Previous year"><ChevronLeft size={16} strokeWidth={1.8} /></button>
                <strong className="text-center text-[14px] font-bold text-[var(--text-primary)]">{viewYear}</strong>
                <button type="button" className={navBtn} onClick={() => setViewYear((y) => y + 1)} disabled={viewYear >= maxYear} aria-label="Next year"><ChevronRight size={16} strokeWidth={1.8} /></button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {MONTH_SHORT.map((name, index) => {
                  const value = `${viewYear}-${pad2(index + 1)}`;
                  const pressed = monthHasRange(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      disabled={value > maxMonth}
                      aria-pressed={pressed}
                      onClick={() => { setViewMonth(value); setStep('days'); }}
                      className="h-8 rounded-[12px] border text-[14px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                      style={pressed
                        ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: '#FFFFFF' }
                        : { backgroundColor: 'var(--surface-card)', borderColor: 'var(--accent)', color: 'var(--accent)' }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              {chips}
              {footer(<button type="button" className={textBtn} onClick={() => addRange({ from: `${viewYear}-01-01`, to: `${viewYear}-12-31` })}>Whole year</button>)}
            </>
          ) : (
            <>
              <button type="button" className={`${textBtn} mb-1`} onClick={() => { setStep('months'); setViewYear(vy); }}>
                <ChevronLeft size={16} strokeWidth={1.8} aria-hidden="true" />All months
              </button>
              <div className="mb-3 grid grid-cols-[32px_1fr_32px] items-center gap-2">
                <button type="button" className={navBtn} onClick={() => shiftView(-1)} aria-label="Previous month"><ChevronLeft size={16} strokeWidth={1.8} /></button>
                <strong className="text-center text-[14px] font-bold text-[var(--text-primary)]">{MONTH_LONG[vm - 1]} {vy}</strong>
                <button type="button" className={navBtn} onClick={() => shiftView(1)} disabled={nextViewMonth > maxMonth} aria-label="Next month"><ChevronRight size={16} strokeWidth={1.8} /></button>
              </div>
              <div className={`grid gap-y-1 text-center ${weeks ? 'grid-cols-[60px_repeat(7,minmax(0,1fr))]' : 'grid-cols-7'}`}>
                {weeks && <span aria-hidden="true" />}
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                  <span key={`h${i}`} className="text-[12px] font-bold leading-4 text-[var(--text-secondary)]">{d}</span>
                ))}
              </div>
              <div
                className={`mt-1 grid select-none gap-y-1 text-center ${weeks ? 'grid-cols-[60px_repeat(7,minmax(0,1fr))]' : 'grid-cols-7'}`}
                style={{ touchAction: 'none' }}
                onPointerDown={onGridDown}
                onPointerMove={onGridMove}
              >
                {weeks && Array.from({ length: Math.ceil((lead + daysInMonth) / 7) }, (_, row) => {
                  const w = weekOf(row);
                  const on = weekPicked(w);
                  return (
                    <button key={`w${row}`} type="button" aria-pressed={on} aria-label={`Week ${row + 1}, ${rangeLabel(w, thisYear)}`} title={rangeLabel(w, thisYear)}
                      onClick={() => toggleWeek(w)}
                      className="mr-1.5 h-8 rounded-[12px] border text-[12px] font-semibold transition-colors hover:border-[var(--accent)]"
                      style={{ gridColumn: 1, gridRow: row + 1, ...(on ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: '#FFFFFF' } : { borderColor: 'var(--border-primary)', color: 'var(--accent)' }) }}>
                      Week {row + 1}
                    </button>
                  );
                })}
                {!weeks && Array.from({ length: lead }, (_, i) => <i key={`b${i}`} />)}
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const date = `${viewMonth}-${pad2(i + 1)}`;
                  const inDrag = Boolean(dragRange && date >= dragRange.from && date <= dragRange.to);
                  const picked = inDrag || inDraft(date);
                  const edge = picked ? edgeOf(date) : null;
                  const strong = Boolean(edge && (edge.start || edge.end));
                  const radius = edge ? `${edge.start ? 12 : 0}px ${edge.end ? 12 : 0}px ${edge.end ? 12 : 0}px ${edge.start ? 12 : 0}px` : '12px';
                  return (
                    <button
                      key={date}
                      type="button"
                      data-day={date}
                      disabled={date > maxDay}
                      aria-pressed={picked}
                      aria-label={`${i + 1} ${MONTH_LONG[vm - 1]} ${vy}`}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        if (weeks && inDraft(date)) setDraft((current) => removeDays(current, { from: date, to: date }));
                        else addRange({ from: date, to: date });
                      }}
                      className="h-8 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                      style={{ ...(weeks ? { gridColumn: ((lead + i) % 7) + 2, gridRow: Math.floor((lead + i) / 7) + 1 } : null), ...(picked
                        ? { backgroundColor: strong ? 'var(--accent)' : 'var(--apex-brand-soft, rgba(24,70,139,.12))', color: strong ? '#FFFFFF' : 'var(--text-primary)', fontWeight: 700, borderRadius: radius }
                        : date === today ? { boxShadow: 'inset 0 0 0 1px var(--accent)', color: 'var(--accent)', borderRadius: 12 } : { borderRadius: 12 }) }}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              {chips}
              {footer(<button type="button" className={textBtn} onClick={() => addRange({ from: `${viewMonth}-01`, to: `${viewMonth}-${pad2(daysInMonth)}` })}>Whole month</button>)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
