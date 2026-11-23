import { EMPTY_GROUP_LABEL, NO_DEPARTMENT_FILTER, percentOf } from '../insights-shared.definitions';
import { addDays, businessDateOf } from '../insights-period';
import {
  PEOPLE_NOT_AVAILABLE,
  PROBATION,
  countsOn,
  isServingNotice,
  isSignInOffNoEnd,
  joinedBetween,
  leftBetween,
  peopleFlags,
  type Span,
} from './people.definitions';
import type { PeopleDashboardData, PeopleDashboardPeriodKind, PeopleGroupRef } from './people-insights.types';

/**
 * Dashboard 06 in the Night Blue layout: six KPIs and six charts. Pure: the
 * service loads the rows, this file only counts them, with the rules in
 * people.definitions.ts.
 */

export interface DashboardPerson {
  id: string;
  isActive: boolean;
  /** Employment spans (spansOf); people with no dates are not passed in. */
  spans: Span[];
  department: { id: string; name: string } | null;
  employmentType: string | null;
  employmentPeriods: Array<{ startDate: Date; endDate: Date | null; probationStatus: string | null }>;
}

export interface PeopleDashboardInput {
  kind: PeopleDashboardPeriodKind;
  key: string;
  from: string;
  to: string;
  /** The last day counted (until <= to, until <= today). */
  until: string;
  today: string;
  /** The financial year holding `until`, one entry per month. */
  year: { label: string; from: string; to: string; months: Array<{ month: string; from: string; to: string }> };
  people: DashboardPerson[];
  /** People in scope with no dates at all (left out of every count). */
  leftOutNoDates: number;
  /** Open exit cases in scope; read only when the period reaches today. */
  exits: Array<{ userId: string; state: string; lastWorkingDay: Date }>;
}

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });

/** A to Z, with the empty group last. */
function sortGroups<T extends { label: string; empty: boolean }>(groups: T[]): T[] {
  return groups.sort((a, b) => Number(a.empty) - Number(b.empty) || byLabel(a, b));
}

export function departmentGroup(department: { id: string; name: string } | null): PeopleGroupRef {
  return department ? { id: department.id, label: department.name } : { id: NO_DEPARTMENT_FILTER, label: EMPTY_GROUP_LABEL.department };
}

/**
 * Last day of a span that counts as "left" up to `until`: `until` itself,
 * unless it is today (someone whose last day is today is still here, P4).
 */
export function leftUpTo(until: string, today: string): string {
  return until >= today ? addDays(today, -1) : until;
}

/** Probation status of the latest employment period covering `date` (P8), or null. */
function probationOn(person: DashboardPerson, date: string): string | null {
  const period = person.employmentPeriods
    .filter((p) => businessDateOf(p.startDate) <= date && (p.endDate === null || businessDateOf(p.endDate) >= date))
    .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())[0];
  return period?.probationStatus ?? null;
}

/**
 * Staff types (User.employmentType, free text): case and spaces ignored; the
 * label is the spelling most people have (ties A to Z); empty = "No type".
 * Keys are t0, t1 … so they are safe as chart series keys.
 */
