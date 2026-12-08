import { Module, forwardRef } from '@nestjs/common';
import { UsersService } from './users.service';
import { DepartmentMembershipSyncService } from '../hierarchy/department-membership-sync.service';
import { UsersController } from './users.controller';
import { ChangeRequestsService } from './change-requests.service';
import { ChangeRequestsController } from './change-requests.controller';
import { DepartmentChangeRequestsService } from './department-change-requests.service';
import { DepartmentChangeRequestsController } from './department-change-requests.controller';
import { NotificationsModule } from '../../operations/notifications/notifications.module';
import { EmailModule } from '../../platform/email/email.module';
import { BackupVaultModule } from '../../platform/backup-vault/backup-vault.module';
import { ScheduledUserActivationService } from './scheduled-user-activation.service';
import { UserSetupIssuesService } from './user-setup-issues.service';
import { GatewayModule } from '../../platform/gateway/gateway.module';
import { TransitionCapabilitiesService } from './transitions/capabilities.service';
import { UserInvitationsService } from './invitations/user-invitations.service';
import { UserOnboardingService } from './invitations/user-onboarding.service';
import { UserInvitationsAdminController, UserInvitationsPublicController } from './invitations/user-invitations.controller';
import { SalesCrmAccessModule } from '../../business/sales-crm/access/sales-crm-access.module';
import { EmployeeIdService } from './employee-id.service';

@Module({
  imports: [forwardRef(() => NotificationsModule), EmailModule, BackupVaultModule, GatewayModule, forwardRef(() => SalesCrmAccessModule)],
  providers: [DepartmentMembershipSyncService, UsersService, ChangeRequestsService, DepartmentChangeRequestsService, ScheduledUserActivationService, UserSetupIssuesService, TransitionCapabilitiesService, UserInvitationsService, UserOnboardingService, EmployeeIdService],
  controllers: [UsersController, ChangeRequestsController, DepartmentChangeRequestsController, UserInvitationsPublicController, UserInvitationsAdminController],
  exports: [DepartmentMembershipSyncService, UsersService, ChangeRequestsService, ScheduledUserActivationService, UserSetupIssuesService, TransitionCapabilitiesService, UserInvitationsService, EmployeeIdService],
})
export class UsersModule {}
