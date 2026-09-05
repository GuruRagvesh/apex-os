/**
 * Attendance policy, as an HR control plane rather than a database editor.
 *
 * Everything here is a function of its arguments: validation, the readable
 * diff, the unit labels, and the one piece of genuine ambiguity in the current
 * schema -- which of two columns actually decides required presence.
 *
 * WHY VALIDATION LIVES HERE AND NOT ONLY IN THE DATABASE
 *
 * The CHECK constraints in the Stage 3 migration prove ordering WITHIN
 * attendance_policies. Required presence may arrive from ShiftPolicy, so any
 * rule spanning the two models can only be checked once they are resolved
 * together. And a draft should be refused while somebody is still editing it,
 * with a sentence they can act on -- not accepted and then rejected by a
 * constraint at activation time.
 */

import { UNITS_PER_DAY, unitsAsDayLabel, type Units } from '../vnext/attendance-units';

// ─────────────────────────────────────────────────────────────────────────────
// The arrival ladder
// ─────────────────────────────────────────────────────────────────────────────

export interface ArrivalLadderDraft {
  officialStart?: string | null;
  flexiArrivalUntil?: string | null;
  lateArrivalUntil?: string | null;
  halfDayArrivalUntil?: string | null;
}

/**
 * The four thresholds, in the order they must occur.
 *
 * THERE IS NO FULL-DAY CUTOFF, deliberately. Everything after the half-day
 * threshold is a full day, so a fifth field would carry no information and
 * would immediately become a second place to change the same boundary.
 */
export const LADDER_FIELDS = [
  'officialStart',
  'flexiArrivalUntil',
  'lateArrivalUntil',
  'halfDayArrivalUntil',
] as const;

export type LadderField = (typeof LADDER_FIELDS)[number];

export const LADDER_LABEL: Record<LadderField, string> = {
  officialStart: 'Official start',
  flexiArrivalUntil: 'Flexible arrival until',
  lateArrivalUntil: 'Late arrival until',
  halfDayArrivalUntil: 'Half-day arrival until',
};

export interface ValidationProblem {
  field: string;
  message: string;
}

function toMinutes(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Is this ladder usable?
 *
 * The start may EQUAL the flexi cutoff -- a company with no flexi window is a
 * legitimate configuration, and refusing it would force HR to invent a
 * one-minute window. Every later boundary must strictly increase, because two
 * equal thresholds make one of the bands empty and unreachable, which is a
 * policy that silently classifies nobody.
 */
export function validateLadder(draft: ArrivalLadderDraft): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  const minutes: Partial<Record<LadderField, number>> = {};

  for (const field of LADDER_FIELDS) {
    const raw = draft[field];
    if (raw === undefined) continue;
    const value = toMinutes(raw);
    if (value === null) {
      problems.push({ field, message: `${LADDER_LABEL[field]} must be a time like 09:30.` });
      continue;
    }
    minutes[field] = value;
  }
  if (problems.length > 0) return problems;

  const { officialStart, flexiArrivalUntil, lateArrivalUntil, halfDayArrivalUntil } = minutes;

  if (officialStart !== undefined && flexiArrivalUntil !== undefined
      && officialStart > flexiArrivalUntil) {
    problems.push({
      field: 'flexiArrivalUntil',
      message: 'Flexible arrival cannot end before the official start time.',
    });
  }
  if (flexiArrivalUntil !== undefined && lateArrivalUntil !== undefined
      && flexiArrivalUntil >= lateArrivalUntil) {
    problems.push({
      field: 'lateArrivalUntil',
      message: 'Late arrival must end after the flexible arrival window, or the late band is empty.',
    });
  }
  if (lateArrivalUntil !== undefined && halfDayArrivalUntil !== undefined
      && lateArrivalUntil >= halfDayArrivalUntil) {
    problems.push({
      field: 'halfDayArrivalUntil',
      message: 'Half-day arrival must end after the late band, or the half-day band is empty.',
    });
  }

  return problems;
}

// ─────────────────────────────────────────────────────────────────────────────
// Penalties
// ─────────────────────────────────────────────────────────────────────────────

export const PENALTY_FIELDS = [
  'lateLoginPenaltyUnits',
  'halfDayArrivalPenaltyUnits',
  'fullDayPenaltyUnits',
  'presenceShortfallPenaltyUnits',
  'dailyMaximumPenaltyUnits',
] as const;

export type PenaltyField = (typeof PENALTY_FIELDS)[number];

