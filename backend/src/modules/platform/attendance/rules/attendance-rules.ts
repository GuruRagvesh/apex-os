/**
 * The company's attendance and leave rules, as pure functions.
 *
 * One rule set (AttendanceRuleSet) holds every figure HR may change: arrival
 * times, minimum hours, what each violation costs, the daily maximum, the leave
 * given in a year and the order in which a cut is taken. Versions are dated
 * (AttendanceRuleVersion); this file only says what one version means.
 *
 * AMOUNTS ARE WHOLE NUMBERS OF 1/3600 OF A DAY. A third of a day is exactly
 * 1200 and a half exactly 1800, so 1/2 + 1/3 is 3000 and never 0.8333. Nothing
 * is rounded until a figure is shown.
 */

export const DAY_UNITS = 3600;

export type LeavePoolName = 'CASUAL' | 'EMERGENCY' | 'MONTHLY';
export type FundingSource = 'CASUAL' | 'EMERGENCY' | 'SALARY';

export interface AttendanceRuleSet {
  arrival: {
    /** "HH:mm", company time. Up to and including each time. */
    standardUntil: string;
    flexibleUntil: string;
    lateUntil: string;
    halfDayUntil: string;
  };
  hours: {
    /** Minutes from punch in to punch out, breaks included. */
    fullDay: number;
    /** For someone who arrives after `lateUntil`. */
    secondHalf: number;
    /** At or under this, an on-time or late day costs `reducedHours`. */
    reducedAt: number;
    /** Under this, the whole day is cut, whatever the arrival. */
    wholeDayBelow: number;
  };
  /** Parts of a day, written as "1/3", "0.5" or "1". */
  cuts: {
    late: string;
    halfDay: string;
    shortHours: string;
    reducedHours: string;
    absent: string;
    dailyMaximum: string;
  };
  leave: {
    casualDays: number;
    emergencyDays: number;
    /** A mid-year joiner gets casual leave only for the months left. */
    proRataCasual: boolean;
    proRataEmergency: boolean;
    /** The joining month counts when the person joins on or before this day. */
    joinMonthCountsUntilDay: number;
    /** Paid leave an intern gets for each month; it ends with the month. */
    internMonthlyDays: number;
  };
  /** What pays for a cut, first to last. SALARY always ends the list. */
  fundingOrder: FundingSource[];
}

/** The rulebook as confirmed on 26 Dec 2026. */
export const DEFAULT_RULES: AttendanceRuleSet = {
  arrival: { standardUntil: '09:30', flexibleUntil: '10:30', lateUntil: '11:00', halfDayUntil: '14:00' },
  hours: { fullDay: 540, secondHalf: 300, reducedAt: 300, wholeDayBelow: 240 },
  cuts: { late: '1/2', halfDay: '1/2', shortHours: '1/3', reducedHours: '1/2', absent: '1', dailyMaximum: '1' },
  leave: {
    casualDays: 12,
    emergencyDays: 2,
    proRataCasual: true,
    proRataEmergency: false,
    joinMonthCountsUntilDay: 15,
    internMonthlyDays: 1,
  },
  fundingOrder: ['CASUAL', 'EMERGENCY', 'SALARY'],
};

// ─────────────────────────────────────────────────────────────────────────────
// Amounts
// ─────────────────────────────────────────────────────────────────────────────

/** "1/3" -> 1200. Null when it is not a part of a day Apex can hold exactly. */
export function toUnits(value: string | number): number | null {
  const text = String(value).trim();
  const fraction = /^(\d{1,3})\s*\/\s*(\d{1,4})$/.exec(text);
  let units: number;
  if (fraction) {
    if (Number(fraction[2]) === 0) return null;
    units = (Number(fraction[1]) * DAY_UNITS) / Number(fraction[2]);
  } else if (/^\d{1,3}(\.\d{1,4})?$/.test(text)) {
    units = Math.round(Number(text) * DAY_UNITS * 1e6) / 1e6;
  } else {
    return null;
  }
  return Number.isInteger(units) ? units : null;
}

