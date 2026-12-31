import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationType, TicketStatus } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../prisma/prisma.service';
import { TicketTimingService } from '../../../common/services/ticket-timing.service';
import { TVAService } from '../../../common/services/tva.service';
import { COMPANY_CRON_TIMEZONE } from '../../../common/constants/company-time.constants';
import { NotificationEventService } from '../../operations/notifications/notification-event.service';
import { TicketsService } from '../../operations/tickets/tickets.service';
import { BusinessCalendarService } from '../attendance/calendar/business-calendar.service';
import { EmployeeTimelineService } from '../attendance/timeline/employee-timeline.service';

/** A ticket that went overdue longer ago than this gets no single alert: the weekly summary covers it. */
export const FRESH_OVERDUE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Late work is announced from this company-time hour, like the weekly summary. */
const ALERT_FROM_HOUR = 9;
export const OVERDUE_EVENT_KEY = 'overdueTicket';
export const OVERDUE_SUMMARY_ENTITY = 'OVERDUE_SUMMARY';

const ACTIVE_STATUSES: TicketStatus[] = [TicketStatus.OPEN, TicketStatus.IN_PROGRESS, TicketStatus.REVIEW];

const TICKET_SELECT = {
  id: true,
  ticketId: true,
  title: true,
  priority: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  cancelledAt: true,
  isBlocked: true,
  blockedAt: true,
  actualStartAt: true,
  executionDueAt: true,
  reviewDueAt: true,
  reviewStartedAt: true,
  submittedAt: true,
  estimatedMinutes: true,
  dueDate: true,
  scheduledStartAt: true,
  assignedToId: true,
  createdById: true,
  approverId: true,
  departmentId: true,
  assignees: { select: { userId: true } },
} as const;

interface OverdueTicket {
  ticket: any;
  /** 'review' when the reviewer is late; otherwise the work itself is late. */
  stage: 'review' | 'work';
  dueAt: Date;
  /** Who is told: the assignee for late work, the reviewers for a late review. */
  recipients: string[];
}

/**
 * Overdue ticket alerts (agreed 2026-11-24):
 *  - one alert per ticket, per stage, when it first goes overdue — never daily;
 *  - late work (Open / In Progress) goes to the assignee, a late review only to
 *    the reviewers, never to the person whose work is waiting;
 *  - one weekly summary per person on their last working day of the week, with a
 *    company-wide line for Super Admins.
 * Every other ticket notification is unchanged.
 */
@Injectable()
export class OverdueAlertsService {
  private readonly logger = new Logger('OverdueAlertsService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly ticketTiming: TicketTimingService,
    private readonly tva: TVAService,
    private readonly notifications: NotificationEventService,
    private readonly tickets: TicketsService,
    private readonly calendar: BusinessCalendarService,
    private readonly timeline: EmployeeTimelineService,
  ) {}

  /**
   * Every overdue, unblocked, active ticket with the people responsible for it.
   * `freshOnly` keeps just the ones that went overdue in the last day, before the
   * (slower) reviewer lookup runs.
   */
  async findOverdueTickets(now: Date = this.tva.now(), freshOnly = false): Promise<OverdueTicket[]> {
    const rows = await this.prisma.ticket.findMany({
      where: { status: { in: ACTIVE_STATUSES }, cancelledAt: null, isBlocked: false },
      select: TICKET_SELECT,
    });
    const config = await this.ticketTiming.getSlaConfig();

    const overdue: OverdueTicket[] = [];
    for (const ticket of rows) {
      const timing = this.ticketTiming.getTimingState(ticket, config);
      const stage = ticket.status === TicketStatus.REVIEW ? 'review' : 'work';
      if (!(stage === 'review' ? timing.reviewLate : timing.isOverdue) || !timing.dueAt) continue;
      const dueAt = new Date(timing.dueAt);
      if (freshOnly && now.getTime() - dueAt.getTime() > FRESH_OVERDUE_WINDOW_MS) continue;
      const recipients = stage === 'review'
        ? await this.tickets.resolveReviewNotificationRecipients(ticket)
        : ticket.assignedToId ? [ticket.assignedToId] : [];
      overdue.push({ ticket, stage, dueAt, recipients: [...new Set(recipients)] });
    }
    return overdue;
  }

  // ── One alert when a ticket first goes overdue ─────────────────────────────
  @Cron('*/15 * * * *', { name: 'overdue-ticket-alerts', timeZone: COMPANY_CRON_TIMEZONE })
  async checkOverdueTickets() {
    const now = this.tva.now();
    // A due day ends at midnight; people are told in the morning, not at night.
    const morning = Number(formatInTimeZone(now, this.tva.companyTimezone(), 'H')) >= ALERT_FROM_HOUR;
    const overdue = (await this.findOverdueTickets(now, true)).filter((o) => o.stage === 'review' || morning);

    const pending = overdue.flatMap((o) => o.recipients.map((userId) => ({
      userId,
      o,
      dedupeKey: `overdue:${o.ticket.id}:${o.stage}:${o.dueAt.getTime()}`,
    })));
    if (pending.length === 0) return;

    // Skip the ones already sent, so each alert goes exactly once.
    const sent = await this.prisma.notification.findMany({
      where: { dedupeKey: { in: [...new Set(pending.map((p) => p.dedupeKey))] } },
      select: { userId: true, dedupeKey: true },
    });
    const already = new Set(sent.map((s) => `${s.userId}|${s.dedupeKey}`));

    let alerted = 0;
    for (const { userId, o, dedupeKey } of pending) {
      if (already.has(`${userId}|${dedupeKey}`)) continue;
      const review = o.stage === 'review';
      try {
        await this.notifications.sendNotification(userId, OVERDUE_EVENT_KEY, {
          title: `${review ? 'Review overdue' : 'Ticket overdue'}: ${o.ticket.ticketId}`,
          message: review ? `${o.ticket.title} is waiting for your review` : `${o.ticket.title} is past its due date`,
          type: NotificationType.WARNING,
          link: `/tickets/${o.ticket.id}`,
          entityId: o.ticket.id,
          entityType: 'TICKET',
          dedupeKey,
        });
        alerted++;
      } catch (error) {
        this.logger.warn(`Overdue alert for ${o.ticket.ticketId} to ${userId} failed: ${error}`);
      }
    }
    if (alerted > 0) this.logger.log(`[overdue] ${alerted} new overdue alert(s) sent`);
  }

