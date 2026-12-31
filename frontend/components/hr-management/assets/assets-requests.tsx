'use client';

import { useRouter } from 'next/navigation';
// Requests and movements, as the design draws them: open asset requests to
// approve or reject (red after the waiting limit), asset forms sent to people,
// and recent given / returned movements. Tickets are decided through the
// ticket decision (admins or an HR ticket handler); old-style rows through
// Inventory's status (admins only). After approval a ticket that hands
// something over gets "Ready to collect", then "Handed over" (the server's `next`).
// While a request waits for the manager, HR cannot skip that step; admins may
// decide on the manager's behalf with a reason (owner's default rule, 8 Dec 2026).
// Form opens the form sent for the request, sends one when it fits, or says why
// not (the server's `form`); + New asset forms opens the forms builder.
import { rememberAssetFormOrigin } from '@/lib/asset-form-back';
import Link from 'next/link';
import { useState } from 'react';
import { httpMessage } from '../http-error';
import { assetsApi } from './assets-api';
import type { AssetRequestRow, AssetsRequestsData } from './assets-types';
import { DecideDialog, OnBehalfDialog, managerLabel } from './assets-dialogs';
import { ADMIN_ONLY } from './assets-register';
import { openNewAssetForms } from '@/app/(dashboard)/(operations)/assets/new-asset-forms';
import { formPresetFor, type AssetTicket } from '@/app/(dashboard)/(operations)/tickets/[id]/asset-ticket-panel';
import { api, unwrap } from '@apex/shared-auth';
import { DASH, Locked, cx, day, monthOf } from './assets-ui';

/** Asset form statuses as stored (asset-form-statuses.ts on the server). Exported for the tests. */
export const FORM_STATUS: Record<string, [string, string]> = {
  SENT: ['Sent · waiting for the employee', '#C98A00'],
  PRINTED: ['Printed · waiting for signatures', '#C98A00'],
  SIGNED_COPY_RECEIVED: ['Signed copy uploaded', 'var(--s2)'],
  SUBMITTED: ['Filled in · waiting for HR', '#C98A00'],
  COMPLETED: ['Done', 'var(--s2)'],
  CANCELLED: ['Cancelled', 'var(--s4)'],
};
/** Forms someone still has to act on (the employee, or HR checking a copy or a submitted form). */
export const WAITING_FORM_STATUSES = new Set(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED']);

/** Whether the viewer may decide this row from here. Exported for the tests. */
export function decideLock(row: AssetRequestRow, can: AssetsRequestsData['can']): string | undefined {
  if (!row.open) return 'Already decided';
  if (row.via === 'legacy' && !can.adminActions) return ADMIN_ONLY;
  return undefined;
}

/** Why HR cannot decide a request that waits for the manager (shown on hover and under the buttons). Exported for the tests. */
export const waitingForManagerWhy = (name: string) => `Waiting for ${name === 'Not recorded' ? 'the manager (name not recorded)' : name}`;

/** Who gets which form on a Give to a colleague request. */
const togetherHint = (r: AssetRequestRow, purposes: string[]) => purposes.map((p) => (p === 'ASSIGN' ? `Issuance form to ${r.transferTo ?? 'the colleague'}` : `Handover form to ${r.person.name}`)).join(' · ');

/** The Form button: open the linked form, send one, or greyed with the server's reason (greyed too when the row has no form state, as in the dev fixture). */
function FormAction({ r, onSend }: { r: AssetRequestRow; onSend: (r: AssetRequestRow) => void }) {
  const f = r.form;
  if (!f) return <Locked label="Form" go why="Refresh to see this request's form" />;
  if (f.kind === 'open') return <Link href={`/asset-forms/${encodeURIComponent(f.id)}`} onClick={() => rememberAssetFormOrigin(f.id)} className={cx('afb', 'go')} title={`Open ${f.code}`} aria-label={`Form ${f.code} for ${r.code}`}>Form</Link>;
  if (f.kind === 'send' && r.onHold) return <Locked label="Form" go why={r.onHold} />;
  if (f.kind === 'send') return <button type="button" className={cx('afb', 'go')} onClick={() => onSend(r)} title={f.together ? togetherHint(r, f.purposes) : 'Send the asset form for this request'} aria-label={f.together ? `Send forms for ${r.code}` : `Send a form for ${r.code}`}>{!f.together ? 'Form' : f.purposes.length > 1 ? 'Send both forms' : f.purposes[0] === 'ASSIGN' ? 'Send issuance form' : 'Send handover form'}</button>;
  return <Locked label="Form" go why={f.why} />;
}

/** What Handed over does: a transfer moves the item now; new and replacement items go on the person's record through their asset form. Exported for the tests. */
export const handoverHint = (r: AssetRequestRow) => (TRANSFER_KINDS.has(r.kind.toUpperCase())
  ? `Moves the item to ${r.transferTo ?? 'the colleague'} now`
  : r.kind.toUpperCase() === 'OFFICE_SUPPLY' ? 'Marks the request as done'
  : "Records the handover. The item goes on the person's record when their asset form is done (Form)");

const sub = (t: string | null | undefined) => <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t ?? DASH}</div>;
const note = (t: string) => <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t}</div>;

