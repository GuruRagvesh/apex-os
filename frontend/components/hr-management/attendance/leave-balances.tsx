'use client';

// HR Management › Attendance › Leave balances: everyone's paid-leave balance for
// a financial year. Allowed = the person's own balance (sheet import or an
// edit), else the leave policy's days. Used and Waiting come from leave in
// Apex. Pro rata is the check: the policy's days for the part of the year the
// person is employed, and what they have earned so far. Admin and Super Admin
// change a person's balance (with a note); the balance sheet comes in through
// Import sheet and goes out through Export sheet, above the page.
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { SearchableSelect, Select } from '@apex/shared-ui';
import { History, Pencil, Trash2 } from 'lucide-react';
import { cx, fullDate } from './attendance-ui';
import { hrApprovalsHref } from '../approvals/hr-approvals-href';
import { LeaveNumberDialog, RegisterEditDialog, type EditTarget } from './register-edit';
import { NumberButton, RowMenu } from './row-menu';
import { Info } from '../people/people-ui';
import { PersonHistoryDialog } from './leave-balance-history';
import { LeaveRecordDialog } from './leave-record';
import { AbsentDays } from './absent-days';
import { absentDayKeys, absentDaysApi } from './absent-days-api';
import { companyDay, daysText, failText, leaveBalanceKeys, leaveBalancesApi, type BalanceFilters, type LeaveBalanceLine, type LeaveBalancesData } from './leave-balances-api';

type Show = 'left' | 'all' | 'differs' | 'over' | 'own' | 'salary';

/** Pro rata analysis: kept, hidden until the owner confirms the company's earning rules (9 Dec 2026). */
export const SHOW_PRO_RATA = false;

