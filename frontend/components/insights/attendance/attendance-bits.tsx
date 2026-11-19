'use client';

import type { MonthState, MyDayState, TodayState } from '../insights-types';
import { TONE, type Tone } from '../tokens';

export const DAY_STATE: Record<MyDayState, { label: string; tone: Tone }> = {
  IN: { label: 'In', tone: 'success' },
  IN_LATE: { label: 'In, came late', tone: 'warning' },
  LEAVE: { label: 'On leave', tone: 'info' },
  NOT_IN: { label: 'Not in', tone: 'danger' },
  TO_CHECK: { label: 'Still to check', tone: 'neutral' },
  OFF: { label: 'Day off', tone: 'neutral' },
  NO_RESULT: { label: 'No result yet', tone: 'neutral' },
  FUTURE: { label: '', tone: 'neutral' },
};

export const MONTH_STATE: Record<MonthState, { label: string; tone: Tone }> = {
  OPEN: { label: 'Open', tone: 'warning' },
  REVIEWING: { label: 'Being checked', tone: 'info' },
  FINALIZED: { label: 'Closed', tone: 'success' },
  SENT: { label: 'Closed', tone: 'success' },
  NOT_REACHED: { label: 'Not yet', tone: 'neutral' },
};

export function isClosedMonth(state: MonthState | null | undefined): boolean {
  return state === 'FINALIZED' || state === 'SENT';
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const colors = TONE[tone];
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-caption font-semibold" style={{ background: colors.bg, color: colors.text }}>
      {label}
    </span>
  );
}

export function TodayStateBadge({ state }: { state: TodayState }) {
  const s = DAY_STATE[state];
  return <Badge label={s.label} tone={s.tone} />;
}

/** "12m" under an hour, "1h 5m" above. */
export function formatLate(minutes: number | null | undefined): string | null {
  if (minutes == null || minutes <= 0) return null;
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
