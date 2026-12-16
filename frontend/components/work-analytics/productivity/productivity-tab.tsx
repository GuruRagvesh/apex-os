'use client';

// Analytics -> Work and Productivity -> Productivity (docs/design/work-productivity/wp-productivity.html).
// Three views behind the design's view cards; the open one is read from
// GET /work-analytics/productivity/{view} with the filters, and every view's
// response carries the eight KPI cards. Every number is added up on the server.
// The filter row and the KPI cards sit in the green header, as on Workday.
// Same structure as workday-tab.tsx (copied, then changed: views, gaps paging, wording).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SearchableSelect } from '@apex/shared-ui';
import { httpStatus } from '@/components/hr-management/http-error';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { DatePicker, type Preset } from '@/components/hr-management/people/people-tab';
import { pickOf, rangeLabel } from '@/components/hr-management/people/people-range';
import { IconCalendar, IconChevron, IconSearch, TipProvider } from '@/components/hr-management/people/people-ui';
import { WpHero } from '../work-shell';
import { noDataNote } from '../no-data-note';
import { useCsvDownload } from '../use-csv-download';
import { workApi, workKeys, type ProductivityView } from '../work-api';
import { fyStartMonthOf } from '../tickets/tickets-query';
import { IconBars, IconPeople, IconWarn } from '../tickets/tickets-ui';
import { EMPTY_PRODUCTIVITY_QUERY, viewFromHash, type GapsPick, type ProductivityServerView, type ProductivityUiQuery } from './productivity-query';
import { ProductivityKpis } from './productivity-kpis';
import { ProductivityCoverage } from './productivity-charts';
import { ProductivityGaps, ProductivityPeople } from './productivity-views';
import { px } from './productivity-ui';

export type ProductivityFixture = Record<ProductivityServerView, ProductivityView>;

const VIEW_CARDS: Array<{ key: ProductivityServerView; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'coverage', title: 'Work coverage', text: 'How much work has a ticket record', icon: <IconBars /> },
  { key: 'gaps', title: 'Recording gaps', text: 'Days where records do not agree', icon: <IconWarn /> },
  { key: 'people', title: 'Coverage by person', text: 'A to Z, with who needs a look', icon: <IconPeople /> },
];
const FIRST_PAGE: GapsPick = { kind: 'all', page: 1 };

function onHashChange(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}
const readView = () => viewFromHash(window.location.hash);

function Note({ text }: { text: string }) {
  return <section className={px('card', 'mt')}><p className={px('sub')} style={{ padding: '16px 0 0' }}>{text}</p></section>;
}

const noSubscribe = () => () => {};

/**
 * Rendered only in the browser, as Tickets is (the shared tooltip adds its
 * element only where `document` exists). Until then the green header (from the
 * shell) and a loading note show, never an empty area.
 *
 * `fixture` (dev only): render this data instead of calling the server, to compare the page with the design.
 */
export function ProductivityTab(props: { fixture?: ProductivityFixture } = {}) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  return inBrowser ? <ProductivityTabView {...props} /> : <Note text="Loading…" />;
}

