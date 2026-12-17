import { Module } from '@nestjs/common';
import { SalesCrmAccessModule } from '../../business/sales-crm/access/sales-crm-access.module';
import { SalesCrmModule } from '../../business/sales-crm/sales-crm.module';
import { CrmActivitySource } from './crm-activity.source';
import { EventsController } from './events.controller';

@Module({
  imports: [SalesCrmModule, SalesCrmAccessModule],
  controllers: [EventsController],
  providers: [CrmActivitySource],
})
export class EventsModule {}
