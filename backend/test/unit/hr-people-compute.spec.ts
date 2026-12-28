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
    expect(k.attrition.rate).toBeCloseTo(1 / k.attrition.averageHeadcount, 1);
    expect(k.attrition.flagged).toBe(k.attrition.last12Months! > 0.15);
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

  it('make-up: departments split by type; gender hidden when the groups are under 5', () => {
    expect(data.makeup.byDepartment.map((r) => [r.id, r.total])).toEqual([['d1', 3], ['d2', 2], ['d3', 1]]);
    expect(data.makeup.genderByDepartment.every((r) => r.hidden && r.split === null)).toBe(true);
    expect(data.makeup.ageGroups.groups!.map((g) => g.count)).toEqual([1, 1, 2, 1]);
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
  it('company card: five women visible, one man hidden; the department split is hidden', () => {
    const people = [1, 2, 3, 4, 5].map((n) => person(`W${n}`, { gender: 'Female', start: '2024-01-01' })).concat(person('M1', { gender: 'male', start: '2024-01-01' }));
    const data = computePeopleTab(input({ people, exits: [] }));
    expect(data.kpis.genderMix.women).toEqual({ count: 5, share: 5 / 6, hidden: false });
    expect(data.kpis.genderMix.men.hidden).toBe(true);
    expect(data.makeup.genderByDepartment[0]).toMatchObject({ total: 6, hidden: true, split: null });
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

describe('People: the under-5 rule for personal facts (gender, tenure, age)', () => {
  const D4 = { id: 'd4', name: 'Dept Four' };
  /** n people in a department; every one has a date of birth. */
  const team = (dept: typeof D1, n: number, gender = 'Female', over: Partial<PersonInput> = {}) =>
    Array.from({ length: n }, (_, i) => person(`${dept.id}-${gender}-${i}`, { gender, dateOfBirth: d('1990-01-01'), start: '2024-01-01', department: dept, ...over }));
  const run = (people: PersonInput[], over: Partial<PeopleComputeInput> = {}) => computePeopleTab(input({ people, exits: [], ...over }));
  const tenure = (t: ReturnType<typeof run>) => t.makeup.tenureAgeByDepartment.rows.map((r) => [r.label, r.people, r.hidden, r.averageTenureYears !== null, r.averageAgeYears !== null]);
  const gender = (t: ReturnType<typeof run>) => t.makeup.genderByDepartment.map((r) => [r.label, r.total, r.hidden, r.split !== null]);

  it('employment type, attrition and new joiner figures are not personal facts: they show for any size', () => {
    const t = run([...team(D1, 5), ...team(D2, 2)], { departmentId: 'd2' });
    expect(t.kpis.employmentMix.FULL_TIME).toBe(2);
    expect(t.kpis.attrition.rate).toBe(0);
    expect(t.kpis.newJoiners.share).toBe(0);
    expect(t.makeup.byDepartment[0].split.FULL_TIME).toBe(2);
    // Personal facts stay hidden.
    expect(t.kpis.tenure).toEqual({ averageYears: null, medianYears: null, longestYears: null });
    expect(t.kpis.age).toMatchObject({ averageYears: null, largestGroup: null });
    expect(t.kpis.genderTooFew).toBe(true);
    expect(t.kpis.genderMix.women).toEqual({ count: null, share: null, hidden: true });
    expect(t.makeup.ageGroups.groups).toBeNull();
  });

  it('small departments that reach 5 together become one row, last', () => {
    const t = run([...team(D1, 9), ...team(D2, 3), ...team(D3, 2)]);
    expect(tenure(t)).toEqual([['Dept One', 9, false, true, true], ['Other small departments', 5, false, true, true]]);
    expect(t.makeup.tenureAgeByDepartment.rows[1].includes).toEqual(['Dept Two (3)', 'Dept Three (2)']);
    // The headcount chart still names every department.
    expect(t.makeup.byDepartment.map((r) => r.total)).toEqual([9, 3, 2]);
  });

  it('small departments that do not reach 5 take the next-smallest with them', () => {
    const t = run([...team(D1, 9), ...team(D2, 6), ...team(D3, 2)]);
    expect(tenure(t)).toEqual([['Dept One', 9, false, true, true], ['Dept Two', 6, true, false, false], ['Dept Three', 2, true, false, false]]);
  });

  it('picking the department that was hidden for that reason does not show its figures', () => {
    const people = [...team(D1, 9), ...team(D2, 6), ...team(D3, 2)];
    expect(run(people, { departmentId: 'd2' }).kpis).toMatchObject({ headcount: 6, tenure: { averageYears: null }, age: { averageYears: null } });
    expect(run(people, { departmentId: 'd1' }).kpis.tenure.averageYears).not.toBeNull();
  });

  it('the same holds for an employment type', () => {
    const people = [...team(D1, 9), ...team(D2, 6, 'Female', { employmentType: 'Contract' }), ...team(D3, 2, 'Female', { role: 'INTERN' })];
    expect(run(people, { type: 'OTHER' }).kpis.tenure.averageYears).toBeNull();
    expect(run(people, { type: 'FULL_TIME' }).kpis.tenure.averageYears).not.toBeNull();
  });

  it('ages: 1 to 4 known dates of birth in one department also hide the next-smallest age, not its tenure', () => {
    const few = team(D2, 6).map((p, i) => (i < 2 ? p : { ...p, dateOfBirth: null }));
    const t = run([...team(D1, 9), ...few, ...team(D3, 7)]);
    expect(tenure(t)).toEqual([['Dept One', 9, false, true, true], ['Dept Three', 7, false, true, false], ['Dept Two', 6, false, true, false]]);
  });

  it('gender by department: shown only when every gender group there has 5 or more', () => {
    const t = run([...team(D1, 6), ...team(D1, 5, 'Male'), ...team(D2, 8), ...team(D2, 2, 'Male'), ...team(D3, 7), ...team(D3, 3, 'Male')]);
    // Two and Three together: 15 women and 5 men, so they become one row.
    expect(gender(t)).toEqual([['Dept One', 11, false, true], ['Other departments', 20, false, true]]);
    expect(t.makeup.genderByDepartment[1].split).toMatchObject({ women: 15, men: 5 });
  });

  it('gender: when the hidden departments still hold 1 to 4 of a gender, the next-smallest is hidden too', () => {
    const t = run([...team(D1, 9), ...team(D1, 9, 'Male'), ...team(D2, 6), ...team(D2, 6, 'Male'), ...team(D3, 8), ...team(D3, 2, 'Male'), ...team(D4, 20)]);
    expect(gender(t)).toEqual([['Dept Four', 20, false, true], ['Dept One', 18, false, true], ['Dept Two', 12, true, false], ['Dept Three', 10, true, false]]);
    // The company split stays.
    expect(t.kpis.genderTooFew).toBe(false);
    expect(t.kpis.genderMix).toMatchObject({ women: { count: 43 }, men: { count: 17 } });
  });

  it('gender: a gender the company card already hides does not hide every department', () => {
    const t = run([...team(D1, 9), ...team(D2, 8), ...team(D2, 1, 'Non-binary')]);
    expect(gender(t)).toEqual([['Dept One', 9, false, true], ['Dept Two', 9, true, false]]);
  });

  it('gender: a missing gender is missing data, not a group', () => {
    const t = run([...team(D1, 6), ...team(D1, 1, '')]);
    expect(gender(t)).toEqual([['Dept One', 7, false, true]]);
  });

  it('gender: picking one department follows the department rule on the card', () => {
    const people = [...team(D1, 9), ...team(D1, 3, 'Male'), ...team(D2, 10, 'Male'), ...team(D2, 6)];
    const one = run(people, { departmentId: 'd1' }).kpis;
    expect(one.genderTooFew).toBe(true);
    expect([one.genderMix.women.count, one.genderMix.men.count]).toEqual([null, null]); // 9 of 12 would give the 3 away
  });
});
