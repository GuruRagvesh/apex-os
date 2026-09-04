import { Injectable, Logger } from '@nestjs/common';
import { EventsGateway } from '../../gateway/events.gateway';
import type {
  DeliveryOutcome,
  ReminderDeliveryEnvelope,
  WorkdayReminderDelivery,
} from './workday-reminder-delivery.interface';

/**
 * The first delivery layer: an open Apex OS tab.
 *
 * It is the honest one to build first because it is the only one that needs no
 * device registration, no provider, and no permission prompt — and because it
 * is the case that covers somebody sitting at their desk, which is where nearly
 * every break in this company is taken.
 *
 * WHAT IT CANNOT DO, STATED PLAINLY: it cannot ring a locked phone, and it
 * cannot ring a closed laptop. Web Push and a native alarm are the layers for
 * that, and they are deliberately later phases rather than something this class
 * quietly half-does.
 */
@Injectable()
export class InAppSocketDelivery implements WorkdayReminderDelivery {
  readonly channel = 'in-app';
  private readonly logger = new Logger('WorkdayReminderDelivery');

  constructor(private readonly gateway: EventsGateway) {}

  async canReach(userId: string): Promise<boolean> {
    try {
      return await this.gateway.hasUserConnection(userId);
    } catch (err: any) {
      // A gateway that cannot answer is not the same as a user who is absent.
      // Saying "cannot reach" here would silently stop alarms company-wide the
      // first time socket.io changed shape, so the attempt is made anyway and
      // the emit reports its own result.
      this.logger.warn(`[reminders] presence check failed: ${err?.message}`);
      return true;
    }
  }

  async deliver(envelope: ReminderDeliveryEnvelope): Promise<DeliveryOutcome> {
    try {
      this.gateway.emitWorkdayReminder(envelope.userId, envelope.presentation);
      return { handedOff: true, detail: this.channel };
    } catch (err: any) {
      return { handedOff: false, detail: err?.message ?? 'socket emit failed' };
    }
  }
}
