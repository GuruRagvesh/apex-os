/**
 * #356: Tickets analytics remembers each timer row's company month per
 * 15-minute UTC slot. It must give exactly monthOf's answer, including on both
 * sides of a month boundary and in a zone a quarter hour off the hour.
 */
import { TVAService } from '../../src/common/services/tva.service';
import { TicketsAnalyticsService } from '../../src/modules/platform/work-analytics/tickets/tickets-analytics.service';

function serviceIn(zone: string) {
  const tva = new TVAService({ get: (k: string) => (k === 'COMPANY_TIMEZONE' ? zone : undefined) } as any);
  return new TicketsAnalyticsService({} as any, tva, {} as any, {} as any);
}

describe('Tickets analytics: month of a timer row, remembered per quarter hour (#356)', () => {
  it.each([
    ['Asia/Kolkata', '2026-04-30T18:30:00.000Z'], // 1 May 00:00 IST
    ['Asia/Kathmandu', '2026-04-30T18:15:00.000Z'], // 1 May 00:00 at +05:45
    ['UTC', '2027-01-01T00:00:00.000Z'],
  ])('%s: the same month as monthOf around the month start %s', (zone, start) => {
    const svc = serviceIn(zone);
    const cached = (svc as any).monthOfCached() as (d: Date) => string;
    const t = new Date(start).getTime();
    const instants = [-900_001, -900_000, -1, 0, 1, 899_999, 900_000, -86_400_000, 86_400_000].map((d) => new Date(t + d));
    // Ask in an order that fills the slot from either side first.
    for (const d of [...instants, ...[...instants].reverse()]) expect(cached(d)).toBe(svc.monthOf(d));
    expect(cached(new Date(t - 1))).not.toBe(cached(new Date(t)));
  });

  it('a fresh cache for each request', () => {
    const svc = serviceIn('Asia/Kolkata');
    expect((svc as any).monthOfCached()).not.toBe((svc as any).monthOfCached());
  });
});
