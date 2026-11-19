'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, Mail } from 'lucide-react';
import {
  STATUS_LABEL,
  finalizeMonth,
  getFinanceRecipients,
  getMonthClose,
  getPayrollPreview,
  downloadPayrollWorkbook,
  previousMonth,
  sendToFinance,
  setFinanceRecipients,
  startMonthReview,
  type RegisterReconciliation,
  type UnresolvedSetup,
} from './payroll-api';

/**
 * HR's monthly attendance close.
 *
 * Two deliberate actions, never one: finalize accepts the month as the payroll
 * input, send delivers it. Nothing here happens because a calendar month ended.
 *
 * The unresolved count is shown before finalizing and phrased as a decision
 * rather than a warning to dismiss. Company policy may legitimately accept
 * unresolved days — what must not happen is finalizing without seeing them.
 */
export function PayrollMonthClose() {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(previousMonth());
  const [confirming, setConfirming] = useState<'finalize' | 'send' | null>(null);
  const [toDraft, setToDraft] = useState('');
  const [ccDraft, setCcDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);

  const preview = useQuery({
    queryKey: ['payroll-preview', month],
    queryFn: () => getPayrollPreview(month),
    retry: false,
  });
  const close = useQuery({
    queryKey: ['payroll-close', month],
    queryFn: () => getMonthClose(month),
    retry: false,
  });
  const recipient = useQuery({
    queryKey: ['payroll-recipient'],
    queryFn: getFinanceRecipients,
    retry: false,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['payroll-preview', month] });
    queryClient.invalidateQueries({ queryKey: ['payroll-close', month] });
  };

  const act = useMutation({
    mutationFn: (what: 'finalize' | 'send') =>
      what === 'finalize'
        ? finalizeMonth(month, ack && preview.data?.unresolvedSetup?.items.length ? preview.data.unresolvedSetup.fingerprint : undefined)
        : sendToFinance(month),
    onSuccess: () => {
      setError(null);
      setConfirming(null);
      refresh();
    },
    onError: (err: any) => {
      setConfirming(null);
      setError(err?.message ?? err?.response?.data?.message ?? 'The action could not be completed.');
    },
  });

  // Viewing the preview no longer starts the close; HR does it here.
  const startReview = useMutation({
    mutationFn: () => startMonthReview(month),
    onSuccess: () => {
      setError(null);
      refresh();
    },
    onError: (err: any) => setError(err?.response?.data?.message ?? 'The review could not be started.'),
  });

  const saveRecipient = useMutation({
    mutationFn: () =>
      setFinanceRecipients({
        to: toDraft.trim(),
        // Comma or newline separated, because that is how people paste
        // addresses out of a mail client.
        cc: ccDraft
          .split(/[,;\r\n]+/)
          .map((e) => e.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      setToDraft('');
      setCcDraft('');
      queryClient.invalidateQueries({ queryKey: ['payroll-recipient'] });
    },
    onError: (err: any) => setError(err?.response?.data?.message ?? 'That address was not accepted.'),
  });

  const status = close.data?.status ?? preview.data?.status ?? 'OPEN';
  const totals = preview.data?.totals;
  const unresolved = totals?.employeesWithUnresolved ?? 0;
  const finalized = status === 'FINALIZED' || status === 'SENT';

  return (
    <div className="space-y-4">
      <div className="apex-card">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="apex-text text-base font-semibold">Monthly attendance for payroll</h2>
            <p className="apex-text-muted mt-0.5 text-xs">
              Attendance facts for Finance. No salary or deduction is calculated here.
            </p>
          </div>
          <div>
            <label className="apex-text-subtle mb-1 block text-[11px] uppercase tracking-wide">
              Month
            </label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="apex-input text-sm"
            />
          </div>
        </div>

        <div className="mb-4 flex items-center gap-2">
          <span
            className={`rounded-md px-2 py-1 text-xs font-medium ${
              status === 'SENT'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                : status === 'FINALIZED'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
                  : 'apex-text-muted border border-[var(--border-secondary)]'
            }`}
          >
            {STATUS_LABEL[status]}
          </span>
          {preview.isLoading && <span className="apex-text-subtle text-xs">Preparing…</span>}
        </div>

        {totals && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Fact label="Employees" value={String(totals.employees)} />
            <Fact label="Unresolved days" value={String(totals.unresolvedDays)} />
            <Fact
              label="Employees affected"
              value={String(unresolved)}
              tone={unresolved > 0 ? 'warn' : 'normal'}
            />
            <Fact label="Manual recovery days" value={String(totals.manualRecoveryDays)} />
          </dl>
        )}

        {unresolved > 0 && !finalized && (
          <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
            <AlertTriangle size={14} className="mt-px shrink-0" />
            <span>
              {unresolved} employee{unresolved === 1 ? '' : 's'} still {unresolved === 1 ? 'has' : 'have'}{' '}
              attendance nobody has resolved. Those rows are not a settled result. Decide how they
              are handled before finalizing — finalizing does not resolve them.
            </span>
          </p>
        )}

        {!finalized && <RegisterReconciliationPanel reconciliation={preview.data?.registerReconciliation ?? null} />}

        {!finalized && (
          <UnresolvedSetupPanel
            setup={preview.data?.unresolvedSetup ?? null}
            review={preview.data?.employmentRecordReview ?? []}
            ack={ack}
            onAck={setAck}
            required={preview.data?.unresolvedAckRequired === true}
          />
        )}

        {error && <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => void downloadPayrollWorkbook(month).catch(() => setError('The workbook could not be downloaded.'))}
            className="apex-text-muted inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-secondary)] px-3 py-1.5 text-sm"
          >
            <Download size={14} /> Download XLSX
          </button>

          {status === 'OPEN' && (
            <button
              onClick={() => startReview.mutate()}
              disabled={startReview.isPending}
              className="apex-text rounded-lg border border-[var(--border-secondary)] px-3 py-1.5 text-sm disabled:opacity-50"
            >
              {startReview.isPending ? 'Starting…' : 'Start review'}
            </button>
          )}

          {!finalized && (
            <button
              onClick={() => setConfirming('finalize')}
              disabled={act.isPending || !preview.data || (preview.data.unresolvedAckRequired === true && (preview.data.unresolvedSetup?.items.length ?? 0) > 0 && !ack)}
              className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--text-inverse)] disabled:opacity-50"
            >
              Finalize month
            </button>
          )}

          {finalized && status !== 'SENT' && (
            <button
              onClick={() => setConfirming('send')}
              disabled={act.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--text-inverse)] disabled:opacity-50"
            >
              <Mail size={14} /> Send to Finance
            </button>
          )}

          {close.data?.deliveryStatus === 'FAILED' && status !== 'SENT' && (
            <button
              onClick={() => setConfirming('send')}
              disabled={act.isPending}
              className="rounded-lg border border-[var(--border-secondary)] px-3 py-1.5 text-sm apex-text"
            >
              Retry send
            </button>
          )}
        </div>
      </div>

      {/* What was actually sent, kept visible after the fact. */}
      {close.data && (status === 'FINALIZED' || status === 'SENT') && (
        <div className="apex-card">
          <h3 className="apex-text mb-2 text-sm font-semibold">Close record</h3>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Fact label="Finalized by" value={close.data.finalizedBy?.name ?? '—'} />
            <Fact
              label="Finalized at"
              value={close.data.finalizedAt ? new Date(close.data.finalizedAt).toLocaleString() : '—'}
            />
            <Fact label="Employees" value={String(close.data.employeeCount ?? '—')} />
            <Fact label="Sent to" value={close.data.recipientEmail ?? 'Not sent'} />
            <Fact
              label="Sent at"
              value={close.data.sentAt ? new Date(close.data.sentAt).toLocaleString() : '—'}
            />
            <Fact
              label="Delivery"
              value={close.data.deliveryStatus ?? '—'}
              tone={close.data.deliveryStatus === 'FAILED' ? 'warn' : 'normal'}
            />
          </dl>
          {close.data.reportDataFingerprint && (
            <p
              className="apex-text-subtle mt-3 break-all text-[11px]"
              title="Identifies the Attendance data this month was finalized from. It is not a checksum of the Excel file — the same attendance re-rendered produces different file bytes."
            >
              Attendance data fingerprint:{' '}
              {close.data.reportDataFingerprint.slice(0, 16)}…
              {close.data.reportByteSize
                ? ` · workbook ${close.data.reportByteSize} bytes`
                : ''}
            </p>
          )}
        </div>
      )}

      <div className="apex-card">
        <h3 className="apex-text mb-2 text-sm font-semibold">Finance recipient</h3>
        <p className="apex-text-muted mb-2 text-xs">
          The finalized report is emailed here. Changing it does not affect months already sent.
        </p>
        <dl className="mb-3 space-y-1">
          <div className="flex gap-2 text-sm">
            <dt className="apex-text-subtle w-10 shrink-0">To</dt>
            <dd className="apex-text font-medium">
              {recipient.data?.recipients?.to ?? 'Not configured'}
            </dd>
          </div>
          {(recipient.data?.recipients?.cc?.length ?? 0) > 0 && (
            <div className="flex gap-2 text-sm">
              <dt className="apex-text-subtle w-10 shrink-0">Cc</dt>
              <dd className="apex-text-muted">{recipient.data!.recipients!.cc.join(', ')}</dd>
            </div>
          )}
        </dl>

        <div className="space-y-2">
          <input
            type="email"
            value={toDraft}
            onChange={(e) => setToDraft(e.target.value)}
            placeholder="Accountant (To) — finance@company.com"
            className="apex-input w-full text-sm"
          />
          <input
            type="text"
            value={ccDraft}
            onChange={(e) => setCcDraft(e.target.value)}
            placeholder="Cc — accounts@company.com, hr@company.com"
            className="apex-input w-full text-sm"
          />
          <button
            onClick={() => saveRecipient.mutate()}
            disabled={saveRecipient.isPending || toDraft.trim().length === 0}
            className="apex-text rounded-lg border border-[var(--border-secondary)] px-3 py-1.5 text-sm disabled:opacity-50"
          >
            Save recipients
          </button>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          kind={confirming}
          month={month}
          unresolved={unresolved}
          recipient={recipient.data?.recipients?.to ?? null}
          pending={act.isPending}
          onCancel={() => setConfirming(null)}
          onConfirm={() => act.mutate(confirming)}
        />
      )}
    </div>
  );
}

