'use client';

import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, History } from 'lucide-react';
import { Pill, PeoplePopup, Select, peopleBtn, type PillTone } from '@apex/shared-ui';
import { RemediationDialog, useRemediation } from '@apex/shared-remediation';
import { createRemediationActionRunner } from '@apex/shared-remediation/api';
import { messageFor, newKey, TransferView, transitionsApi } from './transitions-api';

const STATUS_LABEL: Record<string, string> = { SCHEDULED: 'Scheduled', REVIEW_REQUIRED: 'Needs review', COMPLETED: 'Completed', CANCELLED: 'Cancelled', FAILED: 'Failed' };
/** Scheduled blue, Needs review yellow, Completed green, Cancelled / Failed grey (board 9). */
const STATUS_TONE: Record<string, PillTone> = { SCHEDULED: 'blue', REVIEW_REQUIRED: 'yellow', COMPLETED: 'green', CANCELLED: 'grey', FAILED: 'grey' };
const REVIEW_REASON: Record<string, string> = {
  TRANSFER_STALE_AT_ACTIVATION: 'Something changed after it was scheduled, so it was not applied.',
  TRANSFER_EFFECTIVE_DAY_NOT_CLEAN: 'The effective day already has attendance or payroll activity, so it was not applied.',
};
const IMPACT_LABEL: Record<string, string> = {
  PROFILE: 'Attendance profile', HIERARCHY: 'Reporting line', OWN_LEAVE_REQUEST: 'Pending leave', LEAVE_APPROVAL: 'Leave awaiting their approval', CORRECTION: 'Correction',
  TICKET_REVIEW: 'Ticket in review', TICKET: 'Ticket', PROJECT: 'Project', TEAM_MEMBERSHIP: 'Team membership', CHANGE_REQUEST: 'Change request', PERMISSION: 'Permissions',
};
const day = (iso?: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function TransferCard({ t, isAdmin, onChanged }: { t: TransferView; isAdmin: boolean; onChanged: () => void }) {
  const remediation = useRemediation();
  const runner = useMemo(createRemediationActionRunner, []);
  const cancelKey = useRef(newKey());
  const [open, setOpen] = useState(false);
  // "Cancel transfer" asks for the reason in the app pop-up (was a browser prompt).
  const [asking, setAsking] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const cancel = useMutation({
    mutationFn: (reason: string) => transitionsApi.cancelTransfer(t.id, reason, cancelKey.current),
    onSuccess: () => { toast.success('Transfer cancelled.'); setAsking(false); setCancelReason(''); onChanged(); },
    onError: (err: any) => { if (!remediation.openFrom(err)) toast.error(messageFor(err)); },
  });
  const review = useMutation({ mutationFn: (id: string) => transitionsApi.markImpactReviewed(id), onSuccess: onChanged, onError: (e: any) => toast.error(messageFor(e)) });
  const pending = (t.impacts ?? []).filter((i) => i.reviewStatus === 'PENDING_REVIEW');
  const closeAsk = () => { if (cancel.isPending) return; setAsking(false); setCancelReason(''); };
  return (
    <li className="space-y-2 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3 text-[14px] text-[var(--text-primary)] sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-[14px]">
          {t.employee && <Link href={`/users/${t.userId}?tab=transfers`} className="font-semibold text-[var(--accent-text)] hover:underline">{t.employee.name}</Link>}{t.employee ? ': ' : ''}
          {t.fromDepartment?.name ?? 'No department'} → {t.toDepartment?.name ?? 'No department'}; {t.fromRole.name} → {t.toRole.name}
        </p>
        <Pill tone={STATUS_TONE[t.status] ?? 'grey'}>{STATUS_LABEL[t.status] ?? t.status}</Pill>
      </div>
      <p className="text-[12px] text-[var(--text-secondary)]">
        {t.status === 'COMPLETED' ? `Applied ${day(t.appliedAt)}` : `Effective ${day(t.effectiveOn)}`}
        {t.reason ? ` · ${t.reason}` : ''}
      </p>
      {t.status === 'REVIEW_REQUIRED' && <p role="status" className="text-[14px]">{REVIEW_REASON[t.reviewReasonCode ?? ''] ?? 'Review required.'} {isAdmin && 'Preview it again from the user’s profile to re-confirm, or cancel it.'}</p>}
      {((isAdmin && (t.status === 'SCHEDULED' || t.status === 'REVIEW_REQUIRED')) || (t.impacts?.length ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && (t.status === 'SCHEDULED' || t.status === 'REVIEW_REQUIRED') && (
            <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} disabled={cancel.isPending} onClick={() => setAsking(true)}>Cancel transfer</button>
          )}
          {(t.impacts?.length ?? 0) > 0 && (
            <button type="button" className="text-[12px] font-semibold text-[var(--accent-text)] hover:underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : 'Show'} impact review ({pending.length} to review)</button>
          )}
        </div>
      )}
      {open && (t.impacts?.length ?? 0) > 0 && (
        <ul className="space-y-1 rounded-[12px] border border-[var(--border-subtle)] p-2">
          {t.impacts!.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-1 py-1 text-[14px]">
              <span>{IMPACT_LABEL[i.kind] ?? i.kind}: {i.action.replace(/_/g, ' ').toLowerCase()}</span>
              {i.reviewStatus === 'PENDING_REVIEW' && isAdmin
                ? <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} disabled={review.isPending} onClick={() => review.mutate(i.id)}>Mark reviewed</button>
                : <Pill tone={i.reviewStatus === 'REVIEWED' ? 'green' : i.reviewStatus === 'NO_ACTION' ? 'grey' : 'yellow'}>{i.reviewStatus === 'REVIEWED' ? 'Reviewed' : i.reviewStatus === 'NO_ACTION' ? 'No action needed' : 'Needs review'}</Pill>}
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <PeoplePopup title="Cancel this transfer?" width={440} busy={cancel.isPending} onClose={closeAsk} labelledBy={`cancel-transfer-${t.id}`}
          footer={<>
            <button type="button" className={peopleBtn.outline} disabled={cancel.isPending} onClick={closeAsk}>Keep transfer</button>
            <button type="button" className={peopleBtn.danger} disabled={!cancelReason.trim() || cancel.isPending} onClick={() => cancel.mutate(cancelReason.trim())}>{cancel.isPending ? 'Cancelling…' : 'Cancel transfer'}</button>
          </>}>
          <label className="block text-[14px] text-[var(--text-primary)]">
            <span className="mb-1 block font-semibold">Why are you cancelling this transfer? *</span>
            <textarea className="apex-input w-full" rows={3} maxLength={500} autoFocus value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </label>
        </PeoplePopup>
      )}
      <RemediationDialog {...remediation.dialogProps} runAction={runner} />
    </li>
  );
}

