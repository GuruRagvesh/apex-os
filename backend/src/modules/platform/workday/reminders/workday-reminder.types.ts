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
  snoozeCount: number;
}

/**
 * THE CLIENT'S DEDUPE IDENTITY. Not the reminder id alone.
 *
 * Delivery is at-least-once, so the same reminder legitimately arrives more
 * than once for one obligation — a claim that went stale, a socket that
 * reconnected. The client must recognise those and refresh a banner already on
 * screen rather than sound a second alarm.
 *
 * But a snooze is a NEW obligation on the same row. The employee asked to be
 * disturbed again in five minutes, and if the client deduped on the id it would
 * silently swallow exactly the alarm the employee asked for. Folding the snooze
 * count into the key makes "the same nudge, again" and "the next nudge"
 * different things, which is what they are.
 */
export function presentationKey(reminder: ReminderIdentity): string {
  return `${reminder.id}:${reminder.snoozeCount}`;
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
  /** Minutes a snooze pushes a reminder forward. */
  snoozeMinutes: number;
  /** How many times one reminder may be pushed forward. 0 disables snoozing. */
  maximumSnoozes: number;
  workdayEndRemindersEnabled: boolean;
  defaultSoundKey: string;
}

export const DEFAULT_REMINDER_SETTINGS: WorkdayReminderSettings = {
  enabled: false,
  breakRemindersEnabled: true,
  firstReminderAfterMinutes: 15,
  snoozeMinutes: 5,
  maximumSnoozes: 6,
  workdayEndRemindersEnabled: true,
  defaultSoundKey: SYSTEM_DEFAULT_SOUND,
};

export const SETTINGS_BOUNDS = {
  firstReminderAfterMinutes: { min: 1, max: 120 },
  snoozeMinutes: { min: 1, max: 60 },
  maximumSnoozes: { min: 0, max: 12 },
} as const;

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
    'snoozeMinutes',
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

export function isStale(dueAt: Date, now: Date): boolean {
  return now.getTime() - dueAt.getTime() > REMINDER_STALE_AFTER_MS;
}

// ─────────────────────────────────────────────────────────────────────────────
// Presentation
// ─────────────────────────────────────────────────────────────────────────────

export interface ReminderActionOffer {
  action: WorkdayReminderAction;
  label: string;
  /** The one the client should make prominent. */
  primary: boolean;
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
  snoozeMinutes: number;
  dueAt: string;
  deliveryAttempt: number;
  actions: ReminderActionOffer[];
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
  soundKey: string;
  dueAt: Date;
  deliveryAttemptCount: number;
  /** BREAK_RESUME only: how long the break has been running, at delivery time. */
  breakMinutes?: number;
  /** WORKDAY_END only: the scheduled end, as a person would say it. */
  scheduledEndLabel?: string;
  snoozeMinutes: number;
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
 * The copy states elapsed break time and nothing else about it. Break length is
 * an attendance matter, decided by the attendance engine from punch evidence,
 * and a notification that hinted at deductions would be inventing a consequence
 * this subsystem has no part in.
 */
export function buildPresentation(input: PresentationInput): ReminderPresentation {
  const remaining = snoozesRemaining(input);
  const actions: ReminderActionOffer[] = [];

  if (input.type === 'BREAK_RESUME') {
    actions.push({ action: 'RESUME_WORK', label: 'Resume work', primary: true });
    if (remaining > 0) {
      actions.push({
        action: 'SNOOZE',
        label: `Remind me in ${input.snoozeMinutes} min`,
        primary: false,
      });
    }
    actions.push({ action: 'STOP_ALARM', label: 'Stop alarm', primary: false });
  } else {
    actions.push({ action: 'END_WORKDAY', label: 'End workday', primary: true });
    if (remaining > 0) {
      actions.push({
        action: 'SNOOZE',
        label: `Remind me in ${input.snoozeMinutes} min`,
        primary: false,
      });
    }
    actions.push({ action: 'DISMISS', label: 'Dismiss', primary: false });
  }

  const title =
    input.type === 'BREAK_RESUME' ? 'Still on break' : 'Your workday is over';

  const body =
    input.type === 'BREAK_RESUME'
      ? `You have been on break for ${humaniseMinutes(input.breakMinutes ?? 0)}.`
      : input.scheduledEndLabel
        ? `Your workday was scheduled to end at ${input.scheduledEndLabel}.`
        : 'Your workday was scheduled to end.';

  return {
    presentationKey: presentationKey(input),
    reminderId: input.id,
    type: input.type,
    title,
    body,
    soundKey: input.soundKey,
    snoozeCount: input.snoozeCount,
    snoozesRemaining: remaining,
    snoozeMinutes: input.snoozeMinutes,
    dueAt: input.dueAt.toISOString(),
    deliveryAttempt: input.deliveryAttemptCount,
    actions,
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
