'use client';

// DashboardSwitcher: the insights-only side list of dashboards, inside the
// insights layout (the app's own sidebar is not touched). Built from
// INSIGHTS_DASHBOARDS; shows the dashboards this user may open. The selected
// one is a solid brand (royal-blue) pill. Every icon is white on a brand square.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { switcherEntries } from './insights-nav';
import { DashboardNumber, IconSquare } from './kit-parts';
import { NB, NB_TEXT } from './tokens';
import { useInsightsAvailability } from './use-insights-availability';

export function DashboardSwitcher() {
  const pathname = usePathname() ?? '';
  const entries = switcherEntries(useInsightsAvailability().data);
  if (!entries.length) return null;
  return (
    <nav aria-label="Insights dashboards" className="lg:sticky lg:top-4">
      <p className="mb-2 hidden px-2 font-semibold uppercase tracking-wide lg:block" style={{ fontSize: NB_TEXT.min, color: NB.muted }}>
        Dashboards
      </p>
      <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        {entries.map((entry) => {
          const selected = pathname === entry.href || pathname.startsWith(`${entry.href}/`);
          return (
            <li key={entry.key} className="shrink-0">
              <Link
                href={entry.href}
                aria-current={selected ? 'page' : undefined}
                className="flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4 font-semibold transition-colors"
                style={{
                  fontSize: NB_TEXT.body,
                  background: selected ? NB.brand : 'transparent',
                  color: selected ? NB.onBrand : NB.text,
                }}
              >
                <IconSquare icon={entry.icon} size={28} />
                <span className="whitespace-nowrap">
                  <DashboardNumber number={entry.number} style={{ opacity: 0.75 }} /> {entry.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
