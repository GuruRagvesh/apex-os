import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationType } from '@prisma/client';
import { PushNotificationService } from './push-notification.service';
import { classifyNotification } from './notification-classifier';
import { NOTIFICATION_VISIBILITY_FILTERS, NotificationVisibilityFilter } from './notification-visibility.port';

const SALES_CRM_ENTITY_TYPE = 'sales_crm';
/** Rows a list or count request will page through to fill 50 visible rows, and CRM unread rows it will inspect for a count. */
const LIST_PAGE = 50;
const LIST_MAX_PAGES = 4;
const COUNT_INSPECT_CAP = 200;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private prisma: PrismaService,
    private pushNotifications: PushNotificationService,
    @Optional() @Inject(NOTIFICATION_VISIBILITY_FILTERS) private readonly visibilityFilters?: NotificationVisibilityFilter[],
  ) {}

  getPushConfiguration() {
    return this.pushNotifications.getPublicConfiguration();
  }

  subscribe(userId: string, subscription: any, userAgent?: string | null) {
    return this.pushNotifications.subscribe(userId, subscription, userAgent);
  }

  unsubscribe(userId: string, endpoint: unknown) {
    return this.pushNotifications.unsubscribe(userId, endpoint);
  }

  async findByUser(userId: string, onlyUnread = false) {
    const where = { userId, ...(onlyUnread ? { isRead: false } : {}) };
    if (!this.visibilityFilters?.length) {
      const rows = await this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: LIST_PAGE });
      return rows.map((row) => ({ ...row, category: classifyNotification(row) }));
    }
    // WP-20 S3: hidden rows are dropped, then the page is refilled (bounded) so one hidden row does not shorten the list.
    const visible: any[] = [];
    for (let page = 0; page < LIST_MAX_PAGES && visible.length < LIST_PAGE; page++) {
      const rows = await this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: LIST_PAGE, skip: page * LIST_PAGE });
      const hidden = await this.hiddenIds(userId, rows);
      for (const row of rows) if (!hidden.has(row.id) && visible.length < LIST_PAGE) visible.push(row);
      if (rows.length < LIST_PAGE) break;
    }
    // Old rows predate the category column: re-evaluate them so history is useful.
    return visible.map((row) => ({ ...row, category: classifyNotification(row) }));
  }

  async markRead(id: string, userId: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true },
    });
  }

  async markAllRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
  }

  async create(
    userId: string,
    title: string,
    message: string,
    type: NotificationType = NotificationType.INFO,
    link?: string,
    entityId?: string,
    entityType?: string,
  ) {
    return this.prisma.notification.create({
      data: { userId, title, message, type, link, entityId, entityType },
    });
  }

  async getUnreadCount(userId: string) {
    const count = await this.prisma.notification.count({ where: { userId, isRead: false } });
    if (!this.visibilityFilters?.length || count === 0) return { count };
    // WP-20 S3: total unread minus the hidden unread CRM rows (the newest COUNT_INSPECT_CAP are inspected per request).
    const crm = await this.prisma.notification.findMany({
      where: { userId, isRead: false, entityType: SALES_CRM_ENTITY_TYPE },
      select: { id: true, entityType: true, entityId: true, dedupeKey: true },
      orderBy: { createdAt: 'desc' },
      take: COUNT_INSPECT_CAP,
    });
    if (crm.length === 0) return { count };
    const hidden = await this.hiddenIds(userId, crm);
    return { count: Math.max(0, count - hidden.size) };
  }

  /**
   * Asks every registered filter which of these rows to hide. Only ids of the rows given are honoured. A filter that
   * throws cannot say which rows are its own, so the Sales CRM rows are hidden (fail closed) and every other row stays.
   */
  private async hiddenIds(userId: string, rows: Array<{ id: string; entityType: string | null; entityId: string | null; dedupeKey: string | null }>): Promise<Set<string>> {
    const hidden = new Set<string>();
    if (!rows.length) return hidden;
    const input = rows.map(({ id, entityType, entityId, dedupeKey }) => ({ id, entityType, entityId, dedupeKey }));
    const known = new Set(rows.map((row) => row.id));
    for (const filter of this.visibilityFilters ?? []) {
      try {
        for (const id of await filter.filter(userId, input)) if (known.has(id)) hidden.add(id);
      } catch {
        this.logger.warn('A notification visibility filter failed; Sales CRM rows are hidden for this request');
        for (const row of rows) if (row.entityType === SALES_CRM_ENTITY_TYPE) hidden.add(row.id);
      }
    }
    return hidden;
  }

  async findById(id: string) {
    return this.prisma.notification.findUnique({ where: { id } });
  }

  async remove(id: string) {
    return this.prisma.notification.delete({ where: { id } });
  }
}
