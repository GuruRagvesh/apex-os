'use client';

import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { projectsApi } from '../api';
import { departmentsApi, lockedByTopBarHint, useTopBarDepartment } from '@apex/core-organization-departments/api';
import { teamsApi } from '@apex/workforce-teams/api';
import { useAuthStore } from '@apex/core-identity';
import {
  PROJECT_HEALTH_TONE, PROJECT_STATUS_LABELS, PROJECT_STATUS_TONE,
  projectHealthKey, projectStatusTone, projectTicketCounts,
} from '../lib/project-status';
import { SearchableSelect, Select, TicketPriority, TicketsHero } from '@apex/shared-ui';
import { cn, formatDate } from '@apex/shared-utilities';
import { Plus, Ticket, Search, ChevronLeft, ChevronRight, RefreshCw, Building2, Clock, FolderOpen, Info } from 'lucide-react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useDebounce } from '@apex/shared-utilities/use-debounce';
import Link from 'next/link';
import toast from 'react-hot-toast';
import {
  Avatar, BTN_MD, BTN_OUTLINE, BTN_PRIMARY, BTN_SM, Box, FIELD_LABEL, FilterSelect, INPUT,
  OVERDUE_RED, Popup, ProgressBar, SELECT, Spinner, TEXTAREA, ToneBadge,
} from './project-ui';

const PAGE_SIZE = 24;
const STATUS_OPTIONS = ['ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED', 'ARCHIVED'];
/** Hero tiles that filter by status (At risk is a count only). */
const KPI_STATUSES = ['ACTIVE', 'ON_HOLD', 'COMPLETED'] as const;