/** HR's next button on a row; rows from before the server sent `next` fall back to "decide while open". */
const nextOf = (r: AssetRequestRow) => (r.next !== undefined ? r.next : r.open ? 'decide' : null);
const TRANSFER_KINDS = new Set(['GIVE_TO_COLLEAGUE', 'TRANSFER']);

/** Where a request is, in words. Exported for the tests. */
export function stageLabel(r: AssetRequestRow): string {
  if (r.cancelledOn || r.status.toUpperCase() === 'CANCELLED') return 'Cancelled';
  if (r.waitingForManager) return 'Waiting for manager';
  if (r.onHold) return 'On hold';
  if (r.open) return 'Waiting for a decision';
  if (r.decision === 'REJECTED' || r.status.toUpperCase() === 'REJECTED') return 'Not approved';
  if (r.handedOverOn) return r.kind !== 'OFFICE_SUPPLY' ? 'Handed over' : r.status.toUpperCase() === 'COMPLETED' ? 'Done' : 'Waiting for the employee to confirm';
  if (r.readyOn) return 'Ready to collect';
  if (['ACCEPTED', 'PARTIAL', 'APPROVED'].includes((r.decision ?? '').toUpperCase())) return r.status.toUpperCase() === 'COMPLETED' ? 'Done' : 'Approved';
  return r.decision ?? r.status;
}

