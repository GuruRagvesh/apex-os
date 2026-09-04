/**
 * Attendance turbulence — the classification, with no database attached.
 *
 * WHY THIS IS A SEPARATE FILE
 *
 * The runner reads production. Nothing that reads production should also be
 * the place where the interesting decisions live, because then the decisions
 * can only be checked by pointing the thing at production and squinting at the
 * output. Everything here is a function of its arguments and is exercised by
 * the unit suite; the runner is a thin loop that fetches rows and calls in.
 *
 * WHAT THIS STAGE IS NOT
 *
 * It is not the new evaluator. It does not apply the 09:30/10:30/11:30/14:00
 * ladder, it does not compute penalty units, and it never says what a day
 * SHOULD have been under a policy that has not been approved yet. It reports
 * what the current system actually stored, and where that is internally
 * inconsistent or impossible. Anything else would mix "we have a bug" with "we
 * changed our mind", and those need different remedies.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Severity and remediation
// ─────────────────────────────────────────────────────────────────────────────

export type Severity = 'P0' | 'P1' | 'P2';

/**
 * How a class of discrepancy may be put right.
 *
 * Deliberately an enum rather than free text: a remediation strategy is a
 * decision the business signs off once per class, and letting each finding
 * carry its own prose is how a repair nobody approved ends up being run.
 */
export type Remediation =
  /** Schema/representation change. No row is wrong; the column type is. */
  | 'MIGRATE_REPRESENTATION'
  /** Re-evaluate under the CURRENT policy once the bug is fixed. Open months only. */
  | 'REEVALUATE_OPEN_MONTH'
  /** Report only. The month is sealed; Finance decides whether to reopen. */
  | 'DISCREPANCY_REPORT_ONLY'
  /** A human must look at each one; there is no safe bulk rule. */
  | 'HR_REVIEW_EACH'
  /** Fill in missing master data before anything downstream can be trusted. */
  | 'BACKFILL_MASTER_DATA'
  /** Config divergence: pick one source of truth, in a new policy version. */
  | 'RESOLVE_POLICY_CONFLICT'
  /** Nothing to repair; recorded so the count is explainable next time. */
  | 'NO_ACTION_EXPECTED';

export interface DiscrepancyClass {
  key: string;
  title: string;
  severity: Severity;
  remediation: Remediation;
  /** What the count actually means, so a number is never read as something else. */
  meaning: string;
}

