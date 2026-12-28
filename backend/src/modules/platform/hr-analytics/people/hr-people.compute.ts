/**
 * HR Management -> People: every count on the tab, as pure functions over rows
 * the service has already read (no database here, so every rule is tested on
 * its own).
 *
 * Rules (owner decisions of 4 Dec 2026 and the Step 0 report):
 *  - Who works here on a day: the employment spans and the "sign-in off, no
 *    end date" rule shared with the Insights pages (../insights/shared and
 *    people.definitions.ts). People with no dates at all are left out and
 *    counted as a data gap, never guessed.
 *  - Employment type on a day, first match wins:
 *      Serving notice: a resignation that was not withdrawn, resigned on or
 *        before the day, last working day on or after it;
 *      Intern: role INTERN, or the free-text type contains "intern";
 *      Probation: the employment period covering the day says PROBATION;
 *      Full time: the free-text type is empty or "Full time" / "Full-time";
 *      Other: any other free-text type (Part-time, Contract, Consultant, ...).
 *  - The type filter uses each person's type on the last day counted; people
 *    who left before then keep the type of their last day, without notice.
 *  - Gender: Female, Male, Non-binary, Prefer not to say as stored; empty or
 *    anything else is "Not recorded". Groups under SMALL_GROUP_MIN are hidden.
 *  - Age from date of birth; no date of birth is "Not recorded", never dropped.
 *  - Leavers: last working days in the range; when the last day counted is
 *    today, only days before today (today's leaver still works today).
 *  - No exit reason is stored: leavers are not split by reason. Probation and
 *    contract end dates are entered by HR; without one a person is "Not recorded".
 */
import { addDays, businessDateOf } from '../../insights/insights-period';
import { countsOn, spansOf, type Span } from '../../insights/people/people.definitions';
import { isInternPerson } from '../../attendance/rules/attendance-rules';
import { probationStatusOn } from '../../insights/shared/probation';
import {
  AGE_GROUPS,
  ATTRITION_FLAG_LEVEL,
  EVERYONE_LIST_LIMIT,
  HEATMAP_MAX_YEARS,
  NEW_JOINER_MONTHS,
  QUARTERS_ABOVE_MONTHS,
  SMALL_GROUP_MIN,
  UPCOMING_DAYS,
} from './hr-people.constants';
import { enough, OTHER_SMALL_KEY, protectGroups } from './hr-small-groups';
import type {
  DepartmentRef,
  EmploymentBucket,
  GenderBucket,
  MaybeHidden,
  PeopleListRow,
  PeopleTabData,
  UpcomingEvent,
  UpcomingKind,
} from './hr-people.types';

export const NO_DEPARTMENT = 'none';
const NO_DEPARTMENT_LABEL = 'No department';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;

export const BUCKETS: EmploymentBucket[] = ['FULL_TIME', 'PROBATION', 'INTERN', 'SERVING_NOTICE', 'OTHER'];
export const BUCKET_LABEL: Record<EmploymentBucket, string> = {
  FULL_TIME: 'Full time',
  PROBATION: 'Probation',
  INTERN: 'Intern',
  SERVING_NOTICE: 'Serving notice',
  OTHER: 'Other',
};
const GENDERS: GenderBucket[] = ['women', 'men', 'nonBinary', 'preferNotToSay', 'notRecorded'];

export interface PersonInput {
  id: string;
  name: string;
  isActive: boolean;
  role: string;
  employmentType: string | null;
  gender: string | null;
  dateOfBirth: Date | null;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentState: string | null;
  scheduledActivationOn: Date | null;
  department: { id: string; name: string } | null;
  employmentPeriods: Array<{ startDate: Date; endDate: Date | null; probationStatus: string | null }>;
  /** Entered by HR per person (owner, 9 Dec 2026). Null or absent = not recorded. */
  probationEndsOn?: Date | null;
  contractEndsOn?: Date | null;
}

/** A resignation that was not withdrawn. */
export interface ExitInput {
  userId: string;
  resignedOn: Date;
  lastWorkingDay: Date;
}

export interface PeopleComputeInput {
  scope: 'COMPANY' | 'TEAM';
  canExportCsv: boolean;
  today: string;
  /** 1-12, from TVAService (FINANCIAL_YEAR_START_MONTH). */
  fyStartMonth: number;
  fromMonth: string;
  toMonth: string;
  departmentId: string | null;
  type: EmploymentBucket | null;
  search: string | null;
  /** Most rows in the Everyone list (default EVERYONE_LIST_LIMIT; the CSV asks for all). */
  everyoneLimit?: number;
  people: PersonInput[];
  exits: ExitInput[];
  generatedAt: string;
}

