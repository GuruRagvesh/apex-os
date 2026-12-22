'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Phone, UsersRound } from 'lucide-react';
import { pollWhileHealthy } from '@apex/shared-auth';
import { workdayApi } from '@/lib/api';
import { MeetingChooser, QuickMeetingCountBadge, useQuickMeetingAttention } from './meeting-button-kit';
import { meetingOverlayKey, showMeetingOverlay, useHiddenMeetingId } from './meeting-overlay-store';
import { useStartCall } from './start-call';
import styles from './workday-action-buttons.module.css';

const PUNCH_IN_FIRST = 'Punch in from the Apex Home page first';

/**
 * Meeting and Call only (owner, 19 Dec 2026, Sales dashboard). The workday is started, paused and ended on the Apex Home page; these
 * two buttons unlock once that workday is running (status WORKING) and use the same meeting chooser and call tracking as the Home
 * page's HeroQuickActions, through the shared `workday-today` query. No timings are shown here.
 */
export function WorkdayActionButtons({ className = '' }: { className?: string }) {
  const queryClient = useQueryClient();
  const { data: today } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    refetchInterval: pollWhileHealthy(60000),
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const [meetingOpen, setMeetingOpen] = useState(false);
  const quickMeetings = useQuickMeetingAttention();
  const hiddenMeetingId = useHiddenMeetingId();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workday-today'] });
  const { startCall, starting: startingCall } = useStartCall(() => { void refresh(); });

  const working = (today as any)?.session?.status === 'WORKING';
  const openBreak = (today as any)?.session?.breakLogs?.find((entry: any) => !entry.endAt) ?? null;
  // A meeting moved to the background ("Back to Apex") can be reopened from here, as on the Home page.
  const overlayKey = meetingOverlayKey(openBreak);
  const meetingLive = Boolean(overlayKey) && hiddenMeetingId === overlayKey;
  const meetingEnabled = working || meetingLive || quickMeetings.count > 0;

  const onMeeting = () => {
    if (meetingLive) { showMeetingOverlay(); return; }
    setMeetingOpen(true);
  };

  return (
    <>
      <div className={`${styles.actions} ${className}`} role="group" aria-label="Workday actions">
        {/* Call first, then Meeting (owner, 19 Dec 2026). */}
        <button
          type="button"
          onClick={() => void startCall()}
          disabled={!working || startingCall}
          title={working ? 'Start a tracked call' : PUNCH_IN_FIRST}
          className={`${styles.action} ${styles.call}`}
        >
          <Phone size={16} aria-hidden="true" />{startingCall ? 'Starting…' : 'Call'}
        </button>
        <button
          type="button"
          onClick={onMeeting}
          disabled={!meetingEnabled}
          title={meetingLive ? 'Meeting in progress. Click to return to it' : working ? 'Start a tracked meeting' : PUNCH_IN_FIRST}
          className={`relative ${styles.action} ${styles.meeting} ${quickMeetings.pulseClass ?? ''}`}
        >
          <UsersRound size={16} aria-hidden="true" />{meetingLive ? 'In meeting' : 'Meeting'}<QuickMeetingCountBadge count={quickMeetings.count} />
        </button>
      </div>
      {meetingOpen && (
        <MeetingChooser
          onClose={() => setMeetingOpen(false)}
          onStarted={() => { setMeetingOpen(false); void refresh(); }}
          canStartNew={working}
        />
      )}
    </>
  );
}
