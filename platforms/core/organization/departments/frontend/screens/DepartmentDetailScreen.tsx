'use client';

// A department (canvas page 20, board 2, agreed 2026-11-29/30): one white
// header box (photo, name with Edit, description, Manager, Add member, the
// Teams menu with each team's buttons, New team, tiles), then the "People" box drawn as the
// department's hierarchy: Manager → each Team Lead with that team's people →
// "Not in a team". Hierarchy changes are requests (team lead, department
// move) approved in Pending approvals; until then the tile shows a yellow
// "… request pending" label.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { rolesApi } from '@apex/core-organization-roles/api';
import { usersApi } from '@apex/core-users/api';
import { departmentsApi } from '../api';
import { useAuthStore } from '@apex/core-identity';
import { AlertTriangle, Check, ChevronRight, Pencil, Search, Send, Star, UserMinus, UserPlus, Users, UserX } from 'lucide-react';
import toast from 'react-hot-toast';
import { BackButton, IconAction, PeoplePopup, Pill, RoleBadge, peopleBtn, useConfirmDialog, usePageCrumbs } from '@apex/shared-ui';
import { DepartmentTeamActions, RequestTeamLeadDialog, TEAM_MANAGE_ROLES, useDepartmentTeamMembership, useRemoveFromTeam } from '@apex/workforce-teams/components/DepartmentTeams';
import { DepartmentSalesCrmDefault } from './DepartmentSalesCrmDefault';
import { DepartmentFormDialog, DepartmentPhoto, NoAccessCard, PersonAvatar, PopupError, Spinner, StateCard, errorText } from '../components/department-ui';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

type PendingRequest = {
  id: string; kind: 'TEAM_LEAD' | 'DEPARTMENT_MOVE'; userId: string; userName: string;
  teamId?: string; teamName?: string; fromDepartmentId?: string; fromDepartmentName?: string;
  toDepartmentId?: string; toDepartmentName?: string;
};

/** Debounced text, so a search box does not call the server on every key. */
function useDebounced(value: string, ms = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block">
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus className="apex-input h-10 w-full rounded-[12px] py-2 pr-3 text-sm" style={{ paddingLeft: '2.5rem' }} />
    </label>
  );
}

function PickRow({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className={`flex w-full items-center gap-2.5 rounded-[12px] border px-2.5 py-2 text-left transition-colors ${selected ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)] hover:bg-[var(--bg-tertiary)]'}`}>
      {children}
    </button>
  );
}

/** A tile in the hero-less header: small label, then the number. */
function HeaderTile({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className="flex min-w-[136px] flex-1 flex-col items-start gap-1 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 py-2.5">
      <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--text-secondary)]">
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: tone }} />{label}
      </span>
      <span className="text-[20px] font-bold leading-7 tabular-nums text-[var(--accent-text)]">{value}</span>
    </div>
  );
}

