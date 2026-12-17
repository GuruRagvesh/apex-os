'use client';

// Small shared pieces of the Tickets page. Styles: an element carries the
// People, Attendance and Tickets classes of the same design name (tx), so the
// design's selectors port unchanged and the shared design-system rules are
// reused, not copied.
import type { ReactNode } from 'react';
import p from '@/components/hr-management/people/people.module.css';
import a from '@/components/hr-management/attendance/attendance.module.css';
import t from './tickets.module.css';
import { tipText, useCountUp, useTip } from '@/components/hr-management/people/people-ui';
import { DASH } from './tickets-query';

const P = p as Record<string, string>;
const A = a as Record<string, string>;
const T = t as Record<string, string>;

/** The People, Attendance and Tickets classes for each design class name, joined. Falsy names are skipped. */
export function tx(...names: Array<string | false | null | undefined>): string {
  return names
    .filter((n): n is string => !!n)
    .map((n) => [P[n], A[n], T[n]].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ');
}

/** A number counted up from the previous value (design count()), or "—" for null. */
export function Count({ value, format }: { value: number | null | undefined; format: (v: number) => string }) {
  const v = useCountUp(value ?? null);
  return <>{v == null ? DASH : format(v)}</>;
}

/** The design's empty box. */
export function Empty({ text = 'No data for these filters', h = 150 }: { text?: string; h?: number }) {
  return <div className={tx('empty')} style={{ minHeight: h }}>{text}</div>;
}

/** A KPI card (k2): label, value with its small picture, and a sub-line. The whole card shows the tip. */
/** A KPI card's hover box: its title and what it means. The card adds its figures line. */
export type KpiTip = { title: string; text: ReactNode };
export const tipOf = (title: string, text: ReactNode): KpiTip => ({ title, text });

/** The hover box: title, then the figures line (when there is one), then what the card means. As on the Assets and Attendance KPI cards. */
export function kpiTipBody(tip: KpiTip, sub: ReactNode) {
  return tipText(tip.title, <>{sub ? <><span data-kpi-sub="">{sub}</span><br /></> : null}{tip.text}</>);
}

/** A KPI card shows only its name, number and small picture; the figures line that sat under the number is in the hover box. */
export function KpiCard({ label, tip, bad, value, viz, sub }: { label: string; tip: KpiTip; bad?: boolean; value: ReactNode; viz?: ReactNode; sub: ReactNode }) {
  const tipProps = useTip();
  return (
    <div className={tx('kc', 'k2', bad && 'bad')} tabIndex={0} {...tipProps(kpiTipBody(tip, sub))}>
      <div className={tx('kl')}>{label}</div>
      <div className={tx('kr')}>
        <div className={tx('kv', 'num')}>{value}</div>
        <div className={tx('kvz')}>{viz}</div>
      </div>
    </div>
  );
}

export function KpiGroup({ title, d, children }: { title: string; d: number; children: ReactNode }) {
  return (
    <div className={tx('kgp')} style={{ ['--d' as string]: d }}>
      <div className={tx('kgh')}><i />{title}</div>
      <div className={tx('kgi')}>{children}</div>
    </div>
  );
}

/** "Sec" heading between groups of cards. */
export function Sec({ title, right }: { title: string; right: ReactNode }) {
  return (
    <div className={tx('sec')}>
      <h2>{title}</h2>
      <span>{right}</span>
    </div>
  );
}

/** Initials for the avatar circle. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

// ── icons (from the design) ──────────────────────────────────────────────────
export const IconBars = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7" /></svg>;
export const IconWarn = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></svg>;
export const IconPeople = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.3-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c2 .6 3.1 2.4 3.5 5.4" /></svg>
);
export const IconTick = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>;
