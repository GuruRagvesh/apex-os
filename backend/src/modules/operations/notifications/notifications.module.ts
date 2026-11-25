import { Module, forwardRef } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { NotificationEventService } from './notification-event.service';
import { UsersModule } from '../../core/users/users.module';
import { GatewayModule } from '../../platform/gateway/gateway.module';
import { ConfigModule } from '@nestjs/config';
import { PushNotificationService } from './push-notification.service';
import { NOTIFICATION_VISIBILITY_FILTERS, NotificationVisibilityFilter } from './notification-visibility.port';

@Module({
  imports: [ConfigModule, forwardRef(() => UsersModule), GatewayModule],
  providers: [NotificationsService, NotificationEventService, PushNotificationService, { provide: NOTIFICATION_VISIBILITY_FILTERS, useFactory: (): NotificationVisibilityFilter[] => [] }],
  controllers: [NotificationsController],
  exports: [NotificationsService, NotificationEventService, PushNotificationService, NOTIFICATION_VISIBILITY_FILTERS],
})
export class NotificationsModule {}
