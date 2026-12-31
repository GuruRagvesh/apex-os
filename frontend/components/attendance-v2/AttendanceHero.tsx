'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { ClipboardCheck, History } from 'lucide-react';
import type { AttendanceSummaryV2 } from './my-attendance-v2-api';
import s from './my-attendance.module.css';

/**
 * My Attendance page hero (canvas page 21, boards 1, 5 and 9). Same sky as the Tickets /
 * Projects hero (DESIGN.md 7: `apex-page-hero`, #142A73 → #2A4DB0 → #2E7FC4 → #A9E5E3),
 * with a subtitle line and eight month tiles, so it is drawn here rather than by TicketsHero
 * (which has no subtitle, at most six tiles per row and no compact phone form).
 *
 * The tiles are the month summary; in Month mode a tile shows only those days in the calendar
 * (the same toggles as the old summary chips). In Year mode they show the year totals and do
 * not filter.
 */
export const HERO_TILES = [
  { key: 'present', label: 'Present', filter: 'Present', tone: 'var(--nm-green, #2E7D4F)' },
  { key: 'late', label: 'Late flags', short: 'Late', filter: 'Late / Short hours', tone: 'var(--nm-yellow, #977428)' },
  { key: 'halfDay', label: 'Half day', filter: 'Half day', tone: 'var(--nm-sky, #1F6FA8)' },
  { key: 'leave', label: 'Paid leave taken', short: 'Paid', filter: 'Approved leave', tone: 'var(--nm-blue, #18468B)' },
  { key: 'lwp', label: 'Unpaid leave', short: 'Unpaid', filter: 'Unpaid leave', tone: 'var(--nm-slate, #646C7C)' },
  { key: 'absent', label: 'Absent', filter: 'Absent', tone: 'var(--nm-red, #B91C1C)' },
  { key: 'holiday', label: 'Holidays', filter: 'Holiday', tone: 'var(--nm-yellow, #977428)' },
  { key: 'needsReview', label: 'Needs review', short: 'Review', filter: 'Needs review', tone: 'var(--nm-yellow, #977428)' },
] as const;

export function AttendanceHero({
  period,
  yearMode,
  summary,
  loading,
  activeFilter,
  onFilter,
  onOpenCorrections,
  leaveRequests,
}: {
  period: string | null;
  yearMode: boolean;
  summary?: AttendanceSummaryV2;
  loading: boolean;
  activeFilter: string | null;
  onFilter: (filter: string) => void;
  onOpenCorrections: () => void;
  /** Present only for Team Leads, Managers, Admin and Super Admin. */
  leaveRequests?: { count: number | null };
}) {
  return (
    <section className={`apex-page-hero ${s.hero}`} aria-labelledby="my-attendance-title">
      <div className={s.heroHead}>
        <div className={s.heroTitle}>
          <h1 id="my-attendance-title">My Attendance</h1>
          {/* The "<Month> · tap a tile…" line was removed (owner, 3 Dec); the calendar's
              MONTH picker shows the month; each tile's hover hint says it filters the calendar. */}
        </div>
        <div className={s.heroActions}>
          <button type="button" onClick={onOpenCorrections} aria-label="My corrections" title="My corrections">
            <History aria-hidden="true" /><span>My corrections</span>
          </button>
          {leaveRequests && (
            <Link
              href="/leave?tab=needs-action"
              aria-label={`Leave requests${typeof leaveRequests.count === 'number' ? `, ${leaveRequests.count} need action` : ''}`}
              title="Leave requests"
            >
              <ClipboardCheck aria-hidden="true" /><span>Leave requests</span>
              {typeof leaveRequests.count === 'number' && leaveRequests.count > 0 && (
                <b className={s.heroCount}>{leaveRequests.count > 99 ? '99+' : leaveRequests.count}</b>
              )}
            </Link>
          )}
        </div>
      </div>
      <div role="group" aria-label={yearMode ? 'Year totals' : 'Month summary'} aria-busy={loading} className={s.heroTiles}>
        {HERO_TILES.map(tile => {
          const value = summary?.[tile.key];
          const shown = loading || typeof value !== 'number' ? '—' : value;
          const content = (
            <>
              <i aria-hidden="true" className={s.heroTileDot} />
              {/* Phones show the short name so all eight fit in two rows of four (owner, 7 Dec). */}
              <span className={s.heroTileLabel}><span className={s.heroLabelLong}>{tile.label}</span><span className={s.heroLabelShort} aria-hidden="true">{'short' in tile ? tile.short : tile.label}</span></span>
              <strong>{shown}</strong>
            </>
          );
          const style = { '--tile-tone': tile.tone } as CSSProperties;
          return yearMode ? (
            <div key={tile.key} className={s.heroTile} style={style} title={tile.label}>{content}</div>
          ) : (
            <button
              key={tile.key}
              type="button"
              className={s.heroTile}
              style={style}
              aria-pressed={activeFilter === tile.filter}
              title={activeFilter === tile.filter ? 'Show all days' : `Show only ${tile.label.toLowerCase()} days in the calendar`}
              onClick={() => onFilter(tile.filter)}
            >{content}</button>
          );
        })}
      </div>
    </section>
  );
}
