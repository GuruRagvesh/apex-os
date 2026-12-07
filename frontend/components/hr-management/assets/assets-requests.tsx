'use client';

// Requests and movements, as the design draws them: open asset requests to
// approve or reject (red after the waiting limit), asset forms sent to people,
// and recent given / returned movements. Tickets are decided through the
// ticket decision (admins or an HR ticket handler); old-style rows through
// Inventory's status (admins only).
import Link from 'next/link';
import { useState } from 'react';
import type { AssetRequestRow, AssetsRequestsData } from './assets-types';
import { DecideDialog } from './assets-dialogs';
import { ADMIN_ONLY, FORMS_LATER } from './assets-register';
import { DASH, Locked, cx, day, monthOf } from './assets-ui';

const FORM_STATUS: Record<string, [string, string]> = {
  SENT: ['Printed · waiting for signatures', '#C98A00'],
  SUBMITTED: ['Filled in · waiting for signatures', '#C98A00'],
  SIGNED: ['Signed copy uploaded', 'var(--s2)'],
  COMPLETED: ['Done', 'var(--s2)'],
  CANCELLED: ['Cancelled', 'var(--s4)'],
  DRAFT: ['Draft', 'var(--s4)'],
};
const WAITING = new Set(['SENT', 'SUBMITTED', 'DRAFT']);

/** Whether the viewer may decide this row from here. Exported for the tests. */
export function decideLock(row: AssetRequestRow, can: AssetsRequestsData['can']): string | undefined {
  if (!row.open) return 'Already decided';
  if (row.via === 'legacy' && !can.adminActions) return ADMIN_ONLY;
  return undefined;
}

const sub = (t: string | null | undefined) => <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t ?? DASH}</div>;

export function AssetsRequests({ data, onDone }: { data: AssetsRequestsData; onDone: (msg: string) => void }) {
  const [act, setAct] = useState<{ row: AssetRequestRow; action: 'ok' | 'no' } | null>(null);
  const open = data.requests.filter((r) => r.open);
  const decided = data.requests.filter((r) => !r.open);
  const waitingForms = data.forms.filter((f) => WAITING.has(f.status)).length;

  return (
    <>
      <section className={cx('card', 'mt')} aria-label="Asset requests">
        <div className={cx('ch')}>
          <h3>Open requests</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={cx('sub')}><b>{open.length}</b> waiting for a decision · <b>{decided.length}</b> decided</span>
            <Link href="/my-assets" className={cx('afb')} title="Where employees raise and follow their requests">Open employee page</Link>
          </div>
        </div>
        <div className={cx('tw')}>
          <table>
            <thead><tr><th>Request</th><th>Employee</th><th>Kind</th><th>Items</th><th>Reason</th><th>Stage</th><th className={cx('n')}>Waiting</th><th>Action</th></tr></thead>
            <tbody>
              {data.requests.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 16 }}>No open requests</td></tr>
              ) : [...open, ...decided].map((r) => {
                const lock = decideLock(r, data.can);
                return (
                  <tr key={r.id}>
                    <td><b>{r.code}</b>{sub(r.via === 'legacy' ? 'Inventory' : 'Ticket')}</td>
                    <td><b>{r.person.name}</b>{sub(r.person.department)}</td>
                    <td>{r.kind}</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 140 }}>{r.items || DASH}</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 150 }}>{r.reason || DASH}</td>
                    <td><span className={cx('pill')} style={{ ['--c' as string]: r.open ? '#C98A00' : 'var(--s2)' }}>{r.open ? r.status : r.decision ?? r.status}</span></td>
                    <td className={cx('n')} title={`Raised ${day(r.raisedOn)}`}>
                      {r.open && r.waitingDays > data.alertDays ? <b style={{ color: 'var(--alert)' }}>{r.waitingDays} days</b> : r.open ? `${r.waitingDays} day${r.waitingDays === 1 ? '' : 's'}` : DASH}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.open ? (
                        lock ? (
                          <><Locked label="Approve" why={lock} /> <Locked label="Reject" why={lock} del /></>
                        ) : (
                          <>
                            <button type="button" className={cx('afb')} onClick={() => setAct({ row: r, action: 'ok' })} aria-label={`Approve ${r.code}`}>Approve</button>{' '}
                            <button type="button" className={cx('afb', 'del')} onClick={() => setAct({ row: r, action: 'no' })} aria-label={`Reject ${r.code}`}>Reject</button>
                          </>
                        )
                      ) : null}{' '}
                      <Locked label="Form" why={FORMS_LATER} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className={cx('card', 'mt')} aria-label="Asset forms">
        <div className={cx('ch')}>
          <h3>Asset forms</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={cx('sub')}><b>{waitingForms}</b> waiting for signatures</span>
            <button type="button" className={cx('btn', 'p', 'afnew', 'locked')} disabled title={FORMS_LATER} aria-label={`New asset forms (${FORMS_LATER})`}>+ New asset forms</button>
          </div>
        </div>
        <div className={cx('tw')}>
          <table>
            <thead><tr><th>Form no.</th><th>Employee</th><th>Type</th><th className={cx('n')}>Items</th><th>Date</th><th>Prepared by</th><th>Status</th></tr></thead>
            <tbody>
              {data.forms.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>No forms sent</td></tr>
              ) : data.forms.slice(0, 8).map((f) => {
                const [label, c] = FORM_STATUS[f.status] ?? [f.status, 'var(--s4)'];
                return (
                  <tr key={f.id}>
                    <td><b>{f.code}</b></td>
                    <td>{f.recipient}{sub(null)}</td>
                    <td>{f.purpose}</td>
                    <td className={cx('n')}>{f.items}</td>
                    <td className={cx('num')}>{day(f.sentOn)}</td>
                    <td>{DASH}</td>
                    <td><span className={cx('pill')} style={{ ['--c' as string]: c }}>{label}</span></td>
                  </tr>
                );
              })}
              {data.forms.length > 8 && <tr><td colSpan={7} style={{ color: 'var(--muted)', fontSize: 12 }}>+ {data.forms.length - 8} more</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className={cx('card', 'mt')} aria-label="Recent movements">
        <div className={cx('ch')}><h3>Recent movements</h3><span className={cx('sub')}>{data.movements.length} movements · newest first</span></div>
        <div className={cx('tw')}>
          <table>
            <thead><tr><th>Month</th><th>Movement</th><th>Asset</th><th>Person</th><th>Department</th></tr></thead>
            <tbody>
              {data.movements.length === 0 ? (
                <tr><td colSpan={5} className={cx('empty')}>No movements for these filters</td></tr>
              ) : data.movements.map((m) => (
                <tr key={`${m.allocationId}-${m.kind}`}>
                  <td className={cx('num')}>{monthOf(m.on)}</td>
                  <td><span className={cx('pill')} style={{ ['--c' as string]: m.kind === 'GIVEN' ? 'var(--s2)' : 'var(--s4)' }}>{m.kind === 'GIVEN' ? 'Given' : 'Returned'}</span></td>
                  <td><b>{m.code}</b>{sub(m.type)}</td>
                  <td>{m.person}</td>
                  <td>{DASH}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {act && <DecideDialog row={act.row} action={act.action} onClose={() => setAct(null)} onDone={(m) => { setAct(null); onDone(m); }} />}
    </>
  );
}
