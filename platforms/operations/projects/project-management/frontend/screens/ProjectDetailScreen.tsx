'use client';

import { BackButton, SearchableSelect, Select, usePageCrumbs, useConfirmDialog, TicketPriority, TicketTag, avatarBackground } from '@apex/shared-ui';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { usersApi } from '@apex/core-users/api';
import { projectsApi } from '../api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { teamsApi } from '@apex/workforce-teams/api';
import { useAuthStore } from '@apex/core-identity';
import {
  PROJECT_HEALTH_TONE, PROJECT_STATUS_LABELS, projectHealthKey, projectStatusTone, projectTicketCounts,
} from '../lib/project-status';
import { formatRelativeTime } from '@apex/shared-utilities';
import { cn, formatDate } from '@apex/shared-utilities';
import { Edit3, Trash2, UserPlus, X, Archive, RotateCcw, Plus, Search, Check } from 'lucide-react';
import { useDebounce } from '@apex/shared-utilities/use-debounce';
import Link from 'next/link';
import { CreateTicketLink } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import toast from 'react-hot-toast';
import { TicketRow, TicketTableHeader } from '@apex/operations-tickets-lifecycle/components/ticket-row';
import {
  Avatar, BTN_DANGER, BTN_MD, BTN_OUTLINE, BTN_PRIMARY, BTN_SM, BTN_TEXT, Box, BoxHead, CountPill, DetailsGrid,
  FIELD_LABEL, ICON_BTN, INPUT, LABEL_CAPS, OVERDUE_RED, Popup, ProgressBar, SELECT, Spinner, TEXTAREA, ToneBadge,
  type DetailCell,
} from './project-ui';

const MEMBER_ROLES = ['OWNER', 'LEAD', 'DEVELOPER', 'REVIEWER', 'OBSERVER', 'MEMBER'];
const memberRoleLabel = (r: string) => r.charAt(0) + r.slice(1).toLowerCase();

function describeEvent(ev: any): string {
  const sub = ev.metadata?.action;
  if (ev.action === 'PROJECT_UPDATED' && sub === 'ARCHIVED') return 'archived the project';
  if (ev.action === 'PROJECT_UPDATED' && sub === 'RESTORED') return 'restored the project';
  if (ev.action === 'PROJECT_UPDATED' && sub === 'STAGE_CREATED') return `added stage "${ev.metadata?.stageName ?? ''}"`;
  if (ev.action === 'PROJECT_UPDATED' && sub === 'STAGE_DELETED') return `removed stage "${ev.metadata?.stageName ?? ''}"`;
  return String(ev.action ?? '').toLowerCase().replace(/_/g, ' ');
}

