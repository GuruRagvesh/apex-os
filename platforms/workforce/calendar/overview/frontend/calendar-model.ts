/** Dates, items and layout for the Calendar page. Days are 'yyyy-MM-dd' in company time (India). */
import { meetingTicketStatus, ticketStatusLabel, type PickedDateRange } from '@apex/shared-ui';

export type CalendarViewName = 'month' | 'week' | 'list';
/** How an item is coloured. The words are always shown too. */
export type ItemKind = 'open' | 'prog' | 'rev' | 'done' | 'due' | 'late' | 'me' | 'off';
export type CalendarItem = {
  id: string; kind: ItemKind; word: string; title: string; code?: string; href: string;
  /** First and last day it covers. */
  start: string; end: string;
  /** Minutes after midnight, for planned work; leave and due dates have none. `to` is missing when no end was planned. */
  from?: number; to?: number;
};

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => { const d = utc(day); d.setUTCDate(d.getUTCDate() + n); return dayOf(d); };
const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);
export const dayNumber = (day: string) => Number(day.slice(8));
export const weekStart = (day: string) => addDays(day, -utc(day).getUTCDay());
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
export const monthEnd = (day: string) => addDays(addMonths(day, 1), -1);
/** The first day of the month `n` months away. */
export function addMonths(day: string, n: number) { const d = utc(monthStart(day)); d.setUTCMonth(d.getUTCMonth() + n); return dayOf(d); }
export const daysFrom = (start: string, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i));

