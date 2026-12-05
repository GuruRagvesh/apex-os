'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { loginUrlFor } from '@/lib/return-path';
import { DesktopWorkdayWidget } from '@/components/workday/widget/WorkdayWidget';
import { desktopBridge } from '@/components/workday/widget/desktop-bridge';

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

  if (!hasHydrated || !isAuthenticated) return null;
  if (!bridge) {
    return (
      <main className="grid min-h-screen place-items-center p-6 text-center text-sm text-[var(--text-secondary)]">
        <p>This page is shown by the Apex OS desktop app. In the browser, the workday widget is on every Apex OS page.</p>
      </main>
    );
  }
  return <DesktopWorkdayWidget bridge={bridge} />;
}
