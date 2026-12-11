import { LEAD_STAGES } from '../../src/modules/business/sales-crm/leads/lead.constants';
import { ANALYTICS_ACTIVE_STAGES, ANALYTICS_STAGES, ANALYTICS_SYSTEM_ACTIVITY_TYPES, FOLLOWUP_MISSED_MS, FOLLOWUP_OVERDUE_MS } from '../../src/modules/business/sales-crm/analytics/analytics.constants';
import {
  classifyFollowup,
  completedFollowupId,
  informationAddedCount,
  isActiveDeal,
  isCompleteLead,
  isConnectedCall,
  isEngagementActivity,
  isLeadCreation,
  leadInformationCompleteness,
  leader,
  normalizedCompanyKey,
  percentage,
} from '../../src/modules/business/sales-crm/analytics/analytics-metrics';
import { format, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { formatInTimeZone, toZonedTime } from 'date-fns-tz';
import { analyticsTimezone, inPeriod, localDateKey, patternBucket, patternGranularity, resolvePeriod } from '../../src/modules/business/sales-crm/analytics/analytics-time';

describe('WP-17 analytics metric rules (ported from the standalone CRM spec)', () => {
  const dueAt = new Date('2026-08-19T10:00:00.000Z');

  it.each([
    ['completed before due', '2026-08-19T09:59:59.000Z', '2026-08-19T12:00:00.000Z', 'onTime'],
    ['completed at due', '2026-08-19T10:00:00.000Z', '2026-08-19T12:00:00.000Z', 'onTime'],
    ['completed at five-minute grace boundary', '2026-08-19T10:05:00.000Z', '2026-08-19T12:00:00.000Z', 'onTime'],
    ['completed after five-minute grace', '2026-08-19T10:05:01.000Z', '2026-08-19T12:00:00.000Z', 'completedLate'],
  ])('%s', (_label, completed, now, expected) => {
    expect(classifyFollowup(dueAt, new Date(completed), new Date(now))).toBe(expected);
  });

  it.each([
    ['before due', '2026-08-19T09:59:59.000Z', 'pending'],
    ['during grace', '2026-08-19T10:04:59.000Z', 'pending'],
    ['at five minutes', '2026-08-19T10:05:00.000Z', 'overdue'],
    ['after five minutes', '2026-08-19T10:05:01.000Z', 'overdue'],
    ['before 24 hours', '2026-08-20T09:59:59.000Z', 'overdue'],
    ['at 24 hours', '2026-08-20T10:00:00.000Z', 'missed'],
  ])('classifies incomplete %s', (_label, now, expected) => {
    expect(classifyFollowup(dueAt, null, new Date(now))).toBe(expected);
  });

  it('requires all approved lead information fields', () => {
    const complete = {
      designation: 'Director', location: 'Pune', source: 'LinkedIn', industry: 'Technology', serviceInterest: 'Training', alternatePhone: '+919999999998',
      website: 'https://acme.example', headquarters: 'Mumbai', department: 'Sales', companySize: '100-500', technologies: ['TypeScript'], groupOwner: 'Group A',
      initialNotes: 'Qualified account', leadScore: 90, tags: ['priority'], customFields: { region: 'West' }, gender: 'Other', age: 35, customerSegment: 'Enterprise',
      partnerName: 'Partner A', qualificationResult: 'Qualified', branch: 'West', incomeRange: '10L+',
    };
    expect(isCompleteLead(complete)).toBe(true);
    expect(leadInformationCompleteness({ ...complete, industry: '-' })).toBe(96);
    for (const empty of ['', ' ', 'n/a', 'NA', 'Unknown', '-']) expect(leadInformationCompleteness({ ...complete, industry: empty })).toBe(96);
    expect(leadInformationCompleteness({})).toBe(0);
  });

  it('classifies connected calls without double-counting rejected outcomes', () => {
    // Approved 2026-11-25: only an explicit two-way conversation is connected; a callback request is not.
    for (const outcome of ['Connected', 'Not interested', 'Converted to meeting', '  connected  ']) expect(isConnectedCall({ callOutcome: outcome })).toBe(true);
    for (const outcome of ['Callback requested', 'Not answered', 'Busy', 'Invalid number', '  busy  ', 'Something new', '']) expect(isConnectedCall({ callOutcome: outcome })).toBe(false);
    expect(isConnectedCall({ outcome: 'Connected' })).toBe(true);
    expect(isConnectedCall(null)).toBe(false);
    expect(isConnectedCall({})).toBe(false);
  });

  it('calculates stable percentages and company keys', () => {
    expect(percentage(1, 3)).toBe(33.3);
    expect(percentage(0, 0)).toBe(0);
    expect(normalizedCompanyKey('c1', 'Acme')).toBe('c1');
    expect(normalizedCompanyKey(null, '  ACME   Corp ')).toBe('acme corp');
  });
});

describe('WP-17 Apex vocabulary (decision D5)', () => {
  it('counts both Created and Lead Created as a lead creation', () => {
    expect(isLeadCreation('Created')).toBe(true);
    expect(isLeadCreation('Lead Created')).toBe(true);
    expect(isLeadCreation(' Created ')).toBe(true);
    expect(isLeadCreation('Call')).toBe(false);
  });

  it('never counts a confirmed system-written activity as engagement', () => {
    // Every activity type the Apex code writes on its own (audited in deals, followups, leads, ownership, notes and call-log services).
    const written = ['Created', 'Status Changed', 'Owner Changed', 'Ownership Transfer Requested', 'Follow-up Added', 'Follow-up Updated', 'Follow-up Done', 'Deal Added', 'Deal Updated', 'Note', 'Stage Change'];
    for (const type of written) expect(isEngagementActivity(type)).toBe(false);
    for (const type of ['Lead Created', 'Lead Updated', 'Requirement Added', 'Requirement Updated']) expect(isEngagementActivity(type)).toBe(false);
    for (const type of ['Call', 'Email', 'Meeting', 'Demo']) expect(isEngagementActivity(type)).toBe(true);
    // The two merge markers written by the Duplicate Leads merge (2026-12-08) are system entries too.
    for (const type of ['Lead Merged', 'Merged Into Lead']) expect(isEngagementActivity(type)).toBe(false);
    expect(ANALYTICS_SYSTEM_ACTIVITY_TYPES.size).toBe(17);
  });

  it('uses the same 17 stages and the same grace constants as Apex', () => {
    expect([...ANALYTICS_STAGES]).toEqual([...LEAD_STAGES]);
    expect(ANALYTICS_ACTIVE_STAGES).toHaveLength(14);
    expect(FOLLOWUP_OVERDUE_MS).toBe(5 * 60_000);
    expect(FOLLOWUP_MISSED_MS).toBe(24 * 3_600_000);
  });

  it('applies the standalone deal rule and reads information-added details', () => {
    expect(isActiveDeal({ stage: 'Proposal Sent', status: 'Active' })).toBe(true);
    for (const closed of ['Won', 'Lost', 'Closed', 'Cancelled']) {
      expect(isActiveDeal({ stage: closed, status: 'Active' })).toBe(false);
      expect(isActiveDeal({ stage: 'Proposal Sent', status: closed })).toBe(false);
    }
    expect(informationAddedCount({ addedFields: ['a', 'b', 3] })).toBe(2);
    expect(informationAddedCount({ addedFields: 'a, b ,, c' })).toBe(3);
    expect(informationAddedCount(null)).toBe(0);
    expect(completedFollowupId({ completedFollowupId: 'f1' })).toBe('f1');
    expect(completedFollowupId({ completedFollowupId: 4 })).toBeNull();
  });

  it('picks the leader with the highest positive value', () => {
    const people = [{ personId: 'a', personName: 'A', calls: 3 }, { personId: 'b', personName: 'B', calls: 9 }, { personId: 'c', personName: 'C', calls: 0 }];
    expect(leader(people, 'calls')).toEqual({ personId: 'b', personName: 'B', metric: 'calls', value: 9 });
    expect(leader(people.map((p) => ({ ...p, calls: 0 })), 'calls')).toBeNull();
  });
});

describe('WP-17 reporting periods (decision D8)', () => {
  it('turns a date range into whole local calendar days with the end date inclusive', () => {
    const period = resolvePeriod('2026-11-01', '2026-11-03', 'Asia/Kolkata')!;
    expect(period.from.toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(period.toExclusive.toISOString()).toBe('2026-11-03T18:30:00.000Z');
    expect(inPeriod(new Date('2026-11-03T18:29:59.999Z'), period)).toBe(true);
    expect(inPeriod(new Date('2026-11-03T18:30:00.000Z'), period)).toBe(false);
    expect(inPeriod(new Date('2026-10-31T18:29:59.999Z'), period)).toBe(false);
  });

  it('means the same calendar days in every zone, including zones west of UTC', () => {
    const newYork = resolvePeriod('2026-11-01', '2026-11-01', 'America/New_York')!;
    expect(newYork.from.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(newYork.toExclusive.toISOString()).toBe('2026-11-02T05:00:00.000Z'); // the clocks change that night
    const single = resolvePeriod('2026-11-05', '2026-11-05', 'Asia/Kolkata')!;
    expect(single.toExclusive.getTime() - single.from.getTime()).toBe(24 * 3_600_000);
  });

  it('refuses a reversed or invalid range and accepts a full timestamp as an instant', () => {
    expect(resolvePeriod('2026-11-05', '2026-11-01', 'Asia/Kolkata')).toBeNull();
    expect(resolvePeriod('nope', '2026-11-01', 'Asia/Kolkata')).toBeNull();
    expect(resolvePeriod('2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z', 'Asia/Kolkata')).not.toBeNull();
  });

  it('falls back to Asia/Kolkata for a missing or unknown zone', () => {
    expect(analyticsTimezone({})).toBe('Asia/Kolkata');
    expect(analyticsTimezone({ timezone: 'Not/AZone' })).toBe('Asia/Kolkata');
    expect(analyticsTimezone({ timezone: 'America/New_York' })).toBe('America/New_York');
  });

  it('chooses day, week or month buckets by range length, with Monday weeks', () => {
    const days = (n: number) => resolvePeriod('2026-01-01', `2026-01-${String(n).padStart(2, '0')}`, 'Asia/Kolkata')!;
    expect(patternGranularity(days(31))).toBe('day');
    expect(patternGranularity(resolvePeriod('2026-01-01', '2026-02-01', 'Asia/Kolkata')!)).toBe('week'); // 32 days
    expect(patternGranularity(resolvePeriod('2026-01-01', '2026-06-01', 'Asia/Kolkata')!)).toBe('month');
    const weekly = resolvePeriod('2026-01-01', '2026-03-01', 'Asia/Kolkata')!;
    expect(patternBucket(new Date('2026-01-14T10:00:00Z'), weekly, 'Asia/Kolkata')).toBe('2026-01-12'); // a Monday
    const monthly = resolvePeriod('2026-01-01', '2026-06-01', 'Asia/Kolkata')!;
    expect(patternBucket(new Date('2026-03-31T20:00:00Z'), monthly, 'Asia/Kolkata')).toBe('2026-04-01'); // 01:30 local on 1 April
    expect(patternBucket(new Date('2026-01-14T20:00:00Z'), days(31), 'Asia/Kolkata')).toBe('2026-01-15');
  });
});

describe('WP-17 cached time-zone bucketing equals the date-fns-tz reference', () => {
  const reference = (date: Date, period: any, timezone: string) => {
    const local = toZonedTime(date, timezone);
    const granularity = patternGranularity(period);
    const bucket = granularity === 'week' ? startOfWeek(local, { weekStartsOn: 1 }) : granularity === 'month' ? startOfMonth(local) : startOfDay(local);
    return format(bucket, 'yyyy-MM-dd');
  };
  it('gives the same local day and bucket for 4,000 instants in six zones and three granularities', () => {
    let seed = 42; const next = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const periods = [resolvePeriod('2026-01-01', '2026-01-20', 'Asia/Kolkata')!, resolvePeriod('2026-01-01', '2026-03-15', 'Asia/Kolkata')!, resolvePeriod('2025-06-01', '2026-11-16', 'Asia/Kolkata')!];
    for (const timezone of ['Asia/Kolkata', 'America/New_York', 'Pacific/Auckland', 'UTC', 'Asia/Kathmandu', 'Europe/London']) {
      for (let i = 0; i < 700; i += 1) {
        const date = new Date(Date.UTC(2025, 0, 1) + Math.floor(next() * 700 * 86400000));
        expect(localDateKey(date, timezone)).toBe(formatInTimeZone(date, timezone, 'yyyy-MM-dd'));
        for (const period of periods) expect(patternBucket(date, period, timezone)).toBe(reference(date, period, timezone));
      }
    }
  });
});
