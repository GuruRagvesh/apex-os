'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, Clock, Sunrise, X } from 'lucide-react';
import { useAuthStore } from '@apex/core-identity';
import { leaveApi } from '@apex/workforce-leave/api';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { CreatedRangeFilter, parseDateRanges, serializeDateRanges, type PickedDateRange } from '@apex/shared-ui';
import { pageRect } from '@apex/shared-utilities';
import {
  addDays, addMonths, barWords, buildItems, clock, companyToday, cursorFor, dayNumber, daysFrom, DAY_SHORT, fullDate, inRanges, itemsOn, layoutHours, layoutWeek,
  longDay, periodLabel, shortDay, timeWords, viewForPick, visibleDays, weekStart,
  type CalendarItem, type CalendarViewName, type ItemKind,
} from '../calendar-model';
import s from './calendar.module.css';

const VIEWS: { id: CalendarViewName; label: string }[] = [{ id: 'month', label: 'Month' }, { id: 'week', label: 'Week' }, { id: 'list', label: 'List' }];
const COLOURS: [ItemKind, string][] = [
  ['open', 'Ticket planned, not started'], ['prog', 'Ticket in progress'], ['rev', 'Ticket under review'], ['done', 'Ticket done or closed'],
  ['due', 'Ticket due that day'], ['late', 'Ticket overdue'], ['me', 'My leave'], ['off', 'A colleague on leave'],
];
/** Rows of bars that fit in one month square. */
const LANES = 3;
const HOUR = 52;
const PAGE = 200;

/** Every page of a list, so a busy month is never cut short. */
async function loadAll(load: (page: number) => Promise<any>, key: string): Promise<any[]> {
  const first = await load(1);
  if (!first) throw new Error('Calendar items could not be loaded');
  const pages = Math.max(1, Number(first.totalPages) || 1);
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => load(i + 2)));
  const byId = new Map<string, any>();
  [first, ...rest].forEach((page) => (page?.[key] ?? (Array.isArray(page) ? page : [])).forEach((row: any) => byId.set(row.id, row)));
  return [...byId.values()];
}

const Mark = ({ kind }: { kind: ItemKind }) => (kind === 'me' || kind === 'off' ? <Sunrise size={13} strokeWidth={2} aria-hidden="true" />
  : kind === 'due' || kind === 'late' ? <Clock size={13} strokeWidth={2} aria-hidden="true" />
    : <i className={s.dot} aria-hidden="true" />);
const Word = ({ item }: { item: CalendarItem }) => <span className={`${s.word} ${s[item.kind]}`}><Mark kind={item.kind} />{item.word}</span>;
/** The whole story of an item, for hover text and screen readers. */
const story = (item: CalendarItem) => ({
  title: item.code ? `${item.code} · ${item.title}` : item.title,
  when: `${item.start === item.end ? shortDay(item.start) : `${shortDay(item.start)} – ${shortDay(item.end)}`}, ${timeWords(item)} · ${item.word}`,
});

type TipHandlers = (item: CalendarItem) => { onMouseEnter: (e: { currentTarget: HTMLElement }) => void; onFocus: (e: { currentTarget: HTMLElement }) => void; onMouseLeave: () => void; onBlur: () => void };

function BarLink({ item, tip, style, className = '' }: { item: CalendarItem; tip?: TipHandlers; style?: CSSProperties; className?: string }) {
  const { title, when } = story(item);
  return (
    <Link href={item.href} className={`${s.bar} ${s[item.kind]} ${className}`} style={style} aria-label={`${title}, ${when}`} {...tip?.(item)}>
      <Mark kind={item.kind} />
      {item.from !== undefined && <small>{clock(item.from, true)}</small>}
      <span>{barWords(item)}</span>
    </Link>
  );
}

/** Room for seven columns of words? By width alone (not useIsPhone, which needs a touch screen), so a narrow laptop window gets the phone layout too. */
const NARROW = '(max-width: 639px)';
const watchNarrow = (onChange: () => void) => {
  const media = window.matchMedia?.(NARROW);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
};
const useNarrow = () => useSyncExternalStore(watchNarrow, () => Boolean(window.matchMedia?.(NARROW).matches), () => false);

