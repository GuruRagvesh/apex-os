/**
 * How the comp off screen presents a claim, a credit, and an extension.
 *
 * Pure. No React, no network, no clock of its own -- every function that needs
 * "now" is handed it, so the same input always produces the same screen and the
 * backend test suite can exercise all of it.
 *
 * The rule this file exists to keep: THE SCREEN NEVER DECIDES ANYTHING. It says
 * what the server said. Where a control is missing it is because the server did
 * not offer it, and where a date is shown it is a date the server computed.
 */

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type CreditStatus = 'AVAILABLE' | 'USED' | 'EXPIRED' | 'CANCELLED';

export interface CompOffRequestView {
  id: string;
  workedDate: string;
  reason: string;
  status: RequestStatus;
  requestedAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  grantedCreditId: string | null;
  employee?: { id: string; name: string } | null;
}

export interface CompOffCreditView {
  id: string;
  earnedFromBusinessDate: string;
  grantedOn: string;
  expiresAt: string;
  originalExpiresAt: string | null;
  status: CreditStatus;
}

// ─────────────────────────────────────────────────────────────────────────────
// Status
// ─────────────────────────────────────────────────────────────────────────────

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  PENDING: 'Waiting for your manager',
  APPROVED: 'Approved',
  REJECTED: 'Not approved',
};

/**
 * The wording an EMPLOYEE reads. Deliberately different from the manager's.
 *
 * "Waiting for your manager" says who is holding it and therefore who to ask.
 * A queue that only says "Pending" makes everybody chase HR, which is precisely
 * the person who is not deciding it.
 */
export function requestStatusLabel(status: string): string {
  return REQUEST_STATUS_LABEL[status as RequestStatus] ?? 'Unknown';
}

