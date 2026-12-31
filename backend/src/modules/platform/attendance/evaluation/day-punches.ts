type Punch = { id: string; type: string; serverOccurredAt: Date };
type Session = { startWorkAt: Date | null; logoutAt: Date | null; autoClosed: boolean };

/** First punch-in and final punch-out of one day. Punches must be in time order. */
export function dayPunches<P extends Punch>(evidence: P[]): { punchIn: P | null; punchOut: P | null } {
  const punchIn = evidence.find((e) => e.type === 'PUNCH_IN') ?? null;
  // The day's departure is the final punch-out, and only when nothing was
  // punched in after it: a later punch-in means the real departure is unknown.
  const lastIn = [...evidence].reverse().find((e) => e.type === 'PUNCH_IN') ?? null;
  const lastOut = [...evidence].reverse().find((e) => e.type === 'PUNCH_OUT') ?? null;
  const punchOut = lastOut && (!lastIn || lastOut.serverOccurredAt > lastIn.serverOccurredAt) ? lastOut : null;
  return { punchIn, punchOut };
}

/** Start Work and End Work times of one day. Sessions must be in creation order. */
export function sessionTimes(sessions: Session[]): { in: Date | null; out: Date | null } {
  const last = sessions[sessions.length - 1];
  return {
    in: sessions.find((s) => !!s.startWorkAt)?.startWorkAt ?? null,
    // The 21:00 auto-close is never a real departure.
    out: last?.logoutAt && !last.autoClosed ? last.logoutAt : null,
  };
}

/** Whether Start Work sessions are attendance evidence on this day (`from`: the first day photo punches were compulsory). */
export function sessionEvidenceOn(businessDate: string, from: unknown): 'COUNTS' | 'NOT_EVIDENCE' | 'REVIEW' {
  if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return 'REVIEW';
  return businessDate < from ? 'COUNTS' : 'NOT_EVIDENCE';
}
