'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { loginUrlFor } from '@/lib/return-path';

type AndroidBridge = { saveSession(token: string, apiUrl: string): void };
type IosBridge = { postMessage(message: { token: string; apiUrl: string }): void };
type Phone = { kind: 'android'; bridge: AndroidBridge } | { kind: 'ios'; bridge: IosBridge };

/** The phone app's bridge, present only inside the Apex Workday app. Found once: it never changes. */
let found: Phone | null | undefined;
function phoneApp(): Phone | null {
  if (found === undefined) found = findPhoneApp();
  return found;
}
function findPhoneApp(): Phone | null {
  const w = window as Window & { ApexAndroid?: AndroidBridge; webkit?: { messageHandlers?: { apex?: IosBridge } } };
  if (w.ApexAndroid) return { kind: 'android', bridge: w.ApexAndroid };
  if (w.webkit?.messageHandlers?.apex) return { kind: 'ios', bridge: w.webkit.messageHandlers.apex };
  return null;
}
const noChange = () => () => {};
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? '';

/**
 * Shown by the Apex Workday phone app (apps/mobile-widget). After signing in,
 * the person connects the home-screen widget, which then shows their workday.
 */
export default function MobileWidgetConnect() {
  const { isAuthenticated, hasHydrated, user, token } = useAuthStore();
  const phone = useSyncExternalStore(noChange, phoneApp, () => null);
  const router = useRouter();

  useEffect(() => {
    if (hasHydrated && !isAuthenticated) router.replace(loginUrlFor('/mobile-widget'));
  }, [hasHydrated, isAuthenticated, router]);

  if (!hasHydrated || !isAuthenticated || !user || !token) return null;
  const connect = () => {
    if (phone?.kind === 'android') phone.bridge.saveSession(token, API_URL);
    else if (phone?.kind === 'ios') phone.bridge.postMessage({ token, apiUrl: API_URL });
  };
  return (
    <main className="mx-auto grid max-w-sm gap-4 p-8 text-[var(--text-primary)]">
      <h1 className="text-lg font-semibold">Apex workday on your home screen</h1>
      {phone ? (
        <>
          <p className="text-sm text-[var(--text-secondary)]">
            The Apex Workday widget will show your workday time, signed in as {user.name}. It only shows the time; you start and end your day in Apex OS.
          </p>
          <button type="button" className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white" onClick={connect}>Connect the widget</button>
        </>
      ) : (
        <p className="text-sm text-[var(--text-secondary)]">Open this page from the Apex Workday app on your phone.</p>
      )}
    </main>
  );
}
