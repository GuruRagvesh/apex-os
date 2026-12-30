import { NotificationType, TicketStatus } from '@prisma/client';
import { OverdueAlertsService } from '../../src/modules/platform/automation/overdue-alerts.service';

// Overdue alerts (agreed 2026-11-24): one alert per ticket per stage when it first
// goes overdue, late work to the assignee, late reviews only to the reviewers, and
// one weekly summary on each person's last working day.
describe('OverdueAlertsService', () => {
  const NOW = new Date('2026-11-27T06:00:00.000Z'); // Friday 11:30 IST
  const HOUR = 60 * 60 * 1000;

  let prisma: any;
  let timing: any;
  let notifications: any;
  let tickets: any;
  let calendar: any;
  let timeline: any;
  let service: OverdueAlertsService;
  let sentKeys: Array<{ userId: string; dedupeKey: string }>;

  function ticket(overrides: any = {}) {
    return { id: 't1', ticketId: 'TKT-1', title: 'Fix login', status: TicketStatus.IN_PROGRESS, assignedToId: 'worker', createdById: 'lead', ...overrides };
  }

  /** Each ticket's overdue state, keyed by ticket id: how long ago it went overdue, or null if on time. */
  function setup(rows: any[], overdueHoursAgo: Record<string, number | null>, opts: { workingDays?: (date: string) => boolean; now?: Date } = {}) {
    sentKeys = [];
    prisma = {
      ticket: { findMany: jest.fn().mockResolvedValue(rows) },
      notification: {
        findMany: jest.fn(async ({ where }: any) => sentKeys.filter((k) => where.dedupeKey.in.includes(k.dedupeKey))),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };
    timing = {
      getSlaConfig: jest.fn().mockResolvedValue({}),
      getTimingState: jest.fn((t: any) => {
        const hours = overdueHoursAgo[t.id];
        return hours == null
          ? { isOverdue: false, reviewLate: false, dueAt: new Date(NOW.getTime() + HOUR) }
          : { isOverdue: t.status !== TicketStatus.REVIEW, reviewLate: t.status === TicketStatus.REVIEW, dueAt: new Date(NOW.getTime() - hours * HOUR) };
      }),
    };
    notifications = {
      sendNotification: jest.fn(async (userId: string, _key: string, data: any) => {
        sentKeys.push({ userId, dedupeKey: data.dedupeKey });
        return { id: `n-${sentKeys.length}` };
      }),
    };
    tickets = { resolveReviewNotificationRecipients: jest.fn().mockResolvedValue(['lead', 'manager']) };
    const working = opts.workingDays ?? ((date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() !== 0);
    calendar = { resolveBusinessDay: jest.fn(async (date: string) => ({ expectedCompanyWorkingDay: working(date) })) };
    timeline = { findProfileOn: jest.fn().mockResolvedValue({ assignedHolidayCalendarId: 'hc', assignedWeeklyOffPolicyId: 'wo' }) };
    const tva = { now: () => opts.now ?? NOW, companyTimezone: () => 'Asia/Kolkata' };
    service = new OverdueAlertsService(prisma, timing, tva as any, notifications, tickets, calendar, timeline);
  }

  describe('one alert when a ticket first goes overdue', () => {
    it('tells the assignee once when Open or In Progress work goes overdue, never again on later checks', async () => {
      setup([ticket()], { t1: 1 });

      await service.checkOverdueTickets();
      await service.checkOverdueTickets();
      await service.checkOverdueTickets();

      expect(notifications.sendNotification).toHaveBeenCalledTimes(1);
      expect(notifications.sendNotification).toHaveBeenCalledWith('worker', 'overdueTicket', expect.objectContaining({
        title: 'Ticket overdue: TKT-1',
        type: NotificationType.WARNING,
        link: '/tickets/t1',
      }));
    });

    it('holds late work until 09:00 company time: a due day ends at midnight', async () => {
      const night = new Date('2026-11-24T18:45:00.000Z'); // 00:15 IST
      setup([ticket()], { t1: 0 }, { now: night });
      await service.checkOverdueTickets();
      expect(notifications.sendNotification).not.toHaveBeenCalled();
    });

    it('tells only the reviewers when a review goes overdue, never the person whose work is waiting', async () => {
      setup([ticket({ status: TicketStatus.REVIEW })], { t1: 1 });

      await service.checkOverdueTickets();

      const recipients = notifications.sendNotification.mock.calls.map((c: any[]) => c[0]);
      expect(recipients.sort()).toEqual(['lead', 'manager']);
      expect(recipients).not.toContain('worker');
      expect(notifications.sendNotification.mock.calls[0][2].title).toBe('Review overdue: TKT-1');
    });

    it('sends a new alert when the same ticket later goes overdue in review', async () => {
      const row = ticket();
      setup([row], { t1: 1 });
      await service.checkOverdueTickets();

      row.status = TicketStatus.REVIEW;
      await service.checkOverdueTickets();

      const recipients = notifications.sendNotification.mock.calls.map((c: any[]) => c[0]);
      expect(recipients).toEqual(['worker', 'lead', 'manager']);
    });

    it('sends nothing for tickets that went overdue more than a day ago (the weekly summary covers them)', async () => {
      setup([ticket()], { t1: 30 });

      await service.checkOverdueTickets();

      expect(notifications.sendNotification).not.toHaveBeenCalled();
    });

    it('sends nothing for tickets that are on time', async () => {
      setup([ticket()], { t1: null });

      await service.checkOverdueTickets();

      expect(notifications.sendNotification).not.toHaveBeenCalled();
    });

    it('only looks at active, unblocked, uncancelled tickets', async () => {
      setup([], {});

      await service.checkOverdueTickets();

      expect(prisma.ticket.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS, TicketStatus.REVIEW] }, cancelledAt: null, isBlocked: false },
      }));
    });
  });

  describe('weekly summary', () => {
    const users = [
      { id: 'worker', role: { name: 'EMPLOYEE' } },
      { id: 'lead', role: { name: 'TEAM_LEAD' } },
      { id: 'intern', role: { name: 'INTERN' } },
      { id: 'boss', role: { name: 'SUPER_ADMIN' } },
    ];

    function setupWeek(day: string, workingDays?: (date: string) => boolean) {
      setup(
        [ticket({ id: 't1', ticketId: 'TKT-1' }), ticket({ id: 't2', ticketId: 'TKT-2', status: TicketStatus.REVIEW })],
        { t1: 72, t2: 72 },
        { workingDays },
      );
      prisma.user.findMany.mockResolvedValue(users);
      tickets.resolveReviewNotificationRecipients.mockResolvedValue(['lead']);
      (service as any).tva.now = () => new Date(`${day}T03:30:00.000Z`); // 09:00 IST
    }

    const summaryFor = (userId: string) => notifications.sendNotification.mock.calls.find((c: any[]) => c[0] === userId)?.[2];

    it('on the last working day, sends each person one summary of their own overdue work and reviews', async () => {
      setupWeek('2026-11-28'); // Saturday in a 6-day week

      await service.sendWeeklySummaries();
      await service.sendWeeklySummaries(); // a second run that day must not repeat it

      expect(summaryFor('worker')).toEqual(expect.objectContaining({
        title: 'Weekly overdue summary',
        message: '1 of your tickets is overdue.',
        type: NotificationType.INFO,
        link: '/tickets?overdue=true',
        dedupeKey: 'overdue-summary:2026-W48',
      }));
      expect(summaryFor('lead').message).toBe('1 review is overdue and waiting for you.');
      expect(summaryFor('intern')).toBeUndefined(); // nothing overdue, nothing sent
      const perUser = notifications.sendNotification.mock.calls.filter((c: any[]) => c[0] === 'worker');
      expect(new Set(perUser.map((c: any[]) => c[2].dedupeKey)).size).toBe(1);
    });

    it('gives Super Admins the company-wide totals as well as their own', async () => {
      setupWeek('2026-11-28');

      await service.sendWeeklySummaries();

      expect(summaryFor('boss').message).toBe('None of your tickets are overdue. Company-wide: 1 ticket and 1 review overdue.');
    });

    it('sends nothing on a day that is not the last working day of the week', async () => {
      setupWeek('2026-11-27'); // Friday, but Saturday is a working day

      await service.sendWeeklySummaries();

      expect(notifications.sendNotification).not.toHaveBeenCalled();
    });

    it('goes out on Friday in a 5-day week', async () => {
      const fiveDayWeek = (date: string) => ![0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
      setupWeek('2026-11-27', fiveDayWeek);

      await service.sendWeeklySummaries();

      expect(summaryFor('worker')).toBeDefined();
    });
  });

  describe('last working day of the week', () => {
    const day = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

    it('is Saturday in a 6-day week and Friday when Saturday is off', async () => {
      setup([], {});
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-27')).toBe(false);
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-28')).toBe(true);

      setup([], {}, { workingDays: (d) => ![0, 6].includes(day(d)) });
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-27')).toBe(true);
    });

    it('is Thursday when Friday is a holiday and Saturday is off', async () => {
      setup([], {}, { workingDays: (d) => ![0, 6].includes(day(d)) && d !== '2026-11-27' });
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-26')).toBe(true);
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-27')).toBe(false);
    });

    it('falls back to Saturday when the calendar cannot be read', async () => {
      setup([], {});
      timeline.findProfileOn.mockRejectedValue(new Error('db down'));
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-27')).toBe(false);
      expect(await service.isLastWorkingDayOfWeek('u', '2026-11-28')).toBe(true);
    });
  });
});
