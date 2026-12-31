'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { Select, TicketTag } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { Check, Send, X } from 'lucide-react';
import { openNewAssetForms, type SendFormPreset } from '../../assets/new-asset-forms';
import { OpenAssetForm } from '../../assets/waiting-form-dialog';
import type { IssueNeed } from './issue-picker';
import { FreeAssetsButton, freePillClass } from './free-assets-popover';
import { BOX, BOX_TITLE, BTN, BTN_SM, DANGER, FIELD_LABEL, OUTLINE, Popup, PRIMARY } from './asset-ui';
import { AssetTicketPhotos } from './asset-ticket-photos';
import { ReportDamageDialog } from './report-damage-dialog';
import { ChangeAssetDialog } from './change-asset-dialog';
import { DAMAGED } from '../../../../../components/hr-management/assets/assets-api';

type Item = {
  assetType: string | null; quantity?: number; note?: string | null; assetId?: string; assetCode?: string; brandModel?: string | null; condition?: string; problem?: string; given?: boolean;
  /** Asked for later from the asset form; HR decides it on its own. */
  extra?: boolean; decisionNote?: string | null; /** Approved, then closed without it. */ closedAt?: string;
  /** The employee picked this asset instead of another (once per ticket). */
  changedFrom?: { assetCode: string | null; assetType: string | null };
  /** Replacement, none spare: what the employee chose for the old item, and where that stands. */
  old?: 'KEPT' | 'GIVEN_BACK' | 'RETURN_DUE' | 'SETTLED';
};
/** `by` / `note`: the manager stage only. */
type Stage = { key: string; label: string; state: 'done' | 'current' | 'todo' | 'rejected'; at: string | null; hint?: string; by?: string | null; note?: string | null };
/** Manager step (Block 7 item 8): New item, Replacement and Give to a colleague; null for HR-only kinds and older requests. */
export type ManagerStep = { name: string | null; decision: 'APPROVED' | 'REJECTED' | null; decidedAt: string | null; note: string | null; skipped: boolean };
export type AssetTicket = {
  id: string; kind: 'NEW' | 'RETURN' | 'REPLACE' | 'TRANSFER' | 'LOST' | 'REPAIR' | 'SUPPLY'; kindLabel: string;
  /** Give to a colleague: who gets it. Lost or stolen: when and where it was last seen. */
  transferTo?: { id: string; name: string } | null; lostOn?: string | null; lostPlace?: string | null;
  /** New item / Replacement: the day the employee needs it by; null when not given. */
  neededBy?: string | null;
  status: string; createdAt: string; items: Item[];
  returnReason: string | null; lastWorkingDay: string | null; handlerName: string | null;
  requester: { id: string | null; name: string; department: string | null };
  decision: 'ACCEPTED' | 'PARTIAL' | 'REJECTED' | null; decisionNote: string | null; decidedByName: string | null; decidedAt: string | null;
  stages: Stage[]; completed: boolean;
  /** HR, Admin and Super Admin get every form; the employee only the forms sent to them. */
  forms: Array<{ id: string; formCode: string; purpose: 'ASSIGN' | 'HANDOVER'; status: string; isRecipient?: boolean; recipientName?: string }>;
  /** Give to a colleague, for HR: the forms still to send ([] when both are out); null otherwise. */
  transferForms?: Array<'ASSIGN' | 'HANDOVER'> | null;
  reasons: Record<string, string>;
  /** Its asset is on an earlier open ticket: nothing moves until that one is finished or cancelled. The link is for HR. */
  hold?: { text: string; ticketCode: string | null; ticketId: string | null } | null;
  /** HR: what is wrong with the assets on the ticket, with the other ticket when there is one. */
  problems?: Array<{ text: string; ticketCode: string | null; ticketId: string | null }>;
  /** HR may cancel the whole request, or (part of it finished) only what is left. */
  hrCancel?: 'ALL' | 'REST' | null;
  /** HR: item types the last form went out without (none spare). */
  leftToGive?: string[];
  /** Office supplies after approval: HR marks ready and handed over; the requester confirms they have it. */
  canReady?: boolean; canHandOver?: boolean; canCollect?: boolean; canNotReceived?: boolean;
  /** Office supplies the requester has received: a photo and a note on what is damaged. */
  canReportDamage?: boolean;
  /** The requester may pick another asset: once per ticket, until HR sends the forms. */
  canChangeAsset?: boolean;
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
/**
 * What New asset forms opens with for this ticket: the types still to issue, and the exact
 * assets the employee asked to return, repair or swap (owner, 28 Dec 2026), so HR only checks them.
 */
export function formPresetFor(data: AssetTicket, purposes: Array<'ASSIGN' | 'HANDOVER'>): SendFormPreset {
  const count = data.decision === 'PARTIAL' ? data.items.filter((item) => item.given).length : data.items.length;
  return {
    recipientId: data.requester.id!, recipientName: data.requester.name, purposes,
    scope: count > 1 || data.items.some((item) => (item.quantity ?? 1) > 1) ? 'MULTIPLE' : 'SINGLE',
    assetRequestId: data.id,
    ...(purposes.includes('ASSIGN') && { needs: (data.needs ?? []).filter((need) => need.remaining > 0).map((need) => ({ key: need.key, count: need.remaining, ...(need.custom && { custom: need.label }) })) }),
    ...(purposes.includes('HANDOVER') && { returns: data.items.filter((item) => item.assetId && item.given !== false && !(item.old && item.old !== 'RETURN_DUE')).map((item) => ({ id: item.assetId!, code: item.assetCode ?? 'An asset' })) }),
  };
}

/** What HR said no to, in words: "Rejected: Not in stock" (a request-level reason shows with the decision). */
export const refusal = (item: Pick<Item, 'given' | 'decisionNote' | 'closedAt'>) => item.given !== false ? null
  : `${item.closedAt ? 'Not given' : 'Rejected'}${item.decisionNote ? `: ${item.decisionNote}` : ''}`;
/** Replacement with none spare: where the old item is. */
export const oldItemLine = (item: Pick<Item, 'given' | 'old'>) => item.given === false ? null
  : item.old === 'KEPT' ? 'Employee is using the old one for now' : item.old === 'GIVEN_BACK' ? 'Old one returned, new one still to give' : item.old === 'RETURN_DUE' ? 'Old one to come back' : null;
const undecided = (item: Item) => item.given === undefined || item.given === null;

/**
 * "3 free" beside a requested item, red when there aren't enough. HR only.
 * A button that lists the free assets once the free-assets list can serve that type
 * (approved, not complete, type still on the ticket's issue list); plain pill otherwise.
 */
function FreeCount({ data, type, needed }: { data: AssetTicket; type: string | null | undefined; needed: number }) {
  const stock = data.stock;
  if (!stock?.length || !type) return null;
  const key = type.trim().toUpperCase();
  const line = stock.find((entry) => entry.key === key);
  const free = line?.available ?? 0;
  const title = line ? `${free} free of ${line.total} ${line.label}` : 'None in the registry';
  const short = free < needed;
  const canList = data.canSendForms && data.kind !== 'RETURN' && (data.needs ?? []).some((need) => need.key === key);
  if (canList) return <FreeAssetsButton requestId={data.id} typeKey={key} label={titleCase(type)} free={free} short={short} title={title} />;
  return <span title={title} className={freePillClass(short)}>{free} free</span>;
}

const REASON: Record<string, string> = { LEAVING: 'Leaving the company', VENDOR: 'Vendor wants it back', NOT_NEEDED: 'Not needed any more' };
const DECISION_LABEL: Record<string, string> = { ACCEPTED: 'Approved', PARTIAL: 'Partly approved', REJECTED: 'Rejected' };
const FORM_LABEL = { ASSIGN: 'Issuance form', HANDOVER: 'Handover form' } as const;
const ITEMS_TITLE = { NEW: 'Assets requested', RETURN: 'Assets to return', REPLACE: 'Assets to replace', TRANSFER: 'Asset to give', LOST: 'Asset lost or stolen', REPAIR: 'Assets to repair', SUPPLY: 'Items requested' } as const;
/** The heading over the items; a kind this page doesn't know yet still gets one. */
export const itemsTitle = (kind: string) => (ITEMS_TITLE as Record<string, string>)[kind] ?? 'Assets';
export const when = (value: string | null, withTime = true) => value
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
const ticketAge = (value: string) => {
  const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000));
  return days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`;
};
/** Blue outline, for secondary buttons (Cancel). Main actions use the blue filled button. */
export const BLUE_OUTLINE = `${BTN} ${OUTLINE}`;
/** "LAPTOP" -> "Laptop"; mixed case ("HDMI cable", typed by the employee) stays as written. */
const titleCase = (value: string | null) => value ? value.charAt(0).toUpperCase() + (value === value.toUpperCase() ? value.slice(1).toLowerCase() : value.slice(1)) : '';
/** One line on the manager step: who decided, when and the note; or who it waits for; or that there was none. */
export function managerSummary(m: ManagerStep | null | undefined): string | null {
  if (!m) return null;
  if (m.skipped) return 'No manager, sent to HR';
  const who = m.name?.trim() || 'Not recorded';
  if (!m.decision) return `Waiting for the manager (${who})`;
  return [m.decision === 'APPROVED' ? 'Manager approved' : 'Not approved by the manager', who, m.decidedAt ? when(m.decidedAt) : null, m.note].filter(Boolean).join(' · ');
}
const formStatus = (status: string) => status === 'SENT' ? 'Waiting for employee' : status === 'PRINTED' ? 'Printed · waiting for signatures' : status === 'SIGNED_COPY_RECEIVED' ? 'Signed copy uploaded' : status === 'SUBMITTED' ? 'Submitted' : status === 'COMPLETED' ? 'Completed' : titleCase(status);
/** A handover form the employee has filled in: HR's next step is to check the assets in. */
const toCheckIn = (form: { purpose: string; status: string }) => form.purpose === 'HANDOVER' && ['SUBMITTED', 'SIGNED_COPY_RECEIVED'].includes(form.status);
/** Give to a colleague: the colleague said something is wrong with the item, so HR decides. */
const toDecide = (data: AssetTicket, form: { purpose: string; status: string }) => data.kind === 'TRANSFER' && form.purpose === 'ASSIGN' && form.status === 'SUBMITTED';
const stageState = (stage: Stage) => stage.state === 'done' ? 'done' : stage.state === 'current' ? 'current step' : stage.state === 'rejected' ? 'rejected' : 'not yet';
const stageLabelClass = (stage: Stage) => stage.state === 'todo' ? 'text-[var(--text-secondary)]'
  : stage.state === 'rejected' ? 'text-[var(--danger-text)]'
  : stage.state === 'current' ? 'text-[var(--accent-text)]'
  : 'text-[var(--text-primary)]';

/** Stage circle: done = blue filled + check, current = blue ring, rejected = red + ×, future = grey ring. */
function StageDot({ stage }: { stage: Stage }) {
  return (
    <span aria-hidden="true" className={`relative z-[1] flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
      stage.state === 'done' ? 'bg-[var(--accent)] text-white'
        : stage.state === 'rejected' ? 'bg-[var(--danger-text)] text-white'
        : stage.state === 'current' ? 'border-2 border-[var(--accent)] bg-[var(--surface-card)]'
        : 'border-[1.5px] border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
      {stage.state === 'done' && <Check size={14} strokeWidth={2.2} />}
      {stage.state === 'rejected' && <X size={14} strokeWidth={2.2} />}
    </span>
  );
}

