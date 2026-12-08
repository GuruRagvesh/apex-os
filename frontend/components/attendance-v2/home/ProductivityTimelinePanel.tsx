'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@apex/core-identity';
import { workdayApi } from '@/lib/api';
import { useActiveViewDepartment } from '../../layout/DefaultDepartment';
import {
  ChevronDown, ChevronLeft, ChevronRight, Clock3, ExternalLink,
  Search, Users, X,
} from 'lucide-react';
import s from './productivity-timeline.module.css';

type SegmentType = 'TICKET' | 'REWORK' | 'OPEN' | 'REVIEW_WAIT' | 'COMPLETED' | 'OVERDUE_EXECUTION' | 'OVERDUE_REVIEW' | 'BREAK' | 'MEETING' | 'UNDEFINED';
type TimelinePerson = {
  id: string; name: string; photoUrl?: string | null; avatar?: string | null;
  role: { name: string }; department?: { id: string; name: string } | null;
};
type TimelineSegment = {
  id: string; type: SegmentType; label: string; startAt: string; endAt: string;
  startMinute: number; endMinute: number; durationSeconds: number;
  continuesBefore: boolean; continuesAfter: boolean;
  ticketDbId?: string; ticketId?: string; ticketTitle?: string; ticketStatus?: string; ticketStage?: string;
  projectName?: string | null; taskTypeName?: string | null; benchmarkMinutes?: number | null;
  blockedReason?: string | null;
  overdueReason?: 'EXECUTION_DELAY' | 'REVIEW_DELAY'; breakType?: string; meetingTopic?: string | null;
};
type TimelineDay = {
  date: string; dayNumber: number; weekday: string; attendanceStatus: string | null; evaluationState: string | null;
  segments: TimelineSegment[];
  kpis: { productiveSeconds: number; meetingSeconds: number; breakSeconds: number; undefinedSeconds: number; sessionCount: number; ticketsTouched: number; ticketsCompleted: number };
};
type TimelineData = {
  identity: { id: string; name: string; role: string; department: { id: string; name: string } | null };
  month: string; timezone: string; rangePages: { from: number; to: number }[]; days: TimelineDay[];
  ledger: { productiveSeconds: number; meetingSeconds: number; breakSeconds: number; undefinedSeconds: number; sessionCount: number; ticketsTouched: number; ticketsCompleted: number; executionOverdueTickets: number; reviewOverdueTickets: number; overlappingTickets: number; blockedTickets: number };
  ticketAnalysis: { ticketDbId: string; ticketId: string; title: string; seconds: number; benchmarkMinutes: number | null; actualMinutes: number; varianceMinutes: number | null; comparison: string }[];
};

const FILTERS: { type: SegmentType; label: string; color: string }[] = [
  { type: 'OPEN', label: 'Open · not started', color: '#9aaac0' },
  { type: 'TICKET', label: 'In progress', color: '#1677c8' },
  { type: 'REVIEW_WAIT', label: 'Under review', color: '#f1b62b' },
  { type: 'REWORK', label: 'Rework in progress', color: '#d45aa6' },
  { type: 'COMPLETED', label: 'Completed', color: '#22a06b' },
  { type: 'MEETING', label: 'Meeting', color: '#7857d8' },
  { type: 'BREAK', label: 'Break', color: '#f28c28' },
  { type: 'UNDEFINED', label: 'Untracked time', color: '#98a2b3' },
];
const OVERDUE_FILTERS: { type: SegmentType; label: string; color: string }[] = [
  { type: 'OVERDUE_REVIEW', label: 'Review overdue', color: '#a91f3d' },
  { type: 'OVERDUE_EXECUTION', label: 'User overdue', color: '#df3d55' },
];
const ALL_ACTIVITY_FILTERS = [...FILTERS, ...OVERDUE_FILTERS];
const TICKET_COLORS = ['#1677c8', '#079c91', '#5b66d6', '#2a9c54', '#0d89b7'];
const SEGMENT_HEIGHT = 25;
const SEGMENT_LANE_STEP = 31;
const SEGMENT_TOP = 11;
const DEFAULT_VIEW_START = 510;
const DEFAULT_VIEW_END = 1170;
const WINDOW_SEGMENT_TYPES = new Set<SegmentType>(['TICKET', 'REWORK', 'MEETING', 'BREAK', 'UNDEFINED']);

