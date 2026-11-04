import { Injectable } from '@nestjs/common';
import { EventsGateway } from '../../../platform/gateway/events.gateway';
import { SalesCrmDeliveryEnvelope } from './sales-crm-common.types';
@Injectable()
export class SalesCrmRealtimeService {
  constructor(private readonly gateway: EventsGateway) {}
  deliver(envelope: SalesCrmDeliveryEnvelope) { this.gateway.emitSalesCrmNotificationToUser(envelope.userId, envelope.notification); }
}