/** Progress: a horizontal stepper; on phones the same steps run top to bottom so no label is cut. */
function Progress({ stages }: { stages: Stage[] }) {
  return (
    <>
      <ol className="mt-4 hidden sm:grid" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
        {stages.map((stage, index) => {
          const last = index === stages.length - 1;
          const nextReached = !last && stages[index + 1].state !== 'todo';
          return (
            <li key={stage.key} className="relative flex min-w-0 flex-col items-center gap-1.5 px-1 text-center">
              {!last && <span aria-hidden="true" className={`absolute top-[11px] h-0.5 ${nextReached ? 'bg-[var(--accent)]' : 'bg-[var(--border-primary)]'}`} style={{ left: 'calc(50% + 16px)', right: 'calc(-50% + 16px)' }} />}
              <StageDot stage={stage} />
              <span className={`text-[14px] font-semibold leading-5 [overflow-wrap:anywhere] ${stageLabelClass(stage)}`}>{stage.label}</span>
              {(stage.at || stage.hint) && <span className="text-[12px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{stage.at ? [stage.by, when(stage.at)].filter(Boolean).join(' · ') : stage.hint}</span>}
              {stage.note && <span className="text-[12px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{stage.note}</span>}
              <span className="sr-only">{stageState(stage)}</span>
            </li>
          );
        })}
      </ol>
      <ol className="mt-4 sm:hidden">
        {stages.map((stage, index) => {
          const last = index === stages.length - 1;
          const nextReached = !last && stages[index + 1].state !== 'todo';
          return (
            <li key={stage.key} className="flex gap-3">
              <div className="flex flex-col items-center">
                <StageDot stage={stage} />
                {!last && <span aria-hidden="true" className={`my-1 w-0.5 flex-1 ${nextReached ? 'bg-[var(--accent)]' : 'bg-[var(--border-primary)]'}`} />}
              </div>
              <div className={`min-w-0 ${last ? '' : 'pb-4'}`}>
                <p className={`text-[14px] font-semibold leading-6 [overflow-wrap:anywhere] ${stageLabelClass(stage)}`}>{stage.label}</p>
                {(stage.at || stage.hint) && <p className="text-[12px] leading-4 text-[var(--text-secondary)]">{stage.at ? [stage.by, when(stage.at)].filter(Boolean).join(' · ') : stage.hint}</p>}
                {stage.note && <p className="text-[12px] leading-4 text-[var(--text-secondary)]">{stage.note}</p>}
                <span className="sr-only">{stageState(stage)}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * The asset ticket body under the title row: the asked-for assets with HR's decision and the
 * forms, the progress (worked out by the server from what actually happened), the activity
 * the page passes in, and on the right the details and anything the employee asked for later.
 */
export function AssetTicketView({ ticket, data, activity }: { ticket: any; data: AssetTicket; activity: ReactNode }) {
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<null | 'PARTIAL' | 'REJECTED'>(null);
  const router = useRouter();
  const [damage, setDamage] = useState(false);
  const [changing, setChanging] = useState(false);
  const [rejectExtra, setRejectExtra] = useState<number | null>(null);
  const [closing, setClosing] = useState(false);
  const [ending, setEnding] = useState(false);
  const hold = data.hold ?? null;
  const endLabel = data.hrCancel === 'REST' ? 'Cancel the rest' : 'Cancel request';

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

  const handover = useMutation({
    mutationFn: (step: 'ready' | 'handed-over' | 'collected' | 'not-received') => r(api.post(`/asset-tickets/${data.id}/${step}`, {})),
    onSuccess: async (_out, step) => { toast.success(step === 'ready' ? 'Ready to collect. The employee has been told.' : step === 'collected' ? 'Marked as received' : step === 'not-received' ? 'HR has been told' : 'Handed over. The employee has been asked to confirm.'); await refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not save that'),
  });
  // Someone who is both HR and the requester gets one button, not two for the same step.
  const nextStep = data.kind !== 'SUPPLY' ? null : data.canReady ? (['ready', 'Ready to collect'] as const) : data.canCollect ? (['collected', 'I have received it'] as const) : data.canHandOver ? (['handed-over', 'Handed over'] as const) : null;

  const sendTransfer = useMutation({
    mutationFn: () => r<{ sent: Array<{ recipientName: string }> }>(api.post('/asset-forms/transfer', { assetRequestId: data.id })),
    onSuccess: async ({ sent }) => { toast.success(`Sent to ${sent.map((form) => form.recipientName).join(' and ')}`); await refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not send the forms'),
  });
  const transferForms = data.transferForms ?? null;
  const managesForms = data.canSendForms || Boolean(transferForms);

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
  // HR assigns the assets on the New asset forms page (owner, 19 Dec 2026): the person and what is left to issue come ticked.
  const picking = data.canSendForms && Boolean(data.requester.id) && (data.needs ?? []).some((need) => need.remaining > 0);
  const left = data.leftToGive ?? [];
  const closeLabel = `Close without ${left.length === 1 ? titleCase(left[0]) : 'these'}`;
  const sendPurposes = data.formPurposes.filter((purpose) => !(purpose === 'ASSIGN' && (data.needs?.length ?? 0) > 0));
  const openForm = (purpose: 'ASSIGN' | 'HANDOVER') => openNewAssetForms(router, { backLabel: 'ticket', preset: formPresetFor(data, [purpose]) });

  const extrasCount = data.items.filter((item) => item.extra).length;
  const baseCount = data.items.length - extrasCount;
  const details: Array<[string, string]> = [
    ['Employee', data.requester.name],
    ['Department', data.requester.department ?? '—'],
    ['Date', dayOnly(data.createdAt)],
    ['Time', timeOnly(data.createdAt)],
    ['Sent to', data.handlerName ? `${data.handlerName} (HR)` : 'HR'],
    ['Request', data.returnReason ? `${data.kindLabel} · ${REASON[data.returnReason] ?? data.returnReason}` : data.kindLabel],
    ['Ticket age', ticketAge(data.createdAt)],
    ['Items', extrasCount ? `${baseCount} + ${extrasCount} extra` : String(baseCount)],
    ...(data.lastWorkingDay ? [['Last working day', when(data.lastWorkingDay, false)] as [string, string]] : []),
    ...(data.neededBy ? [['Needed by', when(data.neededBy, false)] as [string, string]] : []),
  ];

  const showOutcome = !data.canDecide || data.forms.length > 0 || managesForms || picking;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
      {damage && <ReportDamageDialog requestId={data.id} onClose={() => setDamage(false)} onDone={() => { setDamage(false); void refresh(); void qc.invalidateQueries({ queryKey: ['asset-ticket-photos', data.id] }); }} />}
      {changing && <ChangeAssetDialog requestId={data.id} kind={data.kind} items={data.items} approved={Boolean(data.decision)} onClose={() => setChanging(false)} onDone={() => { setChanging(false); void refresh(); }} />}
      {/* Left: what was asked, HR's decision, the forms and the progress; then activity */}
      <div className="grid min-w-0 gap-4">
        <section className={BOX}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2 className={BOX_TITLE}>{itemsTitle(data.kind)}</h2>
            <div className="flex flex-wrap items-center gap-2">
              {data.hrCancel && <button type="button" onClick={() => setEnding(true)} className={`${BTN_SM} ${OUTLINE}`}>{endLabel}</button>}
              {data.canDecide && (
                <>
                  <button type="button" onClick={() => setDialog('REJECTED')} className={`${BTN_SM} ${DANGER}`}>Reject</button>
                  {data.items.length > 1 && <button type="button" onClick={() => setDialog('PARTIAL')} disabled={Boolean(hold)} title={hold?.text} className={`${BTN_SM} ${OUTLINE}`}>Partially approve</button>}
                  <button type="button" disabled={approve.isPending || Boolean(hold)} title={hold?.text} onClick={() => approve.mutate()} className={`${BTN_SM} ${PRIMARY}`}>{approve.isPending ? 'Approving…' : 'Approve'}</button>
                </>
              )}
              {data.canChangeAsset && <button type="button" onClick={() => setChanging(true)} className={`${BTN_SM} ${OUTLINE}`}>Change asset</button>}
              {data.canReportDamage && <button type="button" onClick={() => setDamage(true)} className={`${BTN_SM} ${OUTLINE}`}>Report damage</button>}
              {data.canNotReceived && <button type="button" disabled={handover.isPending} onClick={() => handover.mutate('not-received')} className={`${BTN_SM} ${OUTLINE}`}>Not received</button>}
              {nextStep && <button type="button" disabled={handover.isPending} onClick={() => handover.mutate(nextStep[0])} className={`${BTN_SM} ${PRIMARY}`}>{handover.isPending ? 'Saving…' : nextStep[1]}</button>}
            </div>
          </div>

          {(hold || (data.problems ?? []).length > 0) && (
            <div className="mt-4 space-y-1 rounded-[14px] border border-[var(--danger-text)] px-4 py-3 text-[14px] text-[var(--text-primary)]">
              {hold && <p className="m-0 [overflow-wrap:anywhere]" role="status"><span className="font-semibold text-[var(--danger-text)]">On hold.</span> {hold.text} {hold.ticketId && <OtherTicket to={hold} />}</p>}
              {(data.problems ?? []).map((problem, index) => (
                <p key={index} className="m-0 [overflow-wrap:anywhere]">{problem.text}{problem.ticketId ? <> · <OtherTicket to={problem} /></> : null}</p>
              ))}
            </div>
          )}

          <div className="mt-6">
            {data.kind === 'NEW' || data.kind === 'SUPPLY' ? (
              <div className="flex flex-wrap gap-2">
                {data.items.map((item, index) => (
                  <span key={index} title={[item.extra ? 'Asked for later' : null, item.note].filter(Boolean).join(' · ') || undefined}
                    className={`inline-flex min-h-9 max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border bg-[var(--surface-card)] py-1 pl-3 pr-1.5 text-[12px] font-semibold ${item.given === false ? 'border-[var(--danger-text)] text-[var(--text-primary)]' : item.extra && undecided(item) ? 'border-dashed border-[var(--accent)] text-[var(--text-primary)]' : 'border-[var(--border-primary)] text-[var(--text-primary)]'}`}>
                    <span className="[overflow-wrap:anywhere]">{titleCase(item.assetType)}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ''}</span>
                    {item.extra && <span className="font-normal text-[var(--text-secondary)]">· added later</span>}
                    {refusal(item) && <span className="mr-1.5 text-[var(--danger-text)] [overflow-wrap:anywhere]">{refusal(item)}</span>}
                    {data.kind === 'NEW' && !data.completed && item.given !== false && <FreeCount data={data} type={item.assetType} needed={item.quantity ?? 1} />}
                    {item.given === true && (data.decision === 'PARTIAL' || item.extra) && <Check size={16} strokeWidth={1.8} className="mr-1 text-[var(--accent)]" aria-label="approved" />}
                  </span>
                ))}
              </div>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.items.map((item, index) => (
                  <li key={index} className={`min-w-0 rounded-[14px] border border-[var(--border-primary)] px-3 py-2.5 text-[14px]`}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="[overflow-wrap:anywhere]">
                        <span className="font-semibold text-[var(--text-primary)]">{item.assetCode}</span>
                        <span className="text-[var(--text-secondary)]">{[titleCase(item.assetType), item.brandModel].filter(Boolean).map((part) => ` · ${part}`).join('')}</span>
                      </span>
                      {data.kind === 'REPLACE' && !data.completed && item.given !== false && <FreeCount data={data} type={item.assetType} needed={1} />}
                    </div>
                    <span className="mt-0.5 block text-[12px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                      {itemDetail(data, item)}
                    </span>
                    {item.changedFrom && <span className="mt-0.5 block text-[12px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">Changed from {[item.changedFrom.assetCode, titleCase(item.changedFrom.assetType)].filter(Boolean).join(' · ')}</span>}
                    {!data.completed && oldItemLine(item) && <span className="mt-0.5 block text-[12px] font-semibold leading-4 text-[var(--text-primary)]">{oldItemLine(item)}</span>}
                    {refusal(item) && <span className="mt-0.5 block text-[12px] font-semibold leading-4 text-[var(--danger-text)] [overflow-wrap:anywhere]">{refusal(item)}</span>}
                  </li>
                ))}
              </ul>
            )}
            {ticket.description && <p className="mt-4 whitespace-pre-wrap break-words text-[14px] text-[var(--text-primary)]">{ticket.description}</p>}
          </div>

          {(data.canManagerDecide || managerLine) && (
            <div className="mt-5">
              {data.canManagerDecide ? (
                <div className="space-y-2">
                  <span className="text-[14px] font-semibold text-[var(--text-primary)]">Your decision as {data.requester.name}&apos;s manager (HR decides after you approve)</span>
                  <textarea aria-label="Note for the employee and HR" value={managerNote} onChange={(event) => setManagerNote(event.target.value)} rows={2} maxLength={1000} placeholder="Note (optional)" className="apex-input w-full resize-none rounded-[12px] text-[14px]" />
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" disabled={managerDecide.isPending} onClick={() => managerDecide.mutate('REJECTED')} className={`${BTN_SM} ${DANGER}`}>Not approve</button>
                    <button type="button" disabled={managerDecide.isPending} onClick={() => managerDecide.mutate('APPROVED')} className={`${BTN_SM} ${PRIMARY}`}>Approve</button>
                  </div>
                </div>
              ) : (
                <p className="text-[14px] text-[var(--text-secondary)]">{managerLine}</p>
              )}
            </div>
          )}

          {showOutcome && (
            <div className="mt-5">
              {data.canDecide ? null : data.decision ? (
                <div className="text-[14px]">
                  <span className={`font-semibold ${data.decision === 'REJECTED' ? 'text-[var(--danger-text)]' : 'text-[var(--text-primary)]'}`}>{DECISION_LABEL[data.decision]}</span>
                  <span className="text-[var(--text-secondary)]"> · {data.decidedByName} · {when(data.decidedAt)}</span>
                  {data.decisionNote && <p className="mt-1 break-words text-[var(--text-primary)]">{data.decisionNote}</p>}
                </div>
              ) : data.manager && !data.manager.skipped && data.manager.decision !== 'APPROVED' ? null : (
                <p className="text-[14px] text-[var(--text-secondary)]">Waiting for HR{data.handlerName ? ` (${data.handlerName})` : ''}</p>
              )}

              {(data.forms.length > 0 || managesForms) && (
                <div className="mt-3 space-y-2">
                  {data.forms.map((form) => (
                    <OpenAssetForm key={form.id} form={form} manage={managesForms} className={`flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[14px] border px-3 py-2.5 text-left text-[14px] hover:bg-[var(--bg-tertiary)] ${managesForms && (toCheckIn(form) || toDecide(data, form)) ? 'apex-next-step border-[var(--accent)]' : 'border-[var(--border-primary)]'}`}>
                      <span className="min-w-0 text-[var(--text-primary)]">{FORM_LABEL[form.purpose]}{data.kind === 'TRANSFER' && form.recipientName ? ` · ${form.recipientName}` : ''} <span className="tabular-nums text-[var(--text-secondary)]">{form.formCode}</span></span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-[14px] font-semibold leading-5 text-[var(--text-primary)]">{formStatus(form.status)}</span>
                        {managesForms && toCheckIn(form) && <span className={`${BTN_SM} ${PRIMARY}`}>{data.kind === 'TRANSFER' ? 'Check signed copy' : 'Check in assets'}</span>}
                        {managesForms && toDecide(data, form) && <span className={`${BTN_SM} ${PRIMARY}`}>Check the problem</span>}
                        {/* The employee fills an open form here, and can look back at it once it is done. */}
                        {!managesForms && <span className={`${BTN_SM} ${form.isRecipient && form.status === 'SENT' ? PRIMARY : OUTLINE}`}>{form.isRecipient && form.status === 'SENT' ? 'Fill in form' : 'View form'}</span>}
                      </span>
                    </OpenAssetForm>
                  ))}
                  {transferForms && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {transferForms.length > 0 && (
                        <button type="button" disabled={sendTransfer.isPending || Boolean(hold)} title={hold?.text} onClick={() => sendTransfer.mutate()} className={`${BTN_SM} ${PRIMARY}`}>
                          <Send size={16} strokeWidth={1.8} /> {sendTransfer.isPending ? 'Sending…' : transferForms.length > 1 ? 'Send both forms' : `Send ${FORM_LABEL[transferForms[0]].toLowerCase()}`}
                        </button>
                      )}
                      <button type="button" onClick={() => setClosing(true)} className={`${BTN_SM} ${OUTLINE}`}>Close without giving it</button>
                    </div>
                  )}
                  {data.canSendForms && data.requester.id && sendPurposes.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {sendPurposes.map((purpose) => (
                        <button key={purpose} type="button" disabled={Boolean(hold)} title={hold?.text} onClick={() => openForm(purpose)} className={`${BTN_SM} ${purpose === 'HANDOVER' && data.forms.some(toCheckIn) ? OUTLINE : PRIMARY}`}>
                          <Send size={16} strokeWidth={1.8} /> Send {FORM_LABEL[purpose].toLowerCase()}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {picking && (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-primary)] px-4 py-3">
                  <span className="min-w-0 text-[14px] text-[var(--text-primary)]">
                    To issue: {(data.needs ?? []).filter((need) => need.remaining > 0).map((need) => `${need.remaining} ${titleCase(need.label)}`).join(', ')}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    {left.length > 0 && <button type="button" onClick={() => setClosing(true)} className={`${BTN_SM} ${OUTLINE}`}>{closeLabel}</button>}
                    <button type="button" disabled={Boolean(hold)} title={hold?.text} onClick={() => openForm('ASSIGN')} className={`${BTN_SM} ${PRIMARY}`}>
                      <Send size={16} strokeWidth={1.8} /> Assign assets
                    </button>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Office supplies: photos only for something damaged. */}
          {data.canSeePhotos && <AssetTicketPhotos requestId={data.id} hideEmpty={data.kind === 'SUPPLY'} canAdd={Boolean(data.canAddPhotos) && (data.kind !== 'SUPPLY' || String(ticket.description ?? '').startsWith(DAMAGED))} />}
          <div className="my-5 border-t border-[var(--border-primary)]" />
          <section aria-label="Progress">
            <h2 className={BOX_TITLE}>Progress</h2>
            <Progress stages={data.stages} />
          </section>
        </section>
      </div>

      {/* Right: details, what the employee asked for later, then Activity (owner, 2026-11-25:
          the assets box can be long, so Activity sits here instead of far down the left). */}
      <div className="grid min-w-0 gap-4">
        <section className={BOX}>
          <h2 className={BOX_TITLE}>Details</h2>
          <dl className="mt-4 grid grid-cols-2 overflow-hidden rounded-[14px] border border-[var(--border-primary)]">
            {details.map(([label, value], index) => {
              const lastOdd = index === details.length - 1 && details.length % 2 === 1;
              return (
                <div key={label} className={`min-w-0 px-3 py-2.5 ${index % 2 === 1 ? 'border-l border-[var(--border-primary)]' : ''} ${index >= 2 ? 'border-t border-[var(--border-primary)]' : ''} ${lastOdd ? 'col-span-2' : ''}`}>
                  <dt className="text-[12px] leading-4 text-[var(--text-secondary)]">{label}</dt>
                  <dd className="mt-0.5 text-[14px] font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{value}</dd>
                </div>
              );
            })}
          </dl>
        </section>

        {data.canSendForms && waitingExtras.length > 0 && (
          <section className={BOX} aria-label={`${data.requester.name} asked for more`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={BOX_TITLE}>Asked for more</h2>
              <TicketTag>Added later</TicketTag>
            </div>
            <div className="mt-4 space-y-2">
              {waitingExtras.map(({ item, index }) => (
                <div key={index} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[var(--border-primary)] px-3 py-2.5">
                  <div className="min-w-0 flex-1 text-[14px]">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{titleCase(item.assetType)}{(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ''}</span>
                      <FreeCount data={data} type={item.assetType} needed={item.quantity ?? 1} />
                    </span>
                    {item.note && <span className="mt-0.5 block text-[12px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{item.note}</span>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => setRejectExtra(index)} className={`${BTN_SM} ${DANGER}`}>Reject</button>
                    <button type="button" disabled={approveExtra.isPending} onClick={() => approveExtra.mutate(index)} className={`${BTN_SM} ${PRIMARY}`}>Approve</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {activity}
      </div>

      {dialog && <DecisionDialog mode={dialog} ticketCode={ticket.ticketId} data={data} onClose={() => setDialog(null)} onDone={async () => { setDialog(null); await refresh(); }} />}
      {rejectExtra !== null && <ReasonDialog data={data} path="extra-decision" body={{ index: rejectExtra, give: false }} action="Reject" done="Rejected"
        title={`Reject ${titleCase(data.items[rejectExtra]?.assetType ?? '')}${(data.items[rejectExtra]?.quantity ?? 1) > 1 ? ` ×${data.items[rejectExtra]?.quantity}` : ''}`}
        onClose={() => setRejectExtra(null)} onDone={async () => { setRejectExtra(null); await refresh(); }} />}
      {ending && <ReasonDialog data={data} path="hr-cancel" start={(data.problems ?? []).some((problem) => problem.text.includes('is not with')) ? 'NOT_WITH_EMPLOYEE' : hold ? 'DUPLICATE' : ''} keep="Keep it" action={endLabel} done={data.hrCancel === 'REST' ? 'Closed. The employee has been told.' : 'Cancelled. The employee has been told.'}
        title={`${endLabel} ${ticket.ticketId}`} info={data.forms.some((form) => !['COMPLETED', 'CANCELLED'].includes(form.status)) ? 'Forms that are not finished are cancelled too. Nothing changes hands.' : undefined}
        onClose={() => setEnding(false)} onDone={async () => { setEnding(false); await refresh(); }} />}
      {closing && <ReasonDialog data={data} path="close-left" start={transferForms ? '' : 'NOT_IN_STOCK'} action={transferForms ? 'Close request' : 'Close without it'} done={transferForms ? 'Closed. The item stays with the employee.' : 'Closed. The employee has been told.'}
        title={transferForms ? 'Close without giving it' : left.length === 1 ? closeLabel : `Close without ${left.map(titleCase).join(', ')}`} onClose={() => setClosing(false)} onDone={async () => { setClosing(false); await refresh(); }} />}
    </div>
  );

}

export type AssetHistoryEvent = { id: string; at: string; by: string | null; text: string; note: string | null; tone?: 'good' | 'bad' };

/** The History tab of a Request to HR ticket: what happened, who did it and when, newest first. */
export function AssetTicketHistory({ events }: { events: AssetHistoryEvent[] }) {
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {events.map((event) => (
        <li key={event.id} className="flex items-start gap-2.5">
          <span aria-hidden="true" className={`mt-1.5 h-2 w-2 flex-none rounded-full ${event.tone === 'bad' ? 'bg-[var(--danger-text)]' : 'bg-[var(--accent)]'}`} />
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className={`m-0 text-[14px] font-semibold leading-5 ${event.tone === 'bad' ? 'text-[var(--danger-text)]' : 'text-[var(--text-primary)]'}`}>{event.text}</p>
            {event.note && <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]">{event.note}</p>}
            <p className="m-0 mt-0.5 text-[12px] leading-4 text-[var(--text-secondary)]">{[event.by, when(event.at)].filter(Boolean).join(' · ')}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The other ticket that has the same asset. */
function OtherTicket({ to }: { to: { ticketId: string | null; ticketCode: string | null } }) {
  return <Link href={`/tickets/${encodeURIComponent(to.ticketId!)}`} className="font-semibold text-[var(--accent-text)] underline-offset-2 hover:underline">Open {to.ticketCode}</Link>;
}

const INPUT = 'apex-input h-10 w-full rounded-[12px] text-[14px]';

/** HR says no to an item (an extra asked for later, or one left off the last form): a reason from the list (Other needs a note). */
function ReasonDialog({ data, path, body, start = '', title, info, keep = 'Cancel', action, done, onClose, onDone }: { data: AssetTicket; path: string; body?: Record<string, unknown>; /** The reason already chosen when it opens. */ start?: string; title: string; info?: string; /** The button that leaves things as they are. */ keep?: string; action: string; done: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(start);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = useMutation({
    mutationFn: () => r(api.post(`/asset-tickets/${data.id}/${path}`, { ...body, reason, note: note.trim() || undefined })),
    onSuccess: () => { toast.success(done); onDone(); },
    onError: (failure: any) => setError(failure?.response?.data?.message ?? 'Could not save the decision'),
  });
  const submit = () => {
    if (!reason) return setError('Choose a reason.');
    if (reason === 'OTHER' && !note.trim()) return setError('Add a note for "Other".');
    setError('');
    save.mutate();
  };

  return (
    <Popup titleId="reason-title" onClose={onClose} titleHint={`${data.requester.name} will see the reason.`}
      title={title}
      footer={<>
        <button type="button" onClick={onClose} className={`${BTN} ${OUTLINE}`}>{keep}</button>
        <button type="button" disabled={save.isPending} onClick={submit} className={`${BTN} ${DANGER}`}>{save.isPending ? 'Saving…' : action}</button>
      </>}>
      {info && <p className="text-[14px] text-[var(--text-primary)]">{info}</p>}
      <label className="grid gap-1.5">
        <span className={FIELD_LABEL}>Reason</span>
        <Select value={reason} onChange={(event) => setReason(event.target.value)} className="w-full" triggerClassName={INPUT}>
          <option value="">Select…</option>
          {Object.entries(data.reasons).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </Select>
      </label>
      <label className="grid gap-1.5">
        <span className={FIELD_LABEL}>Note{reason === 'OTHER' ? '' : ' (optional)'}</span>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={500} className="apex-input w-full resize-none rounded-[12px] text-[14px]" />
      </label>
      {error && <p role="alert" className="text-[14px] text-[var(--danger-text)]">{error}</p>}
    </Popup>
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
  const label = (item: Item) => data.kind === 'NEW' || data.kind === 'SUPPLY'
    ? `${titleCase(item.assetType)}${(item.quantity ?? 1) > 1 ? ` ×${item.quantity}` : ''}`
    : [item.assetCode, titleCase(item.assetType)].filter(Boolean).join(' · ');

  return (
    <Popup titleId="asset-decision-title" onClose={onClose} titleHint={`${data.requester.name} will see the reason.`}
      title={<>{partial ? 'Partially approve' : 'Reject'} {ticketCode}</>}
      footer={<>
        <button type="button" onClick={onClose} className={`${BTN} ${OUTLINE}`}>Cancel</button>
        <button type="button" disabled={save.isPending} onClick={submit} className={`${BTN} ${partial ? PRIMARY : DANGER}`}>
          {save.isPending ? 'Saving…' : partial ? 'Approve ticked items' : 'Reject'}
        </button>
      </>}>
      {partial && (
        <fieldset>
          <legend className="mb-2 text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]">Items you are giving</legend>
          <div className="space-y-2">
            {data.items.map((item, index) => (
              <label key={index} className="flex cursor-pointer items-center gap-2 text-[14px] text-[var(--text-primary)]">
                <input type="checkbox" checked={given[index]} onChange={() => setGiven((current) => current.map((value, i) => (i === index ? !value : value)))} className="h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{label(item)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="grid gap-1.5">
        <span className={FIELD_LABEL}>{partial ? 'Reason for the rest' : 'Reason'}</span>
        <Select value={reason} onChange={(event) => setReason(event.target.value)} className="w-full" triggerClassName={INPUT}>
          <option value="">Select…</option>
          {Object.entries(data.reasons).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </Select>
      </label>
      <label className="grid gap-1.5">
        <span className={FIELD_LABEL}>Note{reason === 'OTHER' ? '' : ' (optional)'}</span>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={1000} className="apex-input w-full resize-none rounded-[12px] text-[14px]" />
      </label>
      {error && <p role="alert" className="text-[14px] text-[var(--danger-text)]">{error}</p>}
    </Popup>
  );
}
