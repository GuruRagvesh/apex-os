/**
 * Workday reminders — the pure part.
 *
 * Everything here is a function of its arguments: no Prisma, no Nest, no clock
 * of its own. That is deliberate. The rules worth being certain about — when a
 * snooze is still available, which sound actually plays, what a client is told
 * to render, whether a setting HR typed is usable — are all decidable without a
 * database, and a test that has to stand up a module to check them is a test
 * that will eventually be written to pass instead of to be true.
 *
 * ONE RULE ABOVE ALL THE OTHERS
 *
 * Nothing in this file, and nothing in this subsystem, is an attendance input.
 * A reminder does not change presence, does not change the permitted break
 * allowance, and does not change punch truth. Snoozing buys no break time; it
 * postpones a notification. The copy below says so by never implying otherwise.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Identity
// ─────────────────────────────────────────────────────────────────────────────

export type WorkdayReminderType = 'BREAK_RESUME' | 'WORKDAY_END';

export type WorkdayReminderStatus =
  | 'SCHEDULED'
  | 'SNOOZED'
  | 'DELIVERING'
  | 'SENT'
  | 'ACKNOWLEDGED'
  | 'CANCELLED'
  | 'EXPIRED';

export type WorkdayReminderAction =
  | 'RESUME_WORK'
  | 'SNOOZE'
  | 'STOP_ALARM'
  | 'END_WORKDAY'
  | 'DISMISS';

export interface ReminderIdentity {
  id: string;
  /** Explicit "remind me again in N minutes" actions the employee took. */
  snoozeCount: number;
  /** Automatic repeats within the CURRENT alarm cycle. Reset by a snooze. */
  ringAttempt: number;
}

/**
 * THE CLIENT'S DEDUPE IDENTITY. Not the reminder id, and not the id plus the
 * snooze count either.
 *
 * Three different things can make one row reach a client, and only one of them
 * should be silent:
 *
 *   TRANSPORT RETRY — a claim that went stale, a socket that reconnected. The
 *     same obligation arriving twice. The client must refresh a banner already
 *     on screen rather than sound a second alarm.
 *
 *   AUTOMATIC REPEAT — the employee ignored the first ring, so five minutes
 *     later the same reminder rings again. That IS a new alarm; deduping it
 *     would reduce a three-ring cycle to one ring and nobody would notice,
 *     because the first ring still worked.
 *
 *   SNOOZE — the employee explicitly asked to be disturbed again. Swallowing
 *     that is swallowing exactly what they asked for.
 *
 * Keying on the id alone silences all three. Keying on id plus snooze count
 * silences the automatic repeats, which is the bug this feature would otherwise
 * ship with: three alarms configured, one alarm heard.
 */
