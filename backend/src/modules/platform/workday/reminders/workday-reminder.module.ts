import { Module } from '@nestjs/common';
import { DailyContextModule } from '../../attendance/context/daily-context.module';
import { DailyAttendanceModule } from '../../attendance/evaluation/daily-attendance.module';
import { GatewayModule } from '../../gateway/gateway.module';
import { SettingsModule } from '../../settings/settings.module';
import { InAppSocketDelivery } from './in-app-socket-delivery';
import { WorkdayReminderSchedulerService } from './workday-reminder-scheduler.service';
import { WorkdayReminderSettingsService } from './workday-reminder-settings.service';
import { WorkdayReminderService } from './workday-reminder.service';
import { WORKDAY_REMINDER_DELIVERIES } from './workday-reminder-delivery.interface';

/**
 * Workday reminders (Phase 8C-A).
 *
 * READS FROM ATTENDANCE; WRITES NOTHING BACK. A break or completion reminder
 * is a nudge, not an attendance input -- nothing in this module ever creates,
 * revises or persists a DailyAttendance row, a punch, or a policy value. But
 * the WORKDAY_END completion time IS an attendance fact, and Section 12's
 * ruling was explicit: it must use the exact resolvers Attendance itself uses
 * for the required-presence figure and the effective (correction-aware)
 * punch in, not a second interpretation kept in this module. DailyContextModule
 * and DailyAttendanceModule are imported for exactly that read, and only that.
 *
 * There is no controller in this module. The action API needs WorkdayService,
 * which depends on this module, so WorkdayModule declares that controller. See
 * workday-reminder.controller.ts.
 */
@Module({
  imports: [GatewayModule, SettingsModule, DailyContextModule, DailyAttendanceModule],
  providers: [
    WorkdayReminderSettingsService,
    WorkdayReminderService,
    WorkdayReminderSchedulerService,
    InAppSocketDelivery,
    {
      // A LIST, with one entry today.
      //
      // Web Push and a native alarm are known future channels, and the service
      // already fans out across every channel that believes it can reach the
      // user. Registering them later is adding to this array; it is not
      // reopening the delivery path and hoping the branching still holds.
      provide: WORKDAY_REMINDER_DELIVERIES,
      useFactory: (inApp: InAppSocketDelivery) => [inApp],
      inject: [InAppSocketDelivery],
    },
  ],
  exports: [WorkdayReminderService, WorkdayReminderSettingsService],
})
export class WorkdayReminderModule {}