/** An intern by role, or by the free-text employment type. */
export const isInternPerson = (p: { role?: string | null; employmentType?: string | null }) =>
  p.role === 'INTERN' || /intern/i.test(p.employmentType ?? '');

/** Works without a salary ("Unpaid intern"): leave is counted, but there is no salary to cut. */
export const isUnpaidPerson = (p: { employmentType?: string | null }) => /unpaid/i.test(p.employmentType ?? '');

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** 3000 -> "5/6", 5400 -> "1 1/2", -1800 -> "-1/2", 0 -> "0". */
export function unitsText(units: number): string {
  if (units === 0) return '0';
  const sign = units < 0 ? '-' : '';
  const n = Math.abs(units);
  const whole = Math.floor(n / DAY_UNITS);
  const rest = n % DAY_UNITS;
  if (rest === 0) return `${sign}${whole}`;
  const g = gcd(rest, DAY_UNITS);
  return `${sign}${whole ? `${whole} ` : ''}${rest / g}/${DAY_UNITS / g}`;
}

/** unitsText() as a number to two decimals, for a spreadsheet: "8 2/3" -> 8.67. */
export function unitsNumber(text: string): number {
  const sign = text.startsWith('-') ? -1 : 1;
  const sum = text.replace('-', '').split(' ').reduce((n, part) => {
    const [top, bottom] = part.split('/').map(Number);
    return n + top / (bottom || 1);
  }, 0);
  return sign * Math.round(sum * 100) / 100;
}

/** A stored day figure (Float) back to exact units. */
export const daysToUnits = (days: number | null | undefined): number => Math.round((days ?? 0) * DAY_UNITS);
export const unitsToDays = (units: number): number => units / DAY_UNITS;

/** "10:30" -> 37800 seconds after midnight. */
export function secondsOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 3600 + m * 60;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reading and checking a rule set
// ─────────────────────────────────────────────────────────────────────────────

export class RulesInvalidError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join(' '));
    this.name = 'RulesInvalidError';
  }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A complete, checked rule set, or RulesInvalidError naming every problem. */
