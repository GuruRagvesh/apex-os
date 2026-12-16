'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { celebrationFontClasses } from './celebration-fonts';
import s from './celebration-card.module.css';

export type WishKind = 'BIRTHDAY' | 'WORK_ANNIVERSARY';
export type WishCardStyle = 'beige' | 'mint' | 'amber' | 'lilac';

export const WISH_CARD_STYLES: { id: WishCardStyle; label: string }[] = [
  { id: 'beige', label: 'Beige and blue' },
  { id: 'mint', label: 'Mint green' },
  { id: 'amber', label: 'Warm amber' },
  { id: 'lilac', label: 'Soft lilac' },
];
export const WISH_MESSAGE_MAX = 200;

export type ReceivedCard = {
  id: string;
  kind: WishKind;
  cardStyle: string;
  message: string;
  sender: { id: string; name: string; photoUrl: string | null };
  seen: boolean;
};

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
}

/** What the card says when the sender writes nothing (the server uses the same words). */
export function defaultWish(kind: WishKind) {
  return kind === 'BIRTHDAY' ? 'Wishing you a wonderful day and a brilliant year ahead!' : 'Thank you for everything you bring to the team!';
}

/** The face of a personal card: the colleague's message, written to the person, signed by the sender. */
export function WishCardFace({ kind, cardStyle, to, message, from, fromPhoto }: {
  kind: WishKind;
  cardStyle: string;
  to: string;
  message: string;
  from: string;
  fromPhoto?: string | null;
}) {
  const style = WISH_CARD_STYLES.some((option) => option.id === cardStyle) ? cardStyle : 'beige';
  return (
    <div className={`${s.wishFace} ${s[`wish_${style}`]} ${celebrationFontClasses}`}>
      <p className={s.wishHeading}>{kind === 'BIRTHDAY' ? 'Happy birthday' : 'Happy work anniversary'}, {firstName(to)}</p>
      <p className={s.wishMessage}>{message.trim() || ' '}</p>
      <div className={s.wishFrom}>
        <span className={s.wishAvatar} aria-hidden="true">
          {fromPhoto ? <img src={fromPhoto} alt="" /> : initials(from)}
        </span>
        <span>From {from}</span>
      </div>
    </div>
  );
}

/** "Send wishes" on the reminder opens this: pick a card colour and write your own message. */
export function WishComposer({ kind, celebrantName, senderName, sending, onCancel, onSend }: {
  kind: WishKind;
  celebrantName: string;
  senderName: string;
  sending: boolean;
  onCancel: () => void;
  onSend: (card: { cardStyle: WishCardStyle; message: string }) => void;
}) {
  const [cardStyle, setCardStyle] = useState<WishCardStyle>('beige');
  const [message, setMessage] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.focus();
  }, []);

  return (
    <div className={s.composer}>
      <p className={s.composerTitle}>Your card for {celebrantName}</p>
      <WishCardFace kind={kind} cardStyle={cardStyle} to={celebrantName} message={message.trim() ? message : defaultWish(kind)} from={senderName} />
      <div className={s.swatches} role="radiogroup" aria-label="Card colour">
        {WISH_CARD_STYLES.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={cardStyle === option.id}
            aria-label={option.label}
            className={`${s.swatch} ${s[`wish_${option.id}`]} ${cardStyle === option.id ? s.swatchOn : ''}`}
            onClick={() => setCardStyle(option.id)}
          />
        ))}
      </div>
      <label className={s.messageLabel} htmlFor="celebration-wish-message">Your message</label>
      <textarea
        id="celebration-wish-message"
        ref={box}
        className={s.messageBox}
        value={message}
        maxLength={WISH_MESSAGE_MAX}
        rows={3}
        placeholder={`Write something for ${firstName(celebrantName)}`}
        onChange={(event) => setMessage(event.target.value)}
      />
      <p className={s.counter}>{message.length} / {WISH_MESSAGE_MAX}</p>
      <div className={s.actions}>
        <span className={s.queue}>Only {firstName(celebrantName)} can read it.</span>
        <button className={s.secondary} type="button" onClick={onCancel} disabled={sending}>Cancel</button>
        <button className={s.primary} type="button" onClick={() => onSend({ cardStyle, message: message.trim() })} disabled={sending}>
          {sending ? 'Sending…' : 'Send card'}
        </button>
      </div>
    </div>
  );
}

/** The person's own cards from colleagues, one at a time. Stays until closed with × or Esc. */
export function ReceivedCardsDialog({ cards, viewerName, onClose }: {
  cards: ReceivedCard[];
  viewerName: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const card = cards[Math.min(index, cards.length - 1)];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') setIndex((value) => Math.min(value + 1, cards.length - 1));
      if (event.key === 'ArrowLeft') setIndex((value) => Math.max(value - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cards.length, onClose]);

  if (!card) return null;
  const kindWord = cards.every((item) => item.kind === 'WORK_ANNIVERSARY') ? 'work anniversary' : 'birthday';
  const heading = cards.length === 1 ? `You have a ${kindWord} card` : `You have ${cards.length} ${kindWord} cards`;

  return (
    <ModalPortal>
      <div className={s.backdrop}>
        <section className={`${s.dialog} ${s.cardsDialog}`} role="dialog" aria-modal="true" aria-label={heading}>
          <button className={s.close} type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
          <p className={s.composerTitle}>{heading}</p>
          <WishCardFace
            kind={card.kind}
            cardStyle={card.cardStyle}
            to={viewerName}
            message={card.message}
            from={card.sender.name}
            fromPhoto={card.sender.photoUrl}
          />
          {cards.length > 1 ? (
          <div className={s.actions}>
              <span className={s.pager}>
                <button type="button" className={s.pageButton} onClick={() => setIndex(index - 1)} disabled={index === 0} aria-label="Previous card"><ChevronLeft size={18} /></button>
                <span>{index + 1} of {cards.length}</span>
                <button type="button" className={s.pageButton} onClick={() => setIndex(index + 1)} disabled={index >= cards.length - 1} aria-label="Next card"><ChevronRight size={18} /></button>
              </span>
          </div>
          ) : <div className={s.cardsEnd} />}
        </section>
      </div>
    </ModalPortal>
  );
}
