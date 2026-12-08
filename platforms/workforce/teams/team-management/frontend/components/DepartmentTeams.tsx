'use client';

// Workforce Teams — teams managed inside their department (QC: Manage Teams
// removed; New Team lives in Departments and each department lists its teams).
//
// Departments redesign (canvas page 20, agreed 2026-11-29/30): every pop-up is
// the shared PeoplePopup (forms close only by × / Cancel), roles show in words,
// the department page header has a "Teams" menu with each team's buttons, and a team-lead change is a request approved by the
// department's Manager or HR (POST /teams/:id/lead-requests) instead of an
// instant edit. The server still decides who may do what (teams.controller:
// ADMIN, SUPER_ADMIN, MANAGER in scope).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ArrowRight, Check, ChevronDown, Pencil, Send, Star, Trash2, UserPlus, Users } from 'lucide-react';
import { IconAction, PeoplePopup, RoleBadge, SearchableSelect, peopleBtn, roleWords } from '@apex/shared-ui';
import { teamsApi } from '../api';
import { usersApi } from '@apex/core-users/api';

/** Roles the teams API accepts for create, edit, delete and membership. */
export const TEAM_MANAGE_ROLES = ['ADMIN', 'SUPER_ADMIN', 'MANAGER'];

const errorText = (err: any, fallback: string) => {
  const message = err?.response?.data?.message ?? err?.message ?? err?.error;
  return (Array.isArray(message) ? message.join(' ') : message) || fallback;
};

function PopupError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-[12px] border border-[#F8DCDC] bg-[#FEF6F6] p-3 text-[14px] font-medium text-[#B91C1C] dark:border-[rgba(252,165,165,0.35)] dark:bg-[rgba(185,28,28,0.12)] dark:text-[#FCA5A5]">
      {children}
    </p>
  );
}

function initialsOf(name?: string | null): string {
  return String(name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase() || 'U';
}

function SmallAvatar({ name, photoUrl }: { name: string; photoUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (photoUrl && !failed) return <img src={photoUrl} alt={`${name} profile photo`} onError={() => setFailed(true)} className="h-9 w-9 shrink-0 rounded-full object-cover" />;
  return <span className="apex-user-initials grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--border-primary)] bg-[var(--accent-subtle)] text-[12px] font-semibold text-[var(--accent-text)]">{initialsOf(name)}</span>;
}

function useDepartmentUsers(departmentId: string, enabled: boolean) {
  const { data } = useQuery({
    queryKey: ['users', { departmentId }],
    queryFn: () => usersApi.getAll({ departmentId, limit: 100 }) as Promise<any>,
    enabled: enabled && !!departmentId,
  });
  return ((data?.users ?? (Array.isArray(data) ? data : [])) as any[])
    .filter((user) => user.isActive !== false && !user.isArchived);
}

/**
 * Every team in a department with its members' user ids. Shares the
 * ['teams', id] list and the ['team', id] detail caches the rest of this file
 * invalidates, so it stays current after any team change.
 */
export function useDepartmentTeamMembership(departmentId: string): any[] {
  const { data } = useQuery({
    queryKey: ['teams', departmentId],
    queryFn: () => teamsApi.getAll(departmentId) as Promise<any[]>,
    enabled: !!departmentId,
  });
  const teams: any[] = Array.isArray(data) ? data : [];
  const details = useQueries({
    queries: teams.map((t) => ({ queryKey: ['team', t.id], queryFn: () => teamsApi.getOne(t.id) as Promise<any> })),
  });
  return teams.map((t, i) => ({
    ...t,
    memberIds: ((details[i]?.data as any)?.members ?? []).map((m: any) => m.userId) as string[],
    membersLoaded: Boolean(details[i]?.data),
  }));
}

/** The team that already has exactly these members, if any (the server refuses such a team too). */
export function duplicateTeamOf(teams: any[], memberIds: string[]): any | null {
  const wanted = new Set(memberIds);
  return teams.find((t) => t.membersLoaded && t.memberIds.length === wanted.size && t.memberIds.every((id: string) => wanted.has(id))) ?? null;
}

/** Remove a person from one team (asked first by the caller). Toast names the team. */
export function useRemoveFromTeam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ team, userId }: { team: any; userId: string }) => teamsApi.removeMember(team.id, userId),
    onSuccess: (_data, vars) => {
      toast.success(`Removed from ${vars.team.name}`);
      qc.invalidateQueries({ queryKey: ['team', vars.team.id] });
      qc.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (err: any) => toast.error(errorText(err, 'Failed to remove from team')),
  });
}

