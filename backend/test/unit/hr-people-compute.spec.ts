/**
 * HR Management -> People: the counting rules on a small hand-counted set of
 * synthetic people. No database.
 *
 * Today Friday 2026-12-04, financial year starts in April, range Apr–Dec 2026.
 *   A Full-time, Female, born 1995-12-20, since 2022-06-01, Dept One
 *   B "Part-time" (free text -> Other), Male, NO date of birth, since 2026-07-15, Dept One
 *   C role INTERN, NO gender, born 2004-03-10, since 2026-09-01, Dept Two
 *   D Full-time on PROBATION, Female, born 1990-01-01, since 2026-11-01, Dept Two
 *   E Full-time, Male, born 1985-05-05, 2020-01-10 to 2026-08-31 (left), Dept One
 *   F Full-time, Male, born 1988-12-25, since 2019-12-15, resigned 2026-11-20, last day 2026-12-20, Dept One
 *   G no dates at all (data gap)
 *   H scheduled to join 2026-12-15, Dept Two
 *   I sign-in off with an open period (cannot tell if still here: not counted)
 *   J Full-time, Female, born 1980-06-06, since 2018-04-01, Dept Three
 */
import { computePeopleTab, peopleCsv, nextOccurrence, ageOn, tenureLabel, genderOf, type PersonInput, type PeopleComputeInput } from '../../src/modules/platform/hr-analytics/people/hr-people.compute';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const D1 = { id: 'd1', name: 'Dept One' };
const D2 = { id: 'd2', name: 'Dept Two' };
const D3 = { id: 'd3', name: 'Dept Three' };

function person(id: string, over: Partial<PersonInput> & { start?: string; end?: string | null; probation?: string | null }): PersonInput {
  const { start, end = null, probation = null, ...rest } = over;
  return {
    id,
    name: `Person ${id}`,
    isActive: true,
    role: 'EMPLOYEE',
    employmentType: 'Full-time',
    gender: null,
    dateOfBirth: null,
    joiningDate: start ? d(start) : null,
    lastWorkingDate: null,
    employmentState: 'ACTIVE',
    scheduledActivationOn: null,
    department: D1,
    employmentPeriods: start ? [{ startDate: d(start), endDate: end ? d(end) : null, probationStatus: probation }] : [],
    ...rest,
  };
}

const PEOPLE: PersonInput[] = [
  person('A', { gender: 'Female', dateOfBirth: d('1995-12-20'), start: '2022-06-01' }),
  person('B', { employmentType: 'Part-time', gender: 'Male', start: '2026-07-15' }),
  person('C', { role: 'INTERN', employmentType: 'Intern', dateOfBirth: d('2004-03-10'), start: '2026-09-01', department: D2 }),
  person('D', { gender: 'Female', dateOfBirth: d('1990-01-01'), start: '2026-11-01', probation: 'PROBATION', department: D2 }),
  person('E', { gender: 'Male', dateOfBirth: d('1985-05-05'), start: '2020-01-10', end: '2026-08-31' }),
  person('F', { gender: 'Male', dateOfBirth: d('1988-12-25'), start: '2019-12-15' }),
  person('G', {}),
  person('H', { isActive: false, employmentState: 'SCHEDULED_TO_JOIN', scheduledActivationOn: d('2026-12-15'), department: D2 }),
  person('I', { isActive: false, start: '2021-01-01' }),
  person('J', { gender: 'Female', dateOfBirth: d('1980-06-06'), start: '2018-04-01', department: D3 }),
];
const EXITS = [{ userId: 'F', resignedOn: d('2026-11-20'), lastWorkingDay: d('2026-12-20') }];

const input = (over: Partial<PeopleComputeInput> = {}): PeopleComputeInput => ({
  scope: 'COMPANY',
  canExportCsv: true,
  today: '2026-12-04',
  fyStartMonth: 4,
  fromMonth: '2026-04',
  toMonth: '2026-12',
  departmentId: null,
  type: null,
  search: null,
  people: PEOPLE,
  exits: EXITS,
  generatedAt: '2026-12-04T06:00:00.000Z',
  ...over,
});

