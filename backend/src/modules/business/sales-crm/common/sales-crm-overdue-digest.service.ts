import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { leadLabel } from './sales-crm-notification-copy';

/** The digest's own entity type: one summary per person, not tied to one record, never pushed and never a popup. */
export const SALES_CRM_DIGEST_ENTITY_TYPE = 'sales_crm_digest';
export const SALES_CRM_OVERDUE_DIGEST_LINK = '/sales-crm/leads?overdue=1';
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;
const WINDOW_DAYS = 7;

/** Midnight in India for the day that holds `now`. */
export function istDayStart(now: Date): Date {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - IST_OFFSET_MS);
}
const istDayKey = (dayStart: Date) => new Date(dayStart.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

export interface OverdueDigestCopy { title: string; message: string }

/** "5 overdue follow-ups" / "2 from yesterday, 3 from the last 7 days. Oldest: Ayushi Bose · Persistent Systems, 6 days overdue." */
export function overdueDigestCopy(input: { yesterday: number; older: number; oldestLead: string; oldestDays: number }): OverdueDigestCopy {
  const total = input.yesterday + input.older;
  const parts: string[] = [];
  if (input.yesterday) parts.push(`${input.yesterday} from yesterday`);
  if (input.older) parts.push(`${input.older} from the last ${WINDOW_DAYS} days`);
  const oldest = input.oldestLead ? ` Oldest: ${input.oldestLead}, ${input.oldestDays} ${input.oldestDays === 1 ? 'day' : 'days'} overdue.` : '';
  return { title: `${total} overdue follow-up${total === 1 ? '' : 's'}`, message: `${parts.join(', ')}.${oldest}` };
}

/**
 * Daily overdue follow-up summary (owner, 18 Dec 2026), 9:30 AM India time. For each lead owner: pending follow-ups due
 * from 7 days ago up to the end of yesterday. One bell row per person per day (dedupe key), no popup and no push, so it
 * never lands on screen at sign-in; the previous day's summary is marked read when the new one is written. Follow-ups
 * due today are left out: they are not overdue until the day ends.
 */
@Injectable()
export class SalesCrmOverdueDigestService {
  private readonly logger = new Logger(SalesCrmOverdueDigestService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: SalesCrmAuthorizationService,
  ) {}

  @Cron('30 9 * * *', { name: 'sales-crm-overdue-digest', timeZone: 'Asia/Kolkata' })
  async scheduled() {
    if (this.running) return;
    this.running = true;
    try {
      const sent = await this.run(new Date());
      if (sent) this.logger.log(`Sales CRM overdue digest: ${sent} summaries`);
    } catch (error: any) {
      this.logger.error(`Sales CRM overdue digest failed: ${error?.message ?? error}`);
    } finally {
      this.running = false;
    }
  }

  async run(now: Date): Promise<number> {
    const today = istDayStart(now);
    const yesterday = new Date(today.getTime() - DAY_MS);
    const from = new Date(today.getTime() - WINDOW_DAYS * DAY_MS);
    const db = this.prisma as any;
    const rows: any[] = await db.followUp.findMany({
      where: { status: 'Pending', dueAt: { gte: from, lt: today }, lead: { deletedAt: null } },
      select: { dueAt: true, lead: { select: { ownerId: true, poc: true, company: true } } },
      orderBy: { dueAt: 'asc' },
    });
    const byOwner = new Map<string, { yesterday: number; older: number; oldest: any }>();
    for (const row of rows) {
      const ownerId = row.lead?.ownerId;
      if (!ownerId || !row.dueAt) continue;
      const entry = byOwner.get(ownerId) ?? { yesterday: 0, older: 0, oldest: row };
      if (row.dueAt >= yesterday) entry.yesterday += 1; else entry.older += 1;
      byOwner.set(ownerId, entry);
    }
    const dayKey = istDayKey(today);
    let sent = 0;
    for (const [userId, entry] of byOwner) {
      try {
        const user = await db.user.findUnique({ where: { id: userId }, select: { isActive: true, isSystemAccount: true } });
        if (!user?.isActive || user.isSystemAccount) continue;
        const entitlement = await this.authorization.snapshot(userId);
        if (!entitlement?.hasWorkspaceAccess) continue;
        const oldestDays = Math.max(1, Math.ceil((today.getTime() - istDayStart(entry.oldest.dueAt).getTime()) / DAY_MS));
        const copy = overdueDigestCopy({ yesterday: entry.yesterday, older: entry.older, oldestLead: leadLabel(entry.oldest.lead ?? {}), oldestDays });
        const dedupeKey = `crm-overdue:${dayKey}`;
        const existing = await db.notification.findFirst({ where: { userId, dedupeKey }, select: { id: true } });
        if (existing) continue;
        await db.notification.create({ data: { userId, title: copy.title, message: copy.message, type: NotificationType.INFO, link: SALES_CRM_OVERDUE_DIGEST_LINK, entityType: SALES_CRM_DIGEST_ENTITY_TYPE, dedupeKey } });
        // Yesterday's summary is out of date once today's exists.
        await db.notification.updateMany({ where: { userId, entityType: SALES_CRM_DIGEST_ENTITY_TYPE, isRead: false, NOT: { dedupeKey } }, data: { isRead: true } });
        sent += 1;
      } catch (error: any) {
        this.logger.warn(`Sales CRM overdue digest skipped one person: ${error?.message ?? error}`);
      }
    }
    return sent;
  }
}
