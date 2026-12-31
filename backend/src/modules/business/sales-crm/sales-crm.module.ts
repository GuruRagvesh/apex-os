import { Module, forwardRef } from '@nestjs/common';
import { NotificationsModule } from '../../operations/notifications/notifications.module';
import { SalesCrmNotificationVisibilityProvider } from './common/sales-crm-notification-visibility.provider';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { SalesCrmAccessModule } from './access/sales-crm-access.module';
import { SalesCrmCommonModule } from './common/sales-crm-common.module';
import { SalesCrmMasterDataModule } from './master-data/sales-crm-master-data.module';
import { FollowupLifecycleService } from './followups/followup-lifecycle.service';
import { FollowupsController } from './followups/followups.controller';
import { FollowupsService } from './followups/followups.service';
import { FollowupVoiceNotesService } from './followups/followup-voice-notes.service';
import { LeadAccessPolicy } from './leads/lead-access.policy';
import { LeadActivityService } from './leads/lead-activity.service';
import { LeadCallLogService } from './leads/lead-call-log.service';
import { LeadColumnsService } from './leads/lead-columns.service';
import { LeadNotesService } from './leads/lead-notes.service';
import { LeadOwnerEligibilityService } from './leads/lead-owner-eligibility.service';
import { LeadOwnersController } from './leads/lead-owners.controller';
import { LeadOwnershipRecorder } from './leads/lead-ownership.recorder';
import { LeadStageService } from './leads/lead-stage.service';
import { UploadsModule } from '../../platform/uploads/uploads.module';
import { ClientAccessPolicy } from './clients/client-access.policy';
import { ClientChildrenService } from './clients/client-children.service';
import { ClientsController } from './clients/clients.controller';
import { ClientsService } from './clients/clients.service';
import { RequirementAccessPolicy } from './requirements/requirement-access.policy';
import { RequirementCreationService } from './requirements/requirement-creation.service';
import { DatabaseLinkedDataController } from './master-data/database-linked-data.controller';
import { DatabaseLinkedDataService } from './master-data/database-linked-data.service';
import { SourcingOwnerEligibilityService } from './requirements/sourcing-owner-eligibility.service';
import { RequirementsController } from './requirements/requirements.controller';
import { RequirementsReadersProvider } from './requirements/requirements-readers.provider';
import { RequirementsService } from './requirements/requirements.service';
import { RequirementFilesController } from './sourcing/requirement-files.controller';
import { RequirementFilesService } from './sourcing/requirement-files.service';
import { RequirementPostCommitService } from './sourcing/requirement-post-commit.service';
import { SourcingController } from './sourcing/sourcing.controller';
import { SourcingService } from './sourcing/sourcing.service';
import { TrainerMatchingService } from './sourcing/trainer-matching.service';
import { TrainerAccessPolicy } from './trainers/trainer-access.policy';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { DashboardSectionsController } from './dashboard/dashboard-sections.controller';
import { DashboardSectionsService } from './dashboard/dashboard-sections.service';
import { TeamDashboardController } from './dashboard/team-dashboard.controller';
import { TeamDashboardService } from './dashboard/team-dashboard.service';
import { ReportDirectoryController } from './dashboard/report-directory.controller';
import { ReportDirectoryService } from './dashboard/report-directory.service';
import { LeadReportsController } from './dashboard/lead-reports.controller';
import { PublicSharedReportsController, ReportSharesController } from './dashboard/report-shares.controller';
import { ReportSharesService } from './dashboard/report-shares.service';
import { LeadReportsService } from './dashboard/lead-reports.service';
import { LeadMergeService } from './dashboard/lead-merge.service';
import { DealsController } from './deals/deals.controller';
import { DealsService } from './deals/deals.service';
import { JourneyController } from './journey/journey.controller';
import { JourneyService } from './journey/journey.service';
import { TrainerChildrenService } from './trainers/trainer-children.service';
import { TrainersController } from './trainers/trainers.controller';
import { TrainersService } from './trainers/trainers.service';
import { CLIENT_REQUIREMENTS_READER, TRAINER_REQUIREMENTS_READER } from './common/sales-crm-requirement-read.port';
import { AnalyticsService } from './analytics/analytics.service';
import { SalesCrmImportFileParser } from './imports/import-file.parser';
import { SalesCrmImportsController } from './imports/sales-crm-imports.controller';
import { SalesCrmImportsService } from './imports/sales-crm-imports.service';
import { SalesCrmExportsController } from './exports/sales-crm-exports.controller';
import { SalesCrmExportsService } from './exports/sales-crm-exports.service';
import { SettingsController } from './settings/settings.controller';
import { CrmConfigurationService } from './settings/crm-configuration.service';
import { CompanyProfileService } from './settings/company-profile.service';
import { TemplatesController } from './templates/templates.controller';
import { TemplatesService } from './templates/templates.service';
import { AuditController } from './audit/audit.controller';
import { AuditReaderService } from './audit/audit-reader.service';
import { CommunicationsController } from './communications/communications.controller';
import { CommunicationStatusController } from './communications/communication-status.controller';
import { COMMUNICATION_PROVIDERS } from './communications/communications.providers';