// ── small date helpers ('yyyy-MM-dd' and 'yyyy-MM', no timezone) ───────────

export const monthOf = (date: string) => date.slice(0, 7);
export const monthStart = (month: string) => `${month}-01`;
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const maxMonth = (a: string, b: string) => (a > b ? a : b);

export function monthsFromTo(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
const minDate = (a: string, b: string) => (a < b ? a : b);
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const years = (from: string, to: string) => days(from, to) / 365.25;
const round1 = (n: number) => Math.round(n * 10) / 10;
const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const dayLabel = (date: string) => `${date.slice(8, 10)} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** Full years of age on a day. */
export function ageOn(dob: string, date: string): number {
  let age = Number(date.slice(0, 4)) - Number(dob.slice(0, 4));
  if (date.slice(5) < dob.slice(5)) age -= 1;
  return age;
}

/** The next time a day and month comes round, from `from` (29 Feb falls on 28 Feb in other years). */
export function nextOccurrence(monthDay: string, from: string): string {
  for (const year of [Number(from.slice(0, 4)), Number(from.slice(0, 4)) + 1]) {
    let md = monthDay;
    if (md === '02-29' && !isLeap(year)) md = '02-28';
    const date = `${year}-${md}`;
    if (date >= from) return date;
  }
  return `${Number(from.slice(0, 4)) + 1}-${monthDay}`;
}
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** "3 days", "4 weeks", "5 months", "2.9 years". */
export function tenureLabel(from: string, to: string): string {
  const d = Math.max(0, days(from, to));
  if (d < 7) return `${d} ${d === 1 ? 'day' : 'days'}`;
  if (d < 56) return `${Math.floor(d / 7)} ${Math.floor(d / 7) === 1 ? 'week' : 'weeks'}`;
  const months = Math.floor(d / 30.44);
  if (months < 12) return `${months} months`;
  return `${round1(d / 365.25).toFixed(1)} years`;
}

export function genderOf(value: string | null): GenderBucket {
  const v = (value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (v === 'female' || v === 'woman' || v === 'women') return 'women';
  if (v === 'male' || v === 'man' || v === 'men') return 'men';
  if (v === 'non binary' || v === 'nonbinary') return 'nonBinary';
  if (v === 'prefer not to say') return 'preferNotToSay';
  return 'notRecorded';
}

const isFullTimeText = (t: string | null) => !t || !t.trim() || /^full[\s-]*time$/i.test(t.trim());

// ── the person model ─────────────────────────────────────────────────────────

interface Prepared {
  p: PersonInput;
  spans: Span[];
  dept: DepartmentRef;
  exits: Array<{ resignedOn: string; lastWorkingDay: string }>;
}

function departmentOf(p: PersonInput): DepartmentRef {
  return p.department ? { id: p.department.id, label: p.department.name } : { id: NO_DEPARTMENT, label: NO_DEPARTMENT_LABEL };
}

export function typeOn(person: Pick<Prepared, 'p' | 'exits'>, date: string, withNotice: boolean): EmploymentBucket {
  if (withNotice && person.exits.some((e) => e.resignedOn <= date && e.lastWorkingDay >= date)) return 'SERVING_NOTICE';
  if (isInternPerson(person.p)) return 'INTERN';
  if (probationStatusOn(person.p.employmentPeriods, date) === 'PROBATION') return 'PROBATION';
  return isFullTimeText(person.p.employmentType) ? 'FULL_TIME' : 'OTHER';
}

const works = (x: Prepared, date: string) => countsOn(x.p.isActive, x.spans, date);
const spanOn = (x: Prepared, date: string) => x.spans.find((s) => s.start <= date && (s.end === null || s.end >= date)) ?? null;

/** Leavers are counted up to this day: the day before today when the range reaches today. */
const lastLeaveDay = (until: string, today: string) => (until === today ? addDays(today, -1) : until);

function hidden(count: number, total: number): MaybeHidden {
  if (count > 0 && count < SMALL_GROUP_MIN) return { count: null, share: null, hidden: true };
  return { count, share: total > 0 ? count / total : null, hidden: false };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
const r1 = (n: number | null) => (n === null ? null : round1(n));

// ── the whole tab ────────────────────────────────────────────────────────────

export function computePeopleTab(input: PeopleComputeInput): PeopleTabData {
  const { today } = input;
  const from = monthStart(input.fromMonth);
  const to = monthEnd(input.toMonth);
  const until = minDate(to, today);
  const leaveUntil = lastLeaveDay(until, today);

  // Everyone in scope with dates; department options come from the whole scope.
  const exitsBy = new Map<string, Prepared['exits']>();
  for (const e of input.exits) {
    const list = exitsBy.get(e.userId) ?? [];
    list.push({ resignedOn: businessDateOf(e.resignedOn), lastWorkingDay: businessDateOf(e.lastWorkingDay) });
    exitsBy.set(e.userId, list);
  }
  let noDates = 0;
  const all: Prepared[] = [];
  const scheduled: PersonInput[] = [];
  for (const p of input.people) {
    if (p.employmentState === 'SCHEDULED_TO_JOIN' && p.scheduledActivationOn) scheduled.push(p);
    const spans = spansOf(p);
    if (!spans) {
      if (!(p.employmentState === 'SCHEDULED_TO_JOIN')) noDates += 1;
      continue;
    }
    all.push({ p, spans, dept: departmentOf(p), exits: exitsBy.get(p.id) ?? [] });
  }
  const departmentOptions = new Map<string, DepartmentRef>();
  for (const x of all) if (works(x, today) || x.spans.some((s) => s.start <= until && (s.end === null || s.end >= from))) departmentOptions.set(x.dept.id, x.dept);

  const inDept = (d: DepartmentRef) => !input.departmentId || d.id === input.departmentId;
  /** The type the filter compares: on the last day counted, or on the person's last day before it. */
  const filterType = (x: Prepared): EmploymentBucket => {
    if (works(x, until)) return typeOn(x, until, true);
    const ended = x.spans.filter((s) => s.end !== null && s.end < until).map((s) => s.end as string).sort().pop();
    return typeOn(x, ended ?? until, false);
  };
  const people = all.filter((x) => inDept(x.dept) && (!input.type || filterType(x) === input.type));

  const headcountOn = (date: string) => people.filter((x) => works(x, date)).length;
  const current = people.filter((x) => works(x, until));
  const headcount = current.length;

  // Employment mix and gender mix on the last day counted.
  const mix = Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<EmploymentBucket, number>;
  const genderCounts = Object.fromEntries(GENDERS.map((g) => [g, 0])) as Record<GenderBucket, number>;
  for (const x of current) {
    mix[typeOn(x, until, true)] += 1;
    genderCounts[genderOf(x.p.gender)] += 1;
  }
  // Personal facts (gender, tenure, age) follow the under-5 rule in hr-small-groups.ts.
  const genders = (ps: Prepared[]) => {
    const split = Object.fromEntries(GENDERS.map((g) => [g, 0])) as Record<GenderBucket, number>;
    for (const x of ps) split[genderOf(x.p.gender)] += 1;
    return split;
  };
  // "Not recorded" is missing data, not a gender group.
  const genderEnough = (split: Record<GenderBucket, number>, only: GenderBucket[] = GENDERS) => only.every((g) => g === 'notRecorded' || enough(split[g]));
  const dobs = (ps: Prepared[]) => ps.filter((x) => x.p.dateOfBirth).length;
  const together = (groups: Prepared[][]) => groups.flat();
  const protectSize = (groups: Prepared[][], count: (ps: Prepared[]) => number) => protectGroups(groups, count, (g) => enough(count(together(g))));
  const protectGender = (groups: Prepared[][]) => {
    // A gender the whole view already hides is not used against the departments.
    const whole = genders(together(groups));
    const visible = GENDERS.filter((g) => enough(whole[g]));
    return protectGroups(groups, (ps) => ps.length, (g) => together(g).length >= SMALL_GROUP_MIN && genderEnough(genders(together(g))), (g) => genderEnough(genders(together(g)), visible));
  };
  const groupsOf = (ps: Prepared[], key: (x: Prepared) => string) => {
    const by = new Map<string, Prepared[]>();
    for (const x of ps) by.set(key(x), [...(by.get(key(x)) ?? []), x]);
    return [...by.values()];
  };
  /** Is the picked department or type hidden when it stands next to the others? Then a filter must not show it either. */
  const hiddenByFilter = (protect: (groups: Prepared[][]) => { hidden: Prepared[][] }) => {
    const here = all.filter((x) => works(x, until));
    const hides = (pool: Prepared[], key: (x: Prepared) => string, picked: string | null) =>
      picked !== null && protect(groupsOf(pool, key)).hidden.some((ps) => key(ps[0]) === picked);
    return (
      hides(here.filter((x) => !input.type || filterType(x) === input.type), (x) => x.dept.id, input.departmentId) ||
      hides(here.filter((x) => inDept(x.dept)), filterType, input.type)
    );
  };

  // The company split hides only the genders under 5. A department, type or team shows
  // its split only when every gender in it has 5 or more.
  const wholeCompany = input.scope === 'COMPANY' && !input.departmentId && !input.type;
  const genderTooFew = headcount > 0 && !wholeCompany && (!genderEnough(genderCounts) || hiddenByFilter(protectGender));
  const genderMix = Object.fromEntries(
    GENDERS.map((g) => {
      if (g === 'notRecorded') return [g, { count: genderCounts[g], share: headcount > 0 ? genderCounts[g] / headcount : null, hidden: false }];
      return [g, genderTooFew ? { count: null, share: null, hidden: true } : hidden(genderCounts[g], headcount)];
    }),
  ) as Record<GenderBucket, MaybeHidden>;

  // Joined and left.
  const joinedIn = (x: Prepared, a: string, b: string) => x.spans.filter((s) => s.start >= a && s.start <= b);
  const leftIn = (x: Prepared, a: string, b: string) => x.spans.filter((s) => s.end !== null && s.end >= a && s.end <= b);
  const joined = people.reduce((n, x) => n + joinedIn(x, from, until).length, 0);
  const left = people.reduce((n, x) => n + leftIn(x, from, leaveUntil).length, 0);

  // Average headcount over months: (start of month + end of month) / 2, months up to the last day counted.
  const averageHeadcount = (fromM: string, toDay: string) => {
    const months = monthsFromTo(fromM, monthOf(toDay));
    const values = months.map((m) => (headcountOn(addDays(monthStart(m), -1)) + headcountOn(minDate(monthEnd(m), toDay))) / 2);
    return avg(values) ?? 0;
  };
  const last12From = addMonths(monthOf(until), -11);
  const left12 = people.reduce((n, x) => n + leftIn(x, monthStart(last12From), leaveUntil).length, 0);
  const avg12 = averageHeadcount(last12From, until);
  const last12 = avg12 > 0 ? left12 / avg12 : null;
  const small = headcount < SMALL_GROUP_MIN || hiddenByFilter((g) => protectSize(g, (ps) => ps.length));

  // Tenure, age, new joiners on the last day counted.
  const tenures: number[] = [];
  const ages: number[] = [];
  let noDob = 0;
  let newJoiners = 0;
  const newJoinerCutoff = addDays(until, -Math.round(NEW_JOINER_MONTHS * 30.44));
  for (const x of current) {
    const span = spanOn(x, until)!;
    tenures.push(years(span.start, until));
    if (span.start > newJoinerCutoff) newJoiners += 1;
    if (x.p.dateOfBirth) ages.push(ageOn(businessDateOf(x.p.dateOfBirth), until));
    else noDob += 1;
  }
  const groupCounts = AGE_GROUPS.map((g) => ({ key: g.key, label: g.label, count: ages.filter((a) => a >= g.min && a <= g.max).length }));
  const largest = groupCounts.reduce<(typeof groupCounts)[number] | null>((best, g) => (g.count > 0 && (!best || g.count > best.count) ? g : best), null);
  // With fewer than SMALL_GROUP_MIN dates of birth, an average would point at
  // the few people who have one, so it is not shown; the card says how many are known.
  const agesShown = !small && ages.length >= SMALL_GROUP_MIN && !hiddenByFilter((g) => protectSize(g, dobs));
  const averageAge = agesShown ? r1(avg(ages)) : null;
  const averageTenure = small ? null : r1(avg(tenures));

  // Departments (today's department of each person).
  const deptRows = new Map<string, { ref: DepartmentRef; people: Prepared[] }>();
  for (const x of current) {
    const row = deptRows.get(x.dept.id) ?? { ref: x.dept, people: [] };
    row.people.push(x);
    deptRows.set(x.dept.id, row);
  }
  const byLabel = (a: DepartmentRef, b: DepartmentRef) =>
    Number(a.id === NO_DEPARTMENT) - Number(b.id === NO_DEPARTMENT) || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });
  const depts = [...deptRows.values()].sort((a, b) => b.people.length - a.people.length || byLabel(a.ref, b.ref));

  const byDepartment = depts.map(({ ref, people: ps }) => {
    const split = Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<EmploymentBucket, number>;
    for (const x of ps) split[typeOn(x, until, true)] += 1;
    return { ...ref, total: ps.length, split };
  });
  /** Department rows under the under-5 rule: shown, then the merged row, then the hidden ones. */
  const deptGroups = (protect: typeof protectGender) => {
    const { shown, merged, hidden: out } = protect(depts.map((x) => x.people));
    const row = (ps: Prepared[], isHidden: boolean) => ({ ref: ps[0].dept, people: ps, hidden: isHidden, includes: undefined as string[] | undefined });
    const rows = shown.map((ps) => row(ps, false));
    if (merged.length) {
      const label = merged.every((ps) => ps.length < SMALL_GROUP_MIN) ? 'Other small departments' : 'Other departments';
      rows.push({ ref: { id: OTHER_SMALL_KEY, label }, people: together(merged), hidden: false, includes: merged.map((ps) => `${ps[0].dept.label} (${ps.length})`) });
    }
    return [...rows, ...out.map((ps) => row(ps, true))];
  };
  const genderByDepartment = deptGroups(protectGender).map((r) => ({ ...r.ref, total: r.people.length, hidden: r.hidden, split: r.hidden ? null : genders(r.people), includes: r.includes }));

  const tenureGroups = deptGroups((g) => protectSize(g, (ps) => ps.length));
  // Ages count the people with a date of birth, so a department can show tenure and not age.
  const ageHidden = protectGroups(tenureGroups, (r) => dobs(r.people), (g) => !g.some((r) => r.hidden) && g.length === 1 && enough(dobs(g[0].people)), (g) => enough(dobs(g.flatMap((r) => r.people)))).hidden;
  const tenureAgeRows = tenureGroups.map((r) => ({
    ...r.ref,
    people: r.people.length,
    hidden: r.hidden,
    averageTenureYears: r.hidden ? null : r1(avg(r.people.map((x) => years(spanOn(x, until)!.start, until)))),
    averageAgeYears: ageHidden.includes(r) ? null : r1(avg(r.people.filter((x) => x.p.dateOfBirth).map((x) => ageOn(businessDateOf(x.p.dateOfBirth!), until)))),
    includes: r.includes,
  }));

  // Movement by month or quarter over the range; months after today are empty.
  const rangeMonths = monthsFromTo(input.fromMonth, input.toMonth);
  const countMonth = (m: string) => {
    if (monthStart(m) > today) return { joined: null, left: null };
    const a = monthStart(m);
    const b = minDate(monthEnd(m), until);
    const bl = minDate(monthEnd(m), leaveUntil);
    return {
      joined: people.reduce((n, x) => n + joinedIn(x, a, b).length, 0),
      left: bl < a ? 0 : people.reduce((n, x) => n + leftIn(x, a, bl).length, 0),
    };
  };
  const granularity: 'month' | 'quarter' = rangeMonths.length > QUARTERS_ABOVE_MONTHS ? 'quarter' : 'month';
  let buckets: PeopleTabData['movement']['buckets'];
  if (granularity === 'month') {
    buckets = rangeMonths.map((m) => ({ key: m, label: monthLabel(m), ...countMonth(m) }));
  } else {
    const groups = new Map<string, { label: string; months: string[] }>();
    for (const m of rangeMonths) {
      const offset = (Number(m.slice(5, 7)) - input.fyStartMonth + 12) % 12;
      const fyStartYear = Number(m.slice(0, 4)) - (Number(m.slice(5, 7)) < input.fyStartMonth ? 1 : 0);
      const q = Math.floor(offset / 3) + 1;
      const key = `${fyStartYear}-Q${q}`;
      const g = groups.get(key) ?? { label: `Q${q} ${fyStartYear}–${String(fyStartYear + 1).slice(2)}`, months: [] };
      g.months.push(m);
      groups.set(key, g);
    }
    buckets = [...groups.entries()].map(([key, g]) => {
      const counted = g.months.map(countMonth).filter((c) => c.joined !== null);
      if (!counted.length) return { key, label: g.label, joined: null, left: null };
      return { key, label: g.label, joined: counted.reduce((n, c) => n + (c.joined ?? 0), 0), left: counted.reduce((n, c) => n + (c.left ?? 0), 0) };
    });
  }

  const moveDepts = new Map<string, DepartmentRef & { joined: number; left: number }>();
  for (const x of people) {
    const j = joinedIn(x, from, until).length;
    const l = leftIn(x, from, leaveUntil).length;
    if (!j && !l) continue;
    const row = moveDepts.get(x.dept.id) ?? { ...x.dept, joined: 0, left: 0 };
    row.joined += j;
    row.left += l;
    moveDepts.set(x.dept.id, row);
  }

  // "When people leave": left per month, every financial year from the first leaver (at most HEATMAP_MAX_YEARS).
  const fyStartOf = (date: string) => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < input.fyStartMonth ? 1 : 0);
  const currentFy = fyStartOf(today);
  const firstLeave = people.flatMap((x) => x.spans.map((s) => s.end).filter((e): e is string => e !== null && e <= leaveUntil)).sort()[0];
  const firstFy = Math.max(firstLeave ? fyStartOf(firstLeave) : currentFy, currentFy - HEATMAP_MAX_YEARS + 1);
  const heatYears: PeopleTabData['movement']['heatmap']['years'] = [];
  for (let fy = firstFy; fy <= currentFy; fy++) {
    const startMonth = `${fy}-${String(input.fyStartMonth).padStart(2, '0')}`;
    const months = monthsFromTo(startMonth, addMonths(startMonth, 11)).map((m) => {
      if (monthStart(m) > today) return { month: m, left: null };
      const bl = minDate(monthEnd(m), lastLeaveDay(today, today));
      return { month: m, left: bl < monthStart(m) ? 0 : people.reduce((n, x) => n + leftIn(x, monthStart(m), bl).length, 0) };
    });
    const leftYear = months.reduce((n, m) => n + (m.left ?? 0), 0);
    const lastCounted = months.filter((m) => m.left !== null).pop();
    const yearAvg = lastCounted ? averageHeadcount(startMonth, minDate(monthEnd(lastCounted.month), today)) : 0;
    heatYears.push({ label: `FY ${fy}–${String(fy + 1).slice(2)}`, months, left: leftYear, attrition: yearAvg > 0 ? leftYear / yearAvg : null });
  }

  // Upcoming events, always the next UPCOMING_DAYS days from today. Department and type filters apply.
  const upTo = addDays(today, UPCOMING_DAYS);
  const events: UpcomingEvent[] = [];
  const typeToday = (x: Prepared) => (works(x, today) ? typeOn(x, today, true) : filterType(x));
  const upcomingPeople = all.filter((x) => inDept(x.dept) && (!input.type || typeToday(x) === input.type));
  const seenLwd = new Set<string>();
  const notRecorded = { probationEnds: 0, contractEnds: 0 };
  for (const x of upcomingPeople) {
    const here = works(x, today);
    const base = { personId: x.p.id, name: x.p.name, department: x.dept.label };
    if (here && x.p.dateOfBirth) {
      const date = nextOccurrence(businessDateOf(x.p.dateOfBirth).slice(5), today);
      if (date <= upTo) events.push({ ...base, kind: 'birthday', date, dayLabel: dayLabel(date), detail: dayLabel(date) });
    }
    const span = here ? spanOn(x, today) : null;
    if (span) {
      const date = nextOccurrence(span.start.slice(5), today);
      const n = Number(date.slice(0, 4)) - Number(span.start.slice(0, 4));
      if (date <= upTo && n >= 1) events.push({ ...base, kind: 'anniversary', date, dayLabel: dayLabel(date), detail: `${n} ${n === 1 ? 'year' : 'years'}` });
    }
    for (const s of x.spans) {
      if (s.start > today && s.start <= upTo) events.push({ ...base, kind: 'joining', date: s.start, dayLabel: dayLabel(s.start), detail: `Starts as ${BUCKET_LABEL[typeOn(x, s.start, false)].toLowerCase()}` });
      if (s.end && s.end >= today && s.end <= upTo && !seenLwd.has(x.p.id)) {
        seenLwd.add(x.p.id);
        events.push({ ...base, kind: 'lastWorkingDay', date: s.end, dayLabel: dayLabel(s.end), detail: 'Handover due' });
      }
    }
    // Probation and contract/internship endings HR has entered. Nothing is worked out from a default length.
    if (here) {
      const bucket = typeOn(x, today, false);
      const probationEnd = x.p.probationEndsOn ? businessDateOf(x.p.probationEndsOn) : null;
      const contractEnd = x.p.contractEndsOn ? businessDateOf(x.p.contractEndsOn) : null;
      if (probationEnd && probationEnd >= today && probationEnd <= upTo) {
        events.push({ ...base, kind: 'probationEnd', date: probationEnd, dayLabel: dayLabel(probationEnd), detail: 'Probation ends' });
      }
      if (contractEnd && contractEnd >= today && contractEnd <= upTo) {
        events.push({ ...base, kind: 'contractEnd', date: contractEnd, dayLabel: dayLabel(contractEnd), detail: bucket === 'INTERN' ? 'Internship ends' : 'Contract ends' });
      }
      if (bucket === 'PROBATION' && !probationEnd) notRecorded.probationEnds++;
      if ((bucket === 'INTERN' || bucket === 'OTHER') && !contractEnd) notRecorded.contractEnds++;
    }
    for (const e of x.exits) {
      if (e.lastWorkingDay >= today && e.lastWorkingDay <= upTo && e.resignedOn <= today && !seenLwd.has(x.p.id)) {
        seenLwd.add(x.p.id);
        events.push({ ...base, kind: 'lastWorkingDay', date: e.lastWorkingDay, dayLabel: dayLabel(e.lastWorkingDay), detail: 'Handover due' });
      }
    }
  }
  const joiningIds = new Set(events.filter((e) => e.kind === 'joining').map((e) => e.personId));
  for (const p of scheduled) {
    const date = businessDateOf(p.scheduledActivationOn!);
    const dept = departmentOf(p);
    if (joiningIds.has(p.id) || date <= today || date > upTo || !inDept(dept)) continue;
    const type = typeOn({ p, exits: [] }, date, false);
    if (input.type && type !== input.type) continue;
    events.push({ kind: 'joining', date, dayLabel: dayLabel(date), personId: p.id, name: p.name, department: dept.label, detail: `Starts as ${BUCKET_LABEL[type].toLowerCase()}` });
  }
  const order: UpcomingKind[] = ['lastWorkingDay', 'joining', 'probationEnd', 'contractEnd', 'birthday', 'anniversary'];
  events.sort((a, b) => a.date.localeCompare(b.date) || order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name));
  const counts = Object.fromEntries(order.map((k) => [k, events.filter((e) => e.kind === k).length])) as Record<UpcomingKind, number>;

  // People lists.
  const search = (input.search ?? '').trim().toLowerCase();
  const matches = (name: string) => !search || name.toLowerCase().includes(search);
  const rowOf = (x: Prepared, status: PeopleListRow['status'], span: Span | null, typeDate: string): PeopleListRow => {
    const lastDay = span?.end ?? x.exits.filter((e) => e.lastWorkingDay >= until && e.resignedOn <= until).map((e) => e.lastWorkingDay)[0] ?? null;
    const tenureTo = span?.end && span.end < until ? span.end : until;
    return {
      id: x.p.id,
      name: x.p.name,
      department: x.dept.label,
      type: BUCKET_LABEL[typeOn(x, typeDate, status === 'Serving notice')],
      joined: span?.start ?? null,
      lastDay,
      status,
      tenure: span ? tenureLabel(span.start, tenureTo) : '—',
    };
  };
  const moving: PeopleListRow[] = [];
  for (const x of people) {
    if (!matches(x.p.name)) continue;
    const leftSpan = leftIn(x, from, leaveUntil).pop();
    const joinedSpan = joinedIn(x, from, until).pop();
    const onNotice = works(x, until) && typeOn(x, until, true) === 'SERVING_NOTICE';
    if (onNotice) moving.push(rowOf(x, 'Serving notice', spanOn(x, until), until));
    else if (leftSpan) moving.push(rowOf(x, 'Left', leftSpan, leftSpan.end!));
    else if (joinedSpan) moving.push(rowOf(x, x.spans.some((s) => s.start < joinedSpan.start) ? 'Rejoined' : 'Joined', joinedSpan, until));
  }
  const statusOrder: PeopleListRow['status'][] = ['Joined', 'Rejoined', 'Left', 'Serving notice'];
  moving.sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status) || (b.joined ?? '').localeCompare(a.joined ?? '') || a.name.localeCompare(b.name));

  const everyoneAll: PeopleListRow[] = current.filter((x) => matches(x.p.name)).map((x) => rowOf(x, 'Active', spanOn(x, until), until));
  for (const ev of events.filter((e) => e.kind === 'joining')) {
    if (!matches(ev.name) || everyoneAll.some((r) => r.id === ev.personId)) continue;
    everyoneAll.push({ id: ev.personId, name: ev.name, department: ev.department, type: ev.detail.replace('Starts as ', '').replace(/^./, (c) => c.toUpperCase()), joined: ev.date, lastDay: null, status: 'Joining soon', tenure: '—' });
  }
  everyoneAll.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  const dataGaps: PeopleTabData['dataGaps'] = [
    { key: 'exitReason', text: 'No reason for leaving is stored, so leavers are not split by reason.' },
    { key: 'departmentHistory', text: "Departments are each person's department today; past moves between departments are not used." },
  ];
  const missingEnds = notRecorded.probationEnds + notRecorded.contractEnds;
  if (missingEnds > 0) {
    dataGaps.unshift({ key: 'probationEnd', text: 'Probation or contract end date not recorded: HR enters it on their profile. Until then it shows "Not recorded" and is not in Upcoming events.', count: missingEnds });
  }
  if (noDates > 0) dataGaps.push({ key: 'noDates', text: 'People with no joining date or employment record are left out.', count: noDates });

  // "All time" in the date picker: the first month anyone in view was employed, at most ten years back.
  const firstStart = all.flatMap((x) => x.spans.map((sp) => sp.start)).sort()[0] ?? null;
  const earliestMonth = firstStart ? maxMonth(firstStart.slice(0, 7), addMonths(monthOf(today), -119)) : null;

  return {
    scope: input.scope,
    range: { fromMonth: input.fromMonth, toMonth: input.toMonth, from, to, until, today, fyStartMonth: input.fyStartMonth, earliestMonth },
    canExportCsv: input.canExportCsv,
    assumptions: {
      attritionFlagLevel: { value: ATTRITION_FLAG_LEVEL, toConfirm: true },
      newJoinerMonths: NEW_JOINER_MONTHS,
      smallGroupMin: SMALL_GROUP_MIN,
    },
    dataGaps,
    kpis: {
      headcount,
      employmentMix: mix,
      genderMix,
      genderTooFew,
      // One definition: the 12 months up to the end of the selected dates, the same window the flag uses.
      attrition: {
        rate: last12,
        leavers: left12,
        averageHeadcount: round1(avg12),
        fromMonth: last12From,
        toMonth: monthOf(until),
        last12Months: last12,
        flagged: last12 !== null && last12 > ATTRITION_FLAG_LEVEL,
      },
      tenure: { averageYears: averageTenure, medianYears: small ? null : r1(median(tenures)), longestYears: !small && tenures.length ? round1(Math.max(...tenures)) : null },
      age: { averageYears: averageAge, known: ages.length, notRecorded: noDob, largestGroup: agesShown ? largest : null },
      newJoiners: { count: newJoiners, share: headcount > 0 ? newJoiners / headcount : null },
      netChange: { joined, left, net: joined - left },
    },
    upcoming: {
      from: today,
      to: upTo,
      counts,
      events,
      // Both are stored now (HR enters them); kept empty so older pages still read the field.
      notAvailable: [],
      notRecorded,
    },
    makeup: {
      byDepartment,
      ageGroups: { averageYears: averageAge, notRecorded: noDob, groups: agesShown || !ages.length ? groupCounts : null },
      genderByDepartment,
      tenureAgeByDepartment: { rows: tenureAgeRows, company: { averageTenureYears: averageTenure, averageAgeYears: averageAge } },
    },
    movement: {
      granularity,
      buckets,
      byDepartment: [...moveDepts.values()].sort((a, b) => b.joined + b.left - (a.joined + a.left) || byLabel(a, b)),
      heatmap: { years: heatYears },
    },
    list: {
      moving: { total: moving.length, rows: moving },
      everyone: { total: everyoneAll.length, rows: everyoneAll.slice(0, input.everyoneLimit ?? EVERYONE_LIST_LIMIT) },
    },
    filters: {
      departments: [...departmentOptions.values()].sort(byLabel),
      types: BUCKETS.map((key) => ({ key, label: BUCKET_LABEL[key] })),
    },
    generatedAt: input.generatedAt,
  };
}

/** The rows of a People list as CSV (formula-safe). */
export function peopleCsv(rows: PeopleListRow[]): string {
  const cell = (v: string | null) => {
    let s = v ?? '';
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Name', 'Department', 'Type', 'Joined', 'Last day', 'Status', 'Tenure'];
  const lines = [head.join(','), ...rows.map((r) => [r.name, r.department, r.type, r.joined, r.lastDay, r.status, r.tenure].map(cell).join(','))];
  return `${lines.join('\r\n')}\r\n`;
}