export default function DepartmentDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, hasHydrated } = useAuthStore();
  const qc = useQueryClient();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  const isAdmin = ADMIN_ROLES.includes(user?.role?.name ?? '');
  const roleName = user?.role?.name ?? '';
  // Managers and HR open their own departments (the scoped list decides which)
  // to manage its teams; every department setting stays admin-only below.
  const canViewScoped = roleName === 'MANAGER' || Boolean((user as any)?.isHR);
  const canManageTeams = TEAM_MANAGE_ROLES.includes(roleName);

  const [showEdit, setShowEdit] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddManager, setShowAddManager] = useState(false);
  const [showNewTeam, setShowNewTeam] = useState(false);
  const [leadRequest, setLeadRequest] = useState<{ team: any; person: any } | null>(null);
  const teams = useDepartmentTeamMembership(id);
  const removeFromTeamMutation = useRemoveFromTeam();

  // Even column counts only, so the line between rows runs through a gap, never through a box.
  const [tileColumns, setTileColumns] = useState(4);
  useEffect(() => {
    const pick = () => setTileColumns(window.innerWidth < 768 ? 2 : 4);
    pick();
    window.addEventListener('resize', pick);
    return () => window.removeEventListener('resize', pick);
  }, []);

  const { data: scopedDepartments, isLoading: scopeLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: () => departmentsApi.getAll() as Promise<any[]>,
    enabled: hasHydrated && (isAdmin || canViewScoped),
  });
  const departmentList: any[] = Array.isArray(scopedDepartments) ? scopedDepartments : [];
  const inScope = isAdmin || (canViewScoped && departmentList.some((d: any) => d.id === id));

  // Every department (admins): the counts for this one whatever the top-bar
  // department, and each person's current manager for the move request.
  const { data: companyDepartments } = useQuery({
    queryKey: ['departments', 'all-company'],
    queryFn: () => departmentsApi.getAllCompany() as Promise<any[]>,
    enabled: hasHydrated && isAdmin,
  });
  const allDepartments: any[] = Array.isArray(companyDepartments) ? companyDepartments : departmentList;

  const { data: dept, isLoading, isError } = useQuery({
    queryKey: ['department', id],
    queryFn: () => departmentsApi.getOne(id) as Promise<any>,
    enabled: hasHydrated && inScope,
  });

  const { data: pendingData } = useQuery({
    queryKey: ['department-pending', id],
    queryFn: () => departmentsApi.getPendingRequests(id) as Promise<PendingRequest[]>,
    enabled: hasHydrated && inScope && !!id,
  });
  const pending: PendingRequest[] = Array.isArray(pendingData) ? pendingData : [];

  const openProfile = (personId: string, deptId: string, deptName: string) =>
    router.push(`/users/${personId}/profile?from=department&deptId=${deptId}&deptName=${encodeURIComponent(deptName)}`);

  const refreshDepartment = () => {
    qc.invalidateQueries({ queryKey: ['department', id] });
    qc.invalidateQueries({ queryKey: ['departments'] });
    qc.invalidateQueries({ queryKey: ['users'] });
  };

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => usersApi.update(userId, { departmentId: null }),
    onSuccess: () => {
      toast.success(`Removed from ${dept?.name ?? 'the department'}`);
      refreshDepartment();
      qc.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err: any) => toast.error(errorText(err, 'Failed to remove member')),
  });

  const removeManagerMutation = useMutation({
    mutationFn: (userId: string) => departmentsApi.removeManager(id, userId),
    onSuccess: () => {
      toast.success('Manager removed');
      qc.invalidateQueries({ queryKey: ['department', id] });
      qc.invalidateQueries({ queryKey: ['department-managers', id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (err: any) => toast.error(errorText(err, 'Failed to remove the manager')),
  });

  // Departments is its own menu item (owner, 8 Dec 2026): the trail starts at Departments for everyone.
  const crumbs = dept ? [{ label: 'Departments', href: '/departments' }, { label: dept.name }] : null;
  usePageCrumbs(crumbs);

  if (!hasHydrated) return <Spinner />;
  if (!isAdmin && canViewScoped && scopeLoading) return <Spinner label="Checking access" />;
  if (!inScope) return <NoAccessCard title="You do not have access to this department" roleName={roleName} />;
  if (isLoading) return <Spinner label="Loading department" />;
  if (isError || !dept) {
    return (
      <StateCard
        icon={<AlertTriangle size={24} />}
        title="This department could not be located"
        action={<BackButton to="Departments" href="/departments" />}
      />
    );
  }

  const listEntry = allDepartments.find((d: any) => d.id === dept.id) ?? departmentList.find((d: any) => d.id === dept.id);
  // The Manager (only a MANAGER can lead now); a legacy head of another role still shows so an admin can replace or remove it.
  const head: any = dept.manager ?? dept.departmentHead ?? null;
  const people: any[] = dept.users ?? [];
  const headId = head?.id;
  const activeCount = dept._count?.users ?? listEntry?.activeMembers ?? people.length;

  const pendingFor = (userId: string) => {
    const kinds = new Set(pending.filter((p) => p.userId === userId).map((p) => p.kind));
    return [
      kinds.has('TEAM_LEAD') ? 'Team lead request pending' : null,
      kinds.has('DEPARTMENT_MOVE')
        ? (pending.some((p) => p.userId === userId && p.kind === 'DEPARTMENT_MOVE' && !p.fromDepartmentId) ? 'Add request pending' : 'Move request pending')
        : null,
    ].filter(Boolean) as string[];
  };
  const leadPending = (userId: string, teamId: string) => pending.some((p) => p.kind === 'TEAM_LEAD' && p.userId === userId && p.teamId === teamId);

  const askRemoveFromTeam = async (team: any, person: any) => {
    const ok = await confirm({ title: `Remove ${person.name} from ${team.name}?`, message: `${person.name} stays in ${dept.name}.`, confirmLabel: 'Remove' });
    if (ok) removeFromTeamMutation.mutate({ team, userId: person.id });
  };
  const askRemoveFromDepartment = async (person: any) => {
    const ok = await confirm({ title: `Remove ${person.name} from ${dept.name}?`, message: 'They will have no department until they are added to one.', confirmLabel: 'Remove' });
    if (ok) removeMemberMutation.mutate(person.id);
  };
  const askRemoveManager = async () => {
    if (!head) return;
    const ok = await confirm({ title: `Remove ${head.name} as manager?`, message: `${dept.name} will have no manager until you pick one.`, confirmLabel: 'Remove' });
    if (ok) removeManagerMutation.mutate(head.id);
  };

  // Members List: every person under their team's lead; anyone in no team at the end.
  const branches = teams.map((team) => {
    const leadId = team.teamLeadId ?? team.teamLead?.id ?? null;
    const lead = people.find((p) => p.id === leadId) ?? team.teamLead ?? null;
    const members = people.filter((p) => team.memberIds.includes(p.id) && p.id !== leadId && p.id !== headId);
    return { team, lead, members };
  });
  const inATeam = new Set<string>(teams.flatMap((team) => [...team.memberIds, team.teamLeadId ?? team.teamLead?.id].filter(Boolean)));
  const unteamed = people.filter((p) => !inATeam.has(p.id) && p.id !== headId);
  // People asked to move in from another department show here until it is decided.
  const incoming = pending
    .filter((p) => p.kind === 'DEPARTMENT_MOVE' && p.toDepartmentId === dept.id && !people.some((m) => m.id === p.userId))
    .filter((p, i, all) => all.findIndex((q) => q.userId === p.userId) === i)
    .map((p) => ({ id: p.userId, name: p.userName, incoming: true, fromDepartmentName: p.fromDepartmentName }));

  const Connector = () => <div className="mx-auto h-4 w-[1.5px] bg-[var(--border-primary)]" aria-hidden="true" />;

  const PersonTile = ({ person, team }: { person: any; team?: any }) => {
    const chips = pendingFor(person.id);
    const canRequestLead = canManageTeams && team && !person.incoming;
    const showActions = !person.incoming && (isAdmin || (canManageTeams && team));
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => openProfile(person.id, dept.id, dept.name)}
        onKeyDown={(e) => { if (e.key === 'Enter') openProfile(person.id, dept.id, dept.name); }}
        className="grid min-w-0 cursor-pointer gap-2 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-2.5 text-left transition-colors hover:border-[var(--accent)]"
        title={`Open ${person.name}'s profile`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <PersonAvatar name={person.name} photoUrl={person.photoUrl} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b className="truncate text-[13px] text-[var(--text-primary)]">{person.name}</b>
            <span className="flex flex-wrap items-center gap-1">
              {person.role?.name && <RoleBadge role={person.role.name} />}
              {person.incoming && person.fromDepartmentName && <span className="text-[11px] text-[var(--text-secondary)]">from {person.fromDepartmentName}</span>}
              {chips.map((chip) => <Pill key={chip} tone="yellow">{chip}</Pill>)}
            </span>
          </span>
        </div>
        {showActions && (
          <div className="flex items-center justify-end gap-1 border-t border-[var(--border-subtle)] pt-1.5" onClick={(e) => e.stopPropagation()}>
            {canRequestLead && (
              leadPending(person.id, team.id)
                ? <IconAction label="Team lead request pending" disabled><Star size={16} /></IconAction>
                : <IconAction label={`Request: make team lead of ${team.name}`} onClick={() => setLeadRequest({ team, person })}><Star size={16} /></IconAction>
            )}
            {canManageTeams && team && (
              <IconAction label={`Remove from ${team.name}`} onClick={() => askRemoveFromTeam(team, person)} disabled={removeFromTeamMutation.isPending}><UserX size={16} /></IconAction>
            )}
            {isAdmin && (
              <IconAction label="Remove from department" danger onClick={() => askRemoveFromDepartment(person)} disabled={removeMemberMutation.isPending}><UserMinus size={16} /></IconAction>
            )}
          </div>
        )}
      </div>
    );
  };

  // Member boxes in rows; a line runs from the box above, along each
  // row, and down into every box, so each person is joined to the tree.
  const GAP = 10;
  const TileGrid = ({ list, team }: { list: any[]; team?: any }) => {
    // Every box keeps the normal width (a quarter of the row on wide screens); a short row —
    // even a single person — sits centred under the box above instead of stretching (owner, 30 Nov).
    const full = Math.max(1, tileColumns);
    const rows: any[][] = [];
    for (let i = 0; i < list.length; i += full) rows.push(list.slice(i, i + full));
    const colWidth = `((100% - ${(full - 1) * GAP}px) / ${full})`;
    return (
      <div>
        {rows.map((row, r) => {
          const n = row.length;
          const rowWidth = n === full ? '100%' : `calc(${colWidth} * ${n} + ${(n - 1) * GAP}px)`;
          const inner = `((100% - ${(n - 1) * GAP}px) / ${n})`;
          const centre = (i: number) => `calc(${inner} * ${i + 0.5} + ${i * GAP}px)`;
          return (
            <div key={r}>
              {r > 0 && <Connector />}
              <div className="relative mx-auto" style={{ width: rowWidth }}>
                {n > 1 && (
                  <div
                    className="absolute top-0 h-[1.5px] bg-[var(--border-primary)]"
                    style={{ left: centre(0), right: `calc(100% - ${centre(n - 1)})` }}
                    aria-hidden="true"
                  />
                )}
                <div className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: `0 ${GAP}px` }}>
                  {row.map((p) => (
                    <div key={p.id} className="min-w-0">
                      <div className="mx-auto h-3 w-[1.5px] bg-[var(--border-primary)]" aria-hidden="true" />
                      <PersonTile person={p} team={team} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const boxClass = 'mx-auto flex w-full max-w-[340px] items-center gap-2.5 rounded-[16px] px-3 py-2.5';

  return (
    <div className="space-y-3">
      {/* Header: photo, name (Edit), description, Manager, actions, then tiles */}
      <section className="grid gap-4 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-4 sm:gap-5">
          <DepartmentPhoto name={dept.name} photoUrl={dept.photoUrl} size={100} />
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-[28px] font-bold leading-9 text-[var(--text-primary)] max-sm:text-[24px]">{dept.name}</h1>
              {isAdmin && (
                <IconAction label="Edit department" onClick={() => setShowEdit(true)}><Pencil size={16} /></IconAction>
              )}
            </div>
            {dept.description && <p className="text-[14px] text-[var(--text-secondary)]">{dept.description}</p>}
            <p className="text-[12px] text-[var(--text-secondary)]">
              {head
                ? <>Manager: <b className="text-[var(--text-primary)]">{head.name}</b></>
                : <b className="text-[#977428] dark:text-[#E6C35C]">No manager yet</b>}
            </p>
          </div>
          {(isAdmin || canManageTeams) && (
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <button type="button" onClick={() => setShowAddMember(true)} className={peopleBtn.outline}><UserPlus size={16} /> Add member</button>
              )}
              <DepartmentTeamActions
                department={{ id: dept.id, name: dept.name }}
                departments={departmentList}
                canManage={canManageTeams}
                newOpen={showNewTeam}
                onNewClose={() => setShowNewTeam(false)}
              />
              {canManageTeams && (
                <button type="button" onClick={() => setShowNewTeam(true)} className={peopleBtn.primary}><Users size={16} /> New team</button>
              )}
            </div>
          )}
        </div>
        <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1 lg:grid lg:grid-cols-4 lg:overflow-visible" role="group" aria-label={`${dept.name} at a glance`}>
          <HeaderTile label="Active members" value={activeCount} tone="#6CC08B" />
          <HeaderTile label="Inactive members" value={listEntry?.inactiveMembers ?? '—'} tone="#9AAAC0" />
          <HeaderTile label="Teams" value={teams.length} tone="var(--apex-brand, #18468B)" />
          <HeaderTile label="Active projects" value={listEntry?.activeProjects ?? '—'} tone="var(--apex-brand, #18468B)" />
        </div>
      </section>

      {/* People: the department as a structure (Manager → Team Leads → members → Not in a team) */}
      <section className="space-y-0 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 sm:p-6" aria-labelledby="department-people-title">
        <h2 id="department-people-title" className="mb-3 text-[20px] font-bold leading-7 text-[var(--text-primary)]">People</h2>

        {/* Manager, navy outline */}
        <div className={`${boxClass} border-[1.5px] border-[var(--text-primary)] bg-[var(--surface-card)]`}>
          {head ? (
            <>
              <button type="button" onClick={() => openProfile(head.id, dept.id, dept.name)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" title={`Open ${head.name}'s profile`}>
                <PersonAvatar name={head.name} photoUrl={head.photoUrl} inverse />
                <span className="min-w-0">
                  <b className="block truncate text-[14px] text-[var(--text-primary)]">{head.name}</b>
                  <span className="block truncate text-[12px] text-[var(--text-secondary)]">Manager · heads {dept.name}</span>
                </span>
              </button>
              {isAdmin && (
                <span className="flex items-center gap-1">
                  <IconAction label="Change manager" onClick={() => setShowAddManager(true)}><UserPlus size={16} /></IconAction>
                  <IconAction label="Remove manager" danger onClick={askRemoveManager} disabled={removeManagerMutation.isPending}><UserMinus size={16} /></IconAction>
                </span>
              )}
            </>
          ) : (
            <>
              <span className="flex-1 text-[14px] text-[var(--text-secondary)]">No manager yet</span>
              {isAdmin && (
                <button type="button" onClick={() => setShowAddManager(true)} className={`${peopleBtn.outline} ${peopleBtn.small}`}><UserPlus size={14} /> Choose manager</button>
              )}
            </>
          )}
        </div>

        {people.length === 0 && teams.length === 0 && incoming.length === 0 && (
          <p className="pt-6 text-center text-[14px] text-[var(--text-tertiary)]">No members yet</p>
        )}

        {/* One branch per team: its lead (blue outline, one star), then its people */}
        {branches.map(({ team, lead, members }) => (
          <div key={team.id}>
            <Connector />
            <div className={`${boxClass} border-[1.5px] border-[var(--accent)] bg-[var(--accent-subtle)]`}>
              {lead ? (
                <button type="button" onClick={() => openProfile(lead.id, dept.id, dept.name)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" title={`Open ${lead.name}'s profile`}>
                  <PersonAvatar name={lead.name} photoUrl={lead.photoUrl} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <b className="truncate text-[14px] text-[var(--text-primary)]">{lead.name}</b>
                      <Star size={13} className="shrink-0 fill-current text-[var(--accent-text)]" aria-label="Team lead" />
                    </span>
                    <span className="block truncate text-[12px] text-[var(--text-secondary)]">Team Lead · leads {team.name}</span>
                  </span>
                </button>
              ) : (
                <span className="flex-1 text-[14px] text-[var(--accent-text)]">{team.name} has no team lead yet</span>
              )}
            </div>
            {members.length > 0 && (
              <>
                <Connector />
                <TileGrid list={members} team={team} />
              </>
            )}
          </div>
        ))}

        {/* People in no team (or every member, when the department has no team) */}
        {(unteamed.length > 0 || incoming.length > 0) && (
          <div>
            <Connector />
            {teams.length > 0 && (
              <p className="pb-1 text-center text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Not in a team</p>
            )}
            <TileGrid list={[...unteamed, ...incoming]} />
          </div>
        )}
      </section>

      {isAdmin && <DepartmentSalesCrmDefault departmentId={dept.id} />}

      {showEdit && <DepartmentFormDialog department={dept} onClose={() => setShowEdit(false)} />}
      {showAddMember && (
        <AddMemberDialog
          department={dept}
          departments={allDepartments}
          managerName={head?.name ?? null}
          teamLeadNames={[...new Set(branches.map((b) => b.lead?.name).filter(Boolean) as string[])]}
          onClose={() => setShowAddMember(false)}
        />
      )}
      {showAddManager && (
        <ManagerDialog department={dept} currentHead={head} onClose={() => setShowAddManager(false)} />
      )}
      {leadRequest && (
        <RequestTeamLeadDialog
          team={leadRequest.team}
          person={leadRequest.person}
          managerName={dept.manager?.name ?? null}
          departmentId={dept.id}
          onClose={() => setLeadRequest(null)}
        />
      )}
      {confirmDialog}
    </div>
  );
}

// ── Add member: search everyone; someone in another department needs approval ──

// Every addition is a request (owner, 7 Dec): this department's Manager or HR approves it, and the
// department's Team Leads get a notice for their record once it is approved.
function AddMemberDialog({ department, departments, managerName, teamLeadNames, onClose }: {
  department: any; departments: any[]; managerName: string | null; teamLeadNames: string[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const [picked, setPicked] = useState<any | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const { data, isFetching } = useQuery({
    // Candidates come from the whole company, whatever the top-bar department.
    queryKey: ['users', 'all-company', { search: term, limit: 30 }],
    queryFn: () => usersApi.getAllCompany({ search: term || undefined, limit: 30 }) as Promise<any>,
  });
  const found: any[] = (data?.users ?? (Array.isArray(data) ? data : []))
    .filter((u: any) => u.departmentId !== department.id && u.isActive !== false && !u.isArchived);

  const fromName = (u: any) => u.department?.name ?? departments.find((d: any) => d.id === u.departmentId)?.name ?? 'another department';
  const moving = Boolean(picked?.departmentId);
  const moveMutation = useMutation({
    mutationFn: (userId: string) => departmentsApi.requestMove(department.id, { userId, reason: reason.trim() }),
    onSuccess: () => {
      toast.success('Request sent for approval');
      qc.invalidateQueries({ queryKey: ['department-pending', department.id] });
      qc.invalidateQueries({ queryKey: ['pending-approvals'] });
      onClose();
    },
    onError: (err: any) => setError(errorText(err, 'The request could not be sent.')),
  });
  const busy = moveMutation.isPending;
  const chip = (text: string) => <span key={text} className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-[var(--bg-tertiary)] px-2.5 text-[12px] font-semibold text-[var(--text-primary)]">{text}</span>;
  const firstName = String(picked?.name ?? '').split(' ')[0];

  return (
    <PeoplePopup
      title="Add member"
      subtitle={department.name}
      icon={<UserPlus size={18} />}
      onClose={onClose}
      busy={busy}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={busy || !picked || !reason.trim()} onClick={() => { setError(''); picked && moveMutation.mutate(picked.id); }}>
          <Send size={16} /> {busy ? 'Sending...' : moving ? 'Send move request' : 'Send request'}
        </button>
      </>}
    >
      <SearchBox value={search} onChange={setSearch} placeholder="Search everyone by name or email…" />
      <div className="max-h-56 space-y-1.5 overflow-y-auto">
        {found.slice(0, 30).map((u: any) => (
          <PickRow key={u.id} selected={picked?.id === u.id} onClick={() => { setPicked(u); setError(''); }}>
            <PersonAvatar name={u.name} photoUrl={u.photoUrl} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13px] text-[var(--text-primary)]">{u.name}</b>
              <span className="block truncate text-[12px] text-[var(--text-secondary)]">{u.email}{u.departmentId ? ` · now in ${fromName(u)}` : ' · no department'}</span>
            </span>
            <RoleBadge role={u.role?.name} />
          </PickRow>
        ))}
        {!isFetching && found.length === 0 && (
          <p className="py-4 text-center text-[14px] text-[var(--text-tertiary)]">{term ? 'Nobody matches this search' : 'All users are already members'}</p>
        )}
      </div>
      {picked && (
        <>
          <p className="rounded-[12px] border border-[#F3E6B3] bg-[#FFFCEB] p-3 text-[14px] text-[#5E4A12] dark:border-[rgba(230,195,92,0.35)] dark:bg-[rgba(230,195,92,0.10)] dark:text-[#E6C35C]">
            {moving
              ? <>{picked.name} is in <b>{fromName(picked)}</b>. Moving them needs approval — they move once it is approved.</>
              : <>{picked.name} has no department. Adding them needs approval — they join once it is approved.</>}
          </p>
          <div>
            <span className="apex-label">Approval goes to</span>
            <span className="flex flex-wrap items-center gap-1.5">
              {managerName && <>{chip(`${managerName} (Manager)`)}<ChevronRight size={14} className="text-[var(--text-tertiary)]" aria-hidden="true" /></>}
              {chip('HR')}
            </span>
          </div>
          {teamLeadNames.length > 0 && (
            <div>
              <span className="apex-label">Copy for their record</span>
              <span className="flex flex-wrap items-center gap-1.5">{teamLeadNames.map((n) => chip(`${n} (Team Lead)`))}</span>
            </div>
          )}
          <label className="block">
            <span className="apex-label">Reason *</span>
            <textarea className="apex-input w-full" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={moving ? `Why is ${firstName} moving to ${department.name}?` : `Why is ${firstName} joining ${department.name}?`} />
          </label>
        </>
      )}
      {error && <PopupError>{error}</PopupError>}
    </PeoplePopup>
  );
}

// ── Change manager: only Managers can lead a department ─────────────────────

function ManagerDialog({ department, currentHead, onClose }: { department: any; currentHead: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState('');

  const { data: rolesData } = useQuery({ queryKey: ['roles'], queryFn: () => rolesApi.getAll() as Promise<any[]> });
  const managerRoleId = useMemo(() => (Array.isArray(rolesData) ? rolesData : []).find((r: any) => r.name === 'MANAGER')?.id, [rolesData]);
  const { data, isFetching } = useQuery({
    queryKey: ['users', 'all-company', { search: term, roleId: managerRoleId, limit: 100 }],
    queryFn: () => usersApi.getAllCompany({ search: term || undefined, roleId: managerRoleId, limit: 100 }) as Promise<any>,
    enabled: Boolean(managerRoleId),
  });
  const candidates: any[] = (data?.users ?? (Array.isArray(data) ? data : []))
    .filter((u: any) => u.isActive !== false && !u.isArchived && u.role?.name === 'MANAGER' && u.id !== currentHead?.id);

  const save = useMutation({
    mutationFn: (userId: string) => departmentsApi.addManager(department.id, userId),
    onSuccess: () => {
      toast.success('Manager updated');
      qc.invalidateQueries({ queryKey: ['department', department.id] });
      qc.invalidateQueries({ queryKey: ['department-managers', department.id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      onClose();
    },
    onError: (err: any) => setError(errorText(err, 'Failed to update the manager')),
  });
  const busy = save.isPending;
  const label = currentHead ? 'Change manager' : 'Choose manager';

  return (
    <PeoplePopup
      title={label}
      subtitle={currentHead ? `${department.name} · now ${currentHead.name}` : department.name}
      icon={<UserPlus size={18} />}
      onClose={onClose}
      busy={busy}
      width={520}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={!selectedId || busy} onClick={() => { setError(''); save.mutate(selectedId); }}>
          <Check size={16} /> {busy ? 'Saving...' : label}
        </button>
      </>}
    >
      <SearchBox value={search} onChange={setSearch} placeholder="Search by name or email…" />
      <div className="max-h-56 space-y-1.5 overflow-y-auto">
        {candidates.map((u: any) => (
          <PickRow key={u.id} selected={selectedId === u.id} onClick={() => setSelectedId(u.id)}>
            <PersonAvatar name={u.name} photoUrl={u.photoUrl} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13px] text-[var(--text-primary)]">{u.name}</b>
              <span className="block truncate text-[12px] text-[var(--text-secondary)]">{u.email}</span>
            </span>
            <RoleBadge role={u.role?.name} />
          </PickRow>
        ))}
        {!isFetching && managerRoleId && candidates.length === 0 && (
          <p className="py-4 text-center text-[14px] text-[var(--text-tertiary)]">No Manager is available to choose</p>
        )}
      </div>
      <p className="text-[12px] text-[var(--text-secondary)]">Only Managers can lead a department.</p>
      {error && <PopupError>{error}</PopupError>}
    </PeoplePopup>
  );
}
