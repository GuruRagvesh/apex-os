/**
 * Comp off: who may decide, and how long a credit can live.
 *
 * Pure. No Prisma, no clock, no Nest. The two things worth being certain about
 * are an authority question and a date question, and both are decidable from
 * their arguments.
 *
 * THE UNIT IS DAYS, NOT CALENDAR MONTHS.
 *
 * Management describes the rule as "one month, extendable to two". The shipped
 * schema describes it as LeavePolicy.compOffExpiryDays, defaulting to 30, and
 * the existing grant path already computes expiry by adding days. Those agree
 * for a 30-day month and disagree elsewhere: 5 August plus thirty days is
 * 4 September, not 5 September.
 *
 * Days are kept, because changing the unit would silently move the expiry of
 * every credit already granted. The discrepancy is real and is reported rather
 * than papered over -- see COMP_OFF_UNIT_NOTE.
 */

export const COMP_OFF_UNIT_NOTE =
  'Comp off validity is configured and calculated in DAYS (compOffExpiryDays), ' +
  'not calendar months. Thirty days and one month coincide only for a 30-day ' +
  'month.';

// ─────────────────────────────────────────────────────────────────────────────
// Authority
// ─────────────────────────────────────────────────────────────────────────────

export type CompOffDecision = 'APPROVE_REQUEST' | 'APPROVE_EXTENSION';

export type AuthorityRefusal =
  | 'SELF_DECISION'
  | 'NOT_THE_MANAGER'
  | 'NO_MANAGER_CONFIGURED'
  | 'NOT_AUTHORISED';

export interface DecisionActor {
  id: string;
  isAdmin: boolean;
  isHrOrAdmin: boolean;
}

export interface RequestSubject {
  employeeId: string;
  /** From EmployeeAttendanceProfile, not the free-text name on User. */
  reportingManagerId: string | null;
}

export interface AuthorityVerdict {
  allowed: boolean;
  refusal: AuthorityRefusal | null;
  reason: string | null;
}

export const REFUSAL_REASON: Record<AuthorityRefusal, string> = {
  SELF_DECISION: 'You cannot decide your own comp off request.',
  NOT_THE_MANAGER: 'Only this employee’s reporting manager can decide this request.',
  NO_MANAGER_CONFIGURED:
    'This employee has no reporting manager on record. HR must set one before ' +
    'the request can be decided.',
  NOT_AUTHORISED: 'You are not authorised to decide comp off requests.',
};

const allow = (): AuthorityVerdict => ({ allowed: true, refusal: null, reason: null });
const refuse = (refusal: AuthorityRefusal): AuthorityVerdict => ({
  allowed: false,
  refusal,
  reason: REFUSAL_REASON[refusal],
});

/**
 * May this actor decide this comp off?
 *
 * SELF-DECISION IS REFUSED BEFORE ANYTHING ELSE, and refused even for an
 * administrator. Owning the request is never authority over it, and an admin
 * who is also somebody's manager must still not approve their own -- otherwise
 * the safeguard evaporates for exactly the people with the most authority.
 *
 * The APPROVAL of a request is the direct manager's. Extension additionally
 * admits an administrator, because a credit may need extending long after the
 * manager who approved it has moved on, and management said so explicitly.
 *
 * HR is deliberately NOT an approver here. HR is notified of the outcome; the
 * decision belongs to the person who knows whether the work was done.
 */
export function mayDecide(
  actor: DecisionActor | null | undefined,
  subject: RequestSubject,
  decision: CompOffDecision,
): AuthorityVerdict {
  if (!actor?.id) return refuse('NOT_AUTHORISED');

  // First, and for everybody.
  if (actor.id === subject.employeeId) return refuse('SELF_DECISION');

  const isManager =
    Boolean(subject.reportingManagerId) && subject.reportingManagerId === actor.id;

  if (decision === 'APPROVE_EXTENSION' && actor.isAdmin) return allow();
  if (isManager) return allow();

  if (!subject.reportingManagerId) return refuse('NO_MANAGER_CONFIGURED');
  return refuse('NOT_THE_MANAGER');
}

// ─────────────────────────────────────────────────────────────────────────────
// Lifecycle
// ─────────────────────────────────────────────────────────────────────────────

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/**
 * A request is decided once.
 *
 * An approved request must never quietly become rejected: a credit has already
 * been granted against it, and reversing the request without reversing the
 * credit would leave an entitlement nothing accounts for.
 */
export function mayTransition(from: string, to: RequestStatus): boolean {
  return from === 'PENDING' && (to === 'APPROVED' || to === 'REJECTED');
}

// ─────────────────────────────────────────────────────────────────────────────
// Expiry
// ─────────────────────────────────────────────────────────────────────────────

