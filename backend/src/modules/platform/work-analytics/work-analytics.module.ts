import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HrAnalyticsModule } from '../hr-analytics/hr-analytics.module';
import { TeamAnalyticsController, WorkAnalyticsController } from './work-analytics.controller';
import { WorkAccessService } from './work-access.service';
import { WorkAnalyticsService } from './work-analytics.service';
import { WorkdayAnalyticsService } from './workday/workday-analytics.service';

/**
 * Analytics -> Work and Productivity (Tickets, Workday, Productivity) and
 * Team. PR 1: switches, access, scope and the response frame of every view.
 * PrismaService and OperationalHierarchyScopeService come from the global
 * CommonModule; HrScopeService (the shared people filter) from HrAnalyticsModule.
 */
@Module({
  imports: [FeatureFlagsModule, HrAnalyticsModule],
  controllers: [WorkAnalyticsController, TeamAnalyticsController],
  providers: [WorkAccessService, WorkAnalyticsService, WorkdayAnalyticsService],
})
export class WorkAnalyticsModule {}
