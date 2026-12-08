'use client';

import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, Clock, Play, Plus, Send, Undo2 } from 'lucide-react';
import { Pill, PeoplePopup, Select, peopleBtn, useConfirmDialog, type PillTone } from '@apex/shared-ui';
import { RemediationDialog, useRemediation } from '@apex/shared-remediation';
import { createRemediationActionRunner } from '@apex/shared-remediation/api';
import { ClearanceItem, ExitTimeline, FnfStaff, messageFor, newKey, transitionsApi } from './transitions-api';

/**
 * Exit, clearance and F&F (Workstreams B and C). `mode="staff"` is the HR /
 * Admin view inside a user's profile; `mode="self"` is the employee's own
 * "My resignation" page, which shows only their own records, approved F&F
 * amounts with safe reasons, and never notes or references.
 *
 * Look (board 9): status pills in words, app pop-ups instead of browser
 * prompt / confirm, blue / blue-outline buttons and red for Reject.
 */

const STATE_LABEL: Record<string, string> = {
  NOTICE_RUNNING: 'Serving notice',
  CLEARANCE_IN_PROGRESS: 'Clearance in progress',
  CLEARED: 'Cleared',
  WITHDRAWN: 'Withdrawn',
  COMPLETED: 'Completed',
};
/** Serving notice / Clearance in progress / Cleared yellow, Completed green, Withdrawn grey. */
const STATE_TONE: Record<string, PillTone> = { NOTICE_RUNNING: 'yellow', CLEARANCE_IN_PROGRESS: 'yellow', CLEARED: 'yellow', COMPLETED: 'green', WITHDRAWN: 'grey' };
const ITEM_LABEL: Record<string, string> = { PENDING: 'Pending', IN_PROGRESS: 'In progress', DONE: 'Done', WAIVED: 'Waived', NOT_APPLICABLE: 'Not applicable', CANCELLED: 'Cancelled' };
const FNF_LABEL: Record<string, string> = { NOT_STARTED: 'Not started', ON_HOLD_REVIEW_REQUIRED: 'On hold: review required', READY_FOR_RELEASE: 'Ready for release', RELEASED: 'Released', CANCELLED: 'Cancelled' };
const FNF_TONE: Record<string, PillTone> = { NOT_STARTED: 'grey', ON_HOLD_REVIEW_REQUIRED: 'yellow', READY_FOR_RELEASE: 'blue', RELEASED: 'green', CANCELLED: 'grey' };
const EVENT_LABEL: Record<string, string> = {
  RESIGNATION_STARTED: 'Resignation submitted', NOTICE_ADJUSTED: 'Notice period changed', NOTICE_WAIVED: 'Notice waived', RESIGNATION_WITHDRAWN: 'Resignation withdrawn',
  EMPLOYEE_SEPARATED: 'Last working day ended; access closed', EXIT_CLEARED: 'Clearance complete', EXIT_CLEARANCE_REOPENED: 'Clearance reopened', EXIT_COMPLETED: 'Exit completed',
  FNF_STATE_CHANGED: 'F&F status changed', FNF_RELEASED: 'F&F released', FNF_OVERDUE_ESCALATED: 'F&F overdue: HR and Admin notified', CLEARANCE_COMPLETED: 'Clearance item completed',
  CLEARANCE_WAIVED: 'Clearance item waived', CLEARANCE_NOT_APPLICABLE: 'Clearance item not applicable', CLEARANCE_REASSIGNED: 'Clearance item reassigned',
  FNF_ADJUSTMENT_REQUESTED: 'F&F adjustment requested', FNF_ADJUSTMENT_APPROVED: 'F&F adjustment approved', FNF_ADJUSTMENT_REJECTED: 'F&F adjustment rejected', FNF_ADJUSTMENT_CANCELLED: 'F&F adjustment cancelled',
};

