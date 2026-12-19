'use client';

// HR Management -> Assets (HR and admins only). Three views behind the view
// cards, plus Add asset: Asset analytics, Asset register, Requests and
// movements. Reads go through /hr-analytics/assets*, which checks the HR
// scope on the server. Actions call the existing Inventory endpoints with
// their own rules; what the viewer's role would be refused is greyed out.
// Looks come from the Assets design (assets.module.css).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { HrHero } from '../hr-shell';
import { httpStatus } from '../http-error';
import { DatePicker, type Preset } from '../people/people-tab';
import { pickOf } from '../people/people-range';
import { TipProvider } from '../people/people-ui';
import { EMPTY_FILTERS, anyFilter, assetsApi, assetsKeys, filtersFromSearch, searchWithFilters, type AssetsFilters } from './assets-api';
import { AssetsKpis } from './assets-kpis';
import { AssetsAnalytics } from './assets-analytics';
import { AssetsRegister } from './assets-register';
import { AssetsRequests } from './assets-requests';
import { AssetsChecks } from './assets-checks';
import { AssetFormDialog } from './assets-dialogs';
import { AssetsImportDialog } from './assets-import-dialog';
import { AssetsSummaryDialog } from './assets-summary-dialog';
import type { AssetsFilterOptions, AssetsRegisterData, AssetsRequestsData, AssetsTabData, FilterOption } from './assets-types';
import { AS_ROOT, cx } from './assets-ui';

/** Dev only: the data to show instead of calling the server (the design fixture). */
export interface AssetsFixture {
  analytics: AssetsTabData;
  /** Every item and every holder; the fixture filters "Needs attention" itself. */
  register: AssetsRegisterData;
  requests: AssetsRequestsData;
  /** The type Add opens with in the fixture (the design opens it on Laptop); the real page opens with none. */
  addTypeId?: string;
}

const EMPTY = EMPTY_FILTERS;
const VIEWS = ['analytics', 'register', 'requests', 'checks'] as const;
type View = (typeof VIEWS)[number];