/** Allowed for the year and pro rata disagree (the check). Only when the balance is a whole-year number. */
export const differs = (l: LeaveBalanceLine) => SHOW_PRO_RATA && l.kind !== 'LEFT_ON_DATE' && l.days !== null && l.proRataYear !== null && l.days !== l.proRataYear;
/** Under the rules: some days were cut from salary. */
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
  const [historyOf, setHistoryOf] = useState<LeaveBalanceLine | null>(null);
  const [recordOf, setRecordOf] = useState<LeaveBalanceLine | null>(null);
  /** Given or balance, opened to edit or make 0. */
  const [numberOf, setNumberOf] = useState<{ line: LeaveBalanceLine; what: 'given' | 'left'; start: EditTarget['start'] } | null>(null);
  const [day, setDay] = useState<EditTarget | null>(null);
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

  // People who left are only under Left: their year's balance stays, out of the way.
  const staff = data.lines.filter((l) => !l.hasLeft);
  const former = data.lines.filter((l) => l.hasLeft);
  const lines = show === 'left' ? former : staff.filter((l) => (show === 'differs' ? differs(l) : show === 'over' ? over(l) : show === 'own' ? l.source !== 'POLICY' : show === 'salary' ? paidBySalary(l) : true));
  const count = { differs: staff.filter(differs).length, over: staff.filter(over).length, own: staff.filter((l) => l.source !== 'POLICY').length };

  return (
    <section className={cx('card', 'mt')} aria-busy={q.isFetching}>
      <div className={cx('top', 'one')}>
        <h3 className={cx('ttl')}>Leave balances <Info tip="Each person's leave for the financial year: allowed, used, waiting and left." /></h3>
        {!absentOpen && <>
        <div className={cx('fy')}>
          <Select aria-label="Financial year" value={String(data.year)} onChange={(e) => setFilters({ ...filters, year: e.target.value })}>
            {data.years.map((y) => <option key={y} value={y}>FY {String(y % 100).padStart(2, '0')}–{String((y + 1) % 100).padStart(2, '0')}</option>)}
          </Select>
        </div>
        <div className={cx('dep')}>
          <SearchableSelect aria-label="Department" searchPlaceholder="Type a department…" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}>
            <option value="">All departments</option>
            {data.departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            <option value="none">No department</option>
          </SearchableSelect>
        </div>
        <input aria-label="Search by name or Employee ID" placeholder="Name or Employee ID" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} className={cx('btn')} />
        </>}
        <div className={cx('tg')} role="group" aria-label="Show">
          {([['all', `Active · ${staff.length}`], ...(data.ruled ? [['salary', `Salary cut · ${staff.filter(paidBySalary).length}`]] : [ ...(SHOW_PRO_RATA ? [['differs', `Differs from pro rata · ${count.differs}`]] : []), ['over', `Over balance · ${count.over}`], ['own', `From sheet or edit · ${count.own}`]]), ['left', `Left · ${former.length}`]] as Array<[Show, string]>).map(([k, label]) => (
            <button key={k} type="button" className={cx(!absentOpen && show === k && 'on')} aria-pressed={!absentOpen && show === k} onClick={() => { setShow(k); setAbsentOpen(false); }}>{label}</button>
          ))}
        </div>
        <button type="button" className={cx('btn', absentOpen && 'p')} aria-pressed={absentOpen} onClick={() => setAbsentOpen((o) => !o)}>
          Absent days to check{absent.data?.startsAfter ? ` · ${absent.data.open.length}` : ''}
        </button>
      </div>

      {absentOpen ? (
        <AbsentDays onToast={onToast} embedded />
      ) : (
      <>

      {lines.length === 0 ? (
        <p className={cx('sub')} style={{ padding: '16px 0' }}>{show !== 'left' && former.length ? `No one matches. ${former.length === 1 ? '1 person who has left is' : `${former.length} people who have left are`} under Left.` : data.lines.length ? 'No one matches.' : 'No one was employed in this year.'}</p>
      ) : data.ruled ? (
        <RuledTable lines={lines} onOpen={setRecordOf} onNumber={data.can.edit ? (line, what, start) => setNumberOf({ line, what, start }) : undefined} />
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
                {data.can.change && <th className={cx('actC')}>Action</th>}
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
                    <td className={cx('actC')}>
                      <RowMenu
                        label={`Actions for ${l.name}`}
                        actions={[
                          { label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => setEditing(l) },
                          ...(l.source !== 'POLICY' ? [{ label: 'History', icon: <History size={15} aria-hidden="true" />, onClick: () => setHistoryOf(l) }] : []),
                          { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onClick: () => setEditing({ ...l, days: 0 }) },
                        ]}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>
      )}

      {recordOf && <LeaveRecordDialog userId={recordOf.userId} name={recordOf.name} year={data.year} canAdjust={data.can.edit ?? data.can.change} onClose={() => setRecordOf(null)} onToast={onToast} onDay={data.can.edit ? (date) => setDay({ userId: recordOf.userId, name: recordOf.name, month: date.slice(0, 7), date, start: 'edit' }) : undefined} covered={!!day} />}
      {numberOf && <LeaveNumberDialog userId={numberOf.line.userId} name={numberOf.line.name} year={data.year} what={numberOf.what} given={numberOf.what === 'given' ? numberOf.line.rules?.given : undefined} start={numberOf.start} onClose={() => setNumberOf(null)} onRecord={() => { setRecordOf(numberOf.line); setNumberOf(null); }} />}
      {day && <RegisterEditDialog target={day} onClose={() => setDay(null)} />}
      {editing && <BalanceEditDialog line={editing} data={data} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); onToast(m); }} />}
      {historyOf && <PersonHistoryDialog userId={historyOf.userId} name={historyOf.name} year={data.year} label={data.label} onClose={() => setHistoryOf(null)} />}
    </section>
  );
}

