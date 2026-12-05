'use client';

// HR Management -> Assets (HR and admins only). Three views behind the view
// cards, plus Add asset: Asset analytics, Asset register, Requests and
// movements. Reads go through /hr-analytics/assets*, which checks the HR
// scope on the server. Actions call the existing Inventory endpoints with
// their own rules; what the viewer's role would be refused is greyed out.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import p from '../people/people.module.css';
import { HrHero } from '../hr-shell';
import { httpStatus } from '../http-error';
import { DatePicker, type Preset } from '../people/people-tab';
import { pickOf } from '../people/people-range';
import { IconSearch, TipProvider } from '../people/people-ui';
import { assetsApi, assetsKeys, type AssetsFilters } from './assets-api';
import { AssetsKpis } from './assets-kpis';
import { AssetsAnalytics } from './assets-analytics';
import { AssetsRegister } from './assets-register';
import { AssetsRequests } from './assets-requests';
import { AssetFormDialog } from './assets-dialogs';
import { cx } from './assets-ui';

const EMPTY: AssetsFilters = { from: '', to: '', departmentId: '', typeId: '', search: '' };
const VIEWS = ['analytics', 'register', 'requests'] as const;
type View = (typeof VIEWS)[number];

const VIEW_CARDS: Array<{ key: View | 'add'; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'analytics', title: 'Asset analytics', text: 'Stock, health, age and money', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" /></svg> },
  { key: 'register', title: 'Asset register', text: 'Every item and who has it · download', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></svg> },
  { key: 'requests', title: 'Requests and movements', text: 'Approve requests · forms · given and returned', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z" /><path d="M8 9h8M8 12h5" /></svg> },
  { key: 'add', title: 'Add asset', text: 'Register one new item', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg> },
];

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

export function AssetsTab() {
  const client = useQueryClient();
  const [filters, setFilters] = useState<AssetsFilters>(EMPTY);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');
  const [regView, setRegView] = useState<'asset' | 'person'>('asset');
  const [attention, setAttention] = useState(false);
  const [adding, setAdding] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [toast, setToast] = useState('');
  const [note, setNote] = useState('');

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
  const analytics = useQuery({ ...base, queryKey: assetsKeys.analytics(filters), queryFn: () => assetsApi.analytics(filters) });
  // The register also feeds Add asset (the types and their ID prefixes).
  const register = useQuery({ ...base, queryKey: assetsKeys.register(filters, regView, attention), queryFn: () => assetsApi.register(filters, regView, attention), enabled: view === 'register' || adding });
  const requests = useQuery({ ...base, queryKey: assetsKeys.requests(filters), queryFn: () => assetsApi.requests(filters), enabled: view === 'requests' });

  const done = async (msg: string) => {
    setToast(msg);
    await client.invalidateQueries({ queryKey: assetsKeys.all });
  };
  const download = async () => {
    setDownloading(true);
    setNote('');
    try {
      await assetsApi.downloadCsv(filters, attention);
    } catch {
      setNote('The download did not work. Try again.');
    } finally {
      setDownloading(false);
    }
  };

  const data = analytics.data;
  if (analytics.isError && !data) return <section className={p.card}><p className={p.sub}>{failText(analytics.error, 'Assets')}</p></section>;
  if (!data) return <section className={p.card}><p className={p.sub}>Loading Assets…</p></section>;

  const range = { from: filters.from || data.range.fromMonth, to: filters.to || data.range.toMonth };
  const shownPreset = preset ?? pickOf(range.from, range.to, data.range.today.slice(0, 7), data.range.fyStartMonth);
  const reset = () => {
    setFilters(EMPTY);
    setPreset(null);
    setSearchText('');
    setAttention(false);
  };
  const loading = (what: string) => <section className={cx('card', 'mt')}><p className={p.sub}>Loading {what}…</p></section>;
  const failed = (e: unknown, what: string) => <section className={cx('card', 'mt')}><p className={p.sub}>{failText(e, what)}</p></section>;

  return (
    <TipProvider>
      <HrHero>
        <div className={p.fr} role="search" aria-label="Assets filters">
          <DatePicker data={{ range: { ...data.range, earliestMonth: null } }} value={range} preset={shownPreset} onApply={(r, pr) => { setFilters({ ...filters, ...r }); setPreset(pr); }} />
          <div className={p.sel}>
            <select aria-label="Department" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
              <option value="">All departments</option>
              {data.filters.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </div>
          <div className={p.sel}>
            <select aria-label="Asset type" value={filters.typeId} onChange={(e) => setFilters({ ...filters, typeId: e.target.value })}>
              <option value="">All asset types</option>
              {data.filters.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div className={p.search}>
            <IconSearch />
            <input placeholder="Search asset ID, model or person" aria-label="Search asset ID, model or person" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <button type="button" className={p.reset} onClick={reset}>Reset</button>
        </div>
        <AssetsKpis data={data} />
      </HrHero>

      <div aria-busy={analytics.isFetching}>
        <nav className={cx('vsw')} aria-label="Assets views">
          {VIEW_CARDS.map((v) => {
            const on = v.key === view;
            const locked = v.key === 'add' && !data.can.register;
            return (
              <button
                key={v.key}
                type="button"
                data-v={v.key}
                className={cx(on && 'on')}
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
          (register.data ? (
            <AssetsRegister
              data={register.data}
              view={regView}
              attention={attention}
              onView={setRegView}
              onAttention={setAttention}
              onDownload={download}
              downloading={downloading}
              onDone={done}
            />
          ) : register.isError ? failed(register.error, 'the register') : loading('the register'))}

        {view === 'requests' &&
          (requests.data ? <AssetsRequests data={requests.data} onDone={done} /> : requests.isError ? failed(requests.error, 'requests') : loading('requests'))}

        {note && <p className={p.sub} role="alert" style={{ color: 'var(--alert)' }}>{note}</p>}
        <div className={p.foot}>
          The date picker drives Repair cost and the charts over time; Department, Asset type and Search also filter the register and requests. Today&apos;s cards count every item now. Add, edit, issue, return and repair use the existing Inventory actions and rules, unchanged. Damaged, missing, condition and the manager view need the schema proposal, so they show &quot;—&quot; or a note.
        </div>
      </div>

      {adding && (register.data ? (
        <AssetFormDialog types={register.data.types} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); void done(m); }} />
      ) : null)}
      {toast && <div className={cx('toast')} role="status">{toast}</div>}
    </TipProvider>
  );
}
