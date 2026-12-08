'use client';

import { useEffect, useId, useState } from 'react';
import { CorrectionScreenshotPicker } from './CorrectionScreenshots';
import { Select } from '@apex/shared-ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createRegularization,
  getMyCorrectionUsage,
  type AttendanceCorrectionConcern,
  type CorrectionUsage,
} from './regularization-api';
import { concernNeedsTime } from './correction-suggestion';

/**
 * Raise a correction for one date (AR-1).
 *
 * Deliberately narrow: the employee proposes what they believe the correct
 * punch times were and says why. Nothing here edits the recorded evidence —
 * the raw punch record stays exactly as the device reported it, and an approved
 * correction sits alongside it.
 */

const TYPES: Array<{ value: AttendanceCorrectionConcern; label: string; hint: string }> = [
  { value: 'MISSING_PUNCH_IN', label: 'Missing Punch In', hint: 'Your start punch was not recorded.' },
  { value: 'MISSING_PUNCH_OUT', label: 'Missing Punch Out', hint: 'Your final punch was not recorded.' },
  { value: 'WRONG_PUNCH_IN', label: 'Wrong Punch In', hint: 'The recorded start time is incorrect.' },
  { value: 'WRONG_PUNCH_OUT', label: 'Wrong Punch Out', hint: 'The recorded end time is incorrect.' },
  { value: 'INCORRECT_ATTENDANCE_STATUS', label: 'Incorrect Attendance Status', hint: 'The final attendance label needs review.' },
];

const LIMIT_REACHED = 'Limit reached this month';

/** Punch types share one monthly bucket; attendance status has its own. */
function limitReached(value: AttendanceCorrectionConcern, usage?: CorrectionUsage): boolean {
  if (!usage) return false;
  const bucket = value === 'INCORRECT_ATTENDANCE_STATUS' ? usage.status : usage.punch;
  return bucket.used >= bucket.limit;
}

/** 'HH:mm' on a business date -> an ISO instant in the browser's zone. */
function toInstant(businessDate: string, hhmm: string): string | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const d = new Date(`${businessDate}T00:00:00`);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}

