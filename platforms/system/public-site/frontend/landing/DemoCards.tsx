'use client';

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import { DEMOS } from './content';
import { DemoTabs, TABS } from './DemoTabs';
import { useInView, useReducedMotion } from './hooks';
import { C } from './theme';
import s from './landing.module.css';

// A deck of four photo cards that run in from the side. The section stays in place for a short scroll
// while the cards take turns standing out. A card turns over only when the mouse rests on it (or
// the keyboard reaches it), and a click opens its demo in a dialog.

const HEADER = 64;

export type DeckCard = { key: string; name: string; demo: number; front: ReactNode; back: ReactNode };

/** `name` is what a card is called for screen readers, `demo` the tab it opens. */
export function CardDeck({ head, cards, className = '' }: { head: ReactNode; cards: DeckCard[]; className?: string }) {
  const still = useReducedMotion();
  const [track, near] = useInView<HTMLDivElement>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [list, arrived] = useInView<HTMLUListElement>('0px 0px -45% 0px');
  // They run in once, and again only after the whole section has been out of sight.
  const [ranIn, setRanIn] = useState(false);
  if (ranIn ? !near && !arrived : arrived) setRanIn(!ranIn);
  const [turn, setTurn] = useState(-1);
  const [picked, setPicked] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [flipped, setFlipped] = useState<number | null>(null);
  const over = useRef<number | null>(null);
  const wait = useRef(0);
  const on = picked ?? (still ? -1 : turn);

  // Waiting a moment both ways keeps cards still while the mouse just passes over them.
  const pick = (i: number) => {
    if (over.current === i) return;
    over.current = i;
    setPicked(i);
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setFlipped(i), 200);
  };
  const leave = () => {
    over.current = null;
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => { setPicked(null); setFlipped(null); }, 300);
  };
  useEffect(() => () => window.clearTimeout(wait.current), []);

  useEffect(() => {
    if (still) return;
    let last = -1;
    const read = () => {
      const el = track.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const room = r.height - (window.innerHeight - HEADER);
      // Only where the section is long enough to stay in place.
      const at = room > window.innerHeight / 2 ? ((HEADER - r.top) / room) * cards.length : -1;
      // A little past the border before the turn changes, so it never flickers there.
      if (last < 0 ? at < 0.2 : at > last - 0.15 && at < last + 1.15) return;
      last = at < 0 ? -1 : Math.min(cards.length - 1, Math.floor(at));
      setTurn(last);
      // Scrolling on takes over from a resting mouse.
      over.current = null;
      window.clearTimeout(wait.current);
      setPicked(null);
      setFlipped(null);
    };
    read();
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    return () => {
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
    };
  }, [still, track, cards.length]);

  // The page behind the dialog stays where it is, without shifting sideways.
  const isOpen = open !== null;
  useEffect(() => {
    if (!isOpen) return;
    const { style } = document.documentElement;
    const bar = window.innerWidth - document.documentElement.clientWidth;
    style.overflow = 'hidden';
    style.paddingRight = `${bar}px`;
    return () => {
      style.overflow = '';
      style.paddingRight = '';
    };
  }, [isOpen]);

  const show = (demo: number, e: MouseEvent<HTMLElement>) => {
    const d = dialog.current;
    if (!d) return;
    // The dialog grows out of the card that was clicked.
    const r = e.currentTarget.getBoundingClientRect();
    d.style.setProperty('--from-x', `${r.left + r.width / 2 - window.innerWidth / 2}px`);
    d.style.setProperty('--from-y', `${r.top + r.height / 2 - window.innerHeight / 2}px`);
    setOpen(demo);
    if (d.showModal) d.showModal();
    else d.setAttribute('open', '');
  };
  const close = () => {
    const d = dialog.current;
    if (d?.close) d.close();
    else d?.removeAttribute('open');
    setOpen(null);
  };

  return (
    <div ref={track} className={`${s.demoTrack} ${className}`} data-still={still}>
      <div className={s.demoPin}>
        {head}

        <ul ref={list} className={s.demoCards} data-in={ranIn} data-any={on >= 0}>
          {cards.map(({ key, name, demo, front, back }, i) => (
            <li
              key={key}
              data-on={i === on}
              data-flipped={i === flipped}
              style={{ '--i': i } as CSSProperties}
              onPointerMove={(e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) pick(i); }}
              onPointerLeave={leave}
            >
              <button
                type="button"
                aria-label={name}
                aria-haspopup="dialog"
                className={s.demoCard}
                onClick={(e) => show(demo, e)}
                onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) pick(i); }}
                onBlur={leave}
              >
                <span className={s.demoFlip}>
                  {front}
                  {back}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <dialog
        ref={dialog}
        aria-label="Try the demo"
        className={s.demoDialog}
        style={{ backgroundColor: C.page, color: C.ink }}
        onCancel={(e) => { e.preventDefault(); close(); }}
        // The browser reports a close a little late: by then the next demo may already be open.
        onClose={() => { if (!dialog.current?.open) setOpen(null); }}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      >
        {open !== null && (
          <div className={s.demoInside}>
            <button type="button" aria-label="Close the demo" onClick={close} className={`${s.demoClose} ${s.btnGlass}`}><X size={18} aria-hidden /></button>
            <DemoTabs active={open} onChange={setOpen} />
          </div>
        )}
      </dialog>
    </div>
  );
}

/** The Workspace cards: one per demo, its photo in full on the front. */
export function DemoCards() {
  return (
    <CardDeck
      head={(
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: C.brand }}>{DEMOS.eyebrow}</p>
          <h2 className={s.demoTitle} style={{ color: C.ink }}>{DEMOS.title}</h2>
          <p className="mt-3 text-base" style={{ color: C.inkSoft }}>{DEMOS.note}</p>
        </div>
      )}
      cards={TABS.map(({ key, label, icon: Icon, title, line, chips }, i) => ({
        key,
        name: `${label}: ${title} Try the demo`,
        demo: i,
        front: (
          <span className={s.demoFront}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/brand/demos/${key}.webp`} alt="" loading="lazy" draggable={false} />
            <span className={s.demoIcon}><Icon size={20} aria-hidden /></span>
            <span className={s.demoWords}><b>{label}</b><span>{title}</span></span>
          </span>
        ),
        back: (
          <span className={s.demoBack} style={{ color: C.ink }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/brand/demos/${key}.webp`} alt="" loading="lazy" draggable={false} />
            <span className={s.demoFacts}>
              <b>{label}</b>
              <span className={s.demoLine} style={{ color: C.inkSoft }}>{line}</span>
              {chips.map((c) => <span key={c} className={s.demoFact}><Check size={16} strokeWidth={3} color={C.brand} aria-hidden /> {c}</span>)}
              <span className={s.demoTry}>Try the demo <ArrowRight size={16} aria-hidden /></span>
            </span>
          </span>
        ),
      }))}
    />
  );
}
