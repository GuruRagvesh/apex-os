import {
  INCOMPLETE_THRESHOLD,
  NO_SOURCE,
  POC_MISSING,
  REPORT_DATE_PRESETS,
  compareByTimestamp,
  comparePoc,
  configuredStagesWith,
  duplicateGroups,
  duplicateKeys,
  emailKey,
  inReportPeriod,
  isContacted,
  isDoneFollowup,
  missingLeadFields,
  ownerAt,
  parseOwnerChangeMessage,
  periodWhere,
  phoneKey,
  pocName,
  qualifiesIncomplete,
  resolveReportPeriod,
  sourceGroups,
  sourceMatcher,
  textKey,
  typeMatcher,
  type DuplicateCandidateLead, DUPLICATE_FIELDS, DEFAULT_DUPLICATE_FIELD } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';
import { DateFilterError } from '../../src/modules/business/sales-crm/dashboard/crm-date-presets';

// 8 Dec 2026, 10:00 in Kolkata (04:30 UTC). Financial year starts in April.
const NOW = new Date('2026-12-08T04:30:00.000Z');
const TZ = 'Asia/Kolkata';
const resolve = (preset: string, extra: Record<string, string> = {}) => resolveReportPeriod({ preset, ...extra }, TZ, 4, NOW);
const bounded = (preset: string, extra: Record<string, string> = {}) => {
  const period = resolve(preset, extra);
  if (!period.bounded) throw new Error('expected a bounded period');
  return period;
};

describe('lead report date presets', () => {
  it('offers every requested preset, All time first and Custom range last', () => {
    expect(REPORT_DATE_PRESETS[0]).toBe('all-time');
    expect(REPORT_DATE_PRESETS[REPORT_DATE_PRESETS.length - 1]).toBe('custom');
    for (const key of ['today', 'yesterday', 'this-week', 'last-week', 'last-10-days', 'this-month', 'last-month', 'last-3-months', 'last-30-days', 'last-60-days', 'last-90-days',
      'last-180-days', 'last-365-days', 'this-quarter', 'last-quarter', 'this-year', 'last-year', 'this-fy', 'last-fy', 'date']) {
      expect(REPORT_DATE_PRESETS).toContain(key);
    }
  });

  it('All time is the default and applies no date condition (a missing date still counts)', () => {
    const period = resolveReportPeriod(undefined, TZ, 4, NOW);
    expect(period.bounded).toBe(false);
    expect(periodWhere(period, 'createdAt')).toEqual({});
    expect(inReportPeriod(null, period)).toBe(true);
  });

  it('resolves days in the company time zone: Today starts at Kolkata midnight', () => {
    const today = bounded('today');
    expect(today.from).toBe('2026-12-08');
    expect(today.fromInstant.toISOString()).toBe('2026-12-07T18:30:00.000Z');
    expect(today.toExclusive.toISOString()).toBe('2026-12-08T18:30:00.000Z');
    expect(inReportPeriod(new Date('2026-12-07T18:29:59.999Z'), today)).toBe(false);
    expect(inReportPeriod(new Date('2026-12-07T18:30:00.000Z'), today)).toBe(true);
    expect(inReportPeriod(new Date('2026-12-08T18:30:00.000Z'), today)).toBe(false);
  });

  it('a calendar month is not 30 days: Last month is November, Last 30 days is a rolling window', () => {
    const month = bounded('last-month');
    expect([month.from, month.to]).toEqual(['2026-11-01', '2026-11-30']);
    const thirty = bounded('last-30-days');
    expect([thirty.from, thirty.to]).toEqual(['2026-11-09', '2026-12-08']);
    const days = bounded('last-365-days');
    expect([days.from, days.to]).toEqual(['2025-12-09', '2026-12-08']);
  });

  it('This week starts on Monday; This month, This year and Last year are calendar periods', () => {
    expect(bounded('this-week').from).toBe('2026-12-07');
    expect(bounded('this-month').from).toBe('2026-12-01');
    expect([bounded('this-year').from, bounded('this-year').to]).toEqual(['2026-01-01', '2026-12-08']);
    expect([bounded('last-year').from, bounded('last-year').to]).toEqual(['2025-01-01', '2025-12-31']);
  });

  it('financial years use the configured start month (never an invented boundary)', () => {
    expect(bounded('this-fy').from).toBe('2026-04-01');
    expect([bounded('last-fy').from, bounded('last-fy').to]).toEqual(['2025-04-01', '2026-03-31']);
    const january = resolveReportPeriod({ preset: 'this-fy' }, TZ, 1, NOW);
    expect(january.bounded && january.from).toBe('2026-01-01');
  });

  it('Particular date and Custom range are validated, never guessed', () => {
    expect(bounded('date', { date: '2026-02-28' }).from).toBe('2026-02-28');
    expect(() => resolve('date', { date: '2026-02-31' })).toThrow(DateFilterError);
    expect(() => resolve('custom', { from: '2026-12-08', to: '2026-12-01' })).toThrow(DateFilterError);
    expect(() => resolve('next-decade')).toThrow(DateFilterError);
    const range = bounded('custom', { from: '2026-11-01', to: '2026-11-15' });
    expect(range.toExclusive.toISOString()).toBe('2026-11-15T18:30:00.000Z');
  });
});

