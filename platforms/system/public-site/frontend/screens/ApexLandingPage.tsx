import Link from 'next/link';
import { SiteNav } from '../landing/SiteNav';
import { Intro } from '../landing/Intro';
import { DoneCarousel } from '../landing/DoneCarousel';
import { FollowOneDeal } from '../landing/FollowOneDeal';
import { RoleCards } from '../landing/RoleCards';
import { DemoCards } from '../landing/DemoCards';
import { Contact } from '../landing/Contact';
import { CONTACT_EMAIL } from '../landing/content';
import { LandingThemeRoot } from '../landing/LandingThemeRoot';
import { C, SECTION, WRAP } from '../landing/theme';

// Apex OS public site, rendered by / and by the /home-v2 alias.
// Five chapters: Intro, Explore, Workspace, Demo, Contact us.
// The shell is a server component; interactive pieces are client islands.

export function ApexLandingPage({ showPreviewBanner = false }: { showPreviewBanner?: boolean }) {
  return (
    <LandingThemeRoot>
      <style>{`html { scroll-behavior: smooth; } @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }`}</style>

      {showPreviewBanner && (
        <div className="px-4 py-2 text-center text-xs font-mono" style={{ backgroundColor: C.brandSoft, color: C.brandDark, borderBottom: `1px solid ${C.brandBorder}` }}>
          You&rsquo;re viewing the /home-v2 preview alias. The main experience is live at{' '}
          <Link href="/" className="underline">the homepage</Link>.
        </div>
      )}

      <SiteNav />

      <main>
        {/* 1 · INTRO */}
        <Intro />

        {/* 2 · EXPLORE */}
        <section id="explore" className={SECTION}>
          <div className={WRAP}>
            <DoneCarousel />
          </div>
        </section>

        <section id="deal" className={SECTION} style={{ borderTop: `1px solid ${C.divider}`, borderBottom: `1px solid ${C.divider}` }}>
          <div className={WRAP}>
            <FollowOneDeal />
          </div>
        </section>

        {/* 3 · WORKSPACE. Links to its old name, #demos, still land here. */}
        <section id="workspace" className="scroll-mt-16">
          <span id="demos" className="block scroll-mt-16" />
          <div className={WRAP}>
            <DemoCards />
          </div>
        </section>

        {/* 4 · DEMO */}
        <section id="demo" className="scroll-mt-16 overflow-x-clip">
          <div className={WRAP}>
            <RoleCards />
          </div>
        </section>
      </main>

      {/* 5 · CONTACT US, on one panel with the footer. Its 10px margin is the width of the page's
          scrollbar; from 640px up the inner -10px keeps the text on the same edges as the sections above. */}
      <div className="m-[10px] rounded-2xl" style={{ background: C.closing }}>
        <div className="sm:-mx-[10px]">
          <section id="contact" className={SECTION}>
            <div className={WRAP}>
              <Contact />
            </div>
          </section>

          <footer className="pb-8" style={{ color: C.onDark }}>
            <div className={`${WRAP} grid justify-items-center gap-4 text-center text-sm lg:grid-cols-[1fr_auto_1fr] lg:items-center`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/technoedge-wordmark-white.png" alt="TechnoEdge Learning Services India Pvt Ltd" width={290} height={51} className="h-10 w-auto lg:justify-self-start" />
              <span>© 2026 TechnoEdge Learning Services · Apex OS. All Rights Reserved.</span>
              <div className="flex items-center gap-6 text-xs lg:justify-self-end">
                <Link href="/terms" className="underline-offset-4 hover:underline">Terms of Service</Link>
                <Link href="/privacy" className="underline-offset-4 hover:underline">Privacy Policy</Link>
                <a href={`mailto:${CONTACT_EMAIL}`} className="underline-offset-4 hover:underline">Contact</a>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </LandingThemeRoot>
  );
}