describe('People: KPIs on the hand-counted set', () => {
  const data = computePeopleTab(input());
  const k = data.kpis;

  it('headcount on the last day counted: A B C D F J (E left, G no dates, H not yet, I unknown)', () => {
    expect(data.range).toMatchObject({ from: '2026-04-01', to: '2026-12-31', until: '2026-12-04', fyStartMonth: 4 });
    expect(k.headcount).toBe(6);
  });

  it('employment mix adds up to headcount; free text goes to Other; notice taken out of full time', () => {
    expect(k.employmentMix).toEqual({ FULL_TIME: 2, PROBATION: 1, INTERN: 1, SERVING_NOTICE: 1, OTHER: 1 });
    expect(Object.values(k.employmentMix).reduce((a, b) => a + b, 0)).toBe(k.headcount);
  });

  it('gender groups under 5 are hidden; Not recorded is always shown, so the card adds up to headcount', () => {
    expect(k.genderMix.women).toEqual({ count: null, share: null, hidden: true });
    expect(k.genderMix.notRecorded.hidden).toBe(false);
    expect(k.genderMix.notRecorded.count).toBeGreaterThan(0);
    expect(k.genderMix.nonBinary).toEqual({ count: 0, share: 0, hidden: false });
  });

  it('joined, left and net change in the range', () => {
    expect(k.netChange).toEqual({ joined: 3, left: 1, net: 2 });
    expect(k.attrition.leavers).toBe(1);
    // Average headcount over the 12 months is under 5 here, so the rate is withheld (tested on a larger group below).
    expect(k.attrition.averageHeadcount).toBeLessThan(5);
    expect(k.attrition).toMatchObject({ rate: null, flagged: false });
  });

  it('attrition has one definition: the 12 months to the last day counted, and says which months', () => {
    expect(k.attrition.rate).toBe(k.attrition.last12Months);
    expect(k.attrition.fromMonth).toBe('2026-01');
    expect(k.attrition.toMonth).toBe('2026-12');
  });

  it('new joiners: under 6 months of tenure (B C D)', () => {
    expect(k.newJoiners.count).toBe(3);
    expect(k.newJoiners.share).toBe(0.5);
  });

  it('age from date of birth, people without one counted as Not recorded', () => {
    expect(k.age.notRecorded).toBe(1);
    expect(k.age.averageYears).toBe(34.2);
    expect(k.age.largestGroup).toEqual({ key: '35to44', label: '35–44', count: 2 });
    expect(k.age.known).toBe(5);
    expect(k.age.known + k.age.notRecorded).toBe(k.headcount);
  });

  it('average age and the largest group are not shown when fewer than 5 ages are known', () => {
    const fewDob = computePeopleTab(input({ people: PEOPLE.map((p, i) => (i < 3 ? p : { ...p, dateOfBirth: null })) })).kpis;
    expect(fewDob.age.known).toBeLessThan(5);
    expect(fewDob.age.averageYears).toBeNull();
    expect(fewDob.age.largestGroup).toBeNull();
  });

  it('tenure: average, median and longest of current employees', () => {
    expect(k.tenure.longestYears).toBe(8.7);
    expect(k.tenure.medianYears).toBe(2.4);
  });

  it('records the data gaps and the placeholders to confirm', () => {
    expect(data.dataGaps.map((g) => g.key)).toEqual(['probationEnd', 'exitReason', 'departmentHistory', 'noDates']);
    expect(data.dataGaps.find((g) => g.key === 'noDates')!.count).toBe(1);
    expect(data.assumptions.attritionFlagLevel).toEqual({ value: 0.15, toConfirm: true });
  });
});

describe('People: earliest month for "All time"', () => {
  it('is the first month anyone in view was employed (J since 2018-04)', () => {
    expect(computePeopleTab(input()).range.earliestMonth).toBe('2018-04');
  });

  it('goes back at most ten years (119 months before this month)', () => {
    const old = person('K', { start: '2005-02-01', department: D3 });
    expect(computePeopleTab(input({ people: [...PEOPLE, old] })).range.earliestMonth).toBe('2017-01');
  });

  it('is null when no one has employment dates', () => {
    expect(computePeopleTab(input({ people: [person('G', {})], exits: [] })).range.earliestMonth).toBeNull();
  });
});

describe('People: filters', () => {
  it('department narrows every count', () => {
    const data = computePeopleTab(input({ departmentId: 'd2' }));
    expect(data.kpis.headcount).toBe(2);
    expect(data.kpis.netChange).toEqual({ joined: 2, left: 0, net: 2 });
    expect(data.filters.departments.map((x) => x.id)).toEqual(['d1', 'd3', 'd2']);
  });

  it('type: full time on the last day counted; leavers keep their last type without notice', () => {
    const data = computePeopleTab(input({ type: 'FULL_TIME' }));
    expect(data.kpis.headcount).toBe(2);
    expect(data.kpis.netChange.left).toBe(1);
    expect(computePeopleTab(input({ type: 'SERVING_NOTICE' })).kpis.headcount).toBe(1);
    expect(computePeopleTab(input({ type: 'OTHER' })).kpis.headcount).toBe(1);
  });

  it('search narrows the lists only', () => {
    const data = computePeopleTab(input({ search: 'person f' }));
    expect(data.kpis.headcount).toBe(6);
    expect(data.list.moving.rows.map((r) => r.id)).toEqual(['F']);
    expect(data.list.everyone.rows.map((r) => r.id)).toEqual(['F']);
  });
});