const fmt = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Clearance status: Done / Waived / Not applicable green, In progress blue, owner needed yellow, Pending / Cancelled grey. */
function itemTone(item: ClearanceItem): PillTone {
  if (item.status === 'DONE' || item.status === 'WAIVED' || item.status === 'NOT_APPLICABLE') return 'green';
  if (item.ownerNeeded && item.status !== 'CANCELLED') return 'yellow';
  if (item.status === 'IN_PROGRESS') return 'blue';
  return 'grey';
}

const small = (look: keyof typeof peopleBtn) => `${peopleBtn[look]} ${peopleBtn.small}`;
const fieldLabel = 'mb-1 block text-[14px] font-semibold text-[var(--text-primary)]';
const sectionTitle = 'text-[16px] font-bold text-[var(--text-primary)]';

function useActions(onDone: () => void) {
  const remediation = useRemediation();
  const runner = useMemo(createRemediationActionRunner, []);
  const fail = (err: any) => {
    // Coded refusals open the remediation dialog over the form; the form keeps its values.
    if (remediation.openFrom(err)) return;
    toast.error(messageFor(err));
  };
  return { remediation, runner, fail, done: onDone };
}

// ── Notice adjustment / waiver ──
function NoticeDialog({ exit, onClose, onSaved }: { exit: ExitTimeline; onClose: () => void; onSaved: () => void }) {
  const a = useActions(onSaved);
  const key = useRef(newKey());
  const [mode, setMode] = useState<'CONTRACT' | 'MANAGEMENT_ADJUSTMENT' | 'WAIVE'>('MANAGEMENT_ADJUSTMENT');
  const [days, setDays] = useState(String(exit.noticeDays));
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const save = useMutation({
    mutationFn: () => transitionsApi.adjustNotice(exit.id, mode === 'WAIVE'
      ? { waive: true, reason, idempotencyKey: key.current }
      : { source: mode, noticeDays: Number(days), reason: reason || undefined, reference: reference || undefined, idempotencyKey: key.current }),
    onSuccess: () => { toast.success('Notice updated.'); a.done(); onClose(); },
    onError: a.fail,
  });
  const invalid = (mode !== 'CONTRACT' && !reason.trim()) || (mode === 'CONTRACT' && !reference.trim()) || (mode !== 'WAIVE' && !(Number(days) >= 0));
  return (
    <>
      <PeoplePopup title="Change notice period" icon={<Clock size={18} aria-hidden="true" />} width={520} labelledBy={`notice-${exit.id}`} busy={save.isPending} onClose={onClose} footer={<>
        <button type="button" className={peopleBtn.outline} onClick={onClose}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={invalid || save.isPending} onClick={() => save.mutate()}><Check size={16} aria-hidden="true" />{save.isPending ? 'Saving…' : 'Save'}</button>
      </>}>
        <p className="text-[14px] text-[var(--text-secondary)]">Currently {exit.noticeDays} days ({exit.noticeSource.replace(/_/g, ' ').toLowerCase()}), last working day {fmt(exit.lastWorkingDay)}. The actor, time and reason are recorded.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className={fieldLabel}>Basis</span>
            <Select className="w-full" triggerClassName="apex-input w-full" value={mode} onChange={(e) => setMode(e.target.value as any)}>
              <option value="MANAGEMENT_ADJUSTMENT">Management adjustment</option>
              <option value="CONTRACT">Contract term</option>
              <option value="WAIVE">Waive notice (0 days)</option>
            </Select>
          </label>
          {mode !== 'WAIVE' && <label className="block"><span className={fieldLabel}>Notice days</span><input type="number" min={0} max={180} className="apex-input w-full" value={days} onChange={(e) => setDays(e.target.value)} /></label>}
        </div>
        {mode === 'CONTRACT' && <label className="block"><span className={fieldLabel}>Contract reference</span><input className="apex-input w-full" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} /></label>}
        {mode !== 'CONTRACT' && <label className="block"><span className={fieldLabel}>Reason</span><textarea className="apex-input w-full" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      </PeoplePopup>
      <RemediationDialog {...a.remediation.dialogProps} runAction={a.runner} />
    </>
  );
}

