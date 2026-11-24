// The probation status a person has on a date, shared by People (On Probation)
// and Data Health (People Missing Details, "no probation status"), so both
// pages read the same field the same way.
import { businessDateOf } from '../insights-period';

export interface ProbationPeriod {
  startDate: Date;
  endDate: Date | null;
  probationStatus: string | null;
}

/** The status on the employment period covering `date` (the latest one if several), or null when none is recorded. */
export function probationStatusOn(periods: ProbationPeriod[], date: string): string | null {
  const period = periods
    .filter((p) => businessDateOf(p.startDate) <= date && (p.endDate === null || businessDateOf(p.endDate) >= date))
    .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())[0];
  return period?.probationStatus ?? null;
}
