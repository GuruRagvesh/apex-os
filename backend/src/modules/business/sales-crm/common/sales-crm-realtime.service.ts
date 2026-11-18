import { Injectable, Logger } from '@nestjs/common';
import { EventsGateway, SalesCrmChangedPayload } from '../../../platform/gateway/events.gateway';
import { SalesCrmDeliveryEnvelope } from './sales-crm-common.types';
import { isSalesCrmTopic } from './sales-crm-realtime-topics';

/**
 * WP-20: turns a delivery envelope into the `sales-crm:changed` payload and
 * emits it to the user's own room. The payload is built field by field, so no
 * title, message, name, amount, URL or other record data can reach the socket.
 * Delivery is best effort: it never throws into the caller.
 */
@Injectable()
export class SalesCrmRealtimeService {
  private readonly logger = new Logger(SalesCrmRealtimeService.name);

  constructor(private readonly gateway: EventsGateway) {}

  static toPayload(envelope: SalesCrmDeliveryEnvelope): SalesCrmChangedPayload {
    return {
      v: 1,
      id: String(envelope.eventId),
      n: typeof envelope.notificationId === 'string' ? envelope.notificationId : null,
      t: [...new Set((envelope.topics ?? []).filter(isSalesCrmTopic))],
      p: envelope.popup === true ? 1 : 0,
    };
  }

  deliver(envelope: SalesCrmDeliveryEnvelope): void {
    try {
      this.gateway.emitSalesCrmChanged(envelope.userId, SalesCrmRealtimeService.toPayload(envelope));
    } catch (error: any) {
      this.logger.warn(`Sales CRM realtime emit failed: ${error?.message ?? error}`);
    }
  }
}