// ── Clearance item ──
function ClearanceRow({ item, canManage, canProgress, onChanged }: { item: ClearanceItem; canManage: boolean; canProgress: boolean; onChanged: () => void }) {
  const a = useActions(onChanged);
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState<null | 'WAIVE' | 'NOT_APPLICABLE'>(null);
  const run = useMutation({
    mutationFn: (v: { action: any; evidenceRef?: string; reason?: string }) => transitionsApi.updateClearance(item.id, { ...v, idempotencyKey: newKey() }),
    onSuccess: () => { setOpen(null); setReason(''); a.done(); },
    onError: a.fail,
  });
  const finished = ['DONE', 'WAIVED', 'NOT_APPLICABLE', 'CANCELLED'].includes(item.status);
  const closeAsk = () => { if (run.isPending) return; setOpen(null); setReason(''); };
  return (
    <li className="space-y-2 rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3 text-[14px] text-[var(--text-primary)]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">{item.label}</p>
          <p className="text-[12px] text-[var(--text-secondary)]">
            {item.ownerNeeded ? 'Owner needed' : item.ownerCapability === 'HR' ? 'Owned by HR' : item.ownerCapability === 'ADMIN' ? 'Owned by Admin' : item.ownerId ? 'Owner assigned' : ''}
            {item.evidenceRequired ? ' · evidence reference required' : ''}
          </p>
        </div>
        <Pill tone={itemTone(item)}>{ITEM_LABEL[item.status]}</Pill>
      </div>
      {item.evidenceRef && <p className="text-[12px] text-[var(--text-secondary)]">Reference: <code className="text-[var(--text-primary)]">{item.evidenceRef}</code></p>}
      {item.waiverReason && <p className="text-[12px] text-[var(--text-secondary)]">Waived: {item.waiverReason}</p>}
      {!finished && canProgress && (
        <div className="flex flex-wrap items-center gap-2">
          {item.status === 'PENDING' && <button type="button" className={small('outline')} disabled={run.isPending} onClick={() => run.mutate({ action: 'START' })}><Play size={14} aria-hidden="true" />Start</button>}
          {item.evidenceRequired && <label className="text-[12px]"><span className="sr-only">Evidence reference for {item.label}</span><input className="apex-input h-8" placeholder="e.g. AST-2026-0042" value={evidence} onChange={(e) => setEvidence(e.target.value.toUpperCase())} /></label>}
          <button type="button" className={small('primary')} disabled={run.isPending || (item.evidenceRequired && !evidence)} onClick={() => run.mutate({ action: 'DONE', evidenceRef: evidence || undefined })}><Check size={14} aria-hidden="true" />Mark done</button>
          {canManage && <button type="button" className={small('outline')} onClick={() => setOpen('WAIVE')}>Waive</button>}
          {canManage && <button type="button" className={small('outline')} onClick={() => setOpen('NOT_APPLICABLE')}>Not applicable</button>}
        </div>
      )}
      {open && (
        <PeoplePopup title={open === 'WAIVE' ? `Waive “${item.label}”` : `Mark “${item.label}” not applicable`} width={460} labelledBy={`clearance-${item.id}`} busy={run.isPending} onClose={closeAsk} footer={<>
          <button type="button" className={peopleBtn.outline} onClick={closeAsk}>Cancel</button>
          <button type="button" className={peopleBtn.primary} disabled={!reason.trim() || run.isPending} onClick={() => run.mutate({ action: open, reason })}>Confirm</button>
        </>}>
          <label className="block"><span className={fieldLabel}>Reason (recorded with your name)</span><textarea className="apex-input w-full" rows={3} maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </PeoplePopup>
      )}
      <RemediationDialog {...a.remediation.dialogProps} runAction={a.runner} />
    </li>
  );
}