const LEAD_PROVIDERS = [
  LeadsService,
  LeadAccessPolicy,
  LeadOwnershipRecorder,
  LeadOwnerEligibilityService,
  FollowupLifecycleService,
  LeadStageService,
  LeadActivityService,
  LeadCallLogService,
  LeadNotesService,
  LeadColumnsService,
  FollowupsService,
  FollowupVoiceNotesService,
];

const TRAINER_PROVIDERS = [
  TrainersService,
  TrainerChildrenService,
  TrainerAccessPolicy,
  { provide: TRAINER_REQUIREMENTS_READER, useExisting: RequirementsReadersProvider },
];

const CLIENT_PROVIDERS = [
  ClientsService,
  ClientChildrenService,
  ClientAccessPolicy,
  // Requirement visibility now comes from WP-12's policy through the same token.
  { provide: CLIENT_REQUIREMENTS_READER, useExisting: RequirementsReadersProvider },
];

const DEAL_PROVIDERS = [DealsService, JourneyService];

const DASHBOARD_PROVIDERS = [DashboardService, DashboardSectionsService, TeamDashboardService, ReportDirectoryService, LeadReportsService, LeadMergeService];
const ANALYTICS_PROVIDERS = [AnalyticsService];
const IMPORT_EXPORT_PROVIDERS = [SalesCrmImportFileParser, SalesCrmImportsService, SalesCrmExportsService];
const SETTINGS_PROVIDERS = [CrmConfigurationService, CompanyProfileService, TemplatesService, AuditReaderService];

const REQUIREMENT_PROVIDERS = [RequirementsService, RequirementCreationService, SourcingOwnerEligibilityService, RequirementAccessPolicy, RequirementsReadersProvider, SourcingService, TrainerMatchingService, RequirementPostCommitService, RequirementFilesService];

@Module({
  imports: [SalesCrmAccessModule, SalesCrmCommonModule, SalesCrmMasterDataModule, UploadsModule, forwardRef(() => NotificationsModule)],
  controllers: [LeadsController, LeadOwnersController, DatabaseLinkedDataController, FollowupsController, ClientsController, TrainersController, SourcingController, RequirementFilesController, DealsController, JourneyController, DashboardController, DashboardSectionsController, TeamDashboardController, ReportDirectoryController, LeadReportsController, ReportSharesController, PublicSharedReportsController, RequirementsController, SalesCrmImportsController, SalesCrmExportsController, SettingsController, TemplatesController, AuditController, CommunicationsController, CommunicationStatusController],
  providers: [ReportSharesService, DatabaseLinkedDataService, ...LEAD_PROVIDERS, ...CLIENT_PROVIDERS, ...TRAINER_PROVIDERS, ...REQUIREMENT_PROVIDERS, ...DEAL_PROVIDERS, ...DASHBOARD_PROVIDERS, ...ANALYTICS_PROVIDERS, ...IMPORT_EXPORT_PROVIDERS, ...SETTINGS_PROVIDERS, ...COMMUNICATION_PROVIDERS, SalesCrmNotificationVisibilityProvider],
  // Later work packages (clients, requirements) build on these.
  exports: [LeadsService, LeadAccessPolicy, LeadOwnershipRecorder, LeadOwnerEligibilityService, FollowupLifecycleService, FollowupsService, SalesCrmExportsService, AuditReaderService, AnalyticsService],
})
export class SalesCrmModule {}
