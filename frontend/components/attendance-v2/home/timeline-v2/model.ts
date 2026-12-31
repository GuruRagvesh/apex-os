// Productivity Timeline (Home, v2) — pure logic, no rendering.
// Same rules as the reviewed HTML template (out/timeline-preview), agreed 2026-12-04.

export type RawSeg = [number, number, string, string, string, string];
export type RawEv = [number, string, string, string];
export type RawSes = [number, number, 0 | 1, string];
export type TimelineDayData = {
  seg: RawSeg[]; ev: RawEv[]; ses: RawSes[];
  s1?: number; s2?: number; auto?: string; st?: string; pin?: number; pout?: number; tb?: number;
};
export type TimelineTicket = {
  k: string; t: string; ty: string; pr: string; mine: boolean; who: string;
  est: number | null; wm: number; done: string | null; status: string;
};
export type TimelineV2Data = {
  person: { id: string; name: string; dept: string; role: string };
  months: string[];
  today: string;
  nowMinute: number;
  off: Record<string, { k: 'hol' | 'wo'; t: string }>;
  office: [number, number];
  tickets: Record<string, TimelineTicket>;
  days: Record<string, TimelineDayData>;
};

/** A drawable piece, clipped to the visible time window. */
export type Piece = {
  a: number; b: number; k: Kind | string; id: string; why: string; flag: string;
  full: [number, number]; cutL: boolean; cutR: boolean; dbl?: string;
};

export type Kind = 'work' | 'rework' | 'review' | 'wait' | 'meet' | 'brk' | 'untr' | 'auto' | 'approved' | 'over';
/** Blue theme colours, with the green theme's own shades (--tl-*, timeline-v2.module.css) taking over there (canvas board 23I, 29 Dec 2026). */
export const KINDS: { k: Kind; name: string; color: string }[] = [
  { k: 'work', name: 'Working on a ticket', color: 'var(--tl-work, #1677C8)' },
  { k: 'rework', name: 'Rework', color: 'var(--tl-rework, #D45AA6)' },
  { k: 'review', name: "Reviewing someone's ticket", color: 'var(--tl-review, #F1B62B)' },
  { k: 'wait', name: 'Waiting for review', color: 'var(--tl-wait, rgba(241,182,43,.3))' },
  { k: 'meet', name: 'Meeting', color: 'var(--tl-meet, #7857D8)' },
  { k: 'brk', name: 'Break', color: 'var(--tl-brk, #F28C28)' },
  { k: 'untr', name: 'Untracked', color: 'var(--tl-untr, #98A2B3)' },
  { k: 'auto', name: 'Not logged out', color: 'var(--tl-auto, repeating-linear-gradient(135deg,#C9CFD9 0 4px,#EEF1F5 4px 8px))' },
  { k: 'approved', name: 'Approved', color: 'var(--tl-approved, #22A06B)' },
  { k: 'over', name: 'Became overdue', color: 'var(--tl-over, #A91F3D)' },
];
export const COLOR: Record<string, string> = Object.fromEntries(KINDS.map((x) => [x.k, x.color]));
export const WORK_KINDS = ['work', 'rework', 'review'];
export const AUTO = ['POLICY_AUTO_STOP', 'AUTO_CLOSE', 'SYSTEM_AUTO_CLOSE'];

export const clock = (min: number) => {
  const m = Math.round(min); const h = Math.floor(m / 60) % 24; const mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
export const dur = (min: number) => {
  const m = Math.max(0, Math.round(min)); if (m < 1) return '<1m';
  const h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};
export const fmt1 = (n: number) => (Math.round(n * 10) / 10).toString();
export const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : null);
export const median = (a: number[]) => {
  if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};
export const daysInMonth = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const dateOf = (month: string, d: number) => `${month}-${String(d).padStart(2, '0')}`;
export const weekdayShort = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
export const monthShort = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
export const monthLong = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayName = (date: string) => new Date(`${date}T12:00:00Z`)
  .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '').replace('Sept', 'Sep');

/** Length of the union of intervals: a minute recorded by two timers counts once. */
export function unionLen(ivs: [number, number][]) {
  let total = 0; let cur: [number, number] | null = null;
  for (const [a, b] of [...ivs].sort((x, y) => x[0] - y[0])) {
    if (!cur || a > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b);
  }
  return cur ? total + cur[1] - cur[0] : total;
}

