/**
 * Leave that follows the attendance days, as one pure function.
 *
 * A person's leave for a year is not typed in anywhere. It is the leave the
 * rules give, plus HR's adjustments, minus the cuts of the days, taken in date
 * order: each cut uses casual leave, then emergency leave, then salary. Working
 * it out again from the same days always gives the same lines, so an import, a
 * correction or an undo only has to change the days.
 *
 * HR's own balance sheet wins: when it says what was left on a day, the balance
 * starts from that figure and only what happens after that day changes it.
 */
import {
  toUnits,
  yearlyEntitlement,
  type AttendanceRuleSet,
  type FundingSource,
  type LeavePoolName,
} from './attendance-rules';

export type LedgerKind = 'CREDIT' | 'LAPSED' | 'USED' | 'LWP' | 'ADJUSTMENT';

export interface LedgerLine {
  /** One live line per key; see LeaveLedgerEntry.lineKey. */
  key: string;
  date: string;
  kind: LedgerKind;
  pool: LeavePoolName | null;
  units: number;
  dayId?: string | null;
  leaveRequestId?: string | null;
  ruleVersionId?: string | null;
  reason?: string | null;
}

/** One attendance day, as the ledger needs it. */
export interface LedgerDay {
  id: string;
  date: string;
  leaveRequestId?: string | null;
  /**
   * The whole cut, when the rules decided the day and its month is still open.
   * Null for a day decided before the rules, or in a closed month: its stored
   * leave and unpaid parts then stand as they are.
   */
  cutUnits: number | null;
  leaveEligible: boolean;
  /** Take emergency leave before casual (the day is an emergency leave). */
  emergencyFirst: boolean;
  storedLeaveUnits: number;
  storedUnpaidUnits: number;
  /** A weekly off or holiday. */
  off?: boolean;
}

export interface LedgerAdjustment {
  key: string;
  date: string;
  /** Null for a change of the salary cut. */
  pool: LeavePoolName | null;
  units: number;
  reason: string | null;
}

/** HR corrected how much leave was used: the units come off (or go back to) what is left, and count as used. */
export const USED_KEY = 'ADJUSTMENT:USED:';
/** HR changed the days cut from salary. Above 0: more is cut. */
export const SALARY_KEY = 'ADJUSTMENT:SALARY:';

export interface LedgerInput {
  rules: AttendanceRuleSet;
  ruleVersionId: string | null;
  /** The order of the version in force on a day, when it differs from `rules`. */
  fundingOrderOn?: (date: string) => FundingSource[];
  yearStart: string;
  yearEnd: string;
  /** Interns' monthly leave is given up to this day; later months are not given yet. */
  today: string;
  joinedOn: string | null;
  leftOn: string | null;
  intern: boolean;
  /** The day an employee started as an intern. They have interns' leave from then until the day before `joinedOn`. */
  internFrom?: string | null;
  /** Has no salary: what leave cannot cover is counted as over leave, never as a salary cut. */
  noSalary?: boolean;
  days: LedgerDay[];
  adjustments: LedgerAdjustment[];
  /** What HR's balance sheet says was left at the end of a day. May be below 0. */
  hrBalance?: { date: string; units: number; reason: string } | null;
}

export interface LedgerResult {
  lines: LedgerLine[];
  /** How each day's cut was paid for. */
  days: Map<string, { leaveUnits: number; unpaidUnits: number; overUnits: number; writable: boolean }>;
  given: number;
  adjusted: number;
  lapsed: number;
  used: number;
  /** The part of `used` that HR added or took away, not counted from a day. */
  usedByHr: number;
  unpaid: number;
  /** Cut that leave could not cover, for someone without a salary. */
  overLeave: number;
  left: number;
  pools: Record<LeavePoolName, { given: number; used: number; left: number }>;
  /** Set when the balance starts from HR's sheet. The totals and lines above then cover only what came after it. */
  startsFrom: { date: string; units: number } | null;
}

/**
 * Leave given and used for the whole year, as Leave balances shows them: HR's
 * sheet says what was given and used up to its day, and what came after is
 * added. `whole` is false when they count only from the sheet's day.
 */
export function yearTotals(y: LedgerResult, sheet: { given: number | null; used: number | null } | null) {
  const whole = !!y.startsFrom && sheet?.given != null && sheet.used != null;
  return {
    given: whole ? sheet!.given! + (y.given - y.startsFrom!.units) + y.adjusted : y.given + y.adjusted,
    used: whole ? sheet!.used! + y.used : y.used,
    whole,
  };
}

const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);
const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

