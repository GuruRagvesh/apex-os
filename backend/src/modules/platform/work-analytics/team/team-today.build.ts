/**
 * Analytics -> Team -> Today: lines up, per person, what the owning services
 * already worked out. Pure: no database, no clock. Nothing is counted a second
 * way here. KPI numbers are copied from the owners' own KPI objects; per-person
 * cells are copied from the owners' own per-person rows; the only sums are the
 * tile filters the page applies to these rows.
 */
import type { DailyRegisterData } from '../../hr-analytics/attendance/hr-attendance.types';
import type { WorkdayKpis, WorkdayPersonRow } from '../workday/workday-analytics.types';
import type { AttentionRow, PersonRow, TicketsKpis } from '../tickets/tickets-analytics.types';
import type { DailyStatus, TeamAttentionRow, TeamPersonRow, TeamReason, TeamTodayData } from './team-today.types';

/** Tickets' own level for "N overdue" on a person (tickets-analytics.build.ts PERSON_OVERDUE_LEVEL). */
export const TEAM_OVERDUE_LEVEL = 3;

/** Attendance statuses that mean the person is in today (HR "Present": in, late, missing punch-out). */
const PRESENT: readonly DailyStatus[] = ['in', 'lt', 'mp'];
/**
 * Not in yet and no leave: a recorded no-show only. No record (day records are not
 * written while attendance mode is off) or a day still being checked is "Attendance
 * not recorded", never "Not in yet" (owner, 15 Dec: no unfair red).
 */
const NOT_IN: ReadonlyArray<DailyStatus | null> = ['ab'];

export interface TeamMember {
  id: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
}

export interface TeamTodayInput {
  date: string;
  /** People of the team today, any order. */
  members: TeamMember[];
  /** HR Management -> Attendance daily register for today, same scope; null while its switch is off. */
  register: DailyRegisterData | null;
  /** Workday: kpis and Workday by person rows (this month), same scope. */
  workday: { kpis: WorkdayKpis; rows: WorkdayPersonRow[] };
  /** Tickets: kpis, Work by person rows and the attention list, same scope. */
  tickets: { kpis: TicketsKpis; rows: PersonRow[]; attention: AttentionRow[] };
  /** Owner (assignee) of each ticket on the attention list. */
  ticketOwner: Map<string, string | null>;
  /** Next approved leave that has not ended, per person. */
  nextLeave: Map<string, { from: string; to: string }>;
}

/** attendanceOn false: attendance is not read, so no reason that depends on it. */
export function reasonsOf(row: Omit<TeamPersonRow, 'reasons'>, attendanceOn = true): TeamReason[] {
  const out: TeamReason[] = [];
  if (attendanceOn && NOT_IN.includes(row.attendance)) out.push('notInYet');
  if (attendanceOn && isNoWorkday(row)) out.push('noWorkday');
  if (row.overdue >= TEAM_OVERDUE_LEVEL) out.push('overdue');
  if (row.reviewOverTwoDays > 0) out.push('reviewOverTwoDays');
  return out;
}

/** In by attendance, and no workday started today. */
export function isNoWorkday(row: Pick<TeamPersonRow, 'attendance' | 'workdayNow'>): boolean {
  return row.attendance !== null && PRESENT.includes(row.attendance) && (row.workdayNow === null || row.workdayNow === 'NO_WORKDAY_TODAY');
}

export function buildTeamToday(input: TeamTodayInput): TeamTodayData {
  const { register, workday, tickets } = input;
  const regRow = new Map((register?.rows ?? []).map((r) => [r.personId, r]));
  const wdRow = new Map(workday.rows.map((r) => [r.userId, r]));
  const tkRow = new Map(tickets.rows.map((r) => [r.userId, r]));
  const byName = new Map(input.members.map((m) => [m.id, m]));

  // Reviews over two days, per owner of the work.
  const reviews = tickets.attention.filter((a) => a.kind === 'review' && a.ticket);
  const reviewOwner = (a: AttentionRow) => input.ticketOwner.get(a.ticket!.id) ?? null;
  const reviewCount = new Map<string, number>();
  for (const a of reviews) {
    const owner = reviewOwner(a);
    if (owner) reviewCount.set(owner, (reviewCount.get(owner) ?? 0) + 1);
  }

  const rows: TeamPersonRow[] = input.members
    .map((m) => {
      const reg = regRow.get(m.id);
      const tk = tkRow.get(m.id);
      const base = {
        userId: m.id,
        name: m.name,
        department: m.department,
        isTeamLead: m.isTeamLead,
        attendance: reg?.status ?? null,
        firstIn: reg?.firstIn ?? null,
        workdayNow: wdRow.get(m.id)?.now ?? null,
        open: tk?.openNow ?? 0,
        overdue: tk?.overdue ?? 0,
        waitingForReview: tk?.waitingForReview ?? 0,
        reviewOverTwoDays: reviewCount.get(m.id) ?? 0,
        nextLeave: input.nextLeave.get(m.id) ?? null,
      };
      return { ...base, reasons: reasonsOf(base, register !== null) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const attention: TeamAttentionRow[] = tickets.attention
    .filter((a) => (a.kind === 'overdue' || a.kind === 'review') && a.ticket)
    .map((a) => {
      const ownerId = input.ticketOwner.get(a.ticket!.id) ?? null;
      const review = a.kind === 'review';
      return {
        kind: review ? ('review' as const) : ('overdue' as const),
        ticketId: a.ticket!.id,
        number: a.ticket!.number,
        title: a.ticket!.title,
        person: review ? (a.doneBy ?? null) : a.person,
        isTeamLead: ownerId ? byName.get(ownerId)?.isTeamLead === true : false,
        days: (review ? a.waitingDays : a.daysLate) ?? 0,
        reviewer: review ? a.person : null,
      };
    })
    .sort((a, b) => b.days - a.days || a.number.localeCompare(b.number));

  const tile = (key: string) => register?.tiles.find((t) => t.key === key)?.count ?? 0;
  const recorded = register?.processed === true;
  const onLeaveNames = (register?.rows ?? [])
    .filter((r) => r.status === 'lv')
    .map((r) => r.name)
    .sort((a, b) => a.localeCompare(b));
  const departments = new Set(input.members.map((m) => m.department).filter((d): d is string => !!d));
  const wk = workday.kpis.activeNow;
  const tw = tickets.kpis.waitingForReview;

  return {
    view: 'today',
    date: input.date,
    attendanceOn: register !== null,
    kpis: {
      members: { total: input.members.length, departments: departments.size, department: departments.size === 1 ? [...departments][0] : null },
      inToday: recorded ? { present: tile('in'), late: tile('lt'), expected: tile('all') - tile('lv') } : null,
      onLeave: recorded ? { total: tile('lv'), names: onLeaveNames.slice(0, 2) } : null,
      activeWorkdays: { total: wk.total, working: wk.working, inMeeting: wk.inMeeting, onBreakOrCall: wk.onBreakOrCall, idle: wk.idle },
      overdue: { total: tickets.kpis.overdueNow.total, people: tickets.kpis.overdueNow.people },
      reviewOverTwoDays: { total: tw.overTwoDays, oldestDays: tw.overTwoDays > 0 ? tw.oldestDays : null },
      myTicketDecisions: null,
      myOtherApprovals: null,
    },
    rows,
    attention,
  };
}
