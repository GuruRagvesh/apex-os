'use client';

import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { shouldRetryTransientQuery, transientQueryRetryDelay, pollWhileHealthy } from '@apex/shared-auth';
import { workdayApi } from '@/lib/api';
import toast from 'react-hot-toast';
import { AlertTriangle, Coffee, LogIn, Timer, UsersRound } from 'lucide-react';
import { BreakModal } from './BreakModal';
import { MeetingChooser } from './MeetingChooser';
import { openQuickMeetingDetails, PENDING_QUICK_MEETINGS_KEY } from './quick-meeting-store';
import { QuickMeetingCountBadge, useQuickMeetingAttention } from './meeting-button-kit';
import { showMeetingOverlay } from './meeting-overlay-store';
import { EndDayModal } from './EndDayModal';
import { AutoCloseConsentModal } from './AutoCloseConsentModal';
import { PunchModal } from '../attendance/PunchModal';
import { useAttendanceV2 } from '../attendance/useAttendanceV2';
import { getMyAttendanceToday } from '../attendance/attendance-api';
import { todaySummary } from '../attendance/attendance-status';
import { readWorkdayView } from './workday-offer';
import { clearWorkdayActionRequest, isWorkdayActionRequestExpired, useWorkdayActionRequest } from './workday-action-request';

const STATUS_COLORS: Record<string, string> = {
  WORKING: 'bg-green-500',
  ON_BREAK: 'bg-orange-400',
  IDLE: 'bg-yellow-400',
  ON_LEAVE: 'bg-blue-500',
  LOGGED_OUT: 'bg-gray-400',
  OFFLINE: 'bg-gray-400',
  LOGGED_IN: 'bg-yellow-400',
};

function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/**
 * The hero variant keeps the workday state and its primary action together.
 * Other surfaces retain the compact, task-oriented bar they already use.
 */
