'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { Check, Send, X } from 'lucide-react';
import { SendAssetFormDialog, type SendFormPreset } from '../../assets/send-asset-form-dialog';
import { OpenAssetForm } from '../../assets/waiting-form-dialog';
import { IssueNeed, IssuePicker } from './issue-picker';
import { AssetTicketPhotos } from './asset-ticket-photos';

type Item = {
  assetType: string | null; quantity?: number; note?: string | null; assetId?: string; assetCode?: string; brandModel?: string | null; condition?: string; problem?: string; given?: boolean;
  /** Asked for later from the asset form; HR decides it on its own. */
  extra?: boolean; decisionNote?: string | null;
};
/** `by` / `note`: the manager stage only. */
type Stage = { key: string; label: string; state: 'done' | 'current' | 'todo' | 'rejected'; at: string | null; hint?: string; by?: string | null; note?: string | null };
/** Manager step (Block 7 item 8): New item, Replacement and Give to a colleague; null for HR-only kinds and older requests. */
export type ManagerStep = { name: string | null; decision: 'APPROVED' | 'REJECTED' | null; decidedAt: string | null; note: string | null; skipped: boolean };
export type AssetTicket = {
  id: string; kind: 'NEW' | 'RETURN' | 'REPLACE' | 'TRANSFER' | 'LOST' | 'REPAIR'; kindLabel: string;
  /** Give to a colleague: who gets it. Lost or stolen: when and where it was last seen. */
  transferTo?: { id: string; name: string } | null; lostOn?: string | null; lostPlace?: string | null;
  /** New item / Replacement: the day the employee needs it by; null when not given. */
  neededBy?: string | null;
  status: string; createdAt: string; items: Item[];
  returnReason: string | null; lastWorkingDay: string | null; handlerName: string | null;
  requester: { id: string | null; name: string; department: string | null };
  decision: 'ACCEPTED' | 'PARTIAL' | 'REJECTED' | null; decisionNote: string | null; decidedByName: string | null; decidedAt: string | null;
  stages: Stage[]; completed: boolean;
  forms: Array<{ id: string; formCode: string; purpose: 'ASSIGN' | 'HANDOVER'; status: string }>;
  reasons: Record<string, string>;
  canDecide: boolean; canSendForms: boolean; formPurposes: Array<'ASSIGN' | 'HANDOVER'>;
  manager?: ManagerStep | null;
  /** Only the manager stored on the request, while it waits for them (the server checks again). */
  canManagerDecide?: boolean;
  cancelledAt?: string | null;
  /** HR only: how many of each kind are free now (new asset and replacement tickets). */
  stock?: Array<{ key: string; label: string; available: number; total: number }>;
  /** HR only: what is still to be picked from stock and issued, per type. */
  needs?: IssueNeed[];
  /** Photos: the requester, HR and admins see them; the requester and HR add while the request is open. */
  canSeePhotos?: boolean; canAddPhotos?: boolean;
};
const undecided = (item: Item) => item.given === undefined || item.given === null;

/** "3 free" beside a requested item, red when there aren't enough. HR only. */
function FreeCount({ stock, type, needed }: { stock?: AssetTicket['stock']; type: string | null | undefined; needed: number }) {
  if (!stock?.length || !type) return null;
  const line = stock.find((entry) => entry.key === type.trim().toUpperCase());
  const free = line?.available ?? 0;
  return <span title={line ? `${free} free of ${line.total} ${line.label}` : 'None in the registry'} className={`rounded px-1.5 text-xs font-semibold tabular-nums ${free < needed ? 'bg-[var(--danger-bg)] text-[var(--danger-text)]' : 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'}`}>{free} free</span>;
}

const REASON: Record<string, string> = { LEAVING: 'Leaving the company', VENDOR: 'Vendor wants it back', NOT_NEEDED: 'Not needed any more' };
const DECISION_LABEL: Record<string, string> = { ACCEPTED: 'Approved', PARTIAL: 'Partly approved', REJECTED: 'Rejected' };
const FORM_LABEL = { ASSIGN: 'Issuance form', HANDOVER: 'Handover form' } as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const ITEMS_TITLE = { NEW: 'Assets requested', RETURN: 'Assets to return', REPLACE: 'Assets to replace', TRANSFER: 'Asset to give', LOST: 'Asset lost or stolen', REPAIR: 'Assets to repair' } as const;
/** The heading over the items; a kind this page doesn't know yet still gets one. */
export const itemsTitle = (kind: string) => (ITEMS_TITLE as Record<string, string>)[kind] ?? 'Assets';
const when = (value: string | null, withTime = true) => value
  ? new Date(value).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : { year: 'numeric' }), timeZone: withTime ? 'Asia/Kolkata' : 'UTC' })
  : '';