export function projectLedger(input: LedgerInput): LedgerResult {
  const { rules, yearStart, yearEnd } = input;
  let lines: LedgerLine[] = [];
  const days: LedgerResult['days'] = new Map();
  const pools: LedgerResult['pools'] = {
    CASUAL: { given: 0, used: 0, left: 0 },
    EMERGENCY: { given: 0, used: 0, left: 0 },
    MONTHLY: { given: 0, used: 0, left: 0 },
  };

  type Event =
    | { date: string; order: 0; line: LedgerLine }
    | { date: string; order: 1; day: LedgerDay }
    | { date: string; order: 2; lapse: string }
    | { date: string; order: 3; balance: NonNullable<LedgerInput['hrBalance']> };
  const events: Event[] = [];
  const credit = (key: string, date: string, pool: LeavePoolName, units: number, reason: string) => {
    if (units > 0) events.push({ date, order: 0, line: { key, date, kind: 'CREDIT', pool, units, ruleVersionId: input.ruleVersionId, reason } });
  };

  const from = input.joinedOn && input.joinedOn > yearStart ? input.joinedOn : yearStart;
  const employed = from <= yearEnd && (!input.leftOn || input.leftOn >= yearStart);
  /** An intern's leave, a month at a time, from `start` up to `end`. */
  const monthly = (start: string, end: string, skipMonth?: string) => {
    const units = toUnits(rules.leave.internMonthlyDays)!;
    const lastDay = [end, input.today, input.leftOn ?? end].sort()[0];
    for (let month = start.slice(0, 7); `${month}-01` <= lastDay; month = nextMonth(month)) {
      const first = month === start.slice(0, 7) ? start : `${month}-01`;
      if (first > lastDay || month === skipMonth) continue;
      if (first !== `${month}-01` && Number(first.slice(8, 10)) > rules.leave.joinMonthCountsUntilDay) continue;
      credit(`CREDIT:MONTHLY:${month}`, first, 'MONTHLY', units, 'Leave for the month');
      // Lapses once the month, or the internship, is over.
      const over = [monthEnd(month), end].sort()[0];
      if (over < input.today) events.push({ date: over, order: 2, lapse: month });
    }
  };
  // Became an employee: interns' leave before that day, an employee's from it.
  const employeeFrom = !input.intern && input.internFrom && input.joinedOn && input.internFrom < input.joinedOn ? input.joinedOn : null;
  if (employeeFrom && employeeFrom > yearStart) {
    const start = input.internFrom! > yearStart ? input.internFrom! : yearStart;
    const end = [dayBefore(employeeFrom), yearEnd].sort()[0];
    // A month that already gives casual leave does not give an intern's day as well.
    const counts = Number(employeeFrom.slice(8, 10)) <= rules.leave.joinMonthCountsUntilDay;
    if (start <= end) monthly(start, end, counts ? employeeFrom.slice(0, 7) : undefined);
  }
  if (employed && input.intern) {
    monthly(from, yearEnd);
  } else if (employed) {
    const share = yearlyEntitlement(rules, { yearStart, yearEnd, joinedOn: input.joinedOn });
    const why = from === yearStart ? 'Leave for the year' : `Joined in the year: casual leave for ${share.months} month${share.months === 1 ? '' : 's'}`;
    credit('CREDIT:CASUAL', from, 'CASUAL', share.casual, why);
    credit('CREDIT:EMERGENCY', from, 'EMERGENCY', share.emergency, 'Leave for the year');
  }
  for (const a of input.adjustments) {
    if (a.key.startsWith(SALARY_KEY)) continue;
    events.push({ date: a.date, order: 0, line: { key: a.key, date: a.date, kind: 'ADJUSTMENT', pool: a.pool, units: a.units, reason: a.reason } });
  }
  for (const day of input.days) events.push({ date: day.date, order: 1, day });
  if (input.hrBalance) events.push({ date: input.hrBalance.date, order: 3, balance: input.hrBalance });
  events.sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));

  let given = 0;
  let adjusted = 0;
  let lapsed = 0;
  let unpaid = 0;
  let overLeave = 0;
  let usedByHr = 0;
  let startsFrom: LedgerResult['startsFrom'] = null;

  for (const e of events) {
    if (e.order === 3) {
      // Start again from HR's figure. The earlier days keep how they were paid
      // for (`days`), but they are already inside the figure, so they no longer count.
      const { date, units, reason } = e.balance;
      lines = [];
      adjusted = lapsed = unpaid = overLeave = usedByHr = 0;
      given = units;
      for (const p of Object.values(pools)) p.given = p.used = p.left = 0;
      const open = (pool: LeavePoolName, part: number) => {
        pools[pool].given = pools[pool].left = part;
        lines.push({ key: `HR_BALANCE:${pool}`, date, kind: 'CREDIT', pool, units: part, reason });
      };
      if (input.intern) open('MONTHLY', units);
      else {
        // The sheet has one figure. Casual leave is used first, so what is left is emergency leave first.
        const emergency = Math.min(Math.max(0, units), toUnits(rules.leave.emergencyDays)!);
        open('CASUAL', units - emergency);
        if (emergency > 0) open('EMERGENCY', emergency);
      }
      startsFrom = { date, units };
      continue;
    }
    if (e.order === 0) {
      const pool = e.line.pool!;
      pools[pool].left += e.line.units;
      if (e.line.kind === 'CREDIT') { given += e.line.units; pools[pool].given += e.line.units; } else if (e.line.key.startsWith(USED_KEY)) usedByHr -= e.line.units; else adjusted += e.line.units;
      lines.push(e.line);
      continue;
    }
    if (e.order === 2) {
      const left = pools.MONTHLY.left;
      if (left > 0) {
        pools.MONTHLY.left = 0;
        lapsed += left;
        lines.push({ key: `LAPSED:MONTHLY:${e.lapse}`, date: e.date, kind: 'LAPSED', pool: 'MONTHLY', units: -left, reason: 'Not used in the month' });
      }
      continue;
    }

    const { day } = e;
    const open = day.cutUnits !== null;
    let fromLeave = open ? (day.leaveEligible ? day.cutUnits! : 0) : day.storedLeaveUnits;
    let salary = open ? day.cutUnits! - fromLeave : day.storedUnpaidUnits;
    const asked = fromLeave;
    // Interns have one pool; for everyone else the rules say which comes first.
    let order: LeavePoolName[] = input.intern || (employeeFrom && day.date < employeeFrom)
      ? ['MONTHLY', 'CASUAL', 'EMERGENCY']
      : ((input.fundingOrderOn?.(day.date) ?? rules.fundingOrder).filter((s) => s !== 'SALARY') as LeavePoolName[]);
    if (day.emergencyFirst && order.includes('EMERGENCY')) order = ['EMERGENCY', ...order.filter((p) => p !== 'EMERGENCY')];
    for (const pool of order) {
      const take = Math.min(fromLeave, Math.max(0, pools[pool].left));
      if (take <= 0) continue;
      pools[pool].left -= take;
      pools[pool].used += take;
      fromLeave -= take;
      lines.push({ key: `DAY:${day.id}:${pool}`, date: day.date, kind: 'USED', pool, units: -take, dayId: day.id, leaveRequestId: day.leaveRequestId ?? null });
    }
    // What leave cannot cover is unpaid. The balance never goes below 0.
    salary += fromLeave;
    // A closed month stands as it was reported.
    const over = input.noSalary && open ? salary : 0;
    salary -= over;
    overLeave += over;
    if (salary > 0) {
      unpaid += salary;
      lines.push({ key: `DAY:${day.id}:LWP`, date: day.date, kind: 'LWP', pool: null, units: -salary, dayId: day.id, leaveRequestId: day.leaveRequestId ?? null });
    }
    days.set(day.id, { leaveUnits: asked - fromLeave, unpaidUnits: salary, overUnits: over, writable: open });
  }

  // HR's change of the salary cut lands on days, newest first, because salary is paid from the days' figures.
  // Changes of one day are one change: less, then more again, is what they add up to.
  const salaryOn = new Map<string, number>();
  for (const a of input.adjustments) {
    if (!a.key.startsWith(SALARY_KEY) || (startsFrom && a.date <= startsFrom.date)) continue;
    lines.push({ key: a.key, date: a.date, kind: 'ADJUSTMENT', pool: null, units: a.units, reason: a.reason });
    salaryOn.set(a.date, (salaryOn.get(a.date) ?? 0) + a.units);
  }
  const newestFirst = [...input.days].sort((x, y) => (x.date < y.date ? 1 : -1));
  for (const a of [...salaryOn].map(([date, units]) => ({ date, units })).sort((x, y) => (x.date < y.date ? -1 : 1))) {
    let rest = Math.abs(a.units);
    for (const day of newestFirst) {
      const split = days.get(day.id)!;
      if (!rest) break;
      if (input.noSalary || !split.writable || day.date > a.date || (startsFrom && day.date <= startsFrom.date)) continue;
      const part = Math.min(rest, a.units < 0 ? split.unpaidUnits : day.off ? 0 : Math.max(0, toUnits(1)! - split.leaveUnits - split.unpaidUnits));
      if (!part) continue;
      rest -= part;
      const moved = a.units < 0 ? -part : part;
      split.unpaidUnits += moved;
      unpaid += moved;
      const key = `DAY:${day.id}:LWP`;
      lines = lines.filter((l) => l.key !== key);
      if (split.unpaidUnits) lines.push({ key, date: day.date, kind: 'LWP', pool: null, units: -split.unpaidUnits, dayId: day.id, leaveRequestId: day.leaveRequestId ?? null });
    }
  }

  const all = Object.values(pools);
  return {
    lines,
    days,
    given,
    adjusted,
    lapsed,
    used: all.reduce((n, p) => n + p.used, 0) + usedByHr,
    usedByHr,
    unpaid,
    overLeave,
    left: all.reduce((n, p) => n + p.left, 0),
    pools,
    startsFrom,
  };
}