export function WorkdayBar({ hero = false }: { hero?: boolean }) {
  const queryClient = useQueryClient();
  const [showBreakModal, setShowBreakModal] = useState(false);
  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [breakElapsed, setBreakElapsed] = useState(0);
  const [loading, setLoading] = useState<string | null>(null);
  // The end-of-day reminder comes back every 10 minutes after it is dismissed.
  const [consentDismissedAt, setConsentDismissedAt] = useState<number | null>(null);
  const [, setReminderTick] = useState(0);
  useEffect(() => {
    if (consentDismissedAt === null) return;
    const timer = setInterval(() => setReminderTick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, [consentDismissedAt]);
  const consentDismissed = consentDismissedAt !== null && Date.now() - consentDismissedAt < 10 * 60_000;
  const setConsentDismissed = (dismissed: boolean) => setConsentDismissedAt(dismissed ? Date.now() : null);
  // PE-4: when Attendance V2 punching is off this stays null forever and every
  // control below behaves exactly as it does today.
  const [punchType, setPunchType] = useState<'PUNCH_IN' | 'PUNCH_OUT' | null>(null);
  const { punchEnabled, isLoading: punchStatusLoading } = useAttendanceV2();

  // AE-1: today's official/provisional attendance, shown alongside the live
  // workday. Failing quietly is deliberate -- the workday controls must keep
  // working even if the evaluation layer is unavailable.
  const { data: todayAttendance } = useQuery({
    queryKey: ['my-attendance-today'],
    queryFn: getMyAttendanceToday,
    staleTime: 60_000,
    retry: shouldRetryTransientQuery,
    retryDelay: transientQueryRetryDelay,
  });
  const attendanceLine = todaySummary(todayAttendance);

  const { data: todayData, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    refetchInterval: pollWhileHealthy(60000),
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  // One reading of the payload, shared with the phone workday prompt so the
  // prompt offers exactly what this bar offers.
  const { session, status, startWorkAt, isStaleSession } = readWorkdayView(todayData);
  const totalBreakMinutes = (todayData as any)?.totalBreakMinutes ?? session?.totalBreakMinutes ?? 0;
  // Meeting time is reported independently and must not inflate focused work.
  const elapsedWorkMinutes = (todayData as any)?.focusedWorkMinutes ?? (todayData as any)?.elapsedWorkMinutes ?? 0;
  const breakLogs = session?.breakLogs ?? [];
  const onLeaveToday = (todayData as any)?.onLeaveToday;
  const leaveInfo = (todayData as any)?.leaveInfo;
  const needsAutoCloseConsent = (todayData as any)?.needsAutoCloseConsent ?? false;
  const autoCloseTime = (todayData as any)?.autoCloseTime ?? null;
  const openBreak = breakLogs.find((row: any) => !row.endAt) ?? null;

  // Live elapsed time (WORKING) and live break timer (ON_BREAK)
  useEffect(() => {
    if (!startWorkAt) { 
      setElapsed(0); 
      setBreakElapsed(0);
      return; 
    }
    const calc = () => {
      // TVA-001: Only use backend authoritative elapsed time + local diff since fetch
      const localDiffMins = dataUpdatedAt ? Math.floor((Date.now() - dataUpdatedAt) / 60000) : 0;
      
      const openBreak = breakLogs.find((b: any) => !b.endAt);
      if (openBreak?.startAt) {
        const currentBreakMins = Math.max(0, Math.floor((Date.now() - new Date(openBreak.startAt).getTime()) / 60000));
        setBreakElapsed(currentBreakMins);
      } else {
        setBreakElapsed(0);
      }

      if (status === 'WORKING') {
        setElapsed(elapsedWorkMinutes + Math.max(0, localDiffMins));
      } else {
        setElapsed(elapsedWorkMinutes);
      }
    };
    calc();
    const t = setInterval(calc, 10000);
    return () => clearInterval(t);
  }, [status, startWorkAt, elapsedWorkMinutes, breakLogs, dataUpdatedAt]);

  const localDiffMins = dataUpdatedAt ? Math.floor((Date.now() - dataUpdatedAt) / 60000) : 0;
  const liveTotalBreakMinutes = status === 'ON_BREAK' ? totalBreakMinutes + Math.max(0, localDiffMins) : totalBreakMinutes;
  const liveMeetingMinutes = ((todayData as any)?.meetingMinutes ?? 0)
    + (status === 'ON_BREAK' && openBreak?.breakType === 'MEETING' ? Math.max(0, localDiffMins) : 0);

  const handleStartWork = async () => {
    // The capability answer decides which path this is. Starting the day
    // through the legacy endpoint merely because the probe has not answered
    // yet would create a WorkSession with no punch evidence behind it -- the
    // exact outcome the flag exists to prevent.
    if (punchStatusLoading) {
      toast('Checking attendance settings…');
      return;
    }
    // With V2 on, starting the day IS a punch: the modal collects the photo and
    // location, and the server starts the workday inside the same transaction
    // that records the evidence.
    if (punchEnabled) {
      setPunchType('PUNCH_IN');
      return;
    }
    setLoading('start');
    try {
      await workdayApi.startWork();
      toast.success('Workday started!');
      refetch();
    } catch (err: any) { 
      toast.error(err?.message || 'Failed to start workday');
      refetch();
    }
    finally { setLoading(null); }
  };

  /**
   * Ends today's workday.
   *
   * With V2 on this becomes a punch out; otherwise it opens the existing End
   * Day modal untouched. The stale-session banner deliberately does NOT use
   * this: that session belongs to an earlier business date, and a punch out
   * only ever closes today's.
   */
  const openEndDay = () => {
    if (punchStatusLoading) {
      toast('Checking attendance settings…');
      return;
    }
    if (punchEnabled) {
      setPunchType('PUNCH_OUT');
      return;
    }
    setShowEndModal(true);
  };

  const handleResumeWork = async () => {
    setLoading('resume');
    try {
      if (status === 'AUTO_CLOSED') {
        await workdayApi.resumeAutoClosedWork();
      } else {
        await workdayApi.resumeWork();
      }
      toast.success('Resumed!');
      refetch();
    } catch (err: any) { 
      toast.error(err?.message || 'Failed to resume');
      refetch();
    }
    finally { setLoading(null); }
  };

  const handleEndBreak = async () => {
    setLoading('endBreak');
    try {
      if (openBreak?.breakType === 'MEETING' && openBreak?.meetingId) {
        await workdayApi.leaveMeetingV2(openBreak.meetingId);
        showMeetingOverlay();
        toast.success('Meeting recorded. Work resumed.');
        await refetch();
        return;
      }
      const result = await workdayApi.endBreak() as any;
      if (openBreak?.breakType === 'MEETING') {
        // A quick meeting: ask for its details now.
        await queryClient.invalidateQueries({ queryKey: PENDING_QUICK_MEETINGS_KEY });
        openQuickMeetingDetails();
      } else {
        toast.success(`Break ended — ${result?.durationMinutes ?? 0} min`);
      }
      await refetch();
    } catch (err: any) { 
      toast.error(err?.message || 'Failed to end break');
      await refetch();
    }
    finally { setLoading(null); }
  };

  const handleStartMeeting = () => setShowMeetingModal(true);
  // The Meeting button pulses while a quick meeting is waiting for its details.
  const { count: quickMeetingCount, pulseClass: meetingPulse } = useQuickMeetingAttention();

  // The phone workday prompt asks this bar to run one of its own actions, so
  // there is still exactly one place that starts, pauses or ends a workday.
  // Wait for the workday and the punch capability to be known; then run the
  // action only if this bar is offering it right now.
  const pendingRequest = useWorkdayActionRequest();
  const actionRequest = pendingRequest?.action ?? null;
  useEffect(() => {
    // An expired request is dropped unrun, even before the workday loads, so
    // a tap from long ago can never fire when Home is next opened.
    if (pendingRequest && isWorkdayActionRequestExpired(pendingRequest)) {
      clearWorkdayActionRequest();
      return;
    }
    if (!actionRequest || !todayData || punchStatusLoading || loading) return;
    clearWorkdayActionRequest();
    const offersStart = !isStaleSession && (!session || status === 'OFFLINE' || status === 'LOGGED_IN');
    const offersWorking = !isStaleSession && status === 'WORKING';
    const offersResume = !isStaleSession && status === 'ON_BREAK';
    if (actionRequest === 'start' && offersStart) void handleStartWork();
    else if (actionRequest === 'break' && offersWorking) setShowBreakModal(true);
    else if (actionRequest === 'endDay' && offersWorking) openEndDay();
    else if (actionRequest === 'resume' && offersResume) void handleEndBreak();
    else toast('Your workday changed. Check the current status and try again.');
    // The handlers are recreated every render; the request is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRequest, actionRequest, todayData, punchStatusLoading, loading]);

  // PE-4: rendered by whichever branch owns the button that opened it. Null
  // whenever Attendance V2 punching is off, so the legacy layout is identical.
  const attendanceBadge = attendanceLine ? (
    <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
      Today: {attendanceLine}
    </span>
  ) : null;

  const punchOverlay = punchType ? (
    <PunchModal
      type={punchType}
      // A punch finished on a phone (QR handoff) closes the modal without
      // onPunched, so closing also refreshes the shared workday state that the
      // ticket creation controls read.
      onClose={() => { setPunchType(null); refetch(); }}
      onPunched={() => { setPunchType(null); refetch(); }}
    />
  ) : null;

  const dotCls = `w-2.5 h-2.5 rounded-full flex-shrink-0 ${STATUS_COLORS[status] ?? 'bg-gray-400'}`;
  const workdayLabel = openBreak?.breakType === 'MEETING' ? 'In meeting' : openBreak?.breakType === 'CALL' ? 'On a call' : ({
    WORKING: 'Working', ON_BREAK: 'On break', IDLE: 'Paused', ON_LEAVE: 'On leave',
    LOGGED_OUT: 'Day ended', LOGGED_IN: 'Ready to start', AUTO_CLOSED: 'Auto-closed', OFFLINE: 'Not started',
  } as Record<string, string>)[status] ?? 'Not started';
  const punchInLabel = startWorkAt
    ? `Punched in ${new Date(startWorkAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : 'No punch-in today';
  const heroSummary = hero ? (
    <div className="apex-hero-workday-summary" role="status" aria-label="Today's workday">
      <div className="apex-hero-workday-primary">
        <span className={dotCls} aria-hidden="true" />
        <div>
          <span className="apex-hero-workday-eyebrow">Today’s workday</span>
          <strong>{workdayLabel}</strong>
        </div>
      </div>
      <span className="apex-hero-workday-metric"><Timer size={15} aria-hidden="true" />{formatMinutes(elapsed)}</span>
      <span className="apex-hero-workday-metric"><Coffee size={15} aria-hidden="true" />Break {formatMinutes(liveTotalBreakMinutes)}</span>
      <span className="apex-hero-workday-metric"><UsersRound size={15} aria-hidden="true" />Meeting {(todayData as any)?.meetingCount ?? 0} · {formatMinutes(liveMeetingMinutes)}</span>
      <span className="apex-hero-workday-punch"><LogIn size={15} aria-hidden="true" />{punchInLabel}</span>
    </div>
  ) : null;

  // ── Stale session: session from a previous day never closed ──────────────────
  if (isStaleSession) {
    const sessionDay = new Date(startWorkAt!).toLocaleDateString([], {
      weekday: 'short', month: 'short', day: 'numeric',
    });
    return (
      <>
        <div className="flex items-start gap-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-xl px-4 py-3 mb-4">
          <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              Workday from {sessionDay} was never closed
            </p>
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
              Your previous session is still open. End it now to keep your records accurate.
            </p>
          </div>
          <button
            onClick={() => setShowEndModal(true)}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg flex-shrink-0 transition-colors"
          >
            End Session
          </button>
        </div>
        {showEndModal && (
          <EndDayModal
            session={session}
            elapsedWorkMinutes={elapsed}
            totalBreakMinutes={liveTotalBreakMinutes}
            onClose={() => setShowEndModal(false)}
            onEnded={() => { setShowEndModal(false); refetch(); }}
          />
        )}
      </>
    );
  }

  if (onLeaveToday && status === 'ON_LEAVE') {
    return (
      <div className="flex items-center justify-between bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl px-4 py-3 mb-4">
        <div className="flex items-center gap-2">
          <span className={dotCls} />
          <span className="text-sm font-medium text-blue-700 dark:text-blue-300">
            On approved leave today
          </span>
          {leaveInfo?.type && (
            <span className="text-xs text-blue-500 dark:text-blue-400">· {leaveInfo.type}</span>
          )}
        </div>
      </div>
    );
  }

  if (status === 'AUTO_CLOSED') {
    return (
      <div className="flex items-center justify-between bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl px-4 py-3 mb-4">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0 bg-red-500" />
          <div>
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">
              Your workday was auto-closed due to inactivity.
            </p>
            <p className="text-xs text-red-600 dark:text-red-400 mt-0.5">
              Resume workday to continue working today?
            </p>
          </div>
        </div>
        <button
          onClick={handleResumeWork}
          disabled={loading === 'resume'}
          className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
        >
          {loading === 'resume' ? 'Resuming...' : 'Resume Workday'}
        </button>
      </div>
    );
  }

  if (status === 'LOGGED_OUT') {
    const isImpossible = session?.totalWorkMinutes != null && session.totalWorkMinutes > 16 * 60;
    return (
      <>
        <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 mb-4">
          <div className="flex items-center gap-2">
            <span className={dotCls} />
            <span className="text-sm text-gray-600 dark:text-gray-400">
              Workday ended {session?.logoutAt && `at ${new Date(session.logoutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
            </span>
            {attendanceBadge}
            {session?.totalWorkMinutes != null && !isImpossible && session.totalWorkMinutes > 0 && (
              <span className="text-xs text-gray-400 dark:text-gray-500">
                · {formatMinutes(session.totalWorkMinutes)} worked · {breakLogs.length} breaks
              </span>
            )}
            {isImpossible && (
              <span className="text-xs px-2 py-0.5 bg-red-100 text-red-700 rounded-md font-medium" title="Session may not have been closed correctly">
                Needs review
              </span>
            )}
            {session?.totalWorkMinutes == null && (
              <span className="text-xs px-2 py-0.5 bg-yellow-100 text-yellow-700 rounded-md font-medium">
                Not calculated
              </span>
            )}
          </div>
          <button
            onClick={handleStartWork}
            disabled={loading === 'start'}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
          >
            {loading === 'start' ? 'Starting...' : 'Start Work'}
          </button>
        </div>
        {punchOverlay}
      </>
    );
  }

  if (!session || status === 'OFFLINE') {
    return (
      <>
        <div className={hero ? 'apex-hero-workday-bar' : 'flex items-center justify-between bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 mb-4 shadow-sm'}>
          {hero ? heroSummary : (
            <div className="flex items-center gap-2">
              <span className={dotCls} />
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Not started</p>
                <p className="text-xs text-gray-400 dark:text-gray-500">Click to begin your workday</p>
              </div>
            </div>
          )}
          <button
            onClick={handleStartWork}
            disabled={loading === 'start'}
            className={hero ? 'apex-hero-workday-action' : 'flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50'}
          >
            {loading === 'start' ? 'Starting...' : 'Start Work'}
          </button>
        </div>
        {punchOverlay}
      </>
    );
  }

  if (status === 'LOGGED_IN') {
    return (
      <>
        <div className={hero ? 'apex-hero-workday-bar' : 'flex items-center justify-between bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-xl px-4 py-3 mb-4'}>
          {hero ? heroSummary : (
            <div className="flex items-center gap-2">
              <span className={dotCls} />
              <div>
                <p className="text-sm font-medium text-yellow-700 dark:text-yellow-300">Ready to start</p>
                <p className="text-xs text-yellow-600 dark:text-yellow-500">You're logged in — no work time is being tracked yet</p>
              </div>
            </div>
          )}
          <button
            onClick={handleStartWork}
            disabled={loading === 'start'}
            className={hero ? 'apex-hero-workday-action' : 'px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg disabled:opacity-50'}
          >
            {loading === 'start' ? 'Starting...' : 'Start Work'}
          </button>
        </div>
        {punchOverlay}
      </>
    );
  }

  if (status === 'ON_BREAK') {
    const isMeeting = openBreak?.breakType === 'MEETING';
    const breakTypeLabel = openBreak?.breakType === 'OTHER' && openBreak.note ? openBreak.note : openBreak?.breakType
      ? openBreak.breakType.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c: string) => c.toUpperCase())
      : null;
    const plannedMins = openBreak?.estimatedMinutes ?? null;
    return (
      <>
        <div className={hero ? 'apex-hero-workday-bar' : `flex items-center justify-between rounded-xl px-4 py-3 mb-4 border ${isMeeting ? 'bg-blue-50 border-blue-200' : 'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-800'}`}>
          {hero ? heroSummary : (
            <div className="flex items-center gap-2">
              <span className={dotCls} />
              <div>
                <p className={`text-sm font-medium ${isMeeting ? 'text-blue-800' : 'text-orange-700 dark:text-orange-300'}`}>
                  {isMeeting ? 'In Meeting' : `On Break${breakTypeLabel ? ` · ${breakTypeLabel}` : ''}`}
                </p>
                <p className={`text-xs ${isMeeting ? 'text-blue-600' : 'text-orange-500 dark:text-orange-400'}`}>
                  {breakElapsed > 0 ? `${breakElapsed} min so far` : 'Just started'}
                  {plannedMins && ` · ${plannedMins} min planned`}
                  {elapsed > 0 && ` · ${formatMinutes(elapsed)} worked today`}
                </p>
              </div>
            </div>
          )}
          <button
            onClick={handleEndBreak}
            disabled={loading === 'endBreak'}
            className={hero ? 'apex-hero-workday-action' : 'px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium rounded-lg disabled:opacity-50'}
          >
            {loading === 'endBreak' ? 'Ending...' : 'Resume Work'}
          </button>
        </div>
        {needsAutoCloseConsent && !consentDismissed && (
          <AutoCloseConsentModal
            autoCloseTime={autoCloseTime}
            onClose={() => { setConsentDismissed(true); refetch(); }}
          />
        )}
        {showMeetingModal && <MeetingChooser onClose={() => setShowMeetingModal(false)} onStarted={() => { setShowMeetingModal(false); refetch(); }} />}
      </>
    );
  }

  // IDLE only exists on sessions from before automatic idle detection was
  // retired: nothing creates it any more. Such a day continues through the
  // manual actions only (a break, whose end resumes eligible clocks under the
  // existing rules, or End Day); there is no Resume shortcut out of it.
  if (status === 'IDLE') {
    return (
      <>
        <div className="flex items-center justify-between bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-xl px-4 py-3 mb-4">
          <div className="flex items-center gap-2">
            <span className={dotCls} />
            <span className="text-sm font-medium text-yellow-700 dark:text-yellow-300">Paused</span>
            <span className="text-xs text-yellow-700/80 dark:text-yellow-300/80">Start and end a break to continue, or end your day.</span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleStartMeeting} disabled={!!loading} className={`relative px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 disabled:opacity-50 ${meetingPulse}`}>Meeting<QuickMeetingCountBadge count={quickMeetingCount} /></button>
            <button onClick={() => setShowBreakModal(true)} disabled={!!loading} className="px-3 py-1.5 bg-orange-500 text-white text-sm rounded-lg hover:bg-orange-600 disabled:opacity-50">Take Break</button>
            <button onClick={openEndDay} disabled={!!loading} className="px-3 py-1.5 bg-gray-500 text-white text-sm rounded-lg hover:bg-gray-600 disabled:opacity-50">End Day</button>
          </div>
        </div>
        {/* Take Break and End Day open their modals from this state too. */}
        {showBreakModal && (
          <BreakModal
            onClose={() => setShowBreakModal(false)}
            onBreakStarted={() => { setShowBreakModal(false); refetch(); }}
          />
        )}
        {showMeetingModal && <MeetingChooser onClose={() => setShowMeetingModal(false)} onStarted={() => { setShowMeetingModal(false); refetch(); }} />}
        {showEndModal && (
          <EndDayModal
            session={session}
            elapsedWorkMinutes={elapsed}
            totalBreakMinutes={liveTotalBreakMinutes}
            onClose={() => setShowEndModal(false)}
            onEnded={() => { setShowEndModal(false); refetch(); }}
          />
        )}
        {punchOverlay}
      </>
    );
  }

  // WORKING state
  return (
    <>
      <div className={hero ? 'apex-hero-workday-bar' : 'flex items-center justify-end bg-white dark:bg-gray-900 border border-green-200 dark:border-green-800 rounded-xl px-4 py-3 mb-4 shadow-sm'}>
        {hero && heroSummary}
        <div className="flex items-center gap-2">
          {!hero && <button
            onClick={handleStartMeeting}
            disabled={!!loading}
            className={`relative px-3 py-1.5 text-sm font-medium border border-blue-300 text-blue-700 rounded-lg hover:bg-blue-50 transition-colors disabled:opacity-50 ${meetingPulse}`}
          >
            Meeting<QuickMeetingCountBadge count={quickMeetingCount} />
          </button>}
          {!hero && <button
            onClick={() => setShowBreakModal(true)}
            disabled={!!loading}
            className="px-3 py-1.5 text-sm font-medium border border-orange-300 dark:border-orange-700 text-orange-600 dark:text-orange-400 rounded-lg hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors disabled:opacity-50"
          >
            Break
          </button>}
          <button
            onClick={openEndDay}
            disabled={!!loading}
            className={hero ? 'apex-hero-workday-action' : 'px-3 py-1.5 text-sm font-medium bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors disabled:opacity-50'}
          >
            End Day
          </button>
        </div>
      </div>

      {showBreakModal && (
        <BreakModal
          onClose={() => setShowBreakModal(false)}
          onBreakStarted={() => { setShowBreakModal(false); refetch(); }}
        />
      )}
      {showMeetingModal && <MeetingChooser onClose={() => setShowMeetingModal(false)} onStarted={() => { setShowMeetingModal(false); refetch(); }} />}
      {showEndModal && (
        <EndDayModal
          session={session}
          elapsedWorkMinutes={elapsed}
          totalBreakMinutes={liveTotalBreakMinutes}
          onClose={() => setShowEndModal(false)}
          onEnded={() => { setShowEndModal(false); refetch(); }}
        />
      )}
      {needsAutoCloseConsent && !consentDismissed && !showEndModal && (
        <AutoCloseConsentModal
          autoCloseTime={autoCloseTime}
          onClose={() => { setConsentDismissed(true); refetch(); }}
        />
      )}
      {punchOverlay}
    </>
  );
}