/** The line under one item: condition (return), problem (replace), who gets it (give), when and where last seen (lost). */
export function itemDetail(data: Pick<AssetTicket, 'kind' | 'transferTo' | 'lostOn' | 'lostPlace'>, item: Pick<Item, 'condition' | 'note' | 'problem'>): string {
  if (data.kind === 'RETURN') return [item.condition === 'DAMAGED' ? 'Damaged' : 'Good', item.note].filter(Boolean).join(' · ');
  if (data.kind === 'TRANSFER') return `To ${data.transferTo?.name?.trim() || 'Not recorded'}`;
  if (data.kind === 'LOST') return [`Last seen ${data.lostOn ? dayOnly(data.lostOn) : 'Not recorded'}`, data.lostPlace?.trim()].filter(Boolean).join(', ');
  return item.problem ?? '';
}
const dayOnly = (value: string) => new Date(value).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const timeOnly = (value: string) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
/** Blue outline, for secondary buttons (Cancel). Main actions use apex-btn-primary. */
export const BLUE_OUTLINE = 'apex-btn border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]';
const titleCase = (value: string | null) => value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : '';
/** One line on the manager step: who decided, when and the note; or who it waits for; or that there was none. */
export function managerSummary(m: ManagerStep | null | undefined): string | null {
  if (!m) return null;
  if (m.skipped) return 'No manager, sent to HR';
  const who = m.name?.trim() || 'Not recorded';
  if (!m.decision) return `Waiting for the manager (${who})`;
  return [m.decision === 'APPROVED' ? 'Manager approved' : 'Not approved by the manager', who, m.decidedAt ? when(m.decidedAt) : null, m.note].filter(Boolean).join(' · ');
}
const formStatus = (status: string) => status === 'SENT' ? 'Waiting for employee' : status === 'SUBMITTED' ? 'Submitted' : status === 'COMPLETED' ? 'Completed' : titleCase(status);

/**
 * The asset ticket page: its own header, the stages (worked out by the server from what
 * actually happened), what was asked, HR's decision and the forms. Comments, attachments
 * and history come from the normal ticket page underneath.
 */