// ── New team (fields and rules as before, in the shared pop-up) ─────────────

export function NewTeamDialog({
  departments,
  defaultDepartmentId = '',
  onClose,
}: {
  departments: any[];
  defaultDepartmentId?: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: '', departmentId: defaultDepartmentId, teamLeadId: '', memberIds: [] as string[] });
  const deptUsers = useDepartmentUsers(form.departmentId, true);
  const teamsInDepartment = useDepartmentTeamMembership(form.departmentId);
  const duplicate = form.departmentId ? duplicateTeamOf(teamsInDepartment, form.memberIds) : null;

  const createMutation = useMutation({
    mutationFn: () =>
      teamsApi.create({
        name: form.name.trim(),
        departmentId: form.departmentId,
        teamLeadId: form.teamLeadId || undefined,
        memberIds: form.memberIds,
      }),
    onSuccess: () => {
      toast.success('Team created');
      qc.invalidateQueries({ queryKey: ['teams'] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to create team'),
  });
  const busy = createMutation.isPending;

  return (
    <PeoplePopup
      title="New team"
      icon={<Users size={18} />}
      onClose={onClose}
      busy={busy}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button
          type="button"
          onClick={() => form.name.trim() && form.departmentId && !duplicate && createMutation.mutate()}
          disabled={busy || !form.name.trim() || !form.departmentId || Boolean(duplicate)}
          className={peopleBtn.primary}
        >
          <Check size={16} /> {busy ? 'Creating...' : 'Create'}
        </button>
      </>}
    >
      <label className="block">
        <span className="apex-label">Name *</span>
        <input
          type="text"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          className="apex-input"
          placeholder="e.g., Frontend Squad"
          autoFocus
        />
      </label>
      {/* A <div>, not a wrapping <label>: a label would re-click the trigger when an item in the open list is picked. */}
      <div className="block">
        <label htmlFor="team-form-department" className="apex-label">Department *</label>
        <SearchableSelect
          id="team-form-department"
          value={form.departmentId}
          onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value, teamLeadId: '', memberIds: [] }))}
          triggerClassName="apex-select"
          searchPlaceholder="Type a department…"
        >
          <option value="">Select a department</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </SearchableSelect>
      </div>
      <div>
        <span className="apex-label">Members (optional)</span>
        <div className="max-h-44 space-y-0.5 overflow-y-auto rounded-[12px] border border-[var(--border-primary)] p-1.5">
          {!form.departmentId && (
            <p className="p-2 text-[12px] text-[var(--text-tertiary)]">Select a department first</p>
          )}
          {form.departmentId && deptUsers.length === 0 && (
            <p className="p-2 text-[12px] text-[var(--text-tertiary)]">No active department members found</p>
          )}
          {deptUsers.map((u) => (
            <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2 py-1.5 hover:bg-[var(--bg-tertiary)]">
              <input
                type="checkbox"
                checked={form.memberIds.includes(u.id)}
                onChange={(e) => setForm((f) => ({
                  ...f,
                  memberIds: e.target.checked
                    ? [...f.memberIds, u.id]
                    : f.memberIds.filter((id) => id !== u.id),
                }))}
              />
              <span className="flex-1 text-[14px] text-[var(--text-primary)]">{u.name}</span>
              <RoleBadge role={u.role?.name} />
            </label>
          ))}
        </div>
        <p className="mt-1 text-[12px] text-[var(--text-tertiary)]">{form.memberIds.length} selected</p>
        {duplicate && (
          <p className="mt-1 text-[12px]" role="alert" style={{ color: 'var(--danger-text)' }}>
            {duplicate.name} already has exactly these members. Change at least one person to create a separate team.
          </p>
        )}
      </div>
      {/* A <div>, not a wrapping <label>: a label would re-click the trigger when a name in the open list is picked. */}
      <div className="block">
        <label htmlFor="team-form-lead" className="apex-label">Team lead (optional)</label>
        <SearchableSelect
          id="team-form-lead"
          value={form.teamLeadId}
          onChange={(e) => setForm((f) => ({ ...f, teamLeadId: e.target.value }))}
          triggerClassName="apex-select"
          disabled={!form.departmentId}
        >
          <option value="">No team lead</option>
          {deptUsers.map((u) => <option key={u.id} value={u.id}>{u.name} ({roleWords(u.role?.name)})</option>)}
        </SearchableSelect>
        {!form.departmentId && (
          <span className="mt-1 block text-[12px] text-[var(--text-tertiary)]">Select a department first</span>
        )}
      </div>
    </PeoplePopup>
  );
}

