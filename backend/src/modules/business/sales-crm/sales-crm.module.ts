import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { SalesCrmAccessModule } from './access/sales-crm-access.module';
import { SalesCrmCommonModule } from './common/sales-crm-common.module';
import { SalesCrmMasterDataModule } from './master-data/sales-crm-master-data.module';
import { FollowupLifecycleService } from './followups/followup-lifecycle.service';
import { LeadAccessPolicy } from './leads/lead-access.policy';
import { LeadActivityService } from './leads/lead-activity.service';
import { LeadCallLogService } from './leads/lead-call-log.service';
import { LeadColumnsService } from './leads/lead-columns.service';
import { LeadNotesService } from './leads/lead-notes.service';
import { LeadOwnershipRecorder } from './leads/lead-ownership.recorder';
import { LeadStageService } from './leads/lead-stage.service';

const LEAD_PROVIDERS = [
  LeadsService,
  LeadAccessPolicy,
  LeadOwnershipRecorder,
  FollowupLifecycleService,
  LeadStageService,
  LeadActivityService,
  LeadCallLogService,
  LeadNotesService,
  LeadColumnsService,
];

@Module({
  imports: [SalesCrmAccessModule, SalesCrmCommonModule, SalesCrmMasterDataModule],
  controllers: [LeadsController],
  providers: LEAD_PROVIDERS,
  // Later work packages (WP-11 follow-ups and ownership) build on these.
  exports: [LeadsService, LeadAccessPolicy, LeadOwnershipRecorder, FollowupLifecycleService],
})
export class SalesCrmModule {}