export function AssetTicketView({ ticket, data }: { ticket: any; data: AssetTicket }) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<null | 'PARTIAL' | 'REJECTED'>(null);
  const [preset, setPreset] = useState<SendFormPreset | null>(null);
  const [rejectExtra, setRejectExtra] = useState<number | null>(null);

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['asset-ticket'] }),
    qc.invalidateQueries({ queryKey: ['ticket'] }),
    qc.invalidateQueries({ queryKey: ['tickets'] }),
    qc.invalidateQueries({ queryKey: ['assets'] }),
  ]);
  const approve = useMutation({
    mutationFn: () => r(api.post(`/asset-tickets/${data.id}/decide`, { decision: 'ACCEPTED' })),
    onSuccess: async () => { toast.success('Approved'); await refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not approve'),
  });
  const priority = useMutation({
    mutationFn: (value: string) => r(api.patch(`/tickets/${ticket.id}`, { priority: value })),
    onSuccess: async () => { toast.success('Priority updated'); await qc.invalidateQueries({ queryKey: ['ticket'] }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? 'Could not change the priority'),
  });

  const [managerNote, setManagerNote] = useState('');
  const managerDecide = useMutation({
    mutationFn: (decision: 'APPROVED' | 'REJECTED') => r(api.post(`/asset-tickets/${data.id}/manager-decision`, managerNote.trim() ? { decision, note: managerNote.trim() } : { decision })),
    onSuccess: async (_out, decision) => { toast.success(decision === 'APPROVED' ? 'Approved. It is with HR now.' : 'Not approved'); setManagerNote(''); await refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not save your decision'),
  });
  const managerLine = managerSummary(data.manager);

  const approveExtra = useMutation({
    mutationFn: (index: number) => r(api.post(`/asset-tickets/${data.id}/extra-decision`, { index, give: true })),
    onSuccess: async () => { toast.success('Approved. Pick it below and send the form.'); await refresh(); await qc.invalidateQueries({ queryKey: ['asset-ticket-free'] }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? 'Could not approve'),
  });

  const givenCount = data.items.filter((item) => item.given).length;
  const waitingExtras = data.items.map((item, index) => ({ item, index })).filter(({ item }) => item.extra && undecided(item));
  // HR picks the assets for the issuance form (pre-filled for the employee), unless nothing is left to pick.
  const picking = data.canSendForms && Boolean(data.requester.id) && (data.needs ?? []).some((need) => need.remaining > 0);
  const sendPurposes = data.formPurposes.filter((purpose) => !(purpose === 'ASSIGN' && (data.needs?.length ?? 0) > 0));
  const openForm = (purpose: 'ASSIGN' | 'HANDOVER') => setPreset({
    recipientId: data.requester.id!, recipientName: data.requester.name, purposes: [purpose],
    scope: (data.decision === 'PARTIAL' ? givenCount : data.items.length) > 1 || data.items.some((item) => (item.quantity ?? 1) > 1) ? 'MULTIPLE' : 'SINGLE',
    assetRequestId: data.id,
  });

  const details: Array<[string, string]> = [
    ['Employee', data.requester.name],
    ['Department', data.requester.department ?? '—'],
    ['Date', dayOnly(data.createdAt)],
    ['Time', timeOnly(data.createdAt)],
    ['To', data.handlerName ? `${data.handlerName} (HR)` : 'HR'],
    ['Request', data.returnReason ? `${data.kindLabel} · ${REASON[data.returnReason] ?? data.returnReason}` : data.kindLabel],
    ...(data.lastWorkingDay ? [['Last working day', when(data.lastWorkingDay, false)] as [string, string]] : []),
    ...(data.neededBy ? [['Needed by', when(data.neededBy, false)] as [string, string]] : []),
  ];

  return (
    <div className="space-y-4">
      {/* Title in the shared title spot, then the header box */}
      <h1 className="apex-page-title">{ticket.title}</h1>
      <section className="apex-card px-5 py-4">
        <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
          <span className="tabular-nums">{ticket.ticketId}</span>
          <span className="rounded-md bg-[var(--accent-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-text)]">Asset request · {data.kindLabel}</span>
          <span className="ml-auto flex items-center gap-2">
            Priority
            {data.canDecide || data.canSendForms ? (
              <select aria-label="Priority" value={ticket.priority} disabled={priority.isPending} onChange={(event) => priority.mutate(event.target.value)} className="apex-input h-8 w-auto py-0 text-sm">
                {PRIORITIES.map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            ) : <span className="font-medium text-[var(--text-primary)]">{titleCase(ticket.priority)}</span>}
          </span>
        </div>
        {/* Wide screens: Time is narrow, To (the HR name) gets the most room. */}
        <dl className={`mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--border-subtle)] sm:grid-cols-3 ${details.length > 6 ? "lg:grid-cols-[1fr_1fr_1.25fr_0.55fr_1.7fr_1fr_1.2fr]" : "lg:grid-cols-[1fr_1fr_1.25fr_0.55fr_1.7fr_1fr]"}`}>
          {details.map(([label, value]) => (
            <div key={label} className="bg-[var(--surface-card)] px-3 py-2">
              <dt className="text-xs text-[var(--text-tertiary)]">{label}</dt>
              <dd className="mt-0.5 truncate text-sm font-medium text-[var(--text-primary)]" title={value}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        {/* What was asked, and HR's decision, in one box */}
        <section className="apex-card px-5 py-4">
          <h2 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">{itemsTitle(data.kind)}</h2>
          {data.kind === 'NEW' ? (
            <div className="flex flex-wrap gap-2">
              {data.items.map((item, index) => (
                <span key={index} title={[item.extra ? 'Asked for later' : null, item.note, item.given === false ? item.decisionNote : null].filter(Boolean).join(' · ') || undefined} className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-sm ${item.given === false ? 'border-dashed border-[var(--border-primary)] text-[var(--text-tertiary)] line-through' : item.extra && undecided(item) ? 'border-dashed border-[var(--accent)] text-[var(--text-primary)]' : 'border-[var(--border-primary)] text-[var(--text-primary)]'}`}>
                  {titleCase(item.assetType)}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ''}
                  {item.extra && <span className="text-xs text-[var(--text-tertiary)]">· added later</span>}
                  {!data.completed && item.given !== false && <FreeCount stock={data.stock} type={item.assetType} needed={item.quantity ?? 1} />}
                  {item.given === true && (data.decision === 'PARTIAL' || item.extra) && <Check size={13} className="text-emerald-600" aria-label="approved" />}
                </span>
              ))}
            </div>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {data.items.map((item, index) => (
                <li key={index} className={`rounded-md border border-[var(--border-subtle)] px-3 py-2 text-sm ${item.given === false ? 'opacity-60' : ''}`}>
                  <span className="font-medium text-[var(--text-primary)]">{item.assetCode}</span>
                  <span className="text-[var(--text-secondary)]">{[titleCase(item.assetType), item.brandModel].filter(Boolean).map((part) => ` · ${part}`).join('')}</span>
                  {data.kind === 'REPLACE' && !data.completed && item.given !== false && <span className="ml-2"><FreeCount stock={data.stock} type={item.assetType} needed={1} /></span>}
                  <span className="block text-xs text-[var(--text-secondary)]">
                    {itemDetail(data, item)}
                    {item.given === false ? ' · not taken' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {ticket.description && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-[var(--text-primary)]">{ticket.description}</p>}

          <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
            {data.canManagerDecide ? (
              <div className="mb-3 space-y-2">
                <span className="text-sm font-medium text-[var(--text-secondary)]">Your decision as {data.requester.name}&apos;s manager (HR decides after you approve)</span>
                <textarea aria-label="Note for the employee and HR" value={managerNote} onChange={(event) => setManagerNote(event.target.value)} rows={2} maxLength={1000} placeholder="Note (optional)" className="apex-input w-full resize-none" />
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" disabled={managerDecide.isPending} onClick={() => managerDecide.mutate('APPROVED')} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">Approve</button>
                  <button type="button" disabled={managerDecide.isPending} onClick={() => managerDecide.mutate('REJECTED')} className={`${BLUE_OUTLINE} rounded-control disabled:opacity-50`}>Not approve</button>
                </div>
              </div>
            ) : managerLine ? (
              <p className="mb-2 text-sm text-[var(--text-secondary)]">{managerLine}</p>
            ) : null}
            {data.canDecide ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-medium text-[var(--text-secondary)]">HR decision</span>
                <button type="button" disabled={approve.isPending} onClick={() => approve.mutate()} className="apex-btn apex-btn-primary rounded-control">{approve.isPending ? 'Approving…' : 'Approve'}</button>
                {data.items.length > 1 && <button type="button" onClick={() => setDialog('PARTIAL')} className="apex-btn apex-btn-primary rounded-control">Partially approve</button>}
                <button type="button" onClick={() => setDialog('REJECTED')} className="apex-btn apex-btn-primary rounded-control">Reject</button>
              </div>
            ) : data.decision ? (
              <div className="text-sm">
                <span className={`font-medium ${data.decision === 'REJECTED' ? 'text-[var(--danger-text)]' : 'text-[var(--text-primary)]'}`}>{DECISION_LABEL[data.decision]}</span>
                <span className="text-[var(--text-secondary)]"> · {data.decidedByName} · {when(data.decidedAt)}</span>
                {data.decisionNote && <p className="mt-1 text-[var(--text-primary)]">{data.decisionNote}</p>}
              </div>
            ) : data.manager && !data.manager.skipped && data.manager.decision !== 'APPROVED' ? null : (
              <p className="text-sm text-[var(--text-secondary)]">Waiting for HR{data.handlerName ? ` (${data.handlerName})` : ''}</p>
            )}

            {(data.forms.length > 0 || data.canSendForms) && (
              <div className="mt-3 space-y-1">
                {data.forms.map((form) => (
                  <OpenAssetForm key={form.id} form={form} manage={data.canSendForms} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--bg-secondary)]">
                    <span className="text-[var(--text-primary)]">{FORM_LABEL[form.purpose]} <span className="tabular-nums text-[var(--text-secondary)]">{form.formCode}</span></span>
                    <span className="shrink-0 text-xs text-[var(--text-secondary)]">{formStatus(form.status)}</span>
                  </OpenAssetForm>
                ))}
                {data.canSendForms && data.requester.id && sendPurposes.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {sendPurposes.map((purpose) => (
                      <button key={purpose} type="button" onClick={() => openForm(purpose)} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control">
                        <Send size={14} /> Send {FORM_LABEL[purpose].toLowerCase()}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {data.canSendForms && waitingExtras.length > 0 && (
              <div className="mt-4 space-y-2">
                <h3 className="text-sm font-medium text-[var(--text-primary)]">{data.requester.name} asked for more</h3>
                {waitingExtras.map(({ item, index }) => (
                  <div key={index} className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-[var(--accent)] px-3 py-2">
                    <div className="min-w-0 flex-1 text-sm">
                      <span className="font-medium text-[var(--text-primary)]">{titleCase(item.assetType)}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ''}</span>
                      <FreeCount stock={data.stock} type={item.assetType} needed={item.quantity ?? 1} />
                      {item.note && <span className="block text-xs text-[var(--text-secondary)]">{item.note}</span>}
                    </div>
                    <button type="button" disabled={approveExtra.isPending} onClick={() => approveExtra.mutate(index)} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">Approve</button>
                    <button type="button" onClick={() => setRejectExtra(index)} className={`${BLUE_OUTLINE} rounded-control`}>Reject</button>
                  </div>
                ))}
              </div>
            )}

            {picking && (
              <IssuePicker requestId={data.id} recipientId={data.requester.id!} onSent={refresh} onEmptyForm={() => openForm('ASSIGN')} />
            )}
          </div>
          {data.canSeePhotos && <AssetTicketPhotos requestId={data.id} canAdd={Boolean(data.canAddPhotos)} />}
        </section>

        {/* Progress, top to bottom */}
        <section className="apex-card px-5 py-4" aria-label="Progress">
          <h2 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Progress</h2>
          <ol>
            {data.stages.map((stage, index) => {
              const last = index === data.stages.length - 1;
              const nextReached = !last && data.stages[index + 1].state !== 'todo';
              return (
                <li key={stage.key} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                      stage.state === 'done' ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : stage.state === 'rejected' ? 'border-[var(--danger-text)] bg-[var(--danger-text)] text-white'
                        : stage.state === 'current' ? 'border-[var(--accent)] bg-[var(--surface-card)]'
                        : 'border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
                      {stage.state === 'done' && <Check size={12} />}
                      {stage.state === 'rejected' && <X size={12} />}
                    </span>
                    {!last && <span className={`my-1 w-0.5 flex-1 ${nextReached ? 'bg-[var(--accent)]' : 'bg-[var(--border-primary)]'}`} />}
                  </div>
                  <div className={`min-w-0 ${last ? '' : 'pb-4'}`}>
                    <p className={`text-sm leading-6 ${stage.state === 'todo' ? 'text-[var(--text-tertiary)]' : stage.state === 'rejected' ? 'font-medium text-[var(--danger-text)]' : stage.state === 'current' ? 'font-medium text-[var(--accent-text)]' : 'text-[var(--text-primary)]'}`}>{stage.label}</p>
                    {(stage.at || stage.hint) && <p className="text-xs text-[var(--text-tertiary)]">{stage.at ? [stage.by, when(stage.at)].filter(Boolean).join(' · ') : stage.hint}</p>}
                    {stage.note && <p className="text-xs text-[var(--text-secondary)]">{stage.note}</p>}
                    <span className="sr-only">{stage.state === 'done' ? 'done' : stage.state === 'current' ? 'current step' : stage.state === 'rejected' ? 'rejected' : 'not yet'}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {dialog && <DecisionDialog mode={dialog} ticketCode={ticket.ticketId} data={data} onClose={() => setDialog(null)} onDone={async () => { setDialog(null); await refresh(); }} />}
      {preset && <SendAssetFormDialog preset={preset} onClose={() => setPreset(null)} onSent={async () => { setPreset(null); await refresh(); }} />}
      {rejectExtra !== null && <RejectExtraDialog data={data} index={rejectExtra} onClose={() => setRejectExtra(null)} onDone={async () => { setRejectExtra(null); await refresh(); }} />}
    </div>
  );

}

/** Reject one extra asset the employee asked for later: a reason from the list (Other needs a note). */
function RejectExtraDialog({ data, index, onClose, onDone }: { data: AssetTicket; index: number; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const item = data.items[index];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = useMutation({
    mutationFn: () => r(api.post(`/asset-tickets/${data.id}/extra-decision`, { index, give: false, reason, note: note.trim() || undefined })),
    onSuccess: () => { toast.success('Rejected'); onDone(); },
    onError: (failure: any) => setError(failure?.response?.data?.message ?? 'Could not save the decision'),
  });
  const submit = () => {
    if (!reason) return setError('Choose a reason.');
    if (reason === 'OTHER' && !note.trim()) return setError('Add a note for "Other".');
    setError('');
    save.mutate();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="reject-extra-title" className="apex-modal w-full max-w-[440px] rounded-panel">
        <div className="border-b border-[var(--border-subtle)] px-6 py-4">
          <h2 id="reject-extra-title" className="text-base font-semibold text-[var(--text-primary)]">Reject {titleCase(item?.assetType ?? '')}{(item?.quantity ?? 1) > 1 ? ` ×${item?.quantity}` : ''}</h2>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{data.requester.name} will see the reason.</p>
        </div>
        <div className="space-y-4 px-6 py-5">
          <label className="grid gap-1.5">
            <span className="apex-label">Reason</span>
            <select value={reason} onChange={(event) => setReason(event.target.value)} className="apex-input">
              <option value="">Select…</option>
              {Object.entries(data.reasons).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className="apex-label">Note{reason === 'OTHER' ? '' : ' (optional)'}</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={500} className="apex-input resize-none" />
          </label>
          {error && <p role="alert" className="text-sm text-[var(--danger-text)]">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-6 py-4">
          <button type="button" onClick={onClose} className={`${BLUE_OUTLINE} rounded-control`}>Cancel</button>
          <button type="button" disabled={save.isPending} onClick={submit} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{save.isPending ? 'Saving…' : 'Reject'}</button>
        </div>
      </div>
    </div>
  );
}

/** Reject or Partially approve: a reason from the list (Other needs a note); partial also ticks the items given. */
function DecisionDialog({ mode, ticketCode, data, onClose, onDone }: { mode: 'PARTIAL' | 'REJECTED'; ticketCode: string; data: AssetTicket; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [given, setGiven] = useState<boolean[]>(() => data.items.map(() => false));
  const [error, setError] = useState('');
  const partial = mode === 'PARTIAL';

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = useMutation({
    mutationFn: () => r(api.post(`/asset-tickets/${data.id}/decide`, { decision: mode, reason, note: note.trim() || undefined, given: partial ? given : undefined })),
    onSuccess: () => { toast.success(partial ? 'Partly approved' : 'Rejected'); onDone(); },
    onError: (failure: any) => setError(failure?.response?.data?.message ?? failure?.message ?? 'Could not save the decision'),
  });
  const submit = () => {
    if (partial && !given.some(Boolean)) return setError('Tick the items you are giving.');
    if (partial && given.every(Boolean)) return setError('Everything is ticked. Use Approve instead.');
    if (!reason) return setError('Choose a reason.');
    if (reason === 'OTHER' && !note.trim()) return setError('Add a note for "Other".');
    setError('');
    save.mutate();
  };
  const label = (item: Item) => data.kind === 'NEW'
    ? `${titleCase(item.assetType)}${(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ''}`
    : [item.assetCode, titleCase(item.assetType)].filter(Boolean).join(' · ');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="asset-decision-title" className="apex-modal w-full max-w-[440px] rounded-panel">
        <div className="border-b border-[var(--border-subtle)] px-6 py-4">
          <h2 id="asset-decision-title" className="text-base font-semibold text-[var(--text-primary)]">{partial ? 'Partially approve' : 'Reject'} {ticketCode}</h2>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{data.requester.name} will see the reason.</p>
        </div>
        <div className="space-y-4 px-6 py-5">
          {partial && (
            <fieldset>
              <legend className="apex-label mb-2">Items you are giving</legend>
              <div className="space-y-1.5">
                {data.items.map((item, index) => (
                  <label key={index} className="flex cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]">
                    <input type="checkbox" checked={given[index]} onChange={() => setGiven((current) => current.map((value, i) => (i === index ? !value : value)))} className="h-4 w-4 shrink-0" />
                    {label(item)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="grid gap-1.5">
            <span className="apex-label">{partial ? 'Reason for the rest' : 'Reason'}</span>
            <select value={reason} onChange={(event) => setReason(event.target.value)} className="apex-input">
              <option value="">Select…</option>
              {Object.entries(data.reasons).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className="apex-label">Note{reason === 'OTHER' ? '' : ' (optional)'}</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={1000} className="apex-input resize-none" />
          </label>
          {error && <p role="alert" className="text-sm text-[var(--danger-text)]">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-6 py-4">
          <button type="button" onClick={onClose} className={`${BLUE_OUTLINE} rounded-control`}>Cancel</button>
          <button type="button" disabled={save.isPending} onClick={submit} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">
            {save.isPending ? 'Saving…' : partial ? 'Approve ticked items' : 'Reject'}
          </button>
        </div>
      </div>
    </div>
  );
}