/** Closes on Escape and on a click outside. */
function useClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) latest.current(); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current(); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return ref;
}

function Colours() {
  const [open, setOpen] = useState(false);
  const ref = useClose(open, () => setOpen(false));
  return (
    <div ref={ref} className={s.anchor}>
      <button type="button" className={s.glass} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>Colours <ChevronDown size={16} aria-hidden="true" /></button>
      {open && (
        <div role="dialog" aria-label="Colours" className={`absolute ${s.panel} ${s.colours}`}>
          <h2>Colours</h2>
          {COLOURS.map(([kind, words]) => <p key={kind}><span className={`${s.bar} ${s[kind]}`}><Mark kind={kind} /></span>{words}</p>)}
        </div>
      )}
    </div>
  );
}

type ViewProps = { items: CalendarItem[]; cursor: string; today: string; ranges: PickedDateRange[]; tip: TipHandlers };

function MonthView({ items, cursor, today, ranges, tip }: ViewProps) {
  const [openDay, setOpenDay] = useState<string | null>(null);
  const close = () => setOpenDay(null);
  const ref = useClose(openDay !== null, close);
  const { from, to } = visibleDays('month', cursor, []);
  const weeks: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 7)) weeks.push(day);
  const openCol = openDay ? DAY_SHORT.indexOf(shortDay(openDay).slice(0, 3)) : 0;
  const openRow = openDay ? weeks.indexOf(weekStart(openDay)) : 0;
  return (
    <div className={s.hold}>
      <section className={s.card} aria-label={periodLabel('month', cursor)}>
        <div className={s.names}>{DAY_SHORT.map((d) => <span key={d}>{d}</span>)}</div>
        {weeks.map((start) => {
          const { bars, more } = layoutWeek(items, start, LANES, ranges);
          return (
            <div key={start} className={s.week}>
              {daysFrom(start, 7).map((day) => {
                const other = day.slice(0, 7) !== cursor.slice(0, 7);
                const off = !inRanges(day, ranges);
                return <div key={day} data-date={day} data-off={off || undefined} className={`${s.day} ${other ? s.other : ''} ${off ? s.unpicked : day === today ? s.today : ''}`}><b aria-current={day === today ? 'date' : undefined}>{dayNumber(day)}</b></div>;
              })}
              {bars.map((b) => <BarLink key={`${b.item.id}-${b.col}`} item={b.item} tip={tip} className={s.placed} style={{ left: `calc(${b.col} * 100% / 7 + 5px)`, width: `calc(${b.span} * 100% / 7 - 11px)`, top: 34 + b.lane * 28 }} />)}
              {Object.entries(more).map(([d, n]) => (
                <button key={d} type="button" className={s.more} style={{ left: `calc(${d} * 100% / 7 + 5px)`, top: 34 + (LANES - 1) * 28 }} aria-haspopup="dialog"
                  aria-label={`${n} more on ${shortDay(addDays(start, Number(d)))}`} onClick={() => setOpenDay(addDays(start, Number(d)))}>+{n} more</button>
              ))}
            </div>
          );
        })}
      </section>
      {openDay && (
        <div ref={ref} role="dialog" aria-label={shortDay(openDay)} className={`absolute ${s.panel} ${s.dayList}`}
          style={{ ...(openCol > 3 ? { right: `calc(${6 - openCol} * 100% / 7)` } : { left: `calc(${openCol} * 100% / 7)` }), ...(openRow >= weeks.length - 2 ? { bottom: (weeks.length - 1 - openRow) * 126 + 8 } : { top: 38 + openRow * 126 }) }}>
          <h2>{shortDay(openDay)}<button type="button" aria-label="Close" onClick={close}><X size={15} aria-hidden="true" /></button></h2>
          <div className={s.dayItems}>{itemsOn(items, openDay).map((item) => <BarLink key={item.id} item={item} />)}</div>
        </div>
      )}
    </div>
  );
}