/** A stored time as company day and minutes after midnight (India, +5:30, no summer time). */
function companyTime(value: string) {
  const shifted = new Date(new Date(value).getTime() + 330 * 60_000);
  return { day: dayOf(shifted), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}
export const companyToday = (now = new Date()) => companyTime(now.toISOString()).day;

export const longDay = (day: string) => DAY_LONG[utc(day).getUTCDay()];
/** "Wed 30 Dec" */
export const shortDay = (day: string) => `${DAY_SHORT[utc(day).getUTCDay()]} ${dayNumber(day)} ${MONTH_SHORT[Number(day.slice(5, 7)) - 1]}`;
/** "30 Dec 2026" */
export const fullDate = (day: string) => `${dayNumber(day)} ${MONTH_SHORT[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

export function periodLabel(view: CalendarViewName, cursor: string, short = false) {
  if (view === 'month') return `${MONTH_LONG[Number(cursor.slice(5, 7)) - 1]} ${cursor.slice(0, 4)}`;
  const a = weekStart(cursor), b = addDays(a, 6);
  const words = (day: string, year: boolean) => (year ? fullDate(day) : fullDate(day).slice(0, -5));
  if (short) return `${words(a, false)} – ${words(b, false)}`;
  return `${words(a, a.slice(0, 4) !== b.slice(0, 4))} – ${words(b, true)}`;
}

/** "9:30 AM", or "9 AM" when `short` and on the hour. */
export function clock(minutes: number, short = false) {
  const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  return `${((h + 11) % 12) + 1}${short && !m ? '' : `:${String(m).padStart(2, '0')}`} ${h < 12 ? 'AM' : 'PM'}`;
}
export function timeWords(item: CalendarItem) {
  if (item.from === undefined) return 'All day';
  if (item.to === undefined) return clock(item.from);
  const a = clock(item.from), b = clock(item.to);
  return `${item.start === item.end && a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} – ${b}`;
}

const LEAVE_WORDS: Record<string, string> = {
  ANNUAL: 'Annual leave', SICK: 'Sick leave', EMERGENCY: 'Emergency leave', CASUAL: 'Casual leave',
  COMP_OFF: 'Comp off', UNPAID: 'Unpaid leave',
};
const KIND: Record<string, ItemKind> = {
  OPEN: 'open', PENDING_APPROVAL: 'rev', IN_PROGRESS: 'prog', REVIEW: 'rev', DONE: 'done', CLOSED: 'done',
  APPROVED: 'done', REJECTED: 'late', CANCELLED: 'open',
};

export function buildItems(tickets: any[], leaves: any[], userId?: string): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const t of tickets) {
    const base = { title: t.title as string, code: t.ticketId as string, href: `/tickets/${t.id}` };
    if (t.scheduledStartAt) {
      const a = companyTime(t.scheduledStartAt);
      const planned = t.scheduledEndAt && new Date(t.scheduledEndAt) > new Date(t.scheduledStartAt) ? companyTime(t.scheduledEndAt) : null;
      // Ending exactly at midnight belongs to the day before.
      const b = planned && planned.minutes === 0 && planned.day > a.day ? { day: addDays(planned.day, -1), minutes: 1440 } : planned;
      const status = meetingTicketStatus(t.meeting) ?? t.status;
      items.push({ ...base, id: `sched-${t.id}`, kind: KIND[status] ?? 'open', word: ticketStatusLabel(status), start: a.day, end: b?.day ?? a.day, from: a.minutes, to: b?.minutes });
    }
    if (t.dueDate && !['DONE', 'CLOSED'].includes(t.status)) {
      const day = companyTime(t.dueDate).day;
      items.push({ ...base, id: `due-${t.id}`, kind: t.isOverdue ? 'late' : 'due', word: t.isOverdue ? 'Overdue' : 'Due', start: day, end: day });
    }
  }
  for (const l of leaves) {
    const mine = l.userId === userId;
    const start = companyTime(l.startDate).day;
    items.push({
      id: `leave-${l.id}`, kind: mine ? 'me' : 'off', word: mine ? 'My leave' : 'On leave',
      title: `${l.user?.name ? `${l.user.name} · ` : ''}${LEAVE_WORDS[l.type] ?? 'Leave'}${l.isHalfDay ? ', half day' : ''}`,
      href: '/leave', start, end: l.endDate ? companyTime(l.endDate).day : start,
    });
  }
  return items;
}

/** Words on a bar: a due date shows the ticket number, everything else its title. */
export const barWords = (item: CalendarItem) => (item.kind === 'due' || (item.kind === 'late' && item.from === undefined) ? `${item.word} · ${item.code}` : item.title);

export const inRanges = (day: string, ranges: PickedDateRange[]) => !ranges.length || ranges.some((r) => day >= r.from && day <= r.to);

/** A day's items: whole-day ones first, then by time. */
export const itemsOn = (items: CalendarItem[], day: string) => items
  .filter((i) => i.start <= day && i.end >= day)
  .sort((a, b) => (a.from === undefined ? -1 : a.from) - (b.from === undefined ? -1 : b.from) || a.title.localeCompare(b.title));

export type Bar = { item: CalendarItem; col: number; span: number; lane: number };

/** One week as bars in lanes. A day with more than `max` items shows `max - 1` of them and a count. */
export function layoutWeek(items: CalendarItem[], start: string, max: number, ranges: PickedDateRange[] = []): { bars: Bar[]; more: Record<number, number>; lanes: number } {
  const pieces: Omit<Bar, 'lane'>[] = [];
  for (const item of items) {
    let col = -1;
    for (let d = 0; d <= 7; d++) {
      const day = addDays(start, d);
      const on = d < 7 && item.start <= day && item.end >= day && inRanges(day, ranges);
      if (on && col < 0) col = d;
      if (!on && col >= 0) { pieces.push({ item, col, span: d - col }); col = -1; }
    }
  }
  pieces.sort((a, b) => b.span - a.span || a.col - b.col || (a.item.from ?? -1) - (b.item.from ?? -1) || a.item.title.localeCompare(b.item.title));
  const taken: boolean[][] = [];
  const placed: Bar[] = pieces.map((p) => {
    const cols = Array.from({ length: p.span }, (_, i) => p.col + i);
    let lane = 0;
    while (cols.some((c) => taken[lane]?.[c])) lane += 1;
    taken[lane] ??= [];
    cols.forEach((c) => { taken[lane][c] = true; });
    return { ...p, lane };
  });
  const more: Record<number, number> = {};
  const covers = (b: Bar, d: number) => b.col <= d && b.col + b.span > d;
  for (let d = 0; d < 7; d++) if (placed.some((b) => covers(b, d) && b.lane >= max)) more[d] = 0;
  const bars = placed.filter((b) => {
    const cut = Object.keys(more).some((d) => covers(b, Number(d)));
    return b.lane < (cut ? max - 1 : max);
  });
  for (const d of Object.keys(more).map(Number)) more[d] = placed.filter((b) => covers(b, d)).length - bars.filter((b) => covers(b, d)).length;
  return { bars, more, lanes: Math.max(0, ...bars.map((b) => b.lane + 1)) };
}

export type HourBox = { item: CalendarItem; top: number; bottom: number; col: number; cols: number };

/** One day's timed items side by side where they overlap. Minutes; at least half an hour tall. */
export function layoutHours(items: CalendarItem[]): HourBox[] {
  const boxes: HourBox[] = items.map((item) => {
    const top = Math.min(item.from!, 1410);
    return { item, top, bottom: Math.min(1440, Math.max(item.to ?? top + 60, top + 30)), col: 0, cols: 1 };
  }).sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let group: HourBox[] = [], until = -1;
  const close = () => { const cols = Math.max(0, ...group.map((b) => b.col + 1)); group.forEach((b) => { b.cols = cols; }); group = []; };
  for (const box of boxes) {
    if (box.top >= until) { close(); until = -1; }
    while (group.some((b) => b.col === box.col && b.bottom > box.top)) box.col += 1;
    group.push(box);
    until = Math.max(until, box.bottom);
  }
  close();
  return boxes;
}

/** Which view shows the picked dates: a whole month or week opens as that month or week, anything else as a list of those days. */
export function viewForPick(ranges: PickedDateRange[], view: CalendarViewName): { view: CalendarViewName; cursor?: string; ranges: PickedDateRange[] } {
  if (!ranges.length) return { view, ranges };
  const [first] = ranges, last = ranges[ranges.length - 1];
  if (ranges.length === 1 && first.from === weekStart(first.from) && daysBetween(first.from, first.to) === 6) return { view: view === 'list' ? 'list' : 'week', cursor: first.from, ranges: [] };
  if (view !== 'list' && ranges.length === 1 && first.from === monthStart(first.from) && first.to === monthEnd(first.from)) return { view: 'month', cursor: first.from, ranges: [] };
  // Some days of one week, picked while looking at weeks: stay there.
  if (view === 'week' && weekStart(first.from) === weekStart(last.to)) return { view, cursor: first.from, ranges };
  return { view: 'list', cursor: first.from, ranges };
}

/** Where another view opens: the month holding most of the picked (or shown week's) days, so Week 1 of December never opens November. */
export function cursorFor(next: CalendarViewName, view: CalendarViewName, cursor: string, ranges: PickedDateRange[]): string {
  if (next !== 'month') return ranges[0]?.from ?? cursor;
  if (!ranges.length) return view === 'month' ? cursor : addDays(weekStart(cursor), 3);
  const count = new Map<string, number>();
  for (const r of ranges) for (let day = r.from; day <= r.to; day = addDays(day, 1)) count.set(monthStart(day), (count.get(monthStart(day)) ?? 0) + 1);
  return [...count].reduce((best, one) => (one[1] > best[1] ? one : best))[0];
}

/** The days on screen, and so the days to load. */
export function visibleDays(view: CalendarViewName, cursor: string, ranges: PickedDateRange[]): PickedDateRange {
  if (view === 'list' && ranges.length) return { from: ranges[0].from, to: ranges[ranges.length - 1].to };
  if (view === 'month') return { from: weekStart(monthStart(cursor)), to: addDays(weekStart(monthEnd(cursor)), 6) };
  return { from: weekStart(cursor), to: addDays(weekStart(cursor), 6) };
}