function ProjectCard({ project }: { project: any }) {
  const members = project.members?.slice(0, 4) || [];
  const tickets = project.tickets || [];

  const counts = projectTicketCounts(tickets);
  const progress = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
  const health = PROJECT_HEALTH_TONE[projectHealthKey(counts, progress)];
  const pastDue = project.endDate && new Date(project.endDate) < new Date();
  const extraMembers = (project._count?.members || 0) - 4;

  return (
    <Link
      href={`/projects/${project.id}`}
      className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] transition-shadow hover:shadow-[0_8px_20px_rgba(0,11,43,.10)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="block text-[12px] leading-4 text-[var(--text-secondary)]">{project.projectId}</span>
          <h3 className="m-0 mt-0.5 text-[16px] font-bold leading-6 text-[var(--text-primary)] [overflow-wrap:anywhere]">{project.name}</h3>
        </div>
        <ToneBadge tone={projectStatusTone(project.status)} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ToneBadge tone={health} title={health.hint} />
        <TicketPriority priority={project.priority} />
      </div>

      {project.description && (
        <p className="m-0 line-clamp-2 text-[14px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{project.description}</p>
      )}

      {/* Ticket status breakdown */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold leading-4">
        <span className="text-[var(--text-secondary)]">{counts.active} active</span>
        {counts.review > 0 && (
          <>
            <span aria-hidden="true" className="text-[var(--text-secondary)]">·</span>
            <span style={{ color: '#977428' }}>{counts.review} in review</span>
          </>
        )}
        {counts.overdue > 0 && (
          <>
            <span aria-hidden="true" className="text-[var(--text-secondary)]">·</span>
            <span className="inline-flex items-center gap-1" style={{ color: OVERDUE_RED }}>
              <Clock size={12} strokeWidth={1.8} aria-hidden="true" />{counts.overdue} overdue
            </span>
          </>
        )}
      </div>

      {/* Progress */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[12px] leading-4">
          <span className="min-w-0 text-[var(--text-secondary)]">
            Progress
            {project.endDate && (
              <>
                {' · '}
                <span style={pastDue ? { color: OVERDUE_RED, fontWeight: 600 } : undefined}>Due {formatDate(project.endDate)}</span>
              </>
            )}
          </span>
          <span className="font-bold tabular-nums text-[var(--text-primary)]">{progress}%</span>
        </div>
        <ProgressBar value={progress} />
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-primary)] pt-3 text-[12px] leading-4 text-[var(--text-secondary)]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {project.department && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Building2 size={14} strokeWidth={1.8} aria-hidden="true" className="flex-none" />
              <span className="truncate">{project.department.name}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Ticket size={14} strokeWidth={1.8} aria-hidden="true" />
            {project._count?.tickets || 0} tickets
          </span>
        </div>
        <div className="flex -space-x-1.5">
          {members.map((m: any) => (
            <span key={m.id} className="rounded-full ring-2 ring-[var(--surface-card)]">
              <Avatar name={m.user?.name} title={m.user?.name} />
            </span>
          ))}
          {extraMembers > 0 && (
            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--surface-card)] px-1 text-[12px] font-bold text-[var(--accent)] ring-2 ring-[var(--surface-card)]">
              +{extraMembers}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export default function ProjectsPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const roleName = (user?.role as any)?.name ?? user?.role ?? '';
  // Team Leads create in their own department (the API enforces the scope).
  const canCreate = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const [showNew, setShowNew] = useState(false);
  const emptyForm = () => ({
    name: '', description: '', priority: 'MEDIUM', departmentId: '', endDate: '',
    outputTargetMinutes: '', teamTargets: {} as Record<string, string>,
  });
  const [form, setForm] = useState(emptyForm);
  // Set when the form was opened from a won deal: the server links the deal and its client.
  const [dealId, setDealId] = useState<string | null>(null);

  const closeNew = () => { setShowNew(false); setDealId(null); };

  // Search, status, department and page live in the URL, so Back and a
  // reload return to the same list. All filtering and counting is done by the
  // API inside the caller's scope; the page never filters a partial list.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const statusFilter = searchParams.get('status') ?? '';
  // The admin's top-bar department locks the department filter (the
  // department list then holds only that one, so the dropdown is hidden).
  const topBarDepartment = useTopBarDepartment(['ADMIN', 'SUPER_ADMIN'].includes(roleName));
  const deptFilter = topBarDepartment?.id ?? searchParams.get('department') ?? '';
  const urlSearch = searchParams.get('q') ?? '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const [searchInput, setSearchInput] = useState(urlSearch);
  const debouncedSearch = useDebounce(searchInput.trim(), 300);

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v); else next.delete(k);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // Quick Access deep-link: open the existing form, then remove the one-shot
  // query flag so refreshing or returning to the page does not reopen it.
  useEffect(() => {
    if (searchParams.get('create') !== '1' || !canCreate) return;
    setShowNew(true);
    const next = new URLSearchParams(searchParams.toString());
    setDealId(searchParams.get('deal'));
    next.delete('create');
    next.delete('deal');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [canCreate, pathname, router, searchParams]);

  useEffect(() => {
    if (debouncedSearch !== urlSearch) setParams({ q: debouncedSearch || null, page: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['projects', { q: urlSearch, status: statusFilter, department: deptFilter, page }],
    queryFn: () => projectsApi.getAll({
      search: urlSearch || undefined,
      status: statusFilter || undefined,
      departmentId: deptFilter || undefined,
      page,
      limit: PAGE_SIZE,
    }) as Promise<any>,
    placeholderData: keepPreviousData,
  });

  // Hero tile counts: the same list endpoint and scope (search + department),
  // one row per status, reading only `total`. No new endpoint.
  const countQueryFor = (status: string) => ({
    queryKey: ['projects', 'count', { q: urlSearch, status, department: deptFilter }],
    queryFn: () => projectsApi.getAll({
      search: urlSearch || undefined,
      status: status || undefined,
      departmentId: deptFilter || undefined,
      page: 1,
      limit: 1,
    }) as Promise<any>,
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });
  const { data: allCountData } = useQuery({ ...countQueryFor(''), enabled: Boolean(statusFilter) });
  const { data: activeCountData } = useQuery(countQueryFor('ACTIVE'));
  const { data: onHoldCountData } = useQuery(countQueryFor('ON_HOLD'));
  const { data: completedCountData } = useQuery(countQueryFor('COMPLETED'));
  const totalOf = (d: any): number | undefined => (Array.isArray(d) ? d.length : typeof d?.total === 'number' ? d.total : undefined);

  const { data: departments } = useQuery({
    // Every department: forms may pick one outside the top-bar filter.
    queryKey: ['departments', 'all-company'],
    queryFn: () => departmentsApi.getAllCompany() as Promise<any[]>,
  });
  const selectedDepartment = (Array.isArray(departments) ? departments : []).find((d: any) => d.id === form.departmentId);
  const isContentDepartment = ['content', 'content sales'].includes(String(selectedDepartment?.name ?? '').trim().toLowerCase());
  const { data: departmentTeams = [] } = useQuery({
    queryKey: ['teams', form.departmentId],
    queryFn: () => teamsApi.getAll(form.departmentId) as Promise<any[]>,
    enabled: showNew && isContentDepartment && Boolean(form.departmentId),
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => projectsApi.create(data),
    onSuccess: (p: any) => {
      toast.success(`Project ${p.projectId} created!`);
      qc.invalidateQueries({ queryKey: ['projects'] });
      closeNew();
      setForm(emptyForm());
      if (dealId) router.push(`/projects/${p.id}`);
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to create project'),
  });

  const projectList: any[] = Array.isArray(data) ? data : (data?.projects || []);
  const totalPages: number = Array.isArray(data) ? 1 : Math.max(1, data?.totalPages ?? 1);
  // A locked top-bar department is not a page filter the user can clear here.
  const hasFilters = Boolean(urlSearch || statusFilter || (!topBarDepartment && deptFilter));
  const deptOptions: any[] = Array.isArray(departments) ? departments : [];
  const clearFilters = () => { setSearchInput(''); setParams({ q: null, status: null, department: null, page: null }); };

  // "All" = every status in the current search/department scope.
  const allCount = statusFilter ? totalOf(allCountData) : (data ? totalOf(data) : undefined);
  const statusCount: Record<string, number | undefined> = {
    ACTIVE: totalOf(activeCountData),
    ON_HOLD: totalOf(onHoldCountData),
    COMPLETED: totalOf(completedCountData),
  };
  // At risk: projects on this page with an overdue ticket (the card's rule). Count only.
  const atRiskCount = data ? projectList.filter((p: any) => projectTicketCounts(p.tickets || []).overdue > 0).length : undefined;

  const submitCreate = () => form.name && createMutation.mutate({
    name: form.name,
    ...(dealId ? { dealId } : {}),
    description: form.description,
    priority: form.priority,
    departmentId: form.departmentId || null,
    endDate: form.endDate ? new Date(form.endDate).toISOString() : null,
    outputTargetMinutes: form.outputTargetMinutes || null,
    teamAssignments: Object.entries(form.teamTargets).map(([teamId, outputTargetMinutes]) => ({
      teamId,
      outputTargetMinutes: outputTargetMinutes || null,
    })),
  });

  return (
    <div className="apex-tickets apex-green-section min-w-0 space-y-4">
      <TicketsHero
        title="Projects"
        kpiLabel="Projects by status"
        tones={PROJECT_STATUS_TONE}
        kpiColumns={5}
        actions={<>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#E3E7EE] bg-[#FFFFFF] text-[#0A1B42] transition-colors hover:bg-[#F0F7FF]"
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw size={18} strokeWidth={1.8} className={cn(isFetching && 'animate-spin')} />
          </button>
          {canCreate && (
            <button type="button" onClick={() => setShowNew(true)} className="apex-btn-new-ticket">
              <Plus size={16} strokeWidth={1.8} />New project
            </button>
          )}
        </>}
        filters={<>
          <div className="relative w-full min-w-0 sm:w-[260px]">
            <Search size={16} strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[var(--text-secondary)]" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-8 w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] pl-9 pr-3 text-[14px] text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]"
              placeholder="Search by name or project ID"
              aria-label="Search projects"
            />
          </div>
          <FilterSelect
            value={statusFilter}
            onChange={(e) => setParams({ status: e.target.value || null, page: null })}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABELS[s] ?? s.replace('_', ' ')}</option>)}
          </FilterSelect>
          {deptOptions.length > 1 && (
            <FilterSelect
              value={deptFilter}
              onChange={(e) => setParams({ department: e.target.value || null, page: null })}
              className="w-[180px]"
              searchable
              searchPlaceholder="Type a department…"
              aria-label="Filter by department"
              disabled={Boolean(topBarDepartment)}
              title={topBarDepartment ? lockedByTopBarHint(topBarDepartment.name) : undefined}
            >
              <option value="">All departments</option>
              {deptOptions.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </FilterSelect>
          )}
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-8 items-center whitespace-nowrap rounded-[12px] bg-[#FFFFFF] px-3 text-[14px] font-semibold text-[#18468B] hover:bg-[#F0F7FF]"
            >
              Clear filters
            </button>
          )}
        </>}
        kpis={[
          { key: 'ALL', count: allCount, active: !statusFilter, onClick: () => setParams({ status: null, page: null }) },
          ...KPI_STATUSES.map((s) => ({
            key: s,
            count: statusCount[s],
            active: statusFilter === s,
            onClick: () => setParams({ status: statusFilter === s ? null : s, page: null }),
          })),
          { key: 'AT_RISK', count: atRiskCount },
        ]}
      />

      {/* New project pop-up */}
      {showNew && (
        <Popup
          title="New project"
          titleId="new-project-title"
          onClose={closeNew}
          footer={<>
            <button type="button" onClick={closeNew} className={cn(BTN_OUTLINE, BTN_MD)}>
              Cancel
            </button>
            <button
              type="button"
              onClick={submitCreate}
              disabled={createMutation.isPending || !form.name}
              className={cn(BTN_PRIMARY, BTN_MD)}
            >
              {createMutation.isPending ? 'Creating...' : 'Create project'}
            </button>
          </>}
        >
          {dealId && <p className="m-0 text-[14px] text-[var(--text-secondary)]">This project starts from a won deal. The deal and its client are linked when you create it.</p>}
          <div>
            <label className={FIELD_LABEL} htmlFor="np-name">Project name *</label>
            <input id="np-name" type="text" value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} className={INPUT} placeholder="e.g., Office Network Upgrade" />
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="np-desc">Description</label>
            <textarea id="np-desc" value={form.description} onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))} className={TEXTAREA} rows={3} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label className={FIELD_LABEL} htmlFor="np-priority">Priority</label>
              <Select id="np-priority" value={form.priority} onChange={(e) => setForm(f => ({ ...f, priority: e.target.value }))} className="w-full" triggerClassName={SELECT}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map(p => <option key={p} value={p}>{p}</option>)}
              </Select>
            </div>
            <div className="min-w-0">
              <label className={FIELD_LABEL} htmlFor="np-dept">Department</label>
              <SearchableSelect id="np-dept" value={form.departmentId} onChange={(e) => setForm(f => ({ ...f, departmentId: e.target.value, teamTargets: {}, outputTargetMinutes: '' }))} className="w-full" triggerClassName={SELECT} searchPlaceholder="Type a department…">
                <option value="">Select...</option>
                {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SearchableSelect>
            </div>
          </div>
          {isContentDepartment && (departmentTeams as any[]).length > 0 ? (
            <div>
              <span className={cn(FIELD_LABEL, 'flex items-center gap-1')}>
                Teams and productivity benchmarks
                <span className="apex-tip-host inline-flex" tabIndex={0} aria-label="About team targets">
                  <Info size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span className="apex-tip" role="tooltip">Select teams, then optionally set an independent Minutes of output per day target for each.</span>
                </span>
              </span>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-[14px] border border-[var(--border-primary)] p-2">
                {(departmentTeams as any[]).map((team: any) => {
                  const selected = Object.prototype.hasOwnProperty.call(form.teamTargets, team.id);
                  return (
                    <div key={team.id} className="flex min-h-10 flex-wrap items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selected}
                        aria-label={team.name}
                        onChange={(e) => setForm((f) => {
                          const next = { ...f.teamTargets };
                          if (e.target.checked) next[team.id] = '';
                          else delete next[team.id];
                          return { ...f, teamTargets: next, outputTargetMinutes: e.target.checked ? '' : f.outputTargetMinutes };
                        })}
                      />
                      <span className="min-w-0 flex-1 text-[14px] text-[var(--text-primary)]">{team.name}</span>
                      {selected && (
                        <input
                          type="number" min={1} max={1440} step={1}
                          value={form.teamTargets[team.id]}
                          onChange={(e) => setForm((f) => ({ ...f, teamTargets: { ...f.teamTargets, [team.id]: e.target.value } }))}
                          className="apex-input !h-10 !w-36 !rounded-[12px] !text-[14px]"
                          placeholder="Minutes/day"
                          aria-label={`Minutes of output per day for ${team.name}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <label className={FIELD_LABEL} htmlFor="np-minutes">Minutes of output per day (optional)</label>
              <input id="np-minutes" type="number" min={1} max={1440} step={1} value={form.outputTargetMinutes}
                onChange={(e) => setForm((f) => ({ ...f, outputTargetMinutes: e.target.value }))}
                className={INPUT} placeholder="1 to 1440" />
            </div>
          )}
          <div>
            <label className={FIELD_LABEL} htmlFor="np-end">End date</label>
            <input id="np-end" type="date" value={form.endDate} onChange={(e) => setForm(f => ({ ...f, endDate: e.target.value }))} className={INPUT} />
          </div>
        </Popup>
      )}

      {isLoading ? (
        <Box><Spinner label="Loading projects" /></Box>
      ) : isError ? (
        <Box className="flex flex-col items-center justify-center gap-3 py-12 text-center">
          <p className="m-0 text-[14px] font-semibold" style={{ color: OVERDUE_RED }}>Failed to load projects.</p>
          <button type="button" onClick={() => refetch()} className={cn(BTN_OUTLINE, BTN_SM)}>Retry</button>
        </Box>
      ) : projectList.length > 0 ? (
        <>
          <div className={cn('grid grid-cols-1 gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3', isFetching && 'opacity-70')}>
            {projectList.map((p: any) => <ProjectCard key={p.id} project={p} />)}
          </div>
          {totalPages > 1 && (
            <nav className="flex flex-wrap items-center justify-center gap-3" aria-label="Project pages">
              <button
                type="button"
                onClick={() => setParams({ page: page > 2 ? String(page - 1) : null })}
                disabled={page <= 1}
                className={cn(BTN_OUTLINE, BTN_SM)}
              >
                <ChevronLeft size={16} strokeWidth={1.8} /> Previous
              </button>
              <span className="text-[14px] text-[var(--text-secondary)]">Page {page} of {totalPages}</span>
              <button
                type="button"
                onClick={() => setParams({ page: String(page + 1) })}
                disabled={page >= totalPages}
                className={cn(BTN_OUTLINE, BTN_SM)}
              >
                Next <ChevronRight size={16} strokeWidth={1.8} />
              </button>
            </nav>
          )}
        </>
      ) : (
        <Box className="flex flex-col items-center gap-2 px-4 py-12 text-center">
          <FolderOpen size={32} strokeWidth={1.8} className="text-[var(--accent)]" aria-hidden="true" />
          <h3 className="m-0 text-[16px] font-bold leading-6 text-[var(--text-primary)]">{hasFilters ? 'No projects match your filters' : 'No projects yet'}</h3>
          <p className="m-0 max-w-md text-[14px] leading-5 text-[var(--text-secondary)]">
            {hasFilters ? 'Try a different search, status or department.' : 'Create a project to group related tickets and track progress'}
          </p>
          {canCreate && !hasFilters && (
            <button type="button" onClick={() => setShowNew(true)} className={cn(BTN_PRIMARY, BTN_MD, 'mt-2')}>
              <Plus size={16} strokeWidth={1.8} />New project
            </button>
          )}
          {hasFilters && (
            <button type="button" onClick={clearFilters} className={cn(BTN_OUTLINE, BTN_SM, 'mt-2')}>Clear filters</button>
          )}
        </Box>
      )}
    </div>
  );
}
