/**
 * "Sign-in off, no end date" (decision P3), shared by the insights pages.
 *
 * Dashboard 06 (People) leaves these people out of "people work here" because
 * whether they still work here cannot be told. Dashboard 10 (Data health)
 * lists them so nobody is dropped silently. Both must use the same rule, so
 * it lives here as one small pure function.
 *
 * The rule was People's own (spansOf, spanOn, isSignInOffNoEnd); People now
 * imports it from here (people.definitions.ts re-exports these under its old
 * names), plus the system-account exclusion People applies through the scope
 * helper (insights-scope.service.ts userFilter: isSystemAccount false):
 *
 *  - Employment spans come from the employment periods, each from its start
 *    to its end. An open period of someone whose profile carries a last
 *    working day on or after the period start ends on that day.
 *  - With no period: joining date to last working date (open when there is
 *    no last working date, or when it is before the joining date).
 *  - Neither a period nor a joining date: no spans. The person is not a
 *    sign-in-off case (People counts them aside as "no dates").
 *  - Spans that overlap or touch (the next one starts the day after) are joined.
 *  - Sign-in off, no end date on a date: not active, not a system account,
 *    and the span covering that date has no end. Someone who has not joined
 *    yet on that date (a scheduled joiner) has no covering span: false.
 *
 * Dates are 'yyyy-MM-dd' business dates; stored values are read with
 * businessDateOf, the same reading People uses.
 */
import { addDays, businessDateOf } from '../insights-period';

/** One unbroken stretch of employment, 'yyyy-MM-dd', end inclusive. Null end = no end date. */
export interface EmploymentSpan {
  start: string;
  end: string | null;
}

export interface SignInOffPerson {
  isActive: boolean;
  isSystemAccount: boolean;
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentPeriods: Array<{ startDate: Date; endDate: Date | null }>;
}

/** The employment spans of one person, or null when there are no dates to go by (People's spansOf). */
export function employmentSpans(person: Pick<SignInOffPerson, 'joiningDate' | 'lastWorkingDate' | 'employmentPeriods'>): EmploymentSpan[] | null {
  const lwd = person.lastWorkingDate ? businessDateOf(person.lastWorkingDate) : null;
  let raw: EmploymentSpan[];
  if (person.employmentPeriods.length > 0) {
    raw = person.employmentPeriods.map((p) => {
      const start = businessDateOf(p.startDate);
      if (p.endDate) return { start, end: businessDateOf(p.endDate) };
      return { start, end: lwd && lwd >= start ? lwd : null };
    });
  } else if (person.joiningDate) {
    const start = businessDateOf(person.joiningDate);
    raw = [{ start, end: lwd && lwd >= start ? lwd : null }];
  } else {
    return null;
  }
  raw.sort((a, b) => a.start.localeCompare(b.start));
  const out: EmploymentSpan[] = [];
  for (const span of raw) {
    const last = out[out.length - 1];
    if (last && (last.end === null || addDays(last.end, 1) >= span.start)) {
      if (last.end !== null) last.end = span.end === null ? null : span.end > last.end ? span.end : last.end;
      continue;
    }
    out.push({ ...span });
  }
  return out;
}

/** The span covering a date, or null (People's spanOn). */
export function spanCovering(spans: EmploymentSpan[], date: string): EmploymentSpan | null {
  return spans.find((s) => s.start <= date && (s.end === null || s.end >= date)) ?? null;
}

/**
 * The rule on spans already worked out (People's isSignInOffNoEnd): not
 * active, and the span covering `date` has no end. System accounts are kept
 * out by the caller (People's scope filter, or isSignInOffNoEndDate below).
 */
export function signInOffNoEndOnSpans(isActive: boolean, spans: EmploymentSpan[], date: string): boolean {
  if (isActive) return false;
  const span = spanCovering(spans, date);
  return span !== null && span.end === null;
}

/** True when the person's sign-in is off and the employment covering `date` has no end date. */
export function isSignInOffNoEndDate(person: SignInOffPerson, date: string): boolean {
  if (person.isActive || person.isSystemAccount) return false;
  const spans = employmentSpans(person);
  if (!spans) return false;
  return signInOffNoEndOnSpans(person.isActive, spans, date);
}
