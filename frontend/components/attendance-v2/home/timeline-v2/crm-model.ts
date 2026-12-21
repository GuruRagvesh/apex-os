// Productivity Timeline on the Sales CRM Dashboard — pure logic, no rendering.
// Same rules as the reviewed preview (design B, brick column), agreed with the owner on 21 Dec 2026.
//
// RULES
// - Each CRM action is drawn ending at the moment it was saved. Its time is the gap since the person's previous CRM action, the
//   session start, or the end of a break or meeting, capped at 30 minutes. A gap under 2 minutes draws no bar, only the marker.
// - Every action also gets a marker: a thin dark line at the moment saved, with one brick per action stacked above it (at most 8,
//   then "+n"). Actions saved within 1.2 minutes share one line.
// - Logged-in time covered by nothing else is Untracked. In a session the system closed, the time after the last action is
//   Not logged out.
// - Theme (owner, 21 Dec 2026): emerald green to black, greys and white only. No red.

import type { TimelineDayData } from './model';

/** [minute of the day, activity type, company, detail]; requirement work is typed `REQ:<type>`. */
export type CrmEvent = [number, string, string, string];

export type CrmGroup = 'lead' | 'stage' | 'act' | 'fu' | 'owner' | 'req' | 'deal' | 'merge';
export type CrmKind = 'crm' | 'so' | 'fu' | 'meet' | 'brk' | 'untr' | 'auto';

export const CRM_GROUP: Record<CrmGroup, { name: string; kind: CrmKind }> = {
  lead: { name: 'Lead created / updated', kind: 'crm' },
  act: { name: 'Add activity', kind: 'crm' },
  req: { name: 'Requirement', kind: 'crm' },
  deal: { name: 'Deal added / updated', kind: 'crm' },
  merge: { name: 'Duplicate leads merged', kind: 'crm' },
  stage: { name: 'Stage change', kind: 'so' },
  owner: { name: 'Owner changed', kind: 'so' },
  fu: { name: 'Follow-up', kind: 'fu' },
};

/** The bar colours, in legend order. Used by the Colours filter and the legend. */
export const CRM_KINDS: { k: CrmKind; name: string; color: string }[] = [
  { k: 'crm', name: 'Lead created / updated, Add activity, Requirement, Deal added / updated, Duplicate leads merged', color: '#10B981' },
  { k: 'so', name: 'Stage change, Owner changed', color: '#065F46' },
  { k: 'fu', name: 'Follow-up', color: '#A7F3D0' },
  { k: 'meet', name: 'Meeting', color: '#0C0F0E' },
  { k: 'brk', name: 'Break', color: '#9AA39F' },
  { k: 'untr', name: 'Untracked', color: '#E4EAE6' },
  { k: 'auto', name: 'Not logged out', color: 'repeating-linear-gradient(135deg,#C4CAD0 0 4px,#FFFFFF 4px 8px)' },
];
export const CRM_COLOR: Record<CrmKind, string> = Object.fromEntries(CRM_KINDS.map((x) => [x.k, x.color])) as Record<CrmKind, string>;
/** Short names for the Colours filter. */
export const CRM_KIND_SHORT: Record<CrmKind, string> = {
  crm: 'CRM work', so: 'Stage or owner change', fu: 'Follow-up', meet: 'Meeting', brk: 'Break', untr: 'Untracked', auto: 'Not logged out',
};
/** Marker bricks: a little stronger than the bars so a light follow-up brick still shows. */
export const CRM_BRICK: Record<'crm' | 'so' | 'fu', string> = { crm: '#10B981', so: '#065F46', fu: '#6EE7B7' };
export const CRM_MARKER_LINE = '#031F16';

/** The window the owner asked for: 10 am to 8 pm, in half-hour columns. */
export const CRM_WINDOW: [number, number] = [600, 1200];
export const CRM_COL_PX = 150;
export const CRM_STEP = 30;
const CAP = 30;
const MIN_BAR = 2;
const SAME_MOMENT = 1.2;
const JOIN = 0.5;

export function crmGroupOf(type: string): CrmGroup | null {
  if (type.startsWith('REQ:')) return 'req';
  if (type === 'Ownership Transfer Requested') return null;
  if (['Created', 'Lead Created', 'Lead Updated'].includes(type)) return 'lead';
  if (['Status Changed', 'Stage Change', 'Stage Changed'].includes(type)) return 'stage';
  if (type.startsWith('Follow-up') || type.startsWith('Followup') || type.startsWith('Follow Up')) return 'fu';
  if (type === 'Owner Changed') return 'owner';
  if (['Add Requirement', 'Requirement Added'].includes(type)) return 'req';
  if (type.startsWith('Deal')) return 'deal';
  if (['Lead Merged', 'Merged Into Lead', 'Leads Merged'].includes(type)) return 'merge';
  return 'act';
}

export type CrmAction = { t: number; type: string; company: string; detail: string; g: CrmGroup; kind: 'crm' | 'so' | 'fu' };
export type CrmBar = { a: number; b: number; kind: CrmKind; label: string; actions: CrmAction[] };
export type CrmMarker = { t0: number; t1: number; actions: CrmAction[] };
export type CrmDay = {
  s1: number | null; s2: number | null;
  bars: CrmBar[]; markers: CrmMarker[]; actions: CrmAction[];
  totals: { crm: number; brk: number; meet: number; untr: number; auto: number; logged: number };
};

