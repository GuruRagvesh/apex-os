import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HrAnalyticsModule } from '../hr-analytics/hr-analytics.module';
import { AttendanceConsoleModule } from '../attendance/console/attendance-console.module';
import { HrAccessService } from '../hr-analytics/hr-access.service';
import { HrAttendanceService } from '../hr-analytics/attendance/hr-attendance.service';
import { TeamAnalyticsController, WorkAnalyticsController } from './work-analytics.controller';
import { WorkAccessService } from './work-access.service';
import { WorkAnalyticsService } from './work-analytics.service';
import { WorkdayAnalyticsService } from './workday/workday-analytics.service';
import { TicketsAnalyticsService } from './tickets/tickets-analytics.service';
import { TeamTodayService } from './team/team-today.service';
import { ProductivityAnalyticsService } from './productivity/productivity-analytics.service';

/**
 * Analytics -> Work and Productivity (Tickets, Workday, Productivity) and
 * Team. PR 1: switches, access, scope and the response frame of every view.
 * PR 2: Tickets (tickets/). PR 5: Productivity (productivity/).
 * PrismaService and OperationalHierarchyScopeService come from the global
 * CommonModule; HrScopeService (the shared people filter) from HrAnalyticsModule.
 * Team -> Today reads attendance through HrAttendanceService, registered here
 * unchanged (HrAnalyticsModule does not export it); its HrAccessService and
 * MonthlyAttendanceReportService (AttendanceConsoleModule) come with it.
 */
@Module({
  imports: [FeatureFlagsModule, HrAnalyticsModule, AttendanceConsoleModule],
  controllers: [WorkAnalyticsController, TeamAnalyticsController],
  providers: [WorkAccessService, WorkAnalyticsService, TicketsAnalyticsService, WorkdayAnalyticsService, HrAccessService, HrAttendanceService, TeamTodayService, ProductivityAnalyticsService],
})
export class WorkAnalyticsModule {}
