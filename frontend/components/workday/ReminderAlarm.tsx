'use client';

/**
 * The workday reminder alarm: a break reminder that rings, and a completion
 * banner that appears once.
 *
 * Mounted once, globally, in the dashboard layout -- an alarm belongs on
 * screen wherever the employee happens to be, not only on a Workday-specific
 * page.
 *
 * EVERY CONTROL IS RENDERED FROM `presentation.actions`, which the server
 * already decided. There is no snooze duration typed into this file (5 and 10
 * are NOT written here anywhere -- a company running [4, 9] renders 4 and 9,
 * because the label and the duration both arrive already decided on each
 * action offer) and no eligibility recomputed locally. A second copy of that
 * logic in the browser is the one nobody tests against the real rules.
 *
 * DEDUPE IS BY presentationKey, never by reminder id alone -- see
 * reminder-presentation.ts's shouldPresent(). The map lives in a ref because
 * it is delivery bookkeeping, not something a re-render should reset.
 */

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Coffee, Sparkles, X } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useSocket } from '@/hooks/useSocket';
import { useDesktopNotifications } from '@/hooks/useDesktopNotifications';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { workdayStatusKeys } from '@/lib/workday-status-keys';
import {
  dismissReminder,
  endWorkdayFromReminder,
  getActiveReminders,
  reminderKeys,
  resumeFromReminder,
  snoozeReminder,
  stopAlarm,
  type ReminderActionResult,
} from './reminder-api';
import {
  actionsOf,
  describeReminderError,
  dedupeMapKey,
  groupReminders,
  hasAction,
  isStaleReminderError,
  shouldPresent,
  type ReminderPresentation,
} from './reminder-presentation';
import { playReminderSound } from './reminder-sound';

/**
 * The Workday bar's own status queries, invalidated after a Resume or End
 * Workday from the alarm so the bar updates exactly as its own actions
 * already do.
 *
 * The first two are PREFIX invalidations against workdayStatusKeys -- see
 * that module. 'attendance-v2-punch-status' stays a bare literal deliberately:
 * it is a company-wide deployment flag with no viewer in it at all (the
 * backend endpoint behind it takes no user parameter), so there is nothing to
 * scope and refreshing it after every viewer's action is harmless and correct.
 */
const WORKDAY_STATUS_KEYS = [
  workdayStatusKeys.attendanceTodayPrefix,
  workdayStatusKeys.todayPrefix,
  ['attendance-v2-punch-status'],
] as const;

