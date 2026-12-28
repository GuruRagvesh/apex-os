'use client';

// HR Management › Attendance › Leave balances: everyone's paid-leave balance for
// a financial year. Allowed = the person's own balance (sheet import or an
// edit), else the leave policy's days. Used and Waiting come from leave in
// Apex. Pro rata is the check: the policy's days for the part of the year the
// person is employed, and what they have earned so far. Admin and Super Admin
// import the balance sheet and change a person's balance (with a note).
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { cx, fullDate } from './attendance-ui';
import { LeaveBalanceImportDialog } from './leave-balance-import-dialog';
import { ImportHistoryDialog, PersonHistoryDialog } from './leave-balance-history';
import { LeaveRecordDialog } from './leave-record';
import { AbsentDays } from './absent-days';
import { absentDayKeys, absentDaysApi } from './absent-days-api';
import { companyDay, daysText, failText, leaveBalanceKeys, leaveBalancesApi, type BalanceFilters, type LeaveBalanceLine, type LeaveBalancesData } from './leave-balances-api';

type Show = 'all' | 'differs' | 'over' | 'own' | 'check' | 'salary';

/** Pro rata analysis: kept, hidden until the owner confirms the company's earning rules (9 Dec 2026). */
export const SHOW_PRO_RATA = false;

/** Allowed for the year and pro rata disagree (the check). Only when the balance is a whole-year number. */
export const differs = (l: LeaveBalanceLine) => SHOW_PRO_RATA && l.kind !== 'LEFT_ON_DATE' && l.days !== null && l.proRataYear !== null && l.days !== l.proRataYear;
/** Under the rules: HR's sheet says something else than the days do; some days were cut from salary. */
const sheetDiffers = (l: LeaveBalanceLine) => !!l.rules?.check && l.rules.check.difference !== '0';
const paidBySalary = (l: LeaveBalanceLine) => !!l.rules && l.rules.salary !== '0';
const over = (l: LeaveBalanceLine) => l.left !== null && l.left < 0;

function sourceText(l: LeaveBalanceLine) {
  if (l.source === 'POLICY') return 'Leave policy';
  const what = l.source === 'SHEET' ? 'Sheet import' : 'Edited';
  return l.updatedOn ? `${what} · ${fullDate(companyDay(l.updatedOn))}` : what;
}

