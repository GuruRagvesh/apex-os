/**
 * HR Management -> Attendance: every number on the tab, as pure functions over
 * rows the service has already read (no database, no clock), so every rule is
 * tested on its own.
 *
 * Rules (owner decisions of 4 Dec 2026, step 1 audit):
 *  - One day rule: classifyDay() from the insights Attendance page, the same
 *    rules the console and the monthly report use. Nothing is re-evaluated.
 *  - Analytics tiles and trend (owner decision of 7 Dec 2026): read the
 *    monthly attendance report's daily rows (addReportDay), the same rows the
 *    monthly register and the downloaded file show. Attendance % is the
 *    report's: (present + half days ÷ 2) ÷ (present + absent + half days);
 *    approved leave and unresolved days are outside the denominator. Target
 *    from ATTENDANCE_TARGET_PCT, marked "to confirm".
 *  - The daily register below still reads stored days with classifyDay().
 *  - No-show = a working day recorded absent with no approved leave
 *    (classifyDay `missed`). Approved unpaid leave is Unpaid leave.
 *  - Late = a day in with late minutes above 0 (an excused late still counts).
 *  - Short hours = a closed day in under the shift's minimum working minutes.
 *  - Missing punch-out = a working day with a punch-in and no punch-out before
 *    today, or the forgot-punch-out flag. Missing punch-in = no punch-in but a
 *    punch-out, or status MISSING_PUNCH with no punch-in.
 *  - Employment type per month: the People rule (typeOn) on the month's last
 *    counted day. Department: the person's current department.
 *  - No work from home anywhere: the system stores none.
 *  - Leave reasons are free text, so they are not grouped.
 */
import { classifyDay, type StoredDay } from '../../insights/attendance/attendance-day';
import { CLOSED_MONTH_STATUSES, OPEN_FIX_REQUEST_STATUSES } from '../../insights/attendance/attendance.definitions';
import { addDays } from '../../insights/insights-period';
import { employedFrom } from '../../../../common/utils/employed-from';
import { businessDateOf } from '../../insights/insights-period';
import { addMonths, BUCKET_LABEL, BUCKETS, genderOf, monthEnd, monthsFromTo, NO_DEPARTMENT, typeOn, type PersonInput } from '../people/hr-people.compute';
import type { DepartmentRef, EmploymentBucket, GenderBucket } from '../people/hr-people.types';
import { enough, OTHER_SMALL_KEY, protectGroups } from '../people/hr-small-groups';
import {
  ATTENDANCE_TARGET_PCT,
  DEFAULT_MINIMUM_WORKING_MINUTES,
  LATE_DAYS_FLAG,
  LEADER_COUNT,
  QUARTERS_ABOVE_MONTHS,
  SMALL_GROUP_MIN,
  WAITING_ALERT_DAYS,
} from './hr-attendance.constants';
import {
  CORRECTION_TYPES,
  type Agg,
  type AttendanceTabData,
  type CorrectionType,
  type DailyRegisterData,
  type DailyRow,
  type AttentionKey,
  type AttentionLine,
  type DailyAttention,
  type DailyStatus,
  type DayCode,
  type DecisionsSummary,
  type GroupRow,
  type LeaderList,
  type MonthlyRegisterData,
  type MonthlyRow,
  type RequestKind,
  type RequestRow,
  type RequestsData,
  type RequestState,
  type TrendBucket,
} from './hr-attendance.types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NO_DEPARTMENT_LABEL = 'No department';
const DAY_MS = 86_400_000;

export const CORRECTION_LABEL: Record<CorrectionType, string> = {
  MISSING_PUNCH: 'Missing punch',
  LOCATION_EXCEPTION: 'Wrong location',
  FACE_EXCEPTION: 'Face not matched',
  LATE_CORRECTION: 'Late',
  HALF_DAY_CORRECTION: 'Half day',
  OTHER: 'Other',
};

const GENDER_LABEL: Record<GenderBucket, string> = {
  women: 'Women',
  men: 'Men',
  nonBinary: 'Non-binary',
  preferNotToSay: 'Prefer not to say',
  notRecorded: 'Not recorded',
};

// ── inputs ───────────────────────────────────────────────────────────────────

export interface AttPerson extends PersonInput {
  employeeCode: string | null;
}

/** A stored DailyAttendance row (business date as yyyy-MM-dd). */
export interface AttDay extends StoredDay {
  userId: string;
  date: string;
  /** The shift whose times apply that day: the service sets it from the attendance profile in force on the day. */
  shiftPolicyId: string | null;
}

export interface AttShift {
  id: string;
  startTime: string;
  endTime: string;
  minimumWorkingMinutes: number | null;
}

export interface AttExit {
  userId: string;
  resignedOn: string;
  lastWorkingDay: string;
}

export interface CorrectionInput {
  id: string;
  userId: string;
  /** The day being corrected, yyyy-MM-dd. */
  date: string;
  requestType: string;
  status: string;
  reason: string;
  /** Company date the request was raised, and when it was decided (company date), or null. */
  raisedOn: string;
  raisedAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  recordedIn: string | null;
  recordedOut: string | null;
  requestedIn: string | null;
  requestedOut: string | null;
  /** An "incorrect attendance status" correction: approved for a status (Present or Half Day). */
  grantsStatus?: boolean;
}

export interface LeaveInput {
  id: string;
  userId: string;
  type: string;
  status: string;
  reason: string;
  startDate: string;
  endDate: string;
  isHalfDay: boolean;
  paidDays: number | null;
  unpaidDays: number | null;
  raisedOn: string;
  raisedAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  /** Waiting leave: who decides it now ('HR', or 'Team Lead · Name'). */
  waitingFor?: string | null;
}

export interface Filters {
  departmentId: string | null;
  type: EmploymentBucket | null;
  search: string | null;
}

// ── small helpers ────────────────────────────────────────────────────────────

