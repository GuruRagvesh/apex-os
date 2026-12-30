import { calendarRangeWhere } from '../../src/modules/operations/tickets/tickets.service';
import { createdFilterBound } from '../../src/common/services/ticket-access.service';

describe('calendarRangeWhere (tickets the Calendar shows)', () => {
  const gte = createdFilterBound('2026-12-01', 'start'), lte = createdFilterBound('2026-12-31', 'end');

  it('finds work planned in the days, work running into them, and due dates', () => {
    expect(calendarRangeWhere('2026-12-01..2026-12-31')).toEqual({
      OR: [
        { scheduledStartAt: { gte, lte } },
        { scheduledStartAt: { lt: gte }, scheduledEndAt: { gt: gte } },
        { dueDate: { gte, lte } },
      ],
    });
  });

  it('changes nothing when no days, or wrong days, are given', () => {
    expect(calendarRangeWhere(undefined)).toEqual({});
    expect(calendarRangeWhere('nonsense')).toEqual({});
    expect(calendarRangeWhere({ gte: 1 })).toEqual({});
  });
});