export function parseRules(input: unknown): AttendanceRuleSet {
  const v = (input ?? {}) as any;
  const problems: string[] = [];
  const time = (value: unknown, label: string): string => {
    if (typeof value === 'string' && TIME.test(value)) return value;
    problems.push(`${label} must be a time such as 10:30.`);
    return '00:00';
  };
  const whole = (value: unknown, label: string, min: number, max: number): number => {
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return value;
    problems.push(`${label} must be a whole number from ${min} to ${max}.`);
    return min;
  };
  const days = (value: unknown, label: string, max: number): number => {
    if (typeof value === 'number' && value >= 0 && value <= max && Number.isInteger(value * 2)) return value;
    problems.push(`${label} must be whole or half days from 0 to ${max}.`);
    return 0;
  };
  const part = (value: unknown, label: string): string => {
    const units = typeof value === 'string' || typeof value === 'number' ? toUnits(value) : null;
    if (units !== null && units >= 0 && units <= DAY_UNITS) return String(value).trim();
    problems.push(`${label} must be a part of a day from 0 to 1, such as 1/3 or 0.5.`);
    return '0';
  };
  const yes = (value: unknown, label: string): boolean => {
    if (typeof value === 'boolean') return value;
    problems.push(`${label} must be yes or no.`);
    return false;
  };

  const rules: AttendanceRuleSet = {
    arrival: {
      standardUntil: time(v.arrival?.standardUntil, 'The on-time limit'),
      flexibleUntil: time(v.arrival?.flexibleUntil, 'The flexible limit'),
      lateUntil: time(v.arrival?.lateUntil, 'The late limit'),
      halfDayUntil: time(v.arrival?.halfDayUntil, 'The half-day limit'),
    },
    hours: {
      fullDay: whole(v.hours?.fullDay, 'Minutes for a full day', 1, 1440),
      secondHalf: whole(v.hours?.secondHalf, 'Minutes for a second half', 1, 1440),
      reducedAt: whole(v.hours?.reducedAt, 'Minutes for the reduced-hours cut', 0, 1440),
      wholeDayBelow: whole(v.hours?.wholeDayBelow, 'Minutes for the whole-day cut', 0, 1440),
    },
    cuts: {
      late: part(v.cuts?.late, 'The late cut'),
      halfDay: part(v.cuts?.halfDay, 'The half-day cut'),
      shortHours: part(v.cuts?.shortHours, 'The short-hours cut'),
      reducedHours: part(v.cuts?.reducedHours, 'The reduced-hours cut'),
      absent: part(v.cuts?.absent, 'The absence cut'),
      dailyMaximum: part(v.cuts?.dailyMaximum, 'The daily maximum'),
    },
    leave: {
      casualDays: days(v.leave?.casualDays, 'Casual leave', 365),
      emergencyDays: days(v.leave?.emergencyDays, 'Emergency leave', 365),
      proRataCasual: yes(v.leave?.proRataCasual, 'Casual leave by months for new joiners'),
      proRataEmergency: yes(v.leave?.proRataEmergency, 'Emergency leave by months for new joiners'),
      joinMonthCountsUntilDay: whole(v.leave?.joinMonthCountsUntilDay, 'The joining-day limit', 0, 31),
      internMonthlyDays: days(v.leave?.internMonthlyDays, 'Monthly leave for interns', 31),
    },
    fundingOrder: Array.isArray(v.fundingOrder) ? v.fundingOrder : [],
  };

  const order = rules.fundingOrder;
  if (
    order.length === 0 ||
    new Set(order).size !== order.length ||
    order.some((s) => !['CASUAL', 'EMERGENCY', 'SALARY'].includes(s)) ||
    order[order.length - 1] !== 'SALARY'
  ) {
    problems.push('The order of cuts must use casual leave, emergency leave and salary once each at most, with salary last.');
  }
  const a = rules.arrival;
  if (!(a.standardUntil <= a.flexibleUntil && a.flexibleUntil <= a.lateUntil && a.lateUntil <= a.halfDayUntil)) {
    problems.push('The arrival limits must follow each other: on time, flexible, late, half day.');
  }
  const h = rules.hours;
  if (!(h.wholeDayBelow <= h.reducedAt && h.reducedAt <= h.fullDay && h.secondHalf <= h.fullDay)) {
    problems.push('The hours must follow each other: whole-day cut, reduced hours, full day.');
  }
  if (problems.length) throw new RulesInvalidError(problems);
  return rules;
}

// ─────────────────────────────────────────────────────────────────────────────
// One day's cut
// ─────────────────────────────────────────────────────────────────────────────

export type CutRule =
  | 'LATE'
  | 'HALF_DAY_ARRIVAL'
  | 'HALF_DAY'
  | 'SHORT_HOURS'
  | 'REDUCED_HOURS'
  | 'UNDER_MINIMUM_HOURS'
  | 'ABSENT'
  | 'LEAVE'
  | 'UNPAID';

export interface CutLine {
  rule: CutRule;
  label: string;
  units: number;
}

export interface DayCut {
  /** After the daily maximum. */
  units: number;
  /** Every violation counted on its own, before the daily maximum. */
  lines: CutLine[];
}

