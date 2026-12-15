'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { celebrationsApi, workdayApi } from '@/lib/api';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { pollWhileHealthy } from '@apex/shared-auth';
import { CelebrationCard } from './CelebrationCard';
import type { CardId } from './celebration-cards';
import s from './celebration-card.module.css';

export type Celebration = {
  kind: 'BIRTHDAY' | 'WORK_ANNIVERSARY';
  id: string;
  name: string;
  photoUrl: string | null;
  department: string | null;
  isViewer: boolean;
  acknowledged: boolean;
  years?: number;
  /** Chosen by the server: the person's own card, or "reminder" for everyone else. */
  card: string;
};

type TodayCelebrations = { businessDate: string; people: Celebration[] };

const OWN_CARDS: ReadonlySet<string> = new Set<CardId>(['beige-blue', 'watercolour-floral', 'sage-gold', 'brown-typographic', 'brown-watercolour', 'purple-floral']);

function cardFor(entry: Celebration): CardId {
  if (entry.isViewer && OWN_CARDS.has(entry.card)) return entry.card as CardId;
  if (entry.isViewer) return entry.kind === 'BIRTHDAY' ? 'beige-blue' : 'brown-watercolour';
  return entry.kind === 'BIRTHDAY' ? 'birthday-reminder' : 'anniversary-reminder';
}

/**
 * After punch-in: the birthday or work anniversary person gets their own card; everyone else
 * gets the reminder card with a button to send wishes. One card at a time, the viewer's own first.
 */
export function BirthdayCelebrationCenter() {
  const queryClient = useQueryClient();
  const [closing, setClosing] = useState(false);
  const [sendingWish, setSendingWish] = useState(false);
  const { data: workday } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    refetchInterval: pollWhileHealthy(60_000),
    staleTime: 0,
  });
  const status = (workday as any)?.session?.status;
  const workHasStarted = status === 'WORKING' || status === 'ON_BREAK';
  const celebrations = useQuery({
    queryKey: ['birthday-celebrations-today'],
    queryFn: () => celebrationsApi.getBirthdaysToday() as Promise<TodayCelebrations>,
    enabled: workHasStarted,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const waiting = useMemo(() => {
    const open = celebrations.data?.people.filter((entry) => !entry.acknowledged) ?? [];
    return [...open.filter((entry) => entry.isViewer), ...open.filter((entry) => !entry.isViewer)];
  }, [celebrations.data]);
  const entry = waiting[0] ?? null;
  const open = workHasStarted && !!entry && !closing;

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['birthday-celebrations-today'] }),
    queryClient.invalidateQueries({ queryKey: ['notifications-count'] }),
    queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  ]);

  const close = async () => {
    if (!entry || closing) return;
    setClosing(true);
    try {
      if (entry.kind === 'BIRTHDAY') await celebrationsApi.acknowledgeBirthdays([entry.id]);
      else await celebrationsApi.acknowledgeAnniversaries([entry.id]);
      await refresh();
    } finally {
      setClosing(false);
    }
  };

  const sendWish = async () => {
    if (!entry || entry.isViewer || sendingWish) return;
    setSendingWish(true);
    try {
      if (entry.kind === 'BIRTHDAY') await celebrationsApi.sendBirthdayWish(entry.id);
      else await celebrationsApi.sendAnniversaryWish(entry.id);
      toast.success(`Your wishes were sent to ${entry.name}.`);
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || 'Your wishes could not be sent.');
    } finally {
      setSendingWish(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') void close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, entry?.id, entry?.kind]);

  if (!open || !entry) return null;

  return (
    <CelebrationDialog
      entry={entry}
      card={cardFor(entry)}
      businessDate={celebrations.data?.businessDate ?? ''}
      more={waiting.length - 1}
      closing={closing}
      sendingWish={sendingWish}
      onClose={() => void close()}
      onSendWish={() => void sendWish()}
    />
  );
}

type DialogProps = {
  entry: Celebration;
  card: CardId;
  businessDate: string;
  more: number;
  closing: boolean;
  sendingWish: boolean;
  onClose: () => void;
  onSendWish: () => void;
};

/** The pop-up itself: the card, a round ×, and for everyone else "Not now" / "Send wishes". */
export function CelebrationDialog({ entry, card, businessDate, more, closing, sendingWish, onClose, onSendWish }: DialogProps) {
  const heading = entry.isViewer
    ? (entry.kind === 'BIRTHDAY' ? `Happy birthday, ${entry.name}` : `Happy work anniversary, ${entry.name}`)
    : (entry.kind === 'BIRTHDAY' ? `${entry.name}’s birthday is today` : `${entry.name}’s work anniversary is today`);

  return (
    <ModalPortal>
      <div className={s.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <section key={`${entry.kind}:${entry.id}:${entry.isViewer}`} className={s.dialog} role="dialog" aria-modal="true" aria-label={heading}>
          <button className={s.close} type="button" onClick={onClose} aria-label="Close" disabled={closing}><X size={18} /></button>
          <CelebrationCard
            card={card}
            name={entry.name}
            years={entry.years}
            photoUrl={entry.photoUrl}
            wishSeed={`${entry.kind}:${entry.id}:${businessDate}`}
          />
          {!entry.isViewer && (
            <div className={s.actions}>
              {more > 0 && <span className={s.queue}>{more} more {more === 1 ? 'celebration' : 'celebrations'} today</span>}
              <button className={s.secondary} type="button" onClick={onClose} disabled={closing || sendingWish}>Not now</button>
              <button className={s.primary} type="button" onClick={onSendWish} disabled={sendingWish || closing}>
                {sendingWish ? 'Sending…' : 'Send wishes'}
              </button>
            </div>
          )}
        </section>
      </div>
    </ModalPortal>
  );
}