/** A person's transfer history (profile "Transfers & exit" tab). */
export function TransfersTab({ userId, isAdmin, onTransfer }: { userId: string; isAdmin: boolean; onTransfer?: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['transfers', userId], queryFn: () => transitionsApi.transferHistory(userId), retry: false });
  const caps = useQuery({ queryKey: ['transition-capabilities'], queryFn: transitionsApi.capabilities, retry: false, staleTime: 60_000 });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['transfers'] }); qc.invalidateQueries({ queryKey: ['users'] }); };
  return (
    <div className="space-y-4 text-[var(--text-primary)]">
      {isAdmin && onTransfer && (
        caps.data?.transfer.enabled
          ? <div><button type="button" className={peopleBtn.primary} onClick={onTransfer}><History size={16} aria-hidden="true" />Transfer…</button></div>
          : <p className="text-[12px] text-[var(--text-secondary)]">Transfers are not enabled on this server yet.</p>
      )}
      {q.isLoading && <p role="status" className="text-[14px] text-[var(--text-secondary)]">Loading…</p>}
      {q.isError && <p role="alert" className="text-[14px]">Transfer history is not available right now.</p>}
      {q.data && q.data.length === 0 && <p className="text-[14px] text-[var(--text-secondary)]">No transfers recorded.</p>}
      <ul className="space-y-3">{(q.data ?? []).map((t) => <TransferCard key={t.id} t={t} isAdmin={isAdmin} onChanged={refresh} />)}</ul>
    </div>
  );
}

const PAGE_SIZE = 25;

/** Company transfer review: scheduled, needs-review and impacts still to review (board 10). */
export function TransferReviewList({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['transfers', 'review', status, page],
    queryFn: () => transitionsApi.transferReview(status || page > 1 ? { ...(status ? { status } : {}), ...(page > 1 ? { page } : {}) } : undefined),
    retry: false,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['transfers'] });
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <section className="apex-page-hero rounded-[20px] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-6"
        style={{ background: 'linear-gradient(100deg, #142A73 0%, #2A4DB0 38%, #2E7FC4 70%, #A9E5E3 100%)' }}>
        <h1 className="m-0 text-[28px] font-bold leading-9 text-white max-sm:text-[24px]">Transfer review</h1>
        <p className="mt-1 text-[14px] text-[#DCE7F7]">Scheduled transfers, transfers that need a decision, and completed transfers with items still to review.</p>
      </section>
      <section className="space-y-4 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 text-[var(--text-primary)] sm:p-6">
        <label className="flex flex-wrap items-center gap-2 text-[14px]"><span className="font-semibold">Show</span>
          <Select className="w-full sm:w-[220px]" triggerClassName="apex-input w-full sm:w-[220px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Needs attention</option><option value="SCHEDULED">Scheduled</option><option value="REVIEW_REQUIRED">Needs review</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option>
          </Select>
        </label>
        {q.isLoading && <p role="status" className="text-[14px] text-[var(--text-secondary)]">Loading…</p>}
        {q.isError && <p role="alert" className="text-[14px]">The review list is not available right now.</p>}
        {q.data && q.data.items.length === 0 && <p className="text-[14px] text-[var(--text-secondary)]">Nothing to review.</p>}
        <ul className="space-y-3">{(q.data?.items ?? []).map((t) => <TransferCard key={t.id} t={t} isAdmin={isAdmin} onChanged={refresh} />)}</ul>
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-end gap-2 text-[14px] text-[var(--text-secondary)]">
            <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} disabled={page <= 1 || q.isFetching} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={14} aria-hidden="true" />Previous</button>
            <span>Page {page} of {pages}</span>
            <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} disabled={page >= pages || q.isFetching} onClick={() => setPage((p) => p + 1)}>Next<ChevronRight size={14} aria-hidden="true" /></button>
          </nav>
        )}
      </section>
    </div>
  );
}