function currentMonth() {
  const value = new Date();
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
}
function initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase(); }
function PersonAvatar({ name, src }: { name: string; src?: string | null }) {
  return <span className={s.avatar}><span aria-hidden="true">{initials(name)}</span>{src && <img src={src} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}</span>;
}
function duration(totalSeconds: number) {
  if (!totalSeconds) return '0m';
  const minutes = Math.round(totalSeconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
function minuteClock(minute: number) {
  const hours = Math.floor(minute / 60) % 24;
  const minutes = minute % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}
function minuteInput(minute: number) {
  if (minute >= 1440) return '00:00';
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
function parseMinute(value: string) { const [hours, minutes] = value.split(':').map(Number); return hours * 60 + minutes; }
function dateAndMinuteInZone(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return { date: `${part('year')}-${part('month')}-${part('day')}`, minute: Number(part('hour')) * 60 + Number(part('minute')) };
}
function recordedTimelineWindow(days: TimelineDay[]): [number, number] {
  const recorded = days.flatMap((day) => day.segments).filter((segment) =>
    WINDOW_SEGMENT_TYPES.has(segment.type) && segment.endMinute > segment.startMinute);
  if (!recorded.length) return [DEFAULT_VIEW_START, DEFAULT_VIEW_END];
  const earliest = Math.max(0, Math.floor(Math.min(...recorded.map((segment) => segment.startMinute)) / 30) * 30);
  const latest = Math.min(1440, Math.ceil(Math.max(...recorded.map((segment) => segment.endMinute)) / 30) * 30);
  return [earliest, Math.max(earliest + 30, latest)];
}
function selectedRangeLabel(selected: number[], totalDays: number) {
  if (!selected.length) return 'No dates selected';
  if (selected.length === totalDays) return `All ${totalDays} days`;
  const ranges: string[] = [];
  let start = selected[0];
  let previous = selected[0];
  for (let index = 1; index <= selected.length; index += 1) {
    const current = selected[index];
    if (current !== previous + 1) {
      ranges.push(start === previous ? String(start) : `${start}–${previous}`);
      start = current;
    }
    previous = current;
  }
  return `${selected.length} day${selected.length === 1 ? '' : 's'} · ${ranges.join(', ')}`;
}
function clock(value: string) {
  return new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}
function segmentDisplayLabel(segment: TimelineSegment) {
  if (segment.type === 'BREAK') return `Break · ${clock(segment.startAt)}–${clock(segment.endAt)}`;
  if (segment.ticketId) return `${segment.ticketId} · ${stageLabel(segment.type)}`;
  return stageLabel(segment.type);
}
function opensTicket(segment: TimelineSegment) {
  return !!segment.ticketDbId && !['BREAK', 'MEETING', 'UNDEFINED'].includes(segment.type);
}
function stageLabel(type: SegmentType) {
  const labels: Record<SegmentType, string> = {
    OPEN: 'Open · not started',
    TICKET: 'In progress',
    REWORK: 'Rework in progress',
    REVIEW_WAIT: 'Under review',
    COMPLETED: 'Completed',
    OVERDUE_EXECUTION: 'User overdue',
    OVERDUE_REVIEW: 'Review overdue',
    BREAK: 'Break',
    MEETING: 'Meeting',
    UNDEFINED: 'Untracked time',
  };
  return labels[type];
}
function isOverdueType(type: SegmentType) {
  return type === 'OVERDUE_EXECUTION' || type === 'OVERDUE_REVIEW';
}
function visibleSegments(segments: TimelineSegment[], activeFilter: SegmentType | null) {
  if (activeFilter && isOverdueType(activeFilter)) return segments.filter((segment) => segment.type === activeFilter);
  return segments.filter((segment) => !isOverdueType(segment.type));
}
function isDimmed(segment: TimelineSegment, activeFilter: SegmentType | null) {
  return !!activeFilter && !isOverdueType(activeFilter) && segment.type !== activeFilter;
}
function segmentColor(type: SegmentType) {
  return [...FILTERS, ...OVERDUE_FILTERS].find((filter) => filter.type === type)?.color ?? '#98a2b3';
}
function SegmentContents({ segment }: { segment: TimelineSegment }) {
  if (segment.type === 'COMPLETED') return <>
    <span className={s.segmentLabel}>Completed</span>
    <span className={s.segmentTooltip} role="tooltip">
      <strong>{segment.ticketId ? `${segment.ticketId} · Completed` : 'Completed'}</strong>
      <em>{segment.ticketTitle ?? segment.label}</em>
      <small>Completed at {clock(segment.startAt)} after review</small>
    </span>
  </>;
  return <>
    <span className={s.segmentLabel}>{segmentDisplayLabel(segment)}</span>
    <span className={s.segmentTooltip} role="tooltip">
      <strong>{segment.ticketId ? `${segment.ticketId} · ${stageLabel(segment.type)}` : stageLabel(segment.type)}</strong>
      <em>{segment.ticketTitle ?? segment.label}</em>
      <small>{clock(segment.startAt)}–{clock(segment.endAt)} · {duration(segment.durationSeconds)}</small>
      {segment.overdueReason && <b>{segment.overdueReason === 'EXECUTION_DELAY' ? 'User did not submit before the work deadline.' : 'The ticket stayed in review beyond the review deadline.'}</b>}
    </span>
  </>;
}
function ModalActivityRows({ segments, onTicket }: { segments: TimelineSegment[]; onTicket: (event: React.MouseEvent, id?: string) => void }) {
  const groups = new Map<string, TimelineSegment[]>();
  for (const segment of segments) {
    const key = segment.ticketDbId ? `ticket-${segment.ticketDbId}` : `activity-${segment.id}`;
    groups.set(key, [...(groups.get(key) ?? []), segment]);
  }
  if (!groups.size) return <div className={s.emptyActivity}>No activity was recorded for this day.</div>;
  return <div className={s.ticketActivityRows}>
    {Array.from(groups.entries()).map(([key, items]) => {
      const first = items[0];
      const totalSeconds = items
        .filter((item) => !first.ticketDbId || ['TICKET', 'REWORK'].includes(item.type))
        .reduce((sum, item) => sum + item.durationSeconds, 0);
      return <article className={s.ticketActivityRow} key={key}>
        <header>
          <div><strong>{first.ticketId ?? stageLabel(first.type)}</strong><span>{first.ticketTitle ?? first.label}</span></div>
          <small>{duration(totalSeconds)} {first.ticketDbId ? 'worked' : 'recorded'}</small>
        </header>
        <div className={s.ticketStageCards}>
          {items.sort((left, right) => left.startMinute - right.startMinute).map((segment) => <button
            type="button"
            key={segment.id}
            style={{ '--stage-color': segmentColor(segment.type) } as CSSProperties}
            onClick={(event) => opensTicket(segment) ? onTicket(event, segment.ticketDbId) : event.stopPropagation()}
          >
            <i />
            <span><strong>{stageLabel(segment.type)}</strong><small>{clock(segment.startAt)}–{clock(segment.endAt)} · {duration(segment.durationSeconds)}</small></span>
            {opensTicket(segment) && <ExternalLink size={16} />}
          </button>)}
        </div>
      </article>;
    })}
  </div>;
}
function dayTitle(date: string) {
  return new Date(`${date}T12:00:00.000Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
function normalizeStatus(value: string | null) {
  return value ? value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase()) : 'No attendance outcome';
}

function segmentLayout(segments: TimelineSegment[]) {
  const grouped = new Map<string, TimelineSegment[]>();
  for (const segment of segments) {
    if (!segment.ticketDbId || ['BREAK', 'MEETING', 'UNDEFINED'].includes(segment.type)) continue;
    grouped.set(segment.ticketDbId, [...(grouped.get(segment.ticketDbId) ?? []), segment]);
  }
  const groups = Array.from(grouped.entries()).sort((left, right) =>
    Math.min(...left[1].map((item) => item.startMinute)) - Math.min(...right[1].map((item) => item.startMinute)));
  const laneGroups: TimelineSegment[][][] = [];
  const ticketLanes = new Map<string, number>();
  const overlaps = (left: TimelineSegment[], right: TimelineSegment[]) => left.some((a) => right.some((b) =>
    a.startMinute < b.endMinute && b.startMinute < a.endMinute));
  for (const [ticketId, ticketSegments] of groups) {
    let lane = 0;
    while (laneGroups[lane]?.some((other) => overlaps(ticketSegments, other))) lane += 1;
    laneGroups[lane] = [...(laneGroups[lane] ?? []), ticketSegments];
    ticketLanes.set(ticketId, lane);
  }
  const ticketLaneCount = Math.max(1, laneGroups.length);
  const items = segments.map((segment) => {
    const linkedLane = segment.ticketDbId ? ticketLanes.get(segment.ticketDbId) : undefined;
    const lane = linkedLane ?? (segment.type === 'UNDEFINED' ? ticketLaneCount + 1 : ticketLaneCount);
    const baseColor = segmentColor(segment.type);
    const color = segment.type === 'TICKET' && lane > 0 ? TICKET_COLORS[lane % TICKET_COLORS.length] : baseColor;
    return { segment, lane, color };
  });
  return { items, maxLane: Math.max(ticketLaneCount + 1, ...items.map((item) => item.lane)) };
}

export function ProductivityTimelinePanel() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const roleValue = (user?.role as any)?.name ?? user?.role ?? '';
  const role = String(roleValue).toUpperCase();
  const visible = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(role);
  const [month, setMonth] = useState(currentMonth);
  const [requestedPersonId, setRequestedPersonId] = useState('');
  const [activeFilter, setActiveFilter] = useState<SegmentType | null>(null);
  const [selectedDay, setSelectedDay] = useState<TimelineDay | null>(null);
  const [selectedDayNumbers, setSelectedDayNumbers] = useState<number[] | null>(null);
  const [dragRange, setDragRange] = useState<{ start: number; end: number; base: number[] } | null>(null);
  const [customViewWindow, setCustomViewWindow] = useState<[number, number] | null>(null);
  const [personOpen, setPersonOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [liveNow, setLiveNow] = useState(() => new Date());
  const personPickerRef = useRef<HTMLDivElement>(null);
  const filterPickerRef = useRef<HTMLDivElement>(null);
  const topBarDepartment = useActiveViewDepartment();

  const peopleQuery = useQuery({
    queryKey: ['productivity-timeline-people', topBarDepartment?.id ?? 'all'],
    queryFn: ({ signal }) => workdayApi.getProductivityTimelinePeople(signal) as Promise<TimelinePerson[]>,
    enabled: visible,
    staleTime: 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const people = peopleQuery.data ?? [];
  const personId = people.some((person) => person.id === requestedPersonId)
    ? requestedPersonId
    : people.find((person) => person.id === user?.id)?.id ?? people[0]?.id ?? '';
  const timelineQuery = useQuery({
    queryKey: ['productivity-timeline', personId, month],
    queryFn: ({ signal }) => workdayApi.getProductivityTimeline(personId, month, signal) as Promise<TimelineData>,
    // Wait until the person is in the current list: after the top-bar
    // department changes, the previous person may be outside the new scope.
    enabled: visible && !!personId && !peopleQuery.isFetching && people.some((person) => person.id === personId),
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });
  const data = timelineQuery.data;
  const [automaticViewStart, automaticViewEnd] = useMemo(() => recordedTimelineWindow(data?.days ?? []), [data]);
  const viewStart = customViewWindow?.[0] ?? automaticViewStart;
  const viewEnd = customViewWindow?.[1] ?? automaticViewEnd;
  const livePosition = useMemo(() => dateAndMinuteInZone(liveNow, data?.timezone ?? 'Asia/Kolkata'), [liveNow, data?.timezone]);
  const openDay = selectedDay;
  const draggedNumbers = dragRange
    ? Array.from({ length: Math.abs(dragRange.end - dragRange.start) + 1 }, (_, index) => Math.min(dragRange.start, dragRange.end) + index)
    : [];
  const previewSelection = dragRange
    ? draggedNumbers.every((day) => dragRange.base.includes(day))
      ? dragRange.base.filter((day) => !draggedNumbers.includes(day))
      : Array.from(new Set([...dragRange.base, ...draggedNumbers])).sort((left, right) => left - right)
    : selectedDayNumbers;
  const selectedNumbers = previewSelection?.length ? previewSelection : data?.days.map((day) => day.dayNumber) ?? [];
  const selectedNumberSet = new Set(previewSelection ?? []);
  const displayedNumberSet = new Set(selectedNumbers);
  const days = data?.days.filter((day) => displayedNumberSet.has(day.dayNumber)) ?? [];
  const selectedPerson = people.find((person) => person.id === personId);
  const selectedActivityFilter = ALL_ACTIVITY_FILTERS.find((filter) => filter.type === activeFilter);
  const shownPeople = people.filter((person) => `${person.name} ${person.role.name} ${person.department?.name ?? ''}`.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    if (!dragRange) return;
    const finish = () => {
      const range = Array.from({ length: Math.abs(dragRange.end - dragRange.start) + 1 }, (_, index) => Math.min(dragRange.start, dragRange.end) + index);
      const next = range.every((day) => dragRange.base.includes(day))
        ? dragRange.base.filter((day) => !range.includes(day))
        : Array.from(new Set([...dragRange.base, ...range])).sort((left, right) => left - right);
      setSelectedDayNumbers(next.length ? next : null);
      setDragRange(null);
    };
    window.addEventListener('mouseup', finish, { once: true });
    return () => window.removeEventListener('mouseup', finish);
  }, [dragRange]);

  useEffect(() => {
    if (!personOpen) return;
    const close = (event: MouseEvent) => {
      if (!personPickerRef.current?.contains(event.target as Node)) setPersonOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPersonOpen(false); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', closeOnEscape);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', closeOnEscape); };
  }, [personOpen]);

  useEffect(() => {
    const timer = window.setInterval(() => setLiveNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!filterOpen) return;
    const close = (event: MouseEvent) => {
      if (!filterPickerRef.current?.contains(event.target as Node)) setFilterOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setFilterOpen(false); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', closeOnEscape);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', closeOnEscape); };
  }, [filterOpen]);

  if (!visible) return null;

  const openTicket = (event: React.MouseEvent, ticketDbId?: string) => {
    event.stopPropagation();
    if (ticketDbId) router.push(`/tickets/${ticketDbId}`);
  };

  return (
    <section className={s.timelineCard} aria-label="Productivity timeline">
      <header className={s.header}>
        <div>
          <h2>Productivity Timeline</h2>
        </div>
        <div className={s.controls}>
          <div className={s.personPicker} ref={personPickerRef}>
            <button type="button" className={s.personButton} onClick={() => setPersonOpen((open) => !open)} aria-expanded={personOpen}>
              <PersonAvatar name={selectedPerson?.name ?? 'Select'} src={selectedPerson?.photoUrl || selectedPerson?.avatar} />
              <span><small className="sr-only">{selectedPerson?.role.name.replaceAll('_', ' ') ?? 'Employee'}</small><strong>{selectedPerson?.name ?? 'Select a person'}</strong></span>
              <ChevronDown size={15} />
            </button>
            {personOpen && <div className={s.personPopover}>
              <label><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search people…" autoFocus /></label>
              <div>{shownPeople.map((person) => <button type="button" key={person.id} aria-pressed={person.id === personId} onClick={() => { setPersonOpen(false); setSearch(''); setSelectedDay(null); setSelectedDayNumbers(null); setCustomViewWindow(null); setRequestedPersonId(person.id); }}>
                <PersonAvatar name={person.name} src={person.photoUrl || person.avatar} />
                <span><strong>{person.name}</strong><small>{person.role.name.replaceAll('_', ' ')} · {person.department?.name ?? 'No department'}</small></span>
              </button>)}</div>
            </div>}
          </div>
          <TimelineMonthDayPicker
            month={month}
            maxMonth={currentMonth()}
            onPickMonth={(value) => { setSelectedDay(null); setSelectedDayNumbers(null); setCustomViewWindow(null); setMonth(value); }}
          />
          <TimeRangePicker start={viewStart} end={viewEnd} automaticStart={automaticViewStart} automaticEnd={automaticViewEnd}
            onApply={(start, end) => setCustomViewWindow([start, end])} onReset={() => setCustomViewWindow(null)} />
          <div className={s.filterDropdown} ref={filterPickerRef}>
            <button type="button" className={s.filterButton} aria-haspopup="menu" aria-expanded={filterOpen} onClick={() => setFilterOpen((open) => !open)}>
              <span>Activity</span><i style={{ background: selectedActivityFilter?.color ?? '#718096' }} />
              <strong>{selectedActivityFilter?.label ?? 'All activity'}</strong><ChevronDown size={14} />
            </button>
            {filterOpen && <div className={s.filterMenu} role="menu" aria-label="Timeline activity filter">
              <button type="button" role="menuitemradio" aria-checked={activeFilter === null} onClick={() => { setActiveFilter(null); setFilterOpen(false); }}>
                <i style={{ background: '#718096' }} /><span>All activity</span>
              </button>
              {ALL_ACTIVITY_FILTERS.map((filter) => <button type="button" role="menuitemradio" aria-checked={activeFilter === filter.type} key={filter.type}
                onClick={() => { setActiveFilter(filter.type); setFilterOpen(false); }}>
                <i style={{ background: filter.color }} /><span>{filter.label}</span>
              </button>)}
            </div>}
          </div>
        </div>
      </header>

      {peopleQuery.isError ? <div className={s.loading}><strong>The people list could not be loaded.</strong><span>The API did not respond in time.</span><button type="button" onClick={() => peopleQuery.refetch()}>Try again</button></div>
      : !peopleQuery.isLoading && !people.length ? <div className={s.empty}><Users size={24} /><strong>No people are available in your hierarchy.</strong><span>Team leaders can also view themselves; other supervisors see only people below them.</span></div>
      : timelineQuery.isError ? <div className={s.loading}><strong>The timeline API is unavailable.</strong><span>Check the local backend, then try again.</span><button type="button" onClick={() => timelineQuery.refetch()}>Try again</button></div>
      : timelineQuery.isLoading || !data ? <div className={s.loading}>Building the recorded timeline…</div>
      : <>
        <div className={s.dateStripActions}><button type="button" onClick={() => setSelectedDayNumbers(null)}>All days</button></div>
        <div className={s.dateStrip} aria-label="Select timeline dates by dragging">
          {data.days.map((day) => <button
            type="button"
            key={day.date}
            aria-pressed={selectedNumberSet.has(day.dayNumber)}
            onMouseDown={(event) => { if (event.button !== 0) return; event.preventDefault(); setDragRange({ start: day.dayNumber, end: day.dayNumber, base: selectedDayNumbers ?? [] }); }}
            onMouseEnter={() => setDragRange((current) => current ? { ...current, end: day.dayNumber } : null)}
          >{day.dayNumber}</button>)}
        </div>
        <div className={s.dateSelection} aria-live="polite">{selectedRangeLabel(selectedNumbers, data.days.length)}</div>

        {activeFilter && isOverdueType(activeFilter) && <div className={s.overdueNotice} role="status">
          Showing only <strong>{activeFilter === 'OVERDUE_EXECUTION' ? 'user overdue' : 'review overdue'}</strong> tickets on the single date when each ticket first became overdue.
        </div>}

        <div className={s.timelineScroll}>
          <div className={s.timelineTable}>
            {days.length === 1 && <div className={s.singleDaySummary}><strong>{dayTitle(days[0].date)}</strong><span>Ticket work {duration(days[0].kpis.productiveSeconds)}</span><span>{days[0].kpis.ticketsTouched} ticket{days[0].kpis.ticketsTouched === 1 ? '' : 's'}</span></div>}
            <div className={s.axisRow}><div>Date</div><TimeAxis start={viewStart} end={viewEnd} /></div>
            {!days.length && <div className={s.emptyDateSelection}>No dates selected. Drag across the date boxes above to add a range, or choose All days.</div>}
            {days.map((day) => <DayRow key={day.date} day={day} activeFilter={activeFilter} viewStart={viewStart} viewEnd={viewEnd}
              currentMinute={day.date === livePosition.date ? livePosition.minute : null} onOpen={() => setSelectedDay(day)} onTicket={openTicket} />)}
          </div>
        </div>
      </>}

      {openDay && typeof document !== 'undefined' && createPortal(<DayTimelineModal day={openDay} personName={data?.identity.name ?? ''} activeFilter={activeFilter} onFilter={setActiveFilter}
        viewStart={viewStart} viewEnd={viewEnd} currentMinute={openDay.date === livePosition.date ? livePosition.minute : null}
        onClose={() => setSelectedDay(null)} onTicket={openTicket} />, document.body)}
    </section>
  );
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function TimelineMonthDayPicker({ month, maxMonth, onPickMonth }: {
  month: string;
  maxMonth: string;
  onPickMonth: (month: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(Number(month.slice(0, 4)));
  const rootRef = useRef<HTMLDivElement>(null);
  const maxYear = Number(maxMonth.slice(0, 4));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    const onDown = (event: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown); };
  }, [open]);

  const toggle = () => {
    setOpen((value) => !value);
    setViewYear(Number(month.slice(0, 4)));
  };

  return (
    <div ref={rootRef} className={s.monthDayWrap}>
      <button type="button" className={s.monthPicker} onClick={toggle} aria-haspopup="dialog" aria-expanded={open} aria-label="Choose timeline month">
        <span className={s.monthLabel}>Month</span>
        <span>{MONTH_LONG[Number(month.slice(5)) - 1]} {month.slice(0, 4)}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && <div className={s.monthDayPopover} role="dialog" aria-label="Choose month">
        <div className={s.monthDayHead}>
          <button type="button" onClick={() => setViewYear((year) => year - 1)} aria-label="Previous year"><ChevronLeft size={15} /></button>
          <strong>{viewYear}</strong>
          <button type="button" onClick={() => setViewYear((year) => year + 1)} disabled={viewYear >= maxYear} aria-label="Next year"><ChevronRight size={15} /></button>
        </div>
        <div className={s.monthDayMonths}>
          {MONTH_SHORT.map((name, index) => {
            const value = `${viewYear}-${String(index + 1).padStart(2, '0')}`;
            return <button key={value} type="button" disabled={value > maxMonth} aria-pressed={value === month}
              onClick={() => { onPickMonth(value); setOpen(false); }}>{name}</button>;
          })}
        </div>
      </div>}
    </div>
  );
}

function TimeRangePicker({ start, end, automaticStart, automaticEnd, onApply, onReset }: {
  start: number; end: number; automaticStart: number; automaticEnd: number;
  onApply: (start: number, end: number) => void; onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(minuteInput(start));
  const [to, setTo] = useState(minuteInput(end));
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', closeOnEscape);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', closeOnEscape); };
  }, [open]);
  return <div className={s.timeRangePicker} ref={rootRef}>
    <button type="button" onClick={() => { setFrom(minuteInput(start)); setTo(minuteInput(end)); setOpen((value) => !value); }} aria-expanded={open}>{minuteClock(start)}–{minuteClock(end)}<ChevronDown size={14} /></button>
    {open && <div className={s.timeRangePopover}>
      <label>From<input type="time" step="1800" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>To<input type="time" step="1800" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <div><button type="button" onClick={() => { setFrom(minuteInput(automaticStart)); setTo(minuteInput(automaticEnd)); onReset(); }}>Reset</button><button type="button" onClick={() => { const nextStart = parseMinute(from); const parsedEnd = parseMinute(to); const nextEnd = to === '00:00' && nextStart > 0 ? 1440 : parsedEnd; if (nextEnd > nextStart) { onApply(nextStart, nextEnd); setOpen(false); } }}>Apply</button></div>
    </div>}
  </div>;
}

function TimeAxis({ start, end }: { start: number; end: number }) {
  const ticks = Array.from({ length: 5 }, (_, index) => Math.round((start + (end - start) * index / 4) / 30) * 30);
  return <div className={s.axis}>{ticks.map((minute, index) => <span key={`${minute}-${index}`} style={{ left: `${index * 25}%` }}>{minuteClock(minute)}</span>)}</div>;
}

function DayRow({ day, activeFilter, viewStart, viewEnd, currentMinute, onOpen, onTicket }: { day: TimelineDay; activeFilter: SegmentType | null; viewStart: number; viewEnd: number; currentMinute: number | null; onOpen: () => void; onTicket: (event: React.MouseEvent, id?: string) => void }) {
  const shownSegments = visibleSegments(day.segments, activeFilter).filter((segment) => segment.type === 'COMPLETED'
    ? segment.startMinute >= viewStart && segment.startMinute <= viewEnd
    : segment.endMinute > viewStart && segment.startMinute < viewEnd);
  const layout = segmentLayout(shownSegments);
  const rowHeight = Math.max(104, 28 + (layout.maxLane + 1) * SEGMENT_LANE_STEP);
  const specialDay = day.attendanceStatus === 'HOLIDAY'
    ? { label: 'HOLIDAY', className: s.holidayRow }
    : day.attendanceStatus === 'WEEKLY_OFF'
      ? { label: 'WEEKLY OFF', className: s.weeklyOffRow }
      : null;
  return <div className={`${s.dayRow} ${specialDay?.className ?? ''}`} style={{ minHeight: rowHeight }} onClick={onOpen} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onOpen(); }} role="button" tabIndex={0} aria-label={`Open ${dayTitle(day.date)} details`}>
    <div className={s.dayMeta}><strong>{day.dayNumber}</strong><span>{day.weekday}</span></div>
    <div className={s.track}>
      <div className={s.gridLines}>{Array.from({ length: 5 }, (_, index) => <i key={index} style={{ left: `${index / 4 * 100}%` }} />)}</div>
      {currentMinute !== null && currentMinute >= viewStart && currentMinute <= viewEnd && <span className={s.currentTimeMarker} aria-label={`Current time ${minuteClock(currentMinute)}`} style={{ left: `${(currentMinute - viewStart) / (viewEnd - viewStart) * 100}%` }} />}
      {specialDay && <span className={s.specialDayLabel}>{specialDay.label}</span>}
      {!specialDay && !layout.items.length && <span className={s.noRecord}>No recorded activity</span>}
      {layout.items.map(({ segment, lane, color }) => <button
        type="button" key={segment.id}
        className={`${s.segment} ${s[`type_${segment.type}`]} ${isDimmed(segment, activeFilter) ? s.dimmed : ''}`}
        style={{ left: `${(Math.max(segment.startMinute, viewStart) - viewStart) / (viewEnd - viewStart) * 100}%`, width: segment.type === 'COMPLETED' ? 12 : `${Math.max(.65, (Math.min(segment.endMinute, viewEnd) - Math.max(segment.startMinute, viewStart)) / (viewEnd - viewStart) * 100)}%`, top: `${SEGMENT_TOP + lane * SEGMENT_LANE_STEP}px`, background: color }}
        aria-label={segment.type === 'COMPLETED' ? `${segment.label} · completed at ${clock(segment.startAt)}` : `${segment.label} · ${clock(segment.startAt)}–${clock(segment.endAt)} · ${duration(segment.durationSeconds)}`}
        onClick={(event) => opensTicket(segment) ? onTicket(event, segment.ticketDbId) : event.stopPropagation()}
      >{segment.continuesBefore && <b>‹</b>}<SegmentContents segment={segment} />{segment.continuesAfter && <b>›</b>}</button>)}
    </div>
  </div>;
}

function DayTimelineModal({ day, personName, activeFilter, onFilter, viewStart, viewEnd, currentMinute, onClose, onTicket }: { day: TimelineDay; personName: string; activeFilter: SegmentType | null; onFilter: (value: SegmentType | null) => void; viewStart: number; viewEnd: number; currentMinute: number | null; onClose: () => void; onTicket: (event: React.MouseEvent, id?: string) => void }) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKey); };
  }, [onClose]);
  const modalSegments = visibleSegments(day.segments, activeFilter).filter((segment) => segment.type === 'COMPLETED'
    ? segment.startMinute >= viewStart && segment.startMinute <= viewEnd
    : segment.endMinute > viewStart && segment.startMinute < viewEnd);
  const layout = segmentLayout(modalSegments);
  const modalTrackHeight = Math.max(128, 32 + (layout.maxLane + 1) * SEGMENT_LANE_STEP);
  return <div className={s.modalBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={s.modal} role="dialog" aria-modal="true" aria-label={`${dayTitle(day.date)} productivity details`}>
      <header><div><span>Daily productivity record</span><h3>{dayTitle(day.date)}</h3><p className="sr-only">{personName} · {normalizeStatus(day.attendanceStatus)}</p></div><button type="button" onClick={onClose} aria-label="Close"><X size={19} /></button></header>
      <div className={s.modalKpis}>
        <span><small>Ticket work</small><strong>{duration(day.kpis.productiveSeconds)}</strong></span>
        <span><small>Tickets</small><strong>{day.kpis.ticketsTouched}</strong></span>
      </div>
      <div className={s.modalAxis}><TimeAxis start={viewStart} end={viewEnd} /><div className={s.modalTrack} style={{ height: modalTrackHeight }}>
        {currentMinute !== null && currentMinute >= viewStart && currentMinute <= viewEnd && <span className={s.currentTimeMarker} aria-label={`Current time ${minuteClock(currentMinute)}`} style={{ left: `${(currentMinute - viewStart) / (viewEnd - viewStart) * 100}%` }} />}
        {layout.items.map(({ segment, lane, color }) => <button type="button" key={segment.id} className={`${s.segment} ${s[`type_${segment.type}`]} ${isDimmed(segment, activeFilter) ? s.dimmed : ''}`} style={{ left: `${(Math.max(segment.startMinute, viewStart) - viewStart) / (viewEnd - viewStart) * 100}%`, width: segment.type === 'COMPLETED' ? 12 : `${Math.max(.65, (Math.min(segment.endMinute, viewEnd) - Math.max(segment.startMinute, viewStart)) / (viewEnd - viewStart) * 100)}%`, top: `${SEGMENT_TOP + lane * SEGMENT_LANE_STEP}px`, height: SEGMENT_HEIGHT, background: color }} onClick={(event) => opensTicket(segment) ? onTicket(event, segment.ticketDbId) : event.stopPropagation()} aria-label={segment.type === 'COMPLETED' ? `${segment.label} · completed at ${clock(segment.startAt)}` : `${segment.label} · ${clock(segment.startAt)}–${clock(segment.endAt)} · ${duration(segment.durationSeconds)}`}><SegmentContents segment={segment} /></button>)}
      </div></div>
      <div className={s.modalBody}>
        <div className={s.modalStageFilters} aria-label="Daily timeline filters">
          <span>Show:</span>
          {[...FILTERS, ...OVERDUE_FILTERS].map((filter) => <button type="button" key={filter.type} aria-pressed={activeFilter === filter.type} onClick={() => onFilter(activeFilter === filter.type ? null : filter.type)}><i style={{ background: filter.color }} />{filter.label}</button>)}
        </div>
        <ModalActivityRows segments={modalSegments} onTicket={onTicket} />
      </div>
    </section>
  </div>;
}
