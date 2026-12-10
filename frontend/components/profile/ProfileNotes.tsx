'use client';

import { useEffect } from 'react';
import { useAuthStore } from '@apex/core-identity';
import { WorkspaceSection } from '@apex/intelligence-dashboard';

/**
 * Settings › Profile › Notes: every note, personal and from meetings (owner, 10 Dec 2026).
 * Quick access shows only the newest few; its "Show more" leads here.
 */
export function ProfileNotes() {
  const userId = useAuthStore((state) => state.user?.id);

  // "Show more" links to /settings?tab=profile#notes; the notes arrive after the page, so scroll once they are there.
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash !== '#notes') return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const target = document.getElementById('notes');
      tries += 1;
      if (target || tries > 30) {
        window.clearInterval(timer);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  if (!userId) return null;
  return <WorkspaceSection userId={userId} notesOnly />;
}
