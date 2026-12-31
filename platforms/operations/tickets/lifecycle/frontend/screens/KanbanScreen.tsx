'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { ticketsApi } from '../api';
import { departmentsApi, lockedByTopBarHint, useTopBarDepartment } from '@apex/core-organization-departments/api';
import { useAuthStore } from '@apex/core-identity';
import { PRIORITY_LABELS } from '@apex/shared-configuration';
import { Select, TicketPriority, TicketTag, TicketStatusBadge, TicketsHero } from '@apex/shared-ui';
import { cn, getInitials, formatDate, pageScale } from '@apex/shared-utilities';
import { useDebounce } from '@apex/shared-utilities/use-debounce';
import {
  canMoveFromKanbanLane,
  isKanbanCardOpenKey,
  isKanbanLaneLocked,
  kanbanCardHref,
  shouldOpenKanbanCardOnClick,
} from '../../shared/kanban-card-interaction';
import { TimingTicker } from '@apex/operations-tickets-sla/components/OverdueTicker';
import { SkeletonKanbanColumn } from '@apex/shared-ui/components/skeleton';
import { Plus, Clock, AlertTriangle, Loader2, Search, X, RefreshCw, Ban, Lock, Check, Info } from 'lucide-react';
import Link from 'next/link';
import { CreateTicketLink } from '../components/ticket-creation-gate';
import {
  mainScrollElement,
  scrollElementTo,
  scrollOf,
  useRecordTicketOpen,
  useRestoreOnce,
  useThrottledScroll,
  useTicketNavState,
} from '../components/use-ticket-nav-state';
import type { KanbanNav, Scroll } from '../../shared/ticket-nav-state';
import toast from 'react-hot-toast';
import { pollWhileHealthy } from '@apex/shared-auth';

// Lane keys and labels are fixed (tests and nav state rely on them); `title` is what the
// lane shows (sentence case, DESIGN.md) and `dot` is the status colour (DESIGN.md 1.3).
export const KANBAN_COLUMNS = [
  { key: 'OPEN',        label: 'Open',         title: 'Open',         dot: '#9AAAC0' },
  { key: 'IN_PROGRESS', label: 'In Progress',  title: 'In progress',  dot: '#18468B' },
  { key: 'REVIEW',      label: 'Under Review', title: 'Under review', dot: '#E6C35C' },
  { key: 'DONE',        label: 'Done',         title: 'Done',         dot: '#6CC08B' },
] as const;