const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const hoursText = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hours` : `${h} h ${m} min`;
};

/** Adds the violations and applies the daily maximum. */
export function totalCut(rules: AttendanceRuleSet, lines: CutLine[]): DayCut {
  const counted = lines.filter((l) => l.units > 0);
  const sum = counted.reduce((n, l) => n + l.units, 0);
  return { units: Math.min(sum, toUnits(rules.cuts.dailyMaximum)!), lines: counted };
}

/** The cut of a day with both punches. */
export function workedDayCut(
  rules: AttendanceRuleSet,
  day: { arrivalSeconds: number; presenceMinutes: number },
): DayCut & { arrival: 'ON_TIME' | 'LATE' | 'HALF_DAY' | 'AFTER_HALF_DAY' } {
  const { arrival, hours, cuts } = rules;
  const u = (value: string) => toUnits(value)!;
  const lines: CutLine[] = [];

  // "Up to 10:30" includes 10:30:00 and not 10:30:01, as lateness already works.
  const kind =
    day.arrivalSeconds <= secondsOf(arrival.flexibleUntil)
      ? 'ON_TIME'
      : day.arrivalSeconds <= secondsOf(arrival.lateUntil)
        ? 'LATE'
        : day.arrivalSeconds <= secondsOf(arrival.halfDayUntil)
          ? 'HALF_DAY'
          : 'AFTER_HALF_DAY';

  if (kind === 'LATE') {
    lines.push({ rule: 'LATE', label: `Arrived after ${clock(arrival.flexibleUntil)}`, units: u(cuts.late) });
  } else if (kind === 'HALF_DAY') {
    lines.push({ rule: 'HALF_DAY_ARRIVAL', label: `Arrived after ${clock(arrival.lateUntil)}`, units: u(cuts.halfDay) });
  } else if (kind === 'AFTER_HALF_DAY') {
    lines.push({ rule: 'HALF_DAY_ARRIVAL', label: 'First half missed', units: u(cuts.halfDay) });
    lines.push({ rule: 'LATE', label: `Arrived after ${clock(arrival.halfDayUntil)}`, units: u(cuts.late) });
  }

  const morning = kind === 'ON_TIME' || kind === 'LATE';
  const required = morning ? hours.fullDay : hours.secondHalf;
  if (day.presenceMinutes < hours.wholeDayBelow) {
    lines.push({
      rule: 'UNDER_MINIMUM_HOURS',
      label: `Worked ${hoursText(day.presenceMinutes)}, less than ${hoursText(hours.wholeDayBelow)}`,
      units: DAY_UNITS,
    });
  } else if (morning && day.presenceMinutes <= hours.reducedAt && day.presenceMinutes < required) {
    lines.push({
      rule: 'REDUCED_HOURS',
      label: `Worked ${hoursText(day.presenceMinutes)}, ${hoursText(hours.reducedAt)} or less`,
      units: u(cuts.reducedHours),
    });
  } else if (day.presenceMinutes < required) {
    lines.push({
      rule: 'SHORT_HOURS',
      label: `Worked ${hoursText(day.presenceMinutes)} of ${hoursText(required)}`,
      units: u(cuts.shortHours),
    });
  }
  return { ...totalCut(rules, lines), arrival: kind };
}

// ─────────────────────────────────────────────────────────────────────────────
// Leave given
// ─────────────────────────────────────────────────────────────────────────────

/** Months from `month` to `endMonth`, both included ("2026-07" to "2027-03" = 9). */
const monthsThrough = (month: string, endMonth: string) => {
  const [y1, m1] = month.split('-').map(Number);
  const [y2, m2] = endMonth.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
};

/** An employee's casual and emergency leave for a year, by joining date. */
export function yearlyEntitlement(
  rules: AttendanceRuleSet,
  input: { yearStart: string; yearEnd: string; joinedOn: string | null },
): { casual: number; emergency: number; months: number } {
  const joined = input.joinedOn;
  let months = 12;
  if (joined && joined > input.yearEnd) months = 0;
  else if (joined && joined > input.yearStart) {
    months = monthsThrough(joined.slice(0, 7), input.yearEnd.slice(0, 7));
    if (Number(joined.slice(8, 10)) > rules.leave.joinMonthCountsUntilDay) months -= 1;
  }
  const share = (days: number, byMonth: boolean) =>
    joined && joined > input.yearEnd
      ? 0
      : Math.round((days * DAY_UNITS * (byMonth ? months : 12)) / 12);
  return {
    casual: share(rules.leave.casualDays, rules.leave.proRataCasual),
    emergency: share(rules.leave.emergencyDays, rules.leave.proRataEmergency),
    months,
  };
}
