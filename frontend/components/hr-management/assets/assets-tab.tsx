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
import { assetsApi, assetsKeys, type AssetsFilters } from './assets-api';
import { AssetsKpis } from './assets-kpis';
import { AssetsAnalytics } from './assets-analytics';
import { AssetsRegister } from './assets-register';
import { AssetsRequests } from './assets-requests';
import { AssetFormDialog } from './assets-dialogs';
import type { AssetsRegisterData, AssetsRequestsData, AssetsTabData } from './assets-types';
import { AS_ROOT, cx } from './assets-ui';

/** Dev only: the data to show instead of calling the server (the design fixture). */
export interface AssetsFixture {
  analytics: AssetsTabData;
  /** Every item and every holder; the fixture filters "Needs attention" itself. */
  register: AssetsRegisterData;
  requests: AssetsRequestsData;
}

const EMPTY: AssetsFilters = { from: '', to: '', departmentId: '', typeId: '', search: '' };
const VIEWS = ['analytics', 'register', 'requests'] as const;
type View = (typeof VIEWS)[number];

const VIEW_CARDS: Array<{ key: View | 'add'; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'analytics', title: 'Asset analytics', text: 'Inventory, health, specs, lifecycle, cost', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" /></svg> },
  { key: 'register', title: 'Asset register', text: 'Who has what · every item', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg> },
  { key: 'requests', title: 'Requests and movements', text: 'Requests, asset forms, given and returned', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M7 7h11l-3-3M17 17H6l3 3" /></svg> },
  { key: 'add', title: 'Add asset', text: 'New item or type', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg> },
];

/** The design's other header filters (the server cannot filter by these yet), at the design's widths. */
const LATER: Array<[string, number]> = [['All categories', 147], ['All companies', 129], ['All models', 177], ['All statuses', 119], ['Owned or rented', 145], ['Any year added', 144], ['Any warranty', 158], ['Any age', 128]];
const LATER_WHY = 'Not available yet: needs the approved schema change';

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
  const [filters, setFilters] = useState<AssetsFilters>(EMPTY);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');
  const [regView, setRegView] = useState<'asset' | 'person'>('person');
  const [attention, setAttention] = useState(true);
  // Retired items (sold, lost, scrapped, returned to the vendor) are out of the register unless asked for.
  const [retired, setRetired] = useState(false);
  const [adding, setAdding] = useState(false);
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
  const shownPreset = preset ?? pickOf(range.from, range.to, data.range.today.slice(0, 7), data.range.fyStartMonth);
  const reset = () => {
    setFilters(EMPTY);
    setPreset(null);
    setSearchText('');
    setAttention(true);
  };
  const box = (text: string) => <section className={cx('card', 'mt')}><p className={cx('sub')} style={{ margin: 0, paddingTop: 16 }}>{text}</p></section>;

  return (
    <TipProvider>
      <HrHero>
        <div className={AS_ROOT}>
          <div className={cx('fr')} role="search" aria-label="Assets filters">
            <DatePicker data={{ range: { ...data.range, earliestMonth: null } }} value={range} preset={shownPreset} onApply={(r, pr) => { setFilters({ ...filters, ...r }); setPreset(pr); }} />
            <div className={cx('sel')}>
              <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
                <option value="">All departments</option>
                {data.filters.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </SearchableSelect>
            </div>
            <div className={cx('sel', 'later')} title={LATER_WHY}>
              <Select aria-label={`${LATER[0][0]} (${LATER_WHY})`} disabled value={LATER[0][0]} style={{ ['--w' as string]: `${LATER[0][1]}px` }}><option>{LATER[0][0]}</option></Select>
            </div>
            <div className={cx('sel')}>
              <Select aria-label="Asset type" value={filters.typeId} onChange={(e) => setFilters({ ...filters, typeId: e.target.value })}>
                <option value="">All asset types</option>
                {data.filters.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </Select>
            </div>
            <div className={cx('search')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input placeholder="Person, asset tag or model" aria-label="Search by person, asset tag or model" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </div>
            {LATER.slice(1).map(([l, w]) => (
              <div key={l} className={cx('sel', 'later')} title={LATER_WHY}>
                <Select aria-label={`${l} (${LATER_WHY})`} disabled value={l} style={{ ['--w' as string]: `${w}px` }}><option>{l}</option></Select>
              </div>
            ))}
            <button type="button" className={cx('reset')} onClick={reset}>Reset</button>
          </div>
          <AssetsKpis data={data} />
        </div>
      </HrHero>

      <div className={AS_ROOT} aria-busy={!fixture && analytics.isFetching}>
        <nav className={cx('vsw', 'av')} aria-label="Asset views">
          {VIEW_CARDS.map((v) => {
            const on = v.key === view;
            const locked = v.key === 'add' && !data.can.register;
            return (
              <button
                key={v.key}
                type="button"
                data-v={v.key}
                className={cx(on && 'on', v.key === 'add' && 'act')}
                aria-pressed={v.key === 'add' ? undefined : on}
                disabled={locked}
                title={locked ? 'HR or admins only' : undefined}
                onClick={() => (v.key === 'add' ? setAdding(true) : show(v.key))}
              >
                <i>{v.icon}</i>
                <span><b>{v.title}</b><small>{v.text}</small></span>
              </button>
            );
          })}
        </nav>

        {view === 'analytics' && (
          <AssetsAnalytics
            data={data}
            onType={(typeId) => { setFilters({ ...filters, typeId }); show('register'); }}
            onAttention={() => { setAttention(true); setRegView('asset'); show('register'); }}
            onDepartment={(departmentId) => setFilters({ ...filters, departmentId })}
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
            />
          ) : register.isError ? box(failText(register.error, 'the register')) : box('Loading the register…'))}

        {view === 'requests' &&
          (requestsData ? <AssetsRequests data={requestsData} onDone={done} /> : requests.isError ? box(failText(requests.error, 'requests')) : box('Loading requests…'))}

        {note && <p className={cx('sub')} role="alert" style={{ color: 'var(--alert)' }}>{note}</p>}
        <div className={cx('foot')}>
          &ldquo;Today&rdquo; cards and tables are live; repairs, movement, purchases and rent follow the dates picked. Department, Asset type and Search filter everything. Add, edit, issue, return and repair use the existing Inventory actions and rules, unchanged. Damaged, missing, condition, company, structured specs and the manager view need the schema proposal, so they show &quot;—&quot; or a note.
        </div>

        {adding && (registerData ? (
          <AssetFormDialog types={registerData.types} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); void done(m); }} />
        ) : null)}
        {toast && <div className={cx('toast', 'on')} role="status">{toast}</div>}
      </div>
    </TipProvider>
  );
}
