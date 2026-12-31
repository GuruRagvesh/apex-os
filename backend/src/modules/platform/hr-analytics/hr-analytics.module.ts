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
import { DailyAttendanceModule } from '../attendance/evaluation/daily-attendance.module';
import { AttendanceRulesModule } from '../attendance/rules/attendance-rules.module';
import { PunchPhotoStorageModule } from '../attendance/punch/punch-photo-storage.module';
import { LeaveModule } from '../../operations/leave/leave.module';
import { AbsentDaysService } from './absent-days/absent-days.service';
import { AbsentDaysController } from './absent-days/absent-days.controller';
import { RegisterEditService } from './register-edit/register-edit.service';
import { RegisterEditController } from './register-edit/register-edit.controller';
import { HrExportService } from './export/hr-export.service';
import { HrExportController } from './export/hr-export.controller';

/**
 * Analytics → HR Management (People, Attendance, Assets). PR 1: access and
 * scope only. PrismaService and OperationalHierarchyScopeService come from the
 * global CommonModule.
 */
@Module({
  imports: [FeatureFlagsModule, AttendanceConsoleModule, AttendanceProcessingModule, DailyAttendanceModule, LeaveModule, AttendanceRulesModule, PunchPhotoStorageModule],
  controllers: [HrAnalyticsController, AbsentDaysController, HrExportController, RegisterEditController],
  providers: [HrScopeService, HrAccessService, HrPeopleService, HrAttendanceService, HrAssetsService, AbsentDaysService, HrExportService, RegisterEditService],
  exports: [HrScopeService],
})
export class HrAnalyticsModule {}
