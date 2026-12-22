'use client';

// Thin route adapter. Only this component is published from the barrel, so
// there is no risk of an unrelated route loading the dashboard widgets.
//
// The personal calendar panel belongs to attendance, so the route composes it
// into the dashboard screen instead of the dashboard importing it.
import { DashboardScreen } from '@apex/intelligence-dashboard';
import { HomeCalendarPanel } from '@/components/attendance-v2/home/HomeCalendarPanel';

export default function DashboardPage() {
  // apex-green-section: the green theme (canvas page 35, option A, owner 7 Dec 2026). The hero keeps
  // its time-of-day sky; the menu, buttons, calendar and Productivity Timeline turn green.
  // data-apex-home-zoom: Home shows at full size on computers instead of the 90% view (globals.css, owner 19 Dec 2026).
  return <div className="apex-green-section" data-apex-home-zoom="">
    <DashboardScreen
      personalPanel={<HomeCalendarPanel />}
    />
  </div>;
}
