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
import { TeamApprovalsService } from './team/team-approvals.service';
import { TicketsModule } from '../../operations/tickets/tickets.module';
import { LeaveModule } from '../../operations/leave/leave.module';
import { AssetsModule } from '../../operations/assets/assets.module';
import { RegularizationModule } from '../attendance/regularization/regularization.module';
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
 * Team -> Approvals reads what the viewer can decide through the owning
 * modules' exported services: Tickets, Leave, Regularization (corrections)
 * and Assets (AssetTicketsService, exported for this).
 */
@Module({
  imports: [FeatureFlagsModule, HrAnalyticsModule, AttendanceConsoleModule, TicketsModule, LeaveModule, RegularizationModule, AssetsModule],
  controllers: [WorkAnalyticsController, TeamAnalyticsController],
  providers: [WorkAccessService, WorkAnalyticsService, TicketsAnalyticsService, WorkdayAnalyticsService, HrAccessService, HrAttendanceService, TeamTodayService, TeamApprovalsService, ProductivityAnalyticsService],
})
export class WorkAnalyticsModule {}
