'use client';

// Analytics -> Work and Productivity -> Workday (docs/design/work-productivity/wp-workday.html).
// Three views behind the design's view cards; the open one is read from
// GET /work-analytics/workday/{view} with the filters, and every view's
// response carries the eight KPI cards. Every number is added up on the server.
// The filter row and the KPI cards sit in the green header, as on Tickets.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SearchableSelect } from '@apex/shared-ui';
import { httpStatus } from '@/components/hr-management/http-error';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { DatePicker, type Preset } from '@/components/hr-management/people/people-tab';
import { pickOf, rangeLabel } from '@/components/hr-management/people/people-range';
import { IconCalendar, IconChevron, IconSearch, TipProvider } from '@/components/hr-management/people/people-ui';
import { WpHero } from '../work-shell';
import { workApi, workKeys, type WorkdayView } from '../work-api';
import { fyStartMonthOf } from '../tickets/tickets-query';
import { IconBars, IconPeople, IconWarn } from '../tickets/tickets-ui';
import { EMPTY_WORKDAY_QUERY, viewFromHash, type WorkdayServerView, type WorkdayUiQuery } from './workday-query';
import { WorkdayKpis } from './workday-kpis';
import { WorkdayOverview } from './workday-charts';
import { WorkdayAttention, WorkdayPeople } from './workday-views';
import { wx } from './workday-ui';

export type WorkdayFixture = Record<WorkdayServerView, WorkdayView>;

const VIEW_CARDS: Array<{ key: WorkdayServerView; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'overview', title: 'Workday overview', text: 'Recorded time and workdays', icon: <IconBars /> },
  { key: 'attention', title: 'Needs attention', text: 'Still open, over 16 hours, auto-closed', icon: <IconWarn /> },
  { key: 'people', title: 'Workday by person', text: 'A to Z, with who needs a look', icon: <IconPeople /> },
];

function onHashChange(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}
const readView = () => viewFromHash(window.location.hash);

function Note({ text }: { text: string }) {
  return <section className={wx('card', 'mt')}><p className={wx('sub')} style={{ padding: '16px 0 0' }}>{text}</p></section>;
}

const noSubscribe = () => () => {};

/**
 * Rendered only in the browser, as Tickets is (the shared tooltip adds its
 * element only where `document` exists). Until then the green header (from the
 * shell) and a loading note show, never an empty area.
 *
 * `fixture` (dev only): render this data instead of calling the server, to compare the page with the design.
 */
export function WorkdayTab(props: { fixture?: WorkdayFixture } = {}) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  return inBrowser ? <WorkdayTabView {...props} /> : <Note text="Loading…" />;
}

function WorkdayTabView({ fixture }: { fixture?: WorkdayFixture } = {}) {
  const [filters, setFilters] = useState<WorkdayUiQuery>(EMPTY_WORKDAY_QUERY);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [csv, setCsv] = useState<{ busy: boolean; error: boolean }>({ busy: false, error: false });

  // The shown view lives in the URL hash (#overview, #attention, #people), as in the design.
  const view = useSyncExternalStore(onHashChange, readView, () => 'overview' as WorkdayServerView);
  const show = (v: WorkdayServerView) => {
    if (window.location.hash.slice(1) === v) return;
    window.history.replaceState(null, '', `#${v}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  // New filters start the auto-closed list from its first page.
  const filter = (next: WorkdayUiQuery) => {
    setFilters(next);
    setPage(1);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.q === searchText.trim() ? f : { ...f, q: searchText.trim() }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const listPage = view === 'attention' ? page : 1;
  const query = useQuery({
    queryKey: workKeys.workdayView(view, filters, listPage),
    queryFn: () => workApi.getWorkdayView(view, filters, listPage),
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
    return <Note text="Could not load Workday. Try again later." />;
  }

  const opts = res?.options;
  const used = res?.filters;
  const vd = res?.state === 'ready' ? res.data : undefined;
  const range = opts && used ? { from: filters.from || used.from, to: filters.to || used.to } : null;
  const fy = opts ? fyStartMonthOf(opts) : 4;
  const shownPreset: Preset = preset ?? (range && opts ? pickOf(range.from, range.to, opts.currentMonth, fy) : 'thisFy');
  const showDepartments = res?.scope.kind === 'COMPANY' && (opts?.departments.length ?? 0) > 1;
  const reset = () => {
    filter(EMPTY_WORKDAY_QUERY);
    setPreset(null);
    setSearchText('');
  };
  const downloadCsv = async () => {
    if (fixture || !range) return;
    setCsv({ busy: true, error: false });
    try {
      const blob = await workApi.workdayCsv({ ...filters, from: range.from, to: range.to });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `workday-by-person-${range.from}-to-${range.to}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      setCsv({ busy: false, error: false });
    } catch {
      setCsv({ busy: false, error: true });
    }
  };

  const body = () => {
    if (res?.state === 'not_built') return <Note text="This view is being built." />;
    if (!vd || vd.view !== view || !used) return <Note text={query.isError ? 'Could not load this view. Try again later.' : 'Loading…'} />;
    switch (vd.view) {
      case 'overview':
        return <WorkdayOverview data={vd} filters={used} />;
      case 'attention':
        return <WorkdayAttention data={vd} timeZone={res?.timeZone} onPage={setPage} />;
      case 'people':
        return <WorkdayPeople data={vd} onCsv={downloadCsv} csvBusy={csv.busy} csvError={csv.error} />;
    }
  };

  return (
    <TipProvider>
      <WpHero>
        <div className={wx('fr')} role="search" aria-label="Workday filters">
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
            <button type="button" className={wx('ctl')} disabled aria-label="Dates (loading)">
              <IconCalendar />
              <span>{range ? rangeLabel(range.from, range.to) : '—'}</span>
              <IconChevron className={wx('cv')} />
            </button>
          )}
          {showDepartments && (
            <div className={wx('sel')}>
              <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => filter({ ...filters, departmentId: e.target.value })}>
                <option value="">All departments</option>
                {opts!.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SearchableSelect>
            </div>
          )}
          <div className={wx('search')}>
            <IconSearch />
            <input placeholder="Search person" aria-label="Search by person" maxLength={80} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <button type="button" className={wx('reset')} onClick={reset}>Reset</button>
        </div>
        <WorkdayKpis kpis={vd?.kpis} />
      </WpHero>

      <div className={wx('calm')} aria-busy={query.isFetching}>
        <nav className={wx('vsw', 'v3')} aria-label="Workday views">
          {VIEW_CARDS.map((v) => (
            <button key={v.key} type="button" data-v={v.key} className={wx(view === v.key && 'on')} aria-pressed={view === v.key} onClick={() => show(v.key)}>
              <i>{v.icon}</i>
              <span><b>{v.title}</b><small>{v.text}</small></span>
            </button>
          ))}
        </nav>

        {body()}

        <div className={wx('foot')}>
          This page shows recorded working time; it is not attendance and not a measure of performance. Auto-closed workdays and workdays that need review are kept apart from every hours figure. Attendance, hours present and leave belong to HR Management → Attendance and are not counted here. The date picker drives the overview and the date-based cards; “Now” cards and Needs review are live. Starting, ending and correcting a workday stay in the existing screens.
        </div>
      </div>
    </TipProvider>
  );
}
