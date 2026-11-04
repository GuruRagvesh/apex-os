import { reviewBacklogAges } from '../../src/common/services/review-metrics';

// P1-5. Turnaround covers decided reviews only, so a growing undecided backlog
// was invisible beside it. Ages are whole days since the latest submission.

const NOW = new Date('2026-11-04T06:00:00.000Z');
const ago = (days: number, extraHours = 0) => new Date(NOW.getTime() - (days * 24 + extraHours) * 60 * 60 * 1000);

describe('reviewBacklogAges', () => {
  it('puts each waiting ticket in exactly one band, with exact edges', () => {
    const out = reviewBacklogAges(
      [ago(0), ago(2, 23), ago(3), ago(7, 23), ago(8), ago(30, 23), ago(31), ago(400)],
      NOW,
    );
    expect(out).toEqual({
      total: 8, days0to2: 2, days3to7: 2, days8to30: 2, olderThan30: 2, unknownAge: 0, oldestAgeDays: 400,
    });
  });

  it('never guesses an age for a ticket without a submission time', () => {
    const out = reviewBacklogAges([null, ago(1)], NOW);
    expect(out.unknownAge).toBe(1);
    expect(out.days0to2).toBe(1);
    expect(out.total).toBe(2);
    expect(out.oldestAgeDays).toBe(1);
  });

  it('reports no oldest age when nothing has a known age', () => {
    expect(reviewBacklogAges([], NOW)).toEqual({
      total: 0, days0to2: 0, days3to7: 0, days8to30: 0, olderThan30: 0, unknownAge: 0, oldestAgeDays: null,
    });
    expect(reviewBacklogAges([null], NOW).oldestAgeDays).toBeNull();
  });

  it('treats a submission stamped slightly in the future as 0 days, not negative', () => {
    expect(reviewBacklogAges([new Date(NOW.getTime() + 60_000)], NOW).days0to2).toBe(1);
  });
});