// Ticket size = target time when one is set, otherwise the person's own timer time on it:
// small < 30m, medium 30m–2h, large > 2h; none = no target and no timer run.
export type Size = 'none' | 'small' | 'medium' | 'large';
export const SIZE = (m: number): Size => (m <= 0 ? 'none' : m < 30 ? 'small' : m <= 120 ? 'medium' : 'large');
export const sizeOf = (t: TimelineTicket) => SIZE(t.est && t.est > 0 ? t.est : t.wm);
export const overTarget = (t: TimelineTicket) => !!t.est && t.est > 0 && t.wm > t.est;
export const UNIT: Record<Size, number> = { none: 1, small: 1, medium: 2, large: 4 };
export function sizeCounts(done: TimelineTicket[]) {
  const c: Record<Size, number> = { small: 0, medium: 0, large: 0, none: 0 }; done.forEach((t) => { c[sizeOf(t)] += 1; }); return c;
}
export function sizesText(done: TimelineTicket[]) {
  const c = sizeCounts(done);
  return [c.small && `${c.small} small`, c.medium && `${c.medium} medium`, c.large && `${c.large} large`, c.none && `${c.none} with no time recorded`].filter(Boolean).join(', ');
}

export function offDay(data: TimelineV2Data, date: string) { return data.off[date] ?? null; }

export type DayStat = { date: string; work: number; done: TimelineTicket[]; units: number; worked: boolean };
export function dayStat(data: TimelineV2Data, date: string): DayStat {
  const x = data.days[date] ?? { seg: [], ses: [] as RawSes[] };
  const work = unionLen(x.seg.filter((s) => WORK_KINDS.includes(s[2]) && s[5] !== 'out').map((s) => [s[0], s[1]] as [number, number]));
  const done = Object.values(data.tickets).filter((t) => t.done === date);
  const units = done.reduce((a, t) => a + UNIT[sizeOf(t)], 0);
  return { date, work, done, units, worked: (x.ses ?? []).length > 0 };
}
export function usual(data: TimelineV2Data) {
  const all = Object.keys(data.days).sort().map((d) => dayStat(data, d)).filter((s) => s.worked);
  const avg = (a: number[]) => (a.length ? a.reduce((t, v) => t + v, 0) / a.length : 0);
  return { work: avg(all.map((s) => s.work)), done: avg(all.map((s) => s.done.length)), n: all.length, all };
}

/**
 * Visible time window for the whole month (owner, 7 Dec): from the person's earliest start to their latest finish on
 * any day of the month (punch, session or segment), so every day shares one scale. A margin on both sides keeps the
 * first and last bars off the box edges. Office hours are only the fallback for a month with no records.
 */
export function windowFor(data: TimelineV2Data, dates: string[], t: [number, number] | null): [number, number] {
  if (t) return t;
  let a = Infinity; let b = -Infinity;
  for (const date of dates) {
    const x = data.days[date]; if (!x) continue;
    const ends: number[] = [];
    for (const v of [x.pin, x.s1, x.pout, x.s2]) if (v != null) ends.push(v);
    for (const z of x.ses ?? []) ends.push(z[0], z[1]);
    for (const g of x.seg ?? []) ends.push(g[0], g[1]);
    for (const e of x.ev ?? []) ends.push(e[0]);
    if (ends.length) { a = Math.min(a, ...ends); b = Math.max(b, ...ends); }
  }
  if (!Number.isFinite(a) || b <= a) { a = data.office[0]; b = data.office[1]; }
  const pad = Math.max(20, Math.round((b - a) * 0.04));
  return [Math.max(0, a - pad), Math.min(1440, b + pad)];
}
/**
 * Home timeline window (owner, 29 Dec 2026): the month's earliest login to its latest logout, plus a small margin.
 * A timer left running while the person was logged out, and a ticket falling due at night, never stretch it.
 */
