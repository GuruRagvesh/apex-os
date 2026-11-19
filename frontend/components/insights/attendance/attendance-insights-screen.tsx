'use client';

import { useState, type ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { LoadFailed, NotAvailable } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsPageFrame, SegmentTabs, TileRow } from '../insights-page';
import { TodayView } from './today-view';
import { MonthView } from './month-view';
import { YearView } from './year-view';
import { MyAttendanceView } from './my-attendance-view';

type TabKey = 'today' | 'month' | 'year';

const TABS: Array<{ key: TabKey; label: string; description: string }> = [
  { key: 'today', label: 'Today', description: 'Who is in today, who is not, and what needs you.' },
  { key: 'month', label: 'This month', description: 'How the month is going, and whether it is ready to close.' },
  { key: 'year', label: 'This year', description: 'The year so far, April to March.' },
];

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" sentence="" icon={CheckCircle2} />
      ))}
    </TileRow>
  );
}

/** Waits for availability, then shows the page or "Not available yet". */
function AvailabilityGate({ allowed, children }: { allowed: (a: Availability) => boolean; children: ReactNode }) {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return <LoadingTiles />;
  if (!allowed(availability.data)) return <NotAvailable />;
  return <>{children}</>;
}

/** Attendance overview for team leads, managers, HR and admins: Today, This month, This year. */
export function AttendanceInsightsScreen() {
  const [tab, setTab] = useState<TabKey>('today');
  const current = TABS.find((t) => t.key === tab) ?? TABS[0];
  return (
    <InsightsPageFrame title="Attendance" description={current.description}>
      <AvailabilityGate allowed={(a) => a.dashboards.attendance === true && a.audience !== 'SELF'}>
        <SegmentTabs<TabKey> label="Period" options={TABS} value={tab} onChange={setTab} />
        {tab === 'today' && <TodayView />}
        {tab === 'month' && <MonthView />}
        {tab === 'year' && <YearView />}
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

/** My attendance overview, for everyone. */
export function MyAttendanceInsightsScreen() {
  return (
    <InsightsPageFrame title="My attendance" description="My days, my hours and my leave.">
      <AvailabilityGate allowed={(a) => a.dashboards.attendance === true}>
        <MyAttendanceView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}
