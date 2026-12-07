/**
 * What the workday controls offer right now, read from the same
 * ['workday-today'] payload WorkdayBar renders.
 *
 * This file restates no attendance rule. `readWorkdayView` is the state
 * WorkdayBar itself uses to pick its branch (WorkdayBar imports it), and
 * `workdayOffer` only maps each of WorkdayBar's branches to the actions that
 * branch shows. If WorkdayBar would not show Start Work, neither does the
 * phone prompt.
 */

export type WorkdayView = {
  session: any;
  status: string;
  startWorkAt: string | null;
  onLeaveToday: boolean;
  isStaleSession: boolean;
};

export function readWorkdayView(todayData: any, now: Date = new Date()): WorkdayView {
  const session = todayData?.session;
  const status: string = session?.status ?? 'OFFLINE';
  const startWorkAt = todayData?.firstStartTime ?? session?.startWorkAt ?? null;
  // Stale session: started on a previous calendar day and never closed.
  const sessionDate = startWorkAt ? new Date(startWorkAt).toDateString() : null;
  const isStaleSession =
    !!session &&
    !['LOGGED_OUT', 'OFFLINE', 'ON_LEAVE'].includes(status) &&
    sessionDate !== null &&
    sessionDate !== now.toDateString();
  return { session, status, startWorkAt, onLeaveToday: Boolean(todayData?.onLeaveToday), isStaleSession };
}

/**
 * The prompt states. Each maps to a WorkdayBar branch:
 *   start   -> the "Not started" / "Ready to start" branch (Start Work)
 *   working -> the WORKING branch (Break, End Day)
 *   onBreak -> the ON_BREAK branch (Resume Work only; End Day is not offered there)
 * Every other branch (stale session, on leave, auto-closed, day ended, the
 * retired IDLE state) gets no prompt.
 */
export type PromptState = 'start' | 'working' | 'onBreak';

export function workdayOffer(todayData: any, now: Date = new Date()): PromptState | null {
  if (!todayData) return null;
  const view = readWorkdayView(todayData, now);
  if (view.isStaleSession) return null;
  if (view.onLeaveToday && view.status === 'ON_LEAVE') return null;
  if (view.status === 'AUTO_CLOSED' || view.status === 'LOGGED_OUT' || view.status === 'IDLE') return null;
  if (!view.session || view.status === 'OFFLINE' || view.status === 'LOGGED_IN') return 'start';
  if (view.status === 'ON_BREAK') return 'onBreak';
  if (view.status === 'WORKING') return 'working';
  return null;
}

/**
 * When a working person gets the evening prompt. The workday payload carries
 * no shift end today, so this is the company-time fallback.
 */
export const EVENING_FALLBACK_COMPANY_TIME = '18:00';
