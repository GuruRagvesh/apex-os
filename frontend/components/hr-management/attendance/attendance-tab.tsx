'use client';

// HR Management -> Attendance. Four views behind one row of small buttons:
// Attendance analytics, Daily register, Requests and Monthly register. Every
// read goes through the HR endpoints (/hr-analytics/attendance*), which apply
// the PR 1 scope rule on the server. Decisions, "Transfer to…", Other
// approvals, the day panel, the month drawer and the monthly report download
// are the Attendance Console's own, unchanged. The filter row and the KPI
// cards sit in the green header, as on People.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { useAuthStore } from '@apex/core-identity';
import p from '../people/people.module.css';
import { HrHero } from '../hr-shell';
import { httpStatus } from '../http-error';
import { DatePicker, type Preset } from '../people/people-tab';

/** Longest analytics range (owner decision 7 Dec 2026: memory stays bounded). The server refuses longer. */
export const ATTENDANCE_MAX_MONTHS = 12;
import { addMonths, pickOf } from '../people/people-range';
import type { EmploymentBucket } from '../people/people-types';
import { IconSearch, TipProvider } from '../people/people-ui';
import { attendanceApi, attendanceKeys, type AttendanceFilters } from './attendance-api';
import type { AttendanceTabData, DailyRegisterData, MonthlyRegisterData, RequestsData } from './attendance-types';
import { AttendanceKpis } from './attendance-kpis';
import { AttendanceAnalytics } from './attendance-charts';
import { AttendanceDaily } from './attendance-daily';
import { AttendanceMonthly } from './attendance-monthly';
import { AttendanceRequestsView } from './attendance-requests-view';
import { hrApprovalsHref } from '../approvals/hr-approvals-href';
import { PersonDayPanel } from '../../attendance/analytics/PersonDayPanel';
import { RegisterEmployeeDaysDrawer } from '../../attendance/RegisterEmployeeDaysDrawer';
import a from './attendance.module.css';
import { addDays, cx } from './attendance-ui';
import { AttendanceImportDialog } from './attendance-import-dialog';
import { ExportDialog } from './export-dialog';
import { ImportChoice, type ImportKind } from './import-choice';
import { HolidayImportDialog } from './holiday-import-dialog';
import { LeaveBalanceImportDialog } from './leave-balance-import-dialog';
import { LeaveBalances } from './leave-balances';
import { registerEditApi } from './register-edit-api';
import { LeaveNumberDialog, RegisterEditDialog, type EditTarget } from './register-edit';

const IMPORT_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 17v3h16v-3" /></svg>;

/** HR's own attendance sheet is imported by an Admin or Super Admin (the server's rule too). */
function isAdminRole(user: unknown): boolean {
  const role = (user as { role?: unknown } | null)?.role;
  const name = typeof role === 'string' ? role : (role as { name?: string } | undefined)?.name;
  return name === 'ADMIN' || name === 'SUPER_ADMIN';
}

const EXPORT_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5" /><path d="M4 17v3h16v-3" /></svg>;

const EMPTY: AttendanceFilters = { from: '', to: '', departmentId: '', type: '', search: '' };
const VIEWS = ['analytics', 'daily', 'requests', 'monthly', 'balances'] as const;
type View = (typeof VIEWS)[number];
/** How far back the monthly register steps (the server allows the same ten years). */
const MONTHS_BACK = 119;

export interface AttendanceFixture {
  analytics: AttendanceTabData;
  daily: DailyRegisterData;
  monthly: MonthlyRegisterData;
  requests: RequestsData;
}

const VIEW_CARDS: Array<{ key: View; title: string; icon: React.ReactNode }> = [
  {
    key: 'analytics',
    title: 'Attendance analytics',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" /></svg>,
  },
  {
    key: 'daily',
    title: 'Daily register',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  },
  {
    key: 'requests',
    title: 'Requests',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z" /><path d="M8 9h8M8 12h5" /></svg>,
  },
  {
    key: 'monthly',
    title: 'Monthly register',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  },
  {
    key: 'balances',
    title: 'Leave balances',
    icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 20h16" /><path d="M7 16V9M12 16V5M17 16v-4" /></svg>,
  },
];

function viewFromHash(): View {
  const h = window.location.hash.slice(1);
  // #import (the sidebar's Import sheet link) shows the daily register with the import choice over it.
  if (h === 'import') return 'daily';
  return (VIEWS as readonly string[]).includes(h) ? (h as View) : 'analytics';
}
function onHashChange(cb: () => void) {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
}

