import { Module } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { HomeInsightsService } from './home-insights.service';
import { HomeExperienceService } from './home-experience.service';
import { TeamInsightsService } from './team-insights.service';
import { HomeCarouselService } from './home-carousel.service';
import { DashboardController } from './dashboard.controller';
import { HomeController } from './home.controller';
import { LeaveModule } from '../../operations/leave/leave.module';
import { NotificationsModule } from '../../operations/notifications/notifications.module';
import { BusinessCalendarModule } from '../attendance/calendar/business-calendar.module';
import { MyAttendanceV2Module } from '../attendance/v2/my-attendance-v2.module';
import { PunchPhotoStorageModule } from '../attendance/punch/punch-photo-storage.module';

@Module({
  imports: [LeaveModule, NotificationsModule, BusinessCalendarModule, MyAttendanceV2Module, PunchPhotoStorageModule],
  providers: [DashboardService, HomeInsightsService, HomeExperienceService, HomeCarouselService, TeamInsightsService],
  controllers: [DashboardController, HomeController],
})
export class DashboardModule {}