export function ReminderAlarm() {
  const viewerId = useAuthStore((s) => s.user?.id) ?? null;
  const identityResolved = Boolean(viewerId);
  const queryClient = useQueryClient();
  const { notify } = useDesktopNotifications();
  const [failure, setFailure] = useState<string | null>(null);

  // reminderId -> the presentationKey last sounded and shown for it. In-memory
  // only, scoped to this page load: a genuine reload has forgotten whether the
  // employee heard the last ring, and re-sounding for a still-active obligation
  // is the safe default -- silently staying quiet because a key matched once in
  // a previous page life is how an alarm goes unheard.
  const presentedRef = useRef<Map<string, string>>(new Map());

  const active = useQuery({
    queryKey: reminderKeys.active(viewerId),
    queryFn: getActiveReminders,
    enabled: identityResolved,
    // The socket is the primary path; this is the safety net for a delivery it
    // missed -- a tab that was backgrounded when the emit went out, a
    // reconnect that landed between events.
    refetchInterval: 45_000,
    staleTime: 15_000,
  });

  useSocket({
    onWorkdayReminder: ({ reminder }) => {
      if (!viewerId) return;
      // Applied straight to the cache rather than triggering a refetch, so an
      // alarm renders the instant it is pushed instead of after a round trip.
      queryClient.setQueryData<ReminderPresentation[]>(
        reminderKeys.active(viewerId),
        (prev) => {
          const rest = (prev ?? []).filter((p) => p.reminderId !== reminder.reminderId);
          return [...rest, reminder];
        },
      );
    },
    onWorkdayReminderResolved: ({ reminderId }) => {
      if (!viewerId) return;
      dismissLocally(reminderId);
    },
  });

  const presentations = active.data ?? [];

  // Sound + desktop notification, exactly once per NEW presentationKey.
  useEffect(() => {
    for (const p of presentations) {
      const mapKey = dedupeMapKey(p);
      if (!shouldPresent(presentedRef.current.get(mapKey) ?? null, p)) continue;
      presentedRef.current.set(mapKey, p.presentationKey);
      playReminderSound(p.soundKey);
      // toastFallback is off deliberately: the dialog or banner below is
      // already this component's own visible, actionable surface, and a
      // generic toast alongside it would say the same thing twice.
      notify(p.presentationKey, p.title, { body: p.body, toastFallback: false });
    }
    // Prune ids no longer active, so this does not grow across a long session.
    const liveIds = new Set(presentations.map(dedupeMapKey));
    for (const id of Array.from(presentedRef.current.keys())) {
      if (!liveIds.has(id)) presentedRef.current.delete(id);
    }
  }, [presentations, notify]);

  function dismissLocally(reminderId: string) {
    if (!viewerId) return;
    queryClient.setQueryData<ReminderPresentation[]>(
      reminderKeys.active(viewerId),
      (prev) => (prev ?? []).filter((p) => p.reminderId !== reminderId),
    );
  }

  function refresh() {
    queryClient.invalidateQueries({ queryKey: reminderKeys.active(viewerId) });
  }

  function refreshWorkdayState() {
    for (const key of WORKDAY_STATUS_KEYS) queryClient.invalidateQueries({ queryKey: key });
  }

  /** Shared by every action except Resume/End Workday -- see those below. */
  function onSettled(result: ReminderActionResult, reminderId: string) {
    setFailure(null);
    dismissLocally(reminderId);
    refresh();
    toast.success(result.message);
  }

  /** A stale/gone reminder is dismissed the same as a success would be. */
  function onActionError(err: any, reminderId: string) {
    if (isStaleReminderError(err)) {
      dismissLocally(reminderId);
      refresh();
      return;
    }
    setFailure(describeReminderError(err));
  }

  const snooze = useMutation({
    mutationFn: (vars: { id: string; minutes: number }) => snoozeReminder(vars.id, vars.minutes),
    onSuccess: (res) => {
      // A snooze is not dismissed locally: the reminder is still active, only
      // pushed forward, so it stays on screen and refresh() picks up its new
      // dueAt and reset ring count.
      setFailure(null);
      refresh();
      toast.success(res.message);
    },
    onError: (err: any, vars) => onActionError(err, vars.id),
  });

  const stop = useMutation({
    mutationFn: (id: string) => stopAlarm(id),
    onSuccess: (res, id) => onSettled(res, id),
    onError: (err: any, id) => onActionError(err, id),
  });

  const resume = useMutation({
    mutationFn: (id: string) => resumeFromReminder(id),
    onSuccess: (res, id) => {
      onSettled(res, id);
      refreshWorkdayState();
    },
    // NOT dismissed locally on failure. The employee is still on break for
    // real; pretending otherwise here is the one thing this action must never
    // do. The dialog stays open so they can retry or use the workday bar.
    onError: (err: any) => setFailure(describeReminderError(err)),
  });

  const endWorkday = useMutation({
    mutationFn: (id: string) => endWorkdayFromReminder(id),
    onSuccess: (res, id) => {
      onSettled(res, id);
      refreshWorkdayState();
    },
    onError: (err: any) => setFailure(describeReminderError(err)),
  });

  const dismiss = useMutation({
    mutationFn: (id: string) => dismissReminder(id),
    onSuccess: (res, id) => onSettled(res, id),
    onError: (err: any, id) => onActionError(err, id),
  });

  if (!identityResolved) return null;

  const { breaks, completions } = groupReminders(presentations);
  const breakBusy = snooze.isPending || stop.isPending || resume.isPending;
  const completionBusy = endWorkday.isPending || dismiss.isPending;

  return (
    <>
      {breaks.map((p) => (
        <ModalPortal key={p.presentationKey}>
          <BreakAlarmDialog
            presentation={p}
            busy={breakBusy}
            failure={failure}
            onSnooze={(minutes) => snooze.mutate({ id: p.reminderId, minutes })}
            onStop={() => stop.mutate(p.reminderId)}
            onResume={() => resume.mutate(p.reminderId)}
          />
        </ModalPortal>
      ))}
      {completions.map((p) => (
        <CompletionBanner
          key={p.presentationKey}
          presentation={p}
          busy={completionBusy}
          failure={failure}
          onEndWorkday={() => endWorkday.mutate(p.reminderId)}
          onDismiss={() => dismiss.mutate(p.reminderId)}
        />
      ))}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The break alarm — modal, urgent, repeats until answered or the cycle ends
// ─────────────────────────────────────────────────────────────────────────────

function BreakAlarmDialog({
  presentation,
  busy,
  failure,
  onSnooze,
  onStop,
  onResume,
}: {
  presentation: ReminderPresentation;
  busy: boolean;
  failure: string | null;
  onSnooze: (minutes: number) => void;
  onStop: () => void;
  onResume: () => void;
}) {
  const snoozeOffers = actionsOf(presentation, 'SNOOZE');
  const canResume = hasAction(presentation, 'RESUME_WORK');
  const canStop = hasAction(presentation, 'STOP_ALARM');

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      role="alertdialog"
      aria-live="assertive"
    >
      <div
        className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-primary)' }}
      >
        <div
          className="px-5 py-4 flex items-center gap-3"
          style={{ backgroundColor: 'var(--color-warning-bg)' }}
        >
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ backgroundColor: 'var(--color-warning)' }}
          >
            <Coffee size={18} color="#ffffff" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {presentation.title}
            </h2>
          </div>
        </div>

        <div className="px-5 py-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {presentation.body}
          </p>

          {failure ? (
            <p role="alert" className="text-xs mt-3" style={{ color: 'var(--color-danger)' }}>
              {failure}
            </p>
          ) : null}

          <div className="mt-4 flex flex-col gap-2">
            {canResume ? (
              <button
                type="button"
                disabled={busy}
                onClick={onResume}
                className="w-full py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Resume work
              </button>
            ) : null}

            {/* One button per offered duration -- never a fixed 5/10. */}
            {snoozeOffers.length > 0 ? (
              <div className="flex gap-2">
                {snoozeOffers.map((offer) => (
                  <button
                    key={offer.snoozeMinutes}
                    type="button"
                    disabled={busy}
                    onClick={() => onSnooze(offer.snoozeMinutes as number)}
                    className="flex-1 py-2 rounded-xl text-sm font-medium border disabled:opacity-60"
                    style={{ borderColor: 'var(--border-primary)', color: 'var(--text-primary)' }}
                  >
                    {offer.label}
                  </button>
                ))}
              </div>
            ) : null}

            {canStop ? (
              <button
                type="button"
                disabled={busy}
                onClick={onStop}
                className="w-full py-2 rounded-xl text-sm font-medium disabled:opacity-60"
                style={{ color: 'var(--text-secondary)' }}
              >
                Stop alarm
              </button>
            ) : null}
          </div>

          {/* Says what Stop actually does. Silencing the alarm is not the same
              as ending the break, and the copy has to make that unmistakable. */}
          {canStop ? (
            <p className="text-xs mt-3 text-center" style={{ color: 'var(--text-secondary)' }}>
              Stop alarm silences this reminder. You stay on break until you
              resume work yourself.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The completion banner — friendly, one-shot, never an alarm
// ─────────────────────────────────────────────────────────────────────────────

function CompletionBanner({
  presentation,
  busy,
  failure,
  onEndWorkday,
  onDismiss,
}: {
  presentation: ReminderPresentation;
  busy: boolean;
  failure: string | null;
  onEndWorkday: () => void;
  onDismiss: () => void;
}) {
  const canEnd = hasAction(presentation, 'END_WORKDAY');
  const canDismiss = hasAction(presentation, 'DISMISS');
  const metrics = presentation.completion ?? null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[9998] w-80 rounded-2xl shadow-xl overflow-hidden"
      style={{ backgroundColor: 'var(--surface-card)', border: '1px solid var(--border-primary)' }}
      role="status"
    >
      <div className="px-4 py-3 flex items-start gap-3">
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ backgroundColor: 'var(--color-success-bg)' }}
        >
          <Sparkles size={16} style={{ color: 'var(--color-success)' }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {presentation.title}
          </p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {presentation.body}
          </p>
        </div>
        {canDismiss ? (
          <button
            type="button"
            disabled={busy}
            onClick={onDismiss}
            aria-label="Dismiss"
            className="flex-shrink-0 disabled:opacity-60"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X size={16} />
          </button>
        ) : null}
      </div>

      {/* Only what the server actually measured. No task counts, no streaks --
          nothing this subsystem was never given real data for. */}
      {metrics ? (
        <div
          className="px-4 py-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs"
          style={{ borderTop: '1px solid var(--border-primary)' }}
        >
          <Metric label="Office presence" value={metrics.officePresence} />
          <Metric label="Effective work" value={metrics.effectiveWork} />
          <Metric label="Break time" value={metrics.breakTime} />
          <Metric label="Breaks taken" value={String(metrics.breakCount)} />
        </div>
      ) : null}

      {failure ? (
        <p role="alert" className="text-xs px-4 pb-2" style={{ color: 'var(--color-danger)' }}>
          {failure}
        </p>
      ) : null}

      {canEnd ? (
        <div className="px-4 pb-3">
          <button
            type="button"
            disabled={busy}
            onClick={onEndWorkday}
            className="w-full py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            End workday
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ color: 'var(--text-secondary)' }}>{label}</div>
      <div className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {value}
      </div>
    </div>
  );
}
