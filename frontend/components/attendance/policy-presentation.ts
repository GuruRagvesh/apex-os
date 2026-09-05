/**
 * Attendance policy, as a screen shows it.
 *
 * Dependency-free: the frontend has no test runner, so this is exercised from
 * the backend suite. The React shell keeps only rendering.
 *
 * NOTHING HERE DECIDES AUTHORITY. Every lifecycle question is answered by the
 * server's `actions` object and this module only turns those answers into
 * words. Re-deriving `role === 'ADMIN' && createdById !== me` in the browser
 * would be a second copy of a rule that already exists, and the copy nobody
 * tests against the real lifecycle is the one that offers a button the server
 * refuses.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Server-decided capabilities
// ─────────────────────────────────────────────────────────────────────────────

export type ActivationBlockedReason =
  | 'NOT_AUTHORIZED'
  | 'REQUIRES_ADMINISTRATOR'
  | 'CREATOR_CANNOT_ACTIVATE'
  | 'NOT_APPROVED'
  | 'ALREADY_ACTIVE'
  | 'SUPERSEDED';

export interface PolicyActions {
  canEdit: boolean;
  canApprove: boolean;
  canActivate: boolean;
  activationBlockedReason: ActivationBlockedReason | null;
  activationMessage: string | null;
}

/** Absent capabilities are NO capabilities, never assumed ones. */
export const NO_ACTIONS: PolicyActions = {
  canEdit: false,
  canApprove: false,
  canActivate: false,
  activationBlockedReason: 'NOT_AUTHORIZED',
  activationMessage: null,
};

export function actionsOf(payload: { actions?: PolicyActions } | null | undefined): PolicyActions {
  return payload?.actions ?? NO_ACTIONS;
}

/**
 * Which lifecycle controls to render.
 *
 * A control appears only when the SERVER said it may. There is deliberately no
 * "disabled Activate" state: a greyed-out button next to an approved policy
 * reads as a permission problem the reader might solve, when the truth is
 * usually that somebody else has to do it. The explanation replaces the
 * control rather than decorating it.
 */
export interface LifecycleControls {
  showEdit: boolean;
  showApprove: boolean;
  showActivate: boolean;
  /** Shown INSTEAD of an activate button, never beside one. */
  statusNote: string | null;
}