describe('Lead Name and sorting', () => {
  it('Lead Name is the POC, never the company; a missing POC has a short label', () => {
    expect(pocName('  Asha   Rao ')).toBe('Asha Rao');
    expect(pocName('')).toBe(POC_MISSING);
    expect(pocName(null)).toBe(POC_MISSING);
  });

  it('sorts by POC A-Z or Z-A, missing POC last both ways, ties by id', () => {
    const rows = [{ id: 'c', poc: 'bala' }, { id: 'a', poc: null }, { id: 'b', poc: 'Bala' }, { id: 'd', poc: 'Arun' }];
    expect([...rows].sort(comparePoc('asc')).map((r) => r.id)).toEqual(['d', 'b', 'c', 'a']);
    expect([...rows].sort(comparePoc('desc')).map((r) => r.id)).toEqual(['b', 'c', 'd', 'a']);
  });
});

describe('contact rule', () => {
  const all = typeMatcher(undefined);
  it('no follow-ups, or only pending ones, is Not Contacted; one Done follow-up is Contacted', () => {
    expect(isContacted([], all)).toBe(false);
    expect(isContacted([{ type: 'Call', status: 'Pending', completedAt: null }], all)).toBe(false);
    expect(isContacted([{ type: 'Call', status: 'Completed', completedAt: new Date('2020-01-01') }], all)).toBe(true);
    expect(isDoneFollowup('completed')).toBe(true);
    expect(isDoneFollowup('Cancelled')).toBe(false);
  });

  it('the Activity Type selection is matched on the normalised label', () => {
    const followUpOnly = typeMatcher(['Follow-up']);
    expect(followUpOnly('follow up')).toBe(true);
    expect(followUpOnly('Follow_up')).toBe(true);
    expect(followUpOnly('Meeting')).toBe(false);
    expect(isContacted([{ type: 'Meeting', status: 'Completed', completedAt: NOW }], followUpOnly)).toBe(false);
  });

  it('with a period, only completions inside it count', () => {
    const today = bounded('today');
    expect(isContacted([{ type: 'Call', status: 'Completed', completedAt: new Date('2026-11-01T00:00:00Z') }], all, today)).toBe(false);
    expect(isContacted([{ type: 'Call', status: 'Completed', completedAt: NOW }], all, today)).toBe(true);
  });
});

