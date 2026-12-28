'use client';

// HR Management › Attendance › Absent days to check. After the last imported
// data (leave balance sheet or attendance sheet), every working day Apex
// recorded as absent with no leave behind it waits here. HR, Admin and Super
// Admin answer: Leave (paid while the balance lasts, or unpaid) or Absent.
// Team leads and managers see their own people's days only.
// HR to review: leave approved after the month was closed; nothing changed.
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { cx, fullDate } from './attendance-ui';
import { companyDay, companyTime, daysText, failText } from './leave-balances-api';
import { absentDayKeys, absentDaysApi, dayText, type AbsentDayRow, type DecideResult } from './absent-days-api';

type Tab = 'open' | 'review' | 'answered';
const keyOf = (d: { userId: string; date: string }) => `${d.userId}|${d.date}`;

export function AbsentDays({ onToast, embedded = false }: { onToast: (msg: string) => void; embedded?: boolean }) {
  const client = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>('open');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [asLeave, setAsLeave] = useState<AbsentDayRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchText.trim()), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const q = useQuery({ queryKey: absentDayKeys.list(search), queryFn: () => absentDaysApi.list(search), placeholderData: keepPreviousData, retry: false, staleTime: 30_000, meta: { persist: false } });
  const data = q.data;
  const box = (text: string) => (embedded ? <p className={cx('sub')} style={{ padding: '16px 0' }}>{text}</p> : <section className={cx('card', 'mt')}><p className={cx('sub')} style={{ margin: 0, padding: '16px 0' }}>{text}</p></section>);
  if (!data) return q.isError ? box(failText(q.error, 'Absent days could not be loaded.')) : box('Loading absent days…');

  const can = data.can.decide;
  const reviewCount = data.open.filter((d) => d.review).length;
  const open = data.open.filter((d) => !!d.review === (tab === 'review'));
  const show = (t: Tab) => { setTab(t); setPicked(new Set()); };
  const chosen = open.filter((d) => picked.has(keyOf(d)));
  const toggle = (d: AbsentDayRow) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(keyOf(d))) n.delete(keyOf(d));
    else n.add(keyOf(d));
    return n;
  });

  const after = async (res: DecideResult, what: string) => {
    await client.invalidateQueries({ queryKey: absentDayKeys.all });
    setPicked(new Set());
    const names = new Map(open.map((d) => [keyOf(d), d.name]));
    setProblems(res.results.filter((x) => !x.ok).map((x) => `${names.get(keyOf(x)) ?? 'Someone'} · ${dayText(x.date)}: ${x.message}`));
    if (res.done) onToast(`${res.done} ${res.done === 1 ? 'day' : 'days'} ${what}`);
  };
  const keepAbsent = async (days: AbsentDayRow[]) => {
    setBusy(true);
    try {
      await after(await absentDaysApi.decide({ items: days.map((d) => ({ userId: d.userId, date: d.date })), decision: 'ABSENT' }), days[0]?.review ? 'kept as recorded' : 'kept as absent');
    } catch (e) {
      setProblems([failText(e, 'Could not be saved. Try again.')]);
    } finally {
      setBusy(false);
    }
  };
  const undo = async (id: string) => {
    setBusy(true);
    try {
      await absentDaysApi.undo(id);
      await client.invalidateQueries({ queryKey: absentDayKeys.all });
      onToast('Answer taken back; the day is listed again');
    } catch (e) {
      setProblems([failText(e, 'Could not be taken back. Try again.')]);
    } finally {
      setBusy(false);
    }
  };

  const Wrap = embedded ? 'div' : 'section';
  return (
    <Wrap className={embedded ? undefined : cx('card', 'mt')} aria-busy={q.isFetching}>
      {embedded ? (
        data.startsAfter && <p className={cx('sub')} style={{ margin: '12px 0 0' }}>Absent days after {fullDate(data.startsAfter)}, the last imported data</p>
      ) : (
        <div className={cx('ch')}>
          <h3>Absent days to check</h3>
          {data.startsAfter && <span className={cx('sub')} style={{ margin: 0 }}>After {fullDate(data.startsAfter)}, the last imported data</span>}
        </div>
      )}

      {!data.startsAfter && !reviewCount ? (
        <p className={cx('sub')} style={{ padding: '16px 0' }}>Starts after the first leave balance or attendance sheet import.</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '12px 0' }}>
            <div className={cx('tg')} role="group" aria-label="Show">
              <button type="button" className={cx(tab === 'open' && 'on')} aria-pressed={tab === 'open'} onClick={() => show('open')}>To answer · {data.open.length - reviewCount}</button>
              {(reviewCount > 0 || tab === 'review') && <button type="button" className={cx(tab === 'review' && 'on')} aria-pressed={tab === 'review'} onClick={() => show('review')}>HR to review · {reviewCount}</button>}
              <button type="button" className={cx(tab === 'answered' && 'on')} aria-pressed={tab === 'answered'} onClick={() => show('answered')}>Answered · {data.answered.length}</button>
            </div>
            <input aria-label="Search by name or Employee ID" placeholder="Name or Employee ID" maxLength={100} value={searchText} onChange={(e) => setSearchText(e.target.value)} className={cx('btn')} style={{ fontWeight: 400, minWidth: 200, textAlign: 'left' }} />
            {/* Always on screen (greyed out until a day is ticked), so ticking never moves the list. */}
            {can && tab === 'open' && open.length > 0 && (
              <span style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                <button type="button" className={cx('btn', 'p')} disabled={busy || !chosen.length} onClick={() => setAsLeave(chosen)}>{chosen.length ? `Mark ${chosen.length} as leave` : 'Mark as leave'}</button>
                <button type="button" className={cx('btn')} disabled={busy || !chosen.length} onClick={() => void keepAbsent(chosen)}>{chosen.length ? `Keep ${chosen.length} absent` : 'Keep absent'}</button>
              </span>
            )}
          </div>
          {problems.length > 0 && (
            <div role="alert" style={{ border: '1px solid var(--alert)', borderRadius: 10, padding: '8px 12px', fontSize: 13, marginBottom: 10 }}>
              {problems.map((p) => <div key={p}>{p}</div>)}
            </div>
          )}

          {tab !== 'answered' ? (
            open.length === 0 ? (
              <p className={cx('sub')} style={{ padding: '16px 0' }}>{tab === 'review' ? 'Nothing to review.' : 'No absent days to check.'}</p>
            ) : (
              <div className={cx('tw')}>
                <table className={cx('mTab')}>
                  <thead>
                    <tr>
                      {can && (
                        <th style={{ width: 32 }}>
                          <input type="checkbox" aria-label="Pick every day" checked={chosen.length === open.length} onChange={(e) => setPicked(e.target.checked ? new Set(open.filter((d) => !d.blocked).map(keyOf)) : new Set())} />
                        </th>
                      )}
                      <th>Name</th>
                      <th>Day</th>
                      <th>Why</th>
                      <th className={cx('n')} title="Paid leave days left now">Paid leave left</th>
                      {can && <th><span className="sr-only">Answer</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {open.map((d) => (
                      <tr key={keyOf(d)}>
                        {can && <td><input type="checkbox" aria-label={`Pick ${d.name}, ${dayText(d.date)}`} disabled={!!d.blocked} checked={picked.has(keyOf(d))} onChange={() => toggle(d)} /></td>}
                        <td>
                          <b>{d.name}</b>
                          <small style={{ display: 'block', color: 'var(--muted)' }}>{[d.employeeId, d.department].filter(Boolean).join(' · ') || '—'}</small>
                        </td>
                        <td>{dayText(d.date)}</td>
                        <td>{d.why}{d.blocked && <small style={{ display: 'block', color: d.review ? 'var(--muted)' : 'var(--alert)' }}>{d.blocked}</small>}</td>
                        <td className={cx('n')} style={{ color: d.paidLeft !== null && d.paidLeft <= 0 ? 'var(--alert)' : undefined }}>{daysText(d.paidLeft)}</td>
                        {can && (
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {!d.review && <><button type="button" className={cx('btn', 'p')} disabled={busy || !!d.blocked} onClick={() => setAsLeave([d])} aria-label={`Mark ${d.name}, ${dayText(d.date)} as leave`}>Leave</button>{' '}</>}
                            <button type="button" className={cx('btn')} disabled={busy} onClick={() => void keepAbsent([d])} aria-label={d.review ? `Keep ${d.name}, ${dayText(d.date)} as recorded` : `Keep ${d.name}, ${dayText(d.date)} absent`}>{d.review ? 'Keep as recorded' : 'Absent'}</button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : data.answered.length === 0 ? (
            <p className={cx('sub')} style={{ padding: '16px 0' }}>Nothing answered yet.</p>
          ) : (
            <div className={cx('tw')}>
              <table className={cx('mTab')}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Day</th>
                    <th>Answer</th>
                    <th>By</th>
                    {can && <th><span className="sr-only">Undo</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {data.answered.map((a) => (
                    <tr key={a.id}>
                      <td><b>{a.name}</b>{a.employeeId && <small style={{ display: 'block', color: 'var(--muted)' }}>{a.employeeId}</small>}</td>
                      <td>{dayText(a.date)}</td>
                      <td>
                        {a.decision === 'ABSENT' ? 'Absent' : `Leave · ${a.unpaidDays && a.paidDays ? `${daysText(a.paidDays)} paid, ${daysText(a.unpaidDays)} unpaid` : a.unpaidDays ? 'unpaid' : 'paid'}`}
                        {a.note && <small style={{ display: 'block', color: 'var(--muted)' }}>{a.note}</small>}
                      </td>
                      <td>{a.by}<small style={{ display: 'block', color: 'var(--muted)' }}>{fullDate(companyDay(a.at))}, {companyTime(a.at)}</small></td>
                      {can && <td>{a.canUndo && <button type="button" className={cx('btn')} disabled={busy} onClick={() => void undo(a.id)} aria-label={`Undo ${a.name}, ${dayText(a.date)}`}>Undo</button>}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {asLeave && <LeaveDialog days={asLeave} onClose={() => setAsLeave(null)} onDone={async (res) => { setAsLeave(null); await after(res, 'marked as leave'); }} />}
    </Wrap>
  );
}

/** Marks days as leave. A form: closes with × or Cancel only. */
function LeaveDialog({ days, onClose, onDone }: { days: AbsentDayRow[]; onClose: () => void; onDone: (res: DecideResult) => Promise<void> }) {
  const [type, setType] = useState<'PAID' | 'UNPAID'>('PAID');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await onDone(await absentDaysApi.decide({ items: days.map((d) => ({ userId: d.userId, date: d.date })), decision: 'LEAVE', leaveType: type, note: note.trim() || undefined }));
    } catch (e) {
      setErr(failText(e, 'Could not be saved. Try again.'));
      setBusy(false);
    }
  };
  const one = days.length === 1 ? days[0] : null;
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="ad-leave-title">
      <div className={cx('mbox')} style={{ width: 'min(460px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="ad-leave-title">{one ? `${one.name} · ${dayText(one.date)}` : `Mark ${days.length} days as leave`}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" disabled={busy} onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')}>
          <div className={cx('tg')} role="group" aria-label="Leave type">
            <button type="button" className={cx(type === 'PAID' && 'on')} aria-pressed={type === 'PAID'} onClick={() => setType('PAID')}>Paid leave</button>
            <button type="button" className={cx(type === 'UNPAID' && 'on')} aria-pressed={type === 'UNPAID'} onClick={() => setType('UNPAID')}>Unpaid leave</button>
          </div>
          {type === 'PAID' && one && <p className={cx('sub')} style={{ margin: '10px 0 0' }}>Paid leave left: {daysText(one.paidLeft)}. Beyond that the day is unpaid.</p>}
          {type === 'PAID' && !one && <p className={cx('sub')} style={{ margin: '10px 0 0' }}>Paid while each person has leave left; unpaid beyond that.</p>}
          <label htmlFor="ad-note" style={{ display: 'block', fontSize: 12.5, color: 'var(--muted)', margin: '12px 0 4px' }}>Note (optional)</label>
          <input id="ad-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={cx('btn')} style={{ fontWeight: 400, width: '100%', textAlign: 'left' }} />
          {err && <p role="alert" style={{ color: 'var(--alert)', fontSize: 13 }}>{err}</p>}
        </div>
        <div className={cx('mfoot')}>
          <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className={cx('btn', 'p')} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Mark as leave'}</button>
        </div>
      </div>
    </div>
  );
}
