import { BadRequestException } from '@nestjs/common';
import type { TVAService } from '../../../common/services/tva.service';

/**
 * Periods for the insights pages: one day, the reporting week, a month and a
 * financial year, all in company time.
 *
 * Nothing here knows a timezone or a financial-year month. "Today" comes from
 * TVAService.companyBusinessDate() (COMPANY_TIMEZONE) and the year bounds from
 * TVAService.financialYearBounds() (FINANCIAL_YEAR_START_MONTH).
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 'yyyy-MM-dd' -> the same calendar date, n days later (UTC arithmetic, no timezone). */
export function addDays(businessDate: string, days: number): string {
  const d = new Date(`${businessDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A business date in the @db.Date encoding (UTC midnight of that calendar date). */
export function dateOnly(businessDate: string): Date {
  return new Date(`${businessDate}T00:00:00.000Z`);
}

/** A @db.Date value back to 'yyyy-MM-dd'. */
export function businessDateOf(value: Date): string {
  return new Date(value).toISOString().slice(0, 10);
}

export function assertBusinessDate(value: string, label = 'date'): string {
  if (!DATE_RE.test(value ?? '') || businessDateOf(dateOnly(value)) !== value) {
    throw new BadRequestException(`${label} must be a real date written yyyy-MM-dd`);
  }
  return value;
}

export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * The reporting week: Monday 00:00 to the following Monday 00:00 in company
 * time, end exclusive. Same rule as the approved Analytics reporting week
 * (`reportingWeek` on branch fix/kpi-reporting-week, approved 2026-11-04).
 */
export function reportingWeek(tva: TVAService, businessDate: string = tva.companyBusinessDate()) {
  const weekday = new Date(`${businessDate}T12:00:00.000Z`).getUTCDay(); // 0 = Sunday
  const monday = addDays(businessDate, -((weekday + 6) % 7));
  return {
    from: monday,
    to: addDays(monday, 6),
    start: tva.companyInstantAt(monday, '00:00') as Date,
    end: tva.companyInstantAt(addDays(monday, 7), '00:00') as Date,
  };
}

export interface MonthPeriod {
  month: string;
  from: string;
  to: string;
  days: string[];
  today: string;
  /** True when company today falls inside this month. */
  isCurrent: boolean;
  /** True when the whole month is still ahead of company today. */
  isFuture: boolean;
}

export function monthPeriod(tva: TVAService, month?: string): MonthPeriod {
  const today = tva.companyBusinessDate();
  const key = month ?? today.slice(0, 7);
  const match = MONTH_RE.exec(key);
  if (!match) throw new BadRequestException('month must be written yyyy-MM');
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const last = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const from = `${key}-01`;
  const to = `${key}-${String(last).padStart(2, '0')}`;
  return {
    month: key,
    from,
    to,
    days: daysBetween(from, to),
    today,
    isCurrent: today >= from && today <= to,
    isFuture: from > today,
  };
}

/** Monday-to-Sunday weeks that touch a month, each clipped to the month. Week 1 holds the 1st. */
export function weeksOfMonth(month: string): Array<{ index: number; from: string; to: string }> {
  const match = MONTH_RE.exec(month);
  if (!match) throw new BadRequestException('month must be written yyyy-MM');
  const last = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate();
  const first = `${month}-01`;
  const end = `${month}-${String(last).padStart(2, '0')}`;
  const weeks: Array<{ index: number; from: string; to: string }> = [];
  let from = first;
  while (from <= end) {
    const weekday = new Date(`${from}T12:00:00.000Z`).getUTCDay();
    const sunday = addDays(from, (7 - weekday) % 7);
    const to = sunday < end ? sunday : end;
    weeks.push({ index: weeks.length + 1, from, to });
    from = addDays(to, 1);
  }
  return weeks;
}

export interface FinancialYearPeriod {
  label: string;
  startYear: number;
  from: string;
  to: string;
  months: string[];
  today: string;
  /** Last day counted so far: company today, or the year end once it has passed. */
  soFar: string;
  previous: { label: string; from: string; to: string; months: string[]; sameSpanTo: string };
}

function fyLabel(input: string): string {
  const short = /^(\d{4})$/.exec(input);
  if (short) return `${short[1]}-${Number(short[1]) + 1}`;
  const full = /^(\d{4})-(\d{4})$/.exec(input);
  if (full && Number(full[2]) === Number(full[1]) + 1) return input;
  throw new BadRequestException('fy must be written yyyy-yyyy, for example 2026-2027');
}

function monthsFrom(from: string): string[] {
  const out: string[] = [];
  let [year, month] = from.slice(0, 7).split('-').map(Number);
  for (let i = 0; i < 12; i += 1) {
    out.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return out;
}

export function financialYearPeriod(tva: TVAService, fy?: string): FinancialYearPeriod {
  const today = tva.companyBusinessDate();
  const bounds = fy ? tva.financialYearBounds(fyLabel(fy)) : tva.financialYearBounds(tva.now());
  const from = businessDateOf(bounds.start);
  const to = businessDateOf(bounds.end);
  const prevBounds = tva.financialYearBounds(`${bounds.financialYear.startYear - 1}-${bounds.financialYear.startYear}`);
  const prevFrom = businessDateOf(prevBounds.start);
  const prevTo = businessDateOf(prevBounds.end);
  const soFar = today < to ? today : to;
  // The same day of the year, one year earlier (29 Feb falls back to 28 Feb).
  const [y, m, d] = soFar.split('-').map(Number);
  const lastYearDay = new Date(Date.UTC(y - 1, m - 1, d));
  if (lastYearDay.getUTCMonth() !== m - 1) lastYearDay.setUTCDate(0);
  const sameSpanTo = lastYearDay.toISOString().slice(0, 10);
  return {
    label: bounds.financialYear.label,
    startYear: bounds.financialYear.startYear,
    from,
    to,
    months: monthsFrom(from),
    today,
    soFar,
    previous: {
      label: prevBounds.financialYear.label,
      from: prevFrom,
      to: prevTo,
      months: monthsFrom(prevFrom),
      sameSpanTo: sameSpanTo < prevTo ? sameSpanTo : prevTo,
    },
  };
}