// ── Edit team (name only; the lead changes through a request) ───────────────

function EditTeamDialog({ team, departmentName, onClose }: { team: any; departmentName: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState<string>(team.name ?? '');

  const updateMutation = useMutation({
    mutationFn: () => teamsApi.update(team.id, { name: name.trim() }),
    onSuccess: () => {
      toast.success('Team updated');
      qc.invalidateQueries({ queryKey: ['teams'] });
      qc.invalidateQueries({ queryKey: ['team', team.id] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to update team'),
  });
  const busy = updateMutation.isPending;

  return (
    <PeoplePopup
      title="Edit team"
      subtitle="Changing the team lead is a request (the star on a person)"
      icon={<Pencil size={18} />}
      onClose={onClose}
      busy={busy}
      width={480}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button type="button" onClick={() => name.trim() && updateMutation.mutate()} disabled={busy || !name.trim()} className={peopleBtn.primary}>
          <Check size={16} /> {busy ? 'Saving...' : 'Save'}
        </button>
      </>}
    >
      <p className="text-[14px] text-[var(--text-secondary)]">
        Department: <b className="text-[var(--text-primary)]">{departmentName}</b> (cannot be changed here)
      </p>
      <label className="block">
        <span className="apex-label">Name *</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="apex-input" autoFocus />
      </label>
    </PeoplePopup>
  );
}

// ── Delete team (server reason shown inside the pop-up) ─────────────────────

function DeleteTeamDialog({ team, onClose }: { team: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const deleteMutation = useMutation({
    mutationFn: () => teamsApi.remove(team.id),
    onSuccess: () => {
      toast.success('Team deleted');
      qc.invalidateQueries({ queryKey: ['teams'] });
      onClose();
    },
    onError: (err: any) => setError(err?.message || 'This team cannot be deleted right now.'),
  });
  const busy = deleteMutation.isPending;

  return (
    <PeoplePopup
      title="Delete team?"
      icon={<Trash2 size={18} />}
      onClose={onClose}
      busy={busy}
      width={460}
      dismissPolicy="confirmation"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button type="button" onClick={() => deleteMutation.mutate()} disabled={busy} className={peopleBtn.danger}>
          <Trash2 size={16} /> {busy ? 'Deleting...' : 'Delete'}
        </button>
      </>}
    >
      <p className="text-[14px] text-[var(--text-primary)]">Delete <b>{team.name}</b>? This cannot be undone.</p>
      {error && <PopupError>{error}</PopupError>}
    </PeoplePopup>
  );
}

// ── Add a department person to one team ─────────────────────────────────────

function AddToTeamDialog({ team, onClose }: { team: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');
  // The old <select autoFocus>: focus the picker's trigger when the pop-up opens.
  const memberPickRef = useRef<HTMLDivElement>(null);
  useEffect(() => { memberPickRef.current?.querySelector('button')?.focus(); }, []);
  const deptUsers = useDepartmentUsers(team.departmentId, true);
  const { data: detail } = useQuery({
    queryKey: ['team', team.id],
    queryFn: () => teamsApi.getOne(team.id) as Promise<any>,
  });
  const memberIds = new Set(((detail?.members ?? []) as any[]).map((m: any) => m.userId));
  const nonMembers = deptUsers.filter((u: any) => !memberIds.has(u.id));
  const addMutation = useMutation({
    mutationFn: () => teamsApi.addMember(team.id, { userId: selectedUserId }),
    onSuccess: () => {
      toast.success(`Added to ${team.name}`);
      qc.invalidateQueries({ queryKey: ['team', team.id] });
      qc.invalidateQueries({ queryKey: ['teams'] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to add member'),
  });
  const busy = addMutation.isPending;
  return (
    <PeoplePopup
      title={`Add a person to ${team.name}`}
      icon={<UserPlus size={18} />}
      onClose={onClose}
      busy={busy}
      width={460}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button type="button" onClick={() => selectedUserId && addMutation.mutate()} disabled={!selectedUserId || busy} className={peopleBtn.primary}>
          <Check size={16} /> {busy ? 'Adding...' : 'Add'}
        </button>
      </>}
    >
      <div ref={memberPickRef} className="block">
        <label htmlFor="team-add-member" className="apex-label">Department member</label>
        <SearchableSelect id="team-add-member" value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)} triggerClassName="apex-select" aria-label={`Person to add to ${team.name}`}>
          <option value="">{nonMembers.length ? 'Select a department member' : 'Everyone is already in this team'}</option>
          {nonMembers.map((u: any) => <option key={u.id} value={u.id}>{u.name} ({roleWords(u.role?.name)})</option>)}
        </SearchableSelect>
      </div>
    </PeoplePopup>
  );
}

// ── Request a team lead change (approved in Pending approvals) ──────────────

export function RequestTeamLeadDialog({ team, person, managerName, departmentId, onClose }: {
  team: any; person: any; managerName?: string | null; departmentId: string; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const current = team.teamLead?.name ?? null;
  const request = useMutation({
    mutationFn: () => teamsApi.requestLead(team.id, { userId: person.id, reason: reason.trim() }),
    onSuccess: () => {
      toast.success('Request sent for approval');
      qc.invalidateQueries({ queryKey: ['department-pending', departmentId] });
      qc.invalidateQueries({ queryKey: ['pending-approvals'] });
      onClose();
    },
    onError: (err: any) => setError(errorText(err, 'The request could not be sent.')),
  });
  const busy = request.isPending;
  const firstName = String(person.name ?? '').split(' ')[0] || person.name;
  return (
    <PeoplePopup
      title="Request a team lead change"
      subtitle="Nothing changes until it is approved"
      icon={<Star size={18} />}
      onClose={onClose}
      busy={busy}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" onClick={onClose} disabled={busy} className={peopleBtn.outline}>Cancel</button>
        <button type="button" onClick={() => { setError(''); request.mutate(); }} disabled={busy || !reason.trim()} className={peopleBtn.primary}>
          <Send size={16} /> {busy ? 'Sending...' : 'Send request'}
        </button>
      </>}
    >
      <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-[var(--border-primary)] px-3 py-2.5">
        <SmallAvatar name={person.name} photoUrl={person.photoUrl} />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[14px] text-[var(--text-primary)]">{person.name}</b>
          <span className="block text-[12px] text-[var(--text-secondary)]">{roleWords(person.role?.name)} · {team.name}</span>
        </span>
        <ArrowRight size={16} className="text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="text-right">
          <b className="block text-[14px] text-[var(--text-primary)]">Team Lead of {team.name}</b>
          <span className="block text-[12px] text-[var(--text-secondary)]">{current ? `replaces ${current}` : 'no team lead yet'}</span>
        </span>
      </div>
      <div>
        <span className="apex-label">Approval goes to</span>
        <p className="text-[14px] text-[var(--text-primary)]">{[managerName ? `${managerName} (Manager)` : null, 'HR'].filter(Boolean).join(' · ')}</p>
      </div>
      <label className="block">
        <span className="apex-label">Reason *</span>
        <textarea className="apex-input w-full" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Why should ${firstName} lead ${team.name}?`} autoFocus />
      </label>
      {error && <PopupError>{error}</PopupError>}
    </PeoplePopup>
  );
}

// ── Team buttons in the department page header ──────────────────────────────
// The separate "Teams" box was removed (owner, 2 Dec): the Teams count is a header tile and
// each team's lead and people show in the People box. The per-team buttons (Add a person,
// Edit, Delete) moved into a "Teams" menu beside New team in the header.

export function DepartmentTeamActions({
  department,
  departments,
  canManage,
  newOpen,
  onNewClose,
}: {
  /** The department being viewed ({ id, name }). */
  department: { id: string; name: string };
  /** For the New team dialog's department select (pre-selected to this one). */
  departments: any[];
  canManage: boolean;
  /** The page header's New team button opens the dialog here. */
  newOpen?: boolean;
  onNewClose?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<any | null>(null);
  const [editTarget, setEditTarget] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['teams', department.id],
    queryFn: () => teamsApi.getAll(department.id) as Promise<any[]>,
    enabled: !!department.id && canManage,
  });
  const teams: any[] = Array.isArray(data) ? data : [];
  // If the team list fails to load, the Teams button stays but greyed out, and its menu says so
  // with a Retry (owner, 2 Dec), so a manager knows why the team buttons are missing.
  const failed = isError && teams.length === 0;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  const pick = (set: (t: any) => void, t: any) => { setMenuOpen(false); set(t); };

  return (
    <>
      {canManage && (teams.length > 0 || failed) && (
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="true"
            title={failed ? "Couldn't load teams" : undefined}
            className={`${peopleBtn.outline} ${failed ? 'opacity-50' : ''}`}
          >
            <Users size={16} /> Teams <ChevronDown size={14} className={`transition-transform ${menuOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {menuOpen && (
            <div role="menu" aria-label={`Teams in ${department.name}`} className="absolute right-0 top-[calc(100%+6px)] z-30 w-[min(360px,calc(100vw-32px))] space-y-1 rounded-[16px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-2 shadow-[0_10px_24px_rgba(0,11,43,0.14)]">
              {failed && (
                <div role="alert" className="flex items-center gap-3 px-2 py-1.5 text-[14px] font-medium" style={{ color: 'var(--danger-text)' }}>
                  <span className="flex-1">Couldn&apos;t load teams.</span>
                  <button type="button" onClick={() => refetch()} disabled={isFetching} className={`${peopleBtn.outline} ${peopleBtn.small}`}>
                    {isFetching ? 'Retrying…' : 'Retry'}
                  </button>
                </div>
              )}
              {teams.map((t: any) => (
                <div key={t.id} className="flex items-center gap-2 rounded-[12px] px-2 py-1.5 hover:bg-[var(--bg-tertiary)]">
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px] text-[var(--text-primary)]">{t.name}</b>
                    <span className="flex items-center gap-1 truncate text-[12px] text-[var(--text-secondary)]">
                      <Star size={11} className="shrink-0 fill-current text-[var(--accent-text)]" aria-label="Team lead" />
                      {t.teamLead?.name ?? 'No lead'} · {t.memberCount ?? 0} member{(t.memberCount ?? 0) === 1 ? '' : 's'}
                    </span>
                  </span>
                  <IconAction label={`Add a person to ${t.name}`} onClick={() => pick(setAddTarget, t)}><UserPlus size={16} /></IconAction>
                  <IconAction label={`Edit ${t.name}`} onClick={() => pick(setEditTarget, t)}><Pencil size={16} /></IconAction>
                  <IconAction label={`Delete ${t.name}`} danger onClick={() => pick(setDeleteTarget, t)}><Trash2 size={16} /></IconAction>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {newOpen && <NewTeamDialog departments={departments} defaultDepartmentId={department.id} onClose={() => onNewClose?.()} />}
      {addTarget && <AddToTeamDialog team={addTarget} onClose={() => setAddTarget(null)} />}
      {editTarget && <EditTeamDialog team={editTarget} departmentName={department.name} onClose={() => setEditTarget(null)} />}
      {deleteTarget && <DeleteTeamDialog team={deleteTarget} onClose={() => setDeleteTarget(null)} />}
    </>
  );
}
