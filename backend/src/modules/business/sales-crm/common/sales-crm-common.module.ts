import { Module, forwardRef } from '@nestjs/common';
import { UploadsModule } from '../../../platform/uploads/uploads.module';
import { GatewayModule } from '../../../platform/gateway/gateway.module';
import { NotificationsModule } from '../../../operations/notifications/notifications.module';
import { SalesCrmAccessModule } from '../access/sales-crm-access.module';
import { SalesCrmAuditService } from './sales-crm-audit.service';
import { SalesCrmIdempotencyService } from './sales-crm-idempotency.service';
import { SalesCrmRecipientResolverService } from './sales-crm-recipient-resolver.service';
import { SalesCrmRealtimeService } from './sales-crm-realtime.service';
import { SalesCrmNotificationService } from './sales-crm-notification.service';
import { SalesCrmFileService } from './sales-crm-file.service';
import { SalesCrmEventsService } from './sales-crm-events.service';
import { SalesCrmOverdueDigestService } from './sales-crm-overdue-digest.service';

const PROVIDERS = [SalesCrmAuditService, SalesCrmIdempotencyService, SalesCrmRecipientResolverService, SalesCrmRealtimeService, SalesCrmNotificationService, SalesCrmFileService, SalesCrmEventsService, SalesCrmOverdueDigestService];
@Module({ imports: [SalesCrmAccessModule, UploadsModule, GatewayModule, forwardRef(() => NotificationsModule)], providers: PROVIDERS, exports: PROVIDERS })
export class SalesCrmCommonModule {}