export function loginWindow(data: TimelineV2Data, dates: string[], t: [number, number] | null): [number, number] {
  if (t) return t;
  const starts: number[] = []; const ends: number[] = [];
  for (const date of dates) {
    const x = data.days[date]; if (!x) continue;
    for (const v of [x.pin, x.s1]) if (v != null) starts.push(v);
    for (const v of [x.pout, x.s2]) if (v != null) ends.push(v);
  }
  let a = Math.min(...starts); let b = Math.max(...ends);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) { [a, b] = data.office; }
  const pad = Math.max(20, Math.round((b - a) * 0.04));
  return [Math.max(0, a - pad), Math.min(1440, b + pad)];
}
/** Hide logged-out timer time that runs past the window: it is never counted, and would show as a stub on the box edge. */
export function withoutStrays(data: TimelineV2Data, w: [number, number]): TimelineV2Data {
  const days = Object.fromEntries(Object.entries(data.days).map(([date, x]) => [date, { ...x, seg: x.seg.filter((g) => !(g[5] === 'out' && (g[0] < w[0] || g[1] > w[1]))) }]));
  return { ...data, days };
}
export function clip(segs: RawSeg[], w: [number, number]): Piece[] {
  return segs.map((s) => ({
    a: Math.max(s[0], w[0]), b: Math.min(s[1], w[1]), k: s[2], id: s[3], why: s[4], flag: s[5],
    full: [s[0], s[1]] as [number, number], cutL: s[0] < w[0], cutR: s[1] > w[1],
  })).filter((s) => s.b > s.a);
}
/** Waiting for review: from sent to approved/sent back, else to punch-out (never across the night). */
export function waits(x: TimelineDayData | undefined): RawSeg[] {
  if (!x) return [];
  const end = x.pout ?? x.s2 ?? 1110;
  return x.ev.filter((e) => e[1] === 'sent').map((e) => {
    const close = x.ev.find((f) => f[2] === e[2] && (f[1] === 'approved' || f[1] === 'back') && f[0] >= e[0]);
    return [e[0], close ? close[0] : Math.max(e[0], end), 'wait', e[2], close ? (close[1] === 'approved' ? 'approved' : 'sent back') : 'still waiting at punch-out', ''] as RawSeg;
  });
}
/** Lay pieces into lanes so nothing overlaps (timers running at once go to a second lane). */
export function lanes(pieces: Piece[]): [Piece, number][] {
  const ends: number[] = [];
  return pieces.map((s) => {
    let l = ends.findIndex((e) => e <= s.a + 0.01);
    if (l < 0) { l = ends.length; ends.push(0); }
    if (l > 0) { const o = pieces.find((z) => z !== s && z.a < s.b && s.a < z.b && z.k !== 'untr'); s.dbl = o ? o.id : ''; }
    ends[l] = s.b; return [s, l];
  });
}

export const MIN_PX = 6;
export type LaneItem =
  | { group: false; piece: Piece; a: number; b: number }
  | { group: true; items: Piece[]; a: number; b: number };
/** One lane: pieces narrower than MIN_PX that touch are merged into one "quick switching" block. */
export function laneItems(list: Piece[], w: [number, number], W: number) {
  const span = w[1] - w[0]; const pxOf = (m: number) => (m / span) * W;
  const touch = (x: { b: number }, y: { a: number }) => pxOf(y.a - x.b) < 1.5;
  const items: LaneItem[] = [];
  for (const s of [...list].sort((a, b) => a.a - b.a)) {
    const narrow = pxOf(s.b - s.a) < MIN_PX; const last = items[items.length - 1];
    if (narrow && last?.group && touch(last, s)) { last.b = s.b; last.items.push(s); }
    else if (narrow) items.push({ group: true, items: [s], a: s.a, b: s.b });
    else items.push({ group: false, piece: s, a: s.a, b: s.b });
  }
  return items.map((it, i) => {
    const prev = items[i - 1]; const next = items[i + 1];
    return { it, joinPrev: !!prev && touch(prev, it), joinNext: !!next && touch(it, next), prev };
  });
}

/** Totals for the picked days within the window (union of timers, so overlaps count once). */
export function totalsFor(data: TimelineV2Data, dates: string[], w: [number, number]) {
  const t = { work: 0, review: 0, brk: 0, meet: 0, untr: 0, auto: 0 };
  const tickets = new Set<string>(); let approved = 0; let self = 0;
  for (const date of dates) {
    const x = data.days[date]; if (!x) continue;
    const pieces = clip(x.seg, w); const counted = pieces.filter((s) => WORK_KINDS.includes(s.k) && s.flag !== 'out');
    t.work += unionLen(counted.map((s) => [s.a, s.b]));
    t.review += unionLen(counted.filter((s) => s.k === 'review').map((s) => [s.a, s.b]));
    for (const s of pieces) if (s.k === 'brk' || s.k === 'meet' || s.k === 'untr' || s.k === 'auto') t[s.k] += s.b - s.a;
    counted.forEach((s) => tickets.add(s.id));
    const ap = x.ev.filter((e) => e[1] === 'approved' && e[0] >= w[0] && e[0] <= w[1]);
    approved += ap.length; self += ap.filter((e) => e[3] === 'self').length;
  }
  return { ...t, tickets: tickets.size, approved, self };
}

