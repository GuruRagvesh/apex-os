import { presentDay, type StatusPresentation } from '@/components/attendance-v2/status-presentation';
import type { MyAttendanceDayV2 } from '@/components/attendance-v2/my-attendance-v2-api';
import { readWorkdayView } from '../workday-offer';

/**
 * What the workday widget shows, worked out from the shared ['workday-today']
 * answer and today's attendance. Nothing here counts up: every figure is
 * recalculated from the server's timestamps and stored minutes for the moment
 * asked about, so sleep, a background tab or a theme change cannot shift it.
 */

const ms = (value: string | Date | null | undefined) => (value ? new Date(value).getTime() : NaN);

function openSession(today: any) {
  const session = today?.session;
  const running = ['WORKING', 'ON_BREAK'].includes(session?.status) && session.startWorkAt && !session.logoutAt;
  return running ? session : null;
}

/**
 * Seconds worked today at `now`. Same rule as calculateWorkdayRuntime on the
 * server and the Home workday bar: stored break and meeting minutes come off,
 * and an open break or meeting holds the timer where it stood.
 * `readAt` is when the answer arrived; if this computer's clock is off by
 * minutes, the server's own total wins.
 */
export function workedSeconds(today: any, now: number, readAt: number): number {
  const total = today?.focusedWorkMinutes ?? today?.elapsedWorkMinutes ?? 0;
  const live = openSession(today);
  if (!live) return total * 60;
  const sessions: any[] = today.allSessions?.length ? today.allSessions : [live];
  const earlier = sessions.filter((s) => s.id !== live.id).reduce((sum, s) => sum + (s.totalWorkMinutes ?? 0), 0);
  const meetings = sessions.flatMap((s) => s.breakLogs ?? [])
    .filter((b) => b.breakType === 'MEETING' && b.source !== 'MEETING_CANCELLED' && b.endAt)
    .reduce((sum, b) => sum + (b.durationMinutes ?? Math.floor((ms(b.endAt) - ms(b.startAt)) / 60000)), 0);
  const pause = live.breakLogs?.find((b: any) => !b.endAt);
  const at = (moment: number) => {
    const running = ((pause ? ms(pause.startAt) : moment) - ms(live.startWorkAt)) / 1000;
    return (earlier - meetings - (live.totalBreakMinutes ?? 0)) * 60 + running;
  };
  const clockOff = total - Math.floor(at(readAt) / 60);
  return Math.max(0, Math.floor(at(now) + (Math.abs(clockOff) > 1 ? clockOff * 60 : 0)));
}

/** Break minutes today at `now`, meetings excluded, including a break still running. */
export function breakMinutes(today: any, now: number, readAt: number): number {
  const total = today?.totalBreakMinutes ?? 0;
  const pause = openSession(today)?.breakLogs?.find((b: any) => !b.endAt);
  if (!pause || pause.breakType === 'MEETING') return total;
  return total + Math.max(0, Math.floor((now - readAt) / 60000));
}

/** 00:00:00, and simply longer hours past 99. */
export function formatClock(seconds: number): string {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatBreak(minutes: number): string {
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

/** Hours and minutes only, for a break, meeting or call and the work held during it (owner, 15 Dec 2026): 6m, 1h 05m. */
export function formatShort(minutes: number): string {
  const whole = Math.max(0, Math.floor(minutes));
  return whole >= 60 ? `${Math.floor(whole / 60)}h ${String(whole % 60).padStart(2, '0')}m` : `${whole}m`;
}

export type PauseKind = 'break' | 'meeting' | 'call';

/** The break, meeting or call running now, and how long it has run at `now`. */
export function openPause(today: any, now: number): { kind: PauseKind; minutes: number } | null {
  const session = today?.session;
  if (session?.status !== 'ON_BREAK') return null;
  const pause = session.breakLogs?.find((b: any) => !b.endAt);
  if (!pause) return null;
  const kind: PauseKind = pause.breakType === 'MEETING' ? 'meeting' : pause.breakType === 'CALL' ? 'call' : 'break';
  const started = ms(pause.startAt);
  return { kind, minutes: Number.isNaN(started) ? 0 : Math.max(0, Math.floor((now - started) / 60000)) };
}

const DAY_OFF: Record<string, string> = { ABSENT: 'Absent', LEAVE: 'Leave', LWP: 'Leave', HOLIDAY: 'Holiday', WEEKLY_OFF: 'Weekly Off' };

/**
 * The colour attendance gives this day, or null when it has not decided.
 * "Needs review" and "Regularized" are not shown here, so a regularized day
 * keeps the colour of its own outcome and a day under review stays neutral.
 */
export function attendanceLook(day: MyAttendanceDayV2 | undefined): StatusPresentation | null {
  if (!day?.outcome || day.outcome === 'UNRESOLVED' || day.outcome === 'EXEMPT') return null;
  return presentDay({
    ...day,
    isInProgress: false,
    // An open day counts as Present, or Late, until it closes.
    outcome: day.outcome === 'IN_PROGRESS' ? 'PRESENT' : day.outcome,
    modifiers: day.modifiers.filter((m) => m !== 'REGULARIZED'),
  });
}

export type WidgetFace =
  | { kind: 'timer' }
  | { kind: 'status'; text: string; color: string | null };

/** The timer, or the day's status when there is no work to time. Not having punched in yet is never "Absent". */
export function widgetFace(today: any, day: MyAttendanceDayV2 | undefined): WidgetFace {
  if (readWorkdayView(today).startWorkAt) return { kind: 'timer' };
  const off = day?.outcome ? DAY_OFF[day.outcome] : undefined;
  if (off) return { kind: 'status', text: off, color: attendanceLook(day)?.color ?? null };
  return { kind: 'status', text: today ? 'Not started' : 'Loading…', color: null };
}
