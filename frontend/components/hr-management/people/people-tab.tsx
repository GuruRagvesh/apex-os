'use client';

// HR Management -> People. One request to GET /hr-analytics/people carries the
// whole tab; dates, department, type and search are applied on the server.
import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import s from './people.module.css';
import { peopleApi, peopleKeys, type PeopleFilters } from './people-api';
import type { EmploymentBucket, PeopleTabData } from './people-types';
import { QUICK_PICKS, monthLabel, monthOptions, pickOf, quickRange, rangeLabel } from './people-range';
import { pct } from './people-format';
import { PeopleKpis } from './people-kpis';
import { PeopleUpcoming } from './people-upcoming';
import { PeopleMakeup, PeopleMovement } from './people-charts';
import { PeopleList } from './people-list';

const EMPTY: PeopleFilters = { from: '', to: '', departmentId: '', type: '', search: '' };

function DatePicker({ data, value, onChange }: { data: PeopleTabData; value: { from: string; to: string }; onChange: (r: { from: string; to: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLDivElement>(null);
  const thisMonth = data.range.today.slice(0, 7);
  const fy = data.range.fyStartMonth;
  const pick = pickOf(value.from, value.to, thisMonth, fy);
  const months = monthOptions(thisMonth, 120);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  return (
    <div className={s.dateWrap} ref={ref}>
      <button type="button" className={s.dateBtn} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setDraft(value); setOpen(!open); }}>
        {pick === 'custom' ? 'Custom' : QUICK_PICKS.find((p) => p.key === pick)!.label} · {rangeLabel(value.from, value.to)}
      </button>
      {open && (
        <div className={s.popover} role="dialog" aria-label="Pick dates">
          <div className={s.picks}>
            {QUICK_PICKS.map((p) => (
              <button key={p.key} type="button" className={`${s.chip} ${pick === p.key ? s.chipOn : ''}`} onClick={() => { onChange(quickRange(p.key, thisMonth, fy)); setOpen(false); }}>
                {p.label}
              </button>
            ))}
          </div>
          <div className={s.monthRow}>
            <label>From
              <select className={s.control} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })}>
                {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
              </select>
            </label>
            <label>To
              <select className={s.control} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })}>
                {months.filter((m) => m >= draft.from).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
              </select>
            </label>
          </div>
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={draft.from > draft.to} onClick={() => { onChange(draft); setOpen(false); }}>Apply</button>
        </div>
      )}
    </div>
  );
}

export function PeopleTab() {
  const [filters, setFilters] = useState<PeopleFilters>(EMPTY);
  const [searchText, setSearchText] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchText.trim() ? f : { ...f, search: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const query = useQuery({
    queryKey: peopleKeys.tab(filters),
    queryFn: () => peopleApi.get(filters),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
    // Person-level data: never kept in the browser's saved cache.
    meta: { persist: false },
  });
  const data = query.data;

  if (query.isError && !data) {
    const status = isAxiosError(query.error) ? query.error.response?.status : undefined;
    return (
      <section className={s.card}>
        <p className={s.sub}>{status === 403 ? 'You do not have access to People.' : status === 404 ? 'People is not switched on.' : 'Could not load People. Try again later.'}</p>
      </section>
    );
  }
  if (!data) return <section className={s.card}><p className={s.sub}>Loading People…</p></section>;

  const range = { from: filters.from || data.range.fromMonth, to: filters.to || data.range.toMonth };
  const changed = filters.from || filters.to || filters.departmentId || filters.type || searchText;
  const teamEmpty = data.scope === 'TEAM' && data.filters.departments.length === 0 && data.list.everyone.total === 0 && data.list.moving.total === 0;

  return (
    <div className={s.tab} aria-busy={query.isFetching}>
      <div className={s.filters} role="search" aria-label="People filters">
        <DatePicker data={data} value={range} onChange={(r) => setFilters({ ...filters, ...r })} />
        <select className={s.control} aria-label="Department" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
          <option value="">All departments</option>
          {data.filters.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
        <select className={s.control} aria-label="Employment type" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value as EmploymentBucket | '' })}>
          <option value="">All types</option>
          {data.filters.types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <input className={`${s.control} ${s.search}`} type="search" placeholder="Search people by name" aria-label="Search people by name" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
        {changed && <button type="button" className={s.btn} onClick={() => { setFilters(EMPTY); setSearchText(''); }}>Reset</button>}
      </div>

      <div className={s.notes}>
        <span className={s.pill}>{data.scope === 'COMPANY' ? 'Whole company' : 'Your team'}</span>
        <span>Attrition flag {pct(data.assumptions.attritionFlagLevel.value)} <span className={s.confirm}>to confirm</span></span>
        <span>Probation length {data.assumptions.probationLengthMonths.value} months <span className={s.confirm}>to confirm</span></span>
        {data.dataGaps.map((g) => <span key={g.key}>· {g.text}</span>)}
      </div>

      {teamEmpty ? (
        <section className={s.card}><p className={s.empty}>No one reports to you yet, so there is nothing to show.</p></section>
      ) : (
        <>
          <PeopleKpis data={data} />
          <PeopleUpcoming data={data} />
          <PeopleMakeup data={data} />
          <PeopleMovement data={data} />
          <PeopleList data={data} filters={filters} />
          <p className={s.footer}>The filters drive every card except Upcoming, which always shows the next 30 days.</p>
        </>
      )}
    </div>
  );
}
