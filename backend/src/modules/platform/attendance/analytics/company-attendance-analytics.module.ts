import { Module } from '@nestjs/common';
import { CompanyAttendanceAnalyticsService } from './company-attendance-analytics.service';
import { CompanyAttendanceAnalyticsController } from './company-attendance-analytics.controller';
import { AttendanceConsoleModule } from '../console/attendance-console.module';
import { BusinessCalendarModule } from '../calendar/business-calendar.module';

/**
 * Company Attendance Analytics.
 *
 * Owns no attendance rule and no authority of its own. It imports the console
 * for its scope resolver and the business calendar for what a working day is,
 * then aggregates stored DailyAttendance rows. PrismaService and TVAService
 * arrive through the global CommonModule.
 */
@Module({
  imports: [AttendanceConsoleModule, BusinessCalendarModule],
  controllers: [CompanyAttendanceAnalyticsController],
  providers: [CompanyAttendanceAnalyticsService],
  exports: [CompanyAttendanceAnalyticsService],
})
export class CompanyAttendanceAnalyticsModule {}
