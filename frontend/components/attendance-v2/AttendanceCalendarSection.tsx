'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import type { MyAttendanceOverviewV2 } from './my-attendance-v2-api';
import { getMyAttendanceFiscalYear } from './my-attendance-v2-api';
import { monthLabel } from './status-presentation';
import { usableFinancialYear, type FinancialYearShape } from './financial-year';
import { financialYearTitle } from './insights-presentation';
import { MonthCalendar } from './MonthCalendar';
import s from './my-attendance.module.css';

export type CalendarScope = 'month' | 'year';

/**
 * The financial-year view's data. Used by the calendar box and the page hero (year totals);
 * both share one cached request.
 */
export function useAnnualAttendance(overview: MyAttendanceOverviewV2 | undefined, scope: CalendarScope) {
  const financialYear = usableFinancialYear(overview?.financialYear);
  const effectiveScope: CalendarScope = financialYear ? scope : 'month';
  const annual = useQuery({
    queryKey: ['my-attendance-v2-fiscal-year', financialYear?.label ?? 'unavailable'],
    queryFn: () => getMyAttendanceFiscalYear(financialYear!.label),
    enabled: effectiveScope === 'year' && financialYear !== null,
    staleTime: 60_000,
    retry: false,
  });
  return { financialYear, effectiveScope, annual };
}