describe('incomplete information', () => {
  const complete = { phone: '9876543210', email: 'a@b.co', location: 'Pune', leadSource: 'Website', designation: 'CTO', companySize: '50-200' };
  it('needs at least three of the six fields missing', () => {
    expect(INCOMPLETE_THRESHOLD).toBe(3);
    expect(missingLeadFields(complete)).toEqual([]);
    const two = missingLeadFields({ ...complete, email: '', location: null });
    expect(two).toEqual(['Email', 'Location']);
    expect(qualifiesIncomplete(two)).toBe(false);
    const three = missingLeadFields({ ...complete, email: '', location: null, designation: 'n/a' });
    expect(three).toEqual(['Email', 'Location', 'Designation']);
    expect(qualifiesIncomplete(three)).toBe(true);
    const six = missingLeadFields({});
    expect(six).toEqual(['Phone Number', 'Email', 'Location', 'Lead Source', 'Designation', 'Company Size']);
    expect(qualifiesIncomplete(six)).toBe(true);
  });

  it('any recorded number counts as Phone: primary, alternate or an additional indexed number', () => {
    expect(missingLeadFields({ ...complete, phone: null, alternatePhone: '022 1234 5678' })).toEqual([]);
    expect(missingLeadFields({ ...complete, phone: '-', indexedPhones: ['+919876543210'] })).toEqual([]);
    expect(missingLeadFields({ ...complete, phone: ' ', alternatePhone: 'unknown', indexedPhones: [] })).toEqual(['Phone Number']);
  });
});

describe('duplicate matching', () => {
  const lead = (id: string, values: Partial<DuplicateCandidateLead>): DuplicateCandidateLead => ({ id, company: null, poc: null, email: null, phone: null, alternatePhone: null, indexedPhones: [], ...values });

  it('normalises text, email and phone canonically; an Indian number is one with or without +91 or 0 (owner 2026-12-19)', () => {
    expect(textKey('  Acme   Corp ')).toBe('acme corp');
    expect(textKey('ACME CORP')).toBe(textKey('acme corp'));
    expect(textKey('Acme Corp.')).not.toBe(textKey('Acme Corp'));
    expect(emailKey(' Asha@Example.COM ')).toBe('asha@example.com');
    for (const value of ['+91 98765-43210', '98765 43210', '098765 43210']) expect(phoneKey(value)).toBe('9876543210');
    expect(phoneKey('+44 98765 43210')).not.toBe(phoneKey('98765 43210'));
    expect(phoneKey('12345')).toBe('');
  });

  it('Phone Number covers primary, alternate and additional numbers; a lead counts once per group', () => {
    const leads = [
      lead('l1', { phone: '+91 98765 43210', alternatePhone: '919876543210' }),
      lead('l2', { alternatePhone: '+919876543210' }),
      lead('l3', { indexedPhones: ['+919876543210', '+911111111111'] }),
      lead('l4', { phone: '+91 11111 11111' }),
      lead('l5', { phone: '+44 20 7946 0000' }),
    ];
    expect(duplicateKeys(leads[0], 'phone')).toEqual(['9876543210']);
    expect(duplicateGroups(leads, 'phone')).toEqual([
      { key: '9876543210', leadIds: ['l1', 'l2', 'l3'] },
      { key: '1111111111', leadIds: ['l3', 'l4'] },
    ]);
  });

  it('groups need two distinct leads; blank and placeholder values never group', () => {
    const leads = [lead('a', { poc: 'Asha Rao', company: 'Acme' }), lead('b', { poc: ' asha  RAO ', company: ' acme ' }), lead('c', { poc: '-', company: 'Acme' }), lead('d', { poc: '-', company: 'Acme' }), lead('e', { poc: 'Asha Rao', company: 'Beta' })];
    expect(duplicateGroups(leads, 'poc')).toEqual([{ key: 'asha rao|acme', leadIds: ['a', 'b'] }]);
    expect(duplicateGroups([lead('x', { email: '' }), lead('y', { email: '' })], 'email')).toEqual([]);
  });
});