/**
 * The checkpoint before either irreversible-ish action.
 *
 * Finalizing decides what Finance is told; sending puts it in somebody's inbox.
 * Neither should be one click away from a month selector.
 */
function ConfirmDialog({
  kind,
  month,
  unresolved,
  recipient,
  pending,
  onCancel,
  onConfirm,
}: {
  kind: 'finalize' | 'send';
  month: string;
  unresolved: number;
  recipient: string | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const blockedSend = kind === 'send' && !recipient;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900">
        <h3 className="apex-text text-base font-semibold">
          {kind === 'finalize' ? 'Finalize this month?' : 'Send to Finance?'}
        </h3>

        <dl className="mt-3 grid grid-cols-2 gap-3">
          <Fact label="Month" value={month} />
          {kind === 'send' && <Fact label="Recipient" value={recipient ?? 'Not configured'} />}
          {kind === 'finalize' && <Fact label="Unresolved employees" value={String(unresolved)} />}
        </dl>

        <p className="apex-text-muted mt-3 text-xs">
          {kind === 'finalize'
            ? 'This accepts the month as the payroll input. Reopening a finalized month is not supported, so resolve anything outstanding first.'
            : 'This emails the finalized report as an attachment. It cannot be unsent.'}
        </p>

        {blockedSend && (
          <p className="mt-2 text-xs text-red-600 dark:text-red-400">
            Configure a Finance recipient before sending.
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={pending}
            className="apex-text-muted rounded-lg border border-[var(--border-secondary)] px-3 py-1.5 text-sm disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={pending || blockedSend}
            className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--text-inverse)] disabled:opacity-50"
          >
            {pending ? 'Working…' : kind === 'finalize' ? 'Finalize' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Fact({
  label,
  value,
  tone = 'normal',
}: {
  label: string;
  value: string;
  tone?: 'normal' | 'warn';
}) {
  return (
    <div>
      <dt className="apex-text-subtle text-[11px] uppercase tracking-wide">{label}</dt>
      <dd
        className={`mt-0.5 text-sm font-medium ${
          tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : 'apex-text'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}


const SETUP_LABEL: Record<string, string> = { POLICY: 'leave policy', CALENDAR: 'holiday calendar', BALANCE: 'leave balance' };

/**
 * Setup-pending leave that payroll could not settle (Phase 4). Shown BEFORE
 * finalizing, with exactly which days were left out and why, plus the people
 * whose employment record is too incomplete to place in the month.
 */
function UnresolvedSetupPanel({
  setup, review, ack, onAck, required,
}: {
  setup: UnresolvedSetup | null;
  review: Array<{ userId: string; name: string; employeeId: string | null; attendanceDays: number }>;
  ack: boolean;
  onAck: (v: boolean) => void;
  required: boolean;
}) {
  const items = setup?.items ?? [];
  if (items.length === 0 && review.length === 0) return null;
  return (
    <section aria-label="Unresolved leave setup" className="mt-4 space-y-3 rounded-lg border border-amber-300 p-3 text-sm">
      {items.length > 0 && setup && (
        <>
          <h3 className="font-semibold">
            {setup.employees} employee{setup.employees === 1 ? '' : 's'}, {setup.settlements} leave settlement{setup.settlements === 1 ? '' : 's'} not settled
          </h3>
          <p className="text-xs">{setup.statement} Their other attendance (present days, other leave and so on) is still counted.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs">
              <caption className="sr-only">Leave days left out of the totals</caption>
              <thead><tr className="text-left"><th className="py-1 pr-2">Employee</th><th className="pr-2">Reason</th><th className="pr-2">Days left out</th><th className="pr-2">Dates</th><th>Missing setup</th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.userId} className="border-t align-top">
                    <td className="py-1 pr-2">{i.name}{i.employeeId ? ` (${i.employeeId})` : ''}</td>
                    <td className="pr-2">Leave settlement pending</td>
                    <td className="pr-2">{i.excludedDayUnits}</td>
                    <td className="pr-2">{i.dates.join(', ')}</td>
                    <td>
                      {i.missingSetup.map((m) => SETUP_LABEL[m]).join(', ')}{' '}
                      <a className="underline" href={`/users/${i.userId}?tab=leaves`}>Resolve setup</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" checked={ack} onChange={(e) => onAck(e.target.checked)} className="mt-0.5" />
            <span>
              I have seen the days listed above. They were not counted as paid or unpaid in this report{required ? ' (required to finalize)' : ''}.
            </span>
          </label>
        </>
      )}
      {review.length > 0 && (
        <div>
          <h3 className="font-semibold">Employment record review</h3>
          <p className="text-xs">These people have attendance this month but their employment dates cannot place them in it. They are not counted in the totals.</p>
          <ul className="mt-1 list-disc pl-4 text-xs">{review.map((p) => <li key={p.userId}>{p.name}{p.employeeId ? ` (${p.employeeId})` : ''}: {p.attendanceDays} attendance day(s). <a className="underline" href={`/users/${p.userId}`}>Open profile</a></li>)}</ul>
        </div>
      )}
    </section>
  );
}

const RECONCILED_LABEL: Record<RegisterReconciliation['mismatches'][number]['field'], string> = {
  present: 'Present days',
  absent: 'Absent days',
  halfDays: 'Half days',
  leave: 'Leave days',
  unresolved: 'Unresolved days',
};

/**
 * Where this payroll summary and the monthly attendance register disagree
 * (P1-8). Information only: which counting rules payroll follows is a
 * pending decision, so nothing here changes either report.
 */
function RegisterReconciliationPanel({ reconciliation }: { reconciliation: RegisterReconciliation | null }) {
  if (!reconciliation || reconciliation.consistent) return null;
  const { mismatches, onlyInRegister, onlyInPayroll } = reconciliation;
  return (
    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200">
      <p className="flex items-start gap-1.5 font-medium">
        <AlertTriangle size={14} className="mt-px shrink-0" />
        The payroll summary and the monthly attendance register count some days differently.
      </p>
      <p className="mt-1">
        The two use different counting rules (for example, days still under review and annual leave). Which rules
        payroll should follow is pending a decision; check these rows before finalizing.
      </p>
      {mismatches.length > 0 && (
        <table className="mt-2 w-full text-left">
          <thead>
            <tr>
              <th className="py-1 pr-2 font-medium">Employee</th>
              <th className="py-1 pr-2 font-medium">Figure</th>
              <th className="py-1 pr-2 text-right font-medium">Register</th>
              <th className="py-1 text-right font-medium">Payroll</th>
            </tr>
          </thead>
          <tbody>
            {mismatches.map((m) => (
              <tr key={`${m.userId}-${m.field}`} className="border-t border-amber-200/60 dark:border-amber-900/40">
                <td className="py-1 pr-2">{m.name}</td>
                <td className="py-1 pr-2">{RECONCILED_LABEL[m.field]}</td>
                <td className="py-1 pr-2 text-right">{m.register}</td>
                <td className="py-1 text-right">{m.payroll}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(onlyInRegister.length > 0 || onlyInPayroll.length > 0) && (
        <p className="mt-2">
          {onlyInRegister.length} employee(s) appear only in the register and {onlyInPayroll.length} only in payroll.
        </p>
      )}
    </div>
  );
}
