'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { loginUrlFor } from '@/lib/return-path';
import { DesktopWorkdayWidget } from '@/components/workday/widget/WorkdayWidget';
import { desktopBridge, type DesktopBridge } from '@/components/workday/widget/desktop-bridge';

const noChange = () => () => {};

/**
 * The page the Apex OS desktop app shows in its see-through, always-on-top
 * window. It is only the workday widget; everything else stays in Apex OS. In
 * an ordinary browser it says what it is for.
 */
export default function DesktopWidgetPage() {
  const { isAuthenticated, hasHydrated } = useAuthStore();
  const bridge = useSyncExternalStore(noChange, desktopBridge, () => undefined);
  const router = useRouter();

  useEffect(() => {
    if (!bridge) return;
    document.documentElement.setAttribute('data-desktop-widget', 'true');
    return () => document.documentElement.removeAttribute('data-desktop-widget');
  }, [bridge]);

  useEffect(() => {
    if (!hasHydrated || isAuthenticated) return;
    if (bridge) bridge.signIn();
    else router.replace(loginUrlFor('/desktop-widget'));
  }, [bridge, hasHydrated, isAuthenticated, router]);

  if (!hasHydrated) return null;
  if (!isAuthenticated) {
    // Signed out, the see-through window would otherwise be empty and look broken.
    return bridge ? <SignedOut bridge={bridge} /> : null;
  }
  if (!bridge) {
    return (
      <main className="grid min-h-screen place-items-center p-6 text-center text-sm text-[var(--text-secondary)]">
        <p>This page is shown by the Apex OS desktop app. In the browser, the workday widget is on every Apex OS page.</p>
      </main>
    );
  }
  return <DesktopWorkdayWidget bridge={bridge} />;
}

/** What the desktop window shows until the person signs in: a small card that opens sign-in. */
function SignedOut({ bridge }: { bridge: DesktopBridge }) {
  useEffect(() => { bridge.fit(300, 96); }, [bridge]);
  return (
    <main className="flex h-screen items-center gap-3 rounded-2xl border border-white/15 bg-[#17181c] px-4 text-white" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
      <p className="flex-1 text-sm font-semibold">Apex workday<span className="block text-xs font-normal text-white/60">Sign in to show your workday</span></p>
      <button type="button" className="rounded-lg bg-[#2563eb] px-3 py-2 text-sm font-semibold" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => bridge.signIn()}>Sign in</button>
      <button type="button" aria-label="Hide" className="rounded-lg px-2 py-2 text-white/60 hover:text-white" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => bridge.hide()}>✕</button>
    </main>
  );
}
