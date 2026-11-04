import { ConfigService } from '@nestjs/config';
import { TVAService } from '../../src/common/services/tva.service';
import { periodStart, reportingWeek } from '../../src/modules/platform/analytics/analytics-period';
import { DashboardService } from '../../src/modules/platform/dashboard/dashboard.service';

// P1-10 (approved 2026-11-04): the Analytics reporting week is Monday 00:00 to
// the following Monday 00:00, Asia/Kolkata, end exclusive. IST is UTC+05:30,
// so Monday 00:00 IST is Sunday 18:30 UTC.

const tvaAt = (iso: string) => {
  const tva = new TVAService({ get: () => undefined } as unknown as ConfigService); // default: Asia/Kolkata
  jest.spyOn(tva, 'now').mockReturnValue(new Date(iso));
  return tva;
};

describe('reportingWeek', () => {
  it('a Wednesday belongs to the week starting the Monday before', () => {
    expect(reportingWeek(tvaAt('2026-11-04T06:00:00Z'))).toEqual({
      from: '2026-11-02', to: '2026-11-08',
      start: new Date('2026-11-01T18:30:00.000Z'), // Mon 2 Nov 00:00 IST
      end: new Date('2026-11-08T18:30:00.000Z'),   // Mon 9 Nov 00:00 IST, exclusive
    });
  });

  it('Sunday 23:59 IST is the last minute of its week; Monday 00:00 IST starts the next', () => {
    expect(reportingWeek(tvaAt('2026-11-08T18:29:00Z')).from).toBe('2026-11-02'); // Sun 23:59 IST
    expect(reportingWeek(tvaAt('2026-11-08T18:30:00Z')).from).toBe('2026-11-09'); // Mon 00:00 IST
  });

  it('a Monday is the first day of its own week, a Sunday the last', () => {
    expect(reportingWeek(tvaAt('2026-11-04T00:00:00Z'), '2026-11-02').from).toBe('2026-11-02');
    expect(reportingWeek(tvaAt('2026-11-04T00:00:00Z'), '2026-11-08').from).toBe('2026-11-02');
  });

  it('a week spanning New Year keeps its Monday-to-Monday shape', () => {
    const week = reportingWeek(tvaAt('2027-01-01T06:00:00Z')); // Fri 1 Jan 2027
    expect(week.from).toBe('2026-12-28');
    expect(week.to).toBe('2027-01-03');
    expect(week.end).toEqual(new Date('2027-01-03T18:30:00.000Z'));
  });

  it('uses company time, not the server clock: Sunday evening UTC is already Monday in IST', () => {
    // 19:00 UTC Sunday = 00:30 IST Monday.
    expect(reportingWeek(tvaAt('2026-11-08T19:00:00Z')).from).toBe('2026-11-09');
  });

  it('is always exactly 7 days, Monday to Monday', () => {
    for (const iso of ['2026-03-15T10:00:00Z', '2026-10-25T20:00:00Z', '2026-12-31T23:00:00Z']) {
      const week = reportingWeek(tvaAt(iso));
      expect(week.end.getTime() - week.start.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
      expect(new Date(`${week.from}T12:00:00Z`).getUTCDay()).toBe(1);
    }
  });

  it('leaves the labelled rolling "Last 7 days" window as it was', () => {
    expect(periodStart(tvaAt('2026-11-04T06:00:00Z'), 'week')).toEqual(new Date('2026-10-28T18:30:00.000Z'));
  });
});

describe('Done this week', () => {
  it('counts DONE tickets completed inside the reporting week, not tickets edited in the last 7 days', async () => {
    const prisma: any = {
      ticket: { count: jest.fn().mockResolvedValue(0) },
      project: { count: jest.fn().mockResolvedValue(0) },
    };
    const ticketAccess: any = { buildTicketWhereForUser: jest.fn().mockResolvedValue({}) };
    const service = new DashboardService(prisma, ticketAccess, {} as any, {} as any, {} as any, {} as any, tvaAt('2026-11-04T06:00:00Z'));
    jest.spyOn(service as any, 'buildProjectScope').mockResolvedValue({});
    jest.spyOn(service as any, 'countOverdueTickets').mockResolvedValue(0);

    await (service as any).getMetrics({ id: 'e1', role: { name: 'EMPLOYEE' } });

    const doneWhere = prisma.ticket.count.mock.calls[3][0].where;
    expect(doneWhere.status).toBe('DONE');
    expect(doneWhere.updatedAt).toBeUndefined();
    expect(doneWhere.OR[0]).toEqual({ closedAt: { gte: new Date('2026-11-01T18:30:00.000Z'), lt: new Date('2026-11-08T18:30:00.000Z') } });
  });
});