export function lifecycleControls(
  actions: PolicyActions,
  status: string,
): LifecycleControls {
  const note =
    !actions.canActivate && status === 'APPROVED' ? actions.activationMessage : null;

  return {
    showEdit: actions.canEdit,
    showApprove: actions.canApprove,
    showActivate: actions.canActivate,
    statusNote: note,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The arrival ladder
// ─────────────────────────────────────────────────────────────────────────────

export interface LadderBand {
  label: string;
  /** "09:17", or null for the open-ended final band. */
  from: string | null;
  to: string | null;
  description: string;
}

export interface LadderPolicy {
  officialStart?: string | null;
  flexiArrivalUntil?: string | null;
  lateArrivalUntil?: string | null;
  halfDayArrivalUntil?: string | null;
}

/**
 * The ladder as bands, built from the policy in hand.
 *
 * EVERY BOUNDARY COMES FROM THE ARGUMENT. A default baked in here would render
 * 10:30 on a screen configured for 10:47 and look entirely convincing, which is
 * why the tests use deliberately odd times.
 *
 * The final band is open-ended on purpose: there is no full-day cutoff, because
 * anything after the half-day threshold IS a full day. A fifth boundary would
 * be a second place to change one number.
 */
export function ladderBands(policy: LadderPolicy | null | undefined): LadderBand[] {
  if (!policy) return [];
  const { officialStart, flexiArrivalUntil, lateArrivalUntil, halfDayArrivalUntil } = policy;
  if (!officialStart || !flexiArrivalUntil || !lateArrivalUntil || !halfDayArrivalUntil) {
    return [];
  }

  return [
    {
      label: 'On time',
      from: officialStart,
      to: flexiArrivalUntil,
      description: `Arriving by ${flexiArrivalUntil} carries no consequence.`,
    },
    {
      label: 'Late',
      from: flexiArrivalUntil,
      to: lateArrivalUntil,
      description: `After ${flexiArrivalUntil} and up to ${lateArrivalUntil}.`,
    },
    {
      label: 'Half day',
      from: lateArrivalUntil,
      to: halfDayArrivalUntil,
      description: `After ${lateArrivalUntil} and up to ${halfDayArrivalUntil}.`,
    },
    {
      label: 'Full day',
      from: halfDayArrivalUntil,
      to: null,
      description: `Anything after ${halfDayArrivalUntil}.`,
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Units
// ─────────────────────────────────────────────────────────────────────────────

const UNITS_PER_DAY = 6;

/** 5 becomes "5/6 day". A decimal never reaches a person. */
export function fractionLabel(units: number | null | undefined): string {
  if (typeof units !== 'number' || !Number.isFinite(units)) return '—';
  if (units === 0) return 'No consequence';
  if (units % UNITS_PER_DAY === 0) {
    const days = units / UNITS_PER_DAY;
    return days === 1 ? '1 day' : `${days} days`;
  }
  const whole = Math.floor(units / UNITS_PER_DAY);
  const rest = units % UNITS_PER_DAY;
  const g = gcd(rest, UNITS_PER_DAY);
  const fraction = `${rest / g}/${UNITS_PER_DAY / g}`;
  return whole > 0 ? `${whole} ${fraction} days` : `${fraction} day`;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** Minutes as hours and minutes. 525 is not a useful thing to show. */
export function durationLabel(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || minutes < 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Required presence
// ─────────────────────────────────────────────────────────────────────────────

export const PRESENCE_SOURCE_LABEL: Record<string, string> = {
  SHIFT_POLICY: 'Shift Policy',
  ATTENDANCE_POLICY: 'Attendance Policy',
  SYSTEM_FALLBACK: 'System default',
};

export interface PresenceDisplay {
  value: string;
  sourceLabel: string;
  readOnly: boolean;
  warning: string | null;
}

/**
 * One number, one source, and a warning when the two legacy owners disagree.
 *
 * The underlying column names never appear. HR reads "Required office
 * presence", not "minimumWorkingMinutes" -- a field name on screen invites
 * somebody to go looking for it in a place they cannot edit.
 */
export function presenceDisplay(overview: {
  resolvedRequiredPresenceMinutes?: number | null;
  requiredPresenceSource?: string | null;
  requiredPresenceReadOnly?: boolean;
  requiredPresenceDiverges?: boolean;
} | null | undefined): PresenceDisplay {
  return {
    value: durationLabel(overview?.resolvedRequiredPresenceMinutes),
    sourceLabel:
      PRESENCE_SOURCE_LABEL[String(overview?.requiredPresenceSource ?? '')] ?? 'Unknown',
    readOnly: overview?.requiredPresenceReadOnly !== false,
    warning: overview?.requiredPresenceDiverges
      ? 'Two legacy policy records disagree about required hours. Editing is ' +
        'locked until they are reconciled.'
      : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Half day
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The session names, said the way a person would.
 *
 * FIRST_HALF means the employee WORKS the morning and is on leave in the
 * afternoon. That reads backwards on a leave request and it is the shipped,
 * tested meaning, so the label spells out both halves rather than repeating an
 * enum that half the readers will interpret the wrong way round.
 */
export const HALF_DAY_SESSION_LABEL: Record<string, string> = {
  FIRST_HALF: 'Working first half · Leave second half',
  SECOND_HALF: 'Working second half · Leave first half',
};

export interface HalfDayRule {
  session: string;
  label: string;
  arrivalWindow: string;
  completion: string;
  /** Names the KIND of requirement, because the two halves differ. */
  completionKind: 'DURATION' | 'OUT_TIME';
}

/**
 * The two halves, with their asymmetry stated rather than smoothed over.
 *
 * The first half requires a DURATION and the second a minimum OUT TIME. So an
 * employee arriving at the earliest second-half slot owes more presence than
 * one arriving at the latest. That is the current business rule; presenting
 * both as durations would be a tidier screen describing a system that does not
 * exist.
 */
export function halfDayRules(policy: {
  firstHalfInEarliest?: string;
  firstHalfInLatest?: string;
  firstHalfRequiredPresenceMinutes?: number;
  secondHalfInEarliest?: string;
  secondHalfInLatest?: string;
  secondHalfOutTime?: string;
} | null | undefined): HalfDayRule[] {
  if (!policy) return [];
  return [
    {
      session: 'FIRST_HALF',
      label: HALF_DAY_SESSION_LABEL.FIRST_HALF,
      arrivalWindow: `${policy.firstHalfInEarliest} – ${policy.firstHalfInLatest}`,
      completion: `Must be present for ${durationLabel(policy.firstHalfRequiredPresenceMinutes)}`,
      completionKind: 'DURATION',
    },
    {
      session: 'SECOND_HALF',
      label: HALF_DAY_SESSION_LABEL.SECOND_HALF,
      arrivalWindow: `${policy.secondHalfInEarliest} – ${policy.secondHalfInLatest}`,
      completion: `Must stay until ${policy.secondHalfOutTime}`,
      completionKind: 'OUT_TIME',
    },
  ];
}

export const HALF_DAY_INCOMPLETE_NOTE =
  'If the worked portion is incomplete, the day is sent to HR for review. ' +
  'No additional leave is deducted automatically.';

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

export interface HttpErrorLike {
  response?: { status?: number; data?: { message?: string | string[] } };
  message?: string;
}

/**
 * What went wrong, in a sentence HR can act on.
 *
 * A 409 is NOT an error message about the system. It means somebody else moved
 * first, and the only useful instruction is to reload and look at what they
 * did. Saying "conflict" would leave the reader guessing.
 */
export function describePolicyError(error: HttpErrorLike | null | undefined): string {
  const status = error?.response?.status;
  const raw = error?.response?.data?.message;
  const fromServer = Array.isArray(raw) ? raw.join(' ') : raw;

  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) {
    return fromServer || 'Attendance policy is managed by HR and administrators.';
  }
  if (status === 409) {
    return (
      (fromServer ? `${fromServer} ` : '') +
      'Refresh this page to see the current version before trying again.'
    );
  }
  if (status === 400) {
    // The server names the field and the reason; repeating it verbatim is more
    // useful than any generic sentence this layer could invent.
    return fromServer || 'Some values could not be saved. Check the highlighted fields.';
  }
  if (status && status >= 500) {
    return 'Apex OS could not complete that. Nothing was changed.';
  }
  return fromServer || error?.message || 'Something went wrong. Nothing was changed.';
}

/** True when the failure means the page is out of date rather than wrong. */
export function isStaleError(error: HttpErrorLike | null | undefined): boolean {
  const status = error?.response?.status;
  if (status === 409) return true;
  const raw = error?.response?.data?.message;
  const text = Array.isArray(raw) ? raw.join(' ') : (raw ?? '');
  return /unrecognised field/i.test(text);
}
