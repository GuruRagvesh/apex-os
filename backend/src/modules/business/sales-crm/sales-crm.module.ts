import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { SalesCrmAccessModule } from './access/sales-crm-access.module';

@Module({
  imports: [SalesCrmAccessModule],
  controllers: [LeadsController],
  providers: [LeadsService],
  exports: [LeadsService],
})
export class SalesCrmModule {}