export const CREDIT_STATUS_LABEL: Record<CreditStatus, string> = {
  AVAILABLE: 'Available',
  USED: 'Taken',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

export function creditStatusLabel(status: string): string {
  return CREDIT_STATUS_LABEL[status as CreditStatus] ?? 'Unknown';
}

// ─────────────────────────────────────────────────────────────────────────────
// Expiry
// ─────────────────────────────────────────────────────────────────────────────

export interface ExpiryDisplay {
  label: string;
  /** Whether the credit is close enough to expiry to say so loudly. */
  urgent: boolean;
  daysRemaining: number | null;
}

const DAY_MS = 86400000;

function dayOf(iso: string): number | null {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/**
 * How long a credit has left.
 *
 * THE LAST DAY IS INCLUSIVE. A credit expiring today is usable today, so it
 * reads "expires today" rather than "expired" -- telling somebody their
 * entitlement is gone while they can still spend it is the more expensive
 * mistake of the two.
 */
export function expiryDisplay(
  credit: Pick<CompOffCreditView, 'expiresAt' | 'status'>,
  today: string,
): ExpiryDisplay {
  if (credit.status === 'USED') return { label: 'Taken', urgent: false, daysRemaining: null };
  if (credit.status === 'CANCELLED') {
    return { label: 'Cancelled', urgent: false, daysRemaining: null };
  }

  const expires = dayOf(credit.expiresAt);
  const now = dayOf(today);
  if (expires === null || now === null) {
    // A date the screen cannot read is never quietly rendered as a number.
    return { label: 'Expiry unknown', urgent: true, daysRemaining: null };
  }

  const days = Math.round((expires - now) / DAY_MS);
  if (days < 0) return { label: 'Expired', urgent: false, daysRemaining: days };
  if (days === 0) return { label: 'Expires today', urgent: true, daysRemaining: 0 };
  if (days === 1) return { label: 'Expires tomorrow', urgent: true, daysRemaining: 1 };
  return {
    label: `Expires in ${days} days`,
    urgent: days <= 7,
    daysRemaining: days,
  };
}

/**
 * What an extension actually changed, for somebody reading the history.
 *
 * Returns null when nothing was extended, so the screen shows nothing rather
 * than an empty row implying an event that never happened.
 */
export function extensionNote(credit: CompOffCreditView): string | null {
  if (!credit.originalExpiresAt) return null;
  return `Extended from ${credit.originalExpiresAt.slice(0, 10)} to ${credit.expiresAt.slice(0, 10)}.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Available actions
// ─────────────────────────────────────────────────────────────────────────────

export interface CreditActions {
  canAskForExtension: boolean;
  /** Why not, in words a person can act on. Null when they can. */
  blockedReason: string | null;
}

export const NO_CREDIT_ACTIONS: CreditActions = {
  canAskForExtension: false,
  blockedReason: null,
};

/**
 * Whether to offer the extension control at all.
 *
 * The server decides for real; this only avoids offering a button whose answer
 * is already known to be no. It is deliberately CONSERVATIVE: where the screen
 * cannot tell, it offers nothing and lets the person ask through the ordinary
 * route, rather than showing a control that fails when pressed.
 */
export function creditActions(
  credit: Pick<CompOffCreditView, 'status'>,
  opts: { isOwner: boolean; policyHasCeiling: boolean },
): CreditActions {
  if (!opts.isOwner) return NO_CREDIT_ACTIONS;
  if (credit.status === 'USED') {
    return { canAskForExtension: false, blockedReason: 'This comp off has already been taken.' };
  }
  if (credit.status === 'EXPIRED') {
    return { canAskForExtension: false, blockedReason: 'This comp off has already expired.' };
  }
  if (credit.status === 'CANCELLED') {
    return { canAskForExtension: false, blockedReason: 'This comp off was cancelled.' };
  }
  if (!opts.policyHasCeiling) {
    // An absent maximum is an unwritten rule, not permission.
    return {
      canAskForExtension: false,
      blockedReason:
        'Your leave policy does not set a maximum comp off validity, so an ' +
        'extension cannot be granted. HR must set one first.',
    };
  }
  return { canAskForExtension: true, blockedReason: null };
}

export interface RequestActions {
  canDecide: boolean;
  canWithdraw: boolean;
}

export const NO_REQUEST_ACTIONS: RequestActions = { canDecide: false, canWithdraw: false };

/**
 * A decided claim offers no controls, to anybody.
 *
 * Not even to the manager who decided it: a second Approve button on an
 * already-approved claim promises a thing the server refuses, and the person
 * pressing it has no way to know that until it fails.
 */
export function requestActions(
  request: Pick<CompOffRequestView, 'status'>,
  opts: { isDecider: boolean; isOwner: boolean },
): RequestActions {
  if (request.status !== 'PENDING') return NO_REQUEST_ACTIONS;
  return {
    // Owning it is never authority over it, so the two are checked separately
    // rather than folded into one "may act" flag.
    canDecide: opts.isDecider && !opts.isOwner,
    canWithdraw: opts.isOwner,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

const CLAIM_MESSAGE: Record<string, string> = {
  FEATURE_DISABLED:
    'Comp off claims are not switched on yet. HR can still grant comp off directly.',
  NOT_A_QUALIFYING_DAY:
    'Comp off is earned only on a Sunday, a 2nd or 4th Saturday, or a company holiday.',
  FUTURE_DATE: 'That day has not happened yet.',
  ALREADY_CLAIMED: 'You already have an open claim for that day.',
  ALREADY_CREDITED: 'You already hold a comp off credit for that day.',
  BEFORE_JOINING: 'That day is before you joined the company.',
  AFTER_LEAVING: 'That day is after your last working day.',
  UNKNOWN_JOINING_DATE:
    'Your joining date is not on record. HR must set it before you can claim.',
  REASON_TOO_SHORT: 'Say what you worked on — your manager has to decide it.',
  NO_LEAVE_POLICY:
    'No leave policy is assigned for that date, so how long the credit would ' +
    'last is undefined. HR must assign one.',
  UNRESOLVED_VALIDITY_POLICY:
    'The comp off validity on this leave policy is incomplete, so a credit ' +
    'cannot be dated. HR must correct it.',
  CREDIT_ALREADY_EXISTS:
    'A comp off credit already exists for that day, so this claim cannot grant ' +
    'a second one.',
  ALREADY_DECIDED: 'This was decided by somebody else while you were looking at it.',
};

/**
 * Turns a server refusal into something a person can act on.
 *
 * The server's own message is PREFERRED when it has one, because it can say
 * things this file cannot know -- the actual ceiling date, the actual policy
 * problem. The table is the fallback, not the authority.
 */
export function describeCompOffError(err: any): string {
  const fromServer =
    err?.response?.data?.message ?? err?.data?.message ?? err?.message ?? null;
  const code = err?.response?.data?.refusal ?? err?.refusal ?? null;

  if (typeof fromServer === 'string' && fromServer.trim() && !isOpaque(fromServer)) {
    return fromServer.trim();
  }
  if (code && CLAIM_MESSAGE[code]) return CLAIM_MESSAGE[code];
  return 'That could not be done. Please try again, or ask HR if it keeps happening.';
}

/** Framework noise that tells a person nothing. */
function isOpaque(message: string): boolean {
  return /^(Request failed|Network Error|Internal server error|\d{3}\b)/i.test(message.trim());
}

/**
 * Whether a failure means the screen is looking at a stale world.
 *
 * These are the ones where re-reading fixes it, so the screen refetches instead
 * of asking the person to try the same thing again.
 */
export function isStaleCompOffError(err: any): boolean {
  const status = err?.response?.status ?? err?.status ?? null;
  const code = err?.response?.data?.refusal ?? err?.refusal ?? null;
  return status === 409 || code === 'ALREADY_DECIDED' || code === 'CREDIT_ALREADY_EXISTS';
}

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────

export interface CompOffSummary {
  available: number;
  expiringSoon: number;
  pendingClaims: number;
}

/**
 * The numbers at the top of the screen.
 *
 * EXPIRED CREDITS ARE NOT COUNTED AS AVAILABLE even while their row still says
 * AVAILABLE. Nothing sweeps the status on a schedule, so a credit past its date
 * keeps the status it was given until something touches it; counting by status
 * alone would tell somebody they have four days in hand when two of them lapsed
 * last month.
 */
export function summarise(
  credits: CompOffCreditView[],
  requests: CompOffRequestView[],
  today: string,
): CompOffSummary {
  let available = 0;
  let expiringSoon = 0;

  for (const credit of credits) {
    if (credit.status !== 'AVAILABLE') continue;
    const display = expiryDisplay(credit, today);
    if (display.daysRemaining === null || display.daysRemaining < 0) continue;
    available += 1;
    if (display.urgent) expiringSoon += 1;
  }

  return {
    available,
    expiringSoon,
    pendingClaims: requests.filter((r) => r.status === 'PENDING').length,
  };
}

/**
 * The one sentence explaining what comp off validity means on this policy.
 *
 * Shown because the two generations of policy behave differently and an
 * employee has no way to tell which one they are under.
 */
export function validityNote(policy: {
  defaultValidityMonths?: number | null;
  maximumTotalValidityMonths?: number | null;
  defaultValidityDays?: number | null;
}): string {
  const hasDefault = typeof policy.defaultValidityMonths === 'number';
  const hasMax = typeof policy.maximumTotalValidityMonths === 'number';

  if (hasDefault && hasMax) {
    const d = policy.defaultValidityMonths as number;
    const m = policy.maximumTotalValidityMonths as number;
    const base = `A comp off is valid for ${months(d)} from the day it is granted`;
    return m > d
      ? `${base}, and can be extended to at most ${months(m)} from that day.`
      : `${base}, and cannot be extended.`;
  }
  if (hasDefault !== hasMax) {
    // Half a configuration. Saying "30 days" here would state a rule the
    // company has not set, on a screen people trust.
    return (
      'Comp off validity is not fully configured on your leave policy, so ' +
      'credits cannot be granted until HR completes it.'
    );
  }
  const days = policy.defaultValidityDays;
  if (typeof days !== 'number' || days <= 0) {
    return 'Comp off validity is not configured on your leave policy.';
  }
  return `A comp off is valid for ${days} days from the day it is granted.`;
}

function months(n: number): string {
  return n === 1 ? '1 month' : `${n} months`;
}
