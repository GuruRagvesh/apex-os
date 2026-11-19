import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { InsightsScopeService, type InsightsScope } from '../insights-scope.service';
import { InsightsAvailabilityService } from '../insights-availability.service';
import { addDays, assertBusinessDate, businessDateOf, financialYearPeriod, monthPeriod } from '../insights-period';
import type { Audience, DepartmentRef, InsightsEnvelope } from '../attendance/attendance-insights.types';
import {
  AHEAD_DAYS,
  ASSET_CATEGORIES,
  HANDOVER_CATEGORIES,
  NO_PROBATION_END_NOTE,
  OPEN_EXIT_STATES,
  PROBATION,
  SCHEDULED_TRANSFER,
  finalPayState,
  isExitNotFinished,
  isServingNotice,
  joinedBetween,
  leftBetween,
  otherChecks,
  spansOf,
  stepState,
  countsOn,
  isSignInOffNoEnd,
  type Span,
} from './people.definitions';
import type { ComingRow, DepartmentCount, ExitRowView, MonthPoint, PeopleData, StaffKind } from './people-insights.types';

const PERSON_SELECT = {
  id: true,
  name: true,
  isActive: true,
  joiningDate: true,
  lastWorkingDate: true,
  employmentType: true,
  department: { select: { id: true, name: true } },
  employmentPeriods: { select: { startDate: true, endDate: true, probationStatus: true } },
} as const;

type PersonRow = {
  id: string;
  name: string;
  isActive: boolean;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentType: string | null;
  department: { id: string; name: string } | null;
  employmentPeriods: Array<{ startDate: Date; endDate: Date | null; probationStatus: string | null }>;
};

type ExitQueryRow = {
  id: string;
  userId: string;
  state: string;
  lastWorkingDay: Date;
  clearanceItems: Array<{ category: string; status: string }>;
  settlement: { state: string } | null;
  user: { name: string; department: { id: string; name: string } | null };
};

type TransferQueryRow = {
  userId: string;
  toDepartmentId: string | null;
  effectiveOn: Date | null;
  effectiveAt: Date;
  user: { name: string; department: { id: string; name: string } | null };
};

const byName = (a: { name: string | null }, b: { name: string | null }) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });

const deptRef = (d: { id: string; name: string } | null | undefined): DepartmentRef => ({ id: d?.id ?? null, name: d?.name ?? null });

/**
 * Dashboard 06 (People). Read-only: every method here only reads, straight
 * from the tables (no other service's method is called).
 *
 * Company view only (HR flag, admins): everyone who is not a system account,
 * every role, people who have left included. An admin's top-bar department
 * narrows it to that department's people today (the scope helper's
 * userFilter), so the month chart then follows today's department members
 * back through the year.
 */
