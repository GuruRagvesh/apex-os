'use client';

// Requests: every leave and attendance correction request, with how long it
// has waited, plus "Other approvals". Approve, Reject and "Transfer to…" call
// the Attendance Console's review-queue endpoint, unchanged, and the server
// checks who may decide. Removed by the owner: "Looks like a test entry" and
// work from home.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Select } from '@apex/shared-ui';
import { GRANTED_STATUS_OPTIONS, type GrantedAttendanceStatus } from '../../attendance/review-queue-api';
import { isNotOfficialRefusal, notOfficialText } from '../../attendance/review-queue-presentation';
import { TransferDialog, type TransferApi } from './attendance-transfer';
import type { RequestFilters } from './attendance-api';
import type { RequestRow, RequestsData } from './attendance-types';
import { DASH, Empty, cx, dayMonth, fullDate, initials } from './attendance-ui';
import { IconCalendar, Info } from '../people/people-ui';
import { httpMessage, httpStatus } from '../http-error';

const RT: Record<RequestRow['kind'], [string, string, string]> = {
  cor: ['Attendance correction', '#E7F4EE', '#054A37'],
  lv: ['Leave', '#A9DCC6', '#054A37'],
};
/** What a request is, in words. */
export const REQUEST_KIND: Record<RequestRow['kind'], string> = { cor: RT.cor[0], lv: RT.lv[0] };
const RS: Record<RequestRow['state'], [string, string]> = {
  p: ['Pending', 'var(--alert)'],
  a: ['Approved', 'var(--s2)'],
  r: ['Rejected', 'var(--s4)'],
};
/** A rejected correction needs a reason the employee can read: at least this many letters. */
const MIN_REASON = 3;

const io = (a: string | null, b: string | null) => (a == null && b == null ? 'none' : `${a ?? 'no in'} – ${b ?? 'no out'}`);

/** Parity rows 12 and 16: keep requests that cover `forDay` (YYYY-MM-DD, '' for all), sorted by the day raised. */
export function shownRequests(rows: RequestRow[], forDay: string, order: 'old' | 'new'): RequestRow[] {
  const kept = forDay ? rows.filter((r) => !!r.forFrom && !!r.forTo && r.forFrom <= forDay && forDay <= r.forTo) : rows;
  if (order === 'old') return kept; // the server's order: oldest first
  return [...kept].reverse();
}

export type Decide = (row: RequestRow, action: 'ok' | 'no', reason: string, grantedStatus?: GrantedAttendanceStatus) => Promise<void>;

function errorText(e: unknown, row: RequestRow): string {
  const status = httpStatus(e);
  // The server refuses with this code (409) when the day cannot be made
  // official: setup incomplete, not employed, or exempt. The request stays
  // pending; the same words as the Attendance Console.
  if (isNotOfficialRefusal(e)) return notOfficialText(row.name, row.forLabel);
  // Any other server failure is not explained by guessing a cause: the
  // refusal above is the only one the server reports for this case.
  if (status !== undefined && status >= 500) return 'Could not save the decision. Try again.';
  return httpMessage(e) ?? (status === 403 ? 'You cannot decide this request.' : 'Could not save the decision. Try again.');
}

