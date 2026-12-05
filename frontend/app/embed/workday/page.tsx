'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { getMyAttendanceTodayV2 } from '@/components/attendance-v2/my-attendance-v2-api';
import { SmokeTimer } from '@/components/workday/widget/SmokeTimer';
import { SMOKE_STYLE } from '@/components/workday/widget/smoke-renderer';
import { useWorkdayClock } from '@/components/workday/widget/useWorkdayClock';
import { useWidgetAppearance } from '@/components/workday/widget/widget-preferences';
import { formatClock, widgetFace } from '@/components/workday/widget/workday-time';
import { acceptEmbedSession, embeddingSite } from '@/components/workday/widget/embed-session';

/**
 * The workday widget on another website, inside an Apex frame that website
 * added (see /embed.js). It only shows the time: the workday is changed in
 * Apex OS, so a page around this frame can never trick someone into a click
 * that ends their day. The frame keeps its own sign-in for each website, given
 * by the person in an Apex window they confirm.
 */
export default function EmbeddedWorkday() {
  const { isAuthenticated, hasHydrated, user } = useAuthStore();
  useEffect(() => {
    document.documentElement.setAttribute('data-desktop-widget', 'true'); // a see-through page
  }, []);
  if (!hasHydrated) return null;
  return isAuthenticated && user ? <Timer key={user.id} userId={user.id} /> : <Connect />;
}

function Timer({ userId }: { userId: string }) {
  const [appearance] = useWidgetAppearance(userId);
  const { today, seconds } = useWorkdayClock();
  const { data: day } = useQuery({ queryKey: ['my-attendance-v2', 'today'], queryFn: getMyAttendanceTodayV2, staleTime: 60_000, retry: false });
  const face = widgetFace(today, day);
  const text = face.kind === 'timer' ? formatClock(seconds) : face.text;
  return (
    <a href="/dashboard" target="_blank" rel="noopener" aria-label={`${text}. Open Apex OS`}
      style={{ display: 'grid', placeItems: 'center', width: '100vw', height: '100vh', color: (face.kind === 'status' && face.color) || 'var(--text-secondary)', textDecoration: 'none' }}>
      {face.kind === 'timer'
        ? <span style={{ width: `min(100vw, ${SMOKE_STYLE[appearance].aspect * 100}vh)` }}><SmokeTimer text={text} appearance={appearance} /></span>
        : <strong style={{ fontSize: '28vh', textShadow: '0 0 6px #fff' }}>{text}</strong>}
    </a>
  );
}

function Connect() {
  const popup = useRef<Window | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== popup.current || !acceptEmbedSession(event)) return;
      window.location.reload();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const open = () => {
    const site = embeddingSite();
    popup.current = window.open(`/embed/connect?site=${encodeURIComponent(site)}`, 'apex-embed-connect', 'popup,width=480,height=720');
    setWaiting(Boolean(popup.current));
  };
  return (
    <button type="button" onClick={open}
      style={{ width: '100vw', height: '100vh', borderRadius: 16, border: '1px solid var(--border-primary)', background: 'var(--surface-elevated)', color: 'var(--text-primary)', font: '600 14px/1.3 system-ui, sans-serif', cursor: 'pointer' }}>
      {waiting ? 'Finish in the Apex window…' : 'Show my Apex workday'}
    </button>
  );
}