/** Balances under the attendance and leave rules: from HR's sheet and what came after it, or from the days of the whole year. */
function RuledTable({ lines, onOpen, onNumber }: {
  lines: LeaveBalanceLine[];
  onOpen: (l: LeaveBalanceLine) => void;
  /** HR and admins: change what was given or what is left. */
  onNumber?: (l: LeaveBalanceLine, what: 'given' | 'left', start: EditTarget['start']) => void;
}) {
  const small = (text: string) => <small style={{ display: 'block', color: 'var(--muted)', fontWeight: 400 }}>{text}</small>;
  /** Given and Used on a balance from an older sheet, which did not say what was given and used before its day. */
  const since = (l: LeaveBalanceLine) => (l.rules?.startsFrom && !l.rules.startsFrom.totals ? small(`since ${fullDate(l.rules.startsFrom.date)}`) : null);
  return (
    <div className={cx('tw')}>
      <table className={cx('mTab')}>
        <thead>
          <tr>
            <th title="Click a name to open the person's leave record">Employee</th>
            <th title="Payroll joining date. It decides how much leave a new joiner gets">Joined Date</th>
            <th className={cx('n')} title="Total leave given this year, in days">Given</th>
            <th className={cx('n')} title="Total leave used this year, in days">Used</th>
            <th className={cx('n')} title="Days of leave waiting for approval">Pending Approvals</th>
            <th className={cx('n')} title="Total leave balance, in days">Balance</th>
            <th className={cx('n')} title="Days cut from salary (days, not rupees): no leave was left, or the leave was unpaid">Salary Cut</th>
            {onNumber && <th className={cx('actC')}>Action</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => l.rules && (
            <tr key={l.userId}>
              <td>
                <button type="button" className={cx('lnk')} onClick={() => onOpen(l)} aria-label={`${l.name}'s leave record`}><b>{l.name}</b></button>
                {small([l.employeeId, l.department, l.hasLeft ? (l.leftOn ? `left ${fullDate(l.leftOn)}` : 'left') : null].filter(Boolean).join(' · ') || '—')}
              </td>
              <td style={{ whiteSpace: 'nowrap' }}>{l.joinedOn ? fullDate(l.joinedOn) : '—'}{l.internFrom && small(`Intern from ${fullDate(l.internFrom)}`)}</td>
              <td className={cx('n')}><NumberButton label={`${l.name}: Given`} onClick={onNumber && (() => onNumber(l, 'given', 'view'))}>{l.rules.given}</NumberButton>{since(l)}</td>
              <td className={cx('n')}><NumberButton label={`${l.name}: Used`} onClick={onNumber && (() => onOpen(l))}>{l.rules.used}</NumberButton>{since(l)}</td>
              <td className={cx('n')}>{l.waiting ? (onNumber ? <a className={cx('numB')} href={hrApprovalsHref('attendance')} title="Open the requests waiting for approval">{daysText(l.waiting)}</a> : daysText(l.waiting)) : '—'}</td>
              <td className={cx('n')} style={over(l) ? { color: 'var(--alert)' } : undefined} title={l.rules.startsFrom ? `HR's sheet: ${l.rules.startsFrom.left} left on ${fullDate(l.rules.startsFrom.date)}. Leave after that day counts against it.` : undefined}><NumberButton label={`${l.name}: Balance`} onClick={onNumber && (() => onNumber(l, 'left', 'view'))}><b>{l.rules.left}</b></NumberButton>{small(l.rules.pools.map((p) => `${p.name} ${p.left}`).join(' · '))}</td>
              <td className={cx('n')} style={paidBySalary(l) ? { color: 'var(--alert)', fontWeight: 700 } : undefined}>{l.rules.overLeave ? <>No salary{small(`${l.rules.overLeave} over leave`)}</> : <NumberButton label={`${l.name}: Salary Cut`} onClick={onNumber && (() => onOpen(l))}>{l.rules.salary}</NumberButton>}</td>
              {onNumber && (
                <td className={cx('actC')}>
                  <RowMenu
                    label={`Actions for ${l.name}`}
                    actions={[
                      { label: 'Edit balance', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => onNumber(l, 'left', 'edit') },
                      { label: 'Edit given', icon: <Pencil size={15} aria-hidden="true" />, onClick: () => onNumber(l, 'given', 'edit') },
                      { label: 'Days and history', icon: <History size={15} aria-hidden="true" />, onClick: () => onOpen(l) },
                      { label: 'Delete balance', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onClick: () => onNumber(l, 'left', 'delete') },
                    ]}
                  />
                </td>
              )}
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
