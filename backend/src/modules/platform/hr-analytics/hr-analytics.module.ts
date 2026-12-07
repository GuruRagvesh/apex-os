import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { AttendanceConsoleModule } from '../attendance/console/attendance-console.module';
import { AttendanceProcessingModule } from '../attendance/processing/attendance-processing.module';
import { HrAnalyticsController } from './hr-analytics.controller';
import { HrAccessService } from './hr-access.service';
import { HrScopeService } from './hr-scope.service';
import { HrPeopleService } from './people/hr-people.service';
import { HrAttendanceService } from './attendance/hr-attendance.service';
import { HrAssetsService } from './assets/hr-assets.service';

/**
 * Analytics → HR Management (People, Attendance, Assets). PR 1: access and
 * scope only. PrismaService and OperationalHierarchyScopeService come from the
 * global CommonModule.
 */
@Module({
  imports: [FeatureFlagsModule, AttendanceConsoleModule, AttendanceProcessingModule],
  controllers: [HrAnalyticsController],
  providers: [HrScopeService, HrAccessService, HrPeopleService, HrAttendanceService, HrAssetsService],
  exports: [HrScopeService],
})
export class HrAnalyticsModule {}
