'use client';

// Small shared pieces of the Team page. An element carries the People,
// Attendance, Tickets, Workday and Team classes of the same design name (tm),
// so the design's selectors port unchanged and nothing is copied.
import type { ReactNode } from 'react';
import { useTip } from '@/components/hr-management/people/people-ui';
import t from './team.module.css';
import { wx } from '../workday/workday-ui';
import type { DailyStatus } from './team-types';

const T = t as Record<string, string>;

/** wx() plus the Team module's class of each name. Falsy names are skipped. */
/** The Team search box: part of a person's name, any case. An empty search matches everyone. */
export function nameMatches(name: string | null | undefined, q: string): boolean {
  const t = q.trim().toLocaleLowerCase();
  return !t || (name ?? '').toLocaleLowerCase().includes(t);
}

export function tm(...names: Array<string | false | null | undefined>): string {
  return names
    .filter((n): n is string => !!n)
    .map((n) => [wx(n), T[n]].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ');
}

/**
 * A KPI card. Copied from workday-kpis.tsx (not exported there) with the
 * design's red state (bad) added: the card turns red only when the owner's
 * threshold is crossed.
 */
export function KpiCard({ label, tip, value, viz, sub, bad }: { label: ReactNode; tip: ReactNode; value: ReactNode; viz?: ReactNode; sub: ReactNode; bad?: boolean }) {
  const tipProps = useTip();
  return (
    <div className={tm('kc', 'k2', bad && 'bad')} tabIndex={0} {...tipProps(tip)}>
      <div className={tm('kl')}>{label}</div>
      <div className={tm('kr')}>
        <div className={tm('kv', 'num')}>{value}</div>
        <div className={tm('kvz')}>{viz}</div>
      </div>
      <div className={tm('ks')}>{sub}</div>
    </div>
  );
}

export function Now({ label }: { label: string }) {
  return <>{label}<span className={tm('nowb')}>Now</span></>;
}

/** HR Management -> Attendance's words for each daily status, with the design's chip shade. */
export const ATTENDANCE: Record<DailyStatus | 'none', { label: string; shade: '' | 'd' | 'g' | 'r' }> = {
  in: { label: 'In', shade: '' },
  lt: { label: 'Late', shade: 'd' },
  lv: { label: 'On leave', shade: 'g' },
  ab: { label: 'No-show', shade: 'd' },
  mp: { label: 'Missing punch-out', shade: 'd' },
  off: { label: 'Off', shade: 'g' },
  chk: { label: 'Checking', shade: 'g' },
  none: { label: 'Attendance not recorded', shade: 'g' },
};

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return { wd: WEEKDAY[d.getUTCDay()], n: d.getUTCDate(), m: MONTH[d.getUTCMonth()] };
};

/** "Mon 30 Nov". */
export function dayName(day: string): string {
  const p = parts(day);
  return `${p.wd} ${p.n} ${p.m}`;
}

/** The design's Next leave words: "On leave till Tue 1 Dec", "Thu 3 – Fri 4 Dec", "Wed 9 Dec". */
export function leaveWords(leave: { from: string; to: string } | null, today: string): string {
  if (!leave) return '—';
  if (leave.from <= today) return `On leave till ${dayName(leave.to)}`;
  if (leave.from === leave.to) return dayName(leave.from);
  const a = parts(leave.from);
  const b = parts(leave.to);
  return a.m === b.m && leave.from.slice(0, 4) === leave.to.slice(0, 4) ? `${a.wd} ${a.n} – ${dayName(leave.to)}` : `${dayName(leave.from)} – ${dayName(leave.to)}`;
}

/** "3:40 pm" in the company time zone. */
export function timeOfDay(iso: string, timeZone = 'Asia/Kolkata'): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).replace(/\s?(AM|PM)$/i, (m) => ` ${m.trim().toLowerCase()}`);
}