/** part (owner, 14 Dec 2026): 'requests' on HR approvals; 'forms' (asset forms and movements) on the Assets page. Both by default. */
export function AssetsRequests({ data, onDone, part }: { data: AssetsRequestsData; onDone: (msg: string) => void; part?: 'requests' | 'forms' }) {
  const showRequests = part !== 'forms';
  const showForms = part !== 'requests';
  const [act, setAct] = useState<{ row: AssetRequestRow; action: 'ok' | 'no' } | null>(null);
  const [behalf, setBehalf] = useState<{ row: AssetRequestRow; action: 'ok' | 'no' } | null>(null);
  // The forms builder page: a preset when sent from a request row, nothing from + New asset forms.
  const router = useRouter();
  const [busy, setBusy] = useState('');
  const [stepErr, setStepErr] = useState('');
  // Rows with a button first: decisions, then hand-overs, then the rest (server order kept within each).
  const rank = (r: AssetRequestRow) => (nextOf(r) === 'decide' ? 0 : nextOf(r) ? 1 : 2);
  const rows = [...data.requests].sort((a, b) => rank(a) - rank(b));
  const waiting = data.counts?.waiting ?? data.requests.filter((r) => nextOf(r) === 'decide').length;
  const toHandOver = data.counts?.toHandOver ?? data.requests.filter((r) => nextOf(r) === 'ready' || nextOf(r) === 'handover').length;
  const waitingForms = data.forms.filter((f) => WAITING_FORM_STATUSES.has(f.status)).length;

  const step = async (r: AssetRequestRow, kind: 'ready' | 'handover') => {
    setBusy(r.id);
    setStepErr('');
    try {
      if (kind === 'ready') await assetsApi.markReady(r.id);
      else await assetsApi.handedOver(r.id);
      onDone(kind === 'ready' ? `${r.code} ready to collect` : r.kind === 'OFFICE_SUPPLY' ? `${r.code} handed over. The employee has been asked to confirm.` : `${r.code} handed over · done`);
    } catch (e) {
      setStepErr(httpMessage(e) ?? `Could not record that for ${r.code}. Try again.`);
    } finally {
      setBusy('');
    }
  };

  /** Opens the form with what the request asks for already ticked; without it only when the request cannot be read. */
  const sendForm = async (r: AssetRequestRow) => {
    if (r.form?.kind !== 'send' || !r.person.id || busy) return;
    if (r.form.together) {
      setBusy(r.id);
      setStepErr('');
      try {
        const { sent } = await assetsApi.sendTransferForms(r.id);
        onDone(`${r.code}: form${sent.length > 1 ? 's' : ''} sent to ${sent.map((f) => f.recipientName).join(' and ')}`);
      } catch (e) {
        setStepErr(httpMessage(e) ?? `Could not send the forms for ${r.code}. Try again.`);
      } finally {
        setBusy('');
      }
      return;
    }
    const { purposes } = r.form;
    setBusy(r.id);
    const ticket = await unwrap<AssetTicket | null>(api.get(`/asset-tickets/by-ticket/${encodeURIComponent(r.code)}`)).catch(() => null);
    setBusy('');
    openNewAssetForms(router, { backLabel: 'Assets', preset: ticket?.requester.id ? formPresetFor(ticket, purposes)
      : { recipientId: r.person.id, recipientName: r.person.name, purposes, scope: 'SINGLE', assetRequestId: r.id } });
  };

  return (
    <>
      {showRequests && <section className={cx('card', 'mt')} aria-label="Asset requests">
        <div className={cx('ch', 'chs')}>
          <h3>Open requests</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={cx('sub')}><b>{waiting}</b> waiting for a decision · <b>{toHandOver}</b> to hand over</span>
            <Link href="/my-assets" className={cx('afb')} title="Where employees raise and follow their requests">Open employee page</Link>
          </div>
        </div>
        {stepErr && <p role="alert" className={cx('sub')} style={{ color: 'var(--alert)', margin: '0 0 8px' }}>{stepErr}</p>}
        <div className={cx('tw')}>
          <table>
            <thead><tr><th>Request</th><th>Employee</th><th>Kind</th><th>Items</th><th>Reason</th><th>Stage</th><th className={cx('n')}>Waiting</th><th>Action</th></tr></thead>
            <tbody>
              {data.requests.length === 0 ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 16 }}>No open requests</td></tr>
              ) : rows.map((r) => {
                const lock = decideLock(r, data.can);
                const next = nextOf(r);
                const handing = next === 'ready' || next === 'handover';
                return (
                  <tr key={r.id} className={cx(r.ticketId && 'golink')} title={r.ticketId ? `Open ${r.code}` : undefined}
                    onClick={r.ticketId ? (e) => { if (!(e.target as HTMLElement).closest('button,a')) router.push(`/tickets/${encodeURIComponent(r.ticketId!)}`); } : undefined}>
                    <td>{r.ticketId ? <Link href={`/tickets/${encodeURIComponent(r.ticketId)}`} className={cx('rql')}>{r.code}</Link> : <b>{r.code}</b>}{sub(r.via === 'legacy' ? 'Inventory' : 'Ticket')}</td>
                    <td><b>{r.person.name}</b>{sub(r.person.department)}</td>
                    <td>{r.kindLabel ?? r.kind}</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 140 }}>
                      {r.items || DASH}
                      {TRANSFER_KINDS.has(r.kind.toUpperCase()) && note(`to ${r.transferTo ?? 'Not recorded'}`)}
                      {r.lostOn !== undefined && r.lostOn !== null && note(`Last seen ${day(r.lostOn)}${r.lostPlace ? ` · ${r.lostPlace}` : ''}`)}
                    </td>
                    <td style={{ whiteSpace: 'normal', minWidth: 150 }}>
                      {r.reason || DASH}
                      {r.photos ? <> <span className={cx('why')} title={`${r.photos} photo${r.photos === 1 ? '' : 's'} on the ticket`}>Photo</span></> : null}
                      {r.cancelReason && note(`Cancelled: ${r.cancelReason}`)}
                    </td>
                    <td><span className={cx('pill')} style={{ ['--c' as string]: r.open || handing ? '#C98A00' : 'var(--s2)' }}>{stageLabel(r)}</span></td>
                    <td className={cx('n')} title={`Raised ${day(r.raisedOn)}`}>
                      {r.open && !r.waitingForManager && r.waitingDays > data.alertDays ? <b style={{ color: 'var(--alert)' }}>{r.waitingDays} days</b> : r.open ? `${r.waitingDays} day${r.waitingDays === 1 ? '' : 's'}` : DASH}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {next === 'ready' && (
                        <button type="button" className={cx('afb', 'go')} disabled={busy === r.id} onClick={() => void step(r, 'ready')} aria-label={`Ready to collect ${r.code}`}>Ready to collect</button>
                      )}
                      {next === 'handover' && (
                        <button type="button" className={cx('afb', 'go')} disabled={busy === r.id} onClick={() => void step(r, 'handover')} title={handoverHint(r)} aria-label={`Handed over ${r.code}`}>Handed over</button>
                      )}
                      {r.waitingForManager && !next && (
                        data.can.adminActions ? (
                          <>
                            <button type="button" className={cx('afb', 'go')} onClick={() => setBehalf({ row: r, action: 'ok' })} title={`Admins may decide for ${managerLabel(r.waitingForManager)}, with a reason`} aria-label={`Approve ${r.code} on behalf of ${managerLabel(r.waitingForManager)}`}>Approve on behalf</button>{' '}
                            <button type="button" className={cx('afb', 'del')} onClick={() => setBehalf({ row: r, action: 'no' })} title={`Admins may decide for ${managerLabel(r.waitingForManager)}, with a reason`} aria-label={`Reject ${r.code} on behalf of ${managerLabel(r.waitingForManager)}`}>Reject on behalf</button>
                          </>
                        ) : (
                          <><Locked label="Approve" why={waitingForManagerWhy(r.waitingForManager)} go /> <Locked label="Reject" why={waitingForManagerWhy(r.waitingForManager)} del /></>
                        )
                      )}
                      {next === 'decide' ? (
                        lock ? (
                          <><Locked label="Approve" why={lock} go /> <Locked label="Reject" why={lock} del /></>
                        ) : (
                          <>
                            {r.onHold ? <Locked label="Approve" why={r.onHold} go /> : <button type="button" className={cx('afb', 'go')} onClick={() => setAct({ row: r, action: 'ok' })} aria-label={`Approve ${r.code}`}>Approve</button>}{' '}
                            <button type="button" className={cx('afb', 'del')} onClick={() => setAct({ row: r, action: 'no' })} aria-label={`Reject ${r.code}`}>Reject</button>
                          </>
                        )
                      ) : null}{' '}
                      <FormAction r={r} onSend={(x) => void sendForm(x)} />
                      {r.waitingForManager && !next && !data.can.adminActions && note(waitingForManagerWhy(r.waitingForManager))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>}

      {showForms && <>
      <section className={cx('card', 'mt')} aria-label="Asset forms">
        <div className={cx('ch', 'chs')}>
          <h3>Asset forms</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={cx('sub')}><b>{waitingForms}</b> still open</span>
            <button type="button" className={cx('btn', 'p', 'afnew')} onClick={() => openNewAssetForms(router, { backLabel: 'Assets' })} title="Send an asset form to one person or several at once">+ New asset forms</button>
          </div>
        </div>
        <div className={cx('tw')}>
          <table className={cx('tfm')}>
            <thead><tr><th>Form no.</th><th className={cx('fem')}>Employee</th><th>Type</th><th className={cx('n')}>Items</th><th>Date</th><th>Prepared by</th><th>Status</th></tr></thead>
            <tbody>
              {data.forms.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)', padding: 18 }}>No forms sent</td></tr>
              ) : data.forms.slice(0, 8).map((f) => {
                const [label, c] = FORM_STATUS[f.status] ?? [f.status, 'var(--s4)'];
                return (
                  <tr key={f.id}>
                    <td><b><Link href={`/asset-forms/${encodeURIComponent(f.id)}`} onClick={() => rememberAssetFormOrigin(f.id)} title={`Open ${f.code}`}>{f.code}</Link></b></td>
                    <td>{f.recipient}{sub(f.department)}</td>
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
        <div className={cx('ch', 'chs')}><h3>Recent movements</h3><span className={cx('sub')}>{data.movements.length} movements · newest first</span></div>
        <div className={cx('tw')}>
          <table className={cx('tmv')}>
            <thead><tr><th>Month</th><th>Movement</th><th className={cx('fas')}>Asset</th><th>Person</th><th>Department</th></tr></thead>
            <tbody>
              {data.movements.length === 0 ? (
                <tr><td colSpan={5} className={cx('empty')}>No movements for these filters</td></tr>
              ) : data.movements.map((m) => (
                <tr key={`${m.allocationId}-${m.kind}`}>
                  <td className={cx('num')}>{monthOf(m.on)}</td>
                  <td><span className={cx('pill')} style={{ ['--c' as string]: m.kind === 'GIVEN' ? 'var(--s2)' : 'var(--s4)' }}>{m.kind === 'GIVEN' ? 'Given' : 'Returned'}</span></td>
                  <td><b>{m.code}</b>{sub(m.type)}</td>
                  <td>{m.person}</td>
                  <td>{m.department ?? DASH}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </>}

      {behalf && <OnBehalfDialog row={behalf.row} action={behalf.action} onClose={() => setBehalf(null)} onDone={(m) => { setBehalf(null); onDone(m); }} />}
      {act && <DecideDialog row={act.row} action={act.action} onClose={() => setAct(null)} onDone={(m) => { setAct(null); onDone(m); }} />}
    </>
  );
}
