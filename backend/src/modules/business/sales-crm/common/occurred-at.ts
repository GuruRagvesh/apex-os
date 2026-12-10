import { BadRequestException } from '@nestjs/common';

/**
 * How far behind the server clock a submitted time may be before it is refused. The picker works in whole minutes and
 * the browser clock can run a little slow, so "now" can arrive a minute or so late; inside this margin the time is
 * moved up to the server's "now" instead of being refused.
 */
export const OCCURRED_AT_CLOCK_SKEW_MS = 2 * 60 * 1000;

export const OCCURRED_AT_PAST_MESSAGE = 'Date & time cannot be in the past';

/**
 * The time of an activity, stage change, call or completed follow-up, as the person chose it in the Date & time picker.
 * Not sent: the server's own clock. Now or any later time is accepted; an earlier time is refused with 400, so the rule
 * holds even when the picker is bypassed. Never returns a time earlier than `now`.
 */
export function resolveOccurredAt(value: string | undefined | null, now: Date = new Date()): Date {
  if (value === undefined || value === null || value === '') return now;
  const chosen = new Date(value);
  if (Number.isNaN(chosen.getTime())) throw new BadRequestException('occurredAt must be a valid date and time');
  if (chosen.getTime() < now.getTime() - OCCURRED_AT_CLOCK_SKEW_MS) throw new BadRequestException(OCCURRED_AT_PAST_MESSAGE);
  return chosen.getTime() < now.getTime() ? now : chosen;
}

/** Like resolveOccurredAt, but "not sent" stays undefined (for tables whose column defaults to now()). */
export function optionalOccurredAt(value: string | undefined | null, now: Date = new Date()): Date | undefined {
  return value === undefined || value === null || value === '' ? undefined : resolveOccurredAt(value, now);
}
