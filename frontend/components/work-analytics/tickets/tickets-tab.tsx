'use client';

// Analytics -> Work and Productivity -> Tickets (docs/design/work-productivity/wp-tickets.html).
// Four views behind the design's view cards; the open one is read from
// GET /work-analytics/tickets/{view} with the filters, and every view's
// response carries the eight KPI cards. Every number is added up on the server.
// The filter row and the KPI cards sit in the green header, as on People.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { httpStatus } from '@/components/hr-management/http-error';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { DatePicker, type Preset } from '@/components/hr-management/people/people-tab';
import { pickOf, rangeLabel } from '@/components/hr-management/people/people-range';
import { IconCalendar, IconChevron, IconSearch, TipProvider } from '@/components/hr-management/people/people-ui';
import { WpHero } from '../work-shell';
import { noDataNote } from '../no-data-note';
import { useCsvDownload } from '../use-csv-download';
import { workApi, workKeys, type TicketsView } from '../work-api';
import { EMPTY_QUERY, fyStartMonthOf, hashForView, personFromUrl, viewFromHash, type TicketsServerView, type TicketsUiQuery } from './tickets-query';
import { TicketsKpis } from './tickets-kpis';
import { TicketsAnalytics } from './tickets-charts';
import { TicketsAttention, TicketsPeople, TicketsReviews } from './tickets-views';
import { IconBars, IconPeople, IconTick, IconWarn, tx } from './tickets-ui';

export type TicketsFixture = Record<TicketsServerView, TicketsView>;

const VIEW_CARDS: Array<{ key: TicketsServerView; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'analytics', title: 'Ticket analytics', text: 'Work done, flow and reviews', icon: <IconBars /> },
  { key: 'attention', title: 'Needs attention today', text: 'Overdue, late reviews, long timers', icon: <IconWarn /> },
  { key: 'people', title: 'Work by person', text: 'A to Z, with who needs a look', icon: <IconPeople /> },
  { key: 'reviews', title: 'Reviews waiting', text: 'Every ticket waiting for approval', icon: <IconTick /> },
];

function onHashChange(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}
const readView = () => viewFromHash(window.location.hash);

function Note({ text }: { text: string }) {
  return <section className={tx('card', 'mt')}><p className={tx('sub')} style={{ padding: '16px 0 0' }}>{text}</p></section>;
}

const noSubscribe = () => () => {};

/**
 * Rendered only in the browser. The shared tooltip (TipProvider) adds its
 * element only where `document` exists, so server HTML would never match the
 * first client render. HR tabs avoid it by rendering it only after data loads.
 * Until then the green header (from the shell) and a loading note show, never
 * an empty area. The shared fix is tracked in its own issue.
 *
 * `fixture` (dev only): render this data instead of calling the server, to compare the page with the design.
 */
export function TicketsTab(props: { fixture?: TicketsFixture } = {}) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  return inBrowser ? <TicketsTabView {...props} /> : <Note text="Loading…" />;
}

