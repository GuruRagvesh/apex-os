import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { AttendanceProcessingModule } from '../attendance/processing/attendance-processing.module';
import { BusinessCalendarModule } from '../attendance/calendar/business-calendar.module';
import { LeaveModule } from '../../operations/leave/leave.module';
import { PolicyVersionModule } from '../attendance/policy/policy-version.module';
import { InsightsController } from './insights.controller';
import { InsightsScopeService } from './insights-scope.service';
import { InsightsAvailabilityService } from './insights-availability.service';
import { AttendanceInsightsService } from './attendance/attendance-insights.service';
import { LeaveInsightsService } from './leave/leave-insights.service';
import { LeaveInsightsController } from './leave/leave-insights.controller';
import { DataHealthInsightsService } from './data-health/data-health-insights.service';
import { DataHealthInsightsController } from './data-health/data-health-insights.controller';
import { TicketsInsightsService } from './tickets/tickets-insights.service';
import { TicketsInsightsController } from './tickets/tickets-insights.controller';
import { PeopleInsightsService } from './people/people-insights.service';
import { PeopleInsightsController } from './people/people-insights.controller';
import { WorkdayInsightsService } from './workday/workday-insights.service';
import { WorkdayInsightsController } from './workday/workday-insights.controller';
import { ProjectsInsightsService } from './projects/projects-insights.service';
import { ProjectsInsightsController } from './projects/projects-insights.controller';
import { AssetsInsightsService } from './assets/assets-insights.service';
import { AssetsInsightsController } from './assets/assets-insights.controller';
import { SalesInsightsService } from './sales/sales-insights.service';
import { SalesInsightsController } from './sales/sales-insights.controller';
import { CompanyInsightsService } from './company/company-insights.service';
import { CompanyInsightsController } from './company/company-insights.controller';

/**
 * Insights (dashboards 01-10). Dashboard 01, Attendance; dashboard 02, Leave;
 * dashboard 03, Workday;
 * dashboard 04, Tickets; dashboard 05, Projects; dashboard 06, People;
 * dashboard 07, Assets; dashboard 08, Sales; dashboard 09, Business Overview
 * (counts its own numbers, by the same rules as dashboards 04 and 05 and
 * proven equal to them in i9n; Active Projects through 05's
 * ProjectsInsightsService.activeProjectsWhere and isRunning);
 * dashboard 10, Data health.
 *
 * Read-only by construction: no provider here creates, updates, upserts or
 * deletes anything. Imported modules are used only for their read methods:
 * processing mode (settings read), company calendar, leave balance and
 * available comp-off credits. PrismaService, TVAService and
 * OperationalHierarchyScopeService come from the global CommonModule, and
 * so does TicketTimingService (dashboard 05 uses only its reads, for overdue
 * tickets: getSlaConfig, a settings read, and getTimingState, a pure
 * function). AccessPolicyService is still injected into dashboard 05 but no
 * longer read: Active Projects (05 and 09) selects projects with a member
 * among the people in view (InsightsScopeService.userFilter, so
 * visibleUserIds for team leads and managers; DECISIONS P13, NB9-10).
 */
@Module({
  imports: [SettingsModule, AttendanceProcessingModule, BusinessCalendarModule, LeaveModule, PolicyVersionModule],
  controllers: [InsightsController, LeaveInsightsController, DataHealthInsightsController, TicketsInsightsController, PeopleInsightsController, WorkdayInsightsController, ProjectsInsightsController, AssetsInsightsController, SalesInsightsController, CompanyInsightsController],
  providers: [InsightsScopeService, InsightsAvailabilityService, AttendanceInsightsService, LeaveInsightsService, DataHealthInsightsService, TicketsInsightsService, PeopleInsightsService, WorkdayInsightsService, ProjectsInsightsService, AssetsInsightsService, SalesInsightsService, CompanyInsightsService],
})
export class InsightsModule {}
