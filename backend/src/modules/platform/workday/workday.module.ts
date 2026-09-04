import { Module } from '@nestjs/common';
import { WorkdayController } from './workday.controller';
import { WorkdayService } from './workday.service';
import { NotificationsModule } from '../../operations/notifications/notifications.module';
import { TicketsModule } from '../../operations/tickets/tickets.module'; // for ticketLedger if needed
import { WorkdayReminderModule } from './reminders/workday-reminder.module';
import { WorkdayReminderController } from './reminders/workday-reminder.controller';

/**
 * WorkdayReminderModule is imported, never the reverse.
 *
 * WorkdayService schedules and cancels reminders, so the reminder domain must
 * not know WorkdayService exists. The one place a reminder needs to perform an
 * authoritative workday operation, the operation is passed to it as a function
 * from the controller below -- which is declared here precisely because this is
 * the module that can see both sides without a forwardRef.
 */
@Module({
  imports: [NotificationsModule, TicketsModule, WorkdayReminderModule],
  controllers: [WorkdayController, WorkdayReminderController],
  providers: [WorkdayService],
  exports: [WorkdayService],
})
export class WorkdayModule {}