@Injectable()
export class PeopleInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly scopes: InsightsScopeService,
    private readonly availability: InsightsAvailabilityService,
  ) {}

  async overview(viewer: any, date?: string): Promise<InsightsEnvelope<PeopleData>> {
    const scope = await this.scopes.resolve(viewer);
    if (scope.audience !== 'COMPANY') throw new ForbiddenException('The people overview is for HR and admins.');
    const today = this.tva.companyToday();
    const day = date ? assertBusinessDate(date) : today;
    if (day > today) throw new BadRequestException('date cannot be in the future');
    const processing = await this.availability.processing();
    const audience: Audience = { kind: 'COMPANY', departmentId: scope.departmentId, currentReportsOnly: false };
    return {
      processing,
      audience,
      generatedAt: this.tva.now().toISOString(),
      // People counts do not depend on attendance processing: data is always sent.
      data: await this.build(scope, day, today),
    };
  }

  private async build(scope: InsightsScope, date: string, today: string): Promise<PeopleData> {
    const isToday = date === today;
    const people = this.scopes.userFilter(scope);
    const month = monthPeriod(this.tva, date.slice(0, 7));
    const fyLabel = this.tva.financialYearBounds(this.tva.companyInstantAt(date, '12:00') as Date).financialYear.label;
    const year = financialYearPeriod(this.tva, fyLabel);
    const aheadTo = addDays(date, AHEAD_DAYS);

    const [rows, exitRows, transferRows]: [PersonRow[], ExitQueryRow[] | null, TransferQueryRow[] | null] = await Promise.all([
      this.prisma.user.findMany({ where: people, select: PERSON_SELECT }) as Promise<PersonRow[]>,
      isToday
        ? this.prisma.exitCase.findMany({
            where: { state: { in: [...OPEN_EXIT_STATES] }, user: people },
            select: {
              id: true,
              userId: true,
              state: true,
              lastWorkingDay: true,
              clearanceItems: { select: { category: true, status: true } },
              settlement: { select: { state: true } },
              user: { select: { name: true, department: { select: { id: true, name: true } } } },
            },
          }) as Promise<ExitQueryRow[]>
        : Promise.resolve(null),
      isToday
        ? this.prisma.departmentTransfer.findMany({
            where: { status: SCHEDULED_TRANSFER, user: people },
            select: {
              userId: true,
              toDepartmentId: true,
              effectiveOn: true,
              effectiveAt: true,
              user: { select: { name: true, department: { select: { id: true, name: true } } } },
            },
          }) as Promise<TransferQueryRow[]>
        : Promise.resolve(null),
    ]);

    // Employment spans; people with no dates are left out of everything below.
    const known: Array<{ person: PersonRow; spans: Span[] }> = [];
    let leftOutNoDates = 0;
    for (const person of rows) {
      const spans = spansOf(person);
      if (spans) known.push({ person, spans });
      else leftOutNoDates += 1;
    }
    const working = known.filter((k) => countsOn(k.person.isActive, k.spans, date));
    const signInOffNoEnd = known.filter((k) => isSignInOffNoEnd(k.person.isActive, k.spans, date)).length;
    const yesterday = addDays(date, -1);

    const months: MonthPoint[] = year.months.map((key) => {
      const m = monthPeriod(this.tva, key);
      if (m.from > date) return { month: key, countedOn: null, people: null, joined: null, left: null };
      const countedOn = m.to < date ? m.to : date;
      const leftTo = m.to < date ? m.to : yesterday;
      return {
        month: key,
        countedOn,
        people: known.filter((k) => countsOn(k.person.isActive, k.spans, countedOn)).length,
        joined: known.reduce((n, k) => n + joinedBetween(k.spans, m.from, countedOn), 0),
        left: leftTo < m.from ? 0 : known.reduce((n, k) => n + leftBetween(k.spans, m.from, leftTo), 0),
      };
    });
    const current = months.find((p) => p.month === month.month)!;

    const data: PeopleData = {
      date,
      today,
      isToday,
      month: { from: month.from, to: month.to },
      year: { label: year.label, from: year.from, to: year.to },
      numbers: {
        worksHere: working.length,
        joinedThisMonth: current.joined ?? 0,
        leftThisMonth: current.left ?? 0,
        servingNotice: null,
        onProbation: null,
        exitsNotFinished: null,
      },
      leftOutNoDates,
      leftOutSignInOff: signInOffNoEnd,
      probationNotRecorded: null,
      months,
      departments: null,
      coming: null,
      probationEnding: null,
      probationEndingNote: NO_PROBATION_END_NOTE,
      exits: null,
      staffKinds: null,
    };
    if (!isToday || !exitRows || !transferRows) return data;

    // ── Right now (today only) ───────────────────────────────────────────
    let onProbation = 0;
    let notRecorded = 0;
    for (const { person } of working) {
      // The latest period that started by today and has not ended before it.
      // None for people counted from their profile dates: not recorded.
      const period = person.employmentPeriods
        .filter((p) => businessDateOf(p.startDate) <= date && (p.endDate === null || businessDateOf(p.endDate) >= date))
        .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())[0];
      if (period?.probationStatus === PROBATION) onProbation += 1;
      else if (!period?.probationStatus) notRecorded += 1;
    }
    data.numbers.onProbation = onProbation;
    data.probationNotRecorded = notRecorded;

    data.numbers.servingNotice = new Set(exitRows.filter((e) => isServingNotice(e, date)).map((e) => e.userId)).size;
    data.numbers.exitsNotFinished = new Set(exitRows.filter((e) => isExitNotFinished(e, date)).map((e) => e.userId)).size;

    data.exits = exitRows
      .map((e): ExitRowView => ({
        exitCaseId: e.id,
        userId: e.userId,
        name: e.user.name,
        department: deptRef(e.user.department),
        lastWorkingDay: businessDateOf(e.lastWorkingDay),
        servingNotice: isServingNotice(e, date),
        handover: stepState(e.clearanceItems, HANDOVER_CATEGORIES),
        assetsReturned: stepState(e.clearanceItems, ASSET_CATEGORIES),
        otherChecks: otherChecks(e.clearanceItems),
        finalPay: finalPayState(e.settlement),
      }))
      .sort(byName);

    // Departments today.
    const deptMap = new Map<string, DepartmentCount>();
    for (const { person } of working) {
      const ref = deptRef(person.department);
      const key = ref.id ?? '';
      const entry = deptMap.get(key) ?? { ...ref, people: 0 };
      entry.people += 1;
      deptMap.set(key, entry);
    }
    data.departments = [...deptMap.values()].sort(byName);

    // Kinds of staff today (User.employmentType, free text; case and spaces ignored).
    // The label is the spelling most people have (ties: A to Z).
    const kindMap = new Map<string, { people: number; spellings: Map<string, number> }>();
    for (const { person } of working) {
      const text = person.employmentType?.trim() || '';
      const key = text.toLowerCase();
      const entry = kindMap.get(key) ?? { people: 0, spellings: new Map<string, number>() };
      entry.people += 1;
      entry.spellings.set(text, (entry.spellings.get(text) ?? 0) + 1);
      kindMap.set(key, entry);
    }
    data.staffKinds = [...kindMap.values()]
      .map((entry): StaffKind => {
        const [label] = [...entry.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        return { kind: label || null, people: entry.people };
      })
      .sort((a, b) => byName({ name: a.kind }, { name: b.kind }));

    // Joining, leaving and moving: today to 30 days ahead.
    const coming: ComingRow[] = [];
    const leaving = new Map<string, ComingRow>();
    for (const { person, spans } of known) {
      for (const s of spans) {
        if (s.start >= date && s.start <= aheadTo) {
          coming.push({ userId: person.id, name: person.name, department: deptRef(person.department), kind: 'JOINING', date: s.start, toDepartment: null });
        }
        if (s.end !== null && s.end >= date && s.end <= aheadTo) {
          leaving.set(person.id, { userId: person.id, name: person.name, department: deptRef(person.department), kind: 'LEAVING', date: s.end, toDepartment: null });
        }
      }
    }
    // An open resignation's last working day wins over the profile date.
    for (const e of exitRows) {
      const lwd = businessDateOf(e.lastWorkingDay);
      if (lwd >= date && lwd <= aheadTo) {
        leaving.set(e.userId, { userId: e.userId, name: e.user.name, department: deptRef(e.user.department), kind: 'LEAVING', date: lwd, toDepartment: null });
      }
    }
    coming.push(...leaving.values());
    const moves = transferRows
      .map((t) => ({ t, on: t.effectiveOn ? businessDateOf(t.effectiveOn) : this.tva.companyBusinessDate(t.effectiveAt) }))
      .filter(({ on }) => on >= date && on <= aheadTo);
    const targetIds = [...new Set(moves.map(({ t }) => t.toDepartmentId).filter((id): id is string => !!id))];
    const targets = targetIds.length
      ? new Map((await this.prisma.department.findMany({ where: { id: { in: targetIds } }, select: { id: true, name: true } })).map((d) => [d.id, d]))
      : new Map<string, { id: string; name: string }>();
    for (const { t, on } of moves) {
      coming.push({
        userId: t.userId,
        name: t.user.name,
        department: deptRef(t.user.department),
        kind: 'MOVING',
        date: on,
        toDepartment: { id: t.toDepartmentId ?? null, name: t.toDepartmentId ? targets.get(t.toDepartmentId)?.name ?? null : null },
      });
    }
    data.coming = {
      from: date,
      to: aheadTo,
      rows: coming.sort((a, b) => byName(a, b) || a.date.localeCompare(b.date)),
    };
    return data;
  }
}
