'use client';

import type { CSSProperties } from 'react';
import { X } from 'lucide-react';
import type { MyAttendanceDayV2 } from './my-attendance-v2-api';
import { exceptionCopy, formatTime } from './status-presentation';
import { DAY_FILTERS, dayLook, isReviewDay, matchesDayFilter } from './day-look';
import s from './my-attendance.module.css';

/**
 * The month calendar, in the Home calendar's look (canvas page 21, board 1): ten filter chips on
 * one line, then day boxes tinted in the day's colour with a dot, "Weekly off" / the holiday
 * name, and punch in / out beside a thin line in that colour. Clicking a day opens its details.
 */
export function MonthCalendar({
  year,
  month,
  days,
  selectedDate,
  filter,
  onFilterChange,
  onSelect,
}: {
  year: number;
  month: number;
  days: MyAttendanceDayV2[];
  selectedDate: string | null;
  filter: string | null;
  onFilterChange: (filter: string | null) => void;
  onSelect: (date: string) => void;
}) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const size = Math.ceil((first.getUTCDay() + count) / 7) * 7;
  const byDate = new Map(days.map(day => [day.date, day]));
  const cells = Array.from(
    { length: size },
    (_, index) => new Date(Date.UTC(year, month - 1, 1 - first.getUTCDay() + index)),
  );

  return (
    <div className={s.monthCalendar}>
      <div className={s.legend} role="group" aria-label="Filter calendar by day type">
        {DAY_FILTERS.map(item => (
          <button
            key={item.label}
            type="button"
            aria-pressed={filter === item.label}
            onClick={() => onFilterChange(filter === item.label ? null : item.label)}
          >
            <i
              aria-hidden="true"
              data-review={item.label === 'Needs review' || undefined}
              style={{ background: item.color }}
            />
            {item.label}
          </button>
        ))}
        {filter && (
          <button type="button" className={s.clearFilter} onClick={() => onFilterChange(null)} aria-label="Clear filter">
            <X aria-hidden="true" />Clear
          </button>
        )}
      </div>

      <div className={s.calendarMain}>
        <div className={s.weekdays}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(label => <span key={label}>{label}</span>)}
        </div>
        <div className={s.calendarGrid}>
          {cells.map(date => {
            const key = date.toISOString().slice(0, 10);
            const day = byDate.get(key);
            if (date.getUTCMonth() !== month - 1) {
              return <div key={key} className={`${s.day} ${s.outsideDay} ${filter ? s.dimmedDay : ''}`} aria-hidden="true" />;
            }
            if (!day || day.isFuture) {
              const look = day ? dayLook(day) : null;
              return (
                <div
                  key={key}
                  className={`${s.day} ${filter ? s.dimmedDay : ''}`}
                  data-tone={look ? 'set' : undefined}
                  style={look ? ({ '--day-color': look.color } as CSSProperties) : undefined}
                  aria-label={`${key}, ${day?.isFuture ? 'future date' : 'no attendance result'}${look?.planned ? `, ${look.planned}` : ''}`}
                >
                  <span className={s.dayTop}><span className={s.dayNumber}>{date.getUTCDate()}</span></span>
                  {look?.planned && <span className={s.plannedLabel} data-holiday={day?.calendar?.status === 'HOLIDAY' || undefined}>{look.planned}</span>}
                </div>
              );
            }
            return (
              <DayCell
                key={key}
                day={day}
                selected={selectedDate === key}
                dimmed={filter !== null && !matchesDayFilter(day, filter)}
                onSelect={onSelect}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DayCell({
  day,
  selected,
  dimmed,
  onSelect,
}: {
  day: MyAttendanceDayV2;
  selected: boolean;
  dimmed: boolean;
  onSelect: (date: string) => void;
}) {
  const look = dayLook(day);
  const review = isReviewDay(day);
  const label = look?.label ?? 'No result';
  const secondary = getSecondaryLabels(day, review).filter(value => value !== label);
  const description = `${label}${secondary.length ? `, ${secondary.join(', ')}` : ''}`;

  return (
    <button
      type="button"
      onClick={() => onSelect(day.date)}
      className={[
        s.day,
        dimmed ? s.dimmedDay : '',
        day.isToday ? s.todayDay : '',
        selected ? s.selectedDay : '',
      ].join(' ')}
      data-tone={look ? (look.review && look.label === 'Needs review' ? 'review' : 'set') : undefined}
      style={look ? ({ '--day-color': look.color } as CSSProperties) : undefined}
      title={description}
      aria-label={`${day.date}, ${description}`}
      aria-current={day.isToday ? 'date' : undefined}
      aria-pressed={selected}
    >
      <span className={s.dayTop}>
        <span className={s.dayNumber}>{Number(day.date.slice(8))}</span>
        {look && <i className={s.statusDot} data-review={review || undefined} aria-hidden="true" />}
      </span>
      {look?.planned && (
        <span className={s.plannedLabel} data-holiday={look.label.startsWith('Holiday') || undefined}>{look.planned}</span>
      )}
      {day.punchInAt ? (
        <span className={s.punchTimes}>
          <span aria-label={`Punch in ${formatTime(day.punchInAt)}`}>{formatTime(day.punchInAt)}<small className={s.punchTag} aria-hidden="true">in</small></span>
          <span
            className={!day.punchOutAt && day.isInProgress ? s.punchWorking : s.punchOut}
            aria-label={day.punchOutAt ? `Punch out ${formatTime(day.punchOutAt)}` : day.isInProgress ? 'Still working' : 'Not punched out'}
          >
            {day.punchOutAt ? formatTime(day.punchOutAt) : day.isInProgress ? 'Working' : '—'}
            <small className={s.punchTag} aria-hidden="true">out</small>
          </span>
        </span>
      ) : null}
    </button>
  );
}

function getSecondaryLabels(day: MyAttendanceDayV2, review: boolean): string[] {
  const labels: string[] = [];
  if (day.modifiers.includes('REGULARIZED')) labels.push('Regularized');
  if (day.modifiers.includes('LATE_EXEMPTED')) labels.push('Exempted');
  if (day.modifiers.includes('WORKED_ON_HOLIDAY') || day.modifiers.includes('WORKED_ON_WEEKLY_OFF')) labels.push('Worked');
  if (review) labels.push(day.exceptions[0] ? exceptionCopy(day.exceptions[0]).title : 'Needs review');
  return labels;
}
