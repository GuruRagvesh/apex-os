'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { rolesApi } from '@apex/core-organization-roles/api';
import { usersApi } from '@apex/core-users/api';
import { departmentsApi } from '../api';
import { useAuthStore } from '@apex/core-identity';
import {
  ArrowLeft,
  Edit2,
  Check,
  X,
  UserPlus,
  Plus,
  ExternalLink,
  AlertCircle,
  UserMinus,
  UserX,
  Crown,
  ShieldAlert,
} from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Breadcrumb } from '@apex/shared-ui/components/breadcrumb';
import { DepartmentTeamsPanel, TeamActionButtons, TEAM_MANAGE_ROLES, useDepartmentTeamMembership } from '@apex/workforce-teams/components/DepartmentTeams';
import { teamsApi } from '@apex/workforce-teams/api';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

/** Two initials, as Users and Roles shows them ("Pratik Sambherao" -> "PS"). */
function initialsOf(name?: string | null): string {
  const initials = String(name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase();
  return initials || 'U';
}

/**
 * The person's uploaded photo (photoUrl), as on Users and Roles; their
 * initials when there is none or it fails to load. `avatar` on a user is a
 * colour code, not a picture, so it is never used as an image.
 */
function Avatar({ name, photoUrl, size = 'sm' }: { name: string; photoUrl?: string | null; size?: 'sm' | 'md' }) {
  const [failed, setFailed] = useState(false);
  const dim = size === 'md' ? 'w-10 h-10 text-sm' : 'w-8 h-8 text-xs';
  if (photoUrl && !failed) {
    return <img src={photoUrl} alt={`${name} profile photo`} onError={() => setFailed(true)} className={`${dim} rounded-full object-cover flex-shrink-0`} />;
  }
  return (
    <div
      className={`${dim} apex-user-initials rounded-full font-semibold flex items-center justify-center flex-shrink-0 border`}
      style={{ backgroundColor: 'var(--accent-subtle)', borderColor: 'var(--accent-border)' }}
      aria-label={`${name} initials`}
    >
      {initialsOf(name)}
    </div>
  );
}

export default function DepartmentDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, hasHydrated } = useAuthStore();
  const qc = useQueryClient();

  const isAdmin = ADMIN_ROLES.includes(user?.role?.name ?? '');
  const roleName = user?.role?.name ?? '';
  // Managers and HR open their own departments (the scoped list decides which)
  // to manage its teams; every department setting stays admin-only below.
  const canViewScoped = roleName === 'MANAGER' || Boolean((user as any)?.isHR);
  const canManageTeams = TEAM_MANAGE_ROLES.includes(roleName);

  // Inline edit state
  const [editingName, setEditingName] = useState(false);
  const [nameVal, setNameVal] = useState('');

  // Add member modal
  const [showAddMember, setShowAddMember] = useState(false);
  // The department is drawn as a structure: head, then each team's lead
  // (crown), then that team's people; anyone in no team comes last.
  const [showNewTeam, setShowNewTeam] = useState(false);
  const teams = useDepartmentTeamMembership(id);
  // Even column counts only, so the line between rows runs through a gap, never through a box.
  const [tileColumns, setTileColumns] = useState(4);
  useEffect(() => {
    const pick = () => setTileColumns(window.innerWidth < 768 ? 2 : 4);
    pick();
    window.addEventListener('resize', pick);
    return () => window.removeEventListener('resize', pick);
  }, []);
  const removeFromTeamMutation = useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) => teamsApi.removeMember(teamId, userId),
    onSuccess: (_data, vars) => {
      toast.success('Removed from team');
      qc.invalidateQueries({ queryKey: ['team', vars.teamId] });
      qc.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to remove from team'),
  });
  const confirmRemoveFromTeam = (team: any, person: any) => {
    if (confirm(`Remove ${person.name} from ${team.name}?`)) removeFromTeamMutation.mutate({ teamId: team.id, userId: person.id });
  };
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');

  // Add manager modal
  const [showAddManager, setShowAddManager] = useState(false);
  const [managerSearch, setManagerSearch] = useState('');
  const [selectedManagerId, setSelectedManagerId] = useState('');

  const { data: scopedDepartments, isLoading: scopeLoading } = useQuery({
    queryKey: ['departments'],
    queryFn: () => departmentsApi.getAll() as Promise<any[]>,
    enabled: hasHydrated && (isAdmin || canViewScoped),
  });
  const departmentList: any[] = Array.isArray(scopedDepartments) ? scopedDepartments : [];
  const inScope = isAdmin || (canViewScoped && departmentList.some((d: any) => d.id === id));

  const { data: dept, isLoading, isError } = useQuery({
    queryKey: ['department', id],
    queryFn: () => departmentsApi.getOne(id) as Promise<any>,
    enabled: hasHydrated && inScope,
  });

  const { data: usersData } = useQuery({
    // Candidates come from the whole company, whatever the top-bar department.
    queryKey: ['users', 'all-company', { limit: 100 }],
    queryFn: () => usersApi.getAllCompany({ limit: 100 }) as Promise<any>,
    enabled: hasHydrated && isAdmin && (showAddMember || showAddManager),
  });
  const allUsers: any[] = usersData?.users ?? (Array.isArray(usersData) ? usersData : []);

  const { data: rolesData } = useQuery({
    queryKey: ['roles'],
    queryFn: () => rolesApi.getAll() as Promise<any[]>,
    enabled: hasHydrated && isAdmin,
  });

  const { data: deptManagers } = useQuery({
    queryKey: ['department-managers', id],
    queryFn: () => departmentsApi.getManagers(id) as Promise<any[]>,
    enabled: hasHydrated && isAdmin && !!id,
  });
  // Backend now guarantees at most one entry — a department has exactly one Department Head.
  const managerList: any[] = Array.isArray(deptManagers) ? deptManagers : [];
  const departmentHead = managerList[0] ?? null;

  // "INTERN" -> "Intern", "SUPER_ADMIN" -> "Super admin" (no uppercase badges).
  const roleLabel = (role?: string) => (role ? role.charAt(0) + role.slice(1).toLowerCase().replace(/_/g, ' ') : '');
  const openProfile = (personId: string, deptId: string, deptName: string) =>
    router.push(`/users/${personId}/profile?from=department&deptId=${deptId}&deptName=${encodeURIComponent(deptName)}`);

  // Users not already in this dept — search filtering handled by modal below
  const nonMembers = allUsers.filter(
    (u: any) => u.departmentId !== id && u.isActive !== false,
  );

  // Candidates for Department Manager assignment — must match backend's MANAGER_ASSIGNABLE_ROLES
  const managerCandidates = allUsers.filter(
    (u: any) =>
      u.isActive !== false &&
      ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(u.role?.name) &&
      !managerList.some((m: any) => m.id === u.id),
  );

  const patchMutation = useMutation({
    mutationFn: (data: any) => departmentsApi.patch(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['department', id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      toast.success('Department updated');
      setEditingName(false);
    },
    onError: () => toast.error('Failed to update department'),
  });

  const addMemberMutation = useMutation({
    mutationFn: (userId: string) => usersApi.update(userId, { departmentId: id }),
    onSuccess: () => {
      toast.success('Member added');
      qc.invalidateQueries({ queryKey: ['department', id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      qc.invalidateQueries({ queryKey: ['users'] });
      setShowAddMember(false);
      setSelectedUserId('');
      setMemberSearch('');
    },
    onError: () => toast.error('Failed to add member'),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => usersApi.update(userId, { departmentId: null }),
    onSuccess: () => {
      toast.success('Member removed');
      qc.invalidateQueries({ queryKey: ['department', id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: () => toast.error('Failed to remove member'),
  });

  const setTeamLeadMutation = useMutation({
    mutationFn: async (userId: string) => {
      const roles = Array.isArray(rolesData) ? rolesData : [];
      const tlRole = roles.find((r: any) => r.name === 'TEAM_LEAD');
      if (!tlRole) throw new Error('TEAM_LEAD role not found');
      return usersApi.update(userId, { roleId: tlRole.id });
    },
    onSuccess: () => {
      toast.success('Team lead set');
      qc.invalidateQueries({ queryKey: ['department', id] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to set team lead'),
  });

  const addManagerMutation = useMutation({
    mutationFn: (userId: string) => departmentsApi.addManager(id, userId),
    onSuccess: () => {
      toast.success('Department Head updated');
      qc.invalidateQueries({ queryKey: ['department', id] });
      qc.invalidateQueries({ queryKey: ['department-managers', id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      setShowAddManager(false);
      setSelectedManagerId('');
      setManagerSearch('');
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to update Department Head'),
  });

  const removeManagerMutation = useMutation({
    mutationFn: (userId: string) => departmentsApi.removeManager(id, userId),
    onSuccess: () => {
      toast.success('Department Head removed');
      qc.invalidateQueries({ queryKey: ['department', id] });
      qc.invalidateQueries({ queryKey: ['department-managers', id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to remove Department Head'),
  });

  if (!hasHydrated) {
    return (
      <div className="flex items-center justify-center h-60">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2" style={{ borderColor: 'var(--accent)' }} />
      </div>
    );
  }

  if (!isAdmin && canViewScoped && scopeLoading) {
    return (
      <div className="flex items-center justify-center h-60">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  if (!inScope) {
    return (
      <div className="max-w-xl mx-auto apex-card p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--accent-subtle)' }}>
          <ShieldAlert size={24} style={{ color: 'var(--accent)' }} />
        </div>
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>You do not have access to this department</h1>
          <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
            Use Team for your role-specific department and roster view.
          </p>
        </div>
        <Link href="/dashboard" className="apex-btn apex-btn-primary inline-flex justify-center">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-60">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  if (isError || !dept) {
    return (
      <div className="flex flex-col items-center justify-center h-60 gap-3">
        <AlertCircle size={32} className="text-slate-300" />
        <p className="text-slate-500">This department could not be located</p>
        <button onClick={() => router.back()} className="text-sm text-blue-600 hover:underline">
          Go back
        </button>
      </div>
    );
  }

  const color = dept.color || '#6366f1';

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <Breadcrumb items={[
        { label: 'Departments', href: '/departments' },
        { label: dept.name },
      ]} />
      {/* Back + Header: name (editable), counts and every department action */}
      <div className="flex items-start gap-3 flex-wrap">
        <button
          onClick={() => router.push('/departments')}
          className="p-2 rounded-lg transition-colors mt-0.5"
          aria-label="Back to departments"
          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
        >
          <ArrowLeft size={18} style={{ color: 'var(--text-secondary)' }} />
        </button>
        <div className="flex-1 min-w-0 basis-64">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="w-4 h-4 rounded-full flex-shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
            {editingName ? (
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  value={nameVal}
                  onChange={(e) => setNameVal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') patchMutation.mutate({ name: nameVal });
                    if (e.key === 'Escape') setEditingName(false);
                  }}
                  className="apex-input"
                  aria-label="Department name"
                />
                <button onClick={() => nameVal.trim() && patchMutation.mutate({ name: nameVal.trim() })} className="p-1 rounded" style={{ color: 'var(--success-text)' }} title="Save name">
                  <Check size={16} />
                </button>
                <button onClick={() => setEditingName(false)} className="p-1 rounded text-slate-500" title="Cancel">
                  <X size={16} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="apex-page-title truncate">{dept.name}</h1>
                {isAdmin && (
                  <button
                    onClick={() => { setNameVal(dept.name); setEditingName(true); }}
                    className="p-1.5 rounded-lg transition-colors text-slate-500 hover:text-slate-600"
                    title="Edit department name"
                  >
                    <Edit2 size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        {/* Department actions: add people, new team, and the one team's add, edit and delete */}
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {isAdmin && (
            <button onClick={() => setShowAddMember(true)} className="apex-btn apex-btn-secondary text-xs">
              <UserPlus size={14} />
              Add Member
            </button>
          )}
          {canManageTeams && (
            <button onClick={() => setShowNewTeam(true)} className="apex-btn apex-btn-secondary text-xs">
              <Plus size={14} />
              New Team
            </button>
          )}
          {canManageTeams && teams.length === 1 && (
            <TeamActionButtons team={teams[0]} departmentName={dept.name} />
          )}
        </div>
      </div>

      {/* Members (teams live inside this one list): the department as a structure */}
      <div className="apex-card p-5 sm:p-6">
        {/* Two or more teams: one line per team with its add, edit and delete (QC: Sonali 3 / 7). */}
        <div className="mb-4 empty:mb-0">
          <DepartmentTeamsPanel
            department={{ id: dept.id, name: dept.name }}
            departments={departmentList}
            canManage={canManageTeams}
            embedded
            newOpen={showNewTeam}
            onNewClose={() => setShowNewTeam(false)}
          />
        </div>

        {(() => {
          const head = departmentHead ?? dept.departmentHead ?? null;
          const people: any[] = dept.users ?? [];
          const headId = head?.id;
          // Members List: every person under their team's lead; anyone in no team at the end.
          const branches = teams.map((team) => {
            const leadId = team.teamLeadId ?? team.teamLead?.id ?? null;
            const lead = people.find((p) => p.id === leadId) ?? team.teamLead ?? null;
            const members = people.filter((p) => team.memberIds.includes(p.id) && p.id !== leadId && p.id !== headId);
            return { team, lead, members };
          });
          const inATeam = new Set<string>(teams.flatMap((team) => [...team.memberIds, team.teamLeadId ?? team.teamLead?.id].filter(Boolean)));
          const unteamed = people.filter((p) => !inATeam.has(p.id) && p.id !== headId);

          const Connector = () => <div className="w-px h-5 mx-auto" style={{ backgroundColor: 'var(--border-primary)' }} aria-hidden="true" />;

          const PersonTile = ({ person, team }: { person: any; team?: any }) => (
            <div
              role="button"
              tabIndex={0}
              onClick={() => openProfile(person.id, dept.id, dept.name)}
              onKeyDown={(e) => { if (e.key === 'Enter') openProfile(person.id, dept.id, dept.name); }}
              className="rounded-lg border px-2 pt-2.5 pb-1.5 flex flex-col items-center text-center gap-1 min-w-0 cursor-pointer transition-colors"
              style={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-primary)' }}
              title={`Open ${person.name}'s profile`}
            >
              <Avatar name={person.name} photoUrl={person.photoUrl} />
              <span className="text-sm font-medium truncate w-full" style={{ color: 'var(--text-primary)' }}>{person.name}</span>
              <span className="text-xs leading-4 px-1.5 rounded-md border" style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-primary)', color: 'var(--text-secondary)' }}>
                {roleLabel(person.role?.name)}
              </span>
              {(isAdmin || (canManageTeams && team)) && (
                <div className="flex items-center justify-center gap-0.5 mt-0.5 pt-1 border-t w-full" style={{ borderColor: 'var(--border-primary)' }} onClick={(e) => e.stopPropagation()}>
                  {canManageTeams && team && (
                    <button onClick={() => confirmRemoveFromTeam(team, person)} disabled={removeFromTeamMutation.isPending} className="p-1 rounded transition-colors" style={{ color: 'var(--text-secondary)' }} title={`Remove from ${team.name}`}>
                      <UserX size={16} />
                    </button>
                  )}
                  {isAdmin && person.role?.name !== 'TEAM_LEAD' && person.role?.name !== 'MANAGER' && (
                    <button onClick={() => setTeamLeadMutation.mutate(person.id)} disabled={setTeamLeadMutation.isPending} className="p-1 rounded transition-colors" style={{ color: 'var(--text-secondary)' }} title="Set as Team Lead">
                      <Crown size={16} />
                    </button>
                  )}
                  {isAdmin && (
                    <button onClick={() => { if (confirm(`Remove ${person.name} from this department?`)) removeMemberMutation.mutate(person.id); }} disabled={removeMemberMutation.isPending} className="p-1 rounded transition-colors" style={{ color: 'var(--danger-text)' }} title="Remove from department">
                      <UserMinus size={16} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );

          // Member boxes in rows; a line runs from the box above, along each
          // row, and down into every box, so each person is joined to the tree.
          const line = 'var(--border-primary)';
          const GAP = 12;
          const TileGrid = ({ list, team }: { list: any[]; team?: any }) => {
            const columns = Math.max(1, Math.min(tileColumns, list.length));
            const rows: any[][] = [];
            for (let i = 0; i < list.length; i += columns) rows.push(list.slice(i, i + columns));
            const colWidth = `((100% - ${(columns - 1) * GAP}px) / ${columns})`;
            const centre = (i: number) => `calc(${colWidth} * ${i + 0.5} + ${i * GAP}px)`;
            return (
              <div>
                {rows.map((row, r) => {
                  const lastCentreLeftOfMiddle = row.length * 2 - 1 < columns;
                  return (
                    <div key={r}>
                      {r > 0 && <Connector />}
                      <div className="relative">
                        {columns > 1 && (
                          <div
                            className="absolute top-0 h-px"
                            style={{ backgroundColor: line, left: centre(0), right: lastCentreLeftOfMiddle ? '50%' : `calc(100% - ${centre(row.length - 1)})` }}
                            aria-hidden="true"
                          />
                        )}
                        <div className="grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: `0 ${GAP}px` }}>
                          {row.map((p) => (
                            <div key={p.id} className="min-w-0">
                              <div className="w-px h-4 mx-auto" style={{ backgroundColor: line }} aria-hidden="true" />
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

          return (
            <div>
              {/* Department head, in green so the top of the structure stands out */}
              <div className="flex items-center gap-3 rounded-lg border px-4 py-3 mx-auto w-full max-w-sm" style={{ backgroundColor: 'var(--success-bg)', borderColor: 'var(--success-fill)' }}>
                {head ? (
                  <>
                    <button onClick={() => openProfile(head.id, dept.id, dept.name)} className="flex items-center gap-3 flex-1 min-w-0 text-left" title={`Open ${head.name}'s profile`}>
                      <Avatar name={head.name} photoUrl={head.photoUrl} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium truncate" style={{ color: 'var(--success-text)' }}>{head.name}</span>
                        <span className="block text-xs" style={{ color: 'var(--success-text)' }}>Department head</span>
                      </span>
                    </button>
                    {isAdmin && (
                      <div className="flex items-center gap-0.5">
                        <button onClick={() => setShowAddManager(true)} className="p-1 text-slate-500 hover:text-blue-500 rounded" title="Change department head"><UserPlus size={14} /></button>
                        <button onClick={() => { if (confirm(`Remove ${head.name} as Department Head?`)) removeManagerMutation.mutate(head.id); }} disabled={removeManagerMutation.isPending} className="p-1 text-slate-500 hover:text-red-500 rounded" title="Remove Department Head"><UserMinus size={14} /></button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <span className="flex-1 text-sm" style={{ color: 'var(--text-tertiary)' }}>No department head yet</span>
                    {isAdmin && (
                      <button onClick={() => setShowAddManager(true)} className="apex-btn apex-btn-secondary text-xs"><UserPlus size={14} /> Assign Head</button>
                    )}
                  </>
                )}
              </div>

              {people.length === 0 && teams.length === 0 && (
                <p className="text-sm text-center pt-6" style={{ color: 'var(--text-tertiary)' }}>No members yet</p>
              )}

              {/* One branch per team: its lead, then its people */}
              {branches.map(({ team, lead, members }) => (
                <div key={team.id}>
                  <Connector />
                  <div className="flex items-center gap-3 rounded-lg border px-4 py-3 mx-auto w-full max-w-sm" style={{ backgroundColor: 'var(--accent-subtle)', borderColor: 'var(--accent-border)' }}>
                    {lead ? (
                      <button onClick={() => openProfile(lead.id, dept.id, dept.name)} className="flex items-center gap-3 flex-1 min-w-0 text-left" title={`Open ${lead.name}'s profile`}>
                        <Avatar name={lead.name} photoUrl={lead.photoUrl} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--accent-text)' }}>
                            <span className="truncate">{lead.name}</span>
                            <Crown size={13} className="flex-shrink-0" aria-label="Team lead" />
                          </span>
                          <span className="block text-xs truncate" style={{ color: 'var(--accent-text)' }}>Leads {team.name}</span>
                        </span>
                      </button>
                    ) : (
                      <span className="flex-1 text-sm" style={{ color: 'var(--accent-text)' }}>{team.name} has no team lead yet</span>
                    )}
                    {lead && canManageTeams && people.some((p) => p.id === lead.id) && (
                      <button onClick={() => confirmRemoveFromTeam(team, lead)} disabled={removeFromTeamMutation.isPending} className="p-1 rounded" style={{ color: 'var(--accent-text)' }} title={`Remove from ${team.name}`}>
                        <UserX size={14} />
                      </button>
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
              {unteamed.length > 0 && (
                <div>
                  <Connector />
                  {teams.length > 0 && (
                    <p className="text-xs text-center pb-2" style={{ color: 'var(--text-secondary)' }}>Not in a team</p>
                  )}
                  <TileGrid list={unteamed} />
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Add Member Modal */}
      {showAddMember && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="apex-card rounded-xl w-full max-w-sm p-6 shadow-2xl">
            <h3 className="font-bold text-lg mb-4" style={{ color: 'var(--text-primary)' }}>Add Member</h3>
            <input
              type="text"
              placeholder="Search by name or email..."
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              className="apex-input mb-3"
              autoFocus
            />
            <div className="max-h-52 overflow-y-auto space-y-1">
              {nonMembers
                .filter((u: any) =>
                  !memberSearch ||
                  u.name.toLowerCase().includes(memberSearch.toLowerCase()) ||
                  u.email.toLowerCase().includes(memberSearch.toLowerCase()),
                )
                .slice(0, 20)
                .map((u: any) => (
                  <div
                    key={u.id}
                    onClick={() => setSelectedUserId(u.id)}
                    className="flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors"
                    style={selectedUserId === u.id
                      ? { backgroundColor: 'var(--accent-subtle)', border: '1px solid var(--accent-border)' }
                      : { border: '1px solid transparent' }}
                    onMouseEnter={(e) => { if (selectedUserId !== u.id) e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                    onMouseLeave={(e) => { if (selectedUserId !== u.id) e.currentTarget.style.backgroundColor = 'transparent'; }}
                  >
                    <Avatar name={u.name} photoUrl={u.photoUrl} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{u.name}</p>
                      <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{u.email}</p>
                    </div>
                    <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{u.role?.name}</span>
                  </div>
                ))}
              {nonMembers.length === 0 && (
                <p className="text-sm text-center py-4" style={{ color: 'var(--text-tertiary)' }}>All users are already members</p>
              )}
            </div>
            <div className="flex gap-3 mt-4">
              <button
                onClick={() => selectedUserId && addMemberMutation.mutate(selectedUserId)}
                disabled={!selectedUserId || addMemberMutation.isPending}
                className="apex-btn-primary flex-1 font-medium py-2.5 disabled:opacity-50 text-sm"
              >
                {addMemberMutation.isPending ? 'Adding...' : 'Add Member'}
              </button>
              <button
                onClick={() => {
                  setShowAddMember(false);
                  setSelectedUserId('');
                  setMemberSearch('');
                }}
                className="flex-1 border font-medium py-2.5 rounded-lg transition-colors text-sm"
                style={{ borderColor: 'var(--border-primary)', color: 'var(--text-primary)' }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Manager Modal */}
      {showAddManager && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="apex-card rounded-xl w-full max-w-sm p-6 shadow-2xl">
            <h3 className="font-bold text-lg mb-4" style={{ color: 'var(--text-primary)' }}>{departmentHead ? 'Change Department Head' : 'Assign Department Head'}</h3>
            <input
              type="text"
              placeholder="Search by name or email..."
              value={managerSearch}
              onChange={(e) => setManagerSearch(e.target.value)}
              className="apex-input mb-3"
              autoFocus
            />
            <div className="max-h-52 overflow-y-auto space-y-1">
              {managerCandidates
                .filter((u: any) =>
                  !managerSearch ||
                  u.name.toLowerCase().includes(managerSearch.toLowerCase()) ||
                  u.email.toLowerCase().includes(managerSearch.toLowerCase()),
                )
                .slice(0, 20)
                .map((u: any) => (
                  <div
                    key={u.id}
                    onClick={() => setSelectedManagerId(u.id)}
                    className="flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors"
                    style={selectedManagerId === u.id
                      ? { backgroundColor: 'var(--accent-subtle)', border: '1px solid var(--accent-border)' }
                      : { border: '1px solid transparent' }}
                    onMouseEnter={(e) => { if (selectedManagerId !== u.id) e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                    onMouseLeave={(e) => { if (selectedManagerId !== u.id) e.currentTarget.style.backgroundColor = 'transparent'; }}
                  >
                    <Avatar name={u.name} photoUrl={u.photoUrl} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{u.name}</p>
                      <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{u.email}</p>
                    </div>
                    <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{u.role?.name}</span>
                  </div>
                ))}
              {managerCandidates.length === 0 && (
                <p className="text-sm text-center py-4" style={{ color: 'var(--text-tertiary)' }}>No eligible users (MANAGER, ADMIN, or SUPER_ADMIN) available to assign</p>
              )}
            </div>
            <div className="flex gap-3 mt-4">
              <button
                onClick={() => selectedManagerId && addManagerMutation.mutate(selectedManagerId)}
                disabled={!selectedManagerId || addManagerMutation.isPending}
                className="apex-btn-primary flex-1 font-medium py-2.5 disabled:opacity-50 text-sm"
              >
                {addManagerMutation.isPending ? 'Saving...' : (departmentHead ? 'Change Head' : 'Assign Head')}
              </button>
              <button
                onClick={() => {
                  setShowAddManager(false);
                  setSelectedManagerId('');
                  setManagerSearch('');
                }}
                className="flex-1 border font-medium py-2.5 rounded-lg transition-colors text-sm"
                style={{ borderColor: 'var(--border-primary)', color: 'var(--text-primary)' }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
