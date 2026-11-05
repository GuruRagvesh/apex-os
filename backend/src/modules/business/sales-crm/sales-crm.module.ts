import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { SalesCrmAccessModule } from './access/sales-crm-access.module';
import { SalesCrmCommonModule } from './common/sales-crm-common.module';
import { SalesCrmMasterDataModule } from './master-data/sales-crm-master-data.module';
import { FollowupLifecycleService } from './followups/followup-lifecycle.service';
import { FollowupsController } from './followups/followups.controller';
import { FollowupsService } from './followups/followups.service';
import { OwnershipApproverResolver } from './ownership/ownership-approver.resolver';
import { OwnershipTransferController } from './ownership/ownership-transfer.controller';
import { OwnershipTransferService } from './ownership/ownership-transfer.service';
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
  FollowupsService,
  OwnershipApproverResolver,
  OwnershipTransferService,
];

@Module({
  imports: [SalesCrmAccessModule, SalesCrmCommonModule, SalesCrmMasterDataModule],
  controllers: [LeadsController, FollowupsController, OwnershipTransferController],
  providers: LEAD_PROVIDERS,
  // Later work packages (clients, requirements) build on these.
  exports: [LeadsService, LeadAccessPolicy, LeadOwnershipRecorder, FollowupLifecycleService, FollowupsService],
})
export class SalesCrmModule {}
