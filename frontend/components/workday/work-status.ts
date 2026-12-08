/**
 * The person's current work status as the header shows it, read from the same ['workday-today'] payload as the workday
 * controls. A meeting is a pause: session status ON_BREAK with an open break of type MEETING, so it is checked first.
 */
export type WorkStatusKind = 'working' | 'break' | 'meeting' | 'neutral';

const NEUTRAL_LABELS: Record<string, string> = {
  IDLE: 'Idle', ON_LEAVE: 'On leave', LOGGED_OUT: 'Day ended', AUTO_CLOSED: 'Auto-closed', LOGGED_IN: 'Ready to start',
};

/** `label` is null until the status is known. */
export function readWorkStatus(todayData: any): { kind: WorkStatusKind; label: string | null } {
  if (!todayData) return { kind: 'neutral', label: null };
  const session = todayData.session;
  if (session?.status === 'WORKING') return { kind: 'working', label: 'Working' };
  if (session?.status === 'ON_BREAK') {
    const openBreak = session.breakLogs?.find((row: any) => !row.endAt);
    if (openBreak?.breakType === 'MEETING') return { kind: 'meeting', label: 'In meeting' };
    // A call is a break type (owner, 8 Dec 2026), shown by its own name.
    return { kind: 'break', label: openBreak?.breakType === 'CALL' ? 'On a call' : 'On break' };
  }
  return { kind: 'neutral', label: NEUTRAL_LABELS[session?.status] ?? 'Not started' };
}
