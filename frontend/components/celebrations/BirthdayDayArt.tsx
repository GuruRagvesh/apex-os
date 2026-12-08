'use client';

import s from './birthday-day.module.css';

/** Class names for a calendar day that is someone's birthday. */
export function birthdayDayClasses(keepOwnBorder: boolean) {
  return keepOwnBorder ? `${s.ring} ${s.ringOutside}` : `${s.ring} ${s.ringInside}`;
}

/**
 * The birthday marks for a calendar day, drawn as plain outline icons in flat colours (formal, not childish).
 * 7 Dec (owner): two separate icons. Balloons sit in the top-right corner and a gift in the bottom-right corner,
 * both larger, clear of the punch times. The gift is plain blue (box and its middle ribbon) with only the bow in red.
 */
export function BirthdayDayArt() {
  return (
    <>
      <svg className={s.balloons} viewBox="0 0 24 28" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M16 12.8c.6 1.8-.8 3-.4 4.8s.8 3-.2 5M8.5 16.6c-.6 1.6.8 2.8.3 4.4s-.8 2.6.2 4.4" stroke="#475467" strokeWidth="1.1" />
        <path d="M16 1.5c2.5 0 4.3 2 4.3 4.5 0 2.9-2.2 5.2-4.3 5.7-2.1-.5-4.3-2.8-4.3-5.7 0-2.5 1.8-4.5 4.3-4.5Z" stroke="#C2410C" />
        <path d="M15.4 11.8h1.2l-.6 1Z" stroke="#C2410C" strokeWidth="1.1" />
        <path d="M8.5 4c2.8 0 4.8 2.2 4.8 5 0 3.2-2.4 5.8-4.8 6.4-2.4-.6-4.8-3.2-4.8-6.4 0-2.8 2-5 4.8-5Z" stroke="#1D4ED8" fill="#fff" />
        <path d="M7.8 15.5h1.4l-.7 1.1Z" stroke="#1D4ED8" strokeWidth="1.1" />
      </svg>
      <svg className={s.gift} viewBox="0 0 24 24" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <rect x="3" y="9" width="18" height="4.5" rx="1" stroke="#1D4ED8" />
        <rect x="4.5" y="13.5" width="15" height="8.5" rx="1" stroke="#1D4ED8" />
        <path d="M12 9v13" stroke="#1D4ED8" />
        <path d="M12 9c-1.4-2.8-5.2-3.8-5.4-1.6-.1 1.6 2.9 1.9 5.4 1.6ZM12 9c1.4-2.8 5.2-3.8 5.4-1.6.1 1.6-2.9 1.9-5.4 1.6Z" stroke="#B91C1C" />
      </svg>
    </>
  );
}
