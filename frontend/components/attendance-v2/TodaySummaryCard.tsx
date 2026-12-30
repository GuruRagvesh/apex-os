'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Eye,
  FilePenLine,
  Gift,
  Info,
  Minus,
  Play,
  Plane,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { BannerTone, MyAttendanceTodayV2 } from './my-attendance-v2-api';
import { formatMinutesOrUnknown, formatTime, isUnavailable } from './status-presentation';
import { dayLook } from './day-look';
import s from './today-card.module.css';

/**
 * Today (canvas page 21, boards 1–2): the date, its status, presence progress, Worked · Required
 * presence · Presence remaining · First punch, the server's note, and the actions. Sessions,
 * breaks and evidence live in the day panel so the same figure is never shown twice.
 */
export function TodaySummaryCard({
  today,
  onViewDetails,
  onRequestCorrection,
}: {
  today: MyAttendanceTodayV2;
  onViewDetails: () => void;
  onRequestCorrection?: () => void;
}) {
  const status = todayStatus(today);
  const date = new Date(today.date + 'T12:00:00Z');
  const percentage = isUnavailable(today, 'presenceProgressPercent') ? null : today.presenceProgressPercent;
  const clamped = percentage === null ? null : Math.max(0, Math.min(100, percentage));
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
  const longDate = `${part({ weekday: 'long' })}, ${part({ day: 'numeric' })} ${part({ month: 'long' })} ${part({ year: 'numeric' })}`;
  const figure = (field: string, value: number | null) => (isUnavailable(today, field) ? '—' : formatMinutesOrUnknown(value));
  // While the workday runs there is no note (owner, 3 Dec); otherwise the server's banner.
  const note = today.isInProgress ? null : today.banner;
  const startWork = canStartWork(today);
  const StatusIcon = status.icon;

  return (
    <section className={s.card} aria-labelledby="today-title">
      <div className={s.head}>
        <div className={s.titleBlock}>
          <h2 id="today-title">Today</h2>
          <p>{longDate}</p>
        </div>
        <div className={s.statusBlock}>
          <span className={s.badge} style={{ '--tone': status.color } as CSSProperties}>
            <StatusIcon aria-hidden="true" className={today.isInProgress ? s.spin : undefined} />
            {status.label}
          </span>
          <small>{todayStatusNote(today)}</small>
        </div>
      </div>

      <div className={s.progress}>
        <div className={s.progressHead}>
          <span>Presence progress</span>
          <strong>{clamped === null ? 'Unavailable' : `${clamped}%`}</strong>
        </div>
        {clamped !== null && (
          <div
            className={s.track}
            role="progressbar"
            aria-label="Presence against today’s requirement"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clamped}
          >
            <span style={{ width: `${clamped}%` }} />
          </div>
        )}
      </div>

      <dl className={s.metrics}>
        <div><dt>Worked</dt><dd><Clock3 aria-hidden="true" />{figure('workedMinutes', today.workedMinutes)}</dd></div>
        <div><dt>Required presence</dt><dd><Clock3 aria-hidden="true" />{figure('requiredMinutes', today.requiredMinutes)}</dd></div>
        <div><dt>Presence remaining</dt><dd><Clock3 aria-hidden="true" />{figure('presenceRemainingMinutes', today.presenceRemainingMinutes)}</dd></div>
        <div><dt>First punch</dt><dd><Clock3 aria-hidden="true" />{isUnavailable(today, 'firstPunchAt') ? '—' : formatTime(today.firstPunchAt)}</dd></div>
      </dl>

      {note && (
        <p role="status" className={s.note} data-tone={NOTE_TONE[note.tone] ?? 'blue'}>
          <Info aria-hidden="true" /><span><b>{note.title}.</b> {note.detail}</span>
        </p>
      )}

      <div className={s.actions}>
        {/* Start work itself runs on Home (WorkdayBar owns the punch photo and location); this only takes you there. */}
        {startWork && (
          <Link href="/dashboard" className={s.primary}>
            <Play aria-hidden="true" />Start work
          </Link>
        )}
        <button type="button" className={startWork ? s.secondary : s.primary} onClick={onViewDetails}>
          <Eye aria-hidden="true" />View day details
        </button>
        {onRequestCorrection && today.correctionAllowed && (
          <button type="button" className={s.secondary} onClick={onRequestCorrection}>
            <FilePenLine aria-hidden="true" />Request correction
          </button>
        )}
      </div>
    </section>
  );
}

const NOTE_TONE: Record<BannerTone, string> = { INFO: 'blue', ATTENTION: 'yellow', NEUTRAL: 'grey', POSITIVE: 'green' };

/**
 * Today shows Working or Not evaluated, never Absent while it can change. The
 * server already withholds an unsettled Absent for today (my-attendance-v2
 * contract), so a day without a result here is simply not evaluated yet.
 */
function todayStatus(today: MyAttendanceTodayV2): { label: string; color: string; icon: LucideIcon } {
  if (today.isInProgress) return { label: 'Working', color: 'var(--nm-link, #18468B)', icon: CircleDashed };
  if (today.outcome === null) return { label: 'Not evaluated', color: 'var(--nm-grey, #646C7C)', icon: CircleDashed };
  const look = dayLook(today);
  const label = look?.label ?? 'Not evaluated';
  const icon = today.outcome === 'HOLIDAY' ? Gift
    : today.outcome === 'WEEKLY_OFF' || today.outcome === 'EXEMPT' ? Minus
    : today.outcome === 'ABSENT' ? XCircle
    : today.outcome === 'LEAVE' || today.outcome === 'LWP' ? Plane
    : look?.label === 'Needs review' ? AlertTriangle
    : label === 'Present' || label === 'Regularized' ? CheckCircle2
    : Clock3;
  return { label, color: look?.color ?? 'var(--nm-grey, #646C7C)', icon };
}

/** Not started yet on a working day: no punch, not open, and no leave, holiday or off result. */
function canStartWork(today: MyAttendanceTodayV2): boolean {
  return !today.isInProgress && !today.firstPunchAt && today.outcome === null && !today.isFuture;
}

function todayStatusNote(today: MyAttendanceTodayV2): string {
  if (today.isInProgress) return 'In progress';
  if (today.outcome === null) return 'No punch yet';
  return today.finalStatusAvailable && today.evaluationState === 'FINALIZED' ? 'Final' : 'May still change';
}