/** One day of the chart: bars (time spent) and markers (moments saved), not yet clipped to the window. */
export function crmDay(day: TimelineDayData | undefined, events: CrmEvent[] | undefined): CrmDay {
  const sessions = (day?.ses ?? []).map(([a, b, auto]) => ({ a, b, auto: auto === 1 })).sort((x, y) => x.a - y.a);
  const blocks: CrmBar[] = (day?.seg ?? []).filter((x) => x[2] === 'meet' || x[2] === 'brk')
    .map((x) => ({ a: x[0], b: x[1], kind: x[2] as CrmKind, label: x[2] === 'meet' ? (x[3] || 'Meeting') : `Break${x[3] ? ` (${x[3]})` : ''}`, actions: [] }));
  const actions: CrmAction[] = (events ?? []).flatMap(([t, type, company, detail]) => {
    const g = crmGroupOf(type); if (!g) return [];
    return [{ t, type: type.replace(/^REQ:/, ''), company, detail, g, kind: CRM_GROUP[g].kind as 'crm' | 'so' | 'fu' }];
  }).sort((x, y) => x.t - y.t);

  // Time spent per action.
  const pieces: CrmBar[] = [];
  let prev = sessions[0]?.a ?? (actions[0]?.t ?? 0);
  for (const e of actions) {
    for (const s of sessions) if (s.a <= e.t && s.a > prev) prev = s.a;
    for (const b of blocks) if (b.b <= e.t && b.b > prev) prev = b.b;
    const inBlock = blocks.some((b) => e.t > b.a && e.t < b.b);
    const inSession = !sessions.length || sessions.some((s) => e.t >= s.a - 1 && e.t <= s.b + 1);
    const gap = e.t - prev;
    if (!inBlock && inSession && gap >= MIN_BAR) pieces.push({ a: e.t - Math.min(gap, CAP), b: e.t, kind: e.kind, label: CRM_GROUP[e.g].name, actions: [e] });
    prev = Math.max(prev, e.t);
  }
  // Join pieces of the same colour that touch.
  const joined: CrmBar[] = [];
  for (const p of pieces) {
    const last = joined[joined.length - 1];
    if (last && last.kind === p.kind && p.a - last.b < JOIN) { last.b = p.b; last.actions.push(...p.actions); }
    else joined.push({ ...p, actions: [...p.actions] });
  }

  // Untracked and Not logged out, per session.
  const gaps: CrmBar[] = [];
  const covered = [...blocks, ...joined].sort((x, y) => x.a - y.a);
  for (const s of sessions) {
    let autoFrom: number | null = null;
    if (s.auto) {
      const inside = [...actions.map((e) => e.t), ...blocks.map((b) => b.b)].filter((t) => t >= s.a && t <= s.b);
      autoFrom = Math.max(s.a, ...inside);
      if (s.b - autoFrom >= 1) gaps.push({ a: autoFrom, b: s.b, kind: 'auto', label: 'Not logged out', actions: [] });
    }
    const end = autoFrom ?? s.b;
    let c = s.a;
    for (const p of covered) {
      if (p.b <= s.a || p.a >= end) continue;
      if (p.a > c && p.a - c >= 1) gaps.push({ a: c, b: Math.min(p.a, end), kind: 'untr', label: 'Untracked', actions: [] });
      c = Math.max(c, p.b);
    }
    if (end - c >= 1) gaps.push({ a: c, b: end, kind: 'untr', label: 'Untracked', actions: [] });
  }

  // Markers: actions within the same moment share one line.
  const markers: CrmMarker[] = [];
  for (const e of actions) {
    const last = markers[markers.length - 1];
    if (last && e.t - last.t1 < SAME_MOMENT) { last.t1 = e.t; last.actions.push(e); }
    else markers.push({ t0: e.t, t1: e.t, actions: [e] });
  }

  const len = (list: CrmBar[], k: CrmKind) => list.filter((x) => x.kind === k).reduce((sum, x) => sum + x.b - x.a, 0);
  const crm = joined.reduce((sum, x) => sum + x.b - x.a, 0);
  return {
    s1: day?.s1 ?? sessions[0]?.a ?? null,
    s2: day?.s2 ?? (sessions.length ? Math.max(...sessions.map((s) => s.b)) : null),
    // Drawing order: untracked, not logged out, breaks and meetings, then CRM bars on top.
    bars: [...gaps, ...blocks, ...joined],
    markers,
    actions,
    totals: { crm, brk: len(blocks, 'brk'), meet: len(blocks, 'meet'), untr: len(gaps, 'untr'), auto: len(gaps, 'auto'), logged: sessions.reduce((sum, s) => sum + s.b - s.a, 0) },
  };
}

/** Count per activity type, largest first, for the hover. */
export function typeCounts(actions: CrmAction[]): { type: string; n: number; kind: CrmAction['kind'] }[] {
  const by = new Map<string, { type: string; n: number; kind: CrmAction['kind'] }>();
  for (const e of actions) { const x = by.get(e.type) ?? { type: e.type, n: 0, kind: e.kind }; x.n += 1; by.set(e.type, x); }
  return [...by.values()].sort((a, b) => b.n - a.n);
}

export const crmClock = (min: number) => {
  const m = Math.round(min); const h = Math.floor(m / 60) % 24; const mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
};
