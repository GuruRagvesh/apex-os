'use client';

// One person's leave record for a year: leave given, every cut with the rule
// that made it and what paid for it (leave or salary), and HR's adjustments.
// The person sees their own; HR and admins see everyone's; an Admin or Super
// Admin can add or take leave with a reason.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { Select } from '@apex/shared-ui';
import { displayStatus } from '../../attendance/import-presentation';
import { attendanceRulesApi, attendanceRulesKeys, type LeaveRecord } from './attendance-rules-api';
import { cx, fullDate } from './attendance-ui';
import { companyTime, failText, leaveBalanceKeys } from './leave-balances-api';

const POOL: Record<string, string> = { CASUAL: 'Casual', EMERGENCY: 'Emergency', MONTHLY: 'Monthly' };
const CREDIT = { CREDIT: 'Leave given', LAPSED: 'Ended with the month', ADJUSTMENT: 'Changed by HR' } as const;
const muted = { color: 'var(--muted)' } as const;

export function LeaveRecordDialog({ userId, name, year, canAdjust = false, onClose, onToast, onDay, covered = false }: {
  userId: string; name: string; year?: number; canAdjust?: boolean; onClose: () => void; onToast?: (msg: string) => void;
  /** HR and admins: change one of the days. */
  onDay?: (date: string) => void;
  /** Another pop-up is open over this one: Escape is for that one. */
  covered?: boolean;
}) {
  const [adjusting, setAdjusting] = useState(false);
  const q = useQuery({ queryKey: attendanceRulesKeys.record(userId, year), queryFn: () => attendanceRulesApi.record(userId, year), retry: false, meta: { persist: false } });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !adjusting && !covered && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, adjusting, covered]);
  const d = q.data;

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="leave-record-title">
      <div className={cx('mbox')} style={{ width: 'min(860px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
        <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="leave-record-title">Leave record · {name}</h3>
          <button type="button" className={cx('ib')} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={cx('bd')} style={{ maxHeight: 'calc(74vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>
          {q.isPending && <p role="status" style={muted}>Loading the leave record…</p>}
          {q.isError && <p role="alert" style={{ color: 'var(--alert)' }}>{failText(q.error, 'The leave record could not be loaded.')}</p>}
          {d && !d.active && <p style={muted}>The attendance and leave rules do not cover this year yet.</p>}
          {d?.active && adjusting && <AdjustForm d={d} onCancel={() => setAdjusting(false)} onSaved={() => { setAdjusting(false); onToast?.(`${name}'s leave was changed`); }} />}
          {d?.active && <Record d={d} onDay={onDay} />}
        </div>
        <div className={cx('mfoot')}>
          <span />
          <span style={{ display: 'flex', gap: 8 }}>
            {canAdjust && d?.active && !adjusting && <button type="button" className={cx('btn')} onClick={() => setAdjusting(true)}>Add or take leave</button>}
            <button type="button" className={cx('btn')} onClick={onClose}>Close</button>
          </span>
        </div>
      </div>
    </div>
  );
}

function Record({ d, onDay }: { d: Extract<LeaveRecord, { active: true }>; onDay?: (date: string) => void }) {
  const pools = [['Casual', d.pools.casual], ['Emergency', d.pools.emergency], [d.person.intern ? 'This month' : 'As an intern', d.pools.monthly]] as const;
  const box = { border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px' } as const;
  return (
    <>
      <p style={{ ...muted, margin: '0 0 8px', fontSize: 12.5 }}>
        {fullDate(d.from)} to {fullDate(d.to)}{d.person.joinedOn && d.person.joinedOn >= d.from ? ` · joined ${fullDate(d.person.joinedOn)}` : ''}{d.person.intern ? (d.person.noSalary ? ' · unpaid intern' : ' · intern') : ''}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
        {[
          [d.startsFrom ? `Left on ${fullDate(d.startsFrom.date)}` : 'Leave given', d.totals.given],
          ...(d.totals.adjusted !== '0' ? [['Changed by HR', d.totals.adjusted]] : []),
          [d.startsFrom ? 'Used since' : 'Leave used', d.totals.used],
          ...(d.totals.lapsed !== '0' ? [['Ended unused', d.totals.lapsed]] : []),
          ['Leave left', d.totals.left],
          d.person.noSalary ? ['Over leave, no salary cut', d.totals.overLeave ?? '0'] : [d.startsFrom ? 'Cut from salary since' : 'Cut from salary', d.totals.unpaid],
        ].map(([label, value]) => (
          <div key={label} style={box}><small style={{ ...muted, display: 'block', fontSize: 12 }}>{label}</small><b style={{ fontSize: 20 }}>{value}</b></div>
        ))}
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 12.5 }}>
        {pools.filter(([, p]) => p).map(([label, p]) => `${label}: ${p!.left} left of ${p!.given}`).join(' · ')}
      </p>

      {d.startsFrom && <p style={{ ...muted, margin: '8px 0 0', fontSize: 12.5 }}>The balance up to {fullDate(d.startsFrom.date)} is from HR’s sheet. Earlier days are listed below, but they do not change it again.</p>}

      <h4 style={{ margin: '16px 0 6px' }}>Every cut</h4>
      {d.days.length === 0 ? <p style={muted}>No leave or pay was cut this year.</p> : (
        <div className={cx('tw')}>
          <table className={cx('mTab')}>
            <thead><tr><th>Day</th><th>Punches</th><th>Why</th><th className={cx('n')}>Cut</th><th className={cx('n')}>From leave</th><th className={cx('n')}>{d.person.noSalary ? 'Over leave' : 'From salary'}</th>{onDay && <th className={cx('actC')}>Action</th>}</tr></thead>
            <tbody>
              {d.days.map((x) => (
                <tr key={x.date}>
                  <td>{fullDate(x.date)}<small style={{ ...muted, display: 'block' }}>{displayStatus(x.status)}{x.needsReview ? ' · to check' : ''}</small></td>
                  <td>{x.punchInAt || x.punchOutAt ? `${x.punchInAt ? companyTime(x.punchInAt) : '—'} to ${x.punchOutAt ? companyTime(x.punchOutAt) : '—'}` : '—'}</td>
                  <td style={{ whiteSpace: 'normal', minWidth: 180 }}>{x.reasons.length ? x.reasons.map((l) => `${l.label} (${l.amount})`).join(' + ') : 'Set before the rules, or in a closed month'}</td>
                  <td className={cx('n')}><b>{x.cut}</b></td>
                  {x.inHrBalance ? <td colSpan={2} className={cx('n')} style={muted}>In HR’s balance</td> : (
                    <>
                      <td className={cx('n')}>{x.leave}</td>
                      <td className={cx('n')} style={x.salary !== '0' ? { color: 'var(--alert)', fontWeight: 700 } : undefined}>{d.person.noSalary && x.salary === '0' ? x.overLeave ?? '0' : x.salary}</td>
                    </>
                  )}
                  {onDay && <td className={cx('actC')}><button type="button" className={cx('dots')} title="Edit this day" aria-label={`Edit ${fullDate(x.date)}`} onClick={() => onDay(x.date)}><Pencil size={15} aria-hidden="true" /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 style={{ margin: '16px 0 6px' }}>Leave given and changed</h4>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 13 }}>
        {d.credits.map((c, i) => (
          <li key={`${c.date}-${i}`} style={{ borderTop: '1px solid var(--line)', padding: '6px 0' }}>
            {fullDate(c.date)} · {CREDIT[c.kind]}{c.pool ? ` · ${POOL[c.pool] ?? c.pool}` : ''} · <b>{c.amount.startsWith('-') ? c.amount : `+${c.amount}`}</b>
            {c.reason && <small style={{ ...muted, display: 'block' }}>{c.reason}</small>}
          </li>
        ))}
      </ul>
    </>
  );
}

function AdjustForm({ d, onCancel, onSaved }: { d: Extract<LeaveRecord, { active: true }>; onCancel: () => void; onSaved: () => void }) {
  const client = useQueryClient();
  const [pool, setPool] = useState(d.person.intern ? 'MONTHLY' : 'CASUAL');
  const [take, setTake] = useState('');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await attendanceRulesApi.adjust(d.person.id, { year: d.year, pool, days: `${take}${days.trim()}`, reason: reason.trim() });
      await Promise.all([client.invalidateQueries({ queryKey: attendanceRulesKeys.all }), client.invalidateQueries({ queryKey: leaveBalanceKeys.all })]);
      onSaved();
    } catch (e) {
      setErr(failText(e, 'The change could not be saved. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const field = { fontWeight: 400, textAlign: 'left' } as const;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, marginBottom: 14 }}>
      <b>Add or take leave</b>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, alignItems: 'center' }}>
        <div style={{ width: 110 }}><Select aria-label="Add or take" value={take} onChange={(e) => setTake(e.target.value)}><option value="">Add</option><option value="-">Take away</option></Select></div>
        <input aria-label="Days" placeholder="Days, such as 1 or 0.5" maxLength={10} value={days} onChange={(e) => setDays(e.target.value)} className={cx('btn')} style={{ ...field, width: 190 }} />
        <div style={{ width: 150 }}>
          <Select aria-label="Kind of leave" value={pool} onChange={(e) => setPool(e.target.value)}>
            {d.person.intern ? <option value="MONTHLY">Monthly</option> : <><option value="CASUAL">Casual</option><option value="EMERGENCY">Emergency</option></>}
          </Select>
        </div>
        <input aria-label="Reason" placeholder="Reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={cx('btn')} style={{ ...field, flex: 1, minWidth: 180 }} />
        <button type="button" className={cx('btn')} disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className={cx('btn', 'p')} disabled={busy || !days.trim() || reason.trim().length < 5}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
      {err && <p role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, margin: '8px 0 0' }}>{err}</p>}
    </form>
  );
}
