'use client';

// Productivity Timeline (Home, v2). Built from the reviewed HTML template (canvas page 22 /
// out/timeline-preview, agreed 2026-12-04): hero with filters and KPI groups, a Days card,
// and a Timeline card. All numbers follow the rules in ./model.ts and the v2 endpoint.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pagePoint, pageViewport } from '@apex/shared-utilities';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { ChevronDown, Search } from 'lucide-react';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { workdayApi } from '@/lib/api';
import { useActiveViewDepartment } from '../../../layout/DefaultDepartment';
import s from './timeline-v2.module.css';
import {
  AUTO, COLOR, KINDS, MIN_PX, WORK_KINDS,
  clip, clock, dateOf, dayName, dayStat, daysInMonth, dur, fairDays, fmt1, lanes, laneItems, median, monthLong, monthMarks,
  monthShort, offDay, overTarget, pct, sizeCounts, totalsFor, usual, waits, weekdayShort, windowFor, loginWindow, withoutStrays,
} from './model';
import type { Kind, Piece, RawSeg, TimelineDayData, TimelineTicket, TimelineV2Data } from './model';
import { CRM_KINDS, CRM_KIND_SHORT, CRM_WINDOW } from './crm-model';
import { SalesCrmTimelineChart, SalesCrmTimelineKey, salesCrmDayTotals } from './SalesCrmTimelineChart';

type TimelinePerson = {
  id: string; name: string; photoUrl?: string | null; avatar?: string | null;
  role: { name: string }; department?: { id: string; name: string } | null;
};

// ---------- tooltip (own state, so moving the mouse never re-renders the chart) ----------
type TipApi = { show: (node: ReactNode, e: ReactMouseEvent) => void; hide: () => void };
const TipLayer = forwardRef<TipApi>(function TipLayer(_, ref) {
  const [tip, setTip] = useState<{ node: ReactNode; x: number; y: number } | null>(null);
  const el = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    show: (node, e) => setTip({ node, ...pagePoint(e) }),
    hide: () => setTip(null),
  }), []);
  useLayoutEffect(() => {
    const box = el.current; if (!box || !tip) return;
    const viewport = pageViewport();
    const x = Math.min(tip.x + 14, viewport.width - box.offsetWidth - 8);
    const y = tip.y + 18 + box.offsetHeight > viewport.height ? tip.y - box.offsetHeight - 12 : tip.y + 18;
    box.style.left = `${Math.max(8, x)}px`; box.style.top = `${Math.max(8, y)}px`;
  }, [tip]);
  if (!tip || typeof document === 'undefined') return null;
  return createPortal(<div ref={el} className={s.tip} role="tooltip">{tip.node}</div>, document.body);
});
const M = ({ children }: { children: ReactNode }) => <span className={s.m}>{children}</span>;
const R = ({ children }: { children: ReactNode }) => <span className={s.r}>{children}</span>;
const Arrow = ({ p }: { p: number | null }) => p == null ? null
  : <span className={p > 5 ? s.up : p < -5 ? s.dn : undefined}>{p > 0 ? '▲' : p < 0 ? '▼' : ''}{Math.abs(p)}%</span>;

