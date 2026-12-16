'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { celebrationsApi, workdayApi } from '@/lib/api';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { pollWhileHealthy } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { CelebrationCard } from './CelebrationCard';
import { ReceivedCardsDialog, WishComposer, type ReceivedCard, type WishCardStyle } from './WishCards';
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
  /** The viewer already sent this person a card today. */
  wishSent?: boolean;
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
 * As soon as work starts: the birthday or work anniversary person gets their own card; everyone else
 * gets the reminder card with a button to send wishes. One card at a time, the viewer's own first.
 */
export function BirthdayCelebrationCenter() {
  const queryClient = useQueryClient();
  const [closing, setClosing] = useState(false);
  const [sendingWish, setSendingWish] = useState(false);
  const [composing, setComposing] = useState(false);
  const viewerName = useAuthStore((state) => state.user?.name?.trim() ?? '');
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

  const sendWish = async (card: { cardStyle: WishCardStyle; message: string }) => {
    if (!entry || entry.isViewer || sendingWish) return;
    setSendingWish(true);
    try {
      if (entry.kind === 'BIRTHDAY') await celebrationsApi.sendBirthdayWish(entry.id, card);
      else await celebrationsApi.sendAnniversaryWish(entry.id, card);
      toast.success(`Your card was sent to ${entry.name}.`);
      setComposing(false);
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || 'Your wishes could not be sent.');
    } finally {
      setSendingWish(false);
    }
  };

  useEffect(() => { setComposing(false); }, [entry?.id, entry?.kind]);

  useEffect(() => {
    if (!open || composing) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') void close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, composing, entry?.id, entry?.kind]);

  if (!open || !entry) return <MyCardsCenter workHasStarted={workHasStarted} viewerName={viewerName} />;

  return (
    <CelebrationDialog
      entry={entry}
      card={cardFor(entry)}
      businessDate={celebrations.data?.businessDate ?? ''}
      more={waiting.length - 1}
      closing={closing}
      sendingWish={sendingWish}
      onClose={() => void close()}
      onSendWish={() => setComposing(true)}
      composer={composing ? (
        <WishComposer
          kind={entry.kind}
          celebrantName={entry.name}
          senderName={viewerName || 'You'}
          sending={sendingWish}
          onCancel={() => setComposing(false)}
          onSend={(card) => void sendWish(card)}
        />
      ) : null}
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
  /** When set, the write-a-card box replaces the reminder card. */
  composer?: React.ReactNode;
};

/** The pop-up itself: the card, a round ×, and for everyone else "Not now" / "Send wishes". */
export function CelebrationDialog({ entry, card, businessDate, more, closing, sendingWish, onClose, onSendWish, composer }: DialogProps) {
  const heading = entry.isViewer
    ? (entry.kind === 'BIRTHDAY' ? `Happy birthday, ${entry.name}` : `Happy work anniversary, ${entry.name}`)
    : (entry.kind === 'BIRTHDAY' ? `${entry.name}’s birthday is today` : `${entry.name}’s work anniversary is today`);

  return (
    <ModalPortal>
      {/* Stays until the person closes it (×, Esc, Not now or Send wishes); a click outside does nothing. */}
      <div className={s.backdrop}>
        <section key={`${entry.kind}:${entry.id}:${entry.isViewer}`} className={s.dialog} role="dialog" aria-modal="true" aria-label={heading}>
          <button className={s.close} type="button" onClick={onClose} aria-label="Close" disabled={closing}><X size={18} /></button>
          {composer ?? (<>
          <CelebrationCard
            card={card}
            name={entry.name}
            years={entry.years}
            photoUrl={entry.photoUrl}
            wishSeed={`${entry.kind}:${entry.id}:${businessDate}`}
          />
          {!entry.isViewer && !composer && (
            <div className={s.actions}>
              {more > 0 && <span className={s.queue}>{more} more {more === 1 ? 'celebration' : 'celebrations'} today</span>}
              <button className={s.secondary} type="button" onClick={onClose} disabled={closing || sendingWish}>Not now</button>
              <button className={s.primary} type="button" onClick={onSendWish} disabled={sendingWish || closing}>
                {sendingWish ? 'Sending…' : 'Send wishes'}
              </button>
            </div>
          )}
          </>)}
        </section>
      </div>
    </ModalPortal>
  );
}

type MyCards = { businessDate: string; cards: ReceivedCard[] };

/**
 * The birthday or work anniversary person's own cards from colleagues. Pops up (after any
 * celebration pop-up) as soon as work starts and whenever new cards arrive; it stays until closed.
 * The bell's "sent you a card" notification opens it again with all of today's cards.
 */
function MyCardsCenter({ workHasStarted, viewerName }: { workHasStarted: boolean; viewerName: string }) {
  const queryClient = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const [closedIds, setClosedIds] = useState<string[]>([]);
  const myCards = useQuery({
    queryKey: ['celebration-cards-mine'],
    queryFn: () => celebrationsApi.getMyCards() as Promise<MyCards>,
    enabled: workHasStarted || showAll,
    refetchInterval: workHasStarted ? pollWhileHealthy(120_000) : false,
    staleTime: 30_000,
  });
  const all = myCards.data?.cards ?? [];
  const unseen = all.filter((card) => !card.seen && !closedIds.includes(card.id));
  const cards = showAll ? all : unseen;
  const open = cards.length > 0 && (showAll || workHasStarted);

  const openAll = useCallback(() => { setShowAll(true); void myCards.refetch(); }, [myCards]);

  const close = async () => {
    const ids = cards.map((card) => card.id);
    setShowAll(false);
    setClosedIds((current) => [...new Set([...current, ...ids])]);
    if (ids.some((id) => all.find((card) => card.id === id && !card.seen))) {
      await celebrationsApi.markCardsSeen(ids).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['celebration-cards-mine'] });
    }
  };

  return (
    <>
      <Suspense fallback={null}><OpenCardsFromLink onOpen={openAll} /></Suspense>
      {open && <ReceivedCardsDialog cards={cards} viewerName={viewerName || 'you'} onClose={() => void close()} />}
    </>
  );
}

/** The notification link /dashboard?celebration-cards=open opens all of today's cards, then tidies the address. */
function OpenCardsFromLink({ onOpen }: { onOpen: () => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const wanted = params.get('celebration-cards') === 'open';
  useEffect(() => {
    if (!wanted) return;
    onOpen();
    const rest = new URLSearchParams(params.toString());
    rest.delete('celebration-cards');
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [wanted, onOpen, params, pathname, router]);
  return null;
}