describe('People: upcoming, make-up, movement and lists', () => {
  const data = computePeopleTab(input());

  it('upcoming: the next 30 days; birthdays show day and month only', () => {
    expect(data.upcoming).toMatchObject({ from: '2026-12-04', to: '2027-01-03' });
    expect(data.upcoming.counts).toEqual({ lastWorkingDay: 1, joining: 1, probationEnd: 0, contractEnd: 0, birthday: 3, anniversary: 1 });
    const birthday = data.upcoming.events.find((e) => e.kind === 'birthday' && e.personId === 'A')!;
    expect(birthday).toMatchObject({ date: '2026-12-20', dayLabel: '20 Dec', detail: '20 Dec' });
    expect(JSON.stringify(data.upcoming.events)).not.toContain('1995');
    expect(data.upcoming.events.find((e) => e.kind === 'anniversary')).toMatchObject({ personId: 'F', detail: '7 years' });
    expect(data.upcoming.events.find((e) => e.kind === 'joining')).toMatchObject({ personId: 'H', date: '2026-12-15' });
    // D is on probation, C is an intern and B is "Other": none has an end date entered yet.
    expect(data.upcoming.notAvailable).toEqual([]);
    expect(data.upcoming.notRecorded).toEqual({ probationEnds: 1, contractEnds: 2 });
  });

  it('make-up: departments split by type; gender hidden for departments under 5', () => {
    expect(data.makeup.byDepartment.map((r) => [r.id, r.total])).toEqual([['d1', 3], ['d2', 2], ['d3', 1]]);
    expect(data.makeup.genderByDepartment.every((r) => r.hidden && r.split === null)).toBe(true);
    expect(data.makeup.ageGroups.groups.map((g) => g.count)).toEqual([1, 1, 2, 1]);
  });

  it('movement by month; months after today are empty', () => {
    expect(data.movement.granularity).toBe('month');
    const byKey = Object.fromEntries(data.movement.buckets.map((b) => [b.key, [b.joined, b.left]]));
    expect(byKey).toMatchObject({ '2026-07': [1, 0], '2026-08': [0, 1], '2026-09': [1, 0], '2026-11': [1, 0], '2026-12': [0, 0] });
    expect(data.movement.byDepartment).toEqual([
      { id: 'd1', label: 'Dept One', joined: 1, left: 1 },
      { id: 'd2', label: 'Dept Two', joined: 2, left: 0 },
    ]);
  });

  it('heat map: every month of each financial year, future months empty', () => {
    const [fy] = data.movement.heatmap.years;
    expect(fy.label).toBe('FY 2026–27');
    expect(fy.months.find((m) => m.month === '2026-08')!.left).toBe(1);
    expect(fy.months.find((m) => m.month === '2027-01')!.left).toBeNull();
    expect(fy.left).toBe(1);
  });

  it('over 15 months the chart switches to financial-year quarters', () => {
    const q = computePeopleTab(input({ fromMonth: '2025-04' })).movement;
    expect(q.granularity).toBe('quarter');
    expect(q.buckets[0]).toMatchObject({ key: '2025-Q1', label: 'Q1 2025–26' });
    expect(q.buckets.find((b) => b.key === '2026-Q2')).toMatchObject({ joined: 2, left: 1 });
  });

  it('lists: joined, left or leaving; everyone with joiners to come', () => {
    expect(data.list.moving.rows.map((r) => [r.id, r.status])).toEqual([
      ['D', 'Joined'], ['C', 'Joined'], ['B', 'Joined'], ['E', 'Left'], ['F', 'Serving notice'],
    ]);
    const f = data.list.moving.rows.find((r) => r.id === 'F')!;
    expect(f).toMatchObject({ type: 'Serving notice', lastDay: '2026-12-20', joined: '2019-12-15' });
    expect(data.list.everyone.total).toBe(7);
    expect(data.list.everyone.rows.find((r) => r.id === 'H')).toMatchObject({ status: 'Joining soon', tenure: '—' });
  });
});

