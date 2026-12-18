import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import * as webPush from 'web-push';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';

const SALES_CRM_ENTITY_TYPE = 'sales_crm';
/** The daily Sales CRM overdue summary (one bell row per person per day). */
const SALES_CRM_DIGEST_ENTITY_TYPE = 'sales_crm_digest';
/** WP-20: Sales CRM push is off unless SALES_CRM_PUSH_ENABLED is exactly 'true'. */
export const salesCrmPushEnabled = () => process.env.SALES_CRM_PUSH_ENABLED === 'true';

type BrowserSubscription = {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
};

@Injectable()
export class PushNotificationService {
  private readonly logger = new Logger(PushNotificationService.name);
  private readonly publicKey: string;
  private readonly configured: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly tva: TVAService,
  ) {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY')?.trim() ?? '';
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY')?.trim() ?? '';
    const subject = this.config.get<string>('VAPID_SUBJECT')?.trim() || 'mailto:admin@example.com';
    this.publicKey = publicKey;
    this.configured = Boolean(publicKey && privateKey);
    if (this.configured) webPush.setVapidDetails(subject, publicKey, privateKey);
  }

  getPublicConfiguration() {
    return { enabled: this.configured, publicKey: this.configured ? this.publicKey : null };
  }

  async subscribe(userId: string, input: BrowserSubscription, userAgent?: string | null) {
    if (!this.configured) throw new ServiceUnavailableException('Push notifications are not configured');
    const endpoint = typeof input?.endpoint === 'string' ? input.endpoint.trim() : '';
    const p256dh = typeof input?.keys?.p256dh === 'string' ? input.keys.p256dh.trim() : '';
    const auth = typeof input?.keys?.auth === 'string' ? input.keys.auth.trim() : '';
    if (!endpoint.startsWith('https://') || endpoint.length > 2048 || !p256dh || !auth) {
      throw new BadRequestException('A valid browser push subscription is required');
    }

    return this.prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { userId, endpoint, p256dh, auth, userAgent: userAgent?.slice(0, 500) || null },
      update: {
        userId,
        p256dh,
        auth,
        userAgent: userAgent?.slice(0, 500) || null,
        disabledAt: null,
        failureCount: 0,
      },
      select: { id: true, createdAt: true, updatedAt: true },
    });
  }

  async unsubscribe(userId: string, endpoint: unknown) {
    if (typeof endpoint !== 'string' || !endpoint) throw new BadRequestException('endpoint is required');
    return this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  private async pushAllowed(userId: string, now: Date): Promise<boolean> {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: `user-prefs-${userId}` } });
    const prefs: any = setting?.value ?? {};
    if (prefs.pushEnabled === false) return false;
    if (prefs.quietHoursEnabled === false) return true;
    const from = String(prefs.quietFrom || '22:00');
    const to = String(prefs.quietTo || '08:00');
    const timezone = String(prefs.timezone || this.tva.companyTimezone());
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(now);
    const values: Record<string, number> = {};
    for (const part of parts) if (part.type !== 'literal') values[part.type] = Number(part.value);
    const current = (values.hour === 24 ? 0 : values.hour) * 60 + values.minute;
    const [fromHour, fromMinute] = from.split(':').map(Number);
    const [toHour, toMinute] = to.split(':').map(Number);
    const start = fromHour * 60 + fromMinute;
    const end = toHour * 60 + toMinute;
    const quiet = start <= end ? current >= start && current <= end : current >= start || current <= end;
    return !quiet;
  }

  async deliver(notification: any, forceDelivery = false): Promise<boolean> {
    if (!this.configured || notification.pushDeliveredAt || notification.isRead) return false;
    // WP-20: Sales CRM rows are not pushed unless explicitly enabled; nothing is marked attempted.
    if (notification.entityType === SALES_CRM_ENTITY_TYPE && !salesCrmPushEnabled()) return false;
    // The daily Sales CRM overdue summary stays in the bell only (owner, 18 Dec 2026).
    if (notification.entityType === SALES_CRM_DIGEST_ENTITY_TYPE) return false;
    const now = this.tva.now();
    if (!forceDelivery && !(await this.pushAllowed(notification.userId, now))) return false;
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId: notification.userId, disabledAt: null },
    });
    if (subscriptions.length === 0) return false;

    await this.prisma.notification.update({ where: { id: notification.id }, data: { pushAttemptedAt: now } });
    const payload = JSON.stringify({
      notificationId: notification.id,
      title: notification.title,
      body: notification.message,
      url: notification.link || '/dashboard',
      type: notification.type,
      // Every round of one break alarm shares a tag, so the device replaces the
      // previous alert and rings again instead of stacking duplicates.
      tag: notification.entityType === 'BREAK' && notification.entityId ? `break-${notification.entityId}` : undefined,
      alarm: forceDelivery,
    });
    // Forced alarms ask the push service to wake a sleeping phone now (high
    // urgency) and are held for 20 minutes for a device that is briefly offline
    // or asleep, after which the alarm is stale.
    const sendOptions = forceDelivery ? { TTL: 20 * 60, urgency: 'high' as const } : { TTL: 60 * 60, urgency: 'normal' as const };
    let delivered = false;

    for (const subscription of subscriptions) {
      try {
        await webPush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, payload, sendOptions);
        delivered = true;
        await this.prisma.pushSubscription.update({
          where: { id: subscription.id },
          data: { lastSuccessAt: now, failureCount: 0 },
        });
      } catch (error: any) {
        const gone = error?.statusCode === 404 || error?.statusCode === 410;
        await this.prisma.pushSubscription.update({
          where: { id: subscription.id },
          data: gone
            ? { disabledAt: now, failureCount: { increment: 1 } }
            : { failureCount: { increment: 1 } },
        });
        if (!gone) this.logger.warn(`Push delivery failed for subscription ${subscription.id}: ${error?.message ?? error}`);
      }
    }

    if (delivered) {
      await this.prisma.notification.update({ where: { id: notification.id }, data: { pushDeliveredAt: now } });
    }
    return delivered;
  }

  /** Retries recent unread notifications created by legacy/direct producers. */
  @Cron('* * * * *', { name: 'push-notification-delivery' })
  async deliverPending() {
    if (!this.configured) return;
    const now = this.tva.now();
    const retryBefore = new Date(now.getTime() - 5 * 60_000);
    const recent = new Date(now.getTime() - 24 * 60 * 60_000);
    const notifications = await this.prisma.notification.findMany({
      where: {
        isRead: false,
        pushDeliveredAt: null,
        createdAt: { gte: recent },
        OR: [{ pushAttemptedAt: null }, { pushAttemptedAt: { lte: retryBefore } }],
        // WP-20: skip Sales CRM rows unless enabled. `not` alone would also drop
        // rows whose entityType is null (most non-CRM rows), so keep them explicitly.
        // The daily overdue summary is never pushed.
        AND: [
          { OR: [{ entityType: null }, { entityType: { not: SALES_CRM_DIGEST_ENTITY_TYPE } }] },
          ...(salesCrmPushEnabled() ? [] : [{ OR: [{ entityType: null }, { entityType: { not: SALES_CRM_ENTITY_TYPE } }] }]),
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    for (const notification of notifications) {
      try { await this.deliver(notification); }
      catch (error: any) { this.logger.warn(`Pending push ${notification.id} failed: ${error?.message ?? error}`); }
    }
  }
}
