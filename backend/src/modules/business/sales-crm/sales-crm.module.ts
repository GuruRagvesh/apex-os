import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { SalesCrmAccessModule } from './access/sales-crm-access.module';
import { SalesCrmCommonModule } from './common/sales-crm-common.module';
import { SalesCrmMasterDataModule } from './master-data/sales-crm-master-data.module';

@Module({
  imports: [SalesCrmAccessModule, SalesCrmCommonModule, SalesCrmMasterDataModule],
  controllers: [LeadsController],
  providers: [LeadsService],
  exports: [LeadsService],
})
export class SalesCrmModule {}