  // ── Weekly summary on each person's last working day ───────────────────────
  @Cron('0 9 * * 1-6', { name: 'overdue-weekly-summary', timeZone: COMPANY_CRON_TIMEZONE })
  async sendWeeklySummaries() {
    const now = this.tva.now();
    const timezone = this.tva.companyTimezone();
    const today = formatInTimeZone(now, timezone, 'yyyy-MM-dd');
    const weekKey = formatInTimeZone(now, timezone, "RRRR-'W'II");

    const overdue = await this.findOverdueTickets(now);
    const work = new Map<string, number>();
    const reviews = new Map<string, number>();
    for (const o of overdue) {
      const bucket = o.stage === 'review' ? reviews : work;
      for (const userId of o.recipients) bucket.set(userId, (bucket.get(userId) ?? 0) + 1);
    }
    const companyWork = overdue.filter((o) => o.stage === 'work').length;
    const companyReviews = overdue.length - companyWork;

    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, role: { select: { name: true } } },
    });

    let sent = 0;
    const workingDayCache = new Map<string, boolean>();
    for (const user of users) {
      const ownWork = work.get(user.id) ?? 0;
      const ownReviews = reviews.get(user.id) ?? 0;
      const superAdmin = user.role?.name === 'SUPER_ADMIN';
      const companyLine = superAdmin && companyWork + companyReviews > 0;
      if (ownWork + ownReviews === 0 && !companyLine) continue;
      if (!(await this.isLastWorkingDayOfWeek(user.id, today, workingDayCache))) continue;

      const parts: string[] = [];
      if (ownWork > 0) parts.push(`${ownWork} of your tickets ${ownWork === 1 ? 'is' : 'are'} overdue`);
      if (ownReviews > 0) parts.push(`${ownReviews} review${ownReviews === 1 ? ' is' : 's are'} overdue and waiting for you`);
      if (parts.length === 0) parts.push('None of your tickets are overdue');
      let message = `${parts.join('; ')}.`;
      if (companyLine) {
        message += ` Company-wide: ${companyWork} ticket${companyWork === 1 ? '' : 's'} and ${companyReviews} review${companyReviews === 1 ? '' : 's'} overdue.`;
      }

      try {
        await this.notifications.sendNotification(user.id, OVERDUE_EVENT_KEY, {
          title: 'Weekly overdue summary',
          message,
          type: NotificationType.INFO,
          link: '/tickets?overdue=true',
          entityType: OVERDUE_SUMMARY_ENTITY,
          dedupeKey: `overdue-summary:${weekKey}`,
        });
        sent++;
      } catch (error) {
        this.logger.warn(`Weekly overdue summary for ${user.id} failed: ${error}`);
      }
    }
    this.logger.log(`[overdue] weekly summary sent to ${sent} people`);
  }

  /**
   * True when `today` is a working day for this person and no later day this
   * week (up to Saturday) is: Friday in a 5-day week, Saturday in a 6-day week,
   * Thursday when Friday is a holiday. Reads the same holiday calendar and
   * weekly-off policy as attendance and leave.
   */
  async isLastWorkingDayOfWeek(userId: string, today: string, cache = new Map<string, boolean>()): Promise<boolean> {
    const dayOfWeek = new Date(`${today}T00:00:00.000Z`).getUTCDay(); // 0 = Sunday
    try {
      const profile = await this.timeline.findProfileOn(userId, today);
      const sources = {
        holidayCalendarId: profile?.assignedHolidayCalendarId ?? null,
        weeklyOffPolicyId: profile?.assignedWeeklyOffPolicyId ?? null,
      };
      const isWorking = async (date: string) => {
        const key = `${sources.holidayCalendarId}|${sources.weeklyOffPolicyId}|${date}`;
        if (!cache.has(key)) {
          const facts = await this.calendar.resolveBusinessDay(date, sources);
          cache.set(key, facts.expectedCompanyWorkingDay);
        }
        return cache.get(key)!;
      };

      if (dayOfWeek === 0 || !(await isWorking(today))) return false;
      for (let offset = 1; dayOfWeek + offset <= 6; offset++) {
        if (await isWorking(this.addDays(today, offset))) return false;
      }
      return true;
    } catch (error) {
      // Calendar unreadable: fall back to the standard Monday–Saturday week.
      this.logger.warn(`Working calendar for ${userId} unavailable, using Saturday: ${error}`);
      return dayOfWeek === 6;
    }
  }

  private addDays(date: string, days: number): string {
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }
}
