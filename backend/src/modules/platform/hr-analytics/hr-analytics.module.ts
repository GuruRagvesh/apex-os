import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HrAnalyticsController } from './hr-analytics.controller';
import { HrAccessService } from './hr-access.service';
import { HrScopeService } from './hr-scope.service';
import { HrPeopleService } from './people/hr-people.service';

/**
 * Analytics → HR Management (People, Attendance, Assets). PR 1: access and
 * scope only. PrismaService and OperationalHierarchyScopeService come from the
 * global CommonModule.
 */
@Module({
  imports: [FeatureFlagsModule],
  controllers: [HrAnalyticsController],
  providers: [HrScopeService, HrAccessService, HrPeopleService],
  exports: [HrScopeService],
})
export class HrAnalyticsModule {}
