'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { departmentsApi, lockedByTopBarHint } from '@apex/core-organization-departments/api';
import { usersApi } from '@apex/core-users/api';
import { useAuthStore } from '@apex/core-identity';
import toast from 'react-hot-toast';
import { TicketRow, TicketTableHeader } from '@apex/operations-tickets-lifecycle/components/ticket-row';
import { ticketStatusLabel, TicketsHero } from '@apex/shared-ui';
import { useDebounce } from '@apex/shared-utilities/use-debounce';
import { SearchableSelect, type SearchableSelectProps } from '@apex/shared-ui/components/searchable-select';
import { useSocket } from '@/hooks/useSocket';
import { Plus, Search, RefreshCw, Download, Clock, UserRound, X, ChevronLeft, ChevronRight, Ticket, SquareCheck, FolderInput } from 'lucide-react';
import styles from './tickets-list.module.css';
import { CreatedRangeFilter, rangesFromFilter, serializeDateRanges } from '@apex/shared-ui';
import Link from 'next/link';
import { ticketCount, type MoveTicketsResult } from '@/components/tickets/move-tickets-dialog';
import { MoveToDialog } from '@/components/tickets/move-to-dialog';
import { SelectAllBar } from '@/components/tickets/select-all-bar';
import { CreateTicketLink } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { getCompanyTodayStart, getCompanyTodayEnd } from '@/lib/company-date';
import {
  mainScrollElement,
  scrollElementTo,
  scrollOf,
  useRecordTicketOpen,
  useRestoreOnce,
  useThrottledScroll,
  useTicketNavState,
} from '@apex/operations-tickets-lifecycle/components/use-ticket-nav-state';
import { pollWhileHealthy } from '@apex/shared-auth';
import { useActiveViewDepartment, useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';

const STATUSES = ['', 'OPEN', 'IN_PROGRESS', 'REVIEW', 'DONE', 'CLOSED'];
const PRIORITIES = ['', 'URGENT', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITY_OPTION_LABELS: Record<string, string> = { '': 'All priorities', URGENT: 'Urgent', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };

/** 32px rounded drop-down with the DESIGN.md look (shared Select, so the open list is rounded too). */
function FilterSelect({ className = '', children, searchable = false, ...props }: SearchableSelectProps) {
  return (
    <SearchableSelect
      {...props}
      searchable={searchable}
      className={`inline-flex min-w-0 max-w-full ${className}`}
      triggerClassName={FILTER_TRIGGER_CLASS}
    >
      {children}
    </SearchableSelect>
  );
}

/** Same look as FilterSelect, for the type-to-search person filter (SearchableSelect draws its own chevron). */
const FILTER_TRIGGER_CLASS = 'h-8 rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] pl-3 pr-2.5 text-[14px] text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-50';

const chipClass = 'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12px] font-semibold transition-colors';
// The chips sit on the hero gradient, so they are solid (owner, 2026-11-25): white when off,
// filled theme blue with white text when on — never see-through.
const chipStyle = (on: boolean) => (on
  ? { borderColor: 'var(--apex-brand, #18468B)', backgroundColor: 'var(--apex-brand, #18468B)', color: '#FFFFFF' }
  : { borderColor: 'var(--apex-line, #E3E7EE)', backgroundColor: '#FFFFFF', color: 'var(--apex-ink, #0A1B42)' });

export default function TicketsPage() {
  const qc = useQueryClient();
  const currentUser = useAuthStore(s => s.user);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({
    status: '',
    priority: '',
    departmentId: '',
    assignedToId: '',
    projectId: '',
    dateFrom: '',
    dateTo: '',
    dateRanges: '',
    dueAfter: '',
    dueBefore: '',
  });
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [myTickets, setMyTickets] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'actionable-review' | 'personal-review' | ''>('');
  const [page, setPage] = useState(1);
  /** The query string the filters were last read from (null until the first read). */
  const [filtersFromUrl, setFiltersFromUrl] = useState<string | null>(null);

  const debouncedSearch = useDebounce(search, 300);

  // Live refresh when any ticket is created or its status changes.
  const refreshTicketLists = () => {
    qc.invalidateQueries({ queryKey: ['tickets'] });
    qc.invalidateQueries({ queryKey: ['ticket-stats'] });
  };
  useSocket({
    onTicketCreated: refreshTicketLists,
    onTicketStatusChanged: refreshTicketLists,
  });

  useEffect(() => {
    const params = new URLSearchParams(queryString);
    const quickFilter = params.get('filter') || params.get('risk') || '';
    const dueToday = quickFilter === 'due-today';
    const start = getCompanyTodayStart();
    const end = getCompanyTodayEnd();

    setSearch(params.get('search') || '');
    setFilters({
      status: params.get('status') || '',
      priority: params.get('priority') || '',
      departmentId: params.get('departmentId') || params.get('department') || '',
      assignedToId: params.get('assignedToId') || params.get('assignee') || '',
      projectId: params.get('projectId') || '',
      dateFrom: params.get('dateFrom') || '',
      dateTo: params.get('dateTo') || '',
      dateRanges: params.get('dateRanges') || '',
      dueAfter: dueToday ? start.toISOString() : (params.get('dueAfter') || ''),
      dueBefore: dueToday ? end.toISOString() : (params.get('dueBefore') || ''),
    });
    setOverdueOnly(params.get('overdue') === 'true' || quickFilter === 'overdue');
    setMyTickets(params.get('mine') === 'true' || quickFilter === 'mine');
    setReviewFilter(quickFilter === 'actionable-review' || quickFilter === 'personal-review' ? quickFilter : '');
    setPage(Math.max(1, Number(params.get('page')) || 1));
    setFiltersFromUrl(queryString);
  }, [queryString]);

  const updateQuery = (updates: Record<string, string | number | null | undefined>) => {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(updates).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') params.delete(key);
      else params.set(key, String(value));
    });
    const next = params.toString();
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  const extraFilters: Record<string, any> = {};
  ['assignedToId', 'projectId', 'dateFrom', 'dateTo', 'dateRanges', 'dueAfter', 'dueBefore'].forEach((key) => {
    const value = (filters as any)[key];
    if (value) extraFilters[key] = value;
  });
  if (overdueOnly) extraFilters.overdue = 'true';
  // The server decides what is mine: assigned to me, plus the asset and office supplies requests I raised.
  if (myTickets) { extraFilters.mine = 'true'; delete extraFilters.assignedToId; }
  if (reviewFilter) extraFilters.filter = reviewFilter;

  // The top-bar department locks the page's department filter.
  const viewDepartment = useActiveViewDepartment();
  const effectiveFilters = viewDepartment ? { ...filters, departmentId: viewDepartment.id } : filters;

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['tickets', { ...effectiveFilters, ...extraFilters, search: debouncedSearch }, page],
    queryFn: () => ticketsApi.getAll({ ...effectiveFilters, ...extraFilters, search: debouncedSearch, page, limit: 25 }) as Promise<any>,
    // Time Left follows each assignee's work timer, which their own break / end
    // day / punch pauses and resumes without touching this page. Poll like Kanban.
    refetchInterval: pollWhileHealthy(30_000),
    refetchOnWindowFocus: true,
  });

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () => departmentsApi.getAll() as Promise<any[]>,
  });

  // Assignee filter options: GET /users is already scoped by role (leads and
  // managers see their managed departments), the same scope as assignment.
  const roleNameForFilters = (currentUser?.role as any)?.name ?? currentUser?.role ?? '';
  const viewDepartmentName = useActiveViewDepartmentName();
  const canFilterByAssignee = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleNameForFilters);
  const { data: assigneeOptions } = useQuery({
    queryKey: ['ticket-filter-assignees'],
    queryFn: () => usersApi.getAll({ limit: 100 }) as Promise<any>,
    enabled: canFilterByAssignee,
    staleTime: 5 * 60_000,
  });
  // Active people only.
  const assigneeList: any[] = (Array.isArray(assigneeOptions) ? assigneeOptions : assigneeOptions?.users ?? [])
    .filter((u: any) => u.isActive !== false);

  const { data: stats } = useQuery({
    queryKey: ['ticket-stats'],
    queryFn: () => ticketsApi.getStats() as Promise<any>,
  });

  const setFilter = (key: string, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
    updateQuery({ [key]: value || null, page: null, filter: null });
  };

  const tickets = data?.tickets || [];
  const total = data?.total || 0;

  // Back / Forward / refresh: filters, search and page come back from the URL;
  // the scroll position comes back from navigation state.
  const listPath = queryString ? `${pathname}?${queryString}` : pathname;
  const nav = useTicketNavState('tickets', listPath, currentUser?.id);
  const pageRef = useRef<HTMLDivElement>(null);
  // Nothing is saved until the restored position has been applied, so an
  // early save can never overwrite it with the top of an empty list.
  const restoreApplied = useRef(false);
  const saveNav = () => {
    if (restoreApplied.current) nav.save({ tab: 'all', scroll: scrollOf(mainScrollElement()) });
  };
  // Ready once the list on screen is the one the URL asks for (the search box
  // is debounced) and its rows have loaded.
  const listReady = nav.checked && filtersFromUrl === queryString && debouncedSearch === search && !isLoading;
  useRestoreOnce(listReady, (force) => {
    const s = nav.restored?.scroll;
    if (s && !scrollElementTo(mainScrollElement(), s, force)) return false;
    restoreApplied.current = true;
    return true;
  });
  useThrottledScroll(() => [mainScrollElement()], saveNav, nav.checked);
  useRecordTicketOpen(pageRef, currentUser?.id, listPath);

  const statusCounts = (stats?.byStatus || []).reduce((acc: any, s: any) => {
    acc[s.status] = s._count;
    return acc;
  }, {});

  // Select → tick tickets → Move to. Ticks are kept while paging through the same
  // list, and belong to the filters they were made under: with other filters the
  // selection is empty, so a ticket that was filtered out is never moved.
  const [selecting, setSelecting] = useState(false);
  const [ticks, setTicks] = useState<{ scope: string; byId: Record<string, any> }>({ scope: '', byId: {} });
  const [moving, setMoving] = useState(false);
  const selectionScope = JSON.stringify([effectiveFilters, extraFilters, search]);
  const selected = ticks.scope === selectionScope ? ticks.byId : {};
  const selectedTickets = Object.values(selected);
  const stopSelecting = () => { setSelecting(false); setTicks({ scope: '', byId: {} }); };
  const toggleSelected = (ticket: any) => setTicks((current) => {
    const byId = current.scope === selectionScope ? { ...current.byId } : {};
    if (byId[ticket.id]) delete byId[ticket.id];
    else byId[ticket.id] = ticket;
    return { scope: selectionScope, byId };
  });
  const pageIds: string[] = tickets.map((t: any) => t.id);
  const pageTicked = pageIds.length > 0 && pageIds.every((id) => selected[id]);
  const setTickets = (list: any[], keep = true) => setTicks({
    scope: selectionScope,
    byId: { ...(keep ? selected : {}), ...Object.fromEntries(list.map((t) => [t.id, t])) },
  });
  const [selectingAll, setSelectingAll] = useState(false);
  /** Every ticket the filters list, on all pages (ids only). */
  const selectEveryPage = async () => {
    setSelectingAll(true);
    try {
      const all = await (ticketsApi.getSelectIds({ ...effectiveFilters, ...extraFilters, search: debouncedSearch }) as unknown as Promise<{ tickets: any[] }>);
      setTickets(all.tickets, false);
    } catch (e: any) {
      toast.error(e?.message || 'The tickets could not be selected. Please try again.');
    } finally {
      setSelectingAll(false);
    }
  };
  const ticketsChangedStatus = (moved: number, label: string) => {
    refreshTicketLists();
    if (moved > 0) toast.success(`${ticketCount(moved)} moved to ${label}`);
  };
  const ticketsMoved = (result: MoveTicketsResult) => {
    stopSelecting();
    refreshTicketLists();
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: ['project'] });
    if (result.moved > 0) toast.success(`${ticketCount(result.moved)} moved to ${result.project.name}`);
    else if (result.notMoved.length === 0) toast(`Already in ${result.project.name}`);
  };

  const hasActiveFilters = search || Object.values(filters).some(Boolean) || overdueOnly || myTickets || reviewFilter;

  return (
    <div ref={pageRef} className={`apex-tickets apex-green-section ${styles.root} space-y-6`}>
      {/* Hero (owner, 2026-11-25): title + Refresh / Export / New ticket, the filters, then the
          five stage KPIs. A KPI tile filters the list exactly like the old status tabs did. */}
      <TicketsHero
        title="Tickets"
        actions={<>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]"
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw size={18} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await ticketsApi.exportCsv({ ...filters, ...extraFilters, search: debouncedSearch });
              } catch (e: any) {
                toast.error(e?.message || 'Export failed. Please try again.');
              }
            }}
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]"
            title="Export CSV"
          >
            <Download size={16} strokeWidth={1.8} />
            Export
          </button>
          <CreateTicketLink className="apex-btn-new-ticket">
            <Plus size={16} strokeWidth={1.8} />
            New ticket
          </CreateTicketLink>
          {selectedTickets.length > 0 ? (
            <button
              type="button"
              onClick={() => setMoving(true)}
              className="apex-btn-new-ticket"
              style={{ backgroundColor: 'var(--apex-brand, #18468B)', borderColor: 'var(--apex-brand, #18468B)', color: '#FFFFFF' }}
              title="Move the selected tickets"
            >
              <FolderInput size={16} strokeWidth={1.8} />
              Move to ({selectedTickets.length})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
              aria-pressed={selecting}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]"
              title={selecting ? 'Stop selecting tickets' : 'Select tickets to move'}
            >
              <SquareCheck size={16} strokeWidth={1.8} />
              Select
            </button>
          )}
          {selecting && (
            <button
              type="button"
              onClick={stopSelecting}
              className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]"
              title="Cancel selection"
              aria-label="Cancel selection"
            >
              <X size={18} strokeWidth={1.8} />
            </button>
          )}
        </>}
        filters={<>
          <div className="relative w-full min-w-0 sm:w-[220px]">
            <Search size={16} strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              type="text"
              placeholder="Search tickets…"
              aria-label="Search tickets"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); updateQuery({ search: e.target.value || null, page: null }); }}
              className="h-8 w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] pl-9 pr-3 text-[14px] text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]"
            />
          </div>

          <FilterSelect
            aria-label="Priority"
            value={filters.priority}
            onChange={(e) => setFilter('priority', e.target.value)}
          >
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_OPTION_LABELS[p] ?? p}</option>)}
          </FilterSelect>

          <FilterSelect
            aria-label="Department"
            className="w-[150px]"
            value={effectiveFilters.departmentId}
            onChange={(e) => setFilter('departmentId', e.target.value)}
            disabled={Boolean(viewDepartment)}
            title={viewDepartment ? lockedByTopBarHint(viewDepartment.name) : undefined}
          >
            <option value="">All departments</option>
            {Array.isArray(departments) && departments.map((d: any) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </FilterSelect>

          {canFilterByAssignee && (
            <SearchableSelect
              aria-label="Assignee"
              className="w-[140px] min-w-0 max-w-full"
              triggerClassName={FILTER_TRIGGER_CLASS}
              value={myTickets ? '' : filters.assignedToId}
              disabled={myTickets}
              onChange={(e) => setFilter('assignedToId', e.target.value)}
            >
              <option value="">All assignees</option>
              {assigneeList.map((u: any) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </SearchableSelect>
          )}

          <CreatedRangeFilter
            ranges={rangesFromFilter(filters.dateFrom, filters.dateTo, filters.dateRanges)}
            onApply={(ranges) => {
              // One range keeps the old dateFrom / dateTo; several travel as dateRanges.
              const one = ranges.length === 1 ? ranges[0] : null;
              const dateFrom = one?.from ?? '';
              const dateTo = one?.to ?? '';
              const dateRanges = ranges.length > 1 ? serializeDateRanges(ranges) : '';
              setFilters((current) => ({ ...current, dateFrom, dateTo, dateRanges }));
              setPage(1);
              updateQuery({ dateFrom: dateFrom || null, dateTo: dateTo || null, dateRanges: dateRanges || null, page: null, filter: null });
            }}
          />

          {/* My Tickets toggle */}
          <button
            type="button"
            aria-pressed={myTickets}
            onClick={() => {
              const next = !myTickets;
              setMyTickets(next);
              setPage(1);
              updateQuery({ mine: next ? 'true' : null, assignedToId: null, filter: null, page: null });
            }}
            className={chipClass}
            style={chipStyle(myTickets)}
            title="Tickets assigned to me, and requests I raised"
          >
            <UserRound size={14} strokeWidth={1.8} />My tickets
          </button>

          {reviewFilter && <button
            type="button"
            onClick={() => { setReviewFilter(''); setPage(1); updateQuery({ filter: null, page: null }); }}
            className={chipClass}
            style={chipStyle(true)}
            aria-label={`Remove filter: ${reviewFilter === 'personal-review' ? 'My in-review work' : 'My review queue'}`}
          >{reviewFilter === 'personal-review' ? 'My in-review work' : 'My review queue'}<X size={14} strokeWidth={1.8} aria-hidden="true" /></button>}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFilters({ status: '', priority: '', departmentId: '', assignedToId: '', projectId: '', dateFrom: '', dateTo: '', dateRanges: '', dueAfter: '', dueBefore: '' });
                setOverdueOnly(false);
                setMyTickets(false);
                setReviewFilter('');
                setPage(1);
                router.replace(pathname, { scroll: false });
              }}
              className="inline-flex h-8 items-center whitespace-nowrap rounded-[12px] bg-[#FFFFFF] px-3 text-[14px] font-semibold text-[var(--apex-brand,#18468B)] hover:bg-[var(--apex-wash,#F0F7FF)]"
            >
              Clear filters
            </button>
          )}
        </>}
        kpis={['', 'OPEN', 'IN_PROGRESS', 'REVIEW', 'DONE'].map((status) => ({
          key: status || 'ALL',
          count: status ? (statusCounts[status] ?? 0) : (Object.values(statusCounts) as number[]).reduce((sum, n) => sum + (Number(n) || 0), 0),
          active: filters.status === status,
          onClick: () => setFilter('status', status),
        })).concat([{
          // Overdue KPI replaces the Overdue chip (owner, 2026-11-25): same toggle, same query param.
          key: 'OVERDUE',
          count: stats?.overdue ?? 0,
          active: overdueOnly,
          onClick: () => {
              const next = !overdueOnly;
              setOverdueOnly(next);
              setPage(1);
              updateQuery({ overdue: next ? 'true' : null, filter: null, page: null });
            },
        }])}
      />

      {selecting && (
        <SelectAllBar
          count={selectedTickets.length}
          total={total}
          pageCount={pageIds.length}
          pageTicked={pageTicked}
          busy={selectingAll || debouncedSearch !== search}
          onTickPage={() => setTickets(tickets)}
          onTickEverything={selectEveryPage}
          onClear={() => setTicks({ scope: '', byId: {} })}
        />
      )}

      <section className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-5">
        {/* Tickets table */}
        <div>
          <div className={selecting ? 'pl-9' : undefined}><TicketTableHeader /></div>

          {isLoading ? (
            <div className="grid gap-2.5 pt-2.5" aria-busy="true" aria-label="Loading tickets">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="h-11 rounded-[14px] bg-[var(--bg-tertiary)]" />
              ))}
            </div>
          ) : tickets.length > 0 ? (
            <div>
              {tickets.map((ticket: any) => (selecting ? (
                <div key={ticket.id} className="flex items-stretch">
                  <label className="flex w-9 shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      checked={Boolean(selected[ticket.id])}
                      onChange={() => toggleSelected(ticket)}
                      aria-label={`Select ${ticket.ticketId}: ${ticket.title}`}
                      className="h-[18px] w-[18px] cursor-pointer accent-[var(--accent)]"
                    />
                  </label>
                  <div className="min-w-0 flex-1"><TicketRow ticket={ticket} /></div>
                </div>
              ) : <TicketRow key={ticket.id} ticket={ticket} />))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
              <Ticket size={24} strokeWidth={1.8} className="text-[var(--accent)]" aria-hidden="true" />
              <p className="m-0 text-[16px] font-bold leading-6 text-[var(--text-primary)]">No tickets found</p>
              <CreateTicketLink className="mt-1 inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-[12px] bg-[var(--accent)] px-3 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]">
                <Plus size={16} strokeWidth={1.8} />
                New ticket
              </CreateTicketLink>
            </div>
          )}
        </div>

        {total > 25 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-[12px] leading-4 text-[var(--text-secondary)]">
              Showing {Math.min((page - 1) * 25 + 1, total)}–{Math.min(page * 25, total)} of {total}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = Math.max(1, page - 1);
                  setPage(next);
                  updateQuery({ page: next > 1 ? next : null });
                }}
                disabled={page === 1}
                className="inline-flex h-8 items-center gap-1 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronLeft size={16} strokeWidth={1.8} />
                Previous
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = page + 1;
                  setPage(next);
                  updateQuery({ page: next });
                }}
                disabled={page * 25 >= total}
                className="inline-flex h-8 items-center gap-1 rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-3 text-[14px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
                <ChevronRight size={16} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        )}
      </section>

      {moving && (
        <MoveToDialog
          tickets={selectedTickets}
          canMoveStatus={canFilterByAssignee}
          onProjectMoved={ticketsMoved}
          onStatusMoved={ticketsChangedStatus}
          onDeselect={(ids) => setTicks((current) => ({
            ...current,
            byId: Object.fromEntries(Object.entries(current.byId).filter(([id]) => !ids.includes(id))),
          }))}
          onDone={stopSelecting}
          onClose={() => setMoving(false)}
        />
      )}
    </div>
  );
}