export function LeaveBalances({ onToast }: { onToast: (msg: string) => void }) {
  const [filters, setFilters] = useState<BalanceFilters>({ year: '', departmentId: '', search: '' });
  const [searchText, setSearchText] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [editing, setEditing] = useState<LeaveBalanceLine | null>(null);
  const [importing, setImporting] = useState(false);
  const [imports, setImports] = useState(false);
  const [historyOf, setHistoryOf] = useState<LeaveBalanceLine | null>(null);
  const [recordOf, setRecordOf] = useState<LeaveBalanceLine | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [note, setNote] = useState('');
  const [absentOpen, setAbsentOpen] = useState(false);
  // Same request the absent list makes first, so the count and the list load once.
  const absent = useQuery({ queryKey: absentDayKeys.list(''), queryFn: () => absentDaysApi.list(''), retry: false, staleTime: 30_000, meta: { persist: false } });
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.search === searchText.trim() ? f : { ...f, search: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const q = useQuery({ queryKey: leaveBalanceKeys.list(filters), queryFn: () => leaveBalancesApi.list(filters), placeholderData: keepPreviousData, retry: false, staleTime: 30_000, meta: { persist: false } });
  const data = q.data;
  const box = (text: string) => <section className={cx('card', 'mt')}><p className={cx('sub')} style={{ margin: 0, padding: '16px 0' }}>{text}</p></section>;
  if (!data) return q.isError ? box(failText(q.error, 'Leave balances could not be loaded.')) : box('Loading leave balances…');

  const lines = data.lines.filter((l) => (show === 'differs' ? differs(l) : show === 'over' ? over(l) : show === 'own' ? l.source !== 'POLICY' : show === 'check' ? sheetDiffers(l) : show === 'salary' ? paidBySalary(l) : true));
  const count = { differs: data.lines.filter(differs).length, over: data.lines.filter(over).length, own: data.lines.filter((l) => l.source !== 'POLICY').length };
  const download = async () => {
    setDownloading(true);
    setNote('');
    try {
      await leaveBalancesApi.downloadCsv({ ...filters, year: String(data.year) });
    } catch {
      setNote('The download did not work. Try again.');
    } finally {
      setDownloading(false);
    }
  };
  const onlyAdmins = data.can.change ? undefined : 'Admin or Super Admin only';

  return (
    <section className={cx('card', 'mt')} aria-busy={q.isFetching}>
      <div className={cx('ch')}>
        <h3>Leave balances · {data.label}</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className={cx('btn', absentOpen && 'p')} aria-pressed={absentOpen} onClick={() => setAbsentOpen((o) => !o)}>
            Absent days to check{absent.data?.startsAfter ? ` · ${absent.data.open.length}` : ''}
          </button>
          <button type="button" className={cx('btn')} onClick={() => setImports(true)}>Import history</button>
          <button type="button" className={cx('btn')} disabled={downloading} onClick={() => void download()}>{downloading ? 'Downloading…' : 'Download CSV'}</button>
          <button type="button" className={cx('btn', 'p')} disabled={!data.can.change} title={onlyAdmins} onClick={() => setImporting(true)}>Import balance sheet</button>
        </div>
      </div>

      {absentOpen ? (
        <AbsentDays onToast={onToast} embedded />
      ) : (
      <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '12px 0' }}>
        <div style={{ width: 130 }}>
          <Select aria-label="Financial year" value={String(data.year)} onChange={(e) => setFilters({ ...filters, year: e.target.value })}>
            {data.years.map((y) => <option key={y} value={y}>FY {String(y % 100).padStart(2, '0')}–{String((y + 1) % 100).padStart(2, '0')}</option>)}
          </Select>
        </div>
        <div style={{ width: 210 }}>
          <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
            <option value="">All departments</option>
            {data.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            <option value="none">No department</option>
          </SearchableSelect>
        </div>
        <input aria-label="Search by name or Employee ID" placeholder="Name or Employee ID" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} className={cx('btn')} style={{ fontWeight: 400, minWidth: 200, textAlign: 'left' }} />
        <div className={cx('tg')} role="group" aria-label="Show">
          {(data.ruled ? [['all', `Everyone · ${data.lines.length}`], ['salary', `Cut from salary · ${data.lines.filter(paidBySalary).length}`], ['check', `Differs from sheet · ${data.lines.filter(sheetDiffers).length}`]] as Array<[Show, string]> : [['all', `Everyone · ${data.lines.length}`], ...(SHOW_PRO_RATA ? [['differs', `Differs from pro rata · ${count.differs}`]] : []), ['over', `Over balance · ${count.over}`], ['own', `From sheet or edit · ${count.own}`]] as Array<[Show, string]>).map(([k, label]) => (
            <button key={k} type="button" className={cx(show === k && 'on')} aria-pressed={show === k} onClick={() => setShow(k)}>{label}</button>
          ))}
        </div>
      </div>
      {note && <p role="alert" style={{ color: 'var(--alert)', fontSize: 13 }}>{note}</p>}

      {lines.length === 0 ? (
        <p className={cx('sub')} style={{ padding: '16px 0' }}>{data.lines.length ? 'No one matches.' : 'No one was employed in this year.'}</p>
      ) : data.ruled ? (
        <RuledTable lines={lines} from={data.from} onOpen={setRecordOf} />
      ) : (
        <div className={cx('tw')}>
          <table className={cx('mTab')}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Balance from</th>
                <th className={cx('n')} title="Days allowed for the year (or left on the day the sheet was counted)">Allowed</th>
                <th className={cx('n')} title="Paid leave approved in Apex (after the counted-on day, for a balance counted on a day)">Used</th>
                <th className={cx('n')} title="Leave waiting for approval">Waiting</th>
                <th className={cx('n')}>Left</th>
                {SHOW_PRO_RATA && <th className={cx('n')} title="The leave policy's days for the part of the year the person is employed (joining and leaving dates)">Pro rata · year</th>}
                {SHOW_PRO_RATA && <th className={cx('n')} title="The pro rata days earned up to today">Earned so far</th>}
                {data.can.change && <th><span className="sr-only">Edit</span></th>}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.userId}>
                  <td>
                    <b>{l.name}</b>
                    <small style={{ display: 'block', color: 'var(--muted)' }}>{[l.employeeId, l.department, l.joinedOn && l.joinedOn >= data.from ? `joined ${fullDate(l.joinedOn)}` : null, l.leftOn && l.leftOn <= data.to ? `left ${fullDate(l.leftOn)}` : null].filter(Boolean).join(' · ') || '—'}</small>
                  </td>
                  <td title={l.note ?? undefined}>
                    {sourceText(l)}
                    {l.updatedBy && <small style={{ display: 'block', color: 'var(--muted)' }}>by {l.updatedBy}</small>}
                    {l.source !== 'POLICY' && <button type="button" className={cx('lnk')} style={{ fontSize: 12 }} onClick={() => setHistoryOf(l)} aria-label={`${l.name}'s balance history`}>History</button>}
                  </td>
                  <td className={cx('n')}>
                    <b>{daysText(l.days)}</b>
                    {l.kind === 'LEFT_ON_DATE' && l.asOfDate && <small style={{ display: 'block', color: 'var(--muted)' }}>left on {fullDate(l.asOfDate)}</small>}
                  </td>
                  <td className={cx('n')}>{daysText(l.used)}</td>
                  <td className={cx('n')}>{l.waiting ? daysText(l.waiting) : '—'}</td>
                  <td className={cx('n')} style={{ color: over(l) ? 'var(--alert)' : undefined, fontWeight: 700 }} title={over(l) ? `${daysText(-(l.left ?? 0))} days over the balance: unpaid` : undefined}>
                    {over(l) ? `0 (${daysText(-(l.left ?? 0))} over)` : daysText(l.left)}
                  </td>
                  {SHOW_PRO_RATA && <td className={cx('n')} style={differs(l) ? { color: '#B45309', fontWeight: 700 } : undefined} title={differs(l) ? `Allowed ${daysText(l.days)}, pro rata ${daysText(l.proRataYear)}` : undefined}>{daysText(l.proRataYear)}</td>}
                  {SHOW_PRO_RATA && <td className={cx('n')}>{daysText(l.proRataToDate)}</td>}
                  {data.can.change && (
                    <td><button type="button" className={cx('btn')} onClick={() => setEditing(l)} aria-label={`Change ${l.name}'s balance`}>Change</button></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>
      )}

      {recordOf && <LeaveRecordDialog userId={recordOf.userId} name={recordOf.name} year={data.year} canAdjust={data.can.change} onClose={() => setRecordOf(null)} onToast={onToast} />}
      {editing && <BalanceEditDialog line={editing} data={data} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); onToast(m); }} />}
      {imports && <ImportHistoryDialog year={data.year} label={data.label} onClose={() => setImports(false)} onToast={onToast} />}
      {historyOf && <PersonHistoryDialog userId={historyOf.userId} name={historyOf.name} year={data.year} label={data.label} onClose={() => setHistoryOf(null)} />}
      {importing && <LeaveBalanceImportDialog years={data.years} onClose={() => setImporting(false)} onDone={(m) => { setImporting(false); onToast(m); }} />}
    </section>
  );
}