/** Approve or reject one request, with the note or status it needs. */
export function DecisionDialog({ row, action, onClose, onDone, decide }: { row: RequestRow; action: 'ok' | 'no'; onClose: () => void; onDone: (msg: string) => void; decide: Decide }) {
  const [note, setNote] = useState('');
  const [grant, setGrant] = useState<GrantedAttendanceStatus | ''>('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  // Corrections: a note is optional on approve and required on reject. Leave:
  // the approve/reject endpoints take no text, so no box is shown for leave.
  const takesNote = row.kind === 'cor';
  const needsReason = takesNote && action === 'no';
  // An "incorrect attendance status" correction is approved FOR a status, as in the Console.
  const needsGrant = row.kind === 'cor' && row.grantsStatus === true && action === 'ok';
  const what =
    row.kind === 'cor' ? (
      <>{row.what} on {row.forLabel}: set in / out to <b>{row.requested?.in ?? DASH} / {row.requested?.out ?? DASH}</b></>
    ) : (
      <>{RT[row.kind][0]} · {row.forLabel} · {row.what}</>
    );

  const go = async () => {
    if (needsReason && note.trim().length < MIN_REASON) {
      setErr('Please give a reason.');
      return;
    }
    if (needsGrant && !grant) {
      setErr('Choose the status to grant.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await decide(row, action, note.trim(), needsGrant && grant ? grant : undefined);
      onDone(action === 'ok' ? 'Approved. The decision is recorded with your name and the time.' : 'Rejected. The decision is recorded with your name and the time.');
    } catch (e) {
      setErr(errorText(e, row));
      setBusy(false);
    }
  };

  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="att-decide-title" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={cx('mbox')}>
        <div className={cx('ch')}><h3 id="att-decide-title">{action === 'ok' ? 'Approve request' : 'Reject request'}</h3></div>
        <div className={cx('bd')}>
          <p style={{ margin: '0 0 10px' }}><b>{row.name}</b>{row.employeeCode ? ` (${row.employeeCode})` : ''} · {what}</p>
          {needsGrant && (
            <fieldset className={cx('fl')} style={{ border: 0, padding: 0, margin: '0 0 10px' }}>
              <legend style={{ padding: 0, marginBottom: 6 }}>Status to grant <span style={{ color: 'var(--alert)' }}>*</span></legend>
              <span role="radiogroup" aria-label="Status to grant" style={{ display: 'flex', gap: 16 }}>
                {GRANTED_STATUS_OPTIONS.map((o) => (
                  <label key={o.value} style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 600, cursor: 'pointer' }}>
                    <input type="radio" name="att-grant" value={o.value} checked={grant === o.value} onChange={() => setGrant(o.value)} />
                    {o.label}
                  </label>
                ))}
              </span>
            </fieldset>
          )}
          {takesNote ? (
            <label className={cx('fl')}>
              {needsReason ? <>Reason for rejecting <span style={{ color: 'var(--alert)' }}>*</span></> : 'Note (optional)'}
              <textarea ref={box} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={needsReason ? 'Required. The employee will see this.' : 'The employee will see this.'} />
            </label>
          ) : (
            <p className={cx('scale')} style={{ margin: 0 }}>Leave decisions do not take a note today.</p>
          )}
        </div>
        <div className={cx('mfoot')}>
          <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{err}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className={cx('btn', 'p', action === 'no' && 'red')} disabled={busy} onClick={go}>{busy ? 'Saving…' : action === 'ok' ? 'Approve' : 'Reject'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}

function Toggle<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div className={cx('tg')} role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className={cx(value === v && 'on')} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function AttendanceRequests({
  data,
  q,
  setQ,
  decide,
  transfer,
  other,
  readOnly,
  alertDays,
  focusId,
}: {
  data: RequestsData;
  q: RequestFilters;
  setQ: (q: RequestFilters) => void;
  decide: Decide;
  /** "Transfer to…" (the Console's forward). No button without it. */
  transfer?: TransferApi;
  /** The "Other approvals" list, shown when that type is chosen. */
  other?: ReactNode;
  readOnly?: boolean;
  alertDays: number;
  /** Opened from a link to one request: its row is marked and scrolled to. */
  focusId?: string;
}) {
  const focused = useRef<HTMLTableRowElement>(null);
  const hasFocus = !!focusId && data.rows.some((r) => r.id === focusId);
  useEffect(() => {
    if (hasFocus) focused.current?.scrollIntoView?.({ block: 'center' });
  }, [hasFocus]);
  const [act, setAct] = useState<{ row: RequestRow; action: 'ok' | 'no' } | null>(null);
  const [forDay, setForDay] = useState('');
  const [order, setOrder] = useState<'old' | 'new'>('old');
  const [move, setMove] = useState<RequestRow | null>(null);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  const s = data.summary;
  const tiles: Array<[string, string | number, boolean]> = [
    ['Waiting', s.waiting, false],
    [`Waiting over ${alertDays} days`, s.waitingOverAlert, true],
    ['Oldest waiting', s.oldestDays == null ? DASH : `${s.oldestDays} days`, true],
    ['Avg days to decide', s.avgDaysToDecide == null ? DASH : s.avgDaysToDecide.toFixed(1), false],
  ];

  return (
    <section className={cx('card', 'mt')}>
      <div className={cx('ch')}>
        <h3>
          Employee requests <Info tip="Every leave and attendance correction request, with how long it has waited. Decide here; every decision is recorded with who and when." />
        </h3>
        {/* Wraps on narrow screens: on a phone the three controls do not fit on one line. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 }}>
          <div className={cx('dsel')}>
            <IconCalendar />
            <Select aria-label="Raised" align="right" value={q.within} onChange={(e) => setQ({ ...q, within: e.target.value as RequestFilters['within'] })}>
              <option value="all">All dates</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
          </div>
          <label className={cx('dsel')} title="Only requests that cover this day">
            <IconCalendar />
            <input type="date" aria-label="Request for" value={forDay} onChange={(e) => setForDay(e.target.value)} style={{ border: 0, background: 'transparent', font: 'inherit', color: 'inherit' }} />
          </label>
          <div className={cx('dsel')}>
            <Select aria-label="Sort" align="right" value={order} onChange={(e) => setOrder(e.target.value as 'old' | 'new')}>
              <option value="old">Oldest first</option>
              <option value="new">Newest first</option>
            </Select>
          </div>
        </div>
      </div>
      <div className={cx('tiles')} style={{ gridTemplateColumns: 'repeat(4,minmax(0,1fr))' }}>
        {tiles.map(([n, v, al]) => (
          <div key={n} className={cx('tile', al && 'al')} style={{ cursor: 'default' }}>
            <small>{n}</small>
            <b className={cx('num')}>{v}</b>
          </div>
        ))}
      </div>
      <div className={cx('fbar')}>
        <Toggle label="Whose requests" value={q.people} onChange={(v) => setQ({ ...q, people: v })} options={[['team', 'My team'], ['all', 'All']]} />
        <Toggle label="Status" value={q.state} onChange={(v) => setQ({ ...q, state: v })} options={[['p', 'Pending'], ['a', 'Approved'], ['r', 'Rejected'], ['all', 'All']]} />
        <Toggle label="Type" value={q.kind} onChange={(v) => setQ({ ...q, kind: v })} options={[['all', 'All types'], ['cor', 'Corrections'], ['lv', 'Leave'], ['other', 'Other approvals']]} />
      </div>
      {focusId && !hasFocus && q.state === 'p' && q.kind === 'all' && <p role="status" className={cx('sub')} style={{ margin: '8px 0' }}>That request is not waiting any more. It was decided or withdrawn.</p>}
      {q.kind === 'other' ? (
        other ?? <Empty text="Nothing waiting" h={120} />
      ) : data.rows.length === 0 && data.total === 0 && s.waiting === 0 && q.state === 'p' ? (
        <Empty text="Nothing waiting" h={120} />
      ) : (
        <div className={cx('tw')}>
          <table className={cx('rTab')}>
            <thead>
              <tr>
                <th>Employee</th><th>Type</th><th>For</th><th>Reason</th><th>Details</th><th className={cx('n')}>Waiting</th><th className={cx('stickyR')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shownRequests(data.rows, forDay, order).map((r) => (
                <tr key={`${r.kind}-${r.id}`} ref={r.id === focusId ? focused : undefined} className={cx(r.id === focusId && 'asked')} aria-current={r.id === focusId || undefined}>
                  <td>
                    <div className={cx('who')}>
                      <i>{initials(r.name)}</i>
                      <span><b>{r.name}</b><small>{r.employeeCode ?? DASH} · {r.role} · {r.department}</small></span>
                    </div>
                  </td>
                  <td>
                    <span className={cx('et')} style={{ background: RT[r.kind][1], color: RT[r.kind][2] }}>{RT[r.kind][0]}</span>
                    {r.kind === 'cor' && <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>{r.what}</div>}
                  </td>
                  <td className={cx('num')}>{r.forLabel}</td>
                  <td style={{ whiteSpace: 'normal', minWidth: 150, maxWidth: 170 }}>{r.reason || DASH}</td>
                  <td>
                    {r.kind === 'cor' ? (
                      <div className={cx('rq2')}>
                        <span><small>Recorded</small>{io(r.recorded?.in ?? null, r.recorded?.out ?? null)}</span>
                        <span><small>Requested</small><b>{io(r.requested?.in ?? null, r.requested?.out ?? null)}</b></span>
                      </div>
                    ) : (
                      <div className={cx('rq')}><span><small>{r.what}</small>{DASH}</span></div>
                    )}
                  </td>
                  <td className={cx('n')}>
                    {r.state === 'p' && r.waitingDays > alertDays ? <b style={{ color: 'var(--alert)' }}>{r.waitingDays} days</b> : `${r.waitingDays}${r.waitingDays === 1 ? ' day' : ' days'}`}
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>raised {dayMonth(r.raisedOn)}</div>
                  </td>
                  <td className={cx('stickyR')}>
                    {r.state === 'p' && r.canDecide && !readOnly ? (
                      <div className={cx('acts')}>
                        <button type="button" className={cx('ab', 'ok')} onClick={() => setAct({ row: r, action: 'ok' })}>Approve</button>
                        <button type="button" className={cx('ab', 'no')} onClick={() => setAct({ row: r, action: 'no' })}>Reject</button>
                        {transfer && <button type="button" className={cx('ab')} onClick={() => setMove(r)}>Transfer to…</button>}
                        {r.waitingFor && <div style={{ fontSize: 11, color: 'var(--muted)', width: '100%' }}>With {r.waitingFor}</div>}
                      </div>
                    ) : (
                      <div className={cx('dec')}>
                        <span className={cx('pill')} style={{ ['--c' as string]: RS[r.state][1] }}>{RS[r.state][0]}</span>
                        <br />
                        {r.state === 'p' ? (r.canDecide ? (r.waitingFor ? `With ${r.waitingFor}` : '') : 'Your own request: someone else decides') : `${r.decidedBy ? `by ${r.decidedBy}` : 'decided'}${r.decidedAt ? ` · ${fullDate(r.decidedAt.slice(0, 10))}` : ''}`}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={7} style={{ color: 'var(--faint)' }}>
                  {shownRequests(data.rows, forDay, order).length} request{shownRequests(data.rows, forDay, order).length === 1 ? '' : 's'} · {order === 'old' ? 'oldest first' : 'newest first'}{forDay ? ' · for the chosen day' : ''} · approve or reject each one; every decision is recorded with who and when
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {act && <DecisionDialog row={act.row} action={act.action} decide={decide} onClose={() => setAct(null)} onDone={(m) => { setAct(null); setToast(m); }} />}
      {move && transfer && (
        <TransferDialog
          type={move.kind === 'cor' ? 'ATTENDANCE_CORRECTION' : 'LEAVE_REQUEST'}
          id={move.id}
          title={`${move.name} · ${move.what} · ${move.forLabel}`}
          api={transfer}
          onClose={() => setMove(null)}
          onDone={(m) => { setMove(null); setToast(m); }}
        />
      )}
      {toast && <div className={cx('toast')} role="status">{toast}</div>}
    </section>
  );
}