export function RequestCorrectionForm({
  businessDate,
  allowScreenshots = false,
  historicalRecord = false,
  suggested,
  onDone,
  onCancel,
}: {
  businessDate: string;
  allowScreenshots?: boolean;
  historicalRecord?: boolean;
  /** The type that matches the day's problem (correction-suggestion.ts); the form opens on it. */
  suggested?: AttendanceCorrectionConcern;
  onDone: () => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const [concern, setConcern] = useState<AttendanceCorrectionConcern>(historicalRecord ? 'INCORRECT_ATTENDANCE_STATUS' : suggested ?? 'MISSING_PUNCH_IN');
  const [punchIn, setPunchIn] = useState('');
  const [punchOut, setPunchOut] = useState('');
  const [reason, setReason] = useState('');
  const [screenshots, setScreenshots] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const choices = historicalRecord ? TYPES.filter(type => type.value === 'INCORRECT_ATTENDANCE_STATUS') : TYPES;
  const selected = choices.find((t) => t.value === concern);
  const needsTime = concernNeedsTime(concern);
  const showPunchIn = needsTime === 'in';
  const showPunchOut = needsTime === 'out';
  const timeMissing = (showPunchIn && !punchIn) || (showPunchOut && !punchOut);
  const ids = useId();
  // The limit is counted by the month of the corrected date, not of submission.
  const usageMonth = businessDate.slice(0, 7);
  // Hidden while loading or on error: the server still enforces the limit.
  const usage = useQuery({ queryKey: ['my-correction-usage', usageMonth], queryFn: () => getMyCorrectionUsage(usageMonth), retry: false });
  const monthName = new Date(Number(usageMonth.slice(0, 4)), Number(usageMonth.slice(5, 7)) - 1, 1).toLocaleString('en-GB', { month: 'long' });
  const selectedLimited = limitReached(concern, usage.data);
  // If the opening type is used up, move to the first type that is still open.
  useEffect(() => {
    if (!limitReached(concern, usage.data)) return;
    const open = choices.find((t) => !limitReached(t.value, usage.data));
    if (open) setConcern(open.value);
  }, [usage.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const mutation = useMutation({
    mutationFn: () =>
      createRegularization({
        businessDate,
        concern,
        reason: reason.trim(),
        requestedPunchIn: showPunchIn ? toInstant(businessDate, punchIn) : null,
        requestedPunchOut: showPunchOut ? toInstant(businessDate, punchOut) : null,
      }, screenshots),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['my-correction-usage'] });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-regularizations'] });
      onDone();
    },
    onError: (err: any) => {
      setError(err?.response?.data?.message ?? 'The request could not be submitted.');
    },
  });

  // A missing or wrong punch needs the time it should have been; reviewers cannot approve a blank.
  const canSubmit = reason.trim().length >= 5 && !timeMissing && !selectedLimited && !mutation.isPending;

  return (
    <div className="mt-4 rounded-lg border border-[var(--border-secondary)] p-4">
      <h4 className="apex-text text-sm font-semibold">Request a correction</h4>
      <p className="apex-text-muted mt-0.5 text-xs">
        Your reporting manager reviews this first, then HR. Your recorded punches are
        not changed — an approved correction is recorded alongside them.
      </p>
      {historicalRecord && <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-800">This is a preserved historical record. Your request will open a review; it will not directly replace the stored attendance.</p>}

      {usage.data && <div className="mt-3 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-sunken)] px-3 py-2 text-xs">
        <span className="apex-text-muted">Used in {monthName}</span>
        <span className="apex-text"><b className="text-[var(--accent-text)]">{usage.data.punch.used} of {usage.data.punch.limit}</b> punch · <b className="text-[var(--accent-text)]">{usage.data.status.used} of {usage.data.status.limit}</b> status</span>
      </div>}

      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor={`${ids}-type`} className="apex-text-subtle text-[11px] uppercase tracking-wide">
            What needs correcting
          </label>
          <Select
            id={`${ids}-type`}
            aria-describedby={selected ? `${ids}-type-hint` : undefined}
            className="mt-1"
            triggerClassName="apex-input"
            value={concern}
            onChange={(e) => setConcern(e.target.value as AttendanceCorrectionConcern)}
          >
            {choices.map((t) => {
              const full = limitReached(t.value, usage.data);
              return (
                <option key={t.value} value={t.value} disabled={full}>
                  {full ? `${t.label} · ${LIMIT_REACHED}` : t.label}
                </option>
              );
            })}
          </Select>
          {selected && <p id={`${ids}-type-hint`} className={`mt-1 text-xs ${selectedLimited ? 'text-amber-800' : 'apex-text-subtle'}`}>{selectedLimited ? LIMIT_REACHED : selected.hint}</p>}
        </div>

        {(showPunchIn || showPunchOut) && <div className="grid grid-cols-2 gap-3">
          {showPunchIn &&
          <div>
            <label htmlFor={`${ids}-in`} className="apex-text-subtle text-[11px] uppercase tracking-wide">
              Correct punch-in time
            </label>
            <input
              id={`${ids}-in`}
              type="time"
              required
              aria-required="true"
              aria-describedby={`${ids}-time-hint`}
              className="apex-input mt-1"
              value={punchIn}
              onChange={(e) => setPunchIn(e.target.value)}
            />
          </div>
          }
          {showPunchOut &&
          <div>
            <label htmlFor={`${ids}-out`} className="apex-text-subtle text-[11px] uppercase tracking-wide">
              Correct punch-out time
            </label>
            <input
              id={`${ids}-out`}
              type="time"
              required
              aria-required="true"
              aria-describedby={`${ids}-time-hint`}
              className="apex-input mt-1"
              value={punchOut}
              onChange={(e) => setPunchOut(e.target.value)}
            />
          </div>
          }
          <p id={`${ids}-time-hint`} className={`col-span-2 text-xs ${timeMissing ? 'text-amber-800' : 'apex-text-subtle'}`}>
            {timeMissing ? 'Enter the time to submit this request.' : 'The time you actually started or finished.'}
          </p>
        </div>}

        <div>
          <label htmlFor={`${ids}-reason`} className="apex-text-subtle text-[11px] uppercase tracking-wide">
            Reason
          </label>
          <textarea
            id={`${ids}-reason`}
            className="apex-input mt-1"
            rows={3}
            value={reason}
            placeholder="Explain what happened, e.g. the browser crashed before I could punch out."
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        {allowScreenshots && <CorrectionScreenshotPicker files={screenshots} onChange={setScreenshots} disabled={mutation.isPending} />}

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="apex-text-muted rounded-lg border border-[var(--border-secondary)] px-3 py-1.5 text-sm"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
            disabled={!canSubmit}
            className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--text-inverse)] disabled:opacity-50"
          >
            {mutation.isPending ? 'Submitting…' : 'Submit request'}
          </button>
        </div>
      </div>
    </div>
  );
}
