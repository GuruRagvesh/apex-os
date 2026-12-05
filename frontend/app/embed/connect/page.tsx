'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { loginUrlFor } from '@/lib/return-path';
import { sendEmbedSession } from '@/components/workday/widget/embed-session';

/**
 * Opened by the workday widget on another website, as its own Apex window
 * (never inside a frame). After signing in here, the person decides whether
 * that website's widget may show their workday.
 */
export default function ConnectEmbed() {
  return <Suspense fallback={null}><Connect /></Suspense>;
}

function Connect() {
  const { isAuthenticated, hasHydrated, user, token } = useAuthStore();
  const router = useRouter();
  const params = useSearchParams();
  const site = params.get('site') || 'this website';

  useEffect(() => {
    if (hasHydrated && !isAuthenticated) router.replace(loginUrlFor(`/embed/connect?site=${encodeURIComponent(site)}`));
  }, [hasHydrated, isAuthenticated, router, site]);

  if (!hasHydrated || !isAuthenticated || !user || !token) return null;
  const opener = typeof window === 'undefined' ? null : window.opener as Window | null;
  return (
    <main className="mx-auto grid max-w-sm gap-4 p-8 text-[var(--text-primary)]">
      <h1 className="text-lg font-semibold">Show your workday on {site}?</h1>
      <p className="text-sm text-[var(--text-secondary)]">
        The Apex widget on that website will show your workday time, signed in as {user.name}. It cannot start or end your day; you do that in Apex OS.
        It stays signed in on that website until your Apex sign-in ends.
      </p>
      {opener ? (
        <div className="flex gap-2">
          <button type="button" className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
            onClick={() => { sendEmbedSession(opener, user, token); window.close(); }}>Show my workday</button>
          <button type="button" className="rounded-lg border border-[var(--border-primary)] px-4 py-2 text-sm" onClick={() => window.close()}>Not now</button>
        </div>
      ) : <p className="text-sm">Open this from the Apex widget on the website.</p>}
    </main>
  );
}