const round1 = (n: number) => Math.round(n * 10) / 10;
const minDate = (a: string, b: string) => (a < b ? a : b);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const fullDate = (d: string) => `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export const monthLabelLong = (month: string) => `${MONTHS_LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

export function emptyAgg(): Agg {
  return {
    people: 0,
    expected: 0,
    eligible: 0,
    inDays: 0,
    halfDays: 0,
    noShow: 0,
    paidLeave: 0,
    unpaidLeave: 0,
    unsettledLeave: 0,
    late: 0,
    shortDays: 0,
    closedDays: 0,
    workedMinutes: 0,
    cameIn: 0,
    missingIn: 0,
    missingOut: 0,
    corrections: 0,
    toCheck: 0,
  };
}

/** Attendance %, the monthly report's: (days in + half days ÷ 2) ÷ eligible days; null with none. */
export const attendancePct = (a: Pick<Agg, 'eligible' | 'inDays' | 'halfDays'>) => (a.eligible ? ((a.inDays + a.halfDays / 2) / a.eligible) * 100 : null);

function departmentOf(p: AttPerson): DepartmentRef {
  return p.department ? { id: p.department.id, label: p.department.name } : { id: NO_DEPARTMENT, label: NO_DEPARTMENT_LABEL };
}

/** Facts the page needs from one stored day, beyond classifyDay. */
export function dayFacts(day: AttDay, today: string, minimumMinutes: number) {
  const f = classifyDay(day);
  const working = f.expected;
  const missingOut = working && (f.forgotPunchOut || (day.punchInAt != null && day.punchOutAt == null && day.date < today));
  const missingIn = working && day.punchInAt == null && (day.punchOutAt != null || day.status === 'MISSING_PUNCH');
  const short = f.workedMinutes != null && f.workedMinutes < minimumMinutes;
  return { f, missingIn, missingOut, short };
}

/** One daily row of the monthly attendance report (the Daily Attendance sheet). */
export type ReportDayRow = MonthlyReportInput['dailyRows'][number];

const REPORT_NOT_COUNTED = new Set(['Not Yet Joined', 'Post Employment', 'Future / Not Yet Applicable']);

/**
 * Approved leave on one report day, split into paid and unpaid. Unpaid leave is
 * approved unpaid leave only: the report's Leave Days on an "LWP / Unpaid
 * Leave" row (1 when the LWP came from an approved UNPAID leave, 0 when it came
 * from the unreported-absence rule, which the report counts as Absent) or on a
 * row whose Leave Type is Unpaid Leave (an approved unpaid half day).
 *
 * The report's own LWP / Unpaid Days column also counts the absence LWP and
 * unplanned half days, which is salary deduction, not leave; HR shows those as
 * No-show and Half day instead.
 */
export function leaveSplit(v: ReportDayRow['values']): { paid: number; unpaid: number } {
  const leave = num(v.leave);
  if (leave <= 0) return { paid: 0, unpaid: 0 };
  const unpaid = v.attendanceStatus === 'LWP / Unpaid Leave' || v.leaveType === 'Unpaid Leave';
  return unpaid ? { paid: 0, unpaid: leave } : { paid: leave, unpaid: 0 };
}

/**
 * Adds one report day to the totals, with the report's own rules, so the sums
 * equal the report's monthly columns:
 *  expected   = Working Days (a scheduled workday, not before joining or after
 *               leaving; future days of the current month are left out)
 *  inDays     = the report's Present column (Present, Late, Short Hours)
 *  halfDays   = Half Days, noShow = Absent Days, toCheck = Unresolved Days
 *  eligible   = present + absent + half days (Eligible Working Days)
 *  unpaidLeave = approved unpaid leave only (leaveSplit); paidLeave = other
 *               approved leave. An LWP day from the unreported-absence rule
 *               carries no leave, so it is a no-show and nothing else.
 *  late       = Late Arrival "Yes"; shortDays = 9-hour Shortfall
 *  missingIn / missingOut = the Missing Punch Details of the day
 *  cameIn     = days someone came in, settled or not: a missing punch still
 *               means the person came in (docs/insights/DECISIONS.md, A1).
 *               Unresolved attendance is a share of these days.
 */
export function addReportDay(a: Agg, v: ReportDayRow['values']) {
  const status = v.attendanceStatus;
  if (v.schedule === 'Scheduled Workday' && !REPORT_NOT_COUNTED.has(String(status))) a.expected += 1;
  a.inDays += num(v.present);
  a.halfDays += num(v.halfDay);
  a.noShow += num(v.absent);
  a.eligible += num(v.present) + num(v.absent) + num(v.halfDay);
  const split = leaveSplit(v);
  a.paidLeave += split.paid;
  a.unpaidLeave += split.unpaid;
  if (v.lateArrival === 'Yes') a.late += 1;
  if (typeof v.nineHourCompletion === 'string' && v.nineHourCompletion.startsWith('Shortfall')) a.shortDays += 1;
  if (v.punchIn && v.punchOut && typeof v.workHours === 'number') {
    a.closedDays += 1;
    a.workedMinutes += Math.round(v.workHours * 60);
  }
  const missingIn = v.missingPunch === 'Punch-in missing';
  const missingOut = v.missingPunch === 'Punch-out missing';
  if (missingIn) a.missingIn += 1;
  if (missingOut) a.missingOut += 1;
  if (v.punchIn || missingIn || missingOut || num(v.present) > 0 || num(v.halfDay) > 0) a.cameIn += 1;
  if (status === 'Needs Review / Unresolved') a.toCheck += 1;
}

const SUM_KEYS: Array<Exclude<keyof Agg, 'people'>> = [
  'expected',
  'eligible',
  'inDays',
  'halfDays',
  'noShow',
  'paidLeave',
  'unpaidLeave',
  'unsettledLeave',
  'late',
  'shortDays',
  'closedDays',
  'workedMinutes',
  'cameIn',
  'missingIn',
  'missingOut',
  'corrections',
  'toCheck',
];

/** Person-month records, the one shape every grouping sums. */
interface PersonMonth {
  userId: string;
  month: string;
  dept: DepartmentRef;
  type: EmploymentBucket;
  agg: Agg;
}

function sumRecords(records: PersonMonth[]): Agg {
  const out = emptyAgg();
  const people = new Set<string>();
  for (const r of records) {
    if (r.agg.expected > 0) people.add(r.userId);
    for (const k of SUM_KEYS) out[k] += r.agg[k];
  }
  out.people = people.size;
  return out;
}

/** The person filters (department, type on a day, name search). */
function personMatches(p: AttPerson, type: EmploymentBucket, f: Filters): boolean {
  if (f.departmentId && departmentOf(p).id !== f.departmentId) return false;
  if (f.type && type !== f.type) return false;
  if (f.search && !p.name.toLowerCase().includes(f.search.toLowerCase())) return false;
  return true;
}

function exitsByUser(exits: AttExit[]) {
  const by = new Map<string, Array<{ resignedOn: string; lastWorkingDay: string }>>();
  for (const e of exits) {
    const list = by.get(e.userId) ?? [];
    list.push({ resignedOn: e.resignedOn, lastWorkingDay: e.lastWorkingDay });
    by.set(e.userId, list);
  }
  return by;
}

function minimumFor(shifts: Map<string, AttShift>, id: string | null) {
  const s = id ? shifts.get(id) : undefined;
  return s?.minimumWorkingMinutes ?? DEFAULT_MINIMUM_WORKING_MINUTES;
}

export const shiftLabel = (s: AttShift | undefined) => (s ? `${s.startTime}–${s.endTime}` : null);

function departmentOptions(people: AttPerson[]): DepartmentRef[] {
  const map = new Map<string, DepartmentRef>();
  for (const p of people) {
    const d = departmentOf(p);
    map.set(d.id, d);
  }
  return [...map.values()].sort((a, b) => (a.id === NO_DEPARTMENT ? 1 : b.id === NO_DEPARTMENT ? -1 : a.label.localeCompare(b.label)));
}

// ── requests (shared by the KPI card and the Requests view) ─────────────────

const CORRECTION_STATE: Record<string, RequestState> = {
  PENDING: 'p',
  STALE_REVIEW_REQUIRED: 'p',
  MANAGER_APPROVED: 'p',
  APPROVED: 'a',
  HR_APPROVED: 'a',
  REJECTED: 'r',
};
const LEAVE_STATE: Record<string, RequestState> = { PENDING: 'p', APPROVED: 'a', REJECTED: 'r' };

function roleLabel(role: string): string {
  const s = role.replace(/_/g, ' ').toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

function leaveDays(l: LeaveInput): number {
  if (l.paidDays != null || l.unpaidDays != null) return (l.paidDays ?? 0) + (l.unpaidDays ?? 0);
  if (l.isHalfDay) return 0.5;
  return daysBetween(l.startDate, l.endDate) + 1;
}

function leaveRange(from: string, to: string): string {
  if (from === to) return fullDate(from);
  const [fy, fm, fd] = [from.slice(0, 4), Number(from.slice(5, 7)), Number(from.slice(8, 10))];
  const [ty, tm, td] = [to.slice(0, 4), Number(to.slice(5, 7)), Number(to.slice(8, 10))];
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTHS[tm - 1]} ${ty}`;
  if (fy === ty) return `${fd} ${MONTHS[fm - 1]}–${td} ${MONTHS[tm - 1]} ${ty}`;
  return `${fd} ${MONTHS[fm - 1]} ${fy}–${td} ${MONTHS[tm - 1]} ${ty}`;
}

export interface RequestPool {
  rows: RequestRow[];
  /** For "avg days to decide": days from raised to decided, with the decided company date. */
  decided: Array<{ decidedOn: string; days: number }>;
}

/** Every correction and leave request of the people given, as page rows. Cancelled leave is left out. */
export function requestPool(input: {
  today: string;
  people: Map<string, AttPerson>;
  corrections: CorrectionInput[];
  leaves: LeaveInput[];
  dateOf: (at: Date) => string;
}): RequestPool {
  const rows: RequestRow[] = [];
  const decided: RequestPool['decided'] = [];
  const base = (p: AttPerson) => ({
    personId: p.id,
    name: p.name,
    employeeCode: p.employeeCode,
    role: roleLabel(p.role),
    department: departmentOf(p).label,
  });
  for (const c of input.corrections) {
    const p = input.people.get(c.userId);
    const state = CORRECTION_STATE[c.status];
    if (!p || !state) continue;
    const decidedOn = c.decidedAt ? input.dateOf(c.decidedAt) : null;
    if (state !== 'p' && c.decidedAt) decided.push({ decidedOn: decidedOn as string, days: (c.decidedAt.getTime() - c.raisedAt.getTime()) / DAY_MS });
    const type = (CORRECTION_TYPES as readonly string[]).includes(c.requestType) ? (c.requestType as CorrectionType) : 'OTHER';
    rows.push({
      id: c.id,
      kind: 'cor',
      ...base(p),
      raisedOn: c.raisedOn,
      forLabel: fullDate(c.date),
      forFrom: c.date,
      forTo: c.date,
      what: CORRECTION_LABEL[type],
      reason: c.reason,
      recorded: { in: c.recordedIn, out: c.recordedOut },
      requested: { in: c.requestedIn, out: c.requestedOut },
      state,
      waitingDays: Math.max(0, daysBetween(c.raisedOn, state === 'p' || !decidedOn ? input.today : decidedOn)),
      decidedBy: state === 'p' ? null : c.decidedBy,
      decidedAt: state === 'p' || !c.decidedAt ? null : c.decidedAt.toISOString(),
      canDecide: state === 'p',
      grantsStatus: c.grantsStatus === true,
    });
  }
  for (const l of input.leaves) {
    const p = input.people.get(l.userId);
    const state = LEAVE_STATE[l.status];
    if (!p || !state) continue;
    const decidedOn = l.decidedAt ? input.dateOf(l.decidedAt) : null;
    if (state !== 'p' && l.decidedAt) decided.push({ decidedOn: decidedOn as string, days: (l.decidedAt.getTime() - l.raisedAt.getTime()) / DAY_MS });
    const days = leaveDays(l);
    const unpaid = l.type === 'UNPAID' || ((l.unpaidDays ?? 0) > 0 && (l.paidDays ?? 0) === 0);
    rows.push({
      id: l.id,
      kind: 'lv',
      ...base(p),
      raisedOn: l.raisedOn,
      forLabel: leaveRange(l.startDate, l.endDate),
      forFrom: l.startDate,
      forTo: l.endDate,
      what: `${unpaid ? 'Unpaid leave' : 'Paid leave'} · ${days} day${days === 1 ? '' : 's'}`,
      reason: l.reason,
      recorded: null,
      requested: null,
      state,
      waitingDays: Math.max(0, daysBetween(l.raisedOn, state === 'p' || !decidedOn ? input.today : decidedOn)),
      decidedBy: state === 'p' ? null : l.decidedBy,
      decidedAt: state === 'p' || !l.decidedAt ? null : l.decidedAt.toISOString(),
      canDecide: state === 'p',
      ...(state === 'p' && l.waitingFor ? { waitingFor: l.waitingFor } : {}),
    });
  }
  return { rows, decided };
}

/** Waiting, waiting over the alert, oldest, and average days to decide over requests decided in [from, until]. */
export function decisionsSummary(pool: RequestPool, from: string, until: string): DecisionsSummary {
  const waiting = pool.rows.filter((r) => r.state === 'p');
  const decided = pool.decided.filter((d) => d.decidedOn >= from && d.decidedOn <= until);
  return {
    waiting: waiting.length,
    waitingOverAlert: waiting.filter((r) => r.waitingDays > WAITING_ALERT_DAYS).length,
    oldestDays: waiting.length ? Math.max(...waiting.map((r) => r.waitingDays)) : null,
    avgDaysToDecide: decided.length ? round1(decided.reduce((s, d) => s + d.days, 0) / decided.length) : null,
    byKind: { corrections: waiting.filter((r) => r.kind === 'cor').length, leave: waiting.filter((r) => r.kind === 'lv').length },
  };
}

// ── the analytics view ───────────────────────────────────────────────────────

export interface AnalyticsInput {
  scope: 'COMPANY' | 'TEAM';
  today: string;
  fyStartMonth: number;
  fromMonth: string;
  toMonth: string;
  filters: Filters;
  people: AttPerson[];
  exits: AttExit[];
  /** Stored days, only to tell "not processed yet" from zeros. */
  days: AttDay[];
  /** The monthly report's daily rows for every month in the range, and this month (Days final this month). */
  reportDays: ReportDayRow[];
  /** Correction requests for days in the range (any status), for counts by type and per person. */
  rangeCorrections: Array<{ userId: string; date: string; requestType: string }>;
  /** Requests for the decisions card: every waiting one, plus those decided in the range. */
  corrections: CorrectionInput[];
  leaves: LeaveInput[];
  /** Month-close rows: month -> status. */
  monthClose: Map<string, string>;
  dateOf: (at: Date) => string;
  generatedAt: string;
}

function bucketLabelMonth(month: string, first: boolean, fyStartMonth: number) {
  const m = Number(month.slice(5, 7));
  return MONTHS[m - 1] + (first || m === fyStartMonth ? ` ’${month.slice(2, 4)}` : '');
}

function quarterOf(month: string, fyStartMonth: number) {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const offset = (m - fyStartMonth + 12) % 12;
  const fyEnd = fyStartMonth === 1 ? y : m >= fyStartMonth ? y + 1 : y;
  const q = Math.floor(offset / 3) + 1;
  return { key: `FY${fyEnd}-Q${q}`, label: `Q${q} FY${String(fyEnd).slice(2)}` };
}

export function computeAttendanceTab(input: AnalyticsInput): AttendanceTabData {
  const { today } = input;
  const from = `${input.fromMonth}-01`;
  const until = minDate(monthEnd(input.toMonth), today);
  const exits = exitsByUser(input.exits);
  const byId = new Map(input.people.map((p) => [p.id, p]));
  const months = monthsFromTo(input.fromMonth, until.slice(0, 7));

  // Person-month records from the stored days (people in scope only).
  const records = new Map<string, PersonMonth>();
  const recordOf = (userId: string, month: string): PersonMonth | null => {
    const p = byId.get(userId);
    if (!p) return null;
    const key = `${userId}|${month}`;
    let r = records.get(key);
    if (!r) {
      const day = minDate(monthEnd(month), today);
      r = { userId, month, dept: departmentOf(p), type: typeOn({ p, exits: exits.get(userId) ?? [] }, day, true), agg: emptyAgg() };
      records.set(key, r);
    }
    return r;
  };
  const processed = input.days.some((d) => d.date >= from && d.date <= until && byId.has(d.userId));
  for (const row of input.reportDays) {
    const month = row.businessDate.slice(0, 7);
    // The range, plus this month for Days final this month.
    if (row.businessDate < from && month !== today.slice(0, 7)) continue;
    if (row.businessDate > today) continue;
    const r = recordOf(row.userId, month);
    if (r) addReportDay(r.agg, row.values);
  }
  const correctionCounts = new Map<CorrectionType, number>(CORRECTION_TYPES.map((t) => [t, 0]));
  for (const c of input.rangeCorrections) {
    if (c.date < from || c.date > until) continue;
    const r = recordOf(c.userId, c.date.slice(0, 7));
    if (!r) continue;
    const p = byId.get(c.userId) as AttPerson;
    if (!personMatches(p, r.type, input.filters)) continue;
    r.agg.corrections += 1;
    const type = (CORRECTION_TYPES as readonly string[]).includes(c.requestType) ? (c.requestType as CorrectionType) : 'OTHER';
    correctionCounts.set(type, (correctionCounts.get(type) ?? 0) + 1);
  }

  const inRange = new Set(months);
  const all = [...records.values()].filter((r) => inRange.has(r.month) && personMatches(byId.get(r.userId) as AttPerson, r.type, input.filters));
  const total = sumRecords(all);
  const matched = processed && total.expected > 0;

  // Trend buckets: months, or quarters over QUARTERS_ABOVE_MONTHS.
  const quarters = months.length > QUARTERS_ABOVE_MONTHS;
  const closed = (m: string) => (CLOSED_MONTH_STATUSES as readonly string[]).includes(input.monthClose.get(m) ?? '');
  const bucketDefs: Array<{ key: string; label: string; months: string[] }> = [];
  months.forEach((m, i) => {
    if (!quarters) {
      bucketDefs.push({ key: m, label: bucketLabelMonth(m, i === 0, input.fyStartMonth), months: [m] });
      return;
    }
    const q = quarterOf(m, input.fyStartMonth);
    const last = bucketDefs[bucketDefs.length - 1];
    if (last && last.key === q.key) last.months.push(m);
    else bucketDefs.push({ key: q.key, label: q.label, months: [m] });
  });
  const buckets: TrendBucket[] = bucketDefs.map((b) => ({
    key: b.key,
    label: b.label,
    provisional: b.months.some((m) => !closed(m)),
    agg: sumRecords(all.filter((r) => b.months.includes(r.month))),
  }));

  // Groups.
  const group = (key: (r: PersonMonth) => string, label: (k: string) => string, order: string[], what: 'departments' | 'groups', gender = false): GroupRow[] => {
    const groups = order
      .map((k) => all.filter((r) => key(r) === k))
      .map((records) => ({ records, people: sumRecords(records).people }))
      .filter((g) => g.people > 0);
    const keyOf = (g: (typeof groups)[number]) => key(g.records[0]);
    // A person can be in two types over the months, so a union is counted, not added up.
    const union = (gs: typeof groups) => sumRecords(gs.flatMap((g) => g.records));
    // One department or type: with a gender group under 5 in it, the other counts would give it away, so no split.
    const noSplit = gender && Boolean(input.filters.departmentId || input.filters.type) && groups.some((g) => keyOf(g) !== 'notRecorded' && !enough(g.people));
    const { shown, merged, hidden } = noSplit ? { shown: [], merged: [], hidden: groups } : protectGroups(groups, (g) => g.people, (gs) => enough(union(gs).people));
    const rows: GroupRow[] = shown.map((g) => ({ key: keyOf(g), label: label(keyOf(g)), agg: sumRecords(g.records), people: g.people, hidden: false }));
    if (merged.length) {
      const agg = union(merged);
      rows.push({ key: OTHER_SMALL_KEY, label: `Other small ${what}`, agg, people: agg.people, hidden: false, includes: merged.map((g) => (gender ? label(keyOf(g)) : `${label(keyOf(g))} (${g.people})`)) });
    }
    return [...rows, ...hidden.map((g) => ({ key: keyOf(g), label: label(keyOf(g)), agg: null, people: gender ? null : g.people, hidden: true }))];
  };
  const deptLabels = new Map(all.map((r) => [r.dept.id, r.dept.label]));
  const deptOrder = departmentOptions(input.people).map((d) => d.id).filter((id) => deptLabels.has(id));
  const byDepartment = group((r) => r.dept.id, (k) => deptLabels.get(k) ?? k, deptOrder, 'departments');
  const genderKey = (r: PersonMonth) => genderOf((byId.get(r.userId) as AttPerson).gender);
  const byGender =
    input.scope === 'COMPANY'
      ? group(genderKey, (k) => GENDER_LABEL[k as GenderBucket], ['women', 'men', 'nonBinary', 'preferNotToSay', 'notRecorded'], 'groups', true)
      : null;
  const byType = group((r) => r.type, (k) => BUCKET_LABEL[k as EmploymentBucket], BUCKETS, 'groups');

  // Per person (leaders, people counts on the cards).
  const perPerson = new Map<string, Agg>();
  for (const r of all) {
    const a = perPerson.get(r.userId) ?? emptyAgg();
    for (const k of SUM_KEYS) a[k] += r.agg[k];
    perPerson.set(r.userId, a);
  }
  const lateByMonth = new Map<string, number>();
  for (const r of all) lateByMonth.set(r.userId, Math.max(lateByMonth.get(r.userId) ?? 0, r.agg.late));
  const peopleLate5 = [...lateByMonth.values()].filter((v) => v >= LATE_DAYS_FLAG).length;
  const peopleWithNoShow = [...perPerson.values()].filter((a) => a.noShow > 0).length;

  const people = [...perPerson.entries()].map(([id, a]) => ({ id, name: (byId.get(id) as AttPerson).name, a, att: attendancePct(a) }));
  const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);
  const withAtt = people.filter((x) => x.att !== null) as Array<(typeof people)[number] & { att: number }>;
  const pctRow = (x: { id: string; name: string; att: number }) => ({ personId: x.id, name: x.name, value: round1(x.att), display: `${x.att.toFixed(1)}%` });
  const countList = (key: LeaderList['key'], label: string, value: (a: Agg) => number): LeaderList => ({
    key,
    label,
    rows: people
      .map((x) => ({ x, v: value(x.a) }))
      .filter((y) => y.v > 0)
      .sort((p, q) => q.v - p.v || byName(p.x, q.x))
      .slice(0, LEADER_COUNT)
      .map(({ x, v }) => ({ personId: x.id, name: x.name, value: v, display: String(v) })),
  });
  const leaders: LeaderList[] = [
    { key: 'bestAttendance', label: 'Best attendance', rows: [...withAtt].sort((p, q) => q.att - p.att || byName(p, q)).slice(0, LEADER_COUNT).map(pctRow) },
    { key: 'lowestAttendance', label: 'Lowest attendance', rows: [...withAtt].sort((p, q) => p.att - q.att || byName(p, q)).slice(0, LEADER_COUNT).map(pctRow) },
    countList('missingOut', 'Most missing punch-outs', (a) => a.missingOut),
    countList('missingIn', 'Most missing punch-ins', (a) => a.missingIn),
    countList('corrections', 'Most correction requests', (a) => a.corrections),
    countList('leaveDays', 'Most leave days', (a) => a.paidLeave + a.unpaidLeave + a.unsettledLeave),
  ];

  // Decisions card: requests of people matching the filters (type on today).
  const matchingPeople = new Map(
    input.people.filter((p) => personMatches(p, typeOn({ p, exits: exits.get(p.id) ?? [] }, today, true), input.filters)).map((p) => [p.id, p]),
  );
  const pool = requestPool({ today, people: matchingPeople, corrections: input.corrections, leaves: input.leaves, dateOf: input.dateOf });

  // Days final this month: this month's working days that are final.
  const thisMonth = today.slice(0, 7);
  const processedThisMonth = input.days.some((d) => d.date.slice(0, 7) === thisMonth && byId.has(d.userId));
  const readyAgg = sumRecords(
    processedThisMonth
      ? [...records.values()].filter((r) => r.month === thisMonth && personMatches(byId.get(r.userId) as AttPerson, r.type, input.filters))
      : [],
  );

  const spark = buckets.slice(-6).map((b) => (b.agg.expected ? round1((b.agg.noShow / b.agg.expected) * 100) : 0));

  return {
    scope: input.scope,
    range: { fromMonth: input.fromMonth, toMonth: input.toMonth, from, until, today, fyStartMonth: input.fyStartMonth },
    processed,
    matched,
    assumptions: {
      targetPct: { value: ATTENDANCE_TARGET_PCT, toConfirm: true },
      waitingAlertDays: WAITING_ALERT_DAYS,
      lateDaysFlag: LATE_DAYS_FLAG,
      smallGroupMin: SMALL_GROUP_MIN,
    },
    kpis: {
      total,
      peopleLate5,
      peopleWithNoShow,
      noShowSpark: spark,
      decisions: decisionsSummary(pool, from, until),
      ready: {
        month: thisMonth,
        monthLabel: monthLabelLong(thisMonth),
        expected: readyAgg.expected,
        toCheck: readyAgg.toCheck,
        share: readyAgg.expected ? ((readyAgg.expected - readyAgg.toCheck) / readyAgg.expected) * 100 : null,
      },
    },
    trend: { granularity: quarters ? 'quarter' : 'month', buckets },
    byDepartment,
    byGender,
    byType,
    punches: buckets.map((b) => ({ key: b.key, label: b.label, missingIn: b.agg.missingIn, missingOut: b.agg.missingOut })),
    corrections: CORRECTION_TYPES.map((t) => ({ type: t, label: CORRECTION_LABEL[t], count: correctionCounts.get(t) ?? 0 })),
    leaders,
    filters: { departments: departmentOptions(input.people), types: BUCKETS.map((b) => ({ key: b, label: BUCKET_LABEL[b] })) },
    generatedAt: input.generatedAt,
  };
}

// ── the daily register ───────────────────────────────────────────────────────

export interface DailyInput {
  scope: 'COMPANY' | 'TEAM';
  date: string;
  today: string;
  filters: Filters;
  /** People in scope who work on the day (for "no record"). */
  people: AttPerson[];
  exits: AttExit[];
  /** Only the people who work here, or only those who have left. Missing: both (the Excel file). */
  show?: 'active' | 'left';
  days: AttDay[];
  /** The stored days of the day before, for the "vs yesterday" lines. */
  previous: AttDay[];
  sessions: Array<{ userId: string; start: Date | null; end: Date | null }>;
  shifts: AttShift[];
  clock: (at: Date) => string;
  canExport: boolean;
  generatedAt: string;
  /** Correction requests waiting (Console rule: PENDING, STALE_REVIEW_REQUIRED, MANAGER_APPROVED), in scope. */
  pendingCorrections: number;
  /** People the last processing run for the day could not evaluate; null when no run has happened. */
  blockedIds: string[] | null;
}

const UNDECIDED_LABEL: Record<string, string> = {
  MISSING_PUNCH: 'Missing punch',
  PENDING_REGULARIZATION: 'Waiting for a correction decision',
  GEO_MISMATCH: 'Outside the office',
  FACE_MISSING: 'Face not matched',
};

/** One stored day as a register status and note. */
export function dailyStatus(day: AttDay, today: string): { status: DailyStatus; note: string } {
  const f = classifyDay(day);
  const noOut = day.punchInAt != null && day.punchOutAt == null && (day.date < today || f.forgotPunchOut);
  if (f.state === 'OFF') return { status: 'off', note: day.status === 'HOLIDAY' ? 'Holiday' : 'Weekly off' };
  if (f.state === 'LEAVE' || f.halfDayLeave) {
    const kind = f.unpaidLeave > 0 && f.paidLeave === 0 ? 'Unpaid leave' : f.paidLeave > 0 ? 'Paid leave' : 'Leave';
    return { status: 'lv', note: f.halfDayLeave ? `Half day · ${kind.toLowerCase()}` : kind };
  }
  if (f.state === 'NOT_IN') return { status: 'ab', note: 'Did not come, no approved leave' };
  if (noOut) return { status: 'mp', note: 'Missing punch-out' };
  if (f.state === 'IN_LATE') return { status: 'lt', note: `Late ${day.lateMinutes} min${day.status === 'LATE_EXEMPTED' ? ' · excused' : ''}` };
  if (f.state === 'IN') return { status: 'in', note: '' };
  if (f.state === 'HALF_DAY') return { status: 'in', note: 'Half day' };
  return { status: 'chk', note: `To check · ${UNDECIDED_LABEL[day.status] ?? 'not decided yet'}` };
}

const DAILY_ORDER: Record<DailyStatus, number> = { ab: 0, mp: 1, lt: 2, chk: 3, lv: 4, in: 5, off: 6 };

function tileCounts(statuses: DailyStatus[]) {
  const n = (s: DailyStatus[]) => statuses.filter((x) => s.includes(x)).length;
  return {
    all: statuses.filter((s) => s !== 'off').length,
    in: n(['in', 'lt', 'mp']),
    lt: n(['lt']),
    lv: n(['lv']),
    ab: n(['ab']),
    mp: n(['mp']),
  };
}

export function computeDailyRegister(input: DailyInput): DailyRegisterData {
  const exits = exitsByUser(input.exits);
  const everyone = input.people.filter((p) => personMatches(p, typeOn({ p, exits: exits.get(p.id) ?? [] }, input.date, true), input.filters));
  const people = everyone.filter((p) => !input.show || p.isActive === (input.show === 'active'));
  const byId = new Map(people.map((p) => [p.id, p]));
  const shifts = new Map(input.shifts.map((s) => [s.id, s]));
  const live = input.date === input.today;
  const sessionsBy = new Map<string, Array<{ start: Date; end: Date | null }>>();
  for (const s of input.sessions) {
    if (!s.start) continue;
    const list = sessionsBy.get(s.userId) ?? [];
    list.push({ start: s.start, end: s.end });
    sessionsBy.set(s.userId, list);
  }

  const rows: DailyRow[] = [];
  for (const d of input.days) {
    const p = byId.get(d.userId);
    if (!p) continue;
    const { status, note } = dailyStatus(d, input.today);
    const sess = (sessionsBy.get(d.userId) ?? []).sort((a, b) => a.start.getTime() - b.start.getTime());
    const last = sess[sess.length - 1];
    const firstIn = d.punchInAt ? input.clock(d.punchInAt) : sess[0] ? input.clock(sess[0].start) : null;
    const lastOut = d.punchOutAt ? input.clock(d.punchOutAt) : last?.end ? input.clock(last.end) : null;
    const sessionMinutes = sess.reduce((s, x) => s + (x.end ? Math.max(0, Math.round((x.end.getTime() - x.start.getTime()) / 60000)) : 0), 0);
    const worked = d.workedMinutes > 0 ? d.workedMinutes : sessionMinutes > 0 ? sessionMinutes : null;
    rows.push({
      personId: p.id,
      name: p.name,
      left: !p.isActive,
      employeeCode: p.employeeCode,
      department: departmentOf(p).label,
      shift: shiftLabel(d.shiftPolicyId ? shifts.get(d.shiftPolicyId) : undefined),
      status,
      firstIn: status === 'off' ? null : firstIn,
      lastOut: status === 'off' ? null : lastOut,
      stillIn: live && status !== 'mp' && lastOut === null && firstIn !== null && (last ? last.end === null : d.punchOutAt == null),
      sessions: sess.map((x) => ({ start: input.clock(x.start), end: x.end ? input.clock(x.end) : null })),
      workedMinutes: worked,
      note,
    });
  }
  rows.sort((a, b) => DAILY_ORDER[a.status] - DAILY_ORDER[b.status] || a.name.localeCompare(b.name));

  const now = tileCounts(rows.map((r) => r.status));
  const prevStatuses = input.previous.filter((d) => byId.has(d.userId)).map((d) => dailyStatus(d, input.today).status);
  const prev = tileCounts(prevStatuses);
  const hasPrev = prev.all > 0;
  const labels: Array<[keyof typeof now, string]> = [
    ['all', 'Expected'],
    ['in', 'Present'],
    ['lt', 'Came late'],
    ['lv', 'On leave'],
    ['ab', 'No-show'],
    ['mp', 'Missing punch-out'],
  ];
  const recorded = new Set(rows.map((r) => r.personId));
  const offCount = rows.filter((r) => r.status === 'off').length;
  const unrecorded = people.filter((p) => !recorded.has(p.id));

  return {
    scope: input.scope,
    date: input.date,
    today: input.today,
    live,
    leftCount: everyone.filter((p) => !p.isActive).length,
    processed: rows.length > 0,
    offDay: rows.length > 0 && offCount === rows.length,
    offCount,
    tiles: labels.map(([key, label]) => ({ key, label, count: now[key], vsYesterday: hasPrev && key !== 'all' && key !== 'mp' ? now[key] - prev[key] : null })),
    rows,
    notRecorded: unrecorded.length,
    attention: dailyAttention(input, byId, unrecorded),
    shifts: [...new Set(rows.map((r) => r.shift).filter((s): s is string => !!s))].sort(),
    canExport: input.canExport,
    generatedAt: input.generatedAt,
  };
}

/**
 * The Console's "Needs attention" lines (todaySummary) for the day, in HR
 * scope and filters. Same flags, same pending-correction statuses.
 */
export function dailyAttention(input: DailyInput, inScope: Map<string, AttPerson>, unrecorded: AttPerson[]): DailyAttention {
  const days = input.days.filter((d) => inScope.has(d.userId));
  const who = (keep: (d: AttDay) => boolean) => [...new Set(days.filter(keep).map((d) => d.userId))];
  const flag = (d: AttDay, ...f: string[]) => f.some((x) => (d.exceptionFlags ?? []).includes(x));
  const line = (key: AttentionKey, label: string, personIds: string[]): AttentionLine => ({ key, label, count: personIds.length, personIds, names: [] });
  const byName = [...unrecorded].sort((a, b) => a.name.localeCompare(b.name));
  const lines: AttentionLine[] = [
    { key: 'notRecorded', label: 'No record yet', count: unrecorded.length, personIds: byName.map((p) => p.id), names: byName.map((p) => p.name) },
    line('needsReview', 'Needs review', who((d) => d.evaluationState === 'NEEDS_REVIEW')),
    line('missingOut', 'Missing punch-out', who((d) => flag(d, 'MISSING_PUNCH_OUT'))),
    line('missingPunch', 'Missing punch', who((d) => flag(d, 'NO_ATTENDANCE_EVIDENCE', 'MISSING_PUNCH'))),
    line('outsideGeofence', 'Outside geofence', who((d) => flag(d, 'LOCATION_OUTSIDE_GEOFENCE'))),
    { key: 'corrections', label: 'Corrections waiting', count: input.pendingCorrections, personIds: [], names: [] },
  ];
  if (input.scope === 'COMPANY') {
    const blocked = input.blockedIds === null ? null : input.blockedIds.filter((id) => inScope.has(id)).length;
    lines.push({ key: 'setup', label: 'Setup incomplete', count: blocked, personIds: [], names: [] });
  }
  return { title: input.scope === 'COMPANY' ? 'Needs attention' : 'Your actions', lines };
}

/** A spreadsheet cell that can never be read as a formula. */
export function safeCell(value: string | number | null): string | number {
  if (value === null) return '';
  if (typeof value === 'number') return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/**
 * Whether the daily register lists a person. Active people employed on the day: always. A
 * deactivated person: only a day they have a record for, up to the last working day; when no last
 * working day was saved, only a day with a punch or worked time, so an absence stored after they
 * stopped coming is never shown as theirs.
 */
export function listedOnDay(
  p: AttPerson,
  date: string,
  day: Pick<AttDay, 'punchInAt' | 'punchOutAt' | 'workedMinutes'> | undefined,
  hasSession: boolean,
): boolean {
  const from = employedFrom(p);
  if (from && businessDateOf(from) > date) return false;
  if (p.lastWorkingDate && businessDateOf(p.lastWorkingDate) < date) return false;
  if (p.isActive) return true;
  if (!day) return false;
  return !!p.lastWorkingDate || !!day.punchInAt || !!day.punchOutAt || day.workedMinutes > 0 || hasSession;
}

const DAILY_STATUS_LABEL: Record<DailyStatus, string> = {
  in: 'In',
  lt: 'Late',
  lv: 'On leave',
  ab: 'No-show',
  mp: 'Missing punch-out',
  off: 'Weekly off',
  chk: 'To check',
};

export const DAILY_EXPORT_HEADER = ['Employee', 'Employee ID', 'Department', 'Shift', 'Status', 'First in', 'Last out', 'Sessions', 'Session times', 'Worked', 'Note'];

export const hm = (m: number) => {
  const t = Math.round(m);
  return `${Math.floor(t / 60)}h ${String(t % 60).padStart(2, '0')}m`;
};

/** The register's rows for the Excel download, every cell formula-safe. */
export function dailyExportRows(data: DailyRegisterData): Array<Array<string | number>> {
  return data.rows.map((r) =>
    [
      r.left ? `${r.name} (Left)` : r.name,
      r.employeeCode,
      r.department,
      r.shift,
      r.status === 'off' ? r.note : DAILY_STATUS_LABEL[r.status],
      r.firstIn,
      r.lastOut ?? (r.stillIn ? 'Still in' : null),
      r.sessions.length || null,
      r.sessions.map((s) => `${s.start}–${s.end ?? '…'}`).join(', ') || null,
      r.workedMinutes != null ? hm(r.workedMinutes) : null,
      r.note || null,
    ].map((v) => safeCell(v as string | number | null)),
  );
}

// ── the monthly register ─────────────────────────────────────────────────────

/**
 * The monthly register is the monthly attendance report, shown on screen.
 *
 * Owner decision of 7 Dec 2026: HR Attendance must match the monthly report.
 * So every figure and every day code below is read from the report the
 * Attendance Console downloads (assembleMonthlyAttendanceReport, built by
 * MonthlyAttendanceReportService from one snapshot). Nothing is recounted here.
 * That carries the report's rules (AT-1..AT-11) over unchanged, among them:
 *  - an absence stored on a calendar day off is Needs Review, not a no-show;
 *  - work on a weekly off or holiday counts toward Present days;
 *  - a past working day with no stored record is Needs Review and counts as a
 *    working day, and Attendance % stays blank while any day is unresolved.
 * Only the people filters, the shift label and the month-close flag are HR's own.
 */

/** The report rows the register reads (a MonthlyAttendanceReport, or its parts). */
export interface MonthlyReportInput {
  dailyRows: Array<{ userId: string; businessDate: string; values: Record<string, string | number | null> }>;
  monthlySummaryRows: Array<{ userId: string; values: Record<string, string | number | null> }>;
}

export interface MonthlyInput {
  scope: 'COMPANY' | 'TEAM';
  month: string;
  today: string;
  filters: Filters;
  people: AttPerson[];
  exits: AttExit[];
  /** Stored days, read only for the shift label and whether the month has been processed. */
  days: AttDay[];
  shifts: AttShift[];
  closeStatus: string | null;
  canDownloadReport: boolean;
  generatedAt: string;
  /** The monthly attendance report for exactly monthlyPopulation(input). */
  report: MonthlyReportInput;
}

/** Who the register lists: the people in scope who pass the filters. Ask the report for exactly these. */
/**
 * With the month's days given, a deactivated person is listed only in a month they worked in
 * (listedOnDay, as in the daily register), not in every month after it.
 */
export function monthlyPopulation(input: Pick<MonthlyInput, 'month' | 'today' | 'people' | 'exits' | 'filters'> & Partial<Pick<MonthlyInput, 'days'>>): string[] {
  const exits = exitsByUser(input.exits);
  const leavers = new Map(input.people.filter((p) => !p.isActive).map((p) => [p.id, p]));
  const worked = new Set<string>();
  for (const d of input.days ?? []) {
    const p = leavers.get(d.userId);
    if (p && d.date.slice(0, 7) === input.month && listedOnDay(p, d.date, d, false)) worked.add(p.id);
  }
  const until = minDate(monthEnd(input.month), input.today);
  return input.people
    .filter((p) => p.isActive || !input.days || worked.has(p.id))
    .filter((p) => personMatches(p, typeOn({ p, exits: exits.get(p.id) ?? [] }, until, true), input.filters))
    .map((p) => p.id);
}

/** The report's day state (Daily Attendance sheet, "Attendance Status") as a register code. */
export function dayCodeOf(attendanceStatus: unknown): DayCode {
  switch (attendanceStatus) {
    case 'Present':
    case 'Late':
    case 'Short Hours':
    case 'Holiday Worked':
      return 'P';
    case 'Half Day':
      return 'HD';
    case 'Absent':
      return 'A';
    case 'Approved Leave':
      return 'L';
    case 'LWP / Unpaid Leave':
      return 'LWP';
    case 'Weekly Off':
      return 'WO';
    case 'Holiday':
      return 'H';
    case 'Needs Review / Unresolved':
      return '?';
    default:
      // Not yet joined, after employment, future, attendance not required.
      return '';
  }
}

function mode(values: number[]): number {
  if (!values.length) return 0;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeMonthlyRegister(input: MonthlyInput): MonthlyRegisterData {
  const listed = new Set(monthlyPopulation(input));
  const byId = new Map(input.people.map((p) => [p.id, p]));
  const shifts = new Map(input.shifts.map((s) => [s.id, s]));
  const daysInMonth = Number(monthEnd(input.month).slice(8, 10));
  const dayList = Array.from({ length: daysInMonth }, (_, i) => `${input.month}-${String(i + 1).padStart(2, '0')}`);

  const shiftCounts = new Map<string, Map<string, number>>();
  for (const d of input.days) {
    if (!listed.has(d.userId) || d.date.slice(0, 7) !== input.month || !d.shiftPolicyId) continue;
    const counts = shiftCounts.get(d.userId) ?? new Map<string, number>();
    counts.set(d.shiftPolicyId, (counts.get(d.shiftPolicyId) ?? 0) + 1);
    shiftCounts.set(d.userId, counts);
  }
  const dailyByUser = new Map<string, MonthlyReportInput['dailyRows']>();
  for (const r of input.report.dailyRows) {
    const list = dailyByUser.get(r.userId) ?? [];
    list.push(r);
    dailyByUser.set(r.userId, list);
  }

  const rows: MonthlyRow[] = [];
  for (const summary of input.report.monthlySummaryRows) {
    const p = byId.get(summary.userId);
    if (!p || !listed.has(summary.userId)) continue;
    const v = summary.values;
    const daily = dailyByUser.get(summary.userId) ?? [];
    const byDate = new Map(daily.map((r) => [r.businessDate, r.values]));
    const counts = shiftCounts.get(summary.userId) ?? new Map<string, number>();
    const mainShift = [...counts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
    // The report's Leave Days include unpaid leave days; the register shows them apart.
    // Unpaid leave is approved unpaid leave only (leaveSplit), not the report's
    // LWP / Unpaid Days, which also counts absences under the 3-day rule.
    const paidLeave = round2(daily.reduce((n, r) => n + leaveSplit(r.values).paid, 0));
    const unpaidLeave = round2(daily.reduce((n, r) => n + leaveSplit(r.values).unpaid, 0));
    const pct = typeof v.attendancePercent === 'number' ? v.attendancePercent : null;
    rows.push({
      personId: summary.userId,
      name: p.name,
      employeeCode: p.employeeCode,
      left: !p.isActive,
      department: departmentOf(p).label,
      shift: shiftLabel(mainShift ? shifts.get(mainShift) : undefined),
      workingDays: num(v.workingDays),
      present: num(v.presentDays),
      halfDays: num(v.halfDays),
      paidLeave,
      unpaidLeave,
      noShow: num(v.absentDays),
      holidays: num(v.holidayDays),
      weeklyOffs: num(v.weeklyOffDays),
      lateDays: num(v.lateDays),
      shortDays: num(v.daysBelowNineHours),
      unresolved: num(v.unresolvedDays),
      // The report holds a fraction (0.9615); the register shows percent to one decimal.
      attendancePct: pct === null ? null : round1(pct * 100),
      codes: dayList.map((date) => dayCodeOf(byDate.get(date)?.attendanceStatus)),
    });
  }
  rows.sort((x, y) => x.name.localeCompare(y.name));

  const days = dayList.map((date, i) => {
    const codes = rows.map((r) => r.codes[i]).filter((c) => c !== '');
    const off = codes.length > 0 && codes.filter((c) => c === 'H' || c === 'WO').length * 2 > codes.length;
    return { day: i + 1, dow: new Date(`${date}T00:00:00Z`).getUTCDay(), off };
  });

  return {
    scope: input.scope,
    month: input.month,
    label: monthLabelLong(input.month),
    thisMonth: input.today.slice(0, 7),
    final: (CLOSED_MONTH_STATUSES as readonly string[]).includes(input.closeStatus ?? ''),
    processed: input.days.some((d) => listed.has(d.userId) && d.date.slice(0, 7) === input.month),
    meta: { workingDays: mode(rows.map((r) => r.workingDays)), holidays: mode(rows.map((r) => r.holidays)), weeklyOffs: mode(rows.map((r) => r.weeklyOffs)) },
    days,
    rows,
    canDownloadReport: input.canDownloadReport,
    generatedAt: input.generatedAt,
  };
}

// ── the requests view ────────────────────────────────────────────────────────

export interface RequestsInput {
  scope: 'COMPANY' | 'TEAM';
  today: string;
  filters: Filters;
  state: RequestState | 'all';
  kind: RequestKind | 'all';
  /** Raised within this many days; null for all dates. */
  withinDays: number | null;
  /** Only these people ("My team"); null for everyone in scope. */
  teamIds: Set<string> | null;
  people: AttPerson[];
  exits: AttExit[];
  corrections: CorrectionInput[];
  leaves: LeaveInput[];
  dateOf: (at: Date) => string;
  generatedAt: string;
  /** The signed-in viewer: their own requests are shown but cannot be decided. */
  viewerId?: string | null;
}

export function computeRequests(input: RequestsInput): RequestsData {
  const exits = exitsByUser(input.exits);
  const people = new Map(
    input.people
      .filter((p) => (!input.teamIds || input.teamIds.has(p.id)) && personMatches(p, typeOn({ p, exits: exits.get(p.id) ?? [] }, input.today, true), input.filters))
      .map((p) => [p.id, p]),
  );
  const pool = requestPool({ today: input.today, people, corrections: input.corrections, leaves: input.leaves, dateOf: input.dateOf });
  const since = input.withinDays === null ? null : addDays(input.today, -input.withinDays);
  const inDates = pool.rows.filter((r) => since === null || r.raisedOn >= since);
  const rows = inDates
    .filter((r) => (input.state === 'all' || r.state === input.state) && (input.kind === 'all' || r.kind === input.kind))
    .sort((a, b) => b.waitingDays - a.waitingDays || a.raisedOn.localeCompare(b.raisedOn) || a.name.localeCompare(b.name))
    .map((r) => (input.viewerId && r.personId === input.viewerId ? { ...r, canDecide: false } : r));
  // The tiles count every waiting request in view (the date filter applies; the status/type toggles do not).
  const summary = decisionsSummary(
    { rows: inDates, decided: pool.decided.filter((d) => since === null || d.decidedOn >= since) },
    since ?? '0000-01-01',
    input.today,
  );
  return { scope: input.scope, summary, rows, total: rows.length, generatedAt: input.generatedAt };
}

export { OPEN_FIX_REQUEST_STATUSES, addMonths };