/** Best (green) and low (red) days of the month, with a one-line hover for each. */
export function monthMarks(data: TimelineV2Data, month: string) {
  const U = usual(data);
  const stats = Array.from({ length: daysInMonth(month) }, (_, i) => dayStat(data, dateOf(month, i + 1))).filter((s) => s.worked);
  const marks: Record<number, 'best' | 'low'> = {}; const tips: Record<number, string> = {};
  stats.filter((s) => s.units > 0).sort((a, b) => b.units - a.units || b.work - a.work).slice(0, 3).forEach((s) => { marks[+s.date.slice(8)] = 'best'; });
  stats.filter((s) => s.work < 0.75 * U.work && !marks[+s.date.slice(8)]).forEach((s) => { marks[+s.date.slice(8)] = 'low'; });
  stats.forEach((s) => {
    const d = +s.date.slice(8);
    if (marks[d] === 'best') tips[d] = `Best day: ${s.done.length} done (${sizesText(s.done)}), ${dur(s.work)} ticket work. Bigger tickets count more (small 1, medium 2, large 4).`;
    if (marks[d] === 'low') tips[d] = `Low day: ${dur(s.work)} ticket work, under 75% of their usual ${dur(U.work)}.`;
  });
  return { marks, tips, stats };
}

/** Minutes a day gave to tickets out of the minutes free for them; null = the day is not compared. */
export function ticketShare(data: TimelineV2Data, date: string): number | null {
  const x = data.days[date];
  if (!x || date >= data.today || offDay(data, date)) return null;
  // Half days and leave, and days the system had to close, say nothing about how the person usually works.
  if (x.auto || (x.st && !['PRESENT', 'LATE', 'LATE_EXEMPTED', 'GEO_MISMATCH', 'FACE_MISSING'].includes(x.st))) return null;
  const start = x.pin ?? x.s1; const end = x.pout ?? x.s2;
  if (start == null || end == null) return null;
  // Short hours: under three quarters of the office day.
  if (end - start < 0.75 * (data.office[1] - data.office[0])) return null;
  const inside = (kinds: string[]) => unionLen(x.seg.filter((s) => kinds.includes(s[2]) && s[5] !== 'out')
    .map((s) => [Math.max(s[0], start), Math.min(s[1], end)] as [number, number]).filter(([a, b]) => b > a));
  const free = end - start - inside(['meet', 'brk']);
  if (free < 60) return null; // a day full of meetings
  return Math.min(1, inside(WORK_KINDS) / free);
}

/**
 * Best and low days of the month (owner, 29 Dec 2026, canvas board 23C). Each day is compared only with the same person's
 * usual day: of the time free for tickets (meetings, calls and breaks taken out), how much went to tickets.
 * Best: 15% or more above the usual, or 90% of the free time; the top 3. Low: 25% or more below the usual.
 * Fewer than 5 days to compare in the month: neither is shown. Sales CRM keeps monthMarks.
 */
export function fairDays(data: TimelineV2Data, month: string): { best: number[]; low: number[]; enough: boolean } {
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => ({ d: i + 1, share: ticketShare(data, dateOf(month, i + 1)) }))
    .filter((x): x is { d: number; share: number } => x.share !== null);
  if (days.length < 5) return { best: [], low: [], enough: false };
  const normal = median(days.map((x) => x.share));
  const best = days.filter((x) => x.share > 0 && (x.share >= normal * 1.15 || x.share >= 0.9))
    .sort((a, b) => b.share - a.share || a.d - b.d).slice(0, 3).map((x) => x.d).sort((a, b) => a - b);
  const low = days.filter((x) => x.share <= normal * 0.75 && normal > 0).map((x) => x.d);
  return { best, low, enough: true };
}