/** Balances under the attendance and leave rules: from HR's sheet and what came after it, or from the days of the whole year. */
function RuledTable({ lines, from, onOpen }: { lines: LeaveBalanceLine[]; from: string; onOpen: (l: LeaveBalanceLine) => void }) {
  return (
    <div className={cx('tw')}>
      <table className={cx('mTab')}>
        <thead>
          <tr>
            <th>Name</th>
            <th className={cx('n')} title="From HR's sheet, or the leave the rules give for the year">Leave given</th>
            <th className={cx('n')}>Used</th>
            <th className={cx('n')} title="Leave waiting for approval">Waiting</th>
            <th className={cx('n')}>Left</th>
            <th className={cx('n')} title="Days with no leave left, or unpaid leave">Cut from salary</th>
            <th title="What HR's own balance sheet says">HR sheet</th>
            <th><span className="sr-only">Leave record</span></th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => l.rules && (
            <tr key={l.userId}>
              <td>
                <b>{l.name}</b>
                <small style={{ display: 'block', color: 'var(--muted)' }}>{[l.employeeId, l.department, l.joinedOn && l.joinedOn >= from ? `joined ${fullDate(l.joinedOn)}` : null].filter(Boolean).join(' · ') || '—'}</small>
              </td>
              <td className={cx('n')}>{l.rules.given}</td>
              <td className={cx('n')}>{l.rules.used}</td>
              <td className={cx('n')}>{l.waiting ? daysText(l.waiting) : '—'}</td>
              <td className={cx('n')} style={over(l) ? { color: 'var(--alert)' } : undefined}><b>{l.rules.left}</b><small style={{ display: 'block', color: 'var(--muted)' }}>{l.rules.pools.map((p) => `${p.name} ${p.left}`).join(' · ')}</small></td>
              <td className={cx('n')} style={paidBySalary(l) ? { color: 'var(--alert)', fontWeight: 700 } : undefined}>{l.rules.overLeave ? <>No salary<small style={{ display: 'block', color: 'var(--muted)', fontWeight: 400 }}>{l.rules.overLeave} over leave</small></> : l.rules.salary}</td>
              <td>
                {l.rules.startsFrom ? <>{l.rules.startsFrom.left} left<small style={{ display: 'block', color: 'var(--muted)' }}>on {fullDate(l.rules.startsFrom.date)}, used since then counts</small></> : !l.rules.check ? '—' : l.rules.check.difference === '0' ? `${l.rules.check.sheet} · same` : (
                  <span style={{ color: '#B45309' }}>{l.rules.check.sheet}<small style={{ display: 'block' }}>Apex has {l.rules.check.apex} ({l.rules.check.difference.startsWith('-') ? '' : '+'}{l.rules.check.difference})</small></span>
                )}
              </td>
              <td><button type="button" className={cx('btn')} onClick={() => onOpen(l)} aria-label={`${l.name}'s leave record`}>Leave record</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One person's balance, with a note saying why. Closes with × or Cancel only (a form). */
function BalanceEditDialog({ line, data, onClose, onDone }: { line: LeaveBalanceLine; data: LeaveBalancesData; onClose: () => void; onDone: (msg: string) => void }) {
  const client = useQueryClient();
  const [kind, setKind] = useState<'ALLOWED' | 'LEFT_ON_DATE'>(line.kind === 'LEFT_ON_DATE' ? 'LEFT_ON_DATE' : 'ALLOWED');
  const [days, setDays] = useState(line.days === null ? '' : String(line.days));
  const [asOf, setAsOf] = useState(line.asOfDate ?? (data.today < data.from ? data.from : data.today > data.to ? data.to : data.today));
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const n = Number(days);
  const valid = days.trim() !== '' && Number.isFinite(n) && n >= (kind === 'LEFT_ON_DATE' ? -366 : 0) && n <= 366 && Math.round(n * 2) === n * 2 && why.trim() !== '' && (kind === 'ALLOWED' || !!asOf);

  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await leaveBalancesApi.setOne(line.userId, { year: data.year, kind, days: n, asOfDate: kind === 'LEFT_ON_DATE' ? asOf : undefined, note: why.trim() });
      await client.invalidateQueries({ queryKey: leaveBalanceKeys.all });
      onDone(`${line.name}'s leave balance saved`);
    } catch (e) {
      setErr(failText(e, 'The balance could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const label = { display: 'block', fontSize: 12.5, color: 'var(--muted)', margin: '12px 0 4px' } as const;
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="lb-edit-title">
      <div className={cx('mbox')} style={{ width: 'min(460px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="lb-edit-title">{line.name} · {data.label}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" disabled={busy} onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')}>
          <div className={cx('tg')} role="group" aria-label="The balance is">
            <button type="button" className={cx(kind === 'ALLOWED' && 'on')} aria-pressed={kind === 'ALLOWED'} onClick={() => setKind('ALLOWED')}>Days for the year</button>
            <button type="button" className={cx(kind === 'LEFT_ON_DATE' && 'on')} aria-pressed={kind === 'LEFT_ON_DATE'} onClick={() => setKind('LEFT_ON_DATE')}>Days left on a day</button>
          </div>
          <label style={label} htmlFor="lb-days">{kind === 'ALLOWED' ? 'Days allowed for the year' : 'Days left'}</label>
          <input id="lb-days" type="number" min={kind === 'LEFT_ON_DATE' ? -366 : 0} max={366} step={0.5} value={days} onChange={(e) => setDays(e.target.value)} className={cx('btn')} style={{ fontWeight: 400, width: 140, textAlign: 'left' }} />
          {kind === 'LEFT_ON_DATE' && (
            <>
              <label style={label} htmlFor="lb-asof">Counted on</label>
              <input id="lb-asof" type="date" min={data.from} max={data.to} value={asOf} onChange={(e) => setAsOf(e.target.value)} className={cx('btn')} style={{ fontWeight: 400 }} />
            </>
          )}
          <label style={label} htmlFor="lb-why">Why</label>
          <textarea id="lb-why" rows={2} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 10, padding: 8, font: 'inherit', fontSize: 13 }} />
          {SHOW_PRO_RATA && <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0 0' }}>Pro rata for this year: {daysText(line.proRataYear)} · policy {daysText(line.policyDays)}</p>}
        </div>
        <div className={cx('mfoot')}>
          <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{err}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className={cx('btn', 'p')} disabled={busy || !valid} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
