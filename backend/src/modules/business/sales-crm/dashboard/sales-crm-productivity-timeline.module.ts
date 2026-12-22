import { Module } from '@nestjs/common';
import { WorkdayModule } from '../../../platform/workday/workday.module';
import { SalesCrmAccessModule } from '../access/sales-crm-access.module';
import { SalesCrmModule } from '../sales-crm.module';
import { SalesCrmProductivityTimelineController } from './sales-crm-productivity-timeline.controller';
import { SalesCrmTimelineEventsService } from './sales-crm-timeline-events.service';

/**
 * The Productivity Timeline on the Sales CRM Dashboard (21 Dec 2026). Its own module so the Sales CRM module never imports
 * the Workday module (and the tickets and notifications behind it): this one joins the two.
 */
@Module({
  imports: [SalesCrmModule, SalesCrmAccessModule, WorkdayModule],
  controllers: [SalesCrmProductivityTimelineController],
  providers: [SalesCrmTimelineEventsService],
})
export class SalesCrmProductivityTimelineModule {}
