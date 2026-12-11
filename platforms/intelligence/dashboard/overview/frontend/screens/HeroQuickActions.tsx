'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Coffee, Phone, UsersRound } from 'lucide-react';
import { BreakModal } from '@/components/workday/BreakModal';
import { MeetingChooser, QuickMeetingCountBadge, useQuickMeetingAttention } from '@/components/workday/meeting-button-kit';
import { meetingOverlayKey, showMeetingOverlay, useHiddenMeetingId } from '@/components/workday/meeting-overlay-store';
import { workdayApi } from '@/lib/api';
import { useStartCall } from '@/components/workday/start-call';

type PauseType = 'break' | 'meeting' | null;

/** Break, Meeting and Call (owner, 8 Dec 2026), on the greeting line. Quick access lives in the top bar (QuickAccessTopbar). */
export function HeroQuickActions() {
  const queryClient = useQueryClient();
  const { data: workday } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    staleTime: 0,
  });
  const [pauseType, setPauseType] = useState<PauseType>(null);
  const hiddenMeetingId = useHiddenMeetingId();
  // Quick meetings still waiting for their details: a count on the Meeting button, which pulses until all are filled.
  const quickMeetings = useQuickMeetingAttention();

  const closePause = () => setPauseType(null);
  const canStartPause = (workday as any)?.session?.status === 'WORKING';
  // Before the workday starts, Break and Meeting are hidden so Start Work is the first action.
  const notStarted = workday !== undefined && !(workday as any)?.session;
  const openBreak = (workday as any)?.session?.breakLogs?.find((entry: any) => !entry.endAt) ?? null;
  // "Back to Apex" was chosen: the meeting is still running, so the button turns red and pulses.
  // Quick meetings can be hidden too (owner, 2026-11-26).
  const overlayKey = meetingOverlayKey(openBreak);
  const meetingLive = Boolean(overlayKey) && hiddenMeetingId === overlayKey;
  const onPauseStarted = () => {
    closePause();
    queryClient.invalidateQueries({ queryKey: ['workday-today'] });
  };
  const { startCall, starting: startingCall } = useStartCall();
  const onMeetingButton = () => {
    if (meetingLive) { showMeetingOverlay(); return; }
    setPauseType('meeting');
  };

  return <>
    {!(notStarted && !meetingLive) && <div className="apex-hero-quick-actions max-sm:order-2" aria-label="Quick workday actions">
      <button type="button" onClick={() => setPauseType('break')} disabled={!canStartPause} title={canStartPause ? 'Start a tracked break' : 'Start work to take a tracked break'} className="apex-hero-quick-action apex-hero-quick-action-break"><Coffee size={18} aria-hidden="true" />Break</button>
      <button type="button" onClick={onMeetingButton} disabled={!canStartPause && !meetingLive && !quickMeetings.count} title={meetingLive ? 'Meeting in progress. Click to return to it' : canStartPause ? 'Start a tracked meeting' : 'Start work to begin a meeting'} className={`relative apex-hero-quick-action apex-hero-quick-action-meeting${meetingLive ? ' apex-hero-quick-action-meeting-live' : ''}${quickMeetings.pulseClass ? ` ${quickMeetings.pulseClass}` : ''}`} aria-live="polite"><UsersRound size={18} aria-hidden="true" />{meetingLive ? 'In meeting' : 'Meeting'}<QuickMeetingCountBadge count={quickMeetings.count} /></button>
      <button type="button" onClick={() => void startCall()} disabled={!canStartPause || startingCall} title={canStartPause ? 'Start a tracked call' : 'Start work to take a tracked call'} className="apex-hero-quick-action apex-hero-quick-action-call"><Phone size={18} aria-hidden="true" />Call</button>
    </div>}

    {pauseType === 'break' && <BreakModal onClose={closePause} onBreakStarted={onPauseStarted} />}
    {pauseType === 'meeting' && <MeetingChooser onClose={closePause} onStarted={onPauseStarted} canStartNew={canStartPause} />}
  </>;
}