describe('People: gender shown when the group is 5 or more', () => {
  it('five women visible, one man hidden', () => {
    const people = [1, 2, 3, 4, 5].map((n) => person(`W${n}`, { gender: 'Female', start: '2024-01-01' })).concat(person('M1', { gender: 'male', start: '2024-01-01' }));
    const data = computePeopleTab(input({ people, exits: [] }));
    expect(data.kpis.genderMix.women).toEqual({ count: 5, share: 5 / 6, hidden: false });
    expect(data.kpis.genderMix.men.hidden).toBe(true);
    expect(data.makeup.genderByDepartment[0]).toMatchObject({ total: 6, hidden: false, split: { women: 5, men: 1 } });
  });
});

describe('People: small helpers', () => {
  it('dates, ages, tenure words and gender words', () => {
    expect(nextOccurrence('02-29', '2026-12-04')).toBe('2027-02-28');
    expect(nextOccurrence('12-04', '2026-12-04')).toBe('2026-12-04');
    expect(ageOn('2000-12-05', '2026-12-04')).toBe(25);
    expect(tenureLabel('2026-11-06', '2026-12-04')).toBe('4 weeks');
    expect(tenureLabel('2026-06-01', '2026-12-04')).toBe('6 months');
    expect(tenureLabel('2024-01-05', '2026-12-04')).toBe('2.9 years');
    expect([genderOf('Non-binary'), genderOf('Prefer not to say'), genderOf(''), genderOf('xyz')]).toEqual(['nonBinary', 'preferNotToSay', 'notRecorded', 'notRecorded']);
  });

  it('CSV escapes quotes and neutralises formulas', () => {
    const csv = peopleCsv([{ id: '1', name: '=HYPERLINK("x")', department: 'A, B', type: 'Full time', joined: '2026-01-01', lastDay: null, status: 'Active', tenure: '1 years' }]);
    expect(csv.split('\r\n')[0]).toBe('Name,Department,Type,Joined,Last day,Status,Tenure');
    expect(csv.split('\r\n')[1]).toBe(`"'=HYPERLINK(""x"")","A, B",Full time,2026-01-01,,Active,1 years`);
  });
});

describe('People: no average, share or breakdown for fewer than 5 people', () => {
  const five = [1, 2, 3, 4, 5].map((n) => person(`P${n}`, { gender: 'Female', dateOfBirth: d('1990-01-01'), start: '2024-01-01' }));
  const two = [1, 2].map((n) => person(`Q${n}`, { gender: 'Male', dateOfBirth: d('1970-01-01'), start: '2020-01-01', department: D2 }));
  const both = computePeopleTab(input({ people: [...five, ...two], exits: [] }));

  it('department charts: a department of 5 shows, one of 2 keeps only its headcount', () => {
    expect(both.makeup.byDepartment.map((r) => [r.id, r.total, r.split === null])).toEqual([['d1', 5, false], ['d2', 2, true]]);
    const [big, small] = both.makeup.tenureAgeByDepartment.rows;
    expect(big.averageTenureYears).not.toBeNull();
    expect(big.averageAgeYears).not.toBeNull();
    expect(small).toMatchObject({ people: 2, averageTenureYears: null, averageAgeYears: null });
  });

  it('attrition: with 5 or more people on average, leavers over that average, and the flag', () => {
    const leaver = person('L', { start: '2024-01-01', end: '2026-08-31' });
    const a = computePeopleTab(input({ people: [...five, leaver], exits: [] })).kpis.attrition;
    expect(a.leavers).toBe(1);
    expect(a.rate).toBeCloseTo(1 / a.averageHeadcount, 2);
    expect(a.flagged).toBe(a.rate! > 0.15);
  });

  it('5 people of whom 4 have a date of birth: tenure shows, age does not', () => {
    const people = five.map((p, i) => (i === 0 ? { ...p, dateOfBirth: null } : p));
    const row = computePeopleTab(input({ people, exits: [] })).makeup.tenureAgeByDepartment.rows[0];
    expect(row.averageTenureYears).not.toBeNull();
    expect(row.averageAgeYears).toBeNull();
  });

  it('picking a small department does not bring the figures back on the cards', () => {
    const small = computePeopleTab(input({ people: [...five, ...two], exits: [], departmentId: 'd2' }));
    expect(small.kpis).toMatchObject({
      headcount: 2,
      employmentMix: null,
      attrition: { rate: null, last12Months: null, flagged: false },
      tenure: { averageYears: null, medianYears: null, longestYears: null },
      age: { averageYears: null, largestGroup: null },
      newJoiners: { share: null },
    });
    expect(small.makeup.ageGroups.groups).toBeNull();
    expect(small.makeup.tenureAgeByDepartment.company).toEqual({ averageTenureYears: null, averageAgeYears: null });
    expect(small.movement.heatmap.years.every((y) => y.attrition === null)).toBe(true);
  });
});