export interface CompOffValidityPolicy {
  /** Days a credit lives by default. LeavePolicy.compOffExpiryDays. */
  defaultValidityDays: number;
  /** Absolute days from the GRANT date, extensions included. */
  maximumTotalValidityDays: number;
}

export function addDays(from: Date, days: number): Date {
  const out = new Date(from.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

export function defaultExpiry(grantedOn: Date, policy: CompOffValidityPolicy): Date {
  return addDays(grantedOn, policy.defaultValidityDays);
}

/**
 * The furthest an expiry may ever be pushed.
 *
 * MEASURED FROM THE GRANT DATE. Computing it from the CURRENT expiry is the
 * mistake that makes the ceiling meaningless: each extension would move the
 * baseline, and a credit could be walked forward indefinitely one extension at
 * a time. Management's rule is a total, not an increment.
 */
export function expiryCeiling(grantedOn: Date, policy: CompOffValidityPolicy): Date {
  return addDays(grantedOn, policy.maximumTotalValidityDays);
}

export type ExtensionRefusal =
  | 'NOT_LATER_THAN_CURRENT'
  | 'BEYOND_MAXIMUM_VALIDITY'
  | 'CREDIT_ALREADY_USED'
  | 'CREDIT_EXPIRED'
  | 'CREDIT_CANCELLED'
  | 'MALFORMED_DATE';

export interface ExtensionVerdict {
  allowed: boolean;
  refusal: ExtensionRefusal | null;
  reason: string | null;
  /** The latest date this extension could have asked for. */
  ceiling: Date;
}

export interface CreditFacts {
  status: string;
  /** The date the credit was granted from -- the ceiling's origin. */
  grantedOn: Date;
  currentExpiry: Date;
}

/**
 * May this credit's expiry move to the proposed date?
 *
 * An extension moves an expiry FORWARD and never past the ceiling. Equality
 * with the current expiry is refused as well as a date before it: an extension
 * that changes nothing is not an extension, and recording one would put a
 * decision in the audit trail that had no effect.
 *
 * A used credit cannot be extended, because the entitlement is spent and
 * lengthening its life would imply it could be spent again.
 */
export function mayExtend(
  credit: CreditFacts,
  proposedExpiry: Date,
  policy: CompOffValidityPolicy,
): ExtensionVerdict {
  const ceiling = expiryCeiling(credit.grantedOn, policy);

  const verdict = (refusal: ExtensionRefusal | null, reason: string | null): ExtensionVerdict => ({
    allowed: refusal === null,
    refusal,
    reason,
    ceiling,
  });

  if (!(proposedExpiry instanceof Date) || Number.isNaN(proposedExpiry.getTime())) {
    return verdict('MALFORMED_DATE', 'The new expiry date could not be read.');
  }
  if (credit.status === 'USED') {
    return verdict('CREDIT_ALREADY_USED', 'This comp off has already been taken.');
  }
  if (credit.status === 'EXPIRED') {
    return verdict('CREDIT_EXPIRED', 'This comp off has already expired.');
  }
  if (credit.status === 'CANCELLED') {
    return verdict('CREDIT_CANCELLED', 'This comp off has been cancelled.');
  }
  if (proposedExpiry.getTime() <= credit.currentExpiry.getTime()) {
    return verdict(
      'NOT_LATER_THAN_CURRENT',
      'An extension must move the expiry later than it is now.',
    );
  }
  if (proposedExpiry.getTime() > ceiling.getTime()) {
    return verdict(
      'BEYOND_MAXIMUM_VALIDITY',
      `A comp off cannot be valid beyond ${ceiling.toISOString().slice(0, 10)}, ` +
        `which is ${policy.maximumTotalValidityDays} days from the date it was granted.`,
    );
  }

  return verdict(null, null);
}

// ─────────────────────────────────────────────────────────────────────────────
// Eligibility
// ─────────────────────────────────────────────────────────────────────────────

export type EligibilityRefusal =
  | 'BEFORE_JOINING'
  | 'AFTER_LEAVING'
  | 'UNKNOWN_JOINING_DATE';

/**
 * Was this person employed on the day they are claiming for?
 *
 * The same rule the attendance evaluator applies, for the same reason: a
 * credit earned on a day somebody was not employed is not a credit, and a
 * missing joining date is a master-data problem rather than a licence to
 * assume.
 */
export function claimEligibility(
  workedOn: Date,
  joiningDate: Date | null,
  lastWorkingDate: Date | null,
): EligibilityRefusal | null {
  if (!joiningDate) return 'UNKNOWN_JOINING_DATE';
  const day = utcDay(workedOn);
  if (day < utcDay(joiningDate)) return 'BEFORE_JOINING';
  if (lastWorkingDate && day > utcDay(lastWorkingDate)) return 'AFTER_LEAVING';
  return null;
}

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