export const DISCREPANCY_CLASSES: DiscrepancyClass[] = [
  {
    key: 'FLOAT_LEAVE_UNITS',
    title: 'Leave deduction stored as floating point',
    severity: 'P0',
    remediation: 'MIGRATE_REPRESENTATION',
    meaning:
      'Rows whose leaveDeducted/lwpDeducted cannot be expressed exactly in sixths. ' +
      'A count of zero does NOT mean the column is safe — it means no value has ' +
      'drifted YET.',
  },
  {
    key: 'LATE_EXEMPTED_SUPPRESSION',
    title: 'Late arrival recorded but exempted',
    severity: 'P0',
    remediation: 'REEVALUATE_OPEN_MONTH',
    meaning:
      'Employee-days with lateMinutes > 0 whose stored status is LATE_EXEMPTED. ' +
      'The lateness was measured and then discarded by policy configuration.',
  },
  {
    key: 'OUTSIDE_EMPLOYMENT_WINDOW',
    title: 'Attendance recorded outside the employment window',
    severity: 'P0',
    remediation: 'HR_REVIEW_EACH',
    meaning:
      'Employee-days before joiningDate or after lastWorkingDate. An ABSENT here ' +
      'is a day the person was not employed.',
  },
  {
    key: 'MISSING_JOINING_DATE',
    title: 'Employee has no joining date',
    severity: 'P0',
    remediation: 'BACKFILL_MASTER_DATA',
    meaning:
      'Active employees with joiningDate null. Eligibility cannot be checked for ' +
      'them at all, so OUTSIDE_EMPLOYMENT_WINDOW under-reports by this much.',
  },
  {
    key: 'IMPOSSIBLE_PRESENCE',
    title: 'Punch out at or before punch in',
    severity: 'P0',
    remediation: 'HR_REVIEW_EACH',
    meaning: 'Presence span is zero or negative. Cannot be a real day.',
  },
  {
    key: 'IMPLAUSIBLE_PRESENCE',
    title: 'Presence span beyond any plausible day',
    severity: 'P1',
    remediation: 'HR_REVIEW_EACH',
    meaning:
      'Span over the plausibility ceiling. Usually a missing punch out that was ' +
      'later closed against the wrong day.',
  },
  {
    key: 'MISSING_PUNCH_IN',
    title: 'Working day with no punch in',
    severity: 'P1',
    remediation: 'HR_REVIEW_EACH',
    meaning: 'Excludes leave, holiday and weekly-off days, which legitimately have none.',
  },
  {
    key: 'MISSING_PUNCH_OUT',
    title: 'Working day with no punch out',
    severity: 'P1',
    remediation: 'HR_REVIEW_EACH',
    meaning: 'Excludes leave, holiday and weekly-off days.',
  },
  {
    key: 'DUPLICATE_PUNCH_EVIDENCE',
    title: 'More than one raw punch of the same type on one business date',
    severity: 'P1',
    remediation: 'NO_ACTION_EXPECTED',
    meaning:
      'EXPECTED, not a fault: the raw ledger is append-only and earliest-IN/' +
      'latest-OUT selection is the point. Counted so the volume is known before ' +
      'offline sync multiplies it.',
  },
  {
    key: 'BUSINESS_DATE_MISMATCH',
    title: 'Evidence business date disagrees with its own timestamp',
    severity: 'P0',
    remediation: 'HR_REVIEW_EACH',
    meaning:
      'The stored businessDate is not the company date of serverOccurredAt. A ' +
      'day-boundary or timezone fault, and it moves attendance between months.',
  },
  {
    key: 'APPROVED_CORRECTION_WITHOUT_DECISION_TIME',
    title: 'HR-approved correction with no decision timestamp',
    severity: 'P1',
    remediation: 'HR_REVIEW_EACH',
    meaning:
      'Ordering between corrections is undefined for these, so which one is ' +
      'authoritative cannot be answered from the data.',
  },
  {
    key: 'LEAVE_WITH_PUNCHES',
    title: 'Day classified as leave but punches exist',
    severity: 'P1',
    remediation: 'HR_REVIEW_EACH',
    meaning: 'Either the leave or the attendance is wrong; the data does not say which.',
  },
  {
    key: 'SETTLED_MONTH_MUTATED',
    title: 'Row updated after its month was finalized or sent',
    severity: 'P0',
    remediation: 'DISCREPANCY_REPORT_ONLY',
    meaning:
      'updatedAt later than the month close. If this is non-zero the settlement ' +
      'guard has been bypassed by some path, and Finance received a figure that ' +
      'later changed.',
  },
  {
    key: 'MISSING_SOURCE_FINGERPRINT',
    title: 'Evaluated row with no source fingerprint',
    severity: 'P2',
    remediation: 'NO_ACTION_EXPECTED',
    meaning:
      'Shadow comparison cannot tell "inputs unchanged" for these. Pre-dates the ' +
      'fingerprint, most likely.',
  },
  {
    key: 'AMBIGUOUS_EMPLOYMENT_CLASSIFICATION',
    title: 'Employment category cannot be derived',
    severity: 'P1',
    remediation: 'BACKFILL_MASTER_DATA',
    meaning:
      'Neither employmentType nor probationPeriod resolves to CONFIRMED, ' +
      'PROBATION, INTERN or CONSULTANT. Leave accrual cannot be computed for them.',
  },
  {
    key: 'REQUIRED_HOURS_DIVERGENCE',
    title: 'Shift and attendance policy disagree on required minutes',
    severity: 'P1',
    remediation: 'RESOLVE_POLICY_CONFLICT',
    meaning:
      'Active shift policies whose minimumWorkingMinutes differs from their ' +
      'parent attendance policy. The shift silently wins today.',
  },
];

export function classByKey(key: string): DiscrepancyClass {
  const found = DISCREPANCY_CLASSES.find((c) => c.key === key);
  if (!found) throw new Error(`Unknown discrepancy class: ${key}`);
  return found;
}

// ─────────────────────────────────────────────────────────────────────────────
// The sixths question
// ─────────────────────────────────────────────────────────────────────────────

export const UNITS_PER_DAY = 6;

/**
 * Can this stored value be represented exactly in sixths of a day?
 *
 * The point of the audit is NOT "is 0.5 stored correctly" — it is exact in
 * binary and always has been. It is finding any value that already cannot make
 * the crossing to integers, because each one is a row somebody must decide
 * about by hand before the migration can run.
 *
 * A tolerance is used deliberately: 1/3 written into a Float comes back as
 * 0.3333333333333333, which IS a third for our purposes and must not be
 * reported as corruption. Anything further out is a value nobody intended.
 */