export function presentationKey(reminder: ReminderIdentity): string {
  return `${reminder.id}:${reminder.snoozeCount}:${reminder.ringAttempt}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// System constants — not HR configurable
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How long a delivery claim is honoured before another worker may take it.
 *
 * Not a setting. It is a property of how long a delivery attempt can plausibly
 * take, and exposing it to HR would let somebody make alarms either duplicate
 * constantly (too short) or vanish for an hour after a crash (too long) while
 * believing they were adjusting something about reminders.
 */
export const DELIVERY_CLAIM_LEASE_MS = 2 * 60 * 1000;

/**
 * How late is too late to bother somebody.
 *
 * If the backend was down overnight, firing yesterday's break reminder at nine
 * this morning is noise about a break that ended long ago. Past this the row is
 * EXPIRED rather than delivered — the obligation was real, and the honest
 * record is that it was missed, not that it was met.
 */
export const REMINDER_STALE_AFTER_MS = 4 * 60 * 60 * 1000;

/** Bound on one scheduler pass, so a backlog drains steadily instead of at once. */
export const REMINDER_BATCH_SIZE = 50;

/** Statuses the scheduler may claim. */
export const CLAIMABLE_STATUSES: WorkdayReminderStatus[] = ['SCHEDULED', 'SNOOZED'];

/** Statuses that still represent something owed to somebody. */
export const ACTIVE_STATUSES: WorkdayReminderStatus[] = [
  'SCHEDULED',
  'SNOOZED',
  'DELIVERING',
  'SENT',
];

/** Statuses nothing further happens to. */
export const TERMINAL_STATUSES: WorkdayReminderStatus[] = [
  'ACKNOWLEDGED',
  'CANCELLED',
  'EXPIRED',
];

export function isTerminal(status: WorkdayReminderStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

// ─────────────────────────────────────────────────────────────────────────────
// Sounds
// ─────────────────────────────────────────────────────────────────────────────

export interface ReminderSound {
  key: string;
  label: string;
  /** Present so a settings screen can preview it; the client owns the asset. */
  description: string;
}

/**
 * The sounds a client is guaranteed to have.
 *
 * A closed registry rather than a free-text field: an alarm asked to play a
 * tone the client does not have plays nothing, and an employee who hears
 * nothing is the exact failure this whole feature exists to prevent.
 */
export const REMINDER_SOUNDS: ReminderSound[] = [
  { key: 'chime', label: 'Chime', description: 'Two soft notes. The default.' },
  { key: 'bell', label: 'Bell', description: 'A single clear ring.' },
  { key: 'marimba', label: 'Marimba', description: 'A short warm phrase.' },
  { key: 'alert', label: 'Alert', description: 'Insistent. Hard to miss.' },
  {
    key: 'silent',
    label: 'Silent',
    description: 'On-screen only, with no sound. Chosen deliberately.',
  },
];

export const SYSTEM_DEFAULT_SOUND = 'chime';

export function isKnownSound(key: unknown): key is string {
  return typeof key === 'string' && REMINDER_SOUNDS.some((s) => s.key === key);
}

/**
 * Employee override, then company default, then the system default.
 *
 * An UNKNOWN key is skipped rather than passed through. Note that this is not
 * the same as 'silent': silent is a registered choice a person made, and it is
 * honoured. A key nobody recognises is a mistake, and honouring it would turn
 * every one of that employee's alarms off without anybody having asked.
 */
export function resolveSoundKey(
  employeeOverride: unknown,
  companyDefault: unknown,
): string {
  if (isKnownSound(employeeOverride)) return employeeOverride;
  if (isKnownSound(companyDefault)) return companyDefault;
  return SYSTEM_DEFAULT_SOUND;
}

// ─────────────────────────────────────────────────────────────────────────────
// Settings
// ─────────────────────────────────────────────────────────────────────────────

export const REMINDER_SETTINGS_KEY = 'workday.reminders';

export interface WorkdayReminderSettings {
  /**
   * THE MASTER SWITCH, AND IT SHIPS OFF.
   *
   * Every other flag here describes how reminders behave once somebody has
   * decided this company wants them. This one decides that, and it defaults
   * false for the same reason every attendance flag in this codebase does: a
   * deploy must never be the thing that starts alarming fifty-six people. It is
   * one deliberate act by HR, and it is reversible in one more.
   */
  enabled: boolean;
  breakRemindersEnabled: boolean;
  /** Minutes after a break starts before the first nudge. */
  firstReminderAfterMinutes: number;

  /**
   * AUTOMATIC REPEATS. How many times one alarm cycle rings by itself,
   * including the first ring, and how far apart.
   *
   * Separate from snoozing on purpose. A repeat is the system insisting; a
   * snooze is the employee deciding. Counting them together would mean an
   * employee who ignored three rings and one who deliberately postponed three
   * times had produced the same number, and no report could tell them apart.
   */
  automaticRingCount: number;
  automaticRepeatIntervalMinutes: number;

  /**
   * The snooze durations offered, in minutes.
   *
   * A LIST, not a single number, because the employee chooses. Nothing accepts
   * a duration from the client that is not in here -- otherwise "snooze"
   * becomes "postpone by any amount the caller likes", which is a different
   * feature nobody approved.
   */
  allowedSnoozeMinutes: number[];
  /** How many times one reminder may be pushed forward. 0 disables snoozing. */
  maximumSnoozes: number;
  workdayEndRemindersEnabled: boolean;
  defaultSoundKey: string;
}

export const DEFAULT_REMINDER_SETTINGS: WorkdayReminderSettings = {
  enabled: false,
  breakRemindersEnabled: true,
  firstReminderAfterMinutes: 15,
  automaticRingCount: 3,
  automaticRepeatIntervalMinutes: 5,
  allowedSnoozeMinutes: [5, 10],
  maximumSnoozes: 6,
  workdayEndRemindersEnabled: true,
  defaultSoundKey: SYSTEM_DEFAULT_SOUND,
};

export const SETTINGS_BOUNDS = {
  firstReminderAfterMinutes: { min: 1, max: 120 },
  automaticRingCount: { min: 1, max: 10 },
  automaticRepeatIntervalMinutes: { min: 1, max: 60 },
  maximumSnoozes: { min: 0, max: 12 },
} as const;

/** Bounds each entry in allowedSnoozeMinutes must satisfy. */
export const SNOOZE_CHOICE_BOUNDS = { min: 1, max: 60 } as const;
/** More than a handful of choices is a menu nobody reads under an alarm. */
export const MAX_SNOOZE_CHOICES = 4;

export interface SettingsValidation {
  ok: boolean;
  errors: string[];
  value: WorkdayReminderSettings;
}

function boundedInteger(
  raw: unknown,
  bounds: { min: number; max: number },
): number | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return null;
  if (raw < bounds.min || raw > bounds.max) return null;
  return raw;
}

/**
 * Validation for a WRITE. Every problem is reported, not just the first.
 *
 * HR fixing one field at a time because the server only ever mentions one is a
 * small cruelty that costs nothing to avoid.
 */
export function validateReminderSettings(raw: any): SettingsValidation {
  const errors: string[] = [];
  const input = raw && typeof raw === 'object' ? raw : {};
  const value: WorkdayReminderSettings = { ...DEFAULT_REMINDER_SETTINGS };

  for (const flag of [
    'enabled',
    'breakRemindersEnabled',
    'workdayEndRemindersEnabled',
  ] as const) {
    if (input[flag] !== undefined) {
      if (typeof input[flag] !== 'boolean') {
        errors.push(`${flag} must be true or false.`);
      } else {
        value[flag] = input[flag];
      }
    }
  }

  for (const field of [
    'firstReminderAfterMinutes',
    'automaticRingCount',
    'automaticRepeatIntervalMinutes',
    'maximumSnoozes',
  ] as const) {
    if (input[field] === undefined) continue;
    const bounds = SETTINGS_BOUNDS[field];
    const parsed = boundedInteger(input[field], bounds);
    if (parsed === null) {
      errors.push(
        `${field} must be a whole number between ${bounds.min} and ${bounds.max}.`,
      );
    } else {
      value[field] = parsed;
    }
  }

  if (input.allowedSnoozeMinutes !== undefined) {
    const parsed = readSnoozeChoices(input.allowedSnoozeMinutes);
    if (parsed === null) {
      errors.push(
        'allowedSnoozeMinutes must be 1 to ' +
          `${MAX_SNOOZE_CHOICES} whole numbers between ${SNOOZE_CHOICE_BOUNDS.min} and ` +
          `${SNOOZE_CHOICE_BOUNDS.max}, with no repeats.`,
      );
    } else {
      value.allowedSnoozeMinutes = parsed;
    }
  }

  if (input.defaultSoundKey !== undefined) {
    if (!isKnownSound(input.defaultSoundKey)) {
      errors.push(
        `defaultSoundKey must be one of: ${REMINDER_SOUNDS.map((s) => s.key).join(', ')}.`,
      );
    } else {
      value.defaultSoundKey = input.defaultSoundKey;
    }
  }

  return { ok: errors.length === 0, errors, value };
}

/**
 * Reading is deliberately more forgiving than writing.
 *
 * A write by a person is refused so they learn what they typed wrong. A read by
 * the scheduler discards only the individual fields it cannot use and keeps
 * going on defaults, because the alternative — every alarm in the company
 * stopping over one bad number in one JSON column — is far worse than one
 * setting quietly reverting to fifteen minutes.
 */
export function readReminderSettings(raw: any): WorkdayReminderSettings {
  return validateReminderSettings(raw).value;
}

/**
 * The snooze menu, or null if it is not a usable menu.
 *
 * Sorted, so the client renders 5 before 10 whatever order HR typed them in,
 * and de-duplicated, because two identical buttons under an alarm is a bug the
 * employee experiences rather than one HR sees.
 */
export function readSnoozeChoices(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SNOOZE_CHOICES) {
    return null;
  }
  const out: number[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'number' || !Number.isInteger(entry)) return null;
    if (entry < SNOOZE_CHOICE_BOUNDS.min || entry > SNOOZE_CHOICE_BOUNDS.max) return null;
    if (out.includes(entry)) return null;
    out.push(entry);
  }
  return out.sort((a, b) => a - b);
}

// ─────────────────────────────────────────────────────────────────────────────
// The automatic ring cycle
//
// A CYCLE IS A RUN OF AUTOMATIC RINGS. It begins when a reminder first becomes
// due, and again each time the employee snoozes. Within a cycle the system
// rings up to `automaticRingCount` times, `automaticRepeatIntervalMinutes`
// apart, and then stops -- an alarm that repeats forever is one people learn to
// ignore, which is worse than one that gives up.
//
// ringAttempt counts rings in the CURRENT cycle and is reset by a snooze.
// snoozeCount counts cycles the employee asked for and is never reset. Keeping
// them apart is what lets "ignored three times" and "postponed three times"
// stay different facts.
// ─────────────────────────────────────────────────────────────────────────────

export interface RingState {
  /** Rings already delivered in this cycle. 0 before the first. */
  ringAttempt: number;
  /** The cycle limit AS IT WAS when this reminder was created. */
  maxRingAttempts: number;
}

export function ringsRemaining(state: RingState): number {
  return Math.max(0, (state.maxRingAttempts ?? 0) - (state.ringAttempt ?? 0));
}

/**
 * Should the system ring again by itself?
 *
 * Asked AFTER a successful delivery, about the next one. With a limit of three
 * and two rings delivered this is true; with three delivered it is false, and
 * there is no fourth.
 */
export function mayRingAgain(state: RingState): boolean {
  return ringsRemaining(state) > 0;
}

/** Where the next automatic ring lands. Always forward. */
export function nextRingAt(now: Date, intervalMinutes: number): Date {
  return new Date(now.getTime() + intervalMinutes * 60 * 1000);
}

// ─────────────────────────────────────────────────────────────────────────────
// Snoozing
// ─────────────────────────────────────────────────────────────────────────────

export interface SnoozeState {
  snoozeCount: number;
  /** The limit AS IT WAS when this reminder was created. */
  maxSnoozes: number;
}

export function snoozesRemaining(reminder: SnoozeState): number {
  return Math.max(0, (reminder.maxSnoozes ?? 0) - (reminder.snoozeCount ?? 0));
}

export function maySnooze(reminder: SnoozeState): boolean {
  return snoozesRemaining(reminder) > 0;
}

/** Snoozing moves a reminder forward. It never moves one backwards. */
export function nextDueAt(now: Date, snoozeMinutes: number): Date {
  return new Date(now.getTime() + snoozeMinutes * 60 * 1000);
}

export type SnoozeRefusal = 'NO_SNOOZES_LEFT' | 'DURATION_NOT_OFFERED';

export interface SnoozeRequest {
  allowed: boolean;
  refusal: SnoozeRefusal | null;
  reason: string | null;
  minutes: number | null;
}

/**
 * May this employee snooze this reminder, for this long?
 *
 * THE DURATION IS CHECKED AGAINST THE CONFIGURED MENU, not merely against a
 * sane range. A client is free to send 43, and "postpone by whatever the caller
 * asked for" is a different feature from "snooze 5 or 10" -- one that nobody
 * approved and that would quietly let an employee push a break reminder to the
 * end of the day.
 */
export function requestSnooze(
  state: SnoozeState,
  minutes: unknown,
  allowedChoices: number[],
): SnoozeRequest {
  if (!maySnooze(state)) {
    return {
      allowed: false,
      refusal: 'NO_SNOOZES_LEFT',
      reason: `You have used all ${state.maxSnoozes ?? 0} snoozes for this reminder.`,
      minutes: null,
    };
  }
  const offered = Array.isArray(allowedChoices) ? allowedChoices : [];
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || !offered.includes(minutes)) {
    return {
      allowed: false,
      refusal: 'DURATION_NOT_OFFERED',
      reason:
        offered.length > 0
          ? `Choose one of: ${offered.map((m) => `${m} minutes`).join(', ')}.`
          : 'Snoozing is not available on this reminder.',
      minutes: null,
    };
  }
  return { allowed: true, refusal: null, reason: null, minutes };
}

export function isStale(dueAt: Date, now: Date): boolean {
  return now.getTime() - dueAt.getTime() > REMINDER_STALE_AFTER_MS;
}

// ─────────────────────────────────────────────────────────────────────────────
// Workday completion
//
// THIS IS AN ATTENDANCE FACT, NOT A WORKDAY ONE, and the distinction is the
// whole reason this section exists separately.
//
// Completion is reached when the employee has been PRESENT for the required
// time, measured from the later of their punch in and the official start:
//
//     expectedCompletionAt = max(punch in, official start) + required presence
//
// It is NOT the shift end, NOT the WorkSession duration, and NOT work time with
// breaks subtracted. Breaks do not move it. Somebody who arrives at 08:00 does
// not finish at 17:00, because the company day had not started; somebody who
// arrives at 10:30 finishes at 19:30, because it had.
//
// Deriving it from effective work instead would mean every break pushed
// completion later, and an employee taking a long lunch would be told their day
// was incomplete when attendance says it was done. Those are two different
// numbers about two different things, and this subsystem reports the attendance
// one.
// ─────────────────────────────────────────────────────────────────────────────

export type CompletionUnresolved =
  | 'NO_PUNCH_IN'
  | 'NO_ARRIVAL_POLICY'
  | 'NO_REQUIRED_PRESENCE';

export const COMPLETION_UNRESOLVED_REASON: Record<CompletionUnresolved, string> = {
  NO_PUNCH_IN: 'No valid attendance punch in, so there is nothing to measure from.',
  NO_ARRIVAL_POLICY: 'No attendance policy in force, so the official start is unknown.',
  NO_REQUIRED_PRESENCE: 'The required office presence is not configured.',
};

export interface CompletionTrigger {
  /** Minutes from midnight, company time. Null when unresolved. */
  completesAtMinutes: number | null;
  unresolved: CompletionUnresolved | null;
  reason: string | null;
}

/**
 * When this employee will have completed their required presence.
 *
 * Returns UNRESOLVED rather than a guess. A completion banner is a statement
 * that somebody has finished their day; inventing one from incomplete
 * attendance data tells an employee they are done when the record does not say
 * so, and that is a worse failure than staying silent.
 */
export function completionTrigger(input: {
  punchInMinutes: number | null;
  officialStartMinutes: number | null;
  requiredPresenceMinutes: number | null;
}): CompletionTrigger {
  const refuse = (unresolved: CompletionUnresolved): CompletionTrigger => ({
    completesAtMinutes: null,
    unresolved,
    reason: COMPLETION_UNRESOLVED_REASON[unresolved],
  });

  if (typeof input.punchInMinutes !== 'number') return refuse('NO_PUNCH_IN');
  if (typeof input.officialStartMinutes !== 'number') return refuse('NO_ARRIVAL_POLICY');
  if (typeof input.requiredPresenceMinutes !== 'number' || input.requiredPresenceMinutes <= 0) {
    return refuse('NO_REQUIRED_PRESENCE');
  }

  // The max is what stops somebody arriving at eight and finishing at five.
  const from = Math.max(input.punchInMinutes, input.officialStartMinutes);
  return {
    completesAtMinutes: from + input.requiredPresenceMinutes,
    unresolved: null,
    reason: null,
  };
}

export interface CompletionSummary {
  officePresence: string;
  effectiveWork: string;
  breakTime: string;
  breakCount: number;
}

/**
 * Durations as a person reads them, CARRIED PROPERLY.
 *
 * Formatting 8h and 62m separately produces "8h62m", which is not a time and
 * which every reader notices instantly. Seconds are the only input, and the
 * carrying happens once, here.
 */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0m';
  const whole = Math.floor(totalSeconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  // Seconds only when they are the whole story, or when they are non-zero and
  // the reader is already being shown a precise figure.
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join('');
}

/**
 * The numbers on the completion banner.
 *
 * ONLY WHAT IS ACTUALLY KNOWN. Every field is a measurement this system already
 * holds; nothing is a count of tasks, reviews or achievements, because no such
 * figure exists here and a plausible-looking one would be read as real.
 *
 * Returns null when office presence is unknown, rather than a banner of
 * zeroes -- "0m" reads as a measured fact, not as an absence of one.
 */
export function buildCompletionSummary(input: {
  officePresenceSeconds: number | null;
  effectiveWorkSeconds: number | null;
  breakSeconds: number | null;
  breakCount: number | null;
}): CompletionSummary | null {
  if (typeof input.officePresenceSeconds !== 'number' || input.officePresenceSeconds < 0) {
    return null;
  }
  return {
    officePresence: formatDuration(input.officePresenceSeconds),
    effectiveWork: formatDuration(input.effectiveWorkSeconds ?? 0),
    breakTime: formatDuration(input.breakSeconds ?? 0),
    breakCount: Math.max(0, Math.floor(input.breakCount ?? 0)),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Presentation
// ─────────────────────────────────────────────────────────────────────────────

export interface ReminderActionOffer {
  action: WorkdayReminderAction;
  label: string;
  /** The one the client should make prominent. */
  primary: boolean;
  /** SNOOZE only. The duration this particular button asks for. */
  snoozeMinutes?: number;
}

export interface ReminderPresentation {
  presentationKey: string;
  reminderId: string;
  type: WorkdayReminderType;
  title: string;
  body: string;
  soundKey: string;
  snoozeCount: number;
  snoozesRemaining: number;
  /** The menu, so the client renders one button per offered duration. */
  snoozeChoices: number[];
  /** Which automatic ring this is, 1-based. Always 1 for a completion. */
  ringAttempt: number;
  ringsRemaining: number;
  dueAt: string;
  /** Transport attempts for THIS ring. Not a new alarm; a repeat of one. */
  deliveryAttempt: number;
  actions: ReminderActionOffer[];
  /** WORKDAY_END only. The day's numbers, already made safe to print. */
  completion?: CompletionSummary | null;
}

/** Minutes as something a person reads. "95" is not a useful thing to show. */
export function humaniseMinutes(minutes: number): string {
  const n = Math.max(0, Math.floor(minutes));
  if (n < 60) return `${n} minute${n === 1 ? '' : 's'}`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  const hours = `${h} hour${h === 1 ? '' : 's'}`;
  return m === 0 ? hours : `${hours} ${m} minute${m === 1 ? '' : 's'}`;
}

export interface PresentationInput {
  id: string;
  type: WorkdayReminderType;
  snoozeCount: number;
  maxSnoozes: number;
  ringAttempt: number;
  maxRingAttempts: number;
  soundKey: string;
  dueAt: Date;
  deliveryAttemptCount: number;
  /** BREAK_RESUME only: how long the break has been running, at delivery time. */
  breakMinutes?: number;
  /** WORKDAY_END only: when presence was completed, as a person would say it. */
  completedAtLabel?: string;
  /** WORKDAY_END only. Omitted entirely when the numbers are not trustworthy. */
  completion?: CompletionSummary | null;
  snoozeChoices: number[];
}

/**
 * What the client is told to show.
 *
 * A SNOOZE IS ONLY OFFERED WHEN A SNOOZE WOULD ACTUALLY WORK. Offering a
 * control that the server will then refuse is the same lie as a disabled toggle
 * for a setting that does not exist: it makes the employee think the system is
 * broken, or that they did something wrong, when the truth is simply that they
 * have used all six.
 *
 * A COMPLETION IS NOT AN ALARM, and is therefore offered neither a snooze nor a
 * repeat. It says a thing that has already happened -- the required presence is
 * done -- and there is nothing to postpone. Snoozing "your day is complete"
 * would ask the system to tell you again later that something was true earlier,
 * which is not a request anybody means to make.
 *
 * The break copy states elapsed break time and nothing else about it. Break
 * length is an attendance matter, decided by the attendance engine from punch
 * evidence, and a notification hinting at deductions would be inventing a
 * consequence this subsystem has no part in.
 */
export function buildPresentation(input: PresentationInput): ReminderPresentation {
  const remaining = snoozesRemaining(input);
  const choices = Array.isArray(input.snoozeChoices) ? input.snoozeChoices : [];
  const actions: ReminderActionOffer[] = [];

  if (input.type === 'BREAK_RESUME') {
    actions.push({ action: 'RESUME_WORK', label: 'Resume work', primary: true });
    // One button per offered duration. A single "Snooze" that silently picked
    // five would make the ten-minute option unreachable from the alarm itself.
    if (remaining > 0) {
      for (const minutes of choices) {
        actions.push({
          action: 'SNOOZE',
          label: `Remind me in ${minutes} min`,
          primary: false,
          snoozeMinutes: minutes,
        });
      }
    }
    actions.push({ action: 'STOP_ALARM', label: 'Stop alarm', primary: false });
  } else {
    actions.push({ action: 'END_WORKDAY', label: 'End workday', primary: true });
    actions.push({ action: 'DISMISS', label: 'Dismiss', primary: false });
  }

  const isBreak = input.type === 'BREAK_RESUME';

  const title = isBreak ? 'Still on break' : 'Your workday is complete';

  const body = isBreak
    ? `You have been on break for ${humaniseMinutes(input.breakMinutes ?? 0)}.`
    : input.completedAtLabel
      ? `You completed your required office presence at ${input.completedAtLabel}.`
      : 'You have completed your required office presence.';

  return {
    presentationKey: presentationKey(input),
    reminderId: input.id,
    type: input.type,
    title,
    body,
    soundKey: input.soundKey,
    snoozeCount: input.snoozeCount,
    snoozesRemaining: isBreak ? remaining : 0,
    snoozeChoices: isBreak && remaining > 0 ? choices : [],
    ringAttempt: input.ringAttempt,
    ringsRemaining: isBreak ? ringsRemaining(input) : 0,
    dueAt: input.dueAt.toISOString(),
    deliveryAttempt: input.deliveryAttemptCount,
    actions,
    completion: isBreak ? null : (input.completion ?? null),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Truth
// ─────────────────────────────────────────────────────────────────────────────

/** Why a due reminder was not delivered. Each is a fact about the world moving on. */
export type TruthFailure =
  | 'SESSION_CLOSED'
  | 'BREAK_ALREADY_ENDED'
  | 'NO_LONGER_ON_BREAK'
  | 'REMINDER_RESOLVED'
  | 'TOO_LATE';

export const TRUTH_FAILURE_REASON: Record<TruthFailure, string> = {
  SESSION_CLOSED: 'The workday had already ended.',
  BREAK_ALREADY_ENDED: 'The break had already ended.',
  NO_LONGER_ON_BREAK: 'The employee was no longer on break.',
  REMINDER_RESOLVED: 'The reminder had already been resolved.',
  TOO_LATE: 'The reminder was too old to be worth delivering.',
};

/** TOO_LATE is a miss; everything else is the world having moved on legitimately. */
export function outcomeFor(failure: TruthFailure): 'CANCELLED' | 'EXPIRED' {
  return failure === 'TOO_LATE' ? 'EXPIRED' : 'CANCELLED';
}
