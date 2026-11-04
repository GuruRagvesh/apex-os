import { NotificationType, Prisma } from '@prisma/client';

export type SalesCrmDb = Prisma.TransactionClient;

export interface SalesCrmStoredFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface SalesCrmDeliveryEnvelope {
  userId: string;
  eventKey: string;
  notification: {
    id: string;
    title: string;
    message: string;
    type: NotificationType;
    link: string | null;
    entityId: string | null;
    entityType: string | null;
    dedupeKey: string | null;
  };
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
