'use client';

// InsightsShell: the Insights page. Used once, by app/(dashboard)/insights/layout.tsx.
//
// A Night Blue hero titled "Insights" with one horizontal tab per dashboard,
// 01 Attendance to 10 Data Health, showing only the tabs this person's role may
// open (GET /insights/access; the server answers 403 for the others). Each tab
// keeps its own address (/insights/attendance, …) so it can be bookmarked; the
// dashboard inside each tab is unchanged. "/insights", an old address with no
// tab, or a tab this role may not open goes to the person's first allowed tab.
// The tab row scrolls sideways on narrow screens.
//
// Every insights page gets NB_FONT here: digits with a plain zero, everything
// else in the app font. The global stylesheet sets every element to
// var(--font-sans), so the variable is redefined for this subtree only (SVG
// chart text included); the app-wide value is not changed.
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard } from 'lucide-react';
import { tabEntries, tabForPath } from './insights-nav';
import { LoadFailed } from './insights-notes';
import { IconSquare } from './kit-parts';
import { NB, NB_DIGITS_FONT_FACES, NB_FONT, NB_GAP, NB_HERO_GRADIENT, NB_TEXT } from './tokens';
import { useInsightsAccess } from './use-insights-access';

function TabRow({ pathname, tabs }: { pathname: string; tabs: ReturnType<typeof tabEntries> }) {
  const current = tabForPath(pathname);
  return (
    <nav aria-label="Insights tabs" data-nb="insights-tabs" className="-mx-1 overflow-x-auto pb-1">
      <ul className="flex w-max gap-2 px-1">
        {tabs.map((tab) => {
          const selected = current?.key === tab.key;
          return (
            <li key={tab.key} className="shrink-0">
              <Link
                href={tab.href}
                aria-current={selected ? 'page' : undefined}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-full py-1.5 pl-1.5 pr-4 font-semibold transition-colors"
                style={{
                  fontSize: NB_TEXT.body,
                  background: selected ? NB.card : NB.heroControl,
                  color: selected ? NB.brand : NB.onBrand,
                  border: `1px solid ${selected ? NB.card : NB.heroControlBorder}`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex shrink-0 items-center justify-center"
                  style={{ width: 26, height: 26, borderRadius: 8, background: selected ? NB.brand : 'transparent', color: NB.onBrand }}
                >
                  <tab.icon size={14} strokeWidth={2} />
                </span>
                <span>
                  <span style={{ opacity: 0.75 }}>{tab.number}</span> {tab.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function InsightsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/insights';
  const router = useRouter();
  const access = useInsightsAccess();
  const tabs = tabEntries(access.data);
  const current = tabForPath(pathname);
  const allowed = current != null && tabs.some((t) => t.key === current.key);
  const target = access.data && tabs.length > 0 && !allowed ? tabs[0].href : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  let body: ReactNode = null;
  if (access.isError) body = <LoadFailed onRetry={() => void access.refetch()} />;
  else if (access.data && tabs.length === 0)
    body = (
      <p className="p-6 text-center" style={{ fontSize: NB_TEXT.body, color: NB.muted }}>
        Insights has no tabs for your role.
      </p>
    );
  else if (allowed) body = children;

  return (
    <div
      data-nb="insights-root"
      className="mx-auto flex w-full max-w-[1600px] flex-col rounded-[20px] p-3 sm:p-4"
      style={{ background: NB.pageBg, color: NB.text, fontFamily: NB_FONT, '--font-sans': NB_FONT, gap: NB_GAP } as CSSProperties}
    >
      {/* React hoists this into <head> once (href + precedence). */}
      <style href="nb-plain-digits" precedence="default">
        {NB_DIGITS_FONT_FACES}
      </style>
      <section
        data-nb="insights-hero"
        className="flex min-w-0 flex-col gap-4 p-5"
        style={{ background: NB_HERO_GRADIENT, borderRadius: 20, color: NB.onBrand }}
      >
        <div className="flex items-center gap-3">
          <IconSquare icon={LayoutDashboard} size={44} />
          <h1 className="font-bold" style={{ fontSize: NB_TEXT.title, color: NB.onBrand }}>
            Insights
          </h1>
        </div>
        {tabs.length > 0 && <TabRow pathname={pathname} tabs={tabs} />}
      </section>
      <div className="min-w-0">{body}</div>
    </div>
  );
}
