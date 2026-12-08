import { Injectable, Inject, forwardRef, Optional } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { EventsGateway } from '../../platform/gateway/events.gateway';
import { UsersService } from '../../core/users/users.service';
import { NotificationType } from '@prisma/client';
import { TVAService } from '../../../common/services/tva.service';
import { PushNotificationService } from './push-notification.service';
import { effectiveChannels } from './notification-channels';
import { classifyNotification, type NotificationCategory } from './notification-classifier';

const NOTIF_DEFAULTS = {
  assignedTicket: true,
  statusChanged:  true,
  commentAdded:   false,
  overdueTicket:  true,
  ticketResolved: true,
  ticketBlocked:  true,
  reviewPending:  true,
  breakOverrun:   true,
  workdayStart:   true,
  workdayEnd:     true,
  projectCreated: true,
  pushEnabled:    true,
  leaveApproved:  true,
  leaveRejected:  true,
  teamLeaveApply: true,
  // Phase 3: attendance corrections (new request / resolved).
  attendanceCorrection: true,
  attendanceCorrectionDecided: true,
  inApp:          true,
  quietHoursEnabled: true,
  quietFrom:      '22:00',
  quietTo:        '08:00',
  timezone:       'Asia/Kolkata',
};

@Injectable()
export class NotificationEventService {
  constructor(
    private prisma: PrismaService,
    private gateway: EventsGateway,
    @Inject(forwardRef(() => UsersService))
    private usersService: UsersService,
    private tva: TVAService,
    @Optional() private pushNotifications?: PushNotificationService,
  ) {}

  async sendNotification(
    userId: string,
    eventKey: string,
    notificationData: {
      title: string;
      message: string;
      type: NotificationType;
      link?: string;
      entityId?: string;
      entityType?: string;
      dedupeKey?: string;
      category?: NotificationCategory;
      /** Critical alarms, such as an active break timer, bypass quiet hours and per-event channel switches. */
      forceDelivery?: boolean;
    }
  ) {
    // 1. Fetch user preferences
    const resolvedPrefs = await this.resolvedPreferences(userId);

    // 2. Preferences decide the delivery channels only (spec §4). The
    //    Notification Center row below is created whatever they say.
    const channels = notificationData.forceDelivery
      ? { popup: true, push: true }
      : effectiveChannels(resolvedPrefs, eventKey);

    // 3. Create persistent notification in database
    let notification: any;
    let created = true;
    const createData = {
        userId,
        title: notificationData.title,
        message: notificationData.message,
        type: notificationData.type,
        link: notificationData.link,
        entityId: notificationData.entityId,
        entityType: notificationData.entityType,
        dedupeKey: notificationData.dedupeKey,
      };
    try {
      notification = await this.prisma.notification.create({ data: createData });
    } catch (error: any) {
      if (error?.code !== 'P2002' || !notificationData.dedupeKey) throw error;
      notification = await this.prisma.notification.findFirst({
        where: { userId, dedupeKey: notificationData.dedupeKey },
      });
      created = false;
    }
    if (!notification) return null;
    const presentedNotification = {
      ...notification,
      category: notificationData.category ?? classifyNotification({ eventKey, ...notificationData, category: notification.category }),
    };
    if (!created) return presentedNotification;

    // 4. Check quiet hours for real-time socket delivery
    const inQuietHours = this.quietHoursNow(resolvedPrefs);

    if ((!inQuietHours || notificationData.forceDelivery) && channels.popup) {
      // 5. Deliver real-time socket notification
      this.gateway.emitNotificationToUser(userId, presentedNotification);
    }

    if (channels.push && this.pushNotifications) {
      try { await this.pushNotifications.deliver(notification, notificationData.forceDelivery === true); }
      catch { /* Push failure never rolls back the durable in-app notification. */ }
    }

    return presentedNotification;
  }

  /**
   * WP-20: whether a popup may be shown for this event now, using the same
   * preferences and quiet-hours rules as sendNotification. Read-only: it
   * creates nothing and emits nothing.
   */
  async popupAllowed(userId: string, eventKey: string): Promise<boolean> {
    const resolvedPrefs = await this.resolvedPreferences(userId);
    return effectiveChannels(resolvedPrefs, eventKey).popup && !this.quietHoursNow(resolvedPrefs);
  }

  private async resolvedPreferences(userId: string): Promise<any> {
    let prefs: any = {};
    try {
      prefs = await this.usersService.getPreferences(userId);
    } catch (e) {
      // Fallback
    }
    return { ...NOTIF_DEFAULTS, ...prefs };
  }

  private quietHoursNow(resolvedPrefs: any): boolean {
    const quietFrom = resolvedPrefs.quietFrom || '22:00';
    const quietTo = resolvedPrefs.quietTo || '08:00';
    const userTimezone = resolvedPrefs.timezone || 'Asia/Kolkata';
    return resolvedPrefs.quietHoursEnabled !== false && this.isInQuietHours(quietFrom, quietTo, userTimezone, this.tva.now());
  }

  emitBreakWarningChanged(userId: string, breakLogId: string) {
    this.gateway.emitBreakWarningChanged(userId, breakLogId);
  }

  isInQuietHours(from: string, to: string, timezone: string, now: Date): boolean {
    if (!from || !to) return false;

    let localTime: Date;
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false,
      });
      const parts = formatter.formatToParts(now);
      const dateMap: Record<string, number> = {};
      for (const part of parts) {
        if (part.type !== 'literal') {
          dateMap[part.type] = Number(part.value);
        }
      }
      localTime = new Date(
        dateMap.year,
        dateMap.month - 1,
        dateMap.day,
        dateMap.hour === 24 ? 0 : dateMap.hour,
        dateMap.minute,
        dateMap.second,
      );
    } catch (e) {
      localTime = now;
    }

    const [fHr, fMin] = from.split(':').map(Number);
    const [tHr, tMin] = to.split(':').map(Number);

    const currentMin = localTime.getHours() * 60 + localTime.getMinutes();
    const startMin = fHr * 60 + fMin;
    const endMin = tHr * 60 + tMin;

    if (startMin <= endMin) {
      return currentMin >= startMin && currentMin <= endMin;
    } else {
      return currentMin >= startMin || currentMin <= endMin;
    }
  }
}
