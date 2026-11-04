import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { DataHealthService } from './data-health.service';
import { TicketsModule } from '../../operations/tickets/tickets.module';

@Module({
  imports: [TicketsModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, DataHealthService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
