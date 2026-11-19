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

/**
 * Insights (dashboards 01-10). Phase 1: dashboard 01, Attendance.
 *
 * Read-only by construction: no provider here creates, updates, upserts or
 * deletes anything. Imported modules are used only for their read methods:
 * processing mode (settings read), company calendar, leave balance and
 * available comp-off credits. PrismaService, TVAService and
 * OperationalHierarchyScopeService come from the global CommonModule.
 */
@Module({
  imports: [SettingsModule, AttendanceProcessingModule, BusinessCalendarModule, LeaveModule, PolicyVersionModule],
  controllers: [InsightsController],
  providers: [InsightsScopeService, InsightsAvailabilityService, AttendanceInsightsService],
})
export class InsightsModule {}
