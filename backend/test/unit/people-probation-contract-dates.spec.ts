/**
 * Owner, 9 Dec 2026: probation and contract/internship end dates are entered by
 * HR per person. No automatic 6-month default; until a date is entered it is
 * "Not recorded". Synthetic people only, no database.
 *
 * Today 2026-12-04, Upcoming = the next 30 days (to 2027-01-03).
 *   P1 on probation, ends 2026-12-10        -> probation ending (in window)
 *   P2 on probation, ends 2027-03-01        -> not in window
 *   P3 on probation, no end date            -> not recorded (probation)
 *   I1 intern, contract ends 2026-12-31     -> contract ending (in window)
 *   I2 intern, no end date                  -> not recorded (contract)
 *   C1 "Contract" type, no end date         -> not recorded (contract)
 *   F1 full-time, no dates                  -> needs neither
 *   L1 left in August, probation end 2026-12-12 on record -> not counted (not here)
 */
import { computePeopleTab, type PersonInput, type PeopleComputeInput } from '../../src/modules/platform/hr-analytics/people/hr-people.compute';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const DEPT = { id: 'd1', name: 'Dept One' };

function person(id: string, over: Partial<PersonInput> & { start: string; end?: string | null; probation?: string | null }): PersonInput {
  const { start, end = null, probation = null, ...rest } = over;
  return {
    id, name: `Person ${id}`, isActive: true, role: 'EMPLOYEE', employmentType: 'Full-time', gender: null, dateOfBirth: null,
    joiningDate: d(start), lastWorkingDate: null, employmentState: 'ACTIVE', scheduledActivationOn: null, department: DEPT,
    employmentPeriods: [{ startDate: d(start), endDate: end ? d(end) : null, probationStatus: probation }],
    probationEndsOn: null, contractEndsOn: null,
    ...rest,
  };
}

const PEOPLE: PersonInput[] = [
  person('P1', { start: '2026-06-10', probation: 'PROBATION', probationEndsOn: d('2026-12-10') }),
  person('P2', { start: '2026-09-01', probation: 'PROBATION', probationEndsOn: d('2027-03-01') }),
  person('P3', { start: '2026-10-01', probation: 'PROBATION' }),
  person('I1', { start: '2026-07-01', role: 'INTERN', employmentType: 'Intern', contractEndsOn: d('2026-12-31') }),
  person('I2', { start: '2026-08-01', role: 'INTERN', employmentType: 'Intern' }),
  person('C1', { start: '2026-05-01', employmentType: 'Contract' }),
  person('F1', { start: '2020-01-01' }),
  person('L1', { start: '2026-03-01', end: '2026-08-31', probation: 'PROBATION', probationEndsOn: d('2026-12-12') }),
];

const input = (over: Partial<PeopleComputeInput> = {}): PeopleComputeInput => ({
  scope: 'COMPANY', canExportCsv: true, today: '2026-12-04', fyStartMonth: 4, fromMonth: '2026-04', toMonth: '2026-12',
  departmentId: null, type: null, search: null, people: PEOPLE, exits: [], generatedAt: '2026-12-04T06:00:00.000Z', ...over,
});

describe('People: probation and contract end dates (entered by HR)', () => {
  const data = computePeopleTab(input());

  it('probation and contract endings in the next 30 days are Upcoming events', () => {
    const probation = data.upcoming.events.filter((e) => e.kind === 'probationEnd');
    const contract = data.upcoming.events.filter((e) => e.kind === 'contractEnd');
    expect(probation.map((e) => [e.personId, e.date])).toEqual([['P1', '2026-12-10']]);
    expect(contract.map((e) => [e.personId, e.date])).toEqual([['I1', '2026-12-31']]);
    expect(probation[0].detail).toMatch(/probation ends/i);
    expect(contract[0].detail).toMatch(/internship ends/i);
    expect(data.upcoming.counts).toMatchObject({ probationEnd: 1, contractEnd: 1 });
  });

  it('nothing is invented: no 6-month default, people with no date are counted as not recorded', () => {
    expect(data.upcoming.notRecorded).toEqual({ probationEnds: 1, contractEnds: 2 });
    expect(data.upcoming.events.some((e) => ['P3', 'I2', 'C1'].includes(e.personId))).toBe(false);
  });

  it('the chips are no longer marked unavailable', () => {
    expect(data.upcoming.notAvailable).toEqual([]);
  });

  it('someone who has left is not counted, even with a date on record', () => {
    expect(data.upcoming.events.some((e) => e.personId === 'L1')).toBe(false);
  });

  it('the data-gap note counts the people still missing a date', () => {
    const gap = data.dataGaps.find((g) => g.key === 'probationEnd')!;
    expect(gap.text).toMatch(/not recorded/i);
    expect(gap.count).toBe(3);
  });

  it('with every date entered there is no gap note', () => {
    const all = PEOPLE.map((p) => ({ ...p, probationEndsOn: p.probationEndsOn ?? d('2027-06-01'), contractEndsOn: p.contractEndsOn ?? d('2027-06-01') }));
    const full = computePeopleTab(input({ people: all }));
    expect(full.dataGaps.some((g) => g.key === 'probationEnd')).toBe(false);
    expect(full.upcoming.notRecorded).toEqual({ probationEnds: 0, contractEnds: 0 });
  });

  it('the department filter applies to the new events and counts', () => {
    const other = computePeopleTab(input({ departmentId: 'nope' }));
    expect(other.upcoming.counts).toMatchObject({ probationEnd: 0, contractEnd: 0 });
    expect(other.upcoming.notRecorded).toEqual({ probationEnds: 0, contractEnds: 0 });
  });
});