/** Small count tile inside the Overview box. */
function CountTile({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="min-w-0 rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2.5">
      <div className={cn(LABEL_CAPS, 'truncate')}>{label}</div>
      <div className="mt-0.5 text-[16px] font-bold leading-6 tabular-nums" style={{ color: danger ? OVERDUE_RED : 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const { confirm, dialog } = useConfirmDialog();
  const roleName = (user?.role as any)?.name ?? user?.role ?? '';
  const canEdit = ['MANAGER', 'ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD'].includes(roleName);
  const canDelete = ['ADMIN', 'SUPER_ADMIN'].includes(roleName);
  // Archive/restore is Manager+ (the API also checks the department scope).
  const canArchive = ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    name: '', description: '', status: '', priority: '', departmentId: '', endDate: '',
    outputTargetMinutes: '', teamTargets: {} as Record<string, string>,
  });

  const [showAddMember, setShowAddMember] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [memberRole, setMemberRole] = useState('MEMBER');
  const [memberSearch, setMemberSearch] = useState('');
  const debouncedMemberSearch = useDebounce(memberSearch.trim(), 300);

  const { data: project, isPending, error, isError } = useQuery({
    queryKey: ['project', id],
    queryFn: () => projectsApi.getOne(id) as Promise<any>,
    refetchOnWindowFocus: true,
    // No access and no such project are answers, not glitches: do not retry them.
    retry: (count, err: any) => ![403, 404].includes(err?.status ?? err?.statusCode) && count < 1,
  });

  // The project's own activity endpoint (project events and its tickets'
  // events). It used to filter the newest 250 events of the whole company in
  // the browser, so older project activity vanished.
  const { data: projectEvents = [], isLoading: isEventsLoading, isError: isEventsError, refetch: refetchEvents } = useQuery({
    queryKey: ['project-activity', id],
    queryFn: () => projectsApi.getActivity(id, 50) as Promise<any[]>,
    enabled: Boolean(project),
    staleTime: 30000,
  });

  // People who can be added: active, in the caller's user scope, and not
  // already on the project. The API refuses anything else regardless.
  const { data: allUsers, isLoading: isUsersLoading } = useQuery({
    queryKey: ['project-member-candidates', id, debouncedMemberSearch],
    queryFn: () => usersApi.getAll({ search: debouncedMemberSearch || undefined, limit: 100 }) as Promise<any>,
    enabled: showAddMember,
  });
  const memberIds = new Set<string>((project?.members ?? []).map((m: any) => m.userId));
  const usersList = (Array.isArray(allUsers) ? allUsers : (allUsers?.users || []))
    .filter((u: any) => u.isActive !== false && !u.isArchived && !memberIds.has(u.id));

  const invalidateProject = () => {
    qc.invalidateQueries({ queryKey: ['project', id] });
    qc.invalidateQueries({ queryKey: ['project-activity', id] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };

  const updateMutation = useMutation({
    mutationFn: (data: any) => projectsApi.update(id, data),
    onSuccess: () => {
      toast.success('Project updated');
      invalidateProject();
      setEditing(false);
    },
    onError: (err: any) => toast.error(err?.message ?? 'Update failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => projectsApi.remove(id),
    onSuccess: () => {
      toast.success('Project deleted');
      qc.invalidateQueries({ queryKey: ['projects'] });
      router.push('/projects');
    },
    onError: (err: any) => toast.error(err?.message ?? 'Delete failed'),
  });

  const addMemberMutation = useMutation({
    mutationFn: (data: { userId: string, role: string }) => projectsApi.addMember(id, data.userId, data.role),
    onSuccess: () => {
      toast.success('Member added');
      invalidateProject();
      setShowAddMember(false);
      setSelectedUserId('');
      setMemberSearch('');
    },
    onError: (err: any) => toast.error(err?.message ?? 'Failed to add member'),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => projectsApi.removeMember(id, userId),
    onSuccess: () => {
      toast.success('Member removed');
      invalidateProject();
    },
    onError: (err: any) => toast.error(err?.message ?? 'Failed to remove member'),
  });

  const memberRoleMutation = useMutation({
    mutationFn: (v: { userId: string; role: string }) => projectsApi.updateMemberRole(id, v.userId, v.role),
    onSuccess: () => {
      toast.success('Role updated');
      invalidateProject();
    },
    onError: (err: any) => toast.error(err?.message ?? 'Failed to change role'),
  });

  const archiveMutation = useMutation({
    mutationFn: (archive: boolean) => (archive ? projectsApi.archive(id) : projectsApi.restore(id)),
    onSuccess: (_d, archive) => {
      toast.success(archive ? 'Project archived' : 'Project restored');
      invalidateProject();
    },
    onError: (err: any) => toast.error(err?.message ?? 'Action failed'),
  });

  const { data: departments } = useQuery({
    // Every department: forms may pick one outside the top-bar filter.
    queryKey: ['departments', 'all-company'],
    queryFn: () => departmentsApi.getAllCompany() as Promise<any[]>,
    enabled: editing,
  });
  const editDepartment = (Array.isArray(departments) ? departments : []).find((d: any) => d.id === form.departmentId)
    ?? (project?.departmentId === form.departmentId ? project?.department : null);
  const editingContentDepartment = ['content', 'content sales'].includes(String(editDepartment?.name ?? '').trim().toLowerCase());
  const { data: editTeams = [] } = useQuery({
    queryKey: ['teams', form.departmentId],
    queryFn: () => teamsApi.getAll(form.departmentId) as Promise<any[]>,
    enabled: editing && editingContentDepartment && Boolean(form.departmentId),
  });

  const handleEditOpen = () => {
    setForm({
      name: project?.name ?? '',
      description: project?.description ?? '',
      status: project?.status ?? 'ACTIVE',
      priority: project?.priority ?? 'MEDIUM',
      departmentId: project?.departmentId ?? '',
      endDate: project?.endDate ? new Date(project.endDate).toISOString().split('T')[0] : '',
      outputTargetMinutes: project?.outputTargetMinutes ? String(project.outputTargetMinutes) : '',
      teamTargets: Object.fromEntries((project?.teamAssignments ?? []).map((row: any) => [
        row.teamId,
        row.outputTargetMinutes ? String(row.outputTargetMinutes) : '',
      ])),
    });
    setEditing(true);
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete project?',
      message: `${project?.projectId ?? 'This project'} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (ok) deleteMutation.mutate();
  };
  const handleArchive = async (archive: boolean) => {
    const ok = await confirm(archive
      ? { title: 'Archive project?', message: 'It stays readable and can be restored later.', confirmLabel: 'Archive', tone: 'primary' }
      : { title: 'Restore project?', message: `${project?.projectId ?? 'This project'} goes back to Active.`, confirmLabel: 'Restore', tone: 'primary' });
    if (ok) archiveMutation.mutate(archive);
  };
  const handleRemoveMember = async (m: any) => {
    const name = m.user?.name ?? 'this member';
    const ok = await confirm({
      title: `Remove ${name}?`,
      message: `${m.user?.name ?? 'This member'} will no longer be on this project.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (ok) removeMemberMutation.mutate(m.userId);
  };
  const closeAddMember = () => { setShowAddMember(false); setMemberSearch(''); setSelectedUserId(''); };

  // isPending, not isLoading: a retry paused in a background tab is still
  // "not known yet", never "could not be located".
  usePageCrumbs(project ? [{ label: 'Projects', href: '/projects' }, { label: `${project.projectId}` }] : null);
  if (isPending) return <div className="apex-tickets apex-green-section"><Box><Spinner label="Loading project" /></Box></div>;
  if (isError) {
    const status = (error as any)?.status ?? (error as any)?.statusCode;
    const msg = status === 403
      ? 'You do not have access to this project.'
      : status === 404
        ? 'This project does not exist.'
        : 'This project could not be loaded. Please try again.';
    return (
      <div className="apex-tickets apex-green-section">
        <Box className="flex flex-col items-center gap-3 px-4 py-12 text-center">
          <p className="m-0 text-[14px] font-semibold" style={{ color: OVERDUE_RED }}>{msg}</p>
          <BackButton to="Projects" href="/projects" />
        </Box>
      </div>
    );
  }
  if (!project) return <div className="apex-tickets apex-green-section"><Box className="py-12 text-center text-[14px] text-[var(--text-secondary)]">This project could not be located</Box></div>;

  // Use backend-computed progress (ticketStats.done / ticketStats.total).
  // Falls back to client-side calculation only if the backend field is absent (e.g. old API).
  const progress: number = project.progress ??
    (project.ticketStats?.total > 0
      ? Math.round((project.ticketStats.done / project.ticketStats.total) * 100)
      : (project.tickets?.length
          ? Math.round(
              (project.tickets.filter((t: any) => t.status === 'DONE' || t.status === 'CLOSED').length /
                project.tickets.length) * 100,
            )
          : 0));

  const tickets = project.tickets || [];
  const counts = projectTicketCounts(tickets);
  const totalTickets = counts.total;
  const doneTickets = counts.done;
  const activeCount = counts.active;
  const reviewCount = counts.review;
  const overdueCount = counts.overdue;
  const health = PROJECT_HEALTH_TONE[projectHealthKey(counts, progress)];

  // Last activity (owner, 2026-11-25): the newest of the project's own update, any of its
  // tickets being created or changed, and the newest event in the Activity feed.
  const stamps: number[] = [project.updatedAt, project.createdAt, ...tickets.flatMap((t: any) => [t.updatedAt, t.createdAt]), projectEvents[0]?.timestamp]
    .map((v) => (v ? new Date(v).getTime() : NaN))
    .filter((n) => Number.isFinite(n));
  const lastActivity = stamps.length ? new Date(Math.max(...stamps)) : null;

  const detailCells: DetailCell[] = [];
  // Department, Health, Created and Last activity show for every project (owner, 2026-11-25).
  detailCells.push({ key: 'dept', label: 'Department', value: project.department?.name ?? 'No department' });
  detailCells.push({ key: 'health', label: 'Health', value: <ToneBadge tone={health} title={health.hint} /> });
  detailCells.push({ key: 'created', label: 'Created', value: project.createdAt ? formatDate(project.createdAt) : '—' });
  detailCells.push({
    key: 'last', label: 'Last activity',
    value: lastActivity ? (() => {
      const day = formatDate(lastActivity.toISOString());
      const ago = formatRelativeTime(lastActivity.toISOString());
      // Older dates come back from formatRelativeTime as the date itself — show it once.
      return <span title={lastActivity.toLocaleString()}>{ago && ago !== day ? `${day} · ${ago}` : day}</span>;
    })() : '—',
  });
  if (project.startDate) detailCells.push({ key: 'start', label: 'Start date', value: formatDate(project.startDate) });
  if (project.endDate) detailCells.push({ key: 'end', label: 'End date', value: formatDate(project.endDate), danger: new Date(project.endDate) < new Date() });
  if (project.teamAssignments?.length > 0 || project.outputTargetMinutes) {
    detailCells.push({
      key: 'minutes',
      label: 'Minutes of output per day',
      wide: true,
      value: project.teamAssignments?.length > 0 ? (
        <span className="mt-0.5 block space-y-0.5">
          {project.teamAssignments.map((row: any) => (
            <span key={row.id} className="block font-normal">
              <span className="font-semibold">{row.team?.name ?? 'Team'}:</span>{' '}
              {row.outputTargetMinutes ?? 'Not set'}
            </span>
          ))}
        </span>
      ) : project.outputTargetMinutes,
    });
  }

  const statusOptionLabel = (s: string) => PROJECT_STATUS_LABELS[s] ?? s;

  return (
    <div className="apex-tickets apex-green-section min-w-0 space-y-4">
      {dialog}

      {/* Title row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="m-0 min-w-0 text-[28px] font-bold leading-9 text-[var(--text-primary)] [overflow-wrap:anywhere] max-sm:text-[24px]">{project.name}</h1>
          <TicketTag>{project.projectId}</TicketTag>
          <ToneBadge tone={projectStatusTone(project.status)} />
          <TicketPriority priority={project.priority} />
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <button type="button" onClick={handleEditOpen} className={cn(BTN_OUTLINE, BTN_SM)}>
              <Edit3 size={16} strokeWidth={1.8} /> Edit
            </button>
          )}
          {canArchive && project.status !== 'ARCHIVED' && (
            <button type="button" onClick={() => handleArchive(true)} disabled={archiveMutation.isPending} className={cn(BTN_OUTLINE, BTN_SM)}>
              <Archive size={16} strokeWidth={1.8} /> Archive
            </button>
          )}
          {canArchive && project.status === 'ARCHIVED' && (
            <button type="button" onClick={() => handleArchive(false)} disabled={archiveMutation.isPending} className={cn(BTN_OUTLINE, BTN_SM)}>
              <RotateCcw size={16} strokeWidth={1.8} /> Restore
            </button>
          )}
          {canDelete && (
            <button type="button" onClick={handleDelete} disabled={deleteMutation.isPending} className={cn(BTN_DANGER, BTN_SM)}>
              <Trash2 size={16} strokeWidth={1.8} /> Delete
            </button>
          )}
        </div>
      </div>

      {/* Edit project pop-up */}
      {editing && (
        <Popup
          title="Edit project"
          titleId="edit-project-title"
          onClose={() => setEditing(false)}
          footer={<>
            <button type="button" onClick={() => setEditing(false)} className={cn(BTN_OUTLINE, BTN_MD)}>Cancel</button>
            <button
              type="button"
              onClick={() => updateMutation.mutate({
                name: form.name,
                description: form.description,
                status: form.status,
                priority: form.priority,
                departmentId: form.departmentId || null,
                endDate: form.endDate ? new Date(form.endDate).toISOString() : null,
                outputTargetMinutes: form.outputTargetMinutes || null,
                teamAssignments: Object.entries(form.teamTargets).map(([teamId, outputTargetMinutes]) => ({
                  teamId,
                  outputTargetMinutes: outputTargetMinutes || null,
                })),
              })}
              disabled={updateMutation.isPending}
              className={cn(BTN_PRIMARY, BTN_MD)}
            >
              {updateMutation.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </>}
        >
          <div>
            <label className={FIELD_LABEL} htmlFor="ep-name">Name</label>
            <input id="ep-name" className={INPUT} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="ep-desc">Description</label>
            <textarea id="ep-desc" className={TEXTAREA} rows={3} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label className={FIELD_LABEL} htmlFor="ep-status">Status</label>
              <Select id="ep-status" className="w-full" triggerClassName={SELECT} value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                {['ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'].map((s) => <option key={s} value={s}>{statusOptionLabel(s)}</option>)}
              </Select>
            </div>
            <div className="min-w-0">
              <label className={FIELD_LABEL} htmlFor="ep-priority">Priority</label>
              <Select id="ep-priority" className="w-full" triggerClassName={SELECT} value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </div>
            <div className="min-w-0">
              <label className={FIELD_LABEL} htmlFor="ep-dept">Department</label>
              <SearchableSelect id="ep-dept" className="w-full" triggerClassName={SELECT} searchPlaceholder="Type a department…" value={form.departmentId} onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value, teamTargets: {}, outputTargetMinutes: '' }))}>
                <option value="">None</option>
                {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SearchableSelect>
            </div>
            <div className="min-w-0">
              <label className={FIELD_LABEL} htmlFor="ep-end">End date</label>
              <input id="ep-end" type="date" className={INPUT} value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} />
            </div>
          </div>
          {editingContentDepartment && (editTeams as any[]).length > 0 ? (
            <div>
              <span className={FIELD_LABEL}>Teams and productivity benchmarks</span>
              <div className="max-h-44 space-y-2 overflow-y-auto rounded-[14px] border border-[var(--border-primary)] p-2">
                {(editTeams as any[]).map((team: any) => {
                  const selected = Object.prototype.hasOwnProperty.call(form.teamTargets, team.id);
                  return (
                    <div key={team.id} className="flex min-h-10 flex-wrap items-center gap-2">
                      <input type="checkbox" checked={selected} aria-label={team.name} onChange={(e) => setForm((f) => {
                        const next = { ...f.teamTargets };
                        if (e.target.checked) next[team.id] = '';
                        else delete next[team.id];
                        return { ...f, teamTargets: next, outputTargetMinutes: e.target.checked ? '' : f.outputTargetMinutes };
                      })} />
                      <span className="min-w-0 flex-1 text-[14px] text-[var(--text-primary)]">{team.name}</span>
                      {selected && <input type="number" min={1} max={1440} step={1} className="apex-input !h-10 !w-32 !rounded-[12px] !text-[14px]"
                        placeholder="Minutes/day" value={form.teamTargets[team.id]} aria-label={`Minutes of output per day for ${team.name}`}
                        onChange={(e) => setForm((f) => ({ ...f, teamTargets: { ...f.teamTargets, [team.id]: e.target.value } }))} />}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <label className={FIELD_LABEL} htmlFor="ep-minutes">Minutes of output per day (optional)</label>
              <input id="ep-minutes" type="number" min={1} max={1440} step={1} className={INPUT}
                value={form.outputTargetMinutes} onChange={(e) => setForm((f) => ({ ...f, outputTargetMinutes: e.target.value }))} />
            </div>
          )}
        </Popup>
      )}

      {/* Add member pop-up */}
      {showAddMember && (
        <Popup
          title="Add member"
          titleId="add-member-title"
          onClose={closeAddMember}
          maxWidth={440}
          footer={<>
            <button type="button" onClick={closeAddMember} className={cn(BTN_OUTLINE, BTN_MD)}>Cancel</button>
            <button
              type="button"
              onClick={() => selectedUserId && addMemberMutation.mutate({ userId: selectedUserId, role: memberRole })}
              disabled={!selectedUserId || addMemberMutation.isPending}
              className={cn(BTN_PRIMARY, BTN_MD)}
            >
              Add member
            </button>
          </>}
        >
          <div className="relative">
            <Search size={16} strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[var(--text-secondary)]" aria-hidden="true" />
            <input
              type="search"
              className={cn(INPUT, '!pl-9')}
              placeholder="Search people"
              aria-label="Search people to add"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
            />
          </div>
          <div role="listbox" aria-label="Person to add" className="max-h-60 overflow-y-auto rounded-[14px] border border-[var(--border-primary)]">
            {isUsersLoading ? (
              <p className="m-0 px-3 py-3 text-[14px] text-[var(--text-secondary)]">Loading…</p>
            ) : usersList.length === 0 ? (
              <p className="m-0 px-3 py-3 text-[14px] text-[var(--text-secondary)]">No one available to add</p>
            ) : usersList.map((u: any) => {
              const on = selectedUserId === u.id;
              const sub = [u.role?.name ?? (typeof u.role === 'string' ? u.role : null), u.department?.name].filter(Boolean).join(' · ');
              return (
                <button
                  key={u.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => setSelectedUserId(u.id)}
                  className={cn(
                    'flex w-full items-center gap-2.5 border-b border-[var(--border-primary)] px-3 py-2 text-left last:border-b-0 transition-colors',
                    on ? 'bg-[var(--accent-subtle)]' : 'hover:bg-[var(--bg-tertiary)]',
                  )}
                >
                  <Avatar name={u.name} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-[var(--text-primary)]">{u.name}</span>
                    {sub && <span className="block truncate text-[12px] text-[var(--text-secondary)]">{sub}</span>}
                  </span>
                  {on && <Check size={16} strokeWidth={1.8} className="flex-none text-[var(--accent)]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <div>
            <label className={FIELD_LABEL} htmlFor="am-role">Project role</label>
            <Select id="am-role" className="w-full" triggerClassName={SELECT} value={memberRole} onChange={e => setMemberRole(e.target.value)} aria-label="Project role">
              {MEMBER_ROLES.map((r) => <option key={r} value={r}>{memberRoleLabel(r)}</option>)}
            </Select>
          </div>
        </Popup>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
        {/* LEFT */}
        <div className="min-w-0 space-y-4">
          <Box>
            {/* Health shows once, in the Details box (owner, 28 Dec 2026). */}
            <BoxHead title="Overview" />
            {project.description && (
              <p className="m-0 mt-3 text-[14px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere] whitespace-pre-line">{project.description}</p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <CountTile label="Active" value={activeCount} />
              <CountTile label="In review" value={reviewCount} />
              <CountTile label="Overdue" value={overdueCount} danger={overdueCount > 0} />
              <CountTile label="Completed" value={doneTickets} />
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={LABEL_CAPS}>Progress</span>
                <span className="text-[14px] font-bold tabular-nums text-[var(--text-primary)]">{progress}%</span>
              </div>
              <ProgressBar value={progress} height={8} />
              <p className="m-0 text-[12px] leading-4 text-[var(--text-secondary)]">
                {totalTickets === 0
                  ? "No linked tickets yet."
                  : `${project.ticketStats?.done ?? project.tickets?.filter((t: any) => t.status === 'DONE' || t.status === 'CLOSED').length ?? 0} of ${project.ticketStats?.total ?? project.tickets?.length ?? 0} tickets resolved`
                }
              </p>
            </div>
          </Box>

          <Box>
            <BoxHead title={<>Tickets <CountPill n={project.tickets?.length || 0} /></>}>
              <CreateTicketLink href={`/tickets/new?projectId=${project.id}&projectName=${encodeURIComponent(project.name)}&from=${encodeURIComponent(`/projects/${project.id}`)}`} className={cn(BTN_PRIMARY, BTN_SM)}>
                <Plus size={16} strokeWidth={1.8} /> Add ticket
              </CreateTicketLink>
            </BoxHead>
            <div className="mt-3">
              {project.tickets?.length > 0 ? (
                <>
                  <TicketTableHeader />
                  {/* The list scrolls inside its own box, like Activity (owner, 2026-11-25). */}
                  <div className="max-h-[440px] overflow-y-auto pr-1" role="region" aria-label="Project tickets" tabIndex={0}>
                    {project.tickets.map((t: any) => (
                      <TicketRow
                        key={t.id}
                        ticket={t}
                        href={`/tickets/${t.id}?from=project&projectId=${project.id}&projectName=${encodeURIComponent(project.name)}`}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="px-4 py-8 text-center text-[14px] text-[var(--text-secondary)]">No tickets in this project</div>
              )}
            </div>
          </Box>
        </div>

        {/* RIGHT */}
        <div className="min-w-0 space-y-4">
          <Box>
            <BoxHead title="Details" />
            <div className="mt-3">
              <DetailsGrid cells={detailCells} />
            </div>
          </Box>

          <Box>
            <BoxHead title={<>Team <CountPill n={project.members?.length || 0} /></>}>
              {canEdit && (
                <button type="button" onClick={() => setShowAddMember(true)} className={cn(BTN_OUTLINE, BTN_SM)}>
                  <UserPlus size={16} strokeWidth={1.8} /> Add member
                </button>
              )}
            </BoxHead>
            <div className="mt-3 space-y-3">
              {project.members?.map((m: any) => (
                <div key={m.id} className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={m.user?.name} size={32} />
                    <div className="min-w-0">
                      <p className="m-0 truncate text-[14px] font-semibold text-[var(--text-primary)]">{m.user?.name}</p>
                      {canEdit ? (
                        <Select
                          className="mt-0.5 w-fit max-w-full"
                          triggerClassName="h-8 max-w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-2 text-[12px] text-[var(--text-primary)]"
                          value={m.role}
                          onChange={(e) => memberRoleMutation.mutate({ userId: m.userId, role: e.target.value })}
                          disabled={memberRoleMutation.isPending}
                          aria-label={`Project role for ${m.user?.name ?? 'member'}`}
                        >
                          {(MEMBER_ROLES.includes(m.role) ? MEMBER_ROLES : [...MEMBER_ROLES, m.role]).map((r) => <option key={r} value={r}>{memberRoleLabel(r)}</option>)}
                        </Select>
                      ) : (
                        <p className="m-0 text-[12px] text-[var(--text-secondary)]">{m.user?.role?.name} · {memberRoleLabel(m.role ?? '')}</p>
                      )}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(m)}
                      disabled={removeMemberMutation.isPending}
                      className={cn(ICON_BTN, 'hover:text-[var(--nm-red,#B91C1C)]')}
                      aria-label={`Remove ${m.user?.name ?? 'member'}`}
                      title="Remove member"
                    >
                      <X size={16} strokeWidth={1.8} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Box>

          <Box>
            <BoxHead title="Activity" />
            <div className="mt-3">
              {isEventsLoading ? (
                <p className="m-0 py-4 text-center text-[12px] text-[var(--text-secondary)]">Loading activity…</p>
              ) : isEventsError ? (
                <div className="py-4 text-center">
                  <p className="m-0 mb-2 text-[12px] font-semibold" style={{ color: OVERDUE_RED }}>Project activity unavailable</p>
                  <button type="button" onClick={() => refetchEvents()} className={BTN_TEXT}>Retry</button>
                </div>
              ) : projectEvents.length > 0 ? (
                <div className="max-h-[350px] space-y-3.5 overflow-y-auto pr-1">
                  {projectEvents.slice(0, 15).map((ev: any, i: number) => (
                    <div key={ev.id ?? i} className="flex items-start gap-2.5">
                      <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white" style={{ background: ev.actor?.avatar ? avatarBackground(ev.actor.avatar) : 'var(--accent)' }}>
                        {(ev.actor?.name ?? '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                          <strong className="font-semibold text-[var(--text-primary)]">{ev.actor?.name ?? 'Someone'}</strong>{' '}
                          {describeEvent(ev)}
                          {ev.entityType === 'Ticket' && ev.metadata?.ticketId && (
                            <Link href={`/tickets/${ev.entityId}`} className="ml-1 font-semibold text-[var(--accent)] hover:underline">
                              [{ev.metadata.ticketId}]
                            </Link>
                          )}
                        </p>
                        <span className="text-[12px] text-[var(--text-secondary)]">{formatRelativeTime(ev.timestamp)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="m-0 py-4 text-center text-[12px] text-[var(--text-secondary)]">No recent activity on this project</p>
              )}
            </div>
          </Box>
        </div>
      </div>
    </div>
  );
}