const VIEW_CARDS: Array<{ key: View | 'summary' | 'add' | 'import'; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'analytics', title: 'Asset analytics', text: 'Inventory, health, specs, lifecycle, cost', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" /></svg> },
  { key: 'register', title: 'Asset register', text: 'Who has what · every item', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg> },
  { key: 'requests', title: 'Asset forms', text: 'Forms sent, given and returned', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3" /></svg> },
  { key: 'checks', title: 'To check', text: 'From imported sheets', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></svg> },
  { key: 'summary', title: 'Asset summary', text: 'Free, in use, in repair by type', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 10v10" /></svg> },
  { key: 'add', title: 'Add asset', text: 'New item or type', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg> },
  { key: 'import', title: 'Import sheet', text: 'Excel, CSV or JSON', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 21h14" /></svg> },
];

type ListKey = Exclude<keyof AssetsFilterOptions, 'departments' | 'types'>;
type HeaderKey = 'category' | 'entity' | 'model' | 'status' | 'ownership' | 'year' | 'warranty' | 'age';
/** Category, Company, Year added and Age were taken off this page (owner, 17 Dec 2026); the calendar's Quick pick has the age ranges. */
export const REMOVED_FILTERS = ['category', 'entity', 'year', 'age'] as const;
/** The design's other header filters, at the design's widths. Each narrows every card, chart, the register, its CSV and the given / returned list. */
export const HEADER_FILTERS: Array<{ key: HeaderKey; list: ListKey; all: string; w: number; label: string; why: string }> = [
  { key: 'model', list: 'models', all: 'All models', w: 177, label: 'Model', why: 'Brand and model as written on the item (any case).' },
  { key: 'status', list: 'statuses', all: 'All statuses', w: 119, label: 'Status', why: 'Where the item is today. Damaged and Missing are flags on top, so an item can be in use and damaged.' },
  { key: 'ownership', list: 'ownerships', all: 'Owned or rented', w: 145, label: 'Owned or rented', why: 'Bought by the company, or rented from a vendor.' },
  { key: 'warranty', list: 'warranties', all: 'Any warranty', w: 158, label: 'Warranty', why: 'Active: more than 60 days left. Ending: within 60 days. Ended: the date has passed. Not recorded: no warranty date.' },
];
const NO_LIST = 'Not available: the server did not send these choices';

/** The filters in the address bar on first load (none on the server). */
/** An old link that still carries a removed filter would narrow the page with nothing on screen to show it, so those are dropped. */
const withoutRemoved = (f: AssetsFilters): AssetsFilters => ({ ...f, ...Object.fromEntries(REMOVED_FILTERS.map((k) => [k, ''])) });
const initialFilters = (): AssetsFilters => (typeof window === 'undefined' ? EMPTY : withoutRemoved(filtersFromSearch(window.location.search)));

function viewFromHash(): View {
  const h = window.location.hash.slice(1);
  return (VIEWS as readonly string[]).includes(h) ? (h as View) : 'analytics';
}
function onHashChange(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

function failText(error: unknown, what: string) {
  const status = httpStatus(error);
  return status === 403 ? `You do not have access to ${what}.` : status === 404 ? 'Assets is not switched on.' : `Could not load ${what}. Try again later.`;
}

/** `fixture` (dev only): render this data instead of calling the server, to compare the page with the design. */
export function AssetsTab({ fixture }: { fixture?: AssetsFixture } = {}) {
  const client = useQueryClient();
  const [filters, setFilters] = useState<AssetsFilters>(initialFilters);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState(() => initialFilters().search);
  const [regView, setRegView] = useState<'asset' | 'person'>('person');
  // The register opens on All items; Needs attention is the second choice (owner, 17 Dec 2026).
  const [attention, setAttention] = useState(false);
  // Retired items (sold, lost, scrapped, returned to the vendor) are out of the register unless asked for.
  const [retired, setRetired] = useState(false);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState('');
  const [note, setNote] = useState('');

  // "Needs attention" only narrows the By asset list (the design's default there).
  const attOn = regView === 'asset' && attention;
  const retiredOn = regView === 'asset' && !attOn && retired;
  const view = useSyncExternalStore(onHashChange, viewFromHash, () => 'analytics' as View);
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchText.trim() ? f : { ...f, search: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);
  // Every filter lives in the address bar (the #view hash and other parameters are kept), so a filtered page can be shared or reloaded.
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    const next = searchWithFilters(search, filters);
    if (next !== search) window.history.replaceState(window.history.state, '', `${pathname}${next}${hash}`);
  }, [filters]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const show = (v: View) => {
    if (window.location.hash.slice(1) === v) return;
    window.history.replaceState(null, '', `#${v}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };

  const base = { retry: false, staleTime: 60_000, placeholderData: keepPreviousData, meta: { persist: false } } as const;
  const analytics = useQuery({ ...base, queryKey: assetsKeys.analytics(filters), queryFn: () => assetsApi.analytics(filters), enabled: !fixture });
  // The register also feeds Add asset (the types and their ID prefixes).
  const register = useQuery({ ...base, queryKey: assetsKeys.register(filters, regView, attOn, retiredOn), queryFn: () => assetsApi.register(filters, regView, attOn, retiredOn), enabled: !fixture && (view === 'register' || adding) });
  const requests = useQuery({ ...base, queryKey: assetsKeys.requests(filters), queryFn: () => assetsApi.requests(filters), enabled: !fixture && view === 'requests' });
  // The "To check" list: its count on the card, and the mark on register rows. HR / admins only (the server checks).
  const checks = useQuery({ ...base, queryKey: assetsKeys.checks(), queryFn: assetsApi.checks, enabled: !fixture && view !== 'analytics' && !!analytics.data?.can.register });

  const done = async (msg: string) => {
    setToast(msg);
    if (fixture) return;
    await client.invalidateQueries({ queryKey: assetsKeys.all });
  };
  const download = async () => {
    if (fixture) return;
    setDownloading(true);
    setNote('');
    try {
      await assetsApi.downloadCsv(filters, attOn);
    } catch {
      setNote('The download did not work. Try again.');
    } finally {
      setDownloading(false);
    }
  };

  const data = fixture?.analytics ?? analytics.data;
  const registerData: AssetsRegisterData | undefined = fixture
    ? { ...fixture.register, view: regView, assets: attOn ? fixture.register.assets.filter((a) => a.attention) : fixture.register.assets }
    : register.data;
  const requestsData = fixture?.requests ?? requests.data;
  const wrap = (body: React.ReactNode) => <div className={AS_ROOT}><section className={cx('card')}><p className={cx('sub')} style={{ margin: 0, paddingTop: 16 }}>{body}</p></section></div>;
  if (analytics.isError && !data) return wrap(failText(analytics.error, 'Assets'));
  if (!data) return wrap('Loading Assets…');

  const range = { from: filters.from || data.range.fromMonth, to: filters.to || data.range.toMonth };
  // No dates in the filters = All time (every item).
  const shownPreset = preset ?? (filters.from || filters.to ? pickOf(range.from, range.to, data.range.today.slice(0, 7), data.range.fyStartMonth) : 'all');
  const reset = () => {
    setFilters(EMPTY);
    setPreset(null);
    setSearchText('');
    setAttention(false);
  };
  const box = (text: string) => <section className={cx('card', 'mt')}><p className={cx('sub')} style={{ margin: 0, paddingTop: 16 }}>{text}</p></section>;
  const filtered = anyFilter(filters);
  // Reset is off while it would change nothing: no filter, dates, preset or search, and All items (the default).
  const resettable = filtered || filters.from !== '' || filters.to !== '' || preset !== null || searchText !== '' || attention;
  // Nothing in stock for these filters: say so, rather than cards full of zeros.
  const empty = data.kpis.total === 0;
  const emptyBox = (
    <section className={cx('card', 'mt')} role="status">
      <p className={cx('sub')} style={{ margin: 0, paddingTop: 16 }}>
        {filtered ? 'No assets match these filters.' : 'No assets are recorded yet.'}{' '}
        {filtered && <button type="button" className={cx('lnk')} onClick={reset}>Reset the filters</button>}
      </p>
    </section>
  );
  const pick = (key: HeaderKey) => (e: { target: { value: string } }) => setFilters({ ...filters, [key]: e.target.value });
  const headerSelect = (h: (typeof HEADER_FILTERS)[number]) => {
    const list = data.filters[h.list] as FilterOption[] | undefined;
    const value = filters[h.key];
    if (!list) {
      return (
        <div key={h.key} className={cx('sel', 'later')} title={NO_LIST}>
          <Select aria-label={`${h.label} (${NO_LIST})`} title={NO_LIST} disabled value="" style={{ ['--w' as string]: `${h.w}px` }}><option value="">{h.all}</option></Select>
        </div>
      );
    }
    if (list.length <= 1 && !value) {
      const why = list.length ? `Every item is "${list[0].label}" today, so there is nothing to narrow.` : `No item has a ${h.label.toLowerCase()} today.`;
      return (
        <div key={h.key} className={cx('sel', 'later')} title={why}>
          <Select aria-label={h.label} title={why} disabled value="" style={{ ['--w' as string]: `${h.w}px` }}><option value="">{h.all}</option></Select>
        </div>
      );
    }
    // A value from the address bar that no item has today still shows as picked.
    const options = value && !list.some((o) => o.id === value) ? [...list, { id: value, label: value }] : list;
    return (
      <div key={h.key} className={cx('sel', 'wd')} title={h.why}>
        {/* Long lists (models) can be typed into. */}
        {options.length > 12 ? (
          <SearchableSelect aria-label={h.label} title={h.why} searchPlaceholder={`Type a ${h.label.toLowerCase()}…`} value={value} onChange={pick(h.key)} style={{ ['--w' as string]: `${h.w}px` }}>
            <option value="">{h.all}</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </SearchableSelect>
        ) : (
          <Select aria-label={h.label} title={h.why} value={value} onChange={pick(h.key)} style={{ ['--w' as string]: `${h.w}px` }}>
            <option value="">{h.all}</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </Select>
        )}
      </div>
    );
  };

  return (
    <TipProvider>
      <HrHero>
        <div className={AS_ROOT}>
          <div className={cx('fr')} role="search" aria-label="Assets filters">
            <DatePicker agePicks data={{ range: { ...data.range, earliestMonth: data.range.earliestMonth ?? null } }} value={range} preset={shownPreset} onApply={(r, pr) => { setFilters({ ...filters, ...(pr === 'all' ? { from: '', to: '' } : r) }); setPreset(pr); }} />
            <div className={cx('sel')}>
              <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
                <option value="">All departments</option>
                {data.filters.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </SearchableSelect>
            </div>
            <div className={cx('sel')}>
              <Select aria-label="Asset type" value={filters.typeId} onChange={(e) => setFilters({ ...filters, typeId: e.target.value })}>
                <option value="">All asset types</option>
                {data.filters.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </Select>
            </div>
            <div className={cx('search')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input placeholder="Person, asset tag or model" aria-label="Search by person, asset tag or model" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </div>
            {HEADER_FILTERS.map(headerSelect)}
            <button type="button" className={cx('reset')} onClick={reset} disabled={!resettable} title={resettable ? undefined : 'Nothing to reset: no filter is set'}>Reset</button>
          </div>
          {filters.rent === 'missing' && (
            <p className={cx('sub')} style={{ margin: '8px 0 0' }}>
              Showing rented items with no monthly rent recorded.{' '}
              <button type="button" className={cx('lnk')} onClick={() => setFilters({ ...filters, rent: '' })}>Show every item</button>
            </p>
          )}
          {empty ? emptyBox : <AssetsKpis data={data} onRentMissing={() => { setFilters({ ...filters, rent: 'missing' }); setAttention(false); setRegView('asset'); show('register'); }} />}
        </div>
      </HrHero>

      <div className={AS_ROOT} aria-busy={!fixture && analytics.isFetching}>
        <nav className={cx('vsw', 'av')} aria-label="Asset views">
          {/* Opened from APEX INTELLIGENCE (#analytics): analytics and the summary; from APEX WORKFORCE: the register, requests and the actions. */}
          {VIEW_CARDS.filter((v) => (view === 'analytics') === (v.key === 'analytics' || v.key === 'summary')).map((v) => {
            const on = v.key === view;
            const action = v.key === 'summary' || v.key === 'add' || v.key === 'import';
            // The import is Admin / Super Admin only on the server (Inventory's rule).
            const why = (v.key === 'add' || v.key === 'checks') && !data.can.register ? 'HR or admins only' : v.key === 'import' && !data.can.adminActions ? 'Admin or Super Admin only' : '';
            return (
              <button
                key={v.key}
                type="button"
                data-v={v.key}
                className={cx(on && 'on', action && 'act')}
                aria-pressed={action ? undefined : on}
                disabled={!!why}
                title={why || undefined}
                onClick={() => (v.key === 'summary' ? setSummary(true) : v.key === 'add' ? setAdding(true) : v.key === 'import' ? setImporting(true) : show(v.key as View))}
              >
                <i>{v.icon}</i>
                <span><b>{v.title}{v.key === 'checks' && checks.data?.open ? ` (${checks.data.open.length})` : ''}</b><small>{v.text}</small></span>
              </button>
            );
          })}
        </nav>

        {view === 'analytics' && empty && emptyBox}
        {view === 'analytics' && !empty && (
          <AssetsAnalytics
            data={data}
            onType={(typeId) => { setFilters({ ...filters, typeId }); show('register'); }}
            onAttention={() => { setAttention(true); setRegView('asset'); show('register'); }}
            onDepartment={(departmentId) => setFilters({ ...filters, departmentId })}
            onSent={(m) => void done(m)}
          />
        )}

        {view === 'register' &&
          (registerData ? (
            <AssetsRegister
              data={registerData}
              view={regView}
              attention={attention}
              retired={retired}
              onView={setRegView}
              onAttention={setAttention}
              onRetired={setRetired}
              onDownload={download}
              downloading={downloading}
              onDone={done}
              toCheck={checks.data?.openCodes ? new Set(checks.data.openCodes.map((c) => c.toUpperCase())) : undefined}
            />
          ) : register.isError ? box(failText(register.error, 'the register')) : box('Loading the register…'))}

        {view === 'checks' &&
          (checks.data?.open ? (
            <AssetsChecks
              data={checks.data}
              can={data.can.register}
              onDone={(m) => void done(m)}
              onOpenAsset={(code) => { setSearchText(code); setRegView('asset'); setAttention(false); setRetired(true); show('register'); }}
            />
          ) : checks.isError ? box(failText(checks.error, 'the To check list')) : box('Loading the To check list…'))}

        {view === 'requests' &&
          (requestsData ? <AssetsRequests data={requestsData} onDone={done} part={fixture ? undefined : 'forms'} /> : requests.isError ? box(failText(requests.error, 'requests')) : box('Loading requests…'))}

        {note && <p className={cx('sub')} role="alert" style={{ color: 'var(--alert)' }}>{note}</p>}

        {adding && (registerData ? (
          <AssetFormDialog types={registerData.types} initialTypeId={fixture?.addTypeId} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); void done(m); }} />
        ) : null)}
        {summary && <AssetsSummaryDialog data={data} filtered={filtered} onClose={() => setSummary(false)} />}
        {importing && <AssetsImportDialog onClose={() => setImporting(false)} onDone={(m) => { setImporting(false); void done(m); }} />}
        {toast &&<div className={cx('toast', 'on')} role="status">{toast}</div>}
      </div>
    </TipProvider>
  );
}
