import type { ReminderPresentation } from './workday-reminder.types';

/**
 * A transport that can put a reminder in front of somebody.
 *
 * The interface exists now, with exactly one implementation, because the two
 * layers we already know are coming — Web Push and a native alarm — differ from
 * the socket in ways that would otherwise be discovered by rewriting the
 * service. They are registered channels, not special cases inside a method.
 */

export interface ReminderDeliveryEnvelope {
  userId: string;
  presentation: ReminderPresentation;
}

export interface DeliveryOutcome {
  /**
   * WAS IT HANDED TO THE TRANSPORT. Not "did the employee receive it".
   *
   * Nothing at this layer can know the second thing: a socket write succeeds
   * into a browser that was closing, and a push accepted by a provider may
   * never reach a locked phone. Naming the field for the weaker claim is what
   * keeps us from later reading it as the stronger one — and the stronger claim
   * has an honest source, which is the employee pressing a button.
   */
  handedOff: boolean;
  /** Free text for the log. Never shown to an employee. */
  detail?: string;
}

export interface WorkdayReminderDelivery {
  /** Stable identifier for logs and, later, per-channel settings. */
  readonly channel: string;

  /**
   * True when this channel has some reason to believe it can reach the user.
   *
   * The socket knows whether a room has members; push will know whether a
   * subscription exists. A channel that cannot reach anybody should say so
   * rather than reporting a successful hand-off into nothing.
   */
  canReach(userId: string): Promise<boolean>;

  deliver(envelope: ReminderDeliveryEnvelope): Promise<DeliveryOutcome>;
}

/** Injection token: the service depends on the set of channels, not on any one. */
export const WORKDAY_REMINDER_DELIVERIES = 'WORKDAY_REMINDER_DELIVERIES';
