'use client';

import Link from 'next/link';
import { ReactNode, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import { RotateCcw, X, XCircle } from 'lucide-react';
import { AssetForm, AssetFormStatusBadge, formatMoment } from './asset-form-shared';

const errorText = (error: any, fallback: string) => error?.response?.data?.message ?? error?.message ?? fallback;
const titleOf = (form: AssetForm) =>
  `${form.purpose === 'ASSIGN' ? 'Asset issuance form' : 'Asset handover form'} (${form.scope === 'SINGLE' ? 'single asset' : 'multiple assets'})`;

/**
 * A form the employee has not filled in yet has nothing to show, so HR sees a short pop-up
 * (who it went to, the email, the reminders) with Cancel form and Send again. A filled form
 * opens on its own page with everything the employee entered.
 */
export function WaitingFormDialog({ formId, onClose }: { formId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['asset-form', formId], queryFn: () => r<AssetForm>(api.get(`/asset-forms/${formId}`)) });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const form = query.data;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['asset-form', formId] }),
      qc.invalidateQueries({ queryKey: ['asset-forms'] }),
      qc.invalidateQueries({ queryKey: ['asset-ticket'] }),
    ]);
  };
  const resend = useMutation({
    mutationFn: () => r<{ emailed: boolean }>(api.post(`/asset-forms/${formId}/resend`)),
    onSuccess: async (result) => { toast.success(result.emailed ? `Sent again to ${form!.recipientEmail}` : 'Sent again in Apex. The email could not be delivered.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The form could not be sent again.')),
  });
  const cancel = useMutation({
    mutationFn: () => r(api.post(`/asset-forms/${formId}/cancel`, {})),
    onSuccess: async () => { toast.success('Form cancelled.'); await refresh(); onClose(); },
    onError: (error) => toast.error(errorText(error, 'The form could not be cancelled.')),
  });

  const reminders = form?.reminderCount
    ? `${form.reminderCount} of 3 sent, last ${formatMoment(form.lastReminderAt)}`
    : 'None yet. The first goes out the next weekday at 10:00, then every 2 days (3 at most).';

  return (
    <div data-apex-modal-backdrop="true" data-dismiss-policy="informational" className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="waiting-form-title" className="apex-modal flex w-full max-w-[520px] flex-col overflow-hidden rounded-panel">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="min-w-0">
            <h2 id="waiting-form-title" className="text-base font-semibold text-[var(--text-primary)]">{form ? titleOf(form) : 'Asset form'}</h2>
            {form && <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]"><span className="tabular-nums">{form.formCode}</span><AssetFormStatusBadge status={form.status} /></div>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
        </div>

        <div className="px-6 py-5">
          {query.isLoading ? <div className="h-32 animate-pulse rounded-control bg-[var(--bg-secondary)]" /> : !form ? (
            <p className="text-sm text-[var(--danger-text)]">This form could not be loaded.</p>
          ) : confirmCancel ? (
            <p className="text-sm text-[var(--text-secondary)]">Cancel {form.formCode}? {form.recipientName} won&apos;t be able to fill it in. You can send a new form later.</p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
              <Row label="Sent to">{form.recipientName} <span className="text-[var(--text-tertiary)]">({form.recipientEmail})</span></Row>
              <Row label="Sent">{formatMoment(form.sentAt)} by {form.sentByName}</Row>
              <Row label="Email">{form.emailSentAt ? `Delivered ${formatMoment(form.emailSentAt)}` : <span className="text-[var(--danger-text)]">Not delivered</span>}</Row>
              <Row label="Reminders">{reminders}</Row>
            </dl>
          )}
        </div>

        {form?.status === 'SENT' && (
          <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:justify-end">
            {confirmCancel ? (
              <>
                <button type="button" autoFocus onClick={() => setConfirmCancel(false)} className="apex-btn border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] rounded-control">Keep form</button>
                <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{cancel.isPending ? 'Cancelling…' : 'Cancel form'}</button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setConfirmCancel(true)} className="apex-btn border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] inline-flex items-center justify-center gap-2 rounded-control"><XCircle size={14} /> Cancel form</button>
                <button type="button" disabled={resend.isPending} onClick={() => resend.mutate()} className="apex-btn apex-btn-primary inline-flex items-center justify-center gap-2 rounded-control disabled:opacity-50"><RotateCcw size={14} /> {resend.isPending ? 'Sending…' : 'Send again'}</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <><dt className="text-[var(--text-tertiary)]">{label}</dt><dd className="min-w-0 break-words text-[var(--text-primary)]">{children}</dd></>;
}

/**
 * How HR opens a form from a list: a form still waiting for the employee opens the pop-up;
 * a filled (or cancelled) form opens its full page.
 */
export function OpenAssetForm({ form, className, children, manage = true }: { form: { id: string; status: string }; className?: string; children: ReactNode; /** false: the employee's own form opens its page, to fill it in. */ manage?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!manage || form.status !== 'SENT') return <Link href={`/asset-forms/${form.id}`} className={className}>{children}</Link>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>{children}</button>
      {open && <WaitingFormDialog formId={form.id} onClose={() => setOpen(false)} />}
    </>
  );
}