describe('Lead Name duplicates need the same POC at the same company (owner 2026-12-09)', () => {
  const lead = (id: string, values: Partial<DuplicateCandidateLead>): DuplicateCandidateLead => ({ id, company: null, poc: null, email: null, phone: null, alternatePhone: null, indexedPhones: [], ...values });
  it('two people at one company, or one name at two companies, are not duplicates; Company alone is not a rule', () => {
    const leads = [lead('a', { poc: 'Asha', company: 'Acme' }), lead('b', { poc: 'Bala', company: 'Acme' }), lead('c', { poc: 'Asha', company: 'Beta' }), lead('d', { poc: 'Asha', company: '' })];
    expect(duplicateGroups(leads, 'poc')).toEqual([]);
    expect(DUPLICATE_FIELDS).toEqual(['poc', 'email', 'phone', 'linkedin']);
    expect(DEFAULT_DUPLICATE_FIELD).toBe('poc');
  });
});

describe('owner at the time of a stage change', () => {
  const t = (iso: string) => new Date(iso);
  const changes = [
    { at: t('2026-03-01T00:00:00Z'), fromId: 'u1', toId: 'u2' },
    { at: t('2026-06-01T00:00:00Z'), fromId: 'u2', toId: 'u3' },
  ];

  it('uses the trail: the previous owner before the first change, the new owner after each change', () => {
    expect(ownerAt(changes, t('2026-01-01T00:00:00Z'), 'u3')).toEqual({ ownerId: 'u1', known: true });
    expect(ownerAt(changes, t('2026-03-01T00:00:00Z'), 'u3')).toEqual({ ownerId: 'u2', known: true });
    expect(ownerAt(changes, t('2026-07-01T00:00:00Z'), 'u3')).toEqual({ ownerId: 'u3', known: true });
  });

  it('with no recorded change the owner never changed, so the current owner is correct', () => {
    expect(ownerAt([], t('2026-07-01T00:00:00Z'), 'u9')).toEqual({ ownerId: 'u9', known: true });
  });

  it('an unresolvable owner in the trail is Not recorded, never silently the current owner', () => {
    const legacy = [{ at: t('2026-03-01T00:00:00Z'), fromId: undefined, toId: 'u2' }];
    expect(ownerAt(legacy, t('2026-01-01T00:00:00Z'), 'u2')).toEqual({ ownerId: null, known: false });
    expect(ownerAt([], t('2026-01-01T00:00:00Z'), null)).toEqual({ ownerId: null, known: false });
  });

  it('reads the recorder message format', () => {
    expect(parseOwnerChangeMessage('Owner changed from unassigned to 7d2c')).toEqual({ from: 'unassigned', to: '7d2c' });
    expect(parseOwnerChangeMessage('Stage changed')).toBeNull();
  });
});

describe('stage rows and sources', () => {
  it('orders by last timestamp either way, rows without one last, ties stable by label then key', () => {
    const rows = [
      { key: 'b', label: 'Bala', lastAt: new Date('2026-05-01') },
      { key: 'z', label: 'Zed', lastAt: null },
      { key: 'a2', label: 'Arun', lastAt: new Date('2026-05-01') },
      { key: 'a1', label: 'Arun', lastAt: new Date('2026-05-01') },
      { key: 'c', label: 'Chen', lastAt: new Date('2026-07-01') },
    ];
    expect([...rows].sort(compareByTimestamp('desc')).map((r) => r.key)).toEqual(['c', 'a1', 'a2', 'b', 'z']);
    expect([...rows].sort(compareByTimestamp('asc')).map((r) => r.key)).toEqual(['a1', 'a2', 'b', 'c', 'z']);
  });

  it('lists configured stages even with nothing in them, then any other stage found', () => {
    const stages = configuredStagesWith(['Legacy Stage']);
    expect(stages[stages.length - 1]).toBe('Legacy Stage');
    expect(stages.length).toBeGreaterThan(1);
  });

  it('a lead with several sources belongs to each; a lead without one is No source', () => {
    expect(sourceGroups('Website, Referral').map((g) => g.label)).toEqual(['Website', 'Referral']);
    expect(sourceGroups('').map((g) => g.label)).toEqual([NO_SOURCE]);
    const matcher = sourceMatcher(['referral']);
    expect(matcher.matches('Website, Referral')).toBe(true);
    expect(matcher.matches('Website')).toBe(false);
    expect(sourceMatcher(undefined).matches(null)).toBe(true);
  });
});
