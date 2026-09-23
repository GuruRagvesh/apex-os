import { api, unwrap as r } from '@apex/shared-auth';
import type { ReminderPresentation } from './reminder-presentation';

/**
 * Workday reminder transport.
 *
 * THE ONLY PLACE REMINDER CACHE KEYS ARE SPELLED, and every one carries the
 * viewer. The Comp Off closeout found the same class of bug in four different
 * spellings across three screens, all reading one authenticated endpoint under
 * a bare key -- so this file starts scoped rather than getting there after the
 * fact. `/workday/reminders/active` answers with THIS caller's own alarms and
 * nothing else, but the same failure applies regardless: an unscoped key hands
 * the previous viewer's active reminder to the next person in the same tab
 * after a logout.
 */

const BASE = '/workday/reminders';

export const reminderKeys = {
  active: (userId: string | null | undefined) =>
    ['workday-reminders-active', userId ?? 'anonymous'] as const,
};

export async function getActiveReminders(): Promise<ReminderPresentation[]> {
  const out = await r<ReminderPresentation[]>(api.get(`${BASE}/active`));
  return Array.isArray(out) ? out : [];
}

export interface ReminderActionResult {
  message: string;
  reminder: {
    id: string;
    presentationKey: string;
    type: string;
    status: string;
    snoozeCount: number;
    snoozesRemaining: number;
    ringAttempt: number;
    ringsRemaining: number;
    dueAt: string;
    action: string | null;
  };
}

/**
 * Push a reminder forward. `minutes` MUST be one of the choices the server
 * already sent on this presentation's SNOOZE actions -- see
 * reminder-presentation.ts's actionsOf(). This transport does not validate
 * that; the server does, and refuses anything else.
 */
export async function snoozeReminder(id: string, minutes: number): Promise<ReminderActionResult> {
  return r<ReminderActionResult>(api.post(`${BASE}/${id}/snooze`, { minutes }));
}

export async function stopAlarm(id: string): Promise<ReminderActionResult> {
  return r<ReminderActionResult>(api.post(`${BASE}/${id}/stop-alarm`, {}));
}

export async function resumeFromReminder(id: string): Promise<ReminderActionResult> {
  return r<ReminderActionResult>(api.post(`${BASE}/${id}/resume`, {}));
}

export async function endWorkdayFromReminder(id: string): Promise<ReminderActionResult> {
  return r<ReminderActionResult>(api.post(`${BASE}/${id}/end-workday`, {}));
}

export async function dismissReminder(id: string): Promise<ReminderActionResult> {
  return r<ReminderActionResult>(api.post(`${BASE}/${id}/dismiss`, {}));
}
