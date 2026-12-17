'use client';

// HR Management -> People. One request to GET /hr-analytics/people carries the
// whole tab; dates, department, type and search are applied on the server.
// Layout follows the owner's design: the filter row and the KPI cards sit in
// the green header (through HrHero), the rest of the tab below it.
import { useEffect, useRef, useState } from 'react';
import { useLocationHash } from '../hr-view-mode';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { httpStatus } from '../http-error';
import s from './people.module.css';
import { peopleApi, peopleKeys, type PeopleFilters } from './people-api';
import type { EmploymentBucket, PeopleTabData } from './people-types';
import { AGE_PICKS, QUICK_PICKS, addMonths, ageRange, fyStartOf, monthLabel, pickOf, quickRange, rangeLabel, type AgePick, type QuickPick } from './people-range';
import { HrHero } from '../hr-shell';
import { PeopleKpis } from './people-kpis';
import { PeopleUpcoming } from './people-upcoming';
import { PeopleMakeup, PeopleMovement } from './people-charts';
import { PeopleList } from './people-list';
import { IconCalendar, IconCheck, IconChevron, IconNext, IconPrev, IconSearch, TipProvider } from './people-ui';

const EMPTY: PeopleFilters = { from: '', to: '', departmentId: '', type: '', search: '' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** How far back the picker goes (the server allows the same ten years). */
const MAX_BACK = 119;

export type Preset = QuickPick | 'all' | AgePick;
const PRESETS: Array<{ key: Preset; label: string }> = [...QUICK_PICKS, { key: 'all', label: 'All time' }, { key: 'custom', label: 'Custom' }];

export interface Range { from: string; to: string }

const fyLabel = (start: string) => `FY ${start.slice(0, 4)}–${String((Number(start.slice(0, 4)) + 1) % 100).padStart(2, '0')}`;
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

/** The design's date pop-up (also used by the Attendance tab). */
/** The last `max` months of a range (the whole range when it is not longer). */
export function capRange(r: Range, max: number): Range {
  return monthsBetween(r.from, r.to) > max ? { from: addMonths(r.to, -(max - 1)), to: r.to } : r;
}

export function DatePicker({
  data,
  value,
  preset,
  onApply,
  maxMonths,
  agePicks,
}: {
  data: { range: { today: string; fyStartMonth: number; earliestMonth?: string | null } };
  value: Range;
  preset: Preset;
  onApply: (r: Range, p: Preset) => void;
  /** Longest range the page allows. "All time" then means the last `maxMonths` months, and a longer pick is cut to its last `maxMonths`. */
  maxMonths?: number;
  /** Assets: also offer "By age" picks (Under 1 year old … 4+ years old). */
  agePicks?: boolean;
}) {
  const thisMonth = data.range.today.slice(0, 7);
  const fy = data.range.fyStartMonth;
  const oldest = addMonths(thisMonth, -MAX_BACK);
  const allFrom = maxMonths
    ? addMonths(thisMonth, -(maxMonths - 1))
    : data.range.earliestMonth && data.range.earliestMonth > oldest
      ? data.range.earliestMonth
      : oldest;
  const presets = maxMonths ? PRESETS.map((p) => (p.key === 'all' ? { ...p, label: `Last ${maxMonths} months` } : p)) : PRESETS;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ ...value, preset, year: fyStartOf(value.to, fy), pick: 'from' as 'from' | 'to' });
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!open) setDraft({ ...value, preset, year: fyStartOf(value.to, fy), pick: 'from' });
    setOpen(!open);
  };
  const choosePreset = (p: Preset) => {
    if (p === 'custom') return setDraft({ ...draft, preset: p });
    const r = p === 'all' ? { from: allFrom, to: thisMonth } : p.startsWith('age') ? ageRange(p as AgePick, thisMonth, maxMonths ? addMonths(thisMonth, -(maxMonths - 1)) : allFrom) : quickRange(p as Exclude<QuickPick, 'custom'>, thisMonth, fy);
    setDraft({ ...draft, ...r, preset: p, year: fyStartOf(r.to, fy) });
  };
  const chooseMonth = (m: string) => {
    if (draft.pick === 'from') return setDraft({ ...draft, from: m, to: m, preset: 'custom', pick: 'to' });
    const r = m < draft.from ? { from: m, to: draft.from } : { from: draft.from, to: m };
    setDraft({ ...draft, ...r, preset: 'custom', pick: 'from' });
  };

  const yearEnd = addMonths(draft.year, 11);
  const grid = Array.from({ length: 12 }, (_, i) => addMonths(draft.year, i));
  const n = monthsBetween(draft.from, draft.to);
  const label = (presets.find((p) => p.key === preset) ?? AGE_PICKS.find((p) => p.key === preset) ?? { label: 'Custom' }).label;
  const tooLong = !!maxMonths && n > maxMonths;
  const applied = maxMonths ? capRange({ from: draft.from, to: draft.to }, maxMonths) : { from: draft.from, to: draft.to };

  return (
    <>
      <button ref={btn} type="button" className={`${s.ctl} ${open ? s.open : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>
        <IconCalendar />
        <span className={s.k}>{label}</span>
        <span>{rangeLabel(value.from, value.to)}</span>
        <IconChevron className={s.cv} />
      </button>
      {open && (
        <div ref={pop} className={s.pop} role="dialog" aria-label="Choose dates">
          <div className={s.pre}>
            <div className={s.h}>Quick pick</div>
            {presets.map((p) => (
              <button key={p.key} type="button" className={draft.preset === p.key ? s.on : ''} aria-pressed={draft.preset === p.key} onClick={() => choosePreset(p.key)}>
                {p.label}
                <IconCheck />
              </button>
            ))}
            {agePicks && (
              <>
                <div className={s.h} style={{ marginTop: 10 }}>By age</div>
                {AGE_PICKS.map((p) => (
                  <button key={p.key} type="button" className={draft.preset === p.key ? s.on : ''} aria-pressed={draft.preset === p.key} onClick={() => choosePreset(p.key)}>
                    {p.label}
                    <IconCheck />
                  </button>
                ))}
              </>
            )}
          </div>
          <div className={s.cal}>
            <div className={s.ft2}>
              <button type="button" className={`${s.fld} ${draft.pick === 'from' ? s.act : ''}`} onClick={() => setDraft({ ...draft, pick: 'from' })}>
                <small>From</small><b>{monthLabel(draft.from)}</b>
              </button>
              <button type="button" className={`${s.fld} ${draft.pick === 'to' ? s.act : ''}`} onClick={() => setDraft({ ...draft, pick: 'to' })}>
                <small>To</small><b>{monthLabel(draft.to)}</b>
              </button>
            </div>
            <div className={s.yr}>
              <button type="button" className={s.ib} aria-label="Previous year" disabled={draft.year <= fyStartOf(oldest, fy)} onClick={() => setDraft({ ...draft, year: addMonths(draft.year, -12) })}>
                <IconPrev />
              </button>
              <div>
                <b>{fyLabel(draft.year)}</b>
                <span>{monthLabel(draft.year)} – {monthLabel(yearEnd)}</span>
              </div>
              <button type="button" className={s.ib} aria-label="Next year" disabled={addMonths(draft.year, 12) > thisMonth} onClick={() => setDraft({ ...draft, year: addMonths(draft.year, 12) })}>
                <IconNext />
              </button>
            </div>
            <div className={s.mg}>
              {grid.map((m) => {
                const off = m > thisMonth || m < oldest;
                const cls = [s.mc, !off && m >= draft.from && m <= draft.to && s.in, m === draft.from && s.s, m === draft.to && s.e, m === thisMonth && s.now].filter(Boolean).join(' ');
                return (
                  <button key={m} type="button" className={cls} disabled={off} aria-label={monthLabel(m)} aria-pressed={m >= draft.from && m <= draft.to} onClick={() => chooseMonth(m)}>
                    {MONTHS[Number(m.slice(5, 7)) - 1]}
                  </button>
                );
              })}
            </div>
            {tooLong && (
              <p className={s.sm} role="note" style={{ margin: '0 0 8px' }}>
                Attendance shows at most {maxMonths} months. Apply will show the last {maxMonths}: <b>{rangeLabel(applied.from, applied.to)}</b>.
              </p>
            )}
            <div className={s.pf}>
              <span className={s.sm}><b>{rangeLabel(draft.from, draft.to)}</b> · {n} month{n > 1 ? 's' : ''}</span>
              <span style={{ display: 'flex', gap: 8 }}>
                <button type="button" className={s.btn} onClick={() => setOpen(false)}>Cancel</button>
                <button type="button" className={`${s.btn} ${s.p}`} onClick={() => { onApply(applied, tooLong ? 'custom' : draft.preset); setOpen(false); }}>Apply</button>
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** `fixture` (dev only): render this data instead of calling the server, to compare the page with the design. */
export function PeopleTab({ fixture }: { fixture?: PeopleTabData } = {}) {
  const [filters, setFilters] = useState<PeopleFilters>(EMPTY);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');
  const directory = useLocationHash() === '#directory';
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchText.trim() ? f : { ...f, search: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const query = useQuery({
    queryKey: peopleKeys.tab(filters),
    queryFn: () => peopleApi.get(filters),
    enabled: !fixture,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
    // Person-level data: never kept in the browser's saved cache.
    meta: { persist: false },
  });
  const data = fixture ?? query.data;

  if (query.isError && !data) {
    const status = httpStatus(query.error);
    return (
      <section className={s.card}>
        <p className={s.sub}>{status === 403 ? 'You do not have access to People.' : status === 404 ? 'People is not switched on.' : 'Could not load People. Try again later.'}</p>
      </section>
    );
  }
  if (!data) return <section className={s.card}><p className={s.sub}>Loading People…</p></section>;

  const range = { from: filters.from || data.range.fromMonth, to: filters.to || data.range.toMonth };
  const shownPreset = preset ?? pickOf(range.from, range.to, data.range.today.slice(0, 7), data.range.fyStartMonth);
  const teamEmpty = data.scope === 'TEAM' && data.filters.departments.length === 0 && data.list.everyone.total === 0 && data.list.moving.total === 0;
  const reset = () => {
    setFilters(EMPTY);
    setPreset(null);
    setSearchText('');
  };
  // Reset is off while it would change nothing; the hover says why.
  const resettable = Object.values(filters).some((v) => v !== '') || preset !== null || searchText !== '';

  return (
    <TipProvider>
      <HrHero>
        <div className={s.fr} role="search" aria-label="People filters">
          <DatePicker data={data} value={range} preset={shownPreset} onApply={(r, p) => { setFilters({ ...filters, ...r }); setPreset(p); }} />
          <div className={s.sel}>
            <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
              <option value="">All departments</option>
              {data.filters.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </SearchableSelect>
          </div>
          <div className={s.sel}>
            <Select aria-label="Employment type" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value as EmploymentBucket | '' })}>
              <option value="">All employment types</option>
              {data.filters.types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </Select>
          </div>
          <div className={s.search}>
            <IconSearch />
            <input placeholder="Search by name" aria-label="Search employee by name" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <button type="button" className={s.reset} onClick={reset} disabled={!resettable} title={resettable ? undefined : 'Nothing to reset: no filter is set'}>Reset</button>
        </div>
        {!teamEmpty && <PeopleKpis data={data} />}
      </HrHero>

      <div className={s.tab} aria-busy={query.isFetching}>
        {teamEmpty ? (
          <section className={s.card}><p className={s.empty}>No one reports to you yet, so there is nothing to show.</p></section>
        ) : (
          <>
            {/* #directory (APEX WORKFORCE ▸ Employees): the people list. Otherwise (APEX INTELLIGENCE ▸ People): the analytics. */}
            {directory ? (
              <PeopleList data={data} filters={filters} />
            ) : (
              <>
                <PeopleUpcoming data={data} />
                <PeopleMakeup data={data} />
                <PeopleMovement data={data} />
              </>
            )}
            {data.dataGaps.length > 0 && (
              <ul className={s.gaps} aria-label="Data not recorded">
                {data.dataGaps.map((g) => <li key={g.key}>{g.text}</li>)}
              </ul>
            )}
          </>
        )}
      </div>
    </TipProvider>
  );
}
