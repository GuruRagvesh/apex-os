import { Module } from '@nestjs/common';
import { AutomationService } from './automation.service';
import { OverdueAlertsService } from './overdue-alerts.service';
import { NotificationsModule } from '../../operations/notifications/notifications.module';
import { TicketsModule } from '../../operations/tickets/tickets.module';
import { BusinessCalendarModule } from '../attendance/calendar/business-calendar.module';
import { EmployeeTimelineModule } from '../attendance/timeline/employee-timeline.module';

@Module({
  imports: [NotificationsModule, TicketsModule, BusinessCalendarModule, EmployeeTimelineModule],
  providers: [AutomationService, OverdueAlertsService],
})
export class AutomationModule {}
