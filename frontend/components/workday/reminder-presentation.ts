/**
 * How the workday reminder alarm and completion banner present what the
 * server said.
 *
 * Pure. No React, no socket, no audio, no clock of its own — every function
 * that needs "now" is handed it. The rule this file exists to keep is the same
 * one comp-off-presentation.ts keeps: THE SCREEN NEVER DECIDES ANYTHING. Which
 * actions are offered, what a button asks for, how long a break has run, what
 * the completion banner's numbers are — all of it arrives already decided from
 * buildPresentation() on the server. This file reads that decision; it never
 * remakes it.
 */

export type ReminderType = 'BREAK_RESUME' | 'WORKDAY_END';
export type ReminderAction = 'RESUME_WORK' | 'SNOOZE' | 'STOP_ALARM' | 'END_WORKDAY' | 'DISMISS';

export interface ReminderActionOffer {
  action: ReminderAction;
  label: string;
  primary: boolean;
  /** SNOOZE only. The exact duration this button asks for. */
  snoozeMinutes?: number;
}

export interface CompletionSummary {
  officePresence: string;
  effectiveWork: string;
  breakTime: string;
  breakCount: number;
}

export interface ReminderPresentation {
  presentationKey: string;
  reminderId: string;
  type: ReminderType;
  title: string;
  body: string;
  soundKey: string;
  snoozeCount: number;
  snoozesRemaining: number;
  snoozeChoices: number[];
  ringAttempt: number;
  ringsRemaining: number;
  dueAt: string;
  deliveryAttempt: number;
  actions: ReminderActionOffer[];
  completion?: CompletionSummary | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Dedupe
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Should this presentation sound and (re)surface, given what was last shown
 * for this reminder?
 *
 * presentationKey is `reminderId:snoozeCount:ringAttempt` — see the server's
 * own comment on presentationKey() for why all three parts are load-bearing.
 * Comparing the WHOLE key, not the reminder id alone, is what keeps three
 * things distinct:
 *
 *   TRANSPORT RETRY — the same key arrives twice (a stale socket reconnected,
 *     a delivery claim expired and re-emitted). Same key -> false: refresh
 *     whatever is on screen, do not sound again for one obligation.
 *
 *   AN AUTOMATIC REPEAT — ringAttempt advanced. Different key -> true: this is
 *     a genuinely new ring the employee has not been alerted to.
 *
 *   A NEW SNOOZE CYCLE — snoozeCount advanced (ringAttempt resets alongside
 *     it on the server, so the key changes there too). Different key -> true.
 *
 * `lastKey` is null the first time a reminder is ever seen this page-load,
 * which correctly presents it — there is nothing to have already deduped
 * against yet.
 */
export function shouldPresent(lastKey: string | null, incoming: ReminderPresentation): boolean {
  return lastKey !== incoming.presentationKey;
}

/**
 * The reminder id this presentation belongs to, keyed for a dedupe map.
 *
 * A tiny wrapper, kept only because a caller building `Map<string, string>`
 * should not have to know the field is called `reminderId` rather than `id`.
 */
export function dedupeMapKey(presentation: ReminderPresentation): string {
  return presentation.reminderId;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sorting into the two surfaces
// ─────────────────────────────────────────────────────────────────────────────

export interface GroupedReminders {
  breaks: ReminderPresentation[];
  completions: ReminderPresentation[];
}

/**
 * Splits the active list into the two surfaces that render it.
 *
 * A completion and a break CAN be active at once -- required presence was
 * reached while the employee happens to also be on a break past its own
 * reminder -- so both lists are returned rather than one screen assuming the
 * other is empty.
 */
export function groupReminders(presentations: ReminderPresentation[]): GroupedReminders {
  const breaks: ReminderPresentation[] = [];
  const completions: ReminderPresentation[] = [];
  for (const p of presentations) {
    if (p.type === 'WORKDAY_END') completions.push(p);
    else breaks.push(p);
  }
  return { breaks, completions };
}

/** The action offers of one kind, in the order the server sent them. */
export function actionsOf(
  presentation: ReminderPresentation,
  action: ReminderAction,
): ReminderActionOffer[] {
  return presentation.actions.filter((a) => a.action === action);
}

export function hasAction(presentation: ReminderPresentation, action: ReminderAction): boolean {
  return presentation.actions.some((a) => a.action === action);
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Turns a server refusal into something a person can act on.
 *
 * The server's own message is PREFERRED when it has one -- it can say things
 * this file cannot know, like exactly which snooze durations are configured.
 */
export function describeReminderError(err: any): string {
  const fromServer =
    err?.response?.data?.message ?? err?.data?.message ?? err?.message ?? null;
  if (typeof fromServer === 'string' && fromServer.trim() && !isOpaque(fromServer)) {
    return fromServer.trim();
  }
  return 'That could not be done. Please try again, or use the workday bar directly.';
}

/** Framework noise that tells a person nothing. */
function isOpaque(message: string): boolean {
  return /^(Request failed|Network Error|Internal server error|\d{3}\b)/i.test(message.trim());
}

/**
 * Whether a failure means this reminder is already gone -- decided by
 * somebody else, expired, or never this employee's to begin with.
 *
 * These are the ones where re-reading fixes it, so the screen refetches
 * `active` and lets the list correct itself instead of asking the employee to
 * retry the same action.
 */
export function isStaleReminderError(err: any): boolean {
  const status = err?.response?.status ?? err?.status ?? null;
  return status === 404 || status === 409;
}