const OVERDUE_RED = 'var(--nm-red, #C25555)';
const DONE_TINT = 'rgba(108,192,139,.08)';
const DONE_LINE = 'rgba(108,192,139,.45)';
const TAG = 'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold';
const MOVE_BTN = 'flex-1 inline-flex h-8 items-center justify-center rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] text-[12px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-subtle)]';
const timeOf = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ─── Static card UI (also used for DragOverlay) ───────────────────────────────
// Redesign (canvas page 12, 2026-11-25): one thin border for every card; Overdue, Blocked
// and Read only are said in words; Done cards look completed; no emoji, no SLA bar.
export function CardContent({ ticket, isPending, canMove = true, canDrag = canMove }: { ticket: any; isPending?: boolean; canMove?: boolean; canDrag?: boolean }) {
  const isDone = ticket.status === 'DONE' || ticket.status === 'CLOSED';
  // Due date is plain text in the text colour (owner, 2026-11-25); lateness shows in the timing line.
  return (
    <div
      className="relative grid gap-2 rounded-[14px] border p-3 transition-shadow hover:shadow-[0_8px_20px_rgba(0,11,43,.10)]"
      style={{
        backgroundColor: isDone ? DONE_TINT : 'var(--surface-card)',
        borderColor: isDone ? DONE_LINE : 'var(--border-primary)',
        boxShadow: '0 1px 2px rgba(0,11,43,.04)',
        opacity: isPending ? 0.7 : 1,
        cursor: canDrag ? 'grab' : 'pointer',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{ticket.ticketId}</span>
          {ticket.isBlocked && !isDone && (
            <span className={TAG} style={{ background: 'var(--nm-red-bg, #FEF6F6)', color: 'var(--nm-red, #8F2F2F)' }}><Ban size={12} strokeWidth={1.8} aria-hidden="true" />Blocked</span>
          )}
          {!canMove && !isDone && (
            <span className={cn(TAG, 'border')} style={{ borderColor: 'var(--border-primary)', color: 'var(--text-secondary)' }} title="Read-only context">
              <Lock size={12} strokeWidth={1.8} aria-hidden="true" />Read only
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {isPending && <Loader2 size={14} strokeWidth={1.8} className="animate-spin text-[var(--accent)]" aria-label="Saving" />}
          {isDone && (
            <span className="inline-flex items-center gap-1 text-[12px] font-bold" style={{ color: 'var(--nm-green, #2E7D4F)' }}>
              <span className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full" style={{ background: '#6CC08B' }}>
                <Check size={12} strokeWidth={2.2} className="text-white" aria-hidden="true" />
              </span>
              Completed
            </span>
          )}
        </div>
      </div>

      <Link href={`/tickets/${ticket.id}`} onClick={(e) => e.stopPropagation()}>
        <p className="m-0 line-clamp-2 text-[14px] font-semibold leading-5 transition-colors hover:text-[var(--accent)]" style={{ color: isDone ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
          {ticket.title}
        </p>
      </Link>

      {(!isDone || ticket.scheduledStartAt) && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 empty:hidden">
          {!isDone && <TimingTicker ticket={ticket} />}
          {ticket.scheduledStartAt && (
            <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              <Clock size={14} strokeWidth={1.8} aria-hidden="true" />
              {timeOf(ticket.scheduledStartAt)}
              {ticket.scheduledEndAt && ` → ${timeOf(ticket.scheduledEndAt)}`}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {/* Request Type + Task Type replace the old internal Category badge */}
        <TicketTag>{ticket.type === 'QUERY' ? 'Query' : ticket.type === 'HELP' ? 'Help' : 'Task'}</TicketTag>
        {ticket.taskType?.name && <TicketTag>{ticket.taskType.name}</TicketTag>}
        <span title={PRIORITY_LABELS[ticket.priority] ?? ticket.priority}><TicketPriority priority={ticket.priority} /></span>
      </div>

      <div className="flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: isDone ? DONE_LINE : 'var(--border-primary)' }}>
        <div className="flex flex-wrap items-center gap-x-2.5 text-[12px]">
          {ticket.dueDate && (
            <span className="font-normal" style={{ color: 'var(--text-primary)' }}>
              {formatDate(ticket.dueDate)}
            </span>
          )}
          {(ticket.estimatedMinutes || ticket.estimatedTime) && (
            <span style={{ color: 'var(--text-secondary)' }} title="Estimate">
              {ticket.estimatedMinutes ? `${ticket.estimatedMinutes}m` : `${ticket.estimatedTime}h`}
            </span>
          )}
        </div>
        {ticket.assignedTo ? (
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]" title={ticket.assignedTo.name}>
            <span className="text-[10px] font-bold text-white">{getInitials(ticket.assignedTo.name)}</span>
          </div>
        ) : (
          <div className="h-6 w-6 shrink-0 rounded-full" style={{ backgroundColor: 'var(--bg-tertiary)' }} title="Unassigned" />
        )}
      </div>
    </div>
  );
}

// ─── Draggable card wrapper ───────────────────────────────────────────────────
function DraggableCard({ ticket, columnKey, isPending, canMove }: { ticket: any; columnKey: string; isPending: boolean; canMove: boolean }) {
  const canDrag = canMoveFromKanbanLane(columnKey, canMove);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: ticket.id,
    data: { columnKey, ticket },
    disabled: isPending || !canDrag,
  });

  const router = useRouter();
  const openTicket = () => router.push(kanbanCardHref(ticket.id));
  // A drop can be followed by a click on the card; only a plain click opens the ticket.
  const dragEndedAt = useRef(0);
  useEffect(() => {
    if (!isDragging) return;
    return () => { dragEndedAt.current = Date.now(); };
  }, [isDragging]);

  const style = transform
    ? { transform: CSS.Translate.toString({ ...transform, x: transform.x / pageScale(), y: transform.y / pageScale() }) }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      role="link"
      tabIndex={0}
      data-ticket-id={ticket.id}
      aria-label={isKanbanLaneLocked(columnKey) ? `Open ${ticket.ticketId} to review it` : `Open ${ticket.ticketId}`}
      onClick={() => {
        if (shouldOpenKanbanCardOnClick(Date.now(), dragEndedAt.current)) openTicket();
      }}
      onKeyDown={(e) => {
        if (isKanbanCardOpenKey(e.key)) openTicket();
      }}
      className={cn('touch-none', isDragging && 'opacity-30 cursor-grabbing')}
    >
      <CardContent ticket={ticket} isPending={isPending} canMove={canMove} canDrag={canDrag} />
    </div>
  );
}

// ─── Droppable column ─────────────────────────────────────────────────────────
export function DroppableColumn({
  col,
  tickets,
  pendingIds,
  onMovePrev,
  onMoveNext,
  getPrevStatus,
  getNextStatus,
  canMoveCard,
  heading,
  laneTitle = (key) => key,
  newTicketHref,
}: {
  col: { key: string; title: string };
  /** A board by something other than status says its own lane title. */
  heading?: string;
  /** What the move buttons call a lane, when its key is not readable. */
  laneTitle?: (key: string) => string;
  newTicketHref?: string;
  tickets: any[];
  pendingIds: Set<string>;
  onMovePrev: (id: string) => void;
  onMoveNext: (id: string) => void;
  getPrevStatus: (key: string) => string | null;
  getNextStatus: (key: string) => string | null;
  canMoveCard: (ticket: any) => boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: col.key });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex min-h-[400px] min-w-[15rem] flex-col overflow-hidden rounded-[20px] border bg-[var(--surface-card)] px-3 py-4 transition-all',
        isOver && 'shadow-[0_0_0_4px_var(--apex-brand-soft,rgba(24,70,139,.12))]',
      )}
      style={{
        borderColor: isOver ? 'var(--accent)' : 'var(--border-primary)',
        borderWidth: isOver ? 2 : 1,
        boxShadow: isOver ? undefined : '0 1px 2px rgba(0,11,43,.04), 0 8px 24px rgba(0,11,43,.05)',
      }}
    >
      {/* Lane title as a status badge (owner, 2026-11-25): Open grey, In progress blue,
          Under review yellow, Done green — tinted fill, light border; count in a white pill */}
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <h2 className="m-0 flex items-center">{heading ? <span className="text-[14px] font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">{heading}</span> : <TicketStatusBadge status={col.key} />}</h2>
        <span
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-2 text-[12px] font-bold tabular-nums"
          style={{ borderColor: 'var(--border-primary)', backgroundColor: 'var(--surface-card)', color: 'var(--accent)' }}
          aria-label={`${tickets.length} tickets`}
        >
          {tickets.length}
        </span>
      </div>

      <div className="space-y-2.5 overflow-y-auto p-0.5 pr-1 max-h-[calc(100vh-18rem)]" role="list" aria-label={`${col.title} tickets`} data-kanban-lane={col.key}>
        {tickets.map((ticket) => (
          <div key={ticket.id} className="group relative" role="listitem">
            <DraggableCard
              ticket={ticket}
              columnKey={col.key}
              isPending={pendingIds.has(ticket.id)}
              canMove={canMoveCard(ticket)}
            />
            {/* Fallback move buttons for non-drag interactions. They sit outside the
                card wrapper, so pressing one never opens the ticket. REVIEW cards
                have none: review is decided on the ticket page. */}
            {!pendingIds.has(ticket.id) && canMoveFromKanbanLane(col.key, canMoveCard(ticket)) && (
              <div className="flex max-h-0 gap-1.5 overflow-hidden opacity-0 transition-all group-hover:mt-1.5 group-hover:max-h-10 group-hover:opacity-100 group-focus-within:mt-1.5 group-focus-within:max-h-10 group-focus-within:opacity-100">
                {getPrevStatus(col.key) && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onMovePrev(ticket.id); }}
                    className={MOVE_BTN}
                    aria-label={`Move ${ticket.ticketId} to ${laneTitle(getPrevStatus(col.key)!)}`}
                  >
                    ← Back
                  </button>
                )}
                {getNextStatus(col.key) && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onMoveNext(ticket.id); }}
                    className={MOVE_BTN}
                    aria-label={`Move ${ticket.ticketId} to ${laneTitle(getNextStatus(col.key)!)}`}
                  >
                    Move →
                  </button>
                )}
              </div>
            )}
          </div>
        ))}

        {tickets.length === 0 && (
          <div
            className="flex h-32 flex-col items-center justify-center gap-1 rounded-[14px] border border-dashed p-4 text-center transition-colors"
            style={{
              borderColor: isOver ? 'var(--accent)' : 'var(--border-primary)',
              borderWidth: isOver ? 2 : 1,
              backgroundColor: isOver ? 'var(--accent-subtle)' : 'transparent',
            }}
          >
            <p className="m-0 text-[14px]" style={{ color: 'var(--text-secondary)' }}>{isOver ? 'Drop here' : 'No tickets here'}</p>
            {!isOver && (
              <CreateTicketLink href={newTicketHref} className="inline-flex items-center gap-1 text-[14px] font-semibold hover:underline" style={{ color: 'var(--accent)' }} onClick={(e) => e.stopPropagation()}>
                <Plus size={16} strokeWidth={1.8} aria-hidden="true" /> New ticket
              </CreateTicketLink>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
type KanbanData = Record<string, any[]>;

export default function KanbanScreen() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const [pickedDepartmentId, setDepartmentId] = useState('');
  // The admin's top-bar department locks this page's department filter.
  const userRole = (user?.role as any)?.name ?? user?.role ?? '';
  const topBarDepartment = useTopBarDepartment(['ADMIN', 'SUPER_ADMIN'].includes(userRole));
  const departmentId = topBarDepartment?.id ?? pickedDepartmentId;
  const [search, setSearch] = useState('');
  const [localKanban, setLocalKanban] = useState<KanbanData>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [activeTicket, setActiveTicket] = useState<any>(null);
  const debouncedSearch = useDebounce(search, 300);

  // This is only a broad UI affordance. Exact transitions and role/scope
  // permission remain exclusively enforced by the backend.
  const canMoveCard = (ticket: any) => {
    if (!user) return false;
    const roleName = (user.role as any)?.name ?? user.role ?? '';
    const isOwner = ticket.createdById === user.id;
    const isAssignee = ticket.assignedToId === user.id ||
      ticket.assignees?.some((a: any) => (a.userId ?? a.user?.id) === user.id);
    return isOwner || isAssignee || ['MANAGER', 'ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD'].includes(roleName);
  };

  const { data: kanban, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ['kanban', { departmentId, search: debouncedSearch }],
    queryFn: () => ticketsApi.getKanban({
      ...(departmentId ? { departmentId } : {}),
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
    }) as Promise<KanbanData>,
    refetchInterval: pollWhileHealthy(30000),
    refetchOnWindowFocus: true,
  });

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () => departmentsApi.getAll() as Promise<any[]>,
  });

  // Keep local state in sync with server data (but not while dragging)
  useEffect(() => {
    if (kanban) setLocalKanban(kanban);
  }, [kanban]);

  const moveMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      ticketsApi.updateStatus(id, status),
    onError: (err: any, variables) => {
      // The backend's reason (e.g. "Use Approve to complete a ticket that is in review.")
      toast.error(err?.message || 'Failed to move ticket — reverting');
      // Revert to server data
      if (kanban) setLocalKanban(kanban);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(variables.id);
        return next;
      });
    },
    onSuccess: (_data, variables) => {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(variables.id);
        return next;
      });
      qc.invalidateQueries({ queryKey: ['kanban'] });
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['dashboard-overview'] });
      qc.invalidateQueries({ queryKey: ['ticket-stats'] });
      qc.invalidateQueries({ queryKey: ['activity-feed'] });
      qc.invalidateQueries({ queryKey: ['active-timer'] });
      qc.invalidateQueries({ queryKey: ['workday-today'] });
      qc.invalidateQueries({ queryKey: ['ticket-pending-approvals'] });
      qc.invalidateQueries({ queryKey: ['approval-reminders-pending-approvals'] });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['kanban'] }),
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  const getNextStatus = (current: string) => {
    const idx = KANBAN_COLUMNS.findIndex((c) => c.key === current);
    return idx < KANBAN_COLUMNS.length - 1 ? KANBAN_COLUMNS[idx + 1].key : null;
  };

  const getPrevStatus = (current: string) => {
    const idx = KANBAN_COLUMNS.findIndex((c) => c.key === current);
    return idx > 0 ? KANBAN_COLUMNS[idx - 1].key : null;
  };

  const moveTicket = (ticketId: string, fromColumn: string, toColumn: string) => {
    if (fromColumn === toColumn) return;
    // Review is decided on the ticket page, never by a board move.
    if (isKanbanLaneLocked(fromColumn)) {
      toast.error('Open the ticket to review it: Start Review, then Approve or Send Back');
      return;
    }

    const ticket = localKanban[fromColumn]?.find((item) => item.id === ticketId);
    if (!ticket || !canMoveCard(ticket)) {
      toast.error('You do not have permission to make that status change');
      return;
    }

    // Optimistic update
    setLocalKanban((prev) => {
      return {
        ...prev,
        [fromColumn]: prev[fromColumn].filter((t) => t.id !== ticketId),
        [toColumn]: [{ ...ticket, status: toColumn }, ...(prev[toColumn] ?? [])],
      };
    });

    setPendingIds((prev) => new Set(prev).add(ticketId));
    moveMutation.mutate({ id: ticketId, status: toColumn });
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTicket(event.active.data.current?.ticket ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveTicket(null);
    const { active, over } = event;
    if (!over) return;
    const fromColumn = active.data.current?.columnKey as string;
    const toColumn = over.id as string;
    const ticket = active.data.current?.ticket;
    if (ticket && !canMoveCard(ticket)) {
      toast.error('You do not have permission to make that status change');
      return;
    }
    moveTicket(active.id as string, fromColumn, toColumn);
  };

  // Back / Forward / refresh: department, search, the board's horizontal
  // scroll, each lane's scroll and the page scroll come back from navigation
  // state. Restoring only sets these filters and positions; the cards are
  // always the backend's current answer.
  const nav = useTicketNavState('kanban', '/kanban', user?.id);
  const screenRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const navStateNow = (): KanbanNav => {
    const columns: KanbanNav['columns'] = {};
    boardRef.current?.querySelectorAll<HTMLElement>('[data-kanban-lane]').forEach((lane) => {
      const key = lane.dataset.kanbanLane as keyof KanbanNav['columns'];
      columns[key] = Math.max(0, Math.round(lane.scrollTop));
    });
    return {
      departmentId: pickedDepartmentId,
      search,
      board: { x: scrollOf(boardRef.current).x, y: scrollOf(mainScrollElement()).y },
      columns,
    };
  };
  const restoreApplied = useRef(false);
  const saveNav = () => { if (restoreApplied.current) nav.save(navStateNow()); };
  useEffect(() => {
    if (!nav.restored) return;
    setDepartmentId(nav.restored.departmentId);
    setSearch(nav.restored.search);
  }, [nav.restored]);
  const boardReady = nav.checked && !isLoading && !isError && !!kanban
    && pickedDepartmentId === (nav.restored?.departmentId ?? pickedDepartmentId)
    && debouncedSearch === (nav.restored?.search ?? debouncedSearch);
  useRestoreOnce(boardReady, (force) => {
    const r = nav.restored;
    if (r) {
      // Every position must be reachable before any is applied (or this is the last try).
      const lanes = Array.from(boardRef.current?.querySelectorAll<HTMLElement>('[data-kanban-lane]') ?? []);
      const targets: Array<[HTMLElement | null, Partial<Scroll>]> = [
        [boardRef.current, { x: r.board.x }],
        [mainScrollElement(), { y: r.board.y }],
        ...lanes.map((lane): [HTMLElement, Partial<Scroll>] => [lane, { y: r.columns[lane.dataset.kanbanLane as keyof KanbanNav['columns']] ?? 0 }]),
      ];
      const reachable = targets.every(([el, to]) => !el
        || (el.scrollWidth - el.clientWidth >= (to.x ?? 0) && el.scrollHeight - el.clientHeight >= (to.y ?? 0)));
      if (!reachable && !force) return false;
      targets.forEach(([el, to]) => scrollElementTo(el, to, true));
    }
    restoreApplied.current = true;
    return true;
  });
  useEffect(() => { saveNav(); }, [pickedDepartmentId, search]); // eslint-disable-line react-hooks/exhaustive-deps
  useThrottledScroll(
    () => [mainScrollElement(), boardRef.current, ...Array.from(boardRef.current?.querySelectorAll('[data-kanban-lane]') ?? [])],
    saveNav,
    boardReady,
  );
  useRecordTicketOpen(screenRef, user?.id, '/kanban');

  const roleDisplay = (user?.role as any)?.name ?? user?.role ?? '';

  // Lane chips (phone and tablet, canvas board 3): tapping one slides the board to that
  // lane; swiping moves the outline. They only move the view — no ticket is filtered.
  const [activeLane, setActiveLane] = useState<string>(KANBAN_COLUMNS[0].key);
  const laneSection = (key: string) => boardRef.current?.querySelector<HTMLElement>(`[data-lane-section="${key}"]`) ?? null;
  const goToLane = (key: string) => {
    const board = boardRef.current;
    const section = laneSection(key);
    if (!board || !section) return;
    setActiveLane(key);
    board.scrollTo({ left: section.offsetLeft, behavior: 'smooth' }); // the board is position:relative, so offsetLeft is measured from it
  };
  // Swiping the board moves the chip outline (attached on the board element itself).
  const onBoardScroll = () => {
    const board = boardRef.current;
    if (!board) return;
    let best: string = KANBAN_COLUMNS[0].key;
    let bestGap = Infinity;
    for (const col of KANBAN_COLUMNS) {
      const section = laneSection(col.key);
      if (!section) continue;
      const gap = Math.abs(section.offsetLeft - board.scrollLeft);
      if (gap < bestGap) { bestGap = gap; best = col.key; }
    }
    if (best !== activeLane) setActiveLane(best);
  };
  // The outline on a lane KPI only means something when lanes do not all fit (below 1280px).
  const [narrowBoard, setNarrowBoard] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1279px)');
    const update = () => setNarrowBoard(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return (
    <div ref={screenRef} className="apex-tickets apex-green-section space-y-6 h-full min-w-0">
      {/* Hero (owner, 2026-11-25): title + Refresh / New ticket, search and department, then the
          lane KPIs. On phone and tablet a KPI tile slides the board to its lane (it replaces the
          lane chips); it never filters a ticket. */}
      <TicketsHero
        title={<span className="flex items-center gap-2">
          Kanban board
          {roleDisplay === 'INTERN' && (
            <span className="apex-tip-host inline-flex" tabIndex={0} aria-label="You can move only tickets where you are the reporter or assignee.">
              <Info size={16} strokeWidth={1.8} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
              <span className="apex-tip" role="tooltip">You can move only tickets where you are the reporter or assignee.</span>
            </span>
          )}
        </span>}
        actions={<>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]"
            aria-label="Refresh Kanban board"
            title="Refresh Kanban board"
          >
            <RefreshCw size={16} strokeWidth={1.8} className={cn(isFetching && 'animate-spin')} />
          </button>
          <CreateTicketLink className="apex-btn-new-ticket">
            <Plus size={16} /> <span className="max-sm:sr-only">New ticket</span>
          </CreateTicketLink>
        </>}
        filters={<>
        <label className="relative w-full sm:w-[260px]">
          <span className="sr-only">Search Kanban tickets</span>
          <Search size={16} strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search tickets…"
            className="h-8 w-full rounded-[12px] border bg-[var(--surface-card)] pl-9 pr-9 text-[14px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)]"
            style={{ borderColor: 'var(--border-primary)' }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[8px] p-1 hover:bg-[var(--bg-tertiary)]"
              aria-label="Clear Kanban search"
            >
              <X size={14} />
            </button>
          )}
        </label>
        <label className="relative w-full sm:w-[170px]">
          <span className="sr-only">Filter Kanban by department</span>
          <Select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            disabled={Boolean(topBarDepartment)}
            title={topBarDepartment ? lockedByTopBarHint(topBarDepartment.name) : undefined}
            className="w-full"
            triggerClassName="h-8 w-full cursor-pointer rounded-[12px] border !border-[#C9D6EA] !shadow-[0_1px_2px_rgba(0,11,43,.22),0_4px_12px_rgba(0,11,43,.16)] bg-[var(--surface-card)] pl-3 pr-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">All departments</option>
            {Array.isArray(departments) && departments.map((d: any) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </label>
        </>}
        kpiLabel="Jump to a lane"
        kpis={[
          { key: 'ALL', count: KANBAN_COLUMNS.reduce((sum, col) => sum + (localKanban[col.key] ?? []).length, 0), onClick: () => goToLane(KANBAN_COLUMNS[0].key) },
          ...KANBAN_COLUMNS.map((col) => ({
            key: col.key,
            count: (localKanban[col.key] ?? []).length,
            active: narrowBoard && activeLane === col.key,
            onClick: () => goToLane(col.key),
          })),
          // Overdue count across the open lanes (Done excluded). Display only: the board has no overdue filter.
          { key: 'OVERDUE', count: KANBAN_COLUMNS.filter((col) => col.key !== 'DONE').reduce((sum, col) => sum + (localKanban[col.key] ?? []).filter((t: any) => t.isOverdue).length, 0) },
        ]}
      />

      {isLoading ? (
        <div className="overflow-x-auto pb-3" aria-label="Loading Kanban board">
          <div className="grid grid-cols-4 gap-4 min-w-[64rem]">
            {KANBAN_COLUMNS.map((col) => <SkeletonKanbanColumn key={col.key} cards={3} />)}
          </div>
        </div>
      ) : isError ? (
        <div className="rounded-[20px] border p-8 text-center" style={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--border-primary)' }} role="alert">
          <AlertTriangle className="mx-auto mb-3" size={20} strokeWidth={1.8} style={{ color: OVERDUE_RED }} />
          <h3 className="m-0 text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Kanban board could not be loaded</h3>
          <p className="mb-4 mt-1 text-[14px]" style={{ color: 'var(--text-secondary)' }}>No ticket was changed.</p>
          <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-[12px] border border-[var(--accent)] px-3 text-[14px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-subtle)]" onClick={() => refetch()}>
            <RefreshCw size={16} strokeWidth={1.8} /> Try again
          </button>
        </div>
      ) : (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={() => setActiveTicket(null)}>
          <div ref={boardRef} onScroll={onBoardScroll} className="relative overflow-x-auto pb-3 snap-x snap-mandatory" aria-label="Ticket Kanban board">
            <div className="grid grid-cols-4 gap-4 min-w-[64rem] items-start">
              {KANBAN_COLUMNS.map((col) => (
                <section key={col.key} className="snap-start" data-lane-section={col.key} aria-label={`${col.title} lane`}>
                  <DroppableColumn
                    col={col}
                    tickets={localKanban[col.key] ?? []}
                    pendingIds={pendingIds}
                    getPrevStatus={getPrevStatus}
                    getNextStatus={getNextStatus}
                    canMoveCard={canMoveCard}
                    onMovePrev={(id) => {
                      const prev = getPrevStatus(col.key);
                      if (prev) moveTicket(id, col.key, prev);
                    }}
                    onMoveNext={(id) => {
                      const next = getNextStatus(col.key);
                      if (next) moveTicket(id, col.key, next);
                    }}
                  />
                </section>
              ))}
            </div>
          </div>

          {/* dnd-kit places the dragged card in screen pixels, so its layer is put back to 100% and only the card inside is scaled. */}
          <div style={{ zoom: 1 / pageScale() }}>
            <DragOverlay dropAnimation={{ duration: 200, easing: 'ease' }}>
              {activeTicket && (
                <div className="rotate-2 scale-105 shadow-xl" style={{ zoom: pageScale() }}>
                  <CardContent ticket={activeTicket} />
                </div>
              )}
            </DragOverlay>
          </div>
        </DndContext>
      )}
    </div>
  );
}
