'use client';

import Link from 'next/link';
import { useEffect, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Pause } from 'lucide-react';
import { api, unwrap as r, pollWhileHealthy } from '@apex/shared-auth';
import { ACTIVE_TIMER_QUERY_KEY, formatElapsed, type ActiveTimer } from '../../shared/review-workspace';

// Inline styles, not Tailwind classes: Tailwind does not scan platforms/.
// DESIGN.md: navy bar, yellow (Under review) icon, white text, 32px buttons.
const BAR: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
  minHeight: 48, padding: '8px 24px',
  backgroundColor: 'var(--apex-sidebar, #0A1B42)', color: '#FFFFFF', fontSize: 14, lineHeight: '20px',
};
const BUTTON: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, height: 32,
  fontSize: 14, fontWeight: 600, padding: '0 12px', borderRadius: 12, whiteSpace: 'nowrap',
  border: '1px solid #FFFFFF', backgroundColor: '#FFFFFF', color: 'var(--nm-on-white, var(--apex-brand, #18468B))', cursor: 'pointer',
};
const GHOST: CSSProperties = {
  ...BUTTON, backgroundColor: 'transparent', color: '#FFFFFF', border: '1px solid rgba(255,255,255,.5)',
};

/** The caller's running clock, from the ledger. Shared with the ticket page. */
export function useActiveTimer() {
  return useQuery({
    queryKey: ACTIVE_TIMER_QUERY_KEY,
    queryFn: () => r(api.get('/tickets/active-timer')) as Promise<ActiveTimer>,
    // Breaks, idle and the end of the day stop timers without any action on
    // this page; poll so the banner never claims a review that has stopped.
    refetchInterval: pollWhileHealthy(30_000),
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
}

/**
 * Shown on every page while the viewer's own review timer runs: which ticket,
 * how long, a way back to it and a way to pause it. Never shown from page
 * state; only when the backend reports a running REVIEWER clock.
 */
export function ActiveReviewBanner() {
  const qc = useQueryClient();
  const { data } = useActiveTimer();
  const review = data?.activeClock === 'REVIEWER_WORK' ? data.active : null;
  const ticket = review?.ticket ?? null;

  // Elapsed time ticks locally between polls, anchored to the server's value.
  const [anchor, setAnchor] = useState(() => ({ seconds: 0, at: Date.now() }));
  const [, setTick] = useState(0);
  useEffect(() => {
    setAnchor({ seconds: review?.elapsedSeconds ?? 0, at: Date.now() });
  }, [review?.elapsedSeconds, review?.startedAt]);
  useEffect(() => {
    if (!review) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [review]);

  const pause = useMutation({
    mutationFn: (id: string) => r(api.post(`/tickets/${id}/review/pause`, {})),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ACTIVE_TIMER_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ['ticket'] });
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['workday-today'] });
    },
  });

  if (!review || !ticket) return null;
  const elapsed = anchor.seconds + Math.floor((Date.now() - anchor.at) / 1000);

  return (
    <div role="status" aria-live="polite" style={BAR}>
      <ClipboardCheck size={20} strokeWidth={1.8} color="#E6C35C" aria-hidden="true" style={{ flex: 'none' }} />
      <span style={{ fontWeight: 700, minWidth: 0, overflowWrap: 'anywhere' }}>
        Reviewing {ticket.ticketId}
        <span style={{ fontWeight: 400, opacity: 0.7 }}> · {formatElapsed(elapsed)}</span>
      </span>
      <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Link href={`/tickets/${ticket.id}`} style={{ ...BUTTON, textDecoration: 'none' }}>
          Return to review
        </Link>
        <button
          type="button"
          style={{ ...GHOST, opacity: pause.isPending ? 0.5 : 1 }}
          disabled={pause.isPending}
          aria-busy={pause.isPending}
          onClick={() => pause.mutate(ticket.id)}
        >
          <Pause size={16} strokeWidth={1.8} aria-hidden="true" />
          {pause.isPending ? 'Pausing…' : 'Pause review'}
        </button>
      </span>
      {pause.isError && (
        <span style={{ color: '#FFFFFF', fontWeight: 600, flexBasis: '100%' }} role="alert">{(pause.error as any)?.message || 'Could not pause the review.'}</span>
      )}
    </div>
  );
}