/** Last day of a yyyy-MM month. */
function monthEndOf(month: string) {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** The Attendance Console's day panel for one person of the daily register, over the page. */
function DayPanel({ rows, id, date, isHr, onPick, onReviews }: { rows: DailyRegisterData['rows']; id: string; date: string; isHr: boolean; onPick: (id: string | null) => void; onReviews: () => void }) {
  const at = rows.findIndex((r) => r.personId === id);
  const row = rows[at];
  if (!row) return null;
  return (
    <div className={a.dayPanel}>
      <PersonDayPanel
        key={`${row.personId}-${date}`}
        person={{ id: row.personId, name: row.name, department: row.department, employeeId: row.employeeCode }}
        date={date}
        isHr={isHr}
        onClose={() => onPick(null)}
        onPrev={at > 0 ? () => onPick(rows[at - 1].personId) : undefined}
        onNext={at < rows.length - 1 ? () => onPick(rows[at + 1].personId) : undefined}
        onOpenReviews={onReviews}
        loadDay={attendanceApi.personDay}
      />
    </div>
  );
}

function failText(error: unknown, what: string) {
  const status = httpStatus(error);
  return status === 403 ? `You do not have access to ${what}.` : status === 404 ? 'Attendance is not switched on.' : `Could not load ${what}. Try again later.`;
}

/** `fixture` (dev only): render this data instead of calling the server, to compare the page with the design. */
export function AttendanceTab({ fixture }: { fixture?: AttendanceFixture } = {}) {
  const router = useRouter();
  const [filters, setFilters] = useState<AttendanceFilters>(EMPTY);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [searchText, setSearchText] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [corrections, setCorrections] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** The registers show only the people who have left. */
  const [left, setLeft] = useState(false);
  const [dayPerson, setDayPerson] = useState<string | null>(null);
  const [monthPerson, setMonthPerson] = useState<{ userId: string; name: string } | null>(null);
  const [importing, setImporting] = useState<'' | 'choose' | ImportKind>('');
  /** A number, a day or a row of the registers, open to edit or delete. */
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [leaveOf, setLeaveOf] = useState<{ userId: string; name: string } | null>(null);
  const [toast, setToast] = useState('');
  const client = useQueryClient();
  /** A change typed in a register: every page that is open reads the days again. */
  const saved = async (msg: string) => {
    setToast(msg);
    await client.invalidateQueries();
  };
  const { user } = useAuthStore();
  const canImport = isAdminRole(user);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // The shown view lives in the URL hash, so a link or a reload opens the same view.
  const view = useSyncExternalStore(onHashChange, viewFromHash, () => 'analytics' as View);
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchText.trim() ? f : { ...f, search: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);
  const show = (v: View) => {
    if (window.location.hash.slice(1) === v) return;
    window.history.replaceState(null, '', `#${v}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  // Opened from APEX INTELLIGENCE (#analytics) the page shows only the analytics; from APEX WORKFORCE, only the other views.
  const inWorkforce = view !== 'analytics';

  const base = { retry: false, staleTime: 60_000, placeholderData: keepPreviousData, meta: { persist: false } } as const;
  const analytics = useQuery({ ...base, queryKey: attendanceKeys.analytics(filters), queryFn: () => attendanceApi.analytics(filters), enabled: !fixture });
  const data = fixture?.analytics ?? analytics.data;
  // The sidebar's Import sheet link (#import): ask which sheet, for those allowed, then settle on the daily register.
  const importScope = data?.scope;
  useEffect(() => {
    if (window.location.hash !== '#import' || !importScope) return;
    if (importScope === 'COMPANY' && canImport && !fixture) setImporting('choose'); // eslint-disable-line react-hooks/set-state-in-effect
    window.history.replaceState(null, '', '#daily');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, [importScope, canImport, fixture, view]);
  // An old #requests link for HR or an admin: the requests are on HR approvals now.
  useEffect(() => {
    if (view === 'requests' && importScope === 'COMPANY' && !fixture) router.replace(hrApprovalsHref('attendance'));
  }, [view, importScope, fixture, router]);
  const today = data?.range.today ?? '';
  const date = day || today;
  const mon = month || today.slice(0, 7);
  // The financial year today falls in: the leave balance import offers it, the next one and the two before.
  const fyNow = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < (data?.range.fyStartMonth ?? 4) ? 1 : 0);
  /** The financial year of the shown month: its paid leave left. */
  const leaveYear = Number(mon.slice(0, 4)) - (Number(mon.slice(5, 7)) < (data?.range.fyStartMonth ?? 4) ? 1 : 0);
  const daily = useQuery({ ...base, queryKey: attendanceKeys.daily(filters, date, left), queryFn: () => attendanceApi.daily(filters, date, left), enabled: !fixture && !!date && view === 'daily' });
  const monthly = useQuery({ ...base, queryKey: attendanceKeys.monthly(filters, mon, left), queryFn: () => attendanceApi.monthly(filters, mon, left), enabled: !fixture && !!mon && view === 'monthly' });
  // "Other approvals" come from the review queue; the HR request summary still reads every type.

  if (analytics.isError && !data) return <section className={p.card}><p className={p.sub}>{failText(analytics.error, 'Attendance')}</p></section>;
  if (!data) return <section className={p.card}><p className={p.sub}>Loading Attendance…</p></section>;

  const range = { from: filters.from || data.range.fromMonth, to: filters.to || data.range.toMonth };
  const shownPreset = preset ?? pickOf(range.from, range.to, data.range.today.slice(0, 7), data.range.fyStartMonth);
  const teamEmpty = data.scope === 'TEAM' && data.filters.departments.length === 0;
  const filtered = !!(filters.departmentId || filters.type || filters.search);
  // HR and admins decide requests on HR approvals (owner, 14 Dec 2026); managers keep them here for their team.
  const onApprovals = data.scope === 'COMPANY' && !fixture;
  // HR and admins change attendance from the registers; the server checks again.
  const canEdit = data.scope === 'COMPANY' && !fixture;
  const openCorrections = () => {
    if (onApprovals) router.push(hrApprovalsHref('attendance', true));
    else {
      setCorrections(true);
      show('requests');
    }
  };
  const reset = () => {
    setFilters(EMPTY);
    setPreset(null);
    setSearchText('');
    setDay('');
    setMonth('');
  };
  // Reset is off while it would change nothing; the hover says why.
  const resettable = Object.values(filters).some((v) => v !== '') || preset !== null || searchText !== '' || day !== '' || month !== '';
  const dailyData = fixture?.daily ?? daily.data;
  const monthlyData = fixture?.monthly ?? monthly.data;
  const loading = (what: string) => <section className={cx('card', 'mt')}><p className={p.sub}>Loading {what}…</p></section>;
  const failed = (e: unknown, what: string) => <section className={cx('card', 'mt')}><p className={p.sub}>{failText(e, what)}</p></section>;

  return (
    <TipProvider>
      <HrHero>
        <div className={p.fr} role="search" aria-label="Attendance filters">
          <DatePicker data={{ range: { ...data.range, earliestMonth: null } }} value={range} preset={shownPreset} maxMonths={ATTENDANCE_MAX_MONTHS} onApply={(r, pr) => { setFilters({ ...filters, ...r }); setPreset(pr); }} />
          <div className={p.sel}>
            <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
              <option value="">All departments</option>
              {data.filters.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </SearchableSelect>
          </div>
          <div className={p.sel}>
            <Select aria-label="Employment type" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value as EmploymentBucket | '' })}>
              <option value="">All employment types</option>
              {data.filters.types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </Select>
          </div>
          <div className={p.search}>
            <IconSearch />
            <input placeholder="Search by name" aria-label="Search employee by name" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <button type="button" className={p.reset} onClick={reset} disabled={!resettable} title={resettable ? undefined : 'Nothing to reset: no filter is set'}>Reset</button>
        </div>
        {!teamEmpty && <AttendanceKpis data={data} />}
      </HrHero>

      {teamEmpty ? (
        <section className={cx('card')}><p className={p.empty}>No one reports to you yet, so there is nothing to show.</p></section>
      ) : (
        <div aria-busy={analytics.isFetching}>
          {inWorkforce && <nav className={cx('views')} aria-label="Attendance views">
            {VIEW_CARDS.filter((v) => v.key !== 'analytics' && (v.key !== 'balances' || (data.scope === 'COMPANY' && !fixture)) && (v.key !== 'requests' || !onApprovals)).map((v) => (
              <button key={v.key} type="button" data-v={v.key} className={cx(view === v.key && 'on')} aria-pressed={view === v.key} onClick={() => show(v.key)}>
                {v.icon}{v.title}
              </button>
            ))}
            {data.scope === 'COMPANY' && (
              <button
                type="button"
                data-v="import"
                className={cx('act')}
                disabled={!canImport || !!fixture}
                title={canImport ? undefined : 'Admin or Super Admin only'}
                onClick={() => setImporting('choose')}
              >
                {IMPORT_ICON}Import sheet
              </button>
            )}
            <button type="button" data-v="export" className={cx('act')} disabled={!!fixture} onClick={() => setExporting(true)}>
              {EXPORT_ICON}Export sheet
            </button>
          </nav>}

          {view === 'analytics' && <AttendanceAnalytics data={data} />}

          {view === 'daily' &&
            (dailyData ? (
              <AttendanceDaily
                data={dailyData}
                left={left}
                onLeft={setLeft}
                onPick={fixture ? undefined : (r) => setDayPerson(r.personId)}
                onEdit={canEdit ? setEditing : undefined}
                onSaved={saved}
                filtered={filtered}
                onPrev={() => setDay(addDays(date, -1))}
                onNext={() => date < today && setDay(addDays(date, 1))}
                onCorrections={() => {
                  openCorrections();
                }}
              />
            ) : daily.isError ? failed(daily.error, 'the daily register') : loading('the daily register'))}

          {view === 'requests' && !onApprovals && <AttendanceRequestsView key={String(corrections)} filters={filters} corrections={corrections} alertDays={data.assumptions.waitingAlertDays} fixture={fixture?.requests} />}

          {view === 'monthly' &&
            (monthlyData ? (
              <AttendanceMonthly
                data={monthlyData}
                left={left}
                onLeft={setLeft}
                onPick={fixture ? undefined : (r) => setMonthPerson({ userId: r.personId, name: r.name })}
                onEdit={canEdit ? setEditing : undefined}
                onLeave={canEdit ? (r) => setLeaveOf({ userId: r.personId, name: r.name }) : undefined}
                onSaveLeave={canEdit ? async (r, value) => {
                  await registerEditApi.setLeaveNumbers(r.personId, { year: leaveYear, left: value });
                  await saved(`${r.name}: Paid leave left saved`);
                } : undefined}
                filtered={filtered}
                target={data.assumptions.targetPct.value}
                canPrev={mon > addMonths(today.slice(0, 7), -MONTHS_BACK)}
                onPrev={() => setMonth(addMonths(mon, -1))}
                onNext={() => mon < today.slice(0, 7) && setMonth(addMonths(mon, 1))}
              />
            ) : monthly.isError ? failed(monthly.error, 'the monthly register') : loading('the monthly register'))}

          {view === 'balances' && data.scope === 'COMPANY' && !fixture && <LeaveBalances onToast={setToast} />}

        </div>
      )}
      {editing && <RegisterEditDialog target={editing} onClose={() => setEditing(null)} />}
      {leaveOf && <LeaveNumberDialog userId={leaveOf.userId} name={leaveOf.name} year={leaveYear} onClose={() => setLeaveOf(null)} />}
      {dayPerson && dailyData && <DayPanel rows={dailyData.rows} id={dayPerson} date={date} isHr={data.scope === 'COMPANY'} onPick={setDayPerson} onReviews={() => { setDayPerson(null); openCorrections(); }} />}
      {exporting && (
        <ExportDialog
          today={today}
          month={view === 'monthly' ? mon : today.slice(0, 7)}
          departments={data.filters.departments}
          types={data.filters.types}
          company={data.scope === 'COMPANY'}
          onClose={() => setExporting(false)}
          onDone={(m) => { setExporting(false); setToast(m); }}
        />
      )}
      {importing === 'choose' && <ImportChoice onPick={setImporting} onClose={() => setImporting('')} />}
      {importing === 'attendance' && <AttendanceImportDialog onClose={() => setImporting('')} onDone={(m) => { setImporting(''); setToast(m); }} />}
      {importing === 'balances' && <LeaveBalanceImportDialog years={[1, 0, -1, -2].map((n) => fyNow + n)} onClose={() => setImporting('')} onDone={(m) => { setImporting(''); setToast(m); show('balances'); }} />}
      {importing === 'holidays' && <HolidayImportDialog onClose={() => setImporting('')} onDone={(m) => { setImporting(''); setToast(m); }} />}
      {toast && <div className={cx('toast')} role="status">{toast}</div>}
      <RegisterEmployeeDaysDrawer employee={monthPerson} from={`${mon}-01`} to={monthEndOf(mon)} onClose={() => setMonthPerson(null)} />
    </TipProvider>
  );
}