/** Month view's date column: just wide enough for "Wed 17 Dec" and "10:01 PM – 11:59 PM" (owner, 7 Dec: give the chart the room). */
const LC = 136;
function currentMonth() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function recentMonths(n = 12) {
  const d = new Date(); return Array.from({ length: n }, (_, i) => {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
  });
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
function Avatar({ name, src }: { name: string; src?: string | null }) {
  return <span className={s.avatar}><span aria-hidden="true">{initials(name)}</span>{src && <img src={src} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}</span>;
}

type Tile = { label: string; value: ReactNode; sub?: ReactNode; tip?: ReactNode; wide?: boolean; sm?: boolean; group: 'Work' | 'Trends' };

/**
 * `source` (21 Dec 2026): 'apex' (Home page) lists people from the Apex hierarchy and the top-bar department, and shows only to
 * Team Lead and above. 'sales-crm' (Sales CRM Dashboard) lists people from the Sales CRM record scope instead, so every CRM user
 * sees at least themself, and ignores the top-bar department. The chart, filters and rules are the same.
 */
export function ProductivityTimelineV2Panel({ source = 'apex' }: { source?: 'apex' | 'sales-crm' } = {}) {
  const sales = source === 'sales-crm';
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const roleValue = (user?.role as { name?: string } | undefined)?.name ?? (user?.role as unknown as string) ?? '';
  const visible = sales || ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(String(roleValue).toUpperCase());
  const topBarDepartment = useActiveViewDepartment();
  const tipRef = useRef<TipApi>(null);
  const tipOn = useCallback((node: ReactNode) => ({
    onMouseMove: (e: ReactMouseEvent) => tipRef.current?.show(node, e),
    onMouseLeave: () => tipRef.current?.hide(),
  }), []);

  const [month, setMonth] = useState(currentMonth);
  const [requestedPersonId, setRequestedPersonId] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<{ a: number; b: number; base: Set<number> } | null>(null);
  const [timeWin, setTimeWin] = useState<[number, number] | null>(null);
  // Sales CRM (21 Dec 2026): its own colours (CRM work, stage or owner change, follow-up, meeting, break, untracked, not logged out).
  const kindList = sales ? CRM_KINDS.map((k) => ({ k: k.k as string, name: CRM_KIND_SHORT[k.k], color: k.color })) : KINDS.map((k) => ({ k: k.k as string, name: k.name, color: k.color }));
  const [kinds, setKinds] = useState<Set<string>>(() => new Set(kindList.map((k) => k.k)));
  const [menu, setMenu] = useState<'' | 'person' | 'time' | 'colours'>('');
  const [search, setSearch] = useState('');
  const [showKpis, setShowKpis] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [halfPick, setHalfPick] = useState<0 | 1 | 'all' | null>(null);
  // Best days / Low days boxes: click one to see only those days, click again to see all (owner, 29 Dec 2026).
  const [markPick, setMarkPick] = useState<'best' | 'low' | null>(null);
  const [tFrom, setTFrom] = useState(sales ? CRM_WINDOW[0] : 570); const [tTo, setTTo] = useState(sales ? CRM_WINDOW[1] : 1110);
  const [chartWidth, setChartWidth] = useState(900);
  const chartRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<HTMLDivElement>(null);

  const peopleQuery = useQuery({
    queryKey: sales ? ['sales-crm-timeline-people'] : ['productivity-timeline-people', topBarDepartment?.id ?? 'all'],
    queryFn: ({ signal }) => (sales ? workdayApi.getSalesCrmTimelinePeople(signal) : workdayApi.getProductivityTimelinePeople(signal)) as Promise<TimelinePerson[]>,
    enabled: visible, staleTime: 60_000, retry: 1, refetchOnWindowFocus: false,
  });
  const people = useMemo(() => peopleQuery.data ?? [], [peopleQuery.data]);
  const personId = people.some((p) => p.id === requestedPersonId)
    ? requestedPersonId
    : people.find((p) => p.id === user?.id)?.id ?? people[0]?.id ?? '';
  const person = people.find((p) => p.id === personId);
  const dataQuery = useQuery({
    queryKey: [sales ? 'sales-crm-timeline-v2' : 'productivity-timeline-v2', personId, month],
    queryFn: ({ signal }) => (sales ? workdayApi.getSalesCrmTimelineV2(personId, month, signal) : workdayApi.getProductivityTimelineV2(personId, month, signal)) as Promise<TimelineV2Data>,
    // Wait until the person is in the current list: after the top-bar department changes,
    // the previous person may be outside the new scope.
    enabled: visible && !!personId && !peopleQuery.isFetching && people.some((p) => p.id === personId),
    staleTime: 30_000, retry: 1, refetchOnWindowFocus: false,
  });
  const data = dataQuery.data;

  // Close menus on an outside click.
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!ctrlRef.current?.contains(e.target as Node)) setMenu(''); };
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  // Finish a drag on the day strip anywhere on the page.
  useEffect(() => {
    if (!drag) return;
    const up = () => {
      const single = drag.a === drag.b;
      if (single) setSel(drag.base.size === 1 && drag.base.has(drag.a) ? new Set() : new Set([drag.a]));
      else setSel(dragSet(drag));
      setDrag(null);
    };
    window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up);
  }, [drag]);
  // Track the chart width so labels and the hour step fit.
  useEffect(() => {
    const el = chartRef.current; if (!el) return;
    const ro = new ResizeObserver(([entry]) => setChartWidth(entry.contentRect.width));
    ro.observe(el); return () => ro.disconnect();
  }, [data]);

  const n = daysInMonth(month);
  const shownSel = drag ? dragSet(drag) : sel;
  // RULE (owner, 7 Dec): the day strip always shows the whole month. With nothing picked the chart shows one half
  // (1–15 or 16–end; the current month opens on today's half). Picked days always win: every picked day is shown.
  const half: 0 | 1 | 'all' = halfPick ?? (month === currentMonth() && new Date().getDate() > 15 ? 1 : 0);
  const halfDays = useMemo(() => (half === 'all' ? Array.from({ length: n }, (_, i) => i + 1) : half ? Array.from({ length: n - 15 }, (_, i) => i + 16) : Array.from({ length: 15 }, (_, i) => i + 1)), [half, n]);
  // Sales CRM keeps its own best and low rule and labels; Apex uses the fair rule.
  const marks = useMemo(() => (sales && data ? monthMarks(data, month) : null), [sales, data, month]);
  const fair = useMemo(() => (!sales && data ? fairDays(data, month) : null), [sales, data, month]);
  const markDays = markPick && fair ? fair[markPick] : null;
  const picked = !!markDays?.length || sel.size > 0;
  const list = useMemo(() => (markDays?.length ? markDays : sel.size ? [...sel].sort((a, b) => a - b) : halfDays), [markDays, sel, halfDays]);
  // KPIs keep counting the whole month unless days are picked.
  const kpiList = useMemo(() => (picked ? list : Array.from({ length: n }, (_, i) => i + 1)), [picked, list, n]);
  const kpiDates = useMemo(() => kpiList.map((d) => dateOf(month, d)), [kpiList, month]);
  const single = list.length === 1 && !markDays?.length;
  const dates = useMemo(() => list.map((d) => dateOf(month, d)), [list, month]);
  // One time scale for the whole month, whichever days are shown.
  const monthDates = useMemo(() => Array.from({ length: n }, (_, i) => dateOf(month, i + 1)), [month, n]);
  const w = useMemo<[number, number]>(() => (data ? (sales ? windowFor : loginWindow)(data, monthDates, timeWin) : [570, 1110]), [sales, data, monthDates, timeWin]);
  // A time range the user picked shows everything in it, logged-out timers included.
  const chart = useMemo(() => (data && !sales && !timeWin ? withoutStrays(data, w) : data), [data, sales, timeWin, w]);
  const W = Math.max(380, chartWidth - (single ? 300 : LC));
  const tiles = useMemo(() => (sales && data ? ledgerTiles(data, month, kpiList, kpiDates, w) : []), [sales, data, month, kpiList, kpiDates, w]);

  const tk = useCallback((id: string): TimelineTicket => data?.tickets[id] ?? { k: 'Ticket', t: '', ty: '', pr: '', mine: false, who: '', est: null, wm: 0, done: null, status: '' }, [data]);
  const openTicket = useCallback((id: string) => { tipRef.current?.hide(); router.push(`/tickets/${id}`); }, [router]);

  if (!visible) return null;
  const mLong = monthLong(month);
    const shownPeople = people.filter((p) => `${p.name} ${p.role.name} ${p.department?.name ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const resetPick = () => { setSel(new Set()); setDrag(null); setMarkPick(null); };
  const flagged = { best: [] as number[], low: [] as number[] };
  Object.entries(marks?.marks ?? {}).sort(([a], [b]) => +a - +b).forEach(([d, k]) => flagged[k].push(+d));

  return (
    <section className={s.root} data-source={source} aria-label="Productivity Timeline">
      <header className={s.hero}>
        <div className={s.titleRow}>
          <h2 className={s.title}>Productivity Timeline</h2>
          {/* Sales CRM only: Home has no KPI boxes and no colour key; its Colours list names every colour (owner, 29 Dec 2026). */}
          {sales && <span className={s.toggles}>
            <button type="button" className={s.fb} aria-expanded={showKpis} onClick={() => setShowKpis((v) => !v)}>
              {showKpis ? 'Hide KPIs' : 'Show KPIs'} <ChevronDown size={14} className={showKpis ? s.flip : undefined} aria-hidden="true" />
            </button>
            <button type="button" className={s.fb} aria-expanded={showKey} onClick={() => setShowKey((v) => !v)}>
              What colours mean <ChevronDown size={14} className={showKey ? s.flip : undefined} aria-hidden="true" />
            </button>
          </span>}
        </div>
        <div className={`${s.ctrl} ${!sales && chartWidth >= 1040 ? s.oneLine : !sales && chartWidth >= 925 ? `${s.oneLine} ${s.tight}` : ''}`} ref={ctrlRef}>
          <div className={s.f}>
            <button type="button" className={s.fb} aria-expanded={menu === 'person'} aria-haspopup="listbox" onClick={() => setMenu(menu === 'person' ? '' : 'person')}>
              {person && <Avatar name={person.name} src={person.photoUrl ?? person.avatar} />}
              <span className={s.name}>{person ? `${person.name}${person.department ? ` · ${person.department.name}` : ''}` : peopleQuery.isLoading ? 'Loading people…' : 'No one to show'}</span> ▾
            </button>
            {menu === 'person' && <div className={s.menu} role="listbox" aria-label="Person">
              <label className={s.search}><Search size={14} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people…" autoFocus /></label>
              <div className={s.people}>
                {shownPeople.map((p) => <button type="button" key={p.id} className={s.person} aria-pressed={p.id === personId}
                  onClick={() => { setRequestedPersonId(p.id); setMenu(''); setSearch(''); resetPick(); }}>
                  <Avatar name={p.name} src={p.photoUrl ?? p.avatar} />
                  <span><strong>{p.name}</strong><small>{p.role.name.replaceAll('_', ' ')} · {p.department?.name ?? 'No department'}</small></span>
                </button>)}
                {!shownPeople.length && <div className={s.empty}>No one matches.</div>}
              </div>
            </div>}
          </div>
          <Select triggerClassName={s.fb} aria-label="Month" value={month} onChange={(e) => { setMonth(e.target.value); setHalfPick(null); resetPick(); }}>
            {recentMonths().map((m) => <option key={m} value={m}>{monthLong(m)}</option>)}
          </Select>
          <div className={`${s.f} ${s.timeFilter}`}>
            <button type="button" className={s.fb} aria-expanded={menu === 'time'} onClick={() => setMenu(menu === 'time' ? '' : 'time')}>
              <small>Time</small><span>{timeWin ? `${clock(timeWin[0])} – ${clock(timeWin[1])}` : sales ? `${clock(CRM_WINDOW[0])} – ${clock(CRM_WINDOW[1])}` : 'Any time'}</span> ▾
            </button>
            {menu === 'time' && <div className={s.menu}>
              <div className={s.tm}>
                <label style={{ padding: 0 }}>From <SearchableSelect value={tFrom} onChange={(e) => setTFrom(+e.target.value)} searchPlaceholder="Type a time…">{halfHours().map((m) => <option key={m} value={m}>{clock(m % 1440)}</option>)}</SearchableSelect></label>
                <label style={{ padding: 0 }}>To <SearchableSelect value={tTo} onChange={(e) => setTTo(+e.target.value)} searchPlaceholder="Type a time…">{halfHours().map((m) => <option key={m} value={m}>{m === 1440 ? '12:00 AM (end)' : clock(m)}</option>)}</SearchableSelect></label>
              </div>
              <div className={s.act}>
                <button type="button" className={s.btn} onClick={() => { setTimeWin(null); setMenu(''); }}>{sales ? '10 AM – 8 PM' : 'Any time'}</button>
                <button type="button" className={`${s.btn} ${s.p}`} onClick={() => { if (tTo > tFrom) { setTimeWin([tFrom, tTo]); setMenu(''); } }}>Apply</button>
              </div>
            </div>}
          </div>
          <div className={s.f}>
            <button type="button" className={s.fb} aria-expanded={menu === 'colours'} onClick={() => setMenu(menu === 'colours' ? '' : 'colours')}>
              <small>Colours</small><span>{kinds.size === kindList.length ? 'All' : `${kinds.size} of ${kindList.length}`}</span> ▾
            </button>
            {menu === 'colours' && <div className={s.menu}>
              {kindList.map((k) => <label key={k.k}>
                <input type="checkbox" checked={kinds.has(k.k)} onChange={(e) => { const next = new Set(kinds); if (e.target.checked) next.add(k.k); else next.delete(k.k); setKinds(next); }} />
                {sales || k.k === 'auto' ? <i className={s.sw} style={{ background: k.color }} /> : <i className={s.sw} data-k={k.k} style={{ backgroundColor: k.color, ...(k.k === 'approved' ? { width: 10, margin: '0 3px', borderRadius: '50%' } : k.k === 'over' ? { width: 3, height: 14, margin: '0 6.5px' } : {}) }} />}{k.name}
              </label>)}
              <div className={s.act}><button type="button" className={s.btn} onClick={() => setKinds(new Set(kindList.map((k) => k.k)))}>Show all</button></div>
            </div>}
          </div>
          {sales && <button type="button" className={`${s.heroBtn} ${picked ? '' : s.on}`} aria-pressed={!picked} onClick={resetPick}>All days</button>}
          {/* Home: the days list and the Best and Low days boxes share the filter line (owner, 29 Dec 2026). */}
          {!sales && <Select triggerClassName={s.fb} aria-label="Days shown" value={picked ? 'picked' : String(half)}
            onChange={(e) => { const v = e.target.value; if (v === 'picked') return; resetPick(); setHalfPick(v === 'all' ? 'all' : v === '1' ? 1 : 0); }}>
            <option value="all">All days</option>
            <option value="0">1–15</option>
            <option value="1">{`16–${n}`}</option>
            {picked && <option value="picked">{markPick && markDays?.length ? (markPick === 'best' ? 'Best days' : 'Low days') : `${sel.size} day${sel.size === 1 ? '' : 's'} picked`}</option>}
          </Select>}
          {fair && (['best', 'low'] as const).map((k) => <button type="button" key={k} className={s.markBox} aria-pressed={markPick === k && fair[k].length > 0} disabled={!fair[k].length}
            title={fair.enough ? `${fair[k].length ? `${fair[k].join(', ')}. ` : ''}${MARK_HELP[k]}` : 'Needs at least 5 full days in the month.'} onClick={() => { setSel(new Set()); setDrag(null); setMarkPick(markPick === k ? null : k); }}>
            <b>{fair[k].length}</b><span><strong>{k === 'best' ? 'Best days' : 'Low days'}</strong><small>{fair[k].join(', ') || 'None'}</small></span>
          </button>)}
        </div>

        {/* Sales CRM keeps its own days line; on Home these sit in the filter line above. The day numbers carry no colours (canvas board 23B). */}
        {sales && <div className={s.daysHead}>
          <span className={s.hl}>Days</span>
          <span className={s.half} role="group" aria-label="Which half of the month">
            {([0, 1] as const).map((h) => <button type="button" key={h} aria-pressed={!picked && half === h} disabled={sel.size > 0} onClick={() => { setMarkPick(null); setHalfPick(h); }}>{h ? `16–${n}` : '1–15'}</button>)}
          </span>
          {flagged.best.length > 0 && <span className={`${s.flag} ${s.flagBest}`} title="Most work done, bigger tickets counting more">Best day{flagged.best.length > 1 ? 's' : ''} · {flagged.best.join(', ')}</span>}
          {flagged.low.length > 0 && <span className={`${s.flag} ${s.flagLow}`} title="Ticket work under 75% of their usual day">Low day{flagged.low.length > 1 ? 's' : ''} · {flagged.low.join(', ')}</span>}
        </div>}
        <div className={s.strip} aria-label="Days. Press and drag to pick a range; drag again to add another.">
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
            if (d > n) return <button type="button" key={d} className={s.ghost} tabIndex={-1} aria-hidden="true" />;
            const on = shownSel.has(d); const L = on && shownSel.has(d + 1); const Rr = on && shownSel.has(d - 1);
            const mk = marks?.marks[d];
            return <button type="button" key={d} aria-pressed={on} title={mk ? marks?.tips[d] : undefined}
              aria-label={mk ? `${d} ${mLong}, ${mk === 'best' ? 'best day' : 'low day'}` : `${d} ${mLong}`}
              className={[on ? s.on : '', data && offDay(data, dateOf(month, d)) ? s.off : '', L ? s.cl : '', Rr ? s.cr : '', mk === 'best' ? s.best : mk === 'low' ? s.low : ''].join(' ')}
              onMouseDown={(e) => { if (e.button) return; e.preventDefault(); setMarkPick(null); setDrag({ a: d, b: d, base: new Set(sel) }); }}
              onMouseEnter={() => { if (drag) setDrag({ ...drag, b: d }); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMarkPick(null); setSel(sel.size === 1 && sel.has(d) ? new Set() : new Set([d])); } }}>{d}</button>;
          })}
        </div>

        {showKpis && data && <div className={s.kg}>
          {(['Work', 'Trends'] as const).map((g) => {
            const group = tiles.filter((t) => t.group === g); if (!group.length) return null;
            const units = group.reduce((a, t) => a + (t.wide ? 2 : 1), 0);
            return <div key={g} className={s.kgp} style={{ '--n': units, '--c': group.length } as CSSProperties}>
              <div className={s.kgh}><i />{g}</div>
              <div className={s.kgi}>{group.map((t) => <div key={t.label} className={`${s.tile} ${t.wide ? s.wide : ''} ${t.sm ? s.sm : ''}`} {...(t.tip ? tipOn(t.tip) : {})}>
                <div className={s.tl}>{t.label}</div><div className={s.tv}>{t.value}</div>{t.sub != null && <div className={s.ts}>{t.sub}</div>}
              </div>)}</div>
            </div>;
          })}
        </div>}
        {/* Below the days: KPIs first, then the colour key; each keeps its place whether one or both are open (owner, 7 Dec). */}
        {showKey && <SalesCrmTimelineKey />}
      </header>

      <section className={`${s.card} ${s.flush}`}>
        {!personId && !peopleQuery.isLoading && <div className={s.state}>No one in your team to show.</div>}
        {(peopleQuery.isLoading || dataQuery.isLoading) && <div className={s.state}>Loading the timeline…</div>}
        {dataQuery.isError && <div className={s.state}>Couldn&apos;t load the timeline. Try again in a moment.</div>}
        {data && <>
          <div className={s.scroll}><div className={s.inner} ref={chartRef}>
            {sales
              ? <SalesCrmTimelineChart data={data} dates={dates} window={timeWin} kinds={kinds} tipOn={tipOn} />
              : single
              ? <DayView data={chart ?? data} month={month} d={list[0]} w={w} W={W} kinds={kinds} tk={tk} tipOn={tipOn} openTicket={openTicket} />
              : <MonthView data={chart ?? data} month={month} list={list} w={w} W={W} kinds={kinds} tk={tk} tipOn={tipOn} openTicket={openTicket} onOpenDay={(d) => { setMarkPick(null); setSel(new Set([d])); }} />}
          </div></div>
          <div className={s.pager}>
            {single && sales ? <span>{salesCrmDayTotals(data, dates[0])}</span> : single ? <DayFooter data={chart ?? data} date={dates[0]} kinds={kinds} w={w} /> : <span>{markDays?.length ? `${markPick === 'best' ? 'Best' : 'Low'} days in ${mLong}` : sel.size ? `${list.length} days picked` : `${list[0]}–${list[list.length - 1]} ${mLong}`}</span>}
            {single && <button type="button" className={s.link} onClick={resetPick}>{sales ? 'Back to all days' : `Back to ${half === 'all' ? 'all days' : half ? `16–${n}` : '1–15'}`}</button>}
          </div>
        </>}
      </section>
      <TipLayer ref={tipRef} />
    </section>
  );
}

function dragSet(drag: { a: number; b: number; base: Set<number> }) {
  const lo = Math.min(drag.a, drag.b); const hi = Math.max(drag.a, drag.b);
  const range = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const next = new Set(drag.base); const remove = range.every((d) => drag.base.has(d));
  range.forEach((d) => { if (remove) next.delete(d); else next.add(d); });
  return next;
}
const MARK_HELP = {
  best: 'Days with at least 15% more of the free time on tickets than usual, or 90% of it. Meetings and breaks are taken out first. Click to show only these days.',
  low: 'Days with at least 25% less of the free time on tickets than usual. Meetings and breaks are taken out first. Click to show only these days.',
};
const halfHours = () => Array.from({ length: 49 }, (_, i) => i * 30);

// ---------- KPI tiles ----------
function ledgerTiles(data: TimelineV2Data, month: string, list: number[], dates: string[], w: [number, number]): Tile[] {
  const U = usual(data);
  const stats = dates.map((d) => dayStat(data, d)); const wk = stats.filter((x) => x.worked);
  const span = `${U.n} working days, ${data.months.map(monthShort).join('–')}`;
  const usualTip = <M>Usual = their own average working day over {span}: {fmt1(U.done)} completed, {dur(U.work)} ticket work.</M>;
  if (!wk.length) return [{ label: 'Summary', value: '–', sub: 'No working time on the picked days', group: 'Work' }];
  const T = totalsFor(data, dates, w);
  const done = wk.flatMap((x) => x.done); const c = sizeCounts(done);
  const withT = done.filter((t) => t.est && t.est > 0); const overT = withT.filter(overTarget);
  const apText = T.approved ? `${T.approved} approved${T.self === T.approved ? ', all by themselves' : T.self ? ` (${T.self} by themselves)` : ''}` : 'none approved';
  const workedTip = <M>Worked on {T.tickets} tickets · {apText}.</M>;
  const sizeLine = done.length ? <M>Size: {c.small} small · {c.medium} medium · {c.large} large{c.none ? ` · ${c.none} with no time` : ''}. From the target time{withT.length ? ` (${withT.length} tickets)` : ''}, otherwise time spent: small under 30m, medium 30m–2h, large over 2h.</M> : null;
  const targetLine = withT.length ? (overT.length
    ? <R>Over target: {overT.length} of {withT.length} with a target ({overT.slice(0, 4).map((t) => t.k).join(', ')}{overT.length > 4 ? '…' : ''}).</R>
    : <M>Over target: 0 of {withT.length} with a target.</M>) : null;
  const rest: Tile = {
    label: 'Breaks · Untracked', value: `${dur(T.brk)} · ${dur(T.untr)}`, sub: T.auto ? `+${dur(T.auto)} not logged out` : 'total', sm: true, group: 'Work',
    tip: <><b>Time that wasn&apos;t ticket work</b>Breaks: {dur(T.brk)}{T.meet ? <><br />Meetings: {dur(T.meet)}</> : null}<br />Untracked (logged in, nothing running): {dur(T.untr)}{T.auto ? <><br />Not logged out (system closed the session): {dur(T.auto)}</> : null}{T.review ? <M>Ticket work includes {dur(T.review)} reviewing others&apos; tickets.</M> : null}</>,
  };
  if (list.length === 1) {
    const x = wk[0];
    return [
      { label: 'Completed', value: done.length, sub: `usual ${fmt1(U.done)}`, group: 'Work', tip: <><b>Completed this day</b>{workedTip}{sizeLine}{targetLine}{usualTip}</> },
      { label: 'Ticket work', value: dur(x.work), sub: <><Arrow p={pct(x.work, U.work)} /> vs usual {dur(U.work)}</>, group: 'Work', tip: <><b>Ticket work this day</b>Each minute counted once.{usualTip}</> },
      rest,
    ];
  }
  const perDay = done.length / wk.length; const workDay = wk.reduce((a, x) => a + x.work, 0) / wk.length;
  const out: Tile[] = [
    { label: 'Completed', value: <>{fmt1(perDay)}<small>/day</small></>, sub: <>{done.length} total · <Arrow p={pct(perDay, U.done)} /></>, group: 'Work', tip: <><b>Completed a day</b>{done.length} tickets over {wk.length} working days.{workedTip}{sizeLine}{targetLine}{usualTip}</> },
    { label: 'Ticket work', value: <>{dur(workDay)}<small>/day</small></>, sub: <>{dur(T.work)} total · <Arrow p={pct(workDay, U.work)} /></>, group: 'Work', tip: <><b>Ticket work a day</b>Over {wk.length} working days, each minute counted once.{usualTip}</> },
    rest,
  ];
  // Best weekday over all their data (needs at least 3 days of that weekday).
  const byW: Record<number, typeof U.all> = {};
  U.all.forEach((x) => { const wd = new Date(`${x.date}T12:00:00Z`).getUTCDay(); (byW[wd] ||= []).push(x); });
  const wN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const wFull = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const wR = Object.entries(byW).filter(([, a]) => a.length >= 3)
    .map(([wd, a]) => ({ wd: +wd, u: a.reduce((t, x) => t + x.units, 0) / a.length, m: a.reduce((t, x) => t + x.work, 0) / a.length, n: a.length }))
    .sort((a, b) => b.u - a.u || b.m - a.m);
  if (wR.length >= 2) out.push({ label: 'Best weekday', value: wN[wR[0].wd], sub: `weakest ${wN[wR[wR.length - 1].wd]}`, group: 'Trends',
    tip: <><b>By weekday</b>{wR.map((r) => <span key={r.wd} style={{ display: 'block' }}>{wFull[r.wd]}: {fmt1(r.u)} size-weighted done, {dur(r.m)} work ({r.n} days)</span>)}<M>Over {span}.</M></> });
  // Week by week inside the picked days.
  const first = new Date(`${dateOf(month, 1)}T12:00:00Z`).getUTCDay(); const off = (first + 6) % 7; const weeks: Record<number, typeof wk> = {};
  wk.forEach((x) => { const d = +x.date.slice(8); const k = Math.floor((d - 1 + off) / 7); (weeks[k] ||= []).push(x); });
  const wl = Object.keys(weeks).map(Number).sort((a, b) => a - b).map((k) => weeks[k]);
  const perWeek = (a: typeof wk) => fmt1(a.reduce((t, x) => t + x.done.length, 0) / a.length);
  if (wl.length >= 2) out.push({ label: 'Weeks', value: wl.map(perWeek).join(' → '), sub: 'done a day, by week', wide: true, group: 'Trends',
    tip: <><b>Week by week</b>{wl.map((a, i) => <span key={i} style={{ display: 'block' }}>Week {i + 1}: {perWeek(a)} done, {dur(a.reduce((t, x) => t + x.work, 0) / a.length)} work a day</span>)}</> });
  // Month against the month before: only when both have enough days with timer time.
  const prevM = data.months[data.months.length - 2];
  if (prevM) {
    const pm = Object.keys(data.days).filter((d) => d.startsWith(prevM)).map((d) => dayStat(data, d)).filter((x) => x.worked);
    const cm = Array.from({ length: daysInMonth(month) }, (_, i) => dayStat(data, dateOf(month, i + 1))).filter((x) => x.worked);
    const MIN_DAYS = 10; const pmT = pm.filter((x) => x.work > 0).length; const cmT = cm.filter((x) => x.work > 0).length;
    const pn = monthShort(prevM); const cn = monthShort(month);
    if (pm.length && (pmT < MIN_DAYS || cmT < MIN_DAYS)) {
      const [thinN, thinM] = pmT < MIN_DAYS ? [pmT, pn] : [cmT, cn];
      out.push({ label: `Vs ${pn}`, value: '–', sub: `${thinN} timer day${thinN === 1 ? '' : 's'} in ${thinM}`, group: 'Trends',
        tip: <><b>Against {pn}</b>Ticket timers ran on only {thinN} day{thinN === 1 ? '' : 's'} in {thinM}, too few to compare fairly. Needs at least {MIN_DAYS} in both months.</> });
    } else if (pm.length && cm.length) {
      const avg = (a: typeof pm, f: (x: (typeof pm)[number]) => number) => a.reduce((t, x) => t + f(x), 0) / a.length;
      const pw = avg(pm, (x) => x.work); const cw = avg(cm, (x) => x.work); const pd = avg(pm, (x) => x.done.length); const cd = avg(cm, (x) => x.done.length);
      out.push({ label: `Vs ${pn}`, value: pct(cd, pd) == null ? 'new' : <Arrow p={pct(cd, pd)} />, sub: <>done · {pct(cw, pw) == null ? '–' : <Arrow p={pct(cw, pw)} />} work</>, group: 'Trends',
        tip: <><b>Against {pn}</b>Completed a day: {fmt1(pd)} → {fmt1(cd)}<br />Ticket work a day: {dur(pw)} → {dur(cw)}<M>Whole months, per working day.</M></> });
    }
  }
  // Ticket types: only when types are actually used.
  const types: Record<string, TimelineTicket[]> = {}; done.forEach((t) => { (types[t.ty || 'No type'] ||= []).push(t); });
  const usable = Object.entries(types).filter(([, a]) => a.length >= 3);
  if (usable.length >= 2) out.push({ label: 'Types', value: usable.length, sub: 'with 3+ tickets', group: 'Trends',
    tip: <><b>Usual time by type</b>{usable.map(([k, a]) => <span key={k} style={{ display: 'block' }}>{k}: {dur(median(a.map((t) => t.wm)))} ({a.length})</span>)}</> });
  return out;
}

// ---------- chart pieces ----------
type ChartProps = {
  data: TimelineV2Data; month: string; w: [number, number]; W: number; kinds: Set<string>;
  tk: (id: string) => TimelineTicket; tipOn: (node: ReactNode) => object; openTicket: (id: string) => void;
};
const xp = (m: number, w: [number, number]) => ((m - w[0]) / (w[1] - w[0])) * 100;

function Axis({ data, w, W, tipOn }: { data: TimelineV2Data; w: [number, number]; W: number; tipOn: ChartProps['tipOn'] }) {
  // Labels every 2 hours, on even hours, always (owner, 7 Dec).
  const step = 120;
  const ticks: number[] = []; for (let m = Math.ceil(w[0] / step) * step; m <= w[1]; m += step) ticks.push(m);
  const edge = (m: number) => (xp(m, w) < 4 ? { transform: 'none' } : xp(m, w) > 96 ? { transform: 'translateX(-100%)' } : {});
  const oa = Math.max(data.office[0], w[0]); const ob = Math.min(data.office[1], w[1]);
  return <div className={s.axis}>
    {ticks.map((m) => <span key={m} style={{ left: `${xp(m, w)}%`, ...edge(m) }}>{clock(m).replace(':00', '')}</span>)}
    {ob > oa && <i className={s.office} style={{ left: `${xp(oa, w)}%`, width: `${xp(ob, w) - xp(oa, w)}%` }} {...tipOn(<><b>Office hours</b>{clock(data.office[0])} – {clock(data.office[1])}</>)} />}
  </div>;
}
function Grid({ w }: { w: [number, number] }) {
  const lines: number[] = []; for (let m = Math.ceil(w[0] / 120) * 120; m < w[1]; m += 120) if (m > w[0]) lines.push(m);
  return <>{lines.map((m) => <i key={m} className={s.gl} style={{ left: `${xp(m, w)}%` }} />)}</>;
}
function NowLine({ data, date, w, tipOn }: { data: TimelineV2Data; date: string; w: [number, number]; tipOn: ChartProps['tipOn'] }) {
  if (data.today !== date || data.nowMinute < w[0] || data.nowMinute > w[1]) return null;
  return <i className={s.now} style={{ left: `${xp(data.nowMinute, w)}%` }} {...tipOn(<><b>Now</b>{clock(data.nowMinute)}</>)} />;
}

function pieceTip(p: Piece, date: string, data: TimelineV2Data, tk: ChartProps['tk']): ReactNode {
  const t = tk(p.id); const dt = dayName(date); const time = `${clock(p.a)} – ${clock(p.b)} · ${dur(p.b - p.a)}`;
  if (p.k === 'brk') return <><b>Break · {p.id || 'break'}</b>{time}<M>{dt}</M></>;
  if (p.k === 'meet') return <><b>Meeting · {p.id}</b>{time}<M>{dt}</M></>;
  if (p.k === 'untr') return <><b>Untracked</b>{time}<M>Logged in, but no ticket, break or meeting was running.</M></>;
  if (p.k === 'auto') return <><b>Not logged out</b>{time}<M>Nothing was running and the person didn&apos;t log out. The system closed the session at {clock(p.b)}. Not counted as untracked.</M></>;
  if (p.k === 'wait') return <><b>{t.k} · {t.t}</b>Waiting for review {time}<M>{p.why === 'still waiting at punch-out' ? 'Still waiting when the day ended (shown only to punch-out).' : `Then ${p.why}.`}</M></>;
  const label = p.k === 'review' ? `Reviewing ${t.who ? `${t.who}’s ticket` : 'a ticket'}` : p.k === 'rework' ? 'Rework' : '';
  const day = data.days[date]; const on1 = day?.pin ?? day?.s1; const on2 = day?.pout ?? day?.s2;
  const stray = p.flag !== 'out' && ((on1 != null && p.full[0] < on1 - 5) || (on2 != null && p.full[1] > on2 + 5));
  const why = p.why === 'LOGOUT' ? 'Timer stopped at logout' : p.why === 'BREAK' ? 'Timer paused for a break' : p.why === 'SWITCHED' ? 'Paused: another ticket started'
    : p.why === 'STATUS_CHANGE' ? 'Stopped when the status changed' : AUTO.includes(p.why) ? 'Stopped by the system' : p.why === 'OPEN' ? 'Still running' : '';
  const est = t.est ?? 0;
  return <>
    <b>{t.k} · {t.t}</b>{label ? `${label} · ` : ''}{time}
    <M>{[t.ty, why].filter(Boolean).join(' · ')}</M>
    {p.k !== 'review' && est > 0 && (overTarget(t)
      ? <R>Target {dur(est)} · spent {dur(t.wm)} in all · {dur(t.wm - est)} over{t.done ? '' : ' so far'}.</R>
      : <M>Target {dur(est)} · spent {dur(t.wm)} in all{t.done ? '' : ' so far'}.</M>)}
    {stray && <R>Timer ran outside logged-in time ({clock(p.full[0])} – {clock(p.full[1])}) — likely left running.</R>}
    {p.flag === 'out' && <R>Timer ran while the person was logged out. Not counted.</R>}
    {AUTO.includes(p.why) && <R>Still running when the system closed the session at {clock(p.b)}. The real end time isn&apos;t known, so this time is marked not confirmed.</R>}
    {p.dbl && <R>Ran at the same time as {tk(p.dbl).k}. Counted once in the totals.</R>}
    <M>Click to open the ticket.</M>
  </>;
}
function evTip(e: [number, string, string, string], tk: ChartProps['tk']): ReactNode {
  const t = tk(e[2]);
  const what = ({ approved: e[3] === 'self' ? 'Approved by themselves' : 'Approved by the reviewer', sent: 'Sent for review', back: 'Sent back by the reviewer', overWork: 'Work due time passed', overReview: 'Review due time passed: the reviewer’s delay' } as Record<string, string>)[e[1]];
  return <><b>{t.k} · {t.t}</b>{what} at {clock(e[0])}
    {e[1] === 'overWork' && <R>Overdue from this minute.{e[3] === 'selfset' ? ' The due time was set by the person themselves.' : ''}</R>}
    {e[1] === 'overReview' && <R>Overdue from this minute.</R>}</>;
}
/** Reviewing someone's ticket says so on the bar; a wide bar adds the ticket. */
const workText = (k: string, key: string, px: number) => (k === 'review'
  ? (px > 112 ? `Review · ${key}` : px > 44 ? 'Review' : px >= 12 ? 'R' : '')
  : (px > 62 ? key : ''));
const initial = (k: string, id: string) => (k === 'untr' ? 'U' : k === 'brk' ? (id ? id[0].toUpperCase() : 'B') : k === 'meet' ? 'M' : '');

function Lane({ pieces, top, date, props }: { pieces: Piece[]; top: number; date: string; props: ChartProps }) {
  const { w, W, data, tk, tipOn, openTicket } = props; const span = w[1] - w[0];
  return <>{laneItems(pieces, w, W).map(({ it, joinPrev, joinNext, prev }) => {
    const rad = `${joinPrev ? 0 : 6}px ${joinNext ? 0 : 6}px ${joinNext ? 0 : 6}px ${joinPrev ? 0 : 6}px`;
    const pieceOf = 'piece' in it ? it.piece : (it.items.length === 1 ? it.items[0] : null);
    if (pieceOf) {
      const p = pieceOf; const same = joinPrev && !!prev && 'piece' in prev && prev.piece.k === p.k;
      const px = ((p.b - p.a) / span) * W; const isWork = WORK_KINDS.includes(p.k);
      let txt = isWork ? workText(p.k, tk(p.id).k, px) : p.k === 'wait' ? (px > 112 ? 'Waiting for review' : '') : (px >= 12 ? initial(p.k, p.id) : '');
      if (p.cutL && px > 20) txt = `‹ ${txt}`; if (p.cutR && px > 20) txt = `${txt} ›`;
      const cls = [s.seg, p.flag === 'out' ? s.out : '', AUTO.includes(p.why) && isWork ? s.unc : '', p.k === 'auto' ? s.auto : '', p.k === 'wait' ? s.wait : '', p.k === 'review' ? s.review : '', p.dbl ? s.dbl : '', txt.length > 1 ? s.left : ''].join(' ');
      const style: CSSProperties = {
        left: `${xp(p.a, w)}%`, width: `${Math.max(0.25, xp(p.b, w) - xp(p.a, w))}%`, minWidth: 3, top, borderRadius: rad,
        boxShadow: px < 8 ? 'none' : same ? 'var(--tl-edge, inset 1px 0 0 rgba(255,255,255,.8))' : 'var(--tl-edge, none)',
        ...(p.k === 'auto' ? { background: COLOR.auto } : { backgroundColor: COLOR[p.k] }),
      };
      const tip = pieceTip(p, date, data, tk);
      return isWork
        ? <button type="button" key={`${p.k}-${p.a}-${p.id}`} className={cls} data-k={p.k} style={style} {...tipOn(tip)} onClick={() => openTicket(p.id)} aria-label={`${tk(p.id).k} ${clock(p.a)} to ${clock(p.b)}`}>{txt}</button>
        : <span key={`${p.k}-${p.a}-${p.id}`} className={cls} data-k={p.k} style={style} {...tipOn(tip)}>{txt}</span>;
    }
    // A run of pieces too short to draw one by one: one block in the main colour.
    const items = 'items' in it ? it.items : [];
    const byKind: Record<string, number> = {}; items.forEach((z) => { byKind[z.k] = (byKind[z.k] ?? 0) + z.b - z.a; });
    const dom = Object.entries(byKind).sort((a, b) => b[1] - a[1])[0][0];
    const tks = [...new Set(items.filter((z) => WORK_KINDS.includes(z.k)).map((z) => tk(z.id).k))];
    const rest = Object.entries(byKind).filter(([k]) => !WORK_KINDS.includes(k)).map(([k, m]) => `${dur(m)} ${k === 'untr' ? 'untracked' : k === 'brk' ? 'break' : k === 'meet' ? 'meeting' : 'not logged out'}`);
    const what = [tks.length ? `Worked on ${tks.join(', ')}` : '', ...rest].filter(Boolean).join(' · ');
    return <span key={`g-${it.a}`} className={s.seg} data-k={dom} {...tipOn(<><b>Quick switching</b>{clock(it.a)} – {clock(it.b)} · {dur(it.b - it.a)}<M>{what}</M><M>Too short to draw one by one. Open the day to see each.</M></>)}
      style={{ left: `${xp(it.a, w)}%`, width: `${Math.max(0.25, xp(it.b, w) - xp(it.a, w))}%`, minWidth: MIN_PX, top, borderRadius: rad, ...(dom === 'auto' ? { background: COLOR.auto } : { backgroundColor: COLOR[dom] }) }} />;
  })}</>;
}
function SesGaps({ x, w, W, tipOn }: { x: TimelineDayData; w: [number, number]; W: number; tipOn: ChartProps['tipOn'] }) {
  const ss = (x.ses ?? []).filter((z) => z[1] > w[0] && z[0] < w[1]);
  return <>{ss.slice(0, -1).map((z, i) => {
    const a = z[1]; const b = ss[i + 1][0]; const wpx = ((b - a) / (w[1] - w[0])) * W;
    return <i key={i} className={s.sesgap} style={{ left: `calc(${xp(a, w)}% - 1px)`, width: Math.max(4, wpx + 2) }}
      {...tipOn(<><b>Logged out {clock(a)} – {clock(b)}</b>{dur(b - a)} between session {i + 1} and session {i + 2}</>)} />;
  })}</>;
}

/** The bar row an overdue line sits on: its own ticket's bar at that minute, else the first row. The line is one bar high plus 3px each side (owner, 29 Dec 2026). */
const overLane = (laid: [Piece, number][], e: [number, string, string, string]) => laid.find(([p]) => p.id === e[2] && p.a <= e[0] && e[0] <= p.b)?.[1] ?? 0;

function MonthView(props: ChartProps & { list: number[]; onOpenDay: (d: number) => void }) {
  const { data, month, list, w, W, kinds, tk, tipOn, onOpenDay } = props;
  const mn = monthShort(month);
  return <div style={{ '--lc': `${LC}px` } as CSSProperties}>
    <div className={s.hdr}><div className={s.lh}>Date</div><Axis data={data} w={w} W={W} tipOn={tipOn} /></div>
    {list.map((d) => {
      const date = dateOf(month, d); const off = offDay(data, date); const x = data.days[date];
      const st1 = x ? (x.pin ?? x.s1) : null; const st2 = x ? (x.pout ?? x.s2) : null; const nses = x?.ses?.length ?? 0;
      const io = st1 != null ? `${clock(st1)} – ${st2 != null ? clock(st2) : 'no punch-out'}` : '';
      const label = <button type="button" className={s.rl} title={`Open this day${nses > 1 ? ` · ${nses} sessions` : ''}`} onClick={() => onOpenDay(d)}>
        <b>{weekdayShort(date)} {d} {mn}</b><span>{io || (x?.st ? x.st.replaceAll('_', ' ').toLowerCase() : '')}</span>
      </button>;
      if (off && !(x && x.seg.length)) return <div key={d} className={s.row} style={{ height: 44, background: 'var(--wash)' }}>{label}<div className={s.offrow}>{off.t}</div></div>;
      if (!x || !x.seg.length) return <div key={d} className={s.row} style={{ height: 44 }}>{label}<div className={s.none}>No record{x?.st ? ` · ${x.st.replaceAll('_', ' ').toLowerCase()}` : ''}</div></div>;
      const laid = lanes(clip(x.seg, w).filter((p) => kinds.has(p.k))); const nl = Math.max(1, ...laid.map(([, l]) => l + 1));
      return <div key={d} className={s.row} style={{ height: nl * 28 + 20 }}>{label}
        <div className={s.trk}>
          <Grid w={w} />
          {Array.from({ length: nl }, (_, l) => <Lane key={l} pieces={laid.filter(([, z]) => z === l).map(([p]) => p)} top={13 + l * 28} date={date} props={props} />)}
          <SesGaps x={x} w={w} W={W} tipOn={tipOn} />
          {kinds.has('over') && x.ev.filter((e) => e[1].startsWith('over') && e[0] >= w[0] && e[0] <= w[1]).map((e, i) =>
            <i key={i} className={`${s.mk} ${s.mkOver}`} style={{ left: `calc(${xp(e[0], w)}% - 1px)`, top: 10 + overLane(laid, e) * 28, height: 28 }} {...tipOn(evTip(e, tk))} />)}
          <NowLine data={data} date={date} w={w} tipOn={tipOn} />
        </div>
      </div>;
    })}
  </div>;
}

function DayView(props: ChartProps & { d: number }) {
  const { data, month, d, w, W, kinds, tk, tipOn } = props;
  const date = dateOf(month, d); const x = data.days[date]; const off = offDay(data, date);
  const title = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const head = <div className={s.hdr}><div className={s.lh}>{title}</div><Axis data={data} w={w} W={W} tipOn={tipOn} /></div>;
  if (!x || !x.seg.length) return <div style={{ '--lc': '300px' } as CSSProperties}>{head}
    <div className={s.row} style={{ height: 64 }}><div className={s.rl}><b>{off ? off.t : 'No record'}</b></div><div className={s.none}>Nothing was recorded on this day.</div></div></div>;
  const pieces = clip(x.seg, w).filter((p) => kinds.has(p.k));
  const ws = kinds.has('wait') ? clip(waits(x), w) : [];
  const order: string[] = [];
  for (const p of [...pieces, ...ws].sort((a, b) => a.a - b.a)) if ([...WORK_KINDS, 'wait'].includes(p.k) && !order.includes(p.id)) order.push(p.id);
  const ss = (x.ses ?? []).filter((z) => z[1] > w[0] && z[0] < w[1]);
  return <div style={{ '--lc': '300px' } as CSSProperties}>
    {head}
    {ss.length > 0 && <div className={s.row} style={{ height: 44 }}>
      <div className={s.rl}><b>Logged in</b><span>{ss.length} session{ss.length > 1 ? 's' : ''} · {dur(ss.reduce((a, z) => a + z[1] - z[0], 0))}</span></div>
      <div className={s.trk}><Grid w={w} />
        {ss.map((z, i) => {
          const a = Math.max(z[0], w[0]); const e = Math.min(z[1], w[1]); const px = ((e - a) / (w[1] - w[0])) * W;
          return <span key={i} className={s.sesbar} style={{ left: `${xp(a, w)}%`, width: Math.max(4, px) }}
            {...tipOn(<><b>Session {i + 1}</b>{clock(z[0])} – {clock(z[1])} · {dur(z[1] - z[0])}<M>{z[2] ? `Not logged out. The system closed it at ${clock(z[1])}.` : 'Logged out by the person.'}</M></>)}>{px > 90 ? `Session ${i + 1}` : px > 24 ? i + 1 : ''}</span>;
        })}
        <SesGaps x={x} w={w} W={W} tipOn={tipOn} />
        <NowLine data={data} date={date} w={w} tipOn={tipOn} />
      </div>
    </div>}
    {order.map((id) => {
      const t = tk(id); const own = pieces.filter((p) => p.id === id && WORK_KINDS.includes(p.k)); const wt = ws.filter((p) => p.id === id);
      const worked = own.reduce((a, p) => a + p.b - p.a, 0);
      const laid = lanes(own); const nl = Math.max(1, ...laid.map(([, l]) => l + 1));
      const sub = [t.ty, worked ? dur(worked) : (wt.length ? 'waiting for review' : '')].filter(Boolean).join(' · ');
      return <div key={id} className={s.row} style={{ height: Math.max(44, nl * 26 + 18) }}>
        <div className={s.rl} {...tipOn(<><b>{t.k} · {t.t}</b>{t.ty}{t.pr ? ` · ${t.pr}` : ''}</>)}><b>{t.k} · {t.t}</b><span>{sub}</span></div>
        <div className={s.trk}>
          <Grid w={w} />
          {wt.length > 0 && <Lane pieces={wt} top={11} date={date} props={props} />}
          {Array.from({ length: nl }, (_, l) => <Lane key={l} pieces={laid.filter(([, z]) => z === l).map(([p]) => p)} top={11 + l * 26} date={date} props={props} />)}
          {x.ev.filter((e) => e[2] === id && e[0] >= w[0] && e[0] <= w[1]).map((e, i) => {
            if (e[1] === 'approved' && kinds.has('approved')) return <i key={i} className={`${s.dot} ${e[3] === 'self' ? s.self : ''}`} style={{ left: `${xp(e[0], w)}%`, top: 16 }} {...tipOn(evTip(e, tk))} />;
            if (e[1] === 'back') return <i key={i} className={s.mk} style={{ left: `calc(${xp(e[0], w)}% - 1px)`, top: 6, height: 32, background: 'var(--rework)' }} {...tipOn(evTip(e, tk))} />;
            if (e[1].startsWith('over') && kinds.has('over')) return <i key={i} className={`${s.mk} ${s.mkOver}`} style={{ left: `calc(${xp(e[0], w)}% - 1px)`, top: 8 + overLane(laid, e) * 26, height: 28 }} {...tipOn(evTip(e, tk))} />;
            return null;
          })}
          <NowLine data={data} date={date} w={w} tipOn={tipOn} />
        </div>
      </div>;
    })}
    {([['meet', 'Meetings'], ['brk', 'Breaks'], ['untr', 'Untracked'], ['auto', 'Not logged out']] as [Kind, string][]).map(([k, lab]) => {
      const list = pieces.filter((p) => p.k === k); if (!list.length) return null;
      return <div key={k} className={s.row} style={{ height: 44 }}>
        <div className={s.rl}><b>{lab}</b><span>{dur(list.reduce((a, p) => a + p.b - p.a, 0))} · {list.length} time{list.length > 1 ? 's' : ''}</span></div>
        <div className={s.trk}><Grid w={w} /><Lane pieces={list} top={11} date={date} props={props} /><NowLine data={data} date={date} w={w} tipOn={tipOn} /></div>
      </div>;
    })}
  </div>;
}
function DayFooter({ data, date, kinds, w }: { data: TimelineV2Data; date: string; kinds: Set<string>; w: [number, number] }) {
  const x = data.days[date];
  if (!x) return <span>1 day</span>;
  const pieces = clip(x.seg, w).filter((p) => kinds.has(p.k));
  const ids = new Set([...pieces.filter((p) => WORK_KINDS.includes(p.k)).map((p) => p.id), ...(kinds.has('wait') ? waits(x).map((z: RawSeg) => z[3]) : [])]);
  const a = x.pin ?? x.s1; const b = x.pout ?? x.s2;
  return <span>{ids.size} ticket{ids.size === 1 ? '' : 's'} · started {a != null ? clock(a) : '—'} · ended {b != null ? clock(b) : 'no punch-out'}</span>;
}