function TicketsTabView({ fixture }: { fixture?: TicketsFixture } = {}) {
  const [filters, setFilters] = useState<TicketsUiQuery>(() => ({ ...EMPTY_QUERY, personId: personFromUrl(window.location.search) }));
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');
  const csv = useCsvDownload();

  // The shown view lives in the URL hash (the design's names: #analytics, #today, #people, #reviews).
  const view = useSyncExternalStore(onHashChange, readView, () => 'analytics' as TicketsServerView);
  const show = (v: TicketsServerView) => {
    const h = hashForView(v);
    if (window.location.hash.slice(1) === h) return;
    window.history.replaceState(null, '', `#${h}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === searchText.trim() ? f : { ...f, q: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const query = useQuery({
    queryKey: workKeys.ticketsView(view, filters),
    queryFn: () => workApi.getTicketsView(view, filters),
    enabled: !fixture,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
    // Person-level data: never kept in the browser's saved cache.
    meta: { persist: false },
  });
  const res = fixture?.[view] ?? query.data;

  if (query.isError && !res) {
    const status = httpStatus(query.error);
    if (status === 403 || status === 404) return <HrNotAvailable />;
    return <Note text="Could not load Tickets. Try again later." />;
  }

  const opts = res?.options;
  const used = res?.filters;
  const vd = res?.state === 'ready' ? res.data : undefined;
  const range = opts && used ? { from: filters.from || used.from, to: filters.to || used.to } : null;
  const fy = opts ? fyStartMonthOf(opts) : 4;
  const shownPreset: Preset = preset ?? (range && opts ? pickOf(range.from, range.to, opts.currentMonth, fy) : 'thisFy');
  const showDepartments = res?.scope.kind === 'COMPANY' && (opts?.departments.length ?? 0) > 1;
  /** Drop the one-person filter and its ?person= (the hash stays). */
  const clearPerson = () => {
    setFilters((f) => ({ ...f, personId: '' }));
    if (window.location.search) window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
  };
  const reset = () => {
    setFilters(EMPTY_QUERY);
    setPreset(null);
    setSearchText('');
    clearPerson();
  };
  const personName = filters.personId && vd?.view === 'people' && vd.rows.length === 1 ? vd.rows[0].name : null;
  const downloadCsv = () => {
    if (fixture || !range) return;
    void csv.download(() => workApi.ticketsCsv({ ...filters, from: range.from, to: range.to }), `tickets-work-by-person-${range.from}-to-${range.to}.csv`);
  };

  const body = () => {
    if (!vd || vd.view !== view || !used) return <Note text={noDataNote('Tickets', query, 'Could not load this view. Try again later.')} />;
    switch (vd.view) {
      case 'analytics':
        return <TicketsAnalytics data={vd} filters={used} />;
      case 'attention':
        return <TicketsAttention data={vd} timeZone={res?.timeZone} />;
      case 'people':
        return <TicketsPeople data={vd} onCsv={downloadCsv} csvBusy={csv.busy} csvError={csv.error} />;
      case 'reviews':
        return <TicketsReviews data={vd} timeZone={res?.timeZone} />;
    }
  };

  return (
    <TipProvider>
      <WpHero>
        <div className={tx('fr')} role="search" aria-label="Tickets filters">
          {range && opts ? (
            <DatePicker
              data={{ range: { today: `${opts.currentMonth}-01`, fyStartMonth: fy, earliestMonth: opts.firstMonth } }}
              value={range}
              preset={shownPreset}
              onApply={(r, p) => {
                setFilters({ ...filters, ...r });
                setPreset(p);
              }}
            />
          ) : (
            <button type="button" className={tx('ctl')} disabled aria-label="Dates (loading)">
              <IconCalendar />
              <span>{range ? rangeLabel(range.from, range.to) : '—'}</span>
              <IconChevron className={tx('cv')} />
            </button>
          )}
          {showDepartments && (
            <div className={tx('sel')}>
              <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
                <option value="">All departments</option>
                {opts!.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SearchableSelect>
            </div>
          )}
          <div className={tx('sel')}>
            <Select aria-label="Work type" value={filters.workType} onChange={(e) => setFilters({ ...filters, workType: e.target.value })}>
              <option value="">All work types</option>
              {(opts?.workTypes ?? []).map((w) => <option key={w} value={w}>{w}</option>)}
            </Select>
          </div>
          <div className={tx('search')}>
            <IconSearch />
            <input placeholder="Person or ticket no." aria-label="Search by person or ticket number" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <button type="button" className={tx('reset')} onClick={reset}>Reset</button>
          {filters.personId && (
            <span className={tx('one')} role="status">
              Showing one person{personName ? `: ${personName}` : ''}
              <button type="button" onClick={clearPerson} aria-label="Show everyone again">×</button>
            </span>
          )}
        </div>
        <TicketsKpis kpis={vd?.kpis} />
      </WpHero>

      <div className={tx('calm')} aria-busy={query.isFetching}>
        <nav className={tx('vsw')} aria-label="Ticket views">
          {VIEW_CARDS.map((v) => (
            <button key={v.key} type="button" data-v={hashForView(v.key)} className={tx(view === v.key && 'on')} aria-pressed={view === v.key} onClick={() => show(v.key)}>
              <i>{v.icon}</i>
              <span><b>{v.title}</b><small>{v.text}</small></span>
            </button>
          ))}
        </nav>

        {body()}

        <div className={tx('foot')}>
          The date picker drives Ticket analytics and the date-based cards; “now” cards, Needs attention and Reviews waiting are live. Raising, approving and closing tickets stay in Tickets.
        </div>
      </div>
    </TipProvider>
  );
}