export function toUnits(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const scaled = value * UNITS_PER_DAY;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) return null;
  if (rounded < 0) return null;
  return rounded;
}

export function isRepresentableInSixths(value: number | null | undefined): boolean {
  if (value === null || value === undefined) return true;
  return toUnits(value) !== null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Row-level classification
// ─────────────────────────────────────────────────────────────────────────────

/** Statuses on which an absent punch is normal rather than a gap. */
export const NON_WORKING_STATUSES = ['LEAVE', 'HOLIDAY', 'WEEKLY_OFF', 'LWP'];

/** Beyond this a span is not a day somebody worked. */
export const IMPLAUSIBLE_PRESENCE_MINUTES = 16 * 60;

export interface DayFacts {
  userId: string;
  date: Date;
  status: string;
  punchInAt: Date | null;
  punchOutAt: Date | null;
  lateMinutes: number;
  leaveDeducted: number | null;
  lwpDeducted: number | null;
  sourceFingerprint: string | null;
  evaluationState: string;
  updatedAt: Date;
  /** From the employee master, may be absent. */
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  /** Close status of this row's business month, if a close row exists. */
  monthCloseStatus: string | null;
  monthClosedAt: Date | null;
}

export type MonthPhase = 'OPEN' | 'FINALIZED' | 'SENT';

/**
 * Which of the three buckets a day falls in for reporting.
 *
 * REVIEWING counts as OPEN, matching attendance-settlement.ts: a month under
 * review is deliberately still correctable, and reporting it as sealed would
 * make the remediation look more expensive than it is.
 */
export function monthPhase(closeStatus: string | null | undefined): MonthPhase {
  if (closeStatus === 'SENT') return 'SENT';
  if (closeStatus === 'FINALIZED') return 'FINALIZED';
  return 'OPEN';
}

export function presenceMinutes(facts: Pick<DayFacts, 'punchInAt' | 'punchOutAt'>): number | null {
  if (!facts.punchInAt || !facts.punchOutAt) return null;
  return Math.round((facts.punchOutAt.getTime() - facts.punchInAt.getTime()) / 60_000);
}

/**
 * Every class this one day belongs to.
 *
 * A day can be in several at once, and that is not double counting: an
 * employee-day can genuinely be both outside its employment window AND have an
 * impossible span, and collapsing to a single "worst" class would hide the
 * second one from the team that has to fix it.
 */
export function classifyDay(facts: DayFacts): string[] {
  const hits: string[] = [];

  if (
    !isRepresentableInSixths(facts.leaveDeducted) ||
    !isRepresentableInSixths(facts.lwpDeducted)
  ) {
    hits.push('FLOAT_LEAVE_UNITS');
  }

  if (facts.lateMinutes > 0 && facts.status === 'LATE_EXEMPTED') {
    hits.push('LATE_EXEMPTED_SUPPRESSION');
  }

  const day = facts.date.getTime();
  if (facts.joiningDate && day < startOfUtcDay(facts.joiningDate)) {
    hits.push('OUTSIDE_EMPLOYMENT_WINDOW');
  }
  if (facts.lastWorkingDate && day > startOfUtcDay(facts.lastWorkingDate)) {
    hits.push('OUTSIDE_EMPLOYMENT_WINDOW');
  }

  const span = presenceMinutes(facts);
  if (span !== null && span <= 0) hits.push('IMPOSSIBLE_PRESENCE');
  if (span !== null && span > IMPLAUSIBLE_PRESENCE_MINUTES) hits.push('IMPLAUSIBLE_PRESENCE');

  const working = !NON_WORKING_STATUSES.includes(facts.status);
  if (working && !facts.punchInAt) hits.push('MISSING_PUNCH_IN');
  if (working && !facts.punchOutAt) hits.push('MISSING_PUNCH_OUT');

  if (facts.status === 'LEAVE' && (facts.punchInAt || facts.punchOutAt)) {
    hits.push('LEAVE_WITH_PUNCHES');
  }

  if (
    facts.monthClosedAt &&
    monthPhase(facts.monthCloseStatus) !== 'OPEN' &&
    facts.updatedAt.getTime() > facts.monthClosedAt.getTime()
  ) {
    hits.push('SETTLED_MONTH_MUTATED');
  }

  if (facts.evaluationState !== 'CALCULATED' && !facts.sourceFingerprint) {
    hits.push('MISSING_SOURCE_FINGERPRINT');
  }

  return hits;
}

/** DailyAttendance.date is @db.Date, so only the UTC calendar day is meaningful. */
export function startOfUtcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// ─────────────────────────────────────────────────────────────────────────────
// Employment classification
// ─────────────────────────────────────────────────────────────────────────────

export type EmploymentGuess = 'CONFIRMED' | 'PROBATION' | 'INTERN' | 'CONSULTANT' | 'AMBIGUOUS';

/**
 * What today's free-text fields imply about employment category.
 *
 * There is no employmentCategory column: this reads employmentType (which is
 * really Full-time/Part-time) and probationPeriod (free text). It returns a
 * GUESS, and AMBIGUOUS whenever it cannot be sure, because the purpose is to
 * size the backfill — not to silently assign a category that decides somebody's
 * leave entitlement.
 */
export function guessEmployment(user: {
  employmentType?: string | null;
  probationPeriod?: string | null;
  designation?: string | null;
}): EmploymentGuess {
  const probation = (user.probationPeriod ?? '').trim().toLowerCase();
  const type = (user.employmentType ?? '').trim().toLowerCase();
  const designation = (user.designation ?? '').trim().toLowerCase();

  if (/intern/.test(designation) || /intern/.test(type)) return 'INTERN';
  if (/consultant|contract/.test(designation) || /consultant|contract/.test(type)) {
    return 'CONSULTANT';
  }

  // "Completed", "N/A", "None" all mean the probation is over. An actual
  // duration ("3 months", "6 months") means it is or was a probation term, and
  // whether it has ENDED cannot be told from the string alone.
  if (/^(completed|complete|n\/?a|none|nil|-)$/.test(probation)) return 'CONFIRMED';
  if (probation && /\d/.test(probation)) return 'AMBIGUOUS';
  if (!probation && type === 'full-time') return 'AMBIGUOUS';

  return 'AMBIGUOUS';
}

// ─────────────────────────────────────────────────────────────────────────────
// Aggregation
// ─────────────────────────────────────────────────────────────────────────────

export interface ClassTally {
  key: string;
  title: string;
  severity: Severity;
  remediation: Remediation;
  employeeDays: number;
  employees: number;
  months: string[];
  byPhase: Record<MonthPhase, number>;
}

export interface Observation {
  classKey: string;
  userId: string;
  month: string;
  phase: MonthPhase;
}

/**
 * Counts, never rows.
 *
 * The employees figure is a DISTINCT count rather than a sum, because the same
 * person appearing on ninety bad days is one person to talk to, not ninety.
 */
export function tally(observations: Observation[]): ClassTally[] {
  const byClass = new Map<string, Observation[]>();
  for (const o of observations) {
    const list = byClass.get(o.classKey) ?? [];
    list.push(o);
    byClass.set(o.classKey, list);
  }

  const out: ClassTally[] = [];
  for (const [key, list] of byClass) {
    const meta = classByKey(key);
    out.push({
      key,
      title: meta.title,
      severity: meta.severity,
      remediation: meta.remediation,
      employeeDays: list.length,
      employees: new Set(list.map((o) => o.userId)).size,
      months: [...new Set(list.map((o) => o.month))].sort(),
      byPhase: {
        OPEN: list.filter((o) => o.phase === 'OPEN').length,
        FINALIZED: list.filter((o) => o.phase === 'FINALIZED').length,
        SENT: list.filter((o) => o.phase === 'SENT').length,
      },
    });
  }

  const rank: Record<Severity, number> = { P0: 0, P1: 1, P2: 2 };
  return out.sort(
    (a, b) => rank[a.severity] - rank[b.severity] || b.employeeDays - a.employeeDays,
  );
}

/**
 * What may be repaired without asking Finance.
 *
 * Only OPEN-month findings, and only where the class has a bulk-safe strategy.
 * Anything in a FINALIZED or SENT month is a report, whatever its class —
 * that is the §3 decision, enforced here rather than remembered later.
 */
export function autoRemediableDays(t: ClassTally): number {
  if (t.remediation === 'DISCREPANCY_REPORT_ONLY') return 0;
  if (t.remediation === 'HR_REVIEW_EACH') return 0;
  return t.byPhase.OPEN;
}

export function monthOf(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
