import { Module } from '@nestjs/common';
import { EmployeeTimelineModule } from '../../attendance/timeline/employee-timeline.module';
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
 * DEPENDS ON NOTHING IN ATTENDANCE, DELIBERATELY.
 *
 * The settings screen HR uses will live in the attendance control centre,
 * because that is where HR already goes. Ownership is the opposite direction: a
 * break alarm is a workday concern, and an import here from the attendance
 * evaluator or the payroll report would be the first step towards a reminder
 * becoming an attendance input. It never is one.
 *
 * There is no controller in this module. The action API needs WorkdayService,
 * which depends on this module, so WorkdayModule declares that controller. See
 * workday-reminder.controller.ts.
 */
@Module({
  // The completion trigger is an ATTENDANCE fact, so this module reads the
  // employee timeline rather than keeping its own idea of which shift applied.
  imports: [GatewayModule, SettingsModule, EmployeeTimelineModule],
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
