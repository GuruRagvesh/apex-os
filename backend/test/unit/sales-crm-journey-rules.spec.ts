import { journeyOf, JourneyFacts, paidSince } from '../../src/modules/business/sales-crm/journey/journey.rules';

// Wednesday 30 Dec 2026, 12:00 IST.
const NOW = new Date('2026-12-30T06:30:00.000Z');
const LIMITS = { follow_up: 3, proposal: 7 };
const day = (d: string) => new Date(`2026-12-${d}T06:30:00.000Z`);
const facts = (data: Partial<JourneyFacts> = {}): JourneyFacts => ({
  lead: { createdAt: day('01'), leadStage: 'Level 1' }, firstFollowUpAt: null, requirement: null, deal: null, projectAt: null, paidAt: null, showsPayment: true, ...data,
});
const deal = (data: object = {}) => ({ createdAt: day('10'), stage: 'Proposal Sent', wonAt: null, lostAt: null, paymentStatus: 'Pending', ...data });
const run = (data?: Partial<JourneyFacts>) => journeyOf(facts(data), LIMITS, NOW);
const cell = (journey: ReturnType<typeof run>, stage: string) => journey.stages.find((s) => s.stage === stage)!;

describe('client journey stages', () => {
  it('a new lead is at Lead; stages not reached have no date and no days', () => {
    const journey = run();
    expect(journey.current).toBe('LEAD');
    expect(cell(journey, 'LEAD')).toMatchObject({ reached: true, enteredAt: day('01'), days: 29 });
    expect(cell(journey, 'PROPOSAL')).toEqual({ stage: 'PROPOSAL', reached: false, enteredAt: null, days: null, label: null });
  });

  it('a passed stage counts its days up to the next one', () => {
    const journey = run({ firstFollowUpAt: day('03'), requirement: { createdAt: day('08'), status: 'In Discussion' } });
    expect(journey.current).toBe('REQUIREMENT');
    expect(['LEAD', 'FOLLOW_UP', 'REQUIREMENT'].map((s) => cell(journey, s).days)).toEqual([2, 5, 22]);
  });

  it('a stage recorded after the next one has unknown days, not a negative number or 0', () => {
    const journey = run({ firstFollowUpAt: day('09'), requirement: { createdAt: day('05'), status: 'In Discussion' } });
    expect(cell(journey, 'FOLLOW_UP').days).toBeNull();
  });

  it('counts days on the Indian calendar', () => {
    // 23:50 IST on the 29th is still the 29th; 00:10 IST on the 30th is today.
    expect(cell(run({ firstFollowUpAt: new Date('2026-12-29T18:20:00.000Z') }), 'FOLLOW_UP').days).toBe(1);
    expect(cell(run({ firstFollowUpAt: new Date('2026-12-29T18:40:00.000Z') }), 'FOLLOW_UP').days).toBe(0);
  });

  it.each([
    ['follow-up on its limit', { firstFollowUpAt: day('27') }, false],
    ['follow-up past its limit', { firstFollowUpAt: day('26') }, true],
    ['proposal on its limit', { deal: deal({ createdAt: day('23') }) }, false],
    ['proposal past its limit', { deal: deal({ createdAt: day('22') }) }, true],
    ['an old lead: no limit is set for it', {}, false],
    ['a won deal', { deal: deal({ stage: 'Won', wonAt: day('12') }) }, false],
  ])('stuck: %s', (_name, data, stuck) => {
    expect(run(data as any).stuck).toBe(stuck);
  });

  it('an old follow-up is not stuck once the client moved on', () => {
    expect(run({ firstFollowUpAt: day('02'), deal: deal({ createdAt: day('28') }) }).stuck).toBe(false);
  });

  it.each([
    ['Won', { wonAt: day('15') }, day('15'), false],
    ['Lost', { lostAt: day('16') }, day('16'), true],
    ['Closed', {}, null, true],
    ['Cancelled', {}, null, true],
  ])('a deal that is %s says so', (stage, data, enteredAt, ended) => {
    const journey = run({ deal: deal({ stage, ...data }) });
    expect(journey).toMatchObject({ current: 'OUTCOME', ended, stuck: false });
    expect(cell(journey, 'OUTCOME')).toMatchObject({ reached: true, label: stage, enteredAt });
    if (ended) expect(cell(journey, 'OUTCOME').days).toBeNull();
  });

  it('a closed lead or a cancelled requirement has ended, unless a live deal says otherwise', () => {
    expect(run({ lead: { createdAt: day('01'), leadStage: 'Closed' } }).ended).toBe(true);
    expect(run({ lead: { createdAt: day('01'), leadStage: 'Invalid' }, firstFollowUpAt: day('02') })).toMatchObject({ ended: true, stuck: false });
    expect(run({ requirement: { createdAt: day('05'), status: 'Cancelled' } }).ended).toBe(true);
    expect(run({ lead: { createdAt: day('01'), leadStage: 'Closed' }, deal: deal({ stage: 'Won', wonAt: day('15') }) }).ended).toBe(false);
  });

  it('delivery and payment: a paid deal without a recorded date is paid, with no date', () => {
    const journey = run({ deal: deal({ stage: 'Won', wonAt: day('12'), paymentStatus: 'Paid' }), projectAt: day('14') });
    expect(cell(journey, 'DELIVERY')).toMatchObject({ reached: true, enteredAt: day('14'), days: null });
    expect(cell(journey, 'PAID')).toEqual({ stage: 'PAID', reached: true, enteredAt: null, days: null, label: null });
    expect(journey.current).toBe('PAID');
  });
});

describe('the day a deal was paid, from the lead log', () => {
  const log = (...rows: Array<[string, string]>) => rows.map(([d, status]) => ({ occurredAt: day(d), message: `Payment status: ${status}` }));
  it('is the first Paid entry after the last unpaid one', () => {
    expect(paidSince(log(['10', 'Pending'], ['12', 'Paid'], ['14', 'Partial'], ['18', 'Paid'], ['20', 'Paid']))).toEqual(day('18'));
  });
  it('is unknown when the log does not end in Paid', () => {
    expect(paidSince(log(['10', 'Paid'], ['12', 'Partial']))).toBeNull();
    expect(paidSince([])).toBeNull();
  });
});
