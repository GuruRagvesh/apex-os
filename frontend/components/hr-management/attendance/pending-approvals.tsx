'use client';

// Leave balances › Pending Approvals: every request of one person that waits for
// a decision (leave and attendance corrections), each with Approve and Reject.
// A click on a request opens it on HR approvals. Decisions are the same ones,
// with the same checks, as on that page.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { hrApprovalsHref } from '../approvals/hr-approvals-href';
import { attendanceApi } from './attendance-api';
import { DecisionDialog, REQUEST_KIND } from './attendance-requests';
import type { RequestRow } from './attendance-types';
import { cx, fullDate } from './attendance-ui';

export function PendingApprovalsDialog({ name, rows, onClose }: { name: string; rows: RequestRow[]; onClose: () => void }) {
  const client = useQueryClient();
  const [act, setAct] = useState<{ row: RequestRow; action: 'ok' | 'no' } | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !act && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [act, onClose]);
  return (
    <>
      <div className={cx('mdl')} role="dialog" aria-modal="true" aria-labelledby="pending-title">
        <div className={cx('mbox')} style={{ width: 'min(680px, calc(calc(100vw / var(--apex-zoom, 1)) - 24px))' }}>
          <div className={cx('ch')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 id="pending-title">Pending approvals · {name}</h3>
            <button type="button" className={cx('ib')} aria-label="Close" onClick={onClose}>×</button>
          </div>
          <div className={cx('bd')} style={{ maxHeight: 'calc(66vh / var(--apex-zoom, 1))', overflowY: 'auto' }}>
            {note && <p role="status" className={cx('saved')}><span>{note}</span></p>}
            {rows.length === 0 ? <p style={{ margin: 0 }}>Nothing is waiting for approval.</p> : (
              <ul className={cx('edL')}>
                {rows.map((r) => (
                  <li key={`${r.kind}-${r.id}`}>
                    <a className={cx('pend')} href={hrApprovalsHref('attendance', false, r.id)} title="Open this request on HR approvals">
                      <b>{REQUEST_KIND[r.kind]} · {r.forLabel}<ChevronRight size={14} aria-hidden="true" /></b>
                      <small>{r.what}{r.reason ? ` · ${r.reason}` : ''}</small>
                      <small>Raised {fullDate(r.raisedOn)} · waiting {r.waitingDays} {r.waitingDays === 1 ? 'day' : 'days'}{r.waitingFor ? ` · with ${r.waitingFor}` : ''}</small>
                    </a>
                    {r.canDecide ? (
                      <span className={cx('acts')}>
                        <button type="button" className={cx('ab', 'ok')} aria-label={`Approve ${REQUEST_KIND[r.kind]}, ${r.forLabel}`} onClick={() => setAct({ row: r, action: 'ok' })}>Approve</button>
                        <button type="button" className={cx('ab', 'no')} aria-label={`Reject ${REQUEST_KIND[r.kind]}, ${r.forLabel}`} onClick={() => setAct({ row: r, action: 'no' })}>Reject</button>
                      </span>
                    ) : <small>Your own request: someone else decides</small>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={cx('mfoot')}><span /><button type="button" className={cx('btn')} onClick={onClose}>Close</button></div>
        </div>
      </div>
      {act && (
        <DecisionDialog
          row={act.row}
          action={act.action}
          decide={async (row, action, reason, granted) => {
            await attendanceApi.decideRequest(row, action, reason, granted);
            // The decision can change the leave, the registers and the balances.
            await client.invalidateQueries();
          }}
          onClose={() => setAct(null)}
          onDone={(m) => { setAct(null); setNote(m); }}
        />
      )}
    </>
  );
}
