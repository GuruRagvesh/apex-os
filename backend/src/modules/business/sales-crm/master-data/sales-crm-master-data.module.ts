import { Module } from '@nestjs/common';
import { SalesCrmAccessModule } from '../access/sales-crm-access.module';
import { SalesCrmCommonModule } from '../common/sales-crm-common.module';
import { SalesCrmCompanyResolutionController, SalesCrmMasterDataController } from './sales-crm-master-data.controller';
import { SalesCrmMasterDataService } from './sales-crm-master-data.service';

@Module({
  imports: [SalesCrmAccessModule, SalesCrmCommonModule],
  controllers: [SalesCrmMasterDataController, SalesCrmCompanyResolutionController],
  providers: [SalesCrmMasterDataService],
  exports: [SalesCrmMasterDataService],
})
export class SalesCrmMasterDataModule {}