function WeekView({ items, cursor, today, ranges, tip }: ViewProps) {
  const start = weekStart(cursor);
  const days = daysFrom(start, 7);
  const timed = (i: CalendarItem) => i.from !== undefined && i.start === i.end;
  const { bars, lanes } = layoutWeek(items.filter((i) => !timed(i)), start, 99, ranges);
  const inWeek = items.filter((i) => timed(i) && i.start >= start && i.start <= days[6] && inRanges(i.start, ranges));
  const earliest = Math.min(8 * 60, ...inWeek.map((i) => i.from!));
  const scroller = useRef<HTMLDivElement>(null);
  // Opens at 8 AM, or at the first item when there is an earlier one. Every hour is a scroll away.
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = Math.floor(earliest / 60) * HOUR; }, [start, earliest]);
  const cell = (day: string) => (!inRanges(day, ranges) ? s.unpicked : day === today ? s.today : '');
  return (
    <section className={s.card} aria-label={periodLabel('week', cursor)}>
      <div ref={scroller} className={s.hours} tabIndex={0} role="group" aria-label="Hours of the week">
        <div className={s.weekTop}>
          <div className={s.weekNames}><span />{days.map((day) => <span key={day} data-date={day}>{shortDay(day).slice(0, 3)} <b className={day === today ? s.now : undefined} aria-current={day === today ? 'date' : undefined}>{dayNumber(day)}</b></span>)}</div>
          <div className={s.allDay} style={{ height: Math.max(1, lanes) * 28 + 12 }}>
            <em>All day</em>{days.map((day) => <div key={day} className={cell(day)} />)}
            {bars.map((b) => <BarLink key={`${b.item.id}-${b.col}`} item={b.item} tip={tip} className={s.placed} style={{ left: `calc(72px + ${b.col} * (100% - 72px) / 7 + 5px)`, width: `calc(${b.span} * (100% - 72px) / 7 - 11px)`, top: 8 + b.lane * 28 }} />)}
          </div>
        </div>
        <div className={s.hourGrid}>
          {Array.from({ length: 24 }, (_, h) => <div key={h} className={s.hour}><em>{clock(h * 60, true)}</em>{days.map((day) => <div key={day} className={cell(day)} />)}</div>)}
          {days.map((day, d) => layoutHours(inWeek.filter((i) => i.start === day)).map(({ item, top, bottom, col, cols }) => {
            const { title, when } = story(item);
            const width = `((100% - 72px) / 7 - 11px) / ${cols}`;
            return (
              <Link key={item.id} href={item.href} className={`${s.block} ${s[item.kind]}`} aria-label={`${title}, ${when}`} {...tip(item)}
                style={{ left: `calc(72px + ${d} * (100% - 72px) / 7 + 5px + ${col} * ${width})`, width: `calc(${width} - ${cols > 1 ? 3 : 0}px)`, top: (top / 60) * HOUR + 2, height: ((bottom - top) / 60) * HOUR - 5 }}>
                <small><Mark kind={item.kind} />{timeWords(item).replace(/ [AP]M/g, '')}</small>{item.title}
              </Link>
            );
          }))}
        </div>
      </div>
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <section className={`${s.card} ${s.message}`}>{children}</section>;

function Cards({ items }: { items: CalendarItem[] }) {
  return <>{items.map((item) => <Link key={item.id} href={item.href} className={s.itemCard}><span>{item.title}</span><small>{timeWords(item)}{item.code ? ` · ${item.code}` : ''}</small><Word item={item} /></Link>)}</>;
}

function ListView({ items, days, today, phone }: { items: CalendarItem[]; days: string[]; today: string; phone: boolean }) {
  const busy = days.map((day) => [day, itemsOn(items, day)] as const).filter(([, list]) => list.length);
  if (!busy.length) return <Empty>Nothing planned for these days.</Empty>;
  return (
    <section className={s.card} aria-label="List">
      {busy.map(([day, list]) => (
        <div key={day} className={s.listDay} data-date={day}>
          <h2 className={day === today ? s.listToday : ''}><b>{phone ? shortDay(day) : longDay(day)}{day === today ? ' · Today' : ''}</b>{!phone && <span>{fullDate(day)}</span>}</h2>
          {phone ? <div className={s.cards}><Cards items={list} /></div> : list.map((item) => (
            <Link key={item.id} href={item.href} className={s.row}><small>{timeWords(item)}</small><span>{item.code && <em>{item.code}</em>}{item.title}</span><Word item={item} /></Link>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Phone month and week: the days with dots, then the chosen day's items. */
function PhoneDays({ items, cursor, today, ranges, view }: Omit<ViewProps, 'tip'> & { view: 'month' | 'week' }) {
  const { from, to } = visibleDays(view, cursor, []);
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  const own = view === 'month' ? days.filter((d) => d.slice(0, 7) === cursor.slice(0, 7)) : days;
  const first = own.find((d) => d === today && inRanges(d, ranges)) ?? own.find((d) => inRanges(d, ranges)) ?? own[0];
  const [picked, setPicked] = useState(first);
  const chosen = days.includes(picked) ? picked : first;
  const list = itemsOn(items, chosen);
  return (
    <>
      <section className={`${s.card} ${s.phoneDays}`} aria-label={periodLabel(view, cursor)}>
        {DAY_SHORT.map((d) => <span key={d}>{d}</span>)}
        {days.map((day) => {
          const off = !inRanges(day, ranges);
          const dayItems = off ? [] : itemsOn(items, day);
          return (
            <button key={day} type="button" data-date={day} aria-pressed={day === chosen} aria-label={`${shortDay(day)}, ${dayItems.length} ${dayItems.length === 1 ? 'item' : 'items'}`} onClick={() => setPicked(day)}
              className={`${view === 'month' && day.slice(0, 7) !== cursor.slice(0, 7) ? s.other : ''} ${off ? s.unpicked : ''} ${day === today ? s.phoneToday : ''}`}>
              {dayNumber(day)}<span>{dayItems.slice(0, 3).map((i) => <i key={i.id} className={`${s.dot} ${s[i.kind]}`} />)}</span>
            </button>
          );
        })}
      </section>
      <section className={s.card}><div className={s.cards}><h2>{shortDay(chosen)}</h2>{list.length ? <Cards items={list} /> : <p>Nothing planned for this day.</p>}</div></section>
    </>
  );
}

/** What the address bar holds, so Back from a ticket returns to the same dates. */
function readAddress(): { view?: CalendarViewName; cursor?: string; ranges?: PickedDateRange[] } {
  if (typeof window === 'undefined') return {};
  const q = new URLSearchParams(window.location.search);
  const view = VIEWS.find((v) => v.id === q.get('view'))?.id;
  const day = parseDateRanges(q.get('day') ?? '')[0]?.from;
  return { view, cursor: day, ranges: parseDateRanges(q.get('dates') ?? '') };
}

export default function CalendarScreen() {
  const userId = useAuthStore((state) => state.user?.id);
  const phone = useNarrow();
  const [today] = useState(() => companyToday());
  const [{ view, cursor, ranges }, setShown] = useState<{ view: CalendarViewName; cursor: string; ranges: PickedDateRange[] }>({ view: 'month', cursor: today, ranges: [] });
  const root = useRef<HTMLDivElement>(null);
  const [tipAt, setTipAt] = useState<{ item: CalendarItem; left: number; top: number } | null>(null);

  useEffect(() => {
    const saved = readAddress();
    setShown((now) => ({ view: saved.view ?? now.view, cursor: saved.cursor ?? now.cursor, ranges: saved.ranges ?? [] }));
  }, []);

  const show = (next: { view?: CalendarViewName; cursor?: string; ranges?: PickedDateRange[] }) => {
    const all = { view, cursor, ranges, ...next };
    setShown(all);
    setTipAt(null);
    const q = new URLSearchParams({ view: all.view, day: all.cursor });
    if (all.ranges.length) q.set('dates', serializeDateRanges(all.ranges));
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q}`);
  };
  const step = (n: number) => show({ ranges: [], cursor: view === 'month' ? addMonths(cursor, n) : addDays(cursor, 7 * n) });

  const seen = visibleDays(view, cursor, ranges);
  const calendarRange = `${seen.from}..${seen.to}`;
  const tickets = useQuery({
    queryKey: ['calendar-tickets', calendarRange],
    queryFn: () => loadAll((page) => ticketsApi.getAll({ calendarRange, limit: PAGE, page }), 'tickets'),
  });
  const leave = useQuery({
    queryKey: ['calendar-leave', calendarRange],
    queryFn: () => loadAll((page) => leaveApi.getAll({ status: 'APPROVED', calendarRange, limit: PAGE, page }), 'items'),
  });
  const items = useMemo(() => buildItems(tickets.data ?? [], leave.data ?? [], userId), [tickets.data, leave.data, userId]);
  const loading = tickets.isLoading || leave.isLoading;
  const failed = tickets.isError || leave.isError;

  const tip: TipHandlers = (item) => {
    const open = (e: { currentTarget: HTMLElement }) => {
      if (!root.current) return;
      const box = pageRect(e.currentTarget), page = pageRect(root.current);
      setTipAt({ item, left: Math.min(Math.max(0, box.left - page.left), Math.max(0, page.width - 330)), top: box.top - page.top });
    };
    const close = () => setTipAt(null);
    return { onMouseEnter: open, onFocus: open, onMouseLeave: close, onBlur: close };
  };

  const listDays = () => {
    const days: string[] = [];
    for (let day = seen.from; day <= seen.to; day = addDays(day, 1)) if (inRanges(day, ranges)) days.push(day);
    return days;
  };
  const common = { items, cursor, today, ranges };
  const todayButton = <button type="button" className={s.glass} onClick={() => show({ cursor: today, ranges: [] })}>Today</button>;
  const viewButtons = (
    <div className={s.views} role="group" aria-label="Calendar view">
      {VIEWS.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => show({ view: v.id, cursor: cursorFor(v.id, view, cursor, ranges) })}>{v.label}</button>)}
    </div>
  );

  return (
    <div ref={root} className={`apex-green-section ${s.root}`}>
      <section className={s.hero}>
        <div className={s.heroRow}>
          <h1>Calendar</h1>
          <span className={s.gap} />
          {phone ? <>{todayButton}<Colours /></> : viewButtons}
        </div>
        <div className={s.heroRow}>
          <button type="button" className={`${s.glass} ${s.arrow}`} aria-label={view === 'month' ? 'Previous month' : 'Previous week'} onClick={() => step(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>
          <CreatedRangeFilter ranges={ranges} onApply={(next) => show(next.length ? viewForPick(next, view) : { ranges: [] })} subject="the calendar by date" weeks allowFuture
            startMonth={(view === 'month' ? cursor : weekStart(cursor)).slice(0, 7)} emptyLabel={periodLabel(view, cursor, phone)} triggerClassName={s.dates} />
          <button type="button" className={`${s.glass} ${s.arrow}`} aria-label={view === 'month' ? 'Next month' : 'Next week'} onClick={() => step(1)}><ChevronRight size={16} aria-hidden="true" /></button>
          {!phone && todayButton}
          {ranges.length > 0 && <button type="button" className={s.glass} onClick={() => show({ ranges: [] })}>{phone ? 'Clear' : 'Clear dates'} <X size={14} aria-hidden="true" /></button>}
          {!phone && <><span className={s.gap} /><Colours /></>}
        </div>
        {phone && viewButtons}
      </section>
      {failed && (
        <div role="alert" className={s.warning}>
          Some items could not be loaded, so this calendar is not complete.
          <button type="button" onClick={() => { if (tickets.isError) tickets.refetch(); if (leave.isError) leave.refetch(); }}>Try again</button>
        </div>
      )}
      {loading ? <Empty>Loading calendar…</Empty>
        : view === 'list' ? <ListView items={items} days={listDays()} today={today} phone={phone} />
          : phone ? <PhoneDays key={`${view}${cursor}${serializeDateRanges(ranges)}`} view={view} {...common} />
            : view === 'month' ? <MonthView key={cursor.slice(0, 7)} tip={tip} {...common} /> : <WeekView tip={tip} {...common} />}
      {tipAt && <div role="tooltip" className={s.tip} style={{ left: tipAt.left, top: tipAt.top }}><b>{story(tipAt.item).title}</b>{story(tipAt.item).when}</div>}
    </div>
  );
}
