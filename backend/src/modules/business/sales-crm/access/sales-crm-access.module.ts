import { Module, forwardRef } from '@nestjs/common';
import { NotificationsModule } from '../../../operations/notifications/notifications.module';
import { EmailModule } from '../../../platform/email/email.module';
import { GatewayModule } from '../../../platform/gateway/gateway.module';
import { SalesCrmAuthorizationService } from './sales-crm-authorization.service';
import { SalesCrmAccessGuard } from './sales-crm-access.guard';
import { SalesCrmAccessRequestsService } from './sales-crm-access-requests.service';
import { SalesCrmAccessReconcilerService } from './sales-crm-access-reconciler.service';
import { SalesCrmDepartmentAccessService } from './sales-crm-department-access.service';
import { SalesCrmMembershipService } from './sales-crm-membership.service';
import { SalesCrmAccessAdminController, SalesCrmAccessUsersController, SalesCrmMyAccessController } from './sales-crm-access.controller';

@Module({
  imports: [forwardRef(() => NotificationsModule), EmailModule, GatewayModule],
  providers: [SalesCrmAuthorizationService, SalesCrmAccessGuard, SalesCrmAccessRequestsService, SalesCrmAccessReconcilerService, SalesCrmDepartmentAccessService, SalesCrmMembershipService],
  controllers: [SalesCrmMyAccessController, SalesCrmAccessAdminController, SalesCrmAccessUsersController],
  exports: [SalesCrmAuthorizationService, SalesCrmAccessGuard, SalesCrmAccessRequestsService, SalesCrmAccessReconcilerService, SalesCrmMembershipService],
})
export class SalesCrmAccessModule {}
