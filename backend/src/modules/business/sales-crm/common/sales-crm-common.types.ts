import { NotificationType, Prisma } from '@prisma/client';
import type { SalesCrmTopic } from './sales-crm-realtime-topics';

export type SalesCrmDb = Prisma.TransactionClient;

export interface SalesCrmStoredFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * WP-20: what is delivered after commit. Only ids and topics: the socket
 * payload built from it carries no title, message or record data.
 */
export interface SalesCrmDeliveryEnvelope {
  /** The room the envelope goes to (recipient, or the actor for the echo). */
  userId: string;
  /** The lifecycle sourceEventId, used by clients for duplicate suppression. */
  eventId: string;
  /** The recipient's Apex notification id; null for the actor echo. */
  notificationId: string | null;
  topics: SalesCrmTopic[];
  /** Preferences and quiet hours allow a popup toast. */
  popup: boolean;
}

export interface SalesCrmNotificationInput {
  sourceEventId?: string | null;
  actorId?: string | null;
  targetUserId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  leadId?: string | null;
  requirementId?: string | null;
  followupId?: string | null;
  actionUrl?: string | null;
  title: string;
  message: string;
  metadata?: Prisma.InputJsonValue;
  apexType?: NotificationType;
}
