'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

/**
 * The small "i" at the top right of a tile or card. Its one-line explanation
 * shows on mouse hover, on keyboard focus and on tap (touch screens); Escape,
 * leaving it or tapping elsewhere closes it. The text is also the button's
 * description, so a screen reader reads it without opening anything.
 */
export function InfoTip({ text, about }: { text: string; about: string }) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [tapped, setTapped] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (hover || focus || tapped) && !dismissed;
  const tipRef = useRef<HTMLSpanElement>(null);
  // Opens to the left by default; flips to the right when that would cross
  // the left edge of the page's content area (the first tile in a row).
  const [toRight, setToRight] = useState(false);

  useLayoutEffect(() => {
    if (!open || !tipRef.current || !ref.current) return;
    const area = ref.current.closest('main') ?? document.body;
    const anchor = ref.current.getBoundingClientRect();
    const width = tipRef.current.offsetWidth;
    setToRight(anchor.right + 8 - width < area.getBoundingClientRect().left + 8);
  }, [open]);

  useEffect(() => {
    if (!tapped) return;
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setTapped(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [tapped]);

  return (
    <span
      ref={ref}
      className="relative inline-flex flex-none"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        setDismissed(false);
      }}
    >
      <button
        type="button"
        aria-label={`About ${about}`}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => {
          setDismissed(false);
          setTapped((v) => !v);
        }}
        onFocus={() => setFocus(true)}
        onBlur={() => {
          setFocus(false);
          setTapped(false);
          setDismissed(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setDismissed(true);
            setTapped(false);
          }
        }}
        className="inline-grid h-4 w-4 cursor-help place-items-center rounded-full border border-[var(--text-tertiary)] text-[10px] font-bold leading-none text-apex-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
      >
        i
      </button>
      <span
        ref={tipRef}
        id={id}
        role="tooltip"
        className={`pointer-events-none absolute bottom-6 ${toRight ? 'left-[-8px]' : 'right-[-8px]'} z-20 w-56 rounded-control bg-[var(--text-primary)] px-3 py-2 text-left text-xs font-medium normal-case leading-4 tracking-normal text-[var(--surface-card)] shadow-[var(--shadow-card)] ${open ? 'block' : 'hidden'}`}
      >
        {text}
      </span>
    </span>
  );
}