// ── F&F ──
function FnfSection({ exit, mode, meId, isAdmin, onChanged }: { exit: ExitTimeline; mode: 'staff' | 'self'; meId?: string; isAdmin: boolean; onChanged: () => void }) {
  const s = exit.settlement as FnfStaff | null;
  const a = useActions(onChanged);
  const [releaseRef, setReleaseRef] = useState('');
  const [adj, setAdj] = useState({ kind: 'OTHER', direction: 'DEBIT', amount: '', reasonCode: 'OTHER_ADJUSTMENT', reference: '', note: '' });
  const [showAdj, setShowAdj] = useState(false);
  // Reject asks for the reason in the app pop-up (was a browser prompt).
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const relKey = useRef(newKey());
  const adjKey = useRef(newKey());
  const release = useMutation({ mutationFn: () => transitionsApi.releaseFnf(exit.id, { releaseReference: releaseRef, idempotencyKey: relKey.current }), onSuccess: () => { toast.success('F&F released.'); a.done(); }, onError: a.fail });
  const request = useMutation({
    mutationFn: () => transitionsApi.requestAdjustment(exit.id, { ...adj, amount: Number(adj.amount), idempotencyKey: adjKey.current }),
    onSuccess: () => { toast.success('Adjustment sent for a second Admin to approve.'); setShowAdj(false); adjKey.current = newKey(); a.done(); },
    onError: a.fail,
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: 'APPROVE' | 'REJECT'; reason?: string }) => transitionsApi.decideAdjustment(v.id, v),
    onSuccess: () => { setRejecting(null); setRejectReason(''); a.done(); },
    onError: a.fail,
  });
  if (!s) return null;
  const REASONS: Record<string, string[]> = {
    ATTENDANCE: ['UNPAID_ABSENCE', 'ATTENDANCE_CORRECTION'], MISCONDUCT: ['POLICY_BREACH'], ASSET_RECOVERY: ['ASSET_NOT_RETURNED', 'ASSET_DAMAGE'],
    NOTICE_RECOVERY: ['NOTICE_SHORTFALL', 'NOTICE_BUYOUT'], OTHER: ['REIMBURSEMENT', 'BONUS_OR_INCENTIVE', 'LEAVE_ENCASHMENT', 'OTHER_ADJUSTMENT'],
  };
  const closeReject = () => { if (decide.isPending) return; setRejecting(null); setRejectReason(''); };
  return (
    <section aria-label="Full and final settlement" className="space-y-3 rounded-[16px] border border-[var(--border-primary)] p-4 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className={sectionTitle}>Full and final settlement</h4>
        <Pill tone={FNF_TONE[s.state] ?? 'grey'}>{FNF_LABEL[s.state]}</Pill>
      </div>
      <p className="text-[12px] text-[var(--text-secondary)]">
        Deadline {fmt(s.deadlineOn)} (eighth working day after the last working day). Nothing is forfeited or deducted automatically.
        {s.state === 'ON_HOLD_REVIEW_REQUIRED' && ' The deadline passed with clearance or an adjustment still open; HR and Admin are reminded every 3 working days.'}
      </p>
      {s.adjustments.length > 0 && (
        <div className="overflow-x-auto rounded-[12px] border border-[var(--border-subtle)]">
          <table className="w-full min-w-[420px] text-[14px]">
            <caption className="sr-only">Approved F&F adjustments</caption>
            <thead><tr className="bg-[var(--bg-secondary)] text-left text-[12px] font-bold text-[var(--text-secondary)]"><th className="px-3 py-2">Type</th><th className="px-3 py-2">Debit / credit</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Reason</th></tr></thead>
            <tbody>
              {s.adjustments.map((x) => (
                <tr key={x.id} className="border-t border-[var(--border-subtle)]">
                  <td className="px-3 py-2">{x.kind.replace(/_/g, ' ').toLowerCase()}{x.reversesId ? ' (reversal)' : ''}</td>
                  <td className="px-3 py-2">{x.direction === 'DEBIT' ? 'Debit' : 'Credit'}</td>
                  <td className="px-3 py-2">{x.currency} {x.amount}</td>
                  <td className="px-3 py-2">{mode === 'self' ? x.reason : x.reasonCode.replace(/_/g, ' ').toLowerCase()}{mode === 'staff' && x.reference ? ` · ${x.reference}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mode === 'staff' && (s.requests ?? []).filter((q) => q.status === 'PENDING').map((q) => (
        <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border-subtle)] p-2 text-[14px]">
          <span>Pending: {q.direction.toLowerCase()} {q.currency} {q.amount}, {q.reasonCode.replace(/_/g, ' ').toLowerCase()}{q.reversesId ? ' (reversal)' : ''}</span>
          <span className="flex flex-wrap items-center gap-2">
            {isAdmin && q.requestedById !== meId && <>
              <button type="button" className={small('primary')} disabled={decide.isPending} onClick={() => decide.mutate({ id: q.id, decision: 'APPROVE' })}>Approve</button>
              <button type="button" className={small('danger')} disabled={decide.isPending} onClick={() => setRejecting(q.id)}>Reject</button>
            </>}
            {q.requestedById === meId && <em className="text-[12px] text-[var(--text-secondary)]">Waiting for a different Admin</em>}
          </span>
        </div>
      ))}
      {mode === 'staff' && !['RELEASED', 'CANCELLED'].includes(s.state) && (
        <div>
          <button type="button" className={peopleBtn.outline} onClick={() => setShowAdj(true)} aria-expanded={showAdj}><Plus size={16} aria-hidden="true" />Request an adjustment</button>
        </div>
      )}
      {showAdj && (
        <PeoplePopup title="Request an adjustment" icon={<Plus size={18} aria-hidden="true" />} width={560} labelledBy={`adjust-${exit.id}`} busy={request.isPending} onClose={() => setShowAdj(false)} footer={<>
          <button type="button" className={peopleBtn.outline} onClick={() => setShowAdj(false)}>Cancel</button>
          <button type="button" className={peopleBtn.primary} disabled={request.isPending || !(Number(adj.amount) > 0) || !adj.reference.trim()} onClick={() => request.mutate()}><Send size={16} aria-hidden="true" />{request.isPending ? 'Sending…' : 'Send for approval'}</button>
        </>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className={fieldLabel}>Type</span><Select className="w-full" triggerClassName="apex-input w-full" value={adj.kind} onChange={(e) => setAdj({ ...adj, kind: e.target.value, reasonCode: REASONS[e.target.value][0] })}>{Object.keys(REASONS).map((k) => <option key={k} value={k}>{k.replace(/_/g, ' ').toLowerCase()}</option>)}</Select></label>
            <label className="block"><span className={fieldLabel}>Reason</span><Select className="w-full" triggerClassName="apex-input w-full" value={adj.reasonCode} onChange={(e) => setAdj({ ...adj, reasonCode: e.target.value })}>{REASONS[adj.kind].map((k) => <option key={k} value={k}>{k.replace(/_/g, ' ').toLowerCase()}</option>)}</Select></label>
            <label className="block"><span className={fieldLabel}>Debit or credit</span><Select className="w-full" triggerClassName="apex-input w-full" value={adj.direction} onChange={(e) => setAdj({ ...adj, direction: e.target.value })}><option value="DEBIT">Debit</option><option value="CREDIT">Credit</option></Select></label>
            <label className="block"><span className={fieldLabel}>Amount (INR)</span><input type="number" min="0.01" step="0.01" className="apex-input w-full" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} /></label>
          </div>
          <label className="block"><span className={fieldLabel}>Supporting reference *</span><input className="apex-input w-full" maxLength={120} value={adj.reference} onChange={(e) => setAdj({ ...adj, reference: e.target.value })} /></label>
          <label className="block"><span className={fieldLabel}>Internal note (never shown to the employee)</span><textarea className="apex-input w-full" rows={2} maxLength={1000} value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></label>
        </PeoplePopup>
      )}
      {rejecting && (
        <PeoplePopup title="Reject this adjustment?" width={440} labelledBy={`reject-adjustment-${rejecting}`} busy={decide.isPending} onClose={closeReject} footer={<>
          <button type="button" className={peopleBtn.outline} onClick={closeReject}>Cancel</button>
          <button type="button" className={peopleBtn.danger} disabled={!rejectReason.trim() || decide.isPending} onClick={() => decide.mutate({ id: rejecting, decision: 'REJECT', reason: rejectReason.trim() })}>Reject</button>
        </>}>
          <label className="block"><span className={fieldLabel}>Why are you rejecting this adjustment? *</span><textarea className="apex-input w-full" rows={3} maxLength={500} autoFocus value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></label>
        </PeoplePopup>
      )}
      {mode === 'staff' && isAdmin && s.state === 'READY_FOR_RELEASE' && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block"><span className={fieldLabel}>Payment reference</span><input className="apex-input" maxLength={120} value={releaseRef} onChange={(e) => setReleaseRef(e.target.value)} /></label>
          <button type="button" className={peopleBtn.primary} disabled={!releaseRef.trim() || release.isPending} onClick={() => release.mutate()}>Release F&F</button>
        </div>
      )}
      {mode === 'self' && s.state !== 'RELEASED' && <p className="text-[12px] text-[var(--text-secondary)]">You will be notified when your settlement is released.</p>}
      <RemediationDialog {...a.remediation.dialogProps} runAction={a.runner} />
    </section>
  );
}

// ── Timeline ──
export function ExitTimelineView({ exit, mode, me, isHR, isAdmin, onChanged }: { exit: ExitTimeline; mode: 'staff' | 'self'; me?: { id: string }; isHR: boolean; isAdmin: boolean; onChanged: () => void }) {
  const [notice, setNotice] = useState(false);
  const a = useActions(onChanged);
  const ask = useConfirmDialog();
  const wKey = useRef(newKey());
  const withdraw = useMutation({ mutationFn: () => transitionsApi.withdraw(exit.id, { idempotencyKey: wKey.current }), onSuccess: () => { toast.success('Resignation withdrawn.'); a.done(); }, onError: a.fail });
  const staff = mode === 'staff';
  const askWithdraw = async () => {
    if (await ask.confirm({ title: 'Withdraw this resignation?', message: 'Employment continues as before.', confirmLabel: 'Withdraw resignation', tone: 'primary' })) withdraw.mutate();
  };
  return (
    <div className="space-y-5 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={STATE_TONE[exit.state] ?? 'grey'}>{STATE_LABEL[exit.state]}</Pill>
        <span className="min-w-0 flex-1 text-[14px]">Submitted {fmt(exit.resignedOn)} · {exit.noticeDays}-day notice · last working day <strong>{fmt(exit.lastWorkingDay)}</strong></span>
        {staff && isHR && exit.state === 'NOTICE_RUNNING' && <button type="button" className={small('outline')} onClick={() => setNotice(true)}><Clock size={14} aria-hidden="true" />Change notice period</button>}
        {exit.canWithdraw && <button type="button" className={small('outline')} disabled={withdraw.isPending} onClick={askWithdraw}><Undo2 size={14} aria-hidden="true" />Withdraw resignation</button>}
      </div>
      {exit.state === 'NOTICE_RUNNING' && exit.canWithdraw && <p className="text-[12px] text-[var(--text-secondary)]">Withdrawal closes when the last working day starts ({fmt(exit.withdrawalClosesAt)}).</p>}

      <section aria-label="Clearance checklist" className="space-y-2">
        <h4 className={sectionTitle}>Clearance</h4>
        <ul className="space-y-2">
          {exit.clearance.map((i) => <ClearanceRow key={i.id} item={i} canManage={staff && isHR} canProgress={staff} onChanged={onChanged} />)}
        </ul>
      </section>

      <FnfSection exit={exit} mode={mode} meId={me?.id} isAdmin={isAdmin} onChanged={onChanged} />

      <section aria-label="History" className="space-y-2">
        <h4 className={sectionTitle}>History</h4>
        <ol className="space-y-1 border-l-2 border-[var(--border-primary)] pl-3">
          {exit.events.map((e) => <li key={e.id} className="text-[14px]"><span className="text-[12px] text-[var(--text-secondary)]">{fmt(e.timestamp)}</span> {EVENT_LABEL[e.action] ?? e.action.replace(/_/g, ' ').toLowerCase()}</li>)}
        </ol>
      </section>
      {notice && <NoticeDialog exit={exit} onClose={() => setNotice(false)} onSaved={onChanged} />}
      {ask.dialog}
      <RemediationDialog {...a.remediation.dialogProps} runAction={a.runner} />
    </div>
  );
}

// ── Start / verify ──
function StartExit({ userId, isHR, self, verified, onChanged }: { userId: string; isHR: boolean; self: boolean; verified: boolean; onChanged: () => void }) {
  const a = useActions(onChanged);
  const ask = useConfirmDialog();
  const key = useRef(newKey());
  const vKey = useRef(newKey());
  const [resignedOn, setResignedOn] = useState('');
  const [backReason, setBackReason] = useState('');
  const [backRef, setBackRef] = useState('');
  const [status, setStatus] = useState<'PROBATION' | 'CONFIRMED'>('CONFIRMED');
  const start = useMutation({
    mutationFn: () => transitionsApi.startExit(userId, { resignedOn: resignedOn || undefined, backdateReason: backReason || undefined, backdateReference: backRef || undefined, idempotencyKey: key.current }),
    onSuccess: () => { toast.success('Resignation recorded.'); a.done(); },
    onError: a.fail,
  });
  const verify = useMutation({ mutationFn: () => transitionsApi.verifyProbation(userId, status, vKey.current), onSuccess: () => { toast.success('Probation status verified.'); vKey.current = newKey(); a.done(); }, onError: a.fail });
  const askStart = async () => {
    const ok = await ask.confirm(self
      ? { title: 'Submit your resignation?', message: 'Your notice period starts today.', confirmLabel: 'Submit resignation', tone: 'primary' }
      : { title: 'Record this resignation?', message: 'The notice period starts from the resignation date.', confirmLabel: 'Record resignation', tone: 'primary' });
    if (ok) start.mutate();
  };
  return (
    <div className="space-y-4 text-[var(--text-primary)]">
      {isHR && !verified && (
        <div className="space-y-2 rounded-[14px] border border-[var(--border-primary)] p-3 sm:p-4">
          <p className={sectionTitle}>Verify probation status</p>
          <p className="text-[12px] text-[var(--text-secondary)]">Decides the notice period: 15 days on probation, 30 once confirmed. Required before a resignation.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Probation status" triggerClassName="apex-input" value={status} onChange={(e) => setStatus(e.target.value as any)}><option value="CONFIRMED">Confirmed</option><option value="PROBATION">On probation</option></Select>
            <button type="button" className={peopleBtn.outline} disabled={verify.isPending} onClick={() => verify.mutate()}>Verify</button>
          </div>
        </div>
      )}
      {(isHR || self) && (
        <div className="space-y-3">
          <p className={sectionTitle}>{self ? 'Submit your resignation' : 'Record a resignation'}</p>
          {isHR && !self && (
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block"><span className={fieldLabel}>Resignation date (optional)</span><input type="date" className="apex-input w-full" max={new Date().toISOString().slice(0, 10)} value={resignedOn} onChange={(e) => setResignedOn(e.target.value)} /></label>
              {resignedOn && <>
                <label className="block"><span className={fieldLabel}>Backdating reason</span><input className="apex-input w-full" value={backReason} onChange={(e) => setBackReason(e.target.value)} /></label>
                <label className="block"><span className={fieldLabel}>Supporting reference</span><input className="apex-input w-full" value={backRef} onChange={(e) => setBackRef(e.target.value)} /></label>
              </>}
            </div>
          )}
          <button type="button" className={peopleBtn.primary} disabled={start.isPending} onClick={askStart}><Check size={16} aria-hidden="true" />{start.isPending ? 'Saving…' : self ? 'Submit resignation' : 'Record resignation'}</button>
        </div>
      )}
      {ask.dialog}
      <RemediationDialog {...a.remediation.dialogProps} runAction={a.runner} />
    </div>
  );
}

/** The Exit tab on a user's profile (HR / Admin / the person's supervisors). */
export function ExitTab({ userId, viewer }: { userId: string; viewer: { id: string; isHR: boolean; isAdmin: boolean } }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['exit', userId], queryFn: () => transitionsApi.exitForUser(userId), retry: false });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['exit', userId] }); qc.invalidateQueries({ queryKey: ['users'] }); };
  if (q.isLoading) return <p className="text-[14px] text-[var(--text-secondary)]" role="status">Loading exit details…</p>;
  if (q.isError) return <p className="text-[14px] text-[var(--text-primary)]" role="alert">Exit details are not available right now.</p>;
  const cases = q.data?.cases ?? [];
  const open = cases.find((c) => ['NOTICE_RUNNING', 'CLEARANCE_IN_PROGRESS', 'CLEARED'].includes(c.state));
  const past = cases.filter((c) => c !== open);
  return (
    <div className="space-y-6">
      {open ? <ExitTimelineView exit={open} mode="staff" me={viewer} isHR={viewer.isHR || viewer.isAdmin} isAdmin={viewer.isAdmin} onChanged={refresh} />
        : <StartExit userId={userId} isHR={viewer.isHR || viewer.isAdmin} self={false} verified={!!q.data?.employmentPeriod?.probationVerifiedAt} onChanged={refresh} />}
      {past.length > 0 && (
        <section aria-label="Earlier exits" className="text-[var(--text-primary)]"><h4 className={`mb-2 ${sectionTitle}`}>Earlier exits</h4>
          <ul className="space-y-1 text-[14px]">{past.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2">{fmt(c.resignedOn)}: <Pill tone={STATE_TONE[c.state] ?? 'grey'}>{STATE_LABEL[c.state]}</Pill></li>)}</ul>
        </section>
      )}
    </div>
  );
}

/** The employee's own "My resignation" page (route kept; not linked for now — owner, 27 Nov). */
export function MyResignation({ me }: { me: { id: string } }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['exit', me.id], queryFn: () => transitionsApi.exitForUser(me.id), retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ['exit', me.id] });
  if (q.isLoading) return <p role="status" className="text-[var(--text-secondary)]">Loading…</p>;
  if (q.isError) return <p role="alert" className="text-[var(--text-primary)]">This page is not available right now.</p>;
  const cases = q.data?.cases ?? [];
  const open = cases.find((c) => ['NOTICE_RUNNING', 'CLEARANCE_IN_PROGRESS', 'CLEARED'].includes(c.state));
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-4 text-[var(--text-primary)]">
      <header><h1 className="text-[20px] font-bold">My resignation</h1><p className="text-[14px] text-[var(--text-secondary)]">Your notice period, clearance and settlement. Only you and authorised reviewers can see this.</p></header>
      {open ? <ExitTimelineView exit={open} mode="self" me={me} isHR={false} isAdmin={false} onChanged={refresh} />
        : <StartExit userId={me.id} isHR={false} self verified onChanged={refresh} />}
      {cases.filter((c) => c !== open).map((c) => <p key={c.id} className="text-[14px]">{fmt(c.resignedOn)}: {STATE_LABEL[c.state]}</p>)}
    </div>
  );
}

/** Clearance items the viewer owns, across all open exits. */
export function MyClearanceItems() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['clearance-mine'], queryFn: transitionsApi.myClearance, retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ['clearance-mine'] });
  if (q.isLoading) return <p role="status" className="text-[14px] text-[var(--text-secondary)]">Loading…</p>;
  if (!q.data?.length) return <p className="text-[14px] text-[var(--text-secondary)]">You have no clearance items to complete.</p>;
  return (
    <ul className="space-y-3">
      {q.data.map((i) => (
        <li key={i.id}>
          <p className="mb-1 text-[12px] text-[var(--text-secondary)]">{i.employee.name} · last working day {fmt(i.lastWorkingDay)}</p>
          <ul><ClearanceRow item={i} canManage={false} canProgress onChanged={refresh} /></ul>
        </li>
      ))}
    </ul>
  );
}