export function AttendanceCalendarSection({
  overview,
  month,
  scope,
  selectedDate,
  filter,
  onFilterChange,
  onScopeChange,
  onMonthChange,
  onSelect,
}: {
  overview: MyAttendanceOverviewV2;
  month: string;
  scope: CalendarScope;
  selectedDate: string | null;
  filter: string | null;
  onFilterChange: (filter: string | null) => void;
  onScopeChange: (scope: CalendarScope) => void;
  onMonthChange: (month: string) => void;
  onSelect: (date: string) => void;
}) {
  const { financialYear, effectiveScope, annual } = useAnnualAttendance(overview, scope);
  const currentMonth = overview.today.date.slice(0, 7);

  return (
    <section className={`${s.box} ${s.calendarBox}`} aria-labelledby="attendance-calendar-title">
      <h2 id="attendance-calendar-title" className={s.boxTitle}>Attendance calendar</h2>
      <div className={s.calendarControls}>
        {effectiveScope === 'month' ? (
          <MonthPicker selected={month} maxMonth={currentMonth} onSelect={onMonthChange} />
        ) : (
          <FinancialYearPicker financialYear={financialYear!} today={overview.today.date} onSelect={onMonthChange} />
        )}
        <div className={s.segmented} role="group" aria-label="Attendance period">
          <button type="button" aria-pressed={effectiveScope === 'month'} onClick={() => onScopeChange('month')}>Month</button>
          <button type="button" aria-pressed={effectiveScope === 'year'} disabled={!financialYear} onClick={() => onScopeChange('year')}>Year</button>
        </div>
      </div>

      {effectiveScope === 'month' ? (
        <MonthCalendar
          year={overview.month.year}
          month={overview.month.month}
          days={overview.month.days}
          selectedDate={selectedDate}
          filter={filter}
          onFilterChange={onFilterChange}
          onSelect={onSelect}
        />
      ) : annual.isPending ? (
        <div className={s.yearGrid} aria-label="Loading the financial year" aria-busy="true">
          {Array.from({ length: 12 }, (_, index) => <div key={index} className={`${s.skeleton} ${s.yearSkeleton}`} aria-hidden="true" />)}
        </div>
      ) : annual.isError ? (
        <div className={s.inlineError} role="alert">
          <AlertCircle aria-hidden="true" />
          <span>The financial-year view could not be loaded.</span>
          <button type="button" className={s.outlineButton} onClick={() => annual.refetch()}><RefreshCw aria-hidden="true" />Try again</button>
        </div>
      ) : annual.data ? (
        <div className={s.yearGrid} aria-label={`Financial year ${annual.data.financialYear.label}`}>
          {annual.data.months.map(period => {
            const key = `${period.year}-${String(period.month).padStart(2, '0')}`;
            const upcoming = key > currentMonth;
            const { summary } = period;
            return (
              <button
                key={key}
                type="button"
                className={s.yearCard}
                data-upcoming={upcoming || undefined}
                onClick={() => {
                  onMonthChange(key);
                  onScopeChange('month');
                }}
              >
                <span className={s.yearCardHeading}>
                  <strong>{monthLabel(period.year, period.month).replace(/^(\w{3})\w*/, '$1')}</strong>
                  <small>{upcoming ? 'Upcoming' : `${summary.recordedDays} recorded`}</small>
                </span>
                {upcoming ? (
                  <span className={s.upcomingMonth}>Attendance not evaluated</span>
                ) : (
                  <>
                    <span className={s.yearCardNumbers}>
                      <span><b data-tone="present">{summary.present}</b> Present</span>
                      <span><b data-tone="leave">{summary.leave}</b> Leave</span>
                      <span><b data-tone="review">{summary.needsReview}</b> Review</span>
                    </span>
                    <span className={s.yearDistribution} aria-hidden="true">
                      <i data-tone="present" style={{ flex: summary.present }} />
                      <i data-tone="leave" style={{ flex: summary.leave }} />
                      <i data-tone="review" style={{ flex: summary.needsReview }} />
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Closes the picker on Escape or a click outside it. */
function usePopover() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  return { ref, open, setOpen };
}

/** Home's "MONTH November 2026 ⌄" picker, a size up. Months after the current one are off. */
function MonthPicker({ selected, maxMonth, onSelect }: { selected: string; maxMonth: string; onSelect: (month: string) => void }) {
  const { ref, open, setOpen } = usePopover();
  const [visibleYear, setVisibleYear] = useState(() => Number(selected.slice(0, 4)));
  const maxYear = Number(maxMonth.slice(0, 4));
  useEffect(() => { if (open) setVisibleYear(Number(selected.slice(0, 4))); }, [open, selected]);

  return (
    <div ref={ref} className={s.pickerWrap}>
      <button
        type="button"
        className={s.picker}
        onClick={() => setOpen(value => !value)}
        aria-label="Select attendance month"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={s.pickerLabel}>Month</span>
        <span className={s.pickerValue}>{monthLabel(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)))}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className={s.pickerPopover} role="dialog" aria-label="Choose month">
          <div className={s.pickerHead}>
            <button type="button" onClick={() => setVisibleYear(year => year - 1)} aria-label="Previous year"><ChevronLeft aria-hidden="true" /></button>
            <strong>{visibleYear}</strong>
            <button type="button" onClick={() => setVisibleYear(year => year + 1)} disabled={visibleYear >= maxYear} aria-label="Next year"><ChevronRight aria-hidden="true" /></button>
          </div>
          <div className={s.pickerGrid}>
            {MONTH_NAMES.map((name, index) => {
              const value = `${visibleYear}-${String(index + 1).padStart(2, '0')}`;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={value > maxMonth}
                  aria-pressed={value === selected}
                  data-current={value === maxMonth || undefined}
                  onClick={() => { onSelect(value); setOpen(false); }}
                >{name}</button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Year mode: the same picker shows the financial year. It lists six years at a time (the
 * arrows page back); a year that has not started yet is off, as the old › arrow was.
 */
function FinancialYearPicker({ financialYear, today, onSelect }: {
  financialYear: FinancialYearShape;
  today: string;
  onSelect: (month: string) => void;
}) {
  const { ref, open, setOpen } = usePopover();
  const startMonth = financialYear.startMonth;
  const currentStart = Number(today.slice(5, 7)) >= startMonth ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const [pageEnd, setPageEnd] = useState(currentStart);
  useEffect(() => {
    if (open) setPageEnd(financialYear.startYear > currentStart - 6 ? currentStart : financialYear.startYear);
  }, [open, financialYear.startYear, currentStart]);
  const years = Array.from({ length: 6 }, (_, index) => pageEnd - 5 + index);
  const span = financialYear.endYear - financialYear.startYear;

  return (
    <div ref={ref} className={s.pickerWrap}>
      <button
        type="button"
        className={s.picker}
        onClick={() => setOpen(value => !value)}
        aria-label="Select financial year"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={s.pickerLabel}>Year</span>
        <span className={s.pickerValue}>{financialYearTitle(financialYear)}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div className={s.pickerPopover} role="dialog" aria-label="Choose financial year">
          <div className={s.pickerHead}>
            <button type="button" onClick={() => setPageEnd(year => year - 6)} aria-label="Earlier financial years"><ChevronLeft aria-hidden="true" /></button>
            <strong>{`${years[0]}–${years[5] + span}`}</strong>
            <button type="button" onClick={() => setPageEnd(year => year + 6)} disabled={pageEnd >= currentStart} aria-label="Later financial years"><ChevronRight aria-hidden="true" /></button>
          </div>
          <div className={`${s.pickerGrid} ${s.pickerGridWide}`}>
            {years.map(year => (
              <button
                key={year}
                type="button"
                disabled={year > currentStart}
                aria-pressed={year === financialYear.startYear}
                data-current={year === currentStart || undefined}
                onClick={() => { onSelect(`${year}-${String(startMonth).padStart(2, '0')}`); setOpen(false); }}
              >{financialYearTitle({ startYear: year, endYear: year + span })}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
