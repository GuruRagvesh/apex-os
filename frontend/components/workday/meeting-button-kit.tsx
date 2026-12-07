'use client';

/**
 * Everything a Meeting button needs, in one place: the chooser it opens, and the
 * quick meetings still waiting for their details — a count on the button and a
 * pulse that keeps going until every one is filled in (owner, 2026-11-26).
 * Planned meetings are not counted; only quick ones need details afterwards.
 *
 * The Home dashboard reaches all of this through this one entry, so it does not
 * borrow three separate workday files.
 */
import { usePendingQuickMeetings } from './quick-meeting-store';
import styles from './quick-meeting.module.css';

export { MeetingChooser } from './MeetingChooser';

/** How many quick meetings need details, and the pulse class while any do. */
export function useQuickMeetingAttention() {
  const count = usePendingQuickMeetings().length;
  return { count, pulseClass: count > 0 ? styles.pulse : '' };
}

/** Small red number on the corner of a Meeting button (the button needs `relative`). */
export function QuickMeetingCountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  const label = `${count} quick meeting${count === 1 ? '' : 's'} need${count === 1 ? 's' : ''} details`;
  return (
    <span
      title={label}
      aria-label={label}
      className="pointer-events-none absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#B91C1C] px-1 text-[11px] font-bold leading-none text-white ring-2 ring-[var(--surface-card)]"
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}
