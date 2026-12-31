'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, History, RefreshCw } from 'lucide-react';
import { useAuthStore } from '@apex/core-identity';
import { leaveApi } from '@apex/workforce-leave/api';
import { getMyAttendanceTodayV2, getMyAttendanceV2 } from './my-attendance-v2-api';
import { getMyRegularizations, stageLabel } from '../attendance/regularization-api';
import { monthLabel } from './status-presentation';
import { financialYearTitle } from './insights-presentation';
import { AttendanceDialog } from './AttendanceDialog';
import { DayDetailDrawer } from './DayDetailDrawer';
import { CorrectionDialog } from './CorrectionDialog';
import { TodaySummaryCard } from './TodaySummaryCard';
import { AttendanceHero } from './AttendanceHero';
import { LeaveBox } from './AttendanceSideBoxes';
import { AttendanceCalendarSection, useAnnualAttendance, type CalendarScope } from './AttendanceCalendarSection';
import s from './my-attendance.module.css';

/**
 * My Attendance (canvas page 21, board 1): the blue hero with the month tiles, then Today beside
 * Leave, then the attendance calendar.
 * Day details, corrections and every rule are unchanged.
 */
export function MyAttendanceV2() {
  const [month, setMonth] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [calendarScope, setCalendarScope] = useState<CalendarScope>('month');
  const [filter, setFilter] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [correctionDate, setCorrectionDate] = useState<string | null>(null);
  const [correctionsOpen, setCorrectionsOpen] = useState(false);
  const user = useAuthStore(state => state.user);
  const role = typeof user?.role === 'string' ? user.role : user?.role?.name;
  const canReviewLeave = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(role ?? '');

  const overview = useQuery({
    queryKey: ['my-attendance-v2', month],
    queryFn: () => getMyAttendanceV2(month ?? undefined),
    retry: false,
  });
  // The Today card has its own request so it shows before the month is evaluated.
  // Its key sits under 'my-attendance-v2', so every existing refresh of that key reaches it.
  const todayQuery = useQuery({
    queryKey: ['my-attendance-v2', 'today'],
    queryFn: getMyAttendanceTodayV2,
    retry: false,
  });
  const today = todayQuery.data ?? overview.data?.today;
  const corrections = useQuery({
    queryKey: ['my-regularizations'],
    queryFn: getMyRegularizations,
    enabled: correctionsOpen,
    retry: false,
  });
  // Same request (and cache key) as the Leave page's "Needs Action" count.
  const leaveStats = useQuery({
    queryKey: ['leave', 'stats', user?.id ?? 'anonymous', role ?? ''],
    queryFn: () => leaveApi.getStats() as Promise<{ pending?: number } | null>,
    enabled: !!user && canReviewLeave,
    retry: false,
  });
  const { financialYear, effectiveScope, annual } = useAnnualAttendance(overview.data, calendarScope);

  const seed = useMemo(
    () => overview.data?.month.days.find(day => day.date === selectedDate),
    [overview.data, selectedDate],
  );
  const displayedMonth = overview.data
    ? `${overview.data.month.year}-${String(overview.data.month.month).padStart(2, '0')}`
    : month;
  const yearMode = effectiveScope === 'year';
  const period = yearMode && financialYear
    ? financialYearTitle(financialYear)
    : overview.data
      ? monthLabel(overview.data.month.year, overview.data.month.month)
      : displayedMonth ? monthLabel(Number(displayedMonth.slice(0, 4)), Number(displayedMonth.slice(5, 7))) : null;
  const pendingLeave = leaveStats.data?.pending;

  const openDay = (date: string, correction = false) => {
    if (correction) {
      setDrawerOpen(false);
      setCorrectionDate(date);
      return;
    }
    setCorrectionDate(null);
    setSelectedDate(date);
    setDrawerOpen(true);
  };

  return (
    <div className={`apex-tickets apex-green-section ${s.page}`}>
      <AttendanceHero
        period={period}
        yearMode={yearMode}
        summary={yearMode ? annual.data?.summary : overview.data?.month.summary}
        loading={yearMode ? annual.isPending : overview.isPending}
        activeFilter={filter}
        onFilter={value => setFilter(current => (current === value ? null : value))}
        onOpenCorrections={() => setCorrectionsOpen(true)}
        leaveRequests={canReviewLeave
          ? { count: typeof pendingLeave === 'number' && Number.isFinite(pendingLeave) ? pendingLeave : null }
          : undefined}
      />

      <div className={s.columns}>
        <div className={s.column}>
          {today ? (
            <TodaySummaryCard
              today={today}
              onViewDetails={() => openDay(today.date)}
              onRequestCorrection={() => openDay(today.date, true)}
            />
          ) : !overview.isError && (todayQuery.isLoading || overview.isLoading) ? (
            <BoxSkeleton label="Loading today" />
          ) : null}
          {/* Needs a second look removed (owner, 5 Dec): the same days show on the calendar as Needs review. */}
        </div>
        <div className={s.column}>
          <LeaveBox />
          {/* Upcoming holidays removed (owner, 3 Dec); holidays still show on the calendar. */}
        </div>
      </div>

      {overview.isError ? (
        <div role="alert" className={`${s.box} ${s.errorState}`}>
          <AlertCircle aria-hidden="true" />
          <strong>Your attendance could not be loaded</strong>
          <p>This view is unavailable. No attendance value has been replaced with zero.</p>
          <button type="button" className={s.outlineButton} onClick={() => overview.refetch()}>
            <RefreshCw aria-hidden="true" />Try again
          </button>
        </div>
      ) : overview.isLoading ? (
        <div className={s.box} aria-label="Loading attendance calendar" aria-busy="true">
          <div className={`${s.skeleton} ${s.skeletonLine}`} style={{ width: '30%' }} />
          <div className={`${s.skeleton} ${s.calendarSkeleton}`} />
        </div>
      ) : overview.data ? (
        <AttendanceCalendarSection
          overview={overview.data}
          month={displayedMonth as string}
          scope={calendarScope}
          selectedDate={selectedDate}
          filter={filter}
          onFilterChange={setFilter}
          onScopeChange={setCalendarScope}
          onMonthChange={setMonth}
          onSelect={openDay}
        />
      ) : null}

      {correctionsOpen && (
        <AttendanceDialog title="My Corrections" onClose={() => setCorrectionsOpen(false)} dismissPolicy="informational">
          <div className={s.correctionList}>
            {corrections.isError ? (
              <p role="alert">Correction requests could not be loaded. <button onClick={() => corrections.refetch()}>Try again</button></p>
            ) : corrections.isPending ? (
              <p>Loading correction requests…</p>
            ) : corrections.data?.length ? (
              [...corrections.data].sort((a, b) => b.date.localeCompare(a.date)).map(request => (
                <button key={request.id} onClick={() => {
                  setCorrectionsOpen(false);
                  requestAnimationFrame(() => openDay(request.date.slice(0, 10)));
                }}>
                  <span><strong>{request.date.slice(0, 10)}</strong><small>{request.reason || 'Attendance correction'}</small></span>
                  <span data-status={/REJECT/.test(request.status) ? 'rejected' : request.status === 'APPROVED' || request.status === 'HR_APPROVED' ? 'approved' : 'waiting'}>{stageLabel(request.status)}</span>
                </button>
              ))
            ) : (
              <p className={s.emptyNote}><History aria-hidden="true" />No correction requests yet</p>
            )}
          </div>
        </AttendanceDialog>
      )}

      {correctionDate && <CorrectionDialog date={correctionDate} onClose={() => setCorrectionDate(null)} />}
      <DayDetailDrawer
        date={selectedDate}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        seed={seed}
        onRequestCorrection={date => openDay(date, true)}
      />
    </div>
  );
}

function BoxSkeleton({ label }: { label: string }) {
  return (
    <div className={s.box} aria-label={label} aria-busy="true">
      <div className={`${s.skeleton} ${s.skeletonLine}`} style={{ width: '40%' }} />
      <div className={`${s.skeleton} ${s.skeletonLine}`} style={{ width: '90%' }} />
      <div className={`${s.skeleton} ${s.skeletonLine}`} style={{ width: '75%' }} />
      <div className={`${s.skeleton} ${s.skeletonBlock}`} />
    </div>
  );
}