export const PENALTY_LABEL: Record<PenaltyField, string> = {
  lateLoginPenaltyUnits: 'Late arrival',
  halfDayArrivalPenaltyUnits: 'Half-day arrival',
  fullDayPenaltyUnits: 'Full-day arrival',
  presenceShortfallPenaltyUnits: 'Required hours not completed',
  dailyMaximumPenaltyUnits: 'Maximum per day',
};

export function validatePenalties(draft: Partial<Record<PenaltyField, unknown>>): ValidationProblem[] {
  const problems: ValidationProblem[] = [];

  for (const field of PENALTY_FIELDS) {
    const raw = draft[field];
    if (raw === undefined) continue;
    if (typeof raw !== 'number' || !Number.isInteger(raw)) {
      problems.push({ field, message: `${PENALTY_LABEL[field]} must be a whole number of sixths of a day.` });
      continue;
    }
    // A daily maximum of zero would make every consequence free, which is a
    // policy nobody would state out loud; a maximum above one day contradicts
    // management's cap directly.
    const min = field === 'dailyMaximumPenaltyUnits' ? 1 : 0;
    if (raw < min || raw > UNITS_PER_DAY) {
      problems.push({
        field,
        message: `${PENALTY_LABEL[field]} must be between ${unitsAsDayLabel(min)} and 1 day.`,
      });
    }
  }

  return problems;
}

// ─────────────────────────────────────────────────────────────────────────────
// Required presence — the one genuinely ambiguous value
// ─────────────────────────────────────────────────────────────────────────────

export type PresenceSource = 'SHIFT_POLICY' | 'ATTENDANCE_POLICY' | 'SYSTEM_FALLBACK';

export const PRESENCE_SOURCE_LABEL: Record<PresenceSource, string> = {
  SHIFT_POLICY: 'Shift Policy',
  ATTENDANCE_POLICY: 'Attendance Policy',
  SYSTEM_FALLBACK: 'System default',
};

export const SYSTEM_FALLBACK_PRESENCE_MINUTES = 540;

export interface ResolvedPresence {
  minutes: number;
  source: PresenceSource;
  /** True while two columns can disagree and neither has been made canonical. */
  readOnly: boolean;
  note: string;
}

/**
 * Which of two columns actually decides required presence.
 *
 * TWO PLACES CURRENTLY HOLD THIS VALUE. ShiftPolicy.minimumWorkingMinutes wins
 * over AttendancePolicy.minimumWorkingMinutes in the existing evaluator, and
 * that precedence is reproduced here rather than corrected -- correcting it
 * would change what historical days mean.
 *
 * So HR is shown ONE number and told where it came from, and cannot edit it
 * yet. Exposing two controls would let somebody set two different answers to
 * one question; quietly picking a winner now would reinterpret history before
 * anybody has counted how often the two disagree. That count comes from the
 * Stage 2 audit against a restored production copy, and it decides which column
 * becomes canonical.
 */
export function resolveRequiredPresence(
  shiftMinutes: number | null | undefined,
  policyMinutes: number | null | undefined,
): ResolvedPresence {
  const note =
    'Two policy records can currently hold this value. It is shown read-only, ' +
    'with its source, until one is made the single owner.';

  if (typeof shiftMinutes === 'number' && shiftMinutes > 0) {
    return { minutes: shiftMinutes, source: 'SHIFT_POLICY', readOnly: true, note };
  }
  if (typeof policyMinutes === 'number' && policyMinutes > 0) {
    return { minutes: policyMinutes, source: 'ATTENDANCE_POLICY', readOnly: true, note };
  }
  return {
    minutes: SYSTEM_FALLBACK_PRESENCE_MINUTES,
    source: 'SYSTEM_FALLBACK',
    readOnly: true,
    note,
  };
}