function ProductivityTabView({ fixture }: { fixture?: ProductivityFixture } = {}) {
  const [filters, setFilters] = useState<ProductivityUiQuery>(EMPTY_PRODUCTIVITY_QUERY);
  const csv = useCsvDownload();
  const [gaps, setGaps] = useState<GapsPick>(FIRST_PAGE);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');

  // The shown view lives in the URL hash (#coverage, #gaps, #people), as in the design.
  const view = useSyncExternalStore(onHashChange, readView, () => 'coverage' as ProductivityServerView);
  const show = (v: ProductivityServerView) => {
    if (window.location.hash.slice(1) === v) return;
    window.history.replaceState(null, '', `#${v}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  // New filters start the gaps list again from its first page, all kinds.
  const filter = (f: ProductivityUiQuery) => {
    setFilters(f);
    setGaps(FIRST_PAGE);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      const q = searchText.trim();
      setFilters((f) => (f.q === q ? f : { ...f, q }));
      // The search text changed: the gaps list starts again from its first page.
      setGaps(FIRST_PAGE);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const query = useQuery({
    queryKey: workKeys.productivityView(view, filters, gaps),
    queryFn: () => workApi.getProductivityView(view, filters, gaps),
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
    return <Note text="Could not load Work records. Try again later." />;
  }

  const opts = res?.options;
  const used = res?.filters;
  const vd = res?.state === 'ready' ? res.data : undefined;
  const range = opts && used ? { from: filters.from || used.from, to: filters.to || used.to } : null;
  const downloadCsv = () => {
    if (fixture || !range) return;
    void csv.download(() => workApi.productivityCsv({ ...filters, from: range.from, to: range.to }), `productivity-by-person-${range.from}-to-${range.to}.csv`);
  };
  const fy = opts ? fyStartMonthOf(opts) : 4;
  const shownPreset: Preset = preset ?? (range && opts ? pickOf(range.from, range.to, opts.currentMonth, fy) : 'thisFy');
  const showDepartments = res?.scope.kind === 'COMPANY' && (opts?.departments.length ?? 0) > 1;
  const reset = () => {
    filter(EMPTY_PRODUCTIVITY_QUERY);
    setPreset(null);
    setSearchText('');
  };
  const body = () => {
    if (!vd || vd.view !== view || !used) return <Note text={noDataNote('Work records', query, 'Could not load this view. Try again later.')} />;
    switch (vd.view) {
      case 'coverage':
        return <ProductivityCoverage data={vd} filters={used} />;
      case 'gaps':
        return <ProductivityGaps data={vd} pick={gaps} onPick={setGaps} />;
      case 'people':
        return <ProductivityPeople data={vd} onCsv={downloadCsv} csvBusy={csv.busy} csvError={csv.error} />;
    }
  };

  return (
    <TipProvider>
      <WpHero>
        <div className={px('fr')} role="search" aria-label="Work records filters">
          {range && opts ? (
            <DatePicker
              data={{ range: { today: `${opts.currentMonth}-01`, fyStartMonth: fy, earliestMonth: opts.firstMonth } }}
              value={range}
              preset={shownPreset}
              onApply={(r, p) => {
                filter({ ...filters, ...r });
                setPreset(p);
              }}
            />
          ) : (
            <button type="button" className={px('ctl')} disabled aria-label="Dates (loading)">
              <IconCalendar />
              <span>{range ? rangeLabel(range.from, range.to) : '—'}</span>
              <IconChevron className={px('cv')} />
            </button>
          )}
          {showDepartments && (
            <div className={px('sel')}>
              <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => filter({ ...filters, departmentId: e.target.value })}>
                <option value="">All departments</option>
                {opts!.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SearchableSelect>
            </div>
          )}
          <div className={px('search')}>
            <IconSearch />
            <input placeholder="Search person" aria-label="Search by person" maxLength={80} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <button type="button" className={px('reset')} onClick={reset}>Reset</button>
        </div>
        <ProductivityKpis kpis={vd?.kpis} />
      </WpHero>

      <div className={px('calm')} aria-busy={query.isFetching}>
        <nav className={px('vsw', 'v3')} aria-label="Work records views">
          {VIEW_CARDS.map((v) => (
            <button key={v.key} type="button" data-v={v.key} className={px(view === v.key && 'on')} aria-pressed={view === v.key} onClick={() => show(v.key)}>
              <i>{v.icon}</i>
              <span><b>{v.title}</b><small>{v.text}</small></span>
            </button>
          ))}
        </nav>

        <div className={px('note')}>
          <span><b>What this page is.</b> It shows how much recorded working time is backed by ticket records, and where records are missing. It does not measure how productive a person is, and people are never ranked.</span>
        </div>

        {body()}

        <div className={px('foot')}>
          Matched time is worked out from start and end times: a person’s working time (meetings removed) against their ticket timers joined together, split at midnight India time. Hours tracked and approvals are owned by Tickets; workday hours by Workday; attendance by HR Management. Nothing is changed from this page.
        </div>
      </div>
    </TipProvider>
  );
}
