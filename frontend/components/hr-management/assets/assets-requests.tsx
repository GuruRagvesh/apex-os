'use client';

// Requests and movements: open asset requests to approve or reject (red after
// the waiting limit), asset forms sent to people, and recent given / returned
// movements. Tickets are decided through the ticket decision (admins or an HR
// ticket handler); old-style rows through Inventory's status (admins only).
import { useState } from 'react';
import type { AssetRequestRow, AssetsRequestsData } from './assets-types';
import { DecideDialog } from './assets-dialogs';
import { ADMIN_ONLY } from './assets-register';
import { DASH, Locked, ROW_ACTS, cx, day } from './assets-ui';
import { Empty } from '../attendance/attendance-ui';

const FORM_STATUS: Record<string, string> = { SENT: 'Sent', SUBMITTED: 'Filled in', SIGNED: 'Signed', COMPLETED: 'Done', CANCELLED: 'Cancelled', DRAFT: 'Draft' };

/** Whether the viewer may decide this row from here. Exported for the tests. */
export function decideLock(row: AssetRequestRow, can: AssetsRequestsData['can']): string | undefined {
  if (!row.open) return 'Already decided';
  if (row.via === 'legacy' && !can.adminActions) return ADMIN_ONLY;
  return undefined;
}

export function AssetsRequests({ data, onDone }: { data: AssetsRequestsData; onDone: (msg: string) => void }) {
  const [act, setAct] = useState<{ row: AssetRequestRow; action: 'ok' | 'no' } | null>(null);
  const open = data.requests.filter((r) => r.open);
  const decided = data.requests.filter((r) => !r.open);

  return (
    <>
      <section className={cx('card', 'mt')} aria-label="Asset requests">
        <div className={cx('ch')}><h3>Requests waiting</h3><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{open.length} open · red after {data.alertDays} days</span></div>
        {data.requests.length === 0 ? (
          <Empty text="Nothing waiting" h={120} />
        ) : (
          <div className={cx('tw')}>
            <table className={cx('rTab')}>
              <thead><tr><th>Request</th><th>Employee</th><th>What</th><th>Reason</th><th className={cx('n')}>Waiting</th><th className={cx('stickyR')}>Actions</th></tr></thead>
              <tbody>
                {[...open, ...decided].map((r) => {
                  const lock = decideLock(r, data.can);
                  return (
                    <tr key={r.id}>
                      <td className={cx('num')}><b>{r.code}</b><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.kind}</div></td>
                      <td><b>{r.person.name}</b><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.person.department ?? DASH}</div></td>
                      <td style={{ whiteSpace: 'normal', minWidth: 140 }}>{r.items || DASH}</td>
                      <td style={{ whiteSpace: 'normal', minWidth: 140, maxWidth: 220 }}>{r.reason || DASH}</td>
                      <td className={cx('n')}>
                        {r.open && r.waitingDays > data.alertDays ? <b style={{ color: 'var(--alert)' }}>{r.waitingDays} days</b> : r.open ? `${r.waitingDays} day${r.waitingDays === 1 ? '' : 's'}` : DASH}
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>raised {day(r.raisedOn)}</div>
                      </td>
                      <td className={cx('stickyR')}>
                        {r.open ? (
                          lock ? (
                            <div className={cx('acts')} style={ROW_ACTS}><Locked label="Approve" why={lock} /><Locked label="Reject" why={lock} /></div>
                          ) : (
                            <div className={cx('acts')} style={ROW_ACTS}>
                              <button type="button" className={cx('ab', 'ok')} onClick={() => setAct({ row: r, action: 'ok' })} aria-label={`Approve ${r.code}`}>Approve</button>
                              <button type="button" className={cx('ab', 'no')} onClick={() => setAct({ row: r, action: 'no' })} aria-label={`Reject ${r.code}`}>Reject</button>
                            </div>
                          )
                        ) : (
                          <span className={cx('pill')}>{r.decision ?? r.status}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr><td colSpan={6} style={{ color: 'var(--faint)' }}>Oldest first · every decision is recorded with who and when · partial approval stays on Inventory for now</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className={cx('g2')}>
        <section className={cx('card', 'mt')} aria-label="Asset forms">
          <div className={cx('ch')}><h3>Asset forms</h3><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Download and upload of signed copies needs the schema change</span></div>
          {data.forms.length === 0 ? <Empty text="No forms sent" h={100} /> : (
            <div className={cx('tw')}>
              <table className={cx('rTab')}>
                <thead><tr><th>Form</th><th>For</th><th>Purpose</th><th className={cx('n')}>Items</th><th>Sent</th><th>Status</th></tr></thead>
                <tbody>
                  {data.forms.map((f) => (
                    <tr key={f.id}>
                      <td className={cx('num')}><b>{f.code}</b></td>
                      <td>{f.recipient}</td>
                      <td>{f.purpose}</td>
                      <td className={cx('n')}>{f.items}</td>
                      <td className={cx('num')}>{day(f.sentOn)}</td>
                      <td><span className={cx('pill')}>{FORM_STATUS[f.status] ?? f.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={cx('card', 'mt')} aria-label="Recent movements">
          <div className={cx('ch')}><h3>Recent movements</h3><span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Given and returned, newest first</span></div>
          {data.movements.length === 0 ? <Empty text="No movements" h={100} /> : (
            <div className={cx('tw')}>
              <table className={cx('rTab')}>
                <thead><tr><th>Date</th><th>Item</th><th>Person</th><th>What</th></tr></thead>
                <tbody>
                  {data.movements.map((m) => (
                    <tr key={`${m.allocationId}-${m.kind}`}>
                      <td className={cx('num')}>{day(m.on)}</td>
                      <td><b>{m.code}</b> <span style={{ color: 'var(--muted)' }}>{m.type}</span></td>
                      <td>{m.person}</td>
                      <td><span className={cx('pill')} style={{ ['--c' as string]: m.kind === 'GIVEN' ? 'var(--s1)' : 'var(--s2)' }}>{m.kind === 'GIVEN' ? 'Given' : 'Returned'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {act && <DecideDialog row={act.row} action={act.action} onClose={() => setAct(null)} onDone={(m) => { setAct(null); onDone(m); }} />}
    </>
  );
}