function staffTypes(people: DashboardPerson[]) {
  const map = new Map<string, { people: number; spellings: Map<string, number> }>();
  for (const p of people) {
    const text = p.employmentType?.trim() ?? '';
    const norm = text.toLowerCase();
    const entry = map.get(norm) ?? { people: 0, spellings: new Map<string, number>() };
    entry.people += 1;
    entry.spellings.set(text, (entry.spellings.get(text) ?? 0) + 1);
    map.set(norm, entry);
  }
  const types = sortGroups(
    [...map.entries()].map(([norm, entry]) => {
      const [spelling] = [...entry.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      return { norm, label: norm ? spelling : EMPTY_GROUP_LABEL.type, people: entry.people, empty: norm === '' };
    }),
  ).map((t, i) => ({ ...t, key: `t${i}` }));
  const keyOf = new Map(types.map((t) => [t.norm, t.key]));
  return { types, keyOf: (p: DashboardPerson) => keyOf.get(p.employmentType?.trim().toLowerCase() ?? '') as string };
}

export function buildPeopleDashboard(input: PeopleDashboardInput): Omit<PeopleDashboardData, 'filters'> {
  const { until, today } = input;
  const reachesToday = until === today;
  const leftTo = leftUpTo(until, today);
  const counted = input.people.filter((p) => countsOn(p.isActive, p.spans, until));
  const signInOff = input.people.filter((p) => isSignInOffNoEnd(p.isActive, p.spans, until)).length;
  const joined = input.people.reduce((n, p) => n + joinedBetween(p.spans, input.from, until), 0);
  const left = leftTo < input.from ? 0 : input.people.reduce((n, p) => n + leftBetween(p.spans, input.from, leftTo), 0);

  // ── Today only: probation, notice, departments, staff types ────────────
  let onProbation: PeopleDashboardData['kpis']['onProbation'] = null;
  let servingNotice: number | null = null;
  let headcountByDepartment: PeopleDashboardData['charts']['headcountByDepartment'] = null;
  let staffTypeByDepartment: PeopleDashboardData['charts']['staffTypeByDepartment'] = null;
  let noDepartment: number | null = null;
  let noType: number | null = null;
  if (reachesToday) {
    let value = 0;
    let notRecorded = 0;
    for (const p of counted) {
      const status = probationOn(p, today);
      if (status === PROBATION) value += 1;
      else if (!status) notRecorded += 1;
    }
    onProbation = { value, notRecorded };
    servingNotice = new Set(input.exits.filter((e) => isServingNotice(e, today)).map((e) => e.userId)).size;

    const { types, keyOf } = staffTypes(counted);
    const groups = new Map<string, PeopleGroupRef & { empty: boolean; total: number; byType: Record<string, number> }>();
    for (const p of counted) {
      const ref = departmentGroup(p.department);
      const group = groups.get(ref.id) ?? { ...ref, empty: !p.department, total: 0, byType: Object.fromEntries(types.map((t) => [t.key, 0])) };
      group.total += 1;
      group.byType[keyOf(p)] += 1;
      groups.set(ref.id, group);
    }
    const rows = sortGroups([...groups.values()]);
    noDepartment = rows.find((r) => r.empty)?.total ?? 0;
    noType = types.find((t) => t.empty)?.people ?? 0;
    headcountByDepartment = { total: counted.length, rows: rows.map(({ id, label, total }) => ({ id, label, people: total })) };
    staffTypeByDepartment = {
      types: types.map(({ key, label, people }) => ({ key, label, people })),
      rows: rows.map(({ id, label, total, byType }) => ({ id, label, total, byType })),
    };
  }

  // ── Charts 1 and 5: per month of the year ──────────────────────────────
  const months = input.year.months.map((m) => {
    if (m.from > until) return { month: m.month, countedOn: null, people: null, joined: null, left: null };
    const countedOn = m.to < until ? m.to : until;
    const monthLeftTo = m.to < until ? m.to : leftTo;
    return {
      month: m.month,
      countedOn,
      people: input.people.filter((p) => countsOn(p.isActive, p.spans, countedOn)).length,
      joined: input.people.reduce((n, p) => n + joinedBetween(p.spans, m.from, countedOn), 0),
      left: monthLeftTo < m.from ? 0 : input.people.reduce((n, p) => n + leftBetween(p.spans, m.from, monthLeftTo), 0),
    };
  });

  return {
    period: { kind: input.kind, from: input.from, to: input.to, until, key: input.key },
    today,
    reachesToday,
    kpis: {
      headcount: { value: counted.length, leftOutNoDates: input.leftOutNoDates, leftOutSignInOff: signInOff },
      joined,
      left,
      onProbation,
      servingNotice,
      servingNoticePercent: servingNotice == null ? null : percentOf(servingNotice, counted.length),
      peopleOnThreePlusAccounts: null,
    },
    charts: {
      joinersLeaversByMonth: {
        year: { label: input.year.label, from: input.year.from, to: input.year.to },
        rows: months.map(({ month, joined: j, left: l }) => ({ month, joined: j, left: l })),
      },
      headcountByDepartment,
      staffTypeByDepartment,
      accountsVsHoursByPerson: null,
      headcountTrend: { rows: months.map(({ month, countedOn, people }) => ({ month, countedOn, people })) },
      probationEndingByDepartment: null,
    },
    notAvailable: { ...PEOPLE_NOT_AVAILABLE },
    flags: peopleFlags({
      headcount: counted.length,
      leftOut: input.leftOutNoDates + signInOff,
      joined,
      left,
      servingNotice,
      probationNotRecorded: onProbation?.notRecorded ?? null,
      noDepartment,
      noType,
      trend: months.map((m) => m.people),
    }),
  };
}
