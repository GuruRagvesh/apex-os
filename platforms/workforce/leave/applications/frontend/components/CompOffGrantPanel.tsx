'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Info } from 'lucide-react';
import { SearchableSelect, peopleBtn } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { usersApi } from '@apex/core-users/api';
import { compOffApi } from '../api';
import { shouldRetryTransientQuery, transientQueryRetryDelay } from '@apex/shared-auth';

const labelCls = 'mb-1.5 block text-[12px] font-semibold text-[var(--text-secondary)]';

const retryLeaveRead = (failureCount: number, error: unknown) =>
  failureCount < 2 && shouldRetryTransientQuery(failureCount, error);

/**
 * Manual comp off grant (HR/Admin).
 *
 * V1 is deliberately manual. Credits are NOT earned automatically from a
 * WorkSession, because management has not defined the qualifying work
 * duration — inventing one here would silently become policy.
 *
 * Every rule below is the server's. This form does not decide whether a day
 * qualifies, whether the caller is HR, or whether a credit already exists; it
 * collects three fields and reports what the server answered. The two refusals
 * worth naming are 422 (the source day is an ordinary working day) and 409
 * (this employee already holds a credit for that date).
 *
 * Rendered inside the Leave page's "Grant comp off" pop-up (board 7), which owns
 * the title and the × button; the Cancel / Grant credit row sits at its foot.
 */
export function CompOffGrantPanel({ onClose }: { onClose?: () => void }) {
  const qc = useQueryClient();
  const [employeeId, setEmployeeId] = useState('');
  const [earnedFromBusinessDate, setEarnedFromBusinessDate] = useState('');
  const [reason, setReason] = useState('');

  const {
    data: directory,
    isLoading: directoryLoading,
    isError: directoryFailed,
    refetch: refetchDirectory,
    isFetching: directoryFetching,
  } = useQuery({
    queryKey: ['users-directory'],
    queryFn: () => usersApi.getDirectory() as Promise<any[]>,
    staleTime: 5 * 60_000,
    retry: retryLeaveRead,
    retryDelay: transientQueryRetryDelay,
  });
  const people = Array.isArray(directory) ? directory : [];

  // Existing credits for the selected employee, so HR can see what is already
  // there before granting another.
  const {
    data: existing,
    isLoading: existingLoading,
    isError: existingFailed,
    refetch: refetchExisting,
    isFetching: existingFetching,
  } = useQuery({
    queryKey: ['comp-off-employee', employeeId],
    queryFn: () => compOffApi.forEmployee(employeeId) as Promise<any[]>,
    enabled: !!employeeId,
    retry: retryLeaveRead,
    retryDelay: transientQueryRetryDelay,
  });

  const grant = useMutation({
    mutationFn: () =>
      compOffApi.grant({ employeeId, earnedFromBusinessDate, reason }) as Promise<any>,
    onSuccess: () => {
      toast.success('Comp off credit granted');
      setEarnedFromBusinessDate('');
      setReason('');
      qc.invalidateQueries({ queryKey: ['comp-off-employee', employeeId] });
      qc.invalidateQueries({ queryKey: ['comp-off-mine'] });
    },
    onError: (err: any) => {
      const status = err?.response?.status;
      const detail = err?.response?.data?.message;
      if (status === 422) {
        toast.error(detail || 'That date is not a qualifying source day.');
      } else if (status === 409) {
        toast.error(detail || 'This employee already holds a credit for that date.');
      } else if (status === 403) {
        toast.error('Only HR can grant comp off.');
      } else {
        toast.error(detail || 'Could not grant the credit.');
      }
    },
  });

  const canSubmit =
    !!employeeId && !!earnedFromBusinessDate && reason.trim().length >= 5 && !grant.isPending;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-[12px] bg-[var(--bg-tertiary)] px-3 py-2 text-[12px]">
        <Info size={14} className="mt-px flex-shrink-0 text-[var(--accent-text)]" />
        <span className="text-[var(--text-secondary)]">
          The source day must be a Sunday, a 2nd or 4th Saturday, or an official holiday.
          Credits expire 30 days after the source date, and the soonest to expire are used
          first. Credits are never earned automatically.
        </span>
      </div>

      <div>
        <label htmlFor="comp-off-employee" className={labelCls}>Employee *</label>
        <SearchableSelect
          id="comp-off-employee"
          value={employeeId}
          onChange={(e) => setEmployeeId(e.target.value)}
          className="w-full"
          triggerClassName="apex-select"
          disabled={directoryLoading || directoryFailed}
        >
          <option value="">{directoryLoading ? 'Loading employees…' : 'Select an employee…'}</option>
          {people.map((p: any) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.employeeId ? ` (${p.employeeId})` : ''}
            </option>
          ))}
        </SearchableSelect>
        {directoryFailed && (
          <div className="ui-tone-yellow mt-2 flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-[12px]">
            <span>Employee directory unavailable.</span>
            <button type="button" onClick={() => refetchDirectory()} className="font-semibold underline" disabled={directoryFetching}>
              {directoryFetching ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        )}
        {!directoryLoading && !directoryFailed && people.length === 0 && (
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">No employees are available for this action.</p>
        )}
      </div>

      <div>
        <label htmlFor="comp-off-source-date" className={labelCls}>Source date (day worked) *</label>
        <input
          id="comp-off-source-date"
          type="date"
          value={earnedFromBusinessDate}
          onChange={(e) => setEarnedFromBusinessDate(e.target.value)}
          className="apex-input"
        />
      </div>

      <div>
        <label htmlFor="comp-off-reason" className={labelCls}>Reason *</label>
        <textarea
          id="comp-off-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="Why this credit is being granted"
          className="apex-textarea w-full"
        />
        {reason.length > 0 && reason.trim().length < 5 && (
          <p className="mt-1 flex items-center gap-1 text-[12px] text-[var(--color-danger)]">
            <AlertTriangle size={12} /> A reason is required.
          </p>
        )}
      </div>

      <div>
        <p className={labelCls}>Existing credits</p>
        {!employeeId && <p className="text-[14px] text-[var(--text-secondary)]">Pick an employee to see their credits.</p>}
        {employeeId && existingLoading && <p className="text-[14px] text-[var(--text-secondary)]">Checking existing credits…</p>}
        {employeeId && existingFailed && (
          <div className="ui-tone-yellow flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-[12px]">
            <span>Existing credits are unavailable. No zero count has been assumed.</span>
            <button type="button" onClick={() => refetchExisting()} className="font-semibold underline" disabled={existingFetching}>
              {existingFetching ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        )}
        {employeeId && !existingLoading && !existingFailed && Array.isArray(existing) && (
          <p className="text-[14px] text-[var(--text-secondary)]">
            {existing.length === 0 ? 'None yet' : `${existing.length} unexpired credit${existing.length === 1 ? '' : 's'} already available.`}
          </p>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:items-center sm:justify-end">
        {onClose && (
          <button type="button" onClick={onClose} disabled={grant.isPending} className={peopleBtn.outline}>
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={() => grant.mutate()}
          disabled={!canSubmit}
          className={peopleBtn.primary}
        >
          <Check size={16} />
          {grant.isPending ? 'Granting…' : 'Grant credit'}
        </button>
      </div>
    </div>
  );
}
