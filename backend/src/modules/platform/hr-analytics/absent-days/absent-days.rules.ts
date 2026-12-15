/** Absent days to check: the small pure rules, testable without a database. */

export interface CutOffs {
  /** The last confirmed day per person (yyyy-MM-dd). */
  perUser: Map<string, string>;
  /** The latest of them: the cut-off for people with no data of their own. Null = no data imported yet. */
  company: string | null;
}

/** The later of two days (yyyy-MM-dd); either may be missing. */
export function laterDay(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a > b ? a : b;
}

/** The day after (yyyy-MM-dd). */
export function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The person's cut-off: their own, else the company's. */
export function cutOffFor(cut: CutOffs, userId: string): string | null {
  return cut.perUser.get(userId) ?? cut.company;
}

/** Why Apex counted the day as absent, in HR's words. */
export function absentDayText(status: string, reason: string | null): string {
  if (status === 'LWP') return 'No punch; unpaid after 3 days unreported';
  if (reason === 'NO_EVIDENCE_ON_WORKING_DAY') return 'No punch on a working day';
  return 'Absent';
}