/** Do the two records disagree? Reported, never silently reconciled. */
export function presenceDiverges(
  shiftMinutes: number | null | undefined,
  policyMinutes: number | null | undefined,
): boolean {
  return (
    typeof shiftMinutes === 'number' &&
    typeof policyMinutes === 'number' &&
    shiftMinutes !== policyMinutes
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Presentation
// ─────────────────────────────────────────────────────────────────────────────

/** Minutes as HR reads them: 540 is not a useful thing to show. */
export function presenceLabel(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || minutes < 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Units as a fraction of a day. Never a decimal in front of a person. */
export function penaltyLabel(units: Units | null | undefined): string {
  if (typeof units !== 'number') return '—';
  return units === 0 ? 'No consequence' : `${unitsAsDayLabel(units)} day`;
}

export interface StackingExample {
  situation: string;
  outcome: string;
}

/**
 * What the configured numbers actually do, in sentences.
 *
 * The stacking rule is the part HR gets wrong when reading fields in
 * isolation: two independent consequences add up, and then a cap applies. Shown
 * as worked examples from the CURRENT draft, so a change to the cap visibly
 * changes the second line.
 */
export function stackingExamples(policy: {
  lateLoginPenaltyUnits: Units;
  presenceShortfallPenaltyUnits: Units;
  fullDayPenaltyUnits: Units;
  dailyMaximumPenaltyUnits: Units;
}): StackingExample[] {
  const lateAndShort = Math.min(
    policy.lateLoginPenaltyUnits + policy.presenceShortfallPenaltyUnits,
    policy.dailyMaximumPenaltyUnits,
  );
  const fullAndShort = Math.min(
    policy.fullDayPenaltyUnits + policy.presenceShortfallPenaltyUnits,
    policy.dailyMaximumPenaltyUnits,
  );
  const rawFull = policy.fullDayPenaltyUnits + policy.presenceShortfallPenaltyUnits;

  return [
    {
      situation: 'Arrives late but completes the required hours',
      outcome: penaltyLabel(policy.lateLoginPenaltyUnits),
    },
    {
      situation: 'Arrives late AND does not complete the required hours',
      outcome: `${penaltyLabel(lateAndShort)} — the two add up`,
    },
    {
      situation: 'Arrives after the half-day cutoff and is short as well',
      outcome:
        rawFull > policy.dailyMaximumPenaltyUnits
          ? `${penaltyLabel(fullAndShort)} — capped at the daily maximum`
          : penaltyLabel(fullAndShort),
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// The change preview
// ─────────────────────────────────────────────────────────────────────────────

export interface PolicyChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

type Formatter = (value: unknown) => string;

const TIME: Formatter = (v) => (typeof v === 'string' && v ? v : '—');
const UNITS: Formatter = (v) => penaltyLabel(v as number);
const MINUTES: Formatter = (v) => presenceLabel(v as number);
const PLAIN: Formatter = (v) => (v === null || v === undefined || v === '' ? '—' : String(v));

/** Every field HR may change, with the label and formatter it reads through. */
export const PREVIEW_FIELDS: Record<string, { label: string; format: Formatter }> = {
  officialStart: { label: LADDER_LABEL.officialStart, format: TIME },
  flexiArrivalUntil: { label: LADDER_LABEL.flexiArrivalUntil, format: TIME },
  lateArrivalUntil: { label: LADDER_LABEL.lateArrivalUntil, format: TIME },
  halfDayArrivalUntil: { label: LADDER_LABEL.halfDayArrivalUntil, format: TIME },
  lateLoginPenaltyUnits: { label: PENALTY_LABEL.lateLoginPenaltyUnits, format: UNITS },
  halfDayArrivalPenaltyUnits: { label: PENALTY_LABEL.halfDayArrivalPenaltyUnits, format: UNITS },
  fullDayPenaltyUnits: { label: PENALTY_LABEL.fullDayPenaltyUnits, format: UNITS },
  presenceShortfallPenaltyUnits: { label: PENALTY_LABEL.presenceShortfallPenaltyUnits, format: UNITS },
  dailyMaximumPenaltyUnits: { label: PENALTY_LABEL.dailyMaximumPenaltyUnits, format: UNITS },
  permittedBreakMinutes: { label: 'Permitted break', format: MINUTES },
  casualLeaveAccrualUnitsPerMonth: { label: 'Casual leave per month', format: UNITS },
  emergencyLeaveUnitsPerYear: { label: 'Emergency leave per year', format: UNITS },
  compOffExpiryDays: { label: 'Comp off validity (days)', format: PLAIN },
  compOffMaxTotalValidityDays: { label: 'Comp off maximum validity (days)', format: PLAIN },
};

/**
 * What is actually changing, in words.
 *
 * Only fields that MOVED, and only fields HR recognises. A JSON blob invites
 * somebody to approve a change they did not read, and an unchanged field listed
 * beside a changed one hides the one that matters.
 */
export function previewChanges(
  current: Record<string, any>,
  draft: Record<string, any>,
): PolicyChange[] {
  const changes: PolicyChange[] = [];

  for (const [field, meta] of Object.entries(PREVIEW_FIELDS)) {
    if (!(field in draft)) continue;
    const before = current?.[field];
    const after = draft[field];
    if (before === after) continue;
    changes.push({
      field,
      label: meta.label,
      from: meta.format(before),
      to: meta.format(after),
    });
  }

  return changes;
}
