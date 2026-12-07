'use client';

// Requests → "Other approvals": department/role transfers, retention rules,
// legal holds, F&F adjustments, Sales CRM access and punch-evidence alerts.
// The list, the decisions and the transfer are the Attendance Console's review
// queue, unchanged: the server decides who sees and who may decide each item.
import { useEffect, useRef, useState } from 'react';
import type { UnifiedReviewItem } from '../../attendance/review-queue-api';
import { DASH, Empty, cx, dayMonth, initials } from './attendance-ui';
import { httpMessage, httpStatus } from '../http-error';
import { TransferDialog, type TransferApi } from './attendance-transfer';

type Act = 'APPROVE' | 'REJECT' | 'MARK_REVIEWED' | 'DISMISS';
const ACT_LABEL: Record<Act, string> = { APPROVE: 'Approve', REJECT: 'Reject', MARK_REVIEWED: 'Mark reviewed', DISMISS: 'Dismiss' };
const STATE: Record<UnifiedReviewItem['status'], [string, string]> = {
  PENDING: ['Pending', 'var(--alert)'],
  APPROVED: ['Approved', 'var(--s2)'],
  REJECTED: ['Rejected', 'var(--s4)'],
};
const MIN_REASON = 3;

export interface OtherApprovalsApi {
  decide: (item: UnifiedReviewItem, decision: 'APPROVE' | 'REJECT', reason: string) => Promise<unknown>;
  review: (item: UnifiedReviewItem, action: 'MARK_REVIEWED' | 'DISMISS', reason: string) => Promise<unknown>;
}

const who = (i: UnifiedReviewItem) => i.employee ?? (i.affectedEmployee ? { ...i.affectedEmployee, department: i.affectedEmployee.department ? { id: '', name: i.affectedEmployee.department } : null } : null);

function ActDialog({ item, act, api, onClose, onDone }: { item: UnifiedReviewItem; act: Act; api: OtherApprovalsApi; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const needsReason = act === 'REJECT' || act === 'DISMISS';
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  const go = async () => {
    if (needsReason && note.trim().length < MIN_REASON) {
      setErr('Please give a reason.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      if (act === 'APPROVE' || act === 'REJECT') await api.decide(item, act, note.trim());
      else await api.review(item, act, note.trim());
      onDone(`${ACT_LABEL[act]}: recorded with your name and the time.`);
    } catch (e) {
      const s = httpStatus(e);
      setErr(s !== undefined && s >= 500 ? 'Could not save the decision. Try again.' : httpMessage(e) ?? (s === 403 ? 'You cannot decide this request.' : 'Could not save the decision. Try again.'));
      setBusy(false);
    }
  };
  const p = who(item);
  return (
    <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="att-other-title" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={cx('mbox')}>
        <div className={cx('ch')}><h3 id="att-other-title">{ACT_LABEL[act]}</h3></div>
        <div className={cx('bd')}>
          <p style={{ margin: '0 0 10px' }}><b>{item.requestTypeLabel}</b>{p ? ` · ${p.name}` : ''}{item.reason ? ` · ${item.reason}` : ''}</p>
          <label className={cx('fl')}>
            {needsReason ? <>Reason <span style={{ color: 'var(--alert)' }}>*</span></> : 'Note (optional)'}
            <textarea ref={box} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={needsReason ? 'Required.' : ''} />
          </label>
        </div>
        <div className={cx('mfoot')}>
          <span role="alert" style={{ color: 'var(--alert)', fontSize: 12.5, fontWeight: 600 }}>{err}</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={cx('btn')} disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className={cx('btn', 'p', needsReason && 'red')} disabled={busy} onClick={go}>{busy ? 'Saving…' : ACT_LABEL[act]}</button>
          </span>
        </div>
      </div>
    </div>
  );
}

export function OtherApprovals({
  items,
  loading,
  error,
  api,
  transfer,
  readOnly,
}: {
  items: UnifiedReviewItem[] | undefined;
  loading: boolean;
  error: unknown;
  api: OtherApprovalsApi;
  transfer: TransferApi;
  readOnly?: boolean;
}) {
  const [act, setAct] = useState<{ item: UnifiedReviewItem; act: Act } | null>(null);
  const [move, setMove] = useState<UnifiedReviewItem | null>(null);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  if (loading && !items) return <Empty text="Loading other approvals…" h={120} />;
  if (error && !items) return <Empty text={httpStatus(error) === 403 ? 'You do not have access to these approvals.' : 'Could not load other approvals. Try again later.'} h={120} />;
  if (!items || items.length === 0) return <Empty text="Nothing waiting" h={120} />;

  return (
    <>
      <div className={cx('tw')}>
        <table className={cx('rTab')}>
          <thead>
            <tr><th>Employee</th><th>Type</th><th>Reason</th><th>Raised</th><th className={cx('stickyR')}>Actions</th></tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const p = who(i);
              const acts = (i.reviewActions ?? []) as Act[];
              return (
                <tr key={`${i.requestType}-${i.id}`}>
                  <td>
                    <div className={cx('who')}>
                      <i>{p ? initials(p.name) : '—'}</i>
                      <span><b>{p?.name ?? DASH}</b><small>{p?.employeeId ?? DASH}{p?.department?.name ? ` · ${p.department.name}` : ''}</small></span>
                    </div>
                  </td>
                  <td>
                    <span className={cx('et')} style={{ background: '#E7F4EE', color: '#054A37' }}>{i.requestTypeLabel}</span>
                    {i.origin === 'SYSTEM' && <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>System alert</div>}
                  </td>
                  <td style={{ whiteSpace: 'normal', minWidth: 160, maxWidth: 260 }}>{i.reason || DASH}</td>
                  <td className={cx('num')}>{i.requestDate ? dayMonth(i.requestDate.slice(0, 10)) : DASH}</td>
                  <td className={cx('stickyR')}>
                    {i.status === 'PENDING' && acts.length > 0 && !readOnly ? (
                      <div className={cx('acts')}>
                        {acts.map((a) => (
                          <button key={a} type="button" className={cx('ab', a === 'APPROVE' || a === 'MARK_REVIEWED' ? 'ok' : 'no')} onClick={() => setAct({ item: i, act: a })}>{ACT_LABEL[a]}</button>
                        ))}
                        {i.origin === 'USER' && <button type="button" className={cx('ab')} onClick={() => setMove(i)}>Transfer to…</button>}
                      </div>
                    ) : (
                      <div className={cx('dec')}>
                        <span className={cx('pill')} style={{ ['--c' as string]: STATE[i.status][1] }}>{STATE[i.status][0]}</span>
                        {i.assignedReviewer ? <><br />with {i.assignedReviewer.name}</> : null}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr><td colSpan={5} style={{ color: 'var(--faint)' }}>{items.length} item{items.length === 1 ? '' : 's'} · from the review queue; the server decides who may act on each</td></tr>
          </tbody>
        </table>
      </div>
      {act && <ActDialog item={act.item} act={act.act} api={api} onClose={() => setAct(null)} onDone={(m) => { setAct(null); setToast(m); }} />}
      {move && (
        <TransferDialog
          type={move.requestType}
          id={move.id}
          title={`${move.requestTypeLabel}${who(move) ? ` · ${who(move)!.name}` : ''}`}
          api={transfer}
          onClose={() => setMove(null)}
          onDone={(m) => { setMove(null); setToast(m); }}
        />
      )}
      {toast && <div className={cx('toast')} role="status">{toast}</div>}
    </>
  );
}
