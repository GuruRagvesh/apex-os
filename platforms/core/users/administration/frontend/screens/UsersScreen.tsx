'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { rolesApi } from '@apex/core-organization-roles/api';
import { usersApi } from '@apex/core-users/api';
import { departmentsApi, lockedByTopBarHint, useTopBarDepartment } from '@apex/core-organization-departments/api';
import { useAuthStore } from '@apex/core-identity';
import { cn } from '@apex/shared-utilities';
import {
  Archive,
  BriefcaseBusiness,
  Building2,
  Download,
  Edit2,
  ExternalLink,
  Loader2,
  Network,
  Plus,
  Search,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  UsersRound,
  UserX,
} from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { ArchivedUsersPanel } from './ArchivedUsersPanel';
import { ArchiveUserModal, PermanentDeleteModal, ReactivateUserModal, RehireUserModal, VerifiedArchiveModal, announceSetupWarnings, lifecycleSuccessText } from './UserLifecycleModals';
import { RemediationDialog, useRemediation, withFormFixes } from '@apex/shared-remediation';
import { createRemediationActionRunner } from '@apex/shared-remediation/api';
import { CrmAccessEditor, EMPTY_CRM_FORM, NewUserCrmPreview, SalesCrmAccessPanel, crmFormToInput, crmNeedsReason, type CrmFormValue } from './SalesCrmAccessPanel';

const rolePresentation: Record<string, { label: string; badge: string }> = {
  SUPER_ADMIN: { label: 'SUPER ADMIN', badge: 'bg-violet-100 text-violet-800 ring-violet-200 dark:bg-violet-400/15 dark:text-white dark:ring-violet-300/80' },
  ADMIN: { label: 'ADMIN', badge: 'bg-rose-100 text-rose-800 ring-rose-200 dark:bg-rose-400/15 dark:text-white dark:ring-rose-300/80' },
  MANAGER: { label: 'MANAGER', badge: 'bg-orange-100 text-orange-800 ring-orange-200 dark:bg-orange-400/15 dark:text-white dark:ring-orange-300/80' },
  TEAM_LEAD: { label: 'TEAM LEAD', badge: 'bg-blue-100 text-blue-800 ring-blue-200 dark:bg-blue-400/15 dark:text-white dark:ring-blue-300/80' },
  EMPLOYEE: { label: 'EMPLOYEE', badge: 'bg-emerald-100 text-emerald-800 ring-emerald-200 dark:bg-emerald-400/15 dark:text-white dark:ring-emerald-300/80' },
  INTERN: { label: 'INTERN', badge: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-300/15 dark:text-white dark:ring-slate-300/80' },
};

/**
 * Archived is now a fact the server reports, from the audit trail.
 *
 * It used to be inferred from the email address -- `archived-<id>@apex.local`
 * -- which only worked because archival overwrote the person's name and email.
 * Archival no longer does that, so the old shape is kept only to recognise
 * accounts retired before the change.
 */
const isArchivedUser = (u: any): boolean =>
  Boolean(u.archivedAt) ||
  (!u.isActive &&
    typeof u.email === 'string' &&
    u.email.startsWith('archived-') &&
    u.email.endsWith('@apex.local'));

function formatUserValue(value?: string | null, fallback = 'Not assigned'): string {
  if (!value) return fallback;
  return value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function getInitials(name?: string | null): string {
  const initials = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();

  return initials || 'U';
}

function resolveManagerName(user: any, users: any[]): string {
  const reference = String(user?.reportingManager ?? '').trim();
  if (!reference) return 'Not assigned';

  const manager = users.find((candidate) =>
    String(candidate?.email ?? '').toLowerCase() === reference.toLowerCase()
    || String(candidate?.employeeId ?? '').toLowerCase() === reference.toLowerCase(),
  );

  return manager?.name ?? reference;
}

export default function UsersPage() {
  const { user: me, hasHydrated } = useAuthStore();
  const qc = useQueryClient();
  const router = useRouter();
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(me?.role?.name ?? '');
  // Archived users: admins and super admin (the people this screen loads its list for).
  const canSeeArchive = isAdmin;
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [pickedDeptFilter, setDeptFilter] = useState('');
  // The top-bar department locks the department filter.
  const topBarDepartment = useTopBarDepartment(isAdmin);
  const deptFilter = topBarDepartment?.id ?? pickedDeptFilter;
  const [roleFilter, setRoleFilter] = useState('');
  // Active people by default; inactive and archived ones stay one choice away.
  const [statusFilter, setStatusFilter] = useState('active');
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', roleId: '', departmentId: '', joiningDate: '', employeeId: '' });
  // Sales CRM section of Create User (optional; saved with the account).
  const [crmOpen, setCrmOpen] = useState(false);
  const [crmForm, setCrmForm] = useState<CrmFormValue>(EMPTY_CRM_FORM);
  // What the email already belongs to (Phase 2). An archived person is
  // rehired and a deactivated one reactivated -- the same account either way,
  // so their history stays with them. An active one is simply shown.
  const [emailOutcome, setEmailOutcome] = useState<
    | { kind: 'ARCHIVED' | 'DEACTIVATED'; user: { id: string; name: string; archivedAt: string | null } }
    | { kind: 'ACTIVE'; user: { id: string; name: string; scheduledActivationOn?: string | null } | null; message: string }
    | { kind: 'SYSTEM'; message: string }
    | null
  >(null);
  const rehireCandidate = emailOutcome?.kind === 'ARCHIVED' ? emailOutcome.user : null;
  const [reactivateTarget, setReactivateTarget] = useState<any | null>(null);
  const [editUser, setEditUser] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ name: '', roleId: '', departmentId: '', isActive: true, isHR: false });
  const [deactivateTarget, setDeactivateTarget] = useState<any | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  // Archive User / Rehire / Permanently Delete (UserLifecycleModals).
  const [archiveTarget, setArchiveTarget] = useState<any | null>(null);
  const [rehireTarget, setRehireTarget] = useState<any | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<any | null>(null);
  const [verifiedArchiveTarget, setVerifiedArchiveTarget] = useState<any | null>(null);

  const { data: usersResponse, isLoading } = useQuery({
    queryKey: ['users', search],
    // The API pages at most 100 people; load every page so nobody past the first page is hidden.
    queryFn: async () => {
      const params = { ...(search ? { search } : {}), limit: 100 };
      const first: any = await usersApi.getAll({ ...params, page: 1 });
      const pages = Number(first?.totalPages ?? 1);
      if (!Array.isArray(first?.users) || pages <= 1) return first;
      const rest: any[] = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => usersApi.getAll({ ...params, page: i + 2 })));
      return { ...first, users: [...first.users, ...rest.flatMap((r: any) => r?.users ?? [])], page: 1, limit: first.total };
    },
    enabled: hasHydrated && isAdmin,
  });
  const userList: any[] = usersResponse?.users ?? (Array.isArray(usersResponse) ? usersResponse : []);

  const archivedIds = userList.filter((u: any) => isArchivedUser(u)).map((u: any) => u.id).sort();
  const { data: lifecycleStatus } = useQuery({
    queryKey: ['user-lifecycle', 'archived-status', archivedIds.join(',')],
    queryFn: () => usersApi.archivedStatus(archivedIds) as Promise<any[]>,
    enabled: hasHydrated && isAdmin && archivedIds.length > 0,
  });
  const lifecycleById = new Map<string, any>((Array.isArray(lifecycleStatus) ? lifecycleStatus : []).map((x: any) => [x.userId, x]));
  const refreshAfterLifecycle = () => {
    void qc.invalidateQueries({ queryKey: ['users'] });
    void qc.invalidateQueries({ queryKey: ['user-lifecycle'] });
  };

  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => rolesApi.getAll() as Promise<any[]>, enabled: hasHydrated && isAdmin });
  // Every department: the create/edit forms may place a person anywhere. The
  // list filter remains locked to the top-bar department while one is set.
  const { data: departments } = useQuery({ queryKey: ['departments', 'all'], queryFn: () => departmentsApi.getAllCompany() as Promise<any[]>, enabled: hasHydrated && isAdmin });
  const newRoleName = (Array.isArray(roles) ? roles : []).find((r: any) => r.id === form.roleId)?.name ?? '';
  const newRoleIsAdmin = newRoleName === 'ADMIN' || newRoleName === 'SUPER_ADMIN';
  const crmInput = crmOpen && !newRoleIsAdmin ? crmFormToInput(crmForm) : null;
  const crmReady = !crmInput || !crmNeedsReason(crmForm) || crmForm.reason.trim().length >= 3;

  const updateCachedUserActiveStatus = (id: string, isActive: boolean) => {
    qc.setQueriesData({ queryKey: ['users'] }, (current: any) => {
      const updateUser = (user: any) => user.id === id ? { ...user, isActive } : user;
      if (Array.isArray(current)) return current.map(updateUser);
      if (Array.isArray(current?.users)) {
        return { ...current, users: current.users.map(updateUser) };
      }
      return current;
    });
  };

  const closeNew = () => {
    setShowNew(false);
    setEmailOutcome(null);
    setForm({ name: '', email: '', password: '', roleId: '', departmentId: '', joiningDate: '', employeeId: '' });
    setCrmOpen(false);
    setCrmForm(EMPTY_CRM_FORM);
  };

  // Structured errors open the remediation dialog over the form; the form and
  // its modal stay mounted with every value intact.
  const remediation = useRemediation();
  const remediationRunner = useMemo(createRemediationActionRunner, []);

  const createMutation = useMutation({
    mutationFn: (data: any) => usersApi.create(data),
    onSuccess: (u: any) => {
      toast.success(lifecycleSuccessText(u, 'created'), { duration: 6000 });
      if (u?.invitation) {
        if (u.invitation.deliveryStatus === 'SENT') toast.success('Welcome email sent with a single-use link to set their password.', { duration: 6000 });
        else toast.error('The account was created, but the welcome email could not be sent. Open the user and choose Resend invitation.', { duration: 9000 });
      }
      announceSetupWarnings(u);
      qc.invalidateQueries({ queryKey: ['users'] });
      closeNew();
    },
    onError: (err: any) => {
      if ((err?.code === 'EMAIL_BELONGS_TO_ARCHIVED_USER' || err?.code === 'EMAIL_BELONGS_TO_DEACTIVATED_USER') && err?.inactiveUser?.id) {
        setEmailOutcome({ kind: err.code === 'EMAIL_BELONGS_TO_ARCHIVED_USER' ? 'ARCHIVED' : 'DEACTIVATED', user: err.inactiveUser });
        return;
      }
      if (err?.code === 'EMAIL_BELONGS_TO_ACTIVE_USER') {
        setEmailOutcome({ kind: 'ACTIVE', user: err?.existingUser ?? null, message: err?.message || 'This email is already in use.' });
        return;
      }
      if (err?.code === 'EMAIL_RESERVED_FOR_SYSTEM_ACCOUNT') {
        setEmailOutcome({ kind: 'SYSTEM', message: err?.message || 'This email cannot be used.' });
        return;
      }
      if (remediation.openFrom(err)) return;
      toast.error(err?.message || 'Failed to create user');
    },
  });

  // Fixes the create form applies itself; every other value stays as typed.
  const createRunAction = useMemo(() => withFormFixes(remediationRunner, {
    CHOOSE_ANOTHER_ROLE: () => { setForm((f) => ({ ...f, roleId: '' })); void qc.invalidateQueries({ queryKey: ['roles'] }); setTimeout(() => document.getElementById('new-user-role')?.focus(), 60); },
    CHOOSE_ANOTHER_DEPARTMENT: () => { setForm((f) => ({ ...f, departmentId: '' })); void qc.invalidateQueries({ queryKey: ['departments'] }); setTimeout(() => document.getElementById('new-user-department')?.focus(), 60); },
    CONTINUE_WITHOUT_DEPARTMENT: () => {
      setForm((f) => ({ ...f, departmentId: '' }));
      createMutation.mutate({ name: form.name, email: form.email, roleId: form.roleId, joiningDate: form.joiningDate, departmentId: null, ...(crmInput ? { salesCrm: crmInput } : {}) });
    },
  }), [remediationRunner, qc, createMutation, form, crmInput]);

  const rehireMutation = useMutation({
    mutationFn: (vars: { id: string; data: any }) => usersApi.rehire(vars.id, vars.data),
    onSuccess: (u: any) => {
      toast.success(`${u.name} rehired. Their earlier history is kept.`);
      qc.invalidateQueries({ queryKey: ['users'] });
      closeNew();
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      toast.error(err?.message || 'Rehire failed');
    },
  });


  const deactivateMutation = useMutation({
    mutationFn: (id: string) => usersApi.deactivate(id),
    onSuccess: (_, id) => {
      toast.success('User deactivated');
      updateCachedUserActiveStatus(id, false);
      void qc.invalidateQueries({ queryKey: ['users'] });
      setDeactivateTarget(null);
    },
    onError: (err: any) => {
      toast.error(err?.message || 'Failed to deactivate user');
      setDeactivateTarget(null);
    },
  });

  // ADMIN + HR is the HR ADMIN and is allowed. Only SUPER_ADMIN is refused:
  // it administers the system rather than the workforce, so the flag would
  // grant it nothing while implying a role it does not hold. The server
  // refuses it independently.
  const editIsSuperAdminRole =
    (Array.isArray(roles) ? roles : []).find((r: any) => r.id === editForm.roleId)?.name ===
    'SUPER_ADMIN';

  const editMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => usersApi.update(id, data),
    onSuccess: () => {
      toast.success('User updated!');
      qc.invalidateQueries({ queryKey: ['users'] });
      setEditUser(null);
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      toast.error(err?.message || 'Failed to update user');
    },
  });

  // Client-side filtering
  const filteredUsers = userList.filter((u: any) => {
    const archived = isArchivedUser(u);
    const matchSearch = !search || u.name?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase());
    // The top-bar department is applied by the server, which also keeps the
    // managers who head it and the signed-in admin in the list.
    const matchDept = Boolean(topBarDepartment) || !deptFilter || u.departmentId === deptFilter;
    const matchRole = !roleFilter || (u.role?.name ?? u.role) === roleFilter;
    let matchStatus: boolean;
    // Former people in one place: archived accounts and inactive ones, whose
    // profiles keep their asset records (current and past).
    if (statusFilter === 'archived') { matchStatus = archived || u.isActive === false; }
    else if (statusFilter === 'all') { matchStatus = true; }
    else if (statusFilter === 'active') { matchStatus = u.isActive !== false && !archived; }
    else if (statusFilter === 'inactive') { matchStatus = u.isActive === false && !archived; }
    else { matchStatus = !archived; }
    return matchSearch && matchDept && matchRole && matchStatus;
  });
  const archivedCount = userList.filter(isArchivedUser).length;
  const archivedAndInactive = userList.filter((u: any) => !u.isSystemAccount && (isArchivedUser(u) || u.isActive === false)).length;

  if (!hasHydrated) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2" style={{ borderColor: 'var(--accent)' }} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto apex-card p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--accent-subtle)' }}>
          <ShieldAlert size={24} style={{ color: 'var(--accent)' }} />
        </div>
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>Users & Roles is admin-only</h1>
          <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
            Use Team, Profile, or Settings for your own role-specific people and account information.
          </p>
        </div>
        <Link href="/dashboard" className="apex-btn apex-btn-primary inline-flex justify-center">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="apex-page-title" style={{ color: 'var(--text-primary)' }}>Users</h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {filteredUsers.length} of {userList.length} team members
            {archivedCount > 0 && statusFilter !== 'archived' && statusFilter !== 'all' && (
              <span className="ml-1.5 text-xs" style={{ color: 'var(--text-tertiary)' }}>
                ({archivedCount} archived)
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSeeArchive && (
            <button type="button" onClick={() => setShowArchived((v) => !v)} aria-pressed={showArchived} className={`apex-btn ${showArchived ? 'apex-btn-primary' : 'apex-btn-secondary'} inline-flex items-center gap-2 rounded-control`}>
              <Archive size={14} /> Archived users ({archivedAndInactive})
            </button>
          )}
          {isAdmin && (
            <button onClick={() => setShowNew(true)} className="apex-btn-new-ticket">
              <Plus size={16} />Add User
            </button>
          )}
        </div>
      </div>

      {showArchived ? <ArchivedUsersPanel users={userList} isArchived={isArchivedUser} onBack={() => setShowArchived(false)} /> : <>
      {/* Search */}
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-tertiary)' }} />
        <input
          type="text"
          placeholder="Search by name or email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="apex-input apex-search-input rounded-xl"
        />
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <select
          aria-label="Department"
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          disabled={Boolean(topBarDepartment)}
          title={topBarDepartment ? lockedByTopBarHint(topBarDepartment.name) : undefined}
          className="apex-select"
        >
          <option value="">All Departments</option>
          {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="apex-select">
          <option value="">All Roles</option>
          {['INTERN','EMPLOYEE','TEAM_LEAD','MANAGER','ADMIN','SUPER_ADMIN'].map(r => <option key={r} value={r}>{r}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="apex-select">
          <option value="">Active &amp; Inactive</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
          <option value="archived">Archived &amp; inactive</option>
          <option value="all">All users</option>
        </select>
        {(pickedDeptFilter || roleFilter || statusFilter !== 'active') && (
          <button
            onClick={() => { setDeptFilter(''); setRoleFilter(''); setStatusFilter('active'); }}
            className="text-xs font-medium"
            style={{ color: 'var(--color-danger)' }}
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Users Grid */}
      {isLoading ? (
        <div className="flex items-center justify-center h-40">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2" style={{ borderColor: 'var(--accent)' }} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredUsers.map((u: any) => {
            const roleName = u.role?.name ?? u.role ?? 'EMPLOYEE';
            const role = rolePresentation[roleName] ?? {
              label: formatUserValue(roleName, 'EMPLOYEE').toUpperCase(),
              badge: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-300/15 dark:text-white dark:ring-slate-300/80',
            };
            const archived = isArchivedUser(u);
            const isActive = u.isActive !== false;
            const scheduled = !isActive && u.employmentState === 'SCHEDULED_TO_JOIN';
            const canManageUser = isAdmin
              && u.id !== me?.id
              && !archived
              && (me?.role?.name === 'SUPER_ADMIN' || roleName !== 'SUPER_ADMIN');
            // Archiving is the next lifecycle step after deactivation. Active
            // accounts must be deactivated before the destructive archive flow
            // is offered in the directory.
            const canArchiveUser = canManageUser && !isActive;
            const canManageArchived = isAdmin
              && u.id !== me?.id
              && archived
              && (me?.role?.name === 'SUPER_ADMIN' || roleName !== 'SUPER_ADMIN');
            const lifecycle = lifecycleById.get(u.id);
            const lifecycleBusy = !!lifecycle?.operationInProgress;
            const deleteDisabledReason = lifecycleBusy
              ? 'Another archive, rehire or deletion is running'
              : !lifecycle?.verificationAvailable
                ? 'Backup verification unavailable'
                : null;
            const reportsTo = resolveManagerName(u, userList);

            return (
              <article
                key={u.id}
                className={cn(
                  'apex-section-border group relative flex h-[288px] min-w-0 flex-col overflow-hidden rounded-[26px] border p-4 transition-all duration-300',
                  'hover:-translate-y-0.5 hover:shadow-[0_22px_55px_rgba(37,99,235,0.16)]',
                  !isActive && 'saturate-[0.75]',
                )}
                style={{
                  background: 'linear-gradient(135deg, var(--surface-card) 0%, var(--bg-secondary) 58%, var(--accent-subtle) 145%)',
                  boxShadow: '0 12px 34px rgba(37, 99, 235, 0.10)',
                }}
              >
                <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-400/10 blur-3xl" />

                <div className="relative flex min-h-[124px] items-start gap-3">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="relative flex-shrink-0">
                      <div className="flex h-[90px] w-[90px] items-center justify-center rounded-full border border-blue-200 bg-blue-50/80 p-1 shadow-[0_8px_24px_rgba(37,99,235,0.16)] dark:border-slate-200/80 dark:bg-slate-700/70">
                        {u.photoUrl ? (
                          <img
                            src={u.photoUrl}
                            alt={`${u.name} profile photo`}
                            loading="lazy"
                            decoding="async"
                            className="h-20 w-20 rounded-full object-cover"
                          />
                        ) : (
                          <span
                            className="apex-user-initials text-2xl font-bold tracking-wide"
                            aria-label={`${u.name} initials`}
                          >
                            {getInitials(u.name)}
                          </span>
                        )}
                      </div>
                      <span
                        className="absolute bottom-2 right-0 h-5 w-5 rounded-full border-[3px] border-white shadow-sm dark:border-slate-900"
                        style={{ backgroundColor: isActive ? 'var(--color-success)' : 'var(--color-danger)' }}
                        title={isActive ? 'Active' : scheduled ? 'Scheduled to join' : 'Inactive'}
                        aria-label={isActive ? 'Active user' : scheduled ? 'Scheduled to join' : 'Inactive user'}
                      />
                    </div>

                    <div className="min-w-0 flex-1 pt-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-lg font-bold tracking-tight" style={{ color: 'var(--text-primary)' }} title={u.name}>
                          {u.name}
                        </h3>
                      </div>
                      <p className="mt-1 truncate text-xs font-semibold tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                        {u.employeeId || 'Employee ID pending'}
                      </p>

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <span className={cn('apex-user-role-badge inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset', role.badge)}>
                          <UsersRound size={16} aria-hidden="true" />
                          {role.label}
                        </span>
                        {archived && (
                          <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-200">
                            ARCHIVED
                          </span>
                        )}
                        {scheduled && (
                          <span data-testid="scheduled-chip" className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 ring-1 ring-inset ring-blue-200">
                            Joins {String(u.scheduledActivationOn ?? u.joiningDate ?? '').slice(0, 10)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManageUser && (
                    <div className="relative z-10 flex h-[124px] flex-shrink-0 flex-col gap-2 border-l pl-3" style={{ borderColor: 'var(--accent-border)' }}>
                      {isActive ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditUser(u);
                              setEditForm({ name: u.name, roleId: u.role?.id ?? '', departmentId: u.departmentId ?? '', isActive, isHR: !!u.isHR });
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2"
                            style={{ background: 'linear-gradient(145deg, #fbbf24, #f59e0b)' }}
                            title="Edit user"
                            aria-label={`Edit ${u.name}`}
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setDownloadingId(u.id);
                              const toastId = `backup-${u.id}`;
                              toast.loading('Downloading backup...', { id: toastId });
                              try {
                                await usersApi.downloadBackup(u.id, u.name);
                                toast.success('Backup downloaded', { id: toastId });
                              } catch {
                                toast.error('Backup download failed', { id: toastId });
                              } finally {
                                setDownloadingId(null);
                              }
                            }}
                            disabled={downloadingId === u.id}
                            className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2"
                            style={{ background: 'linear-gradient(145deg, #4ade80, #16a34a)' }}
                            title="Download user backup (.xlsx)"
                            aria-label={`Download ${u.name} backup`}
                          >
                            {downloadingId === u.id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeactivateTarget(u)}
                            disabled={deactivateMutation.isPending}
                            className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2"
                            style={{ background: 'linear-gradient(145deg, #fb7185, #ef4444)' }}
                            title="Deactivate user"
                            aria-label={`Deactivate ${u.name}`}
                          >
                            <UserX size={16} />
                          </button>
                        </>
                      ) : (
                        <>
                          {!scheduled && <button
                            type="button"
                            onClick={() => setReactivateTarget(u)}
                            className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2"
                            style={{ background: 'linear-gradient(145deg, #4ade80, #16a34a)' }}
                            title="Reactivate user"
                            aria-label={`Reactivate ${u.name}`}
                          >
                            <UserCheck size={16} />
                          </button>}
                          {canArchiveUser && (
                            <button
                              type="button"
                              onClick={() => setArchiveTarget(u)}
                              className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-600 text-white shadow-md transition hover:-translate-y-0.5 hover:bg-amber-700 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2"
                              title="Archive user"
                              aria-label={`Archive ${u.name}`}
                            >
                              <Archive size={16} />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {canManageArchived && (
                    <div className="relative z-10 flex h-[124px] flex-shrink-0 flex-col gap-2 border-l pl-3" style={{ borderColor: 'var(--accent-border)' }}>
                      <button
                        type="button"
                        onClick={() => setRehireTarget(u)}
                        disabled={lifecycleBusy}
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2"
                        style={{ background: 'linear-gradient(145deg, #4ade80, #16a34a)' }}
                        title={lifecycleBusy ? 'Another archive, rehire or deletion is running' : 'Rehire user'}
                        aria-label={`Rehire ${u.name}`}
                      >
                        <UserPlus size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setVerifiedArchiveTarget(u)}
                        disabled={lifecycleBusy}
                        className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md transition hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-lg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
                        title={lifecycleBusy ? 'Another archive, rehire or deletion is running' : lifecycle?.verificationAvailable ? 'Verify or rebuild archive' : 'Prepare verified archive'}
                        aria-label={lifecycle?.verificationAvailable ? `Verify or rebuild ${u.name} archive` : `Prepare ${u.name} verified archive`}
                      >
                        <ShieldCheck size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPermanentDeleteTarget(u)}
                        disabled={!!deleteDisabledReason}
                        className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-600 text-white shadow-md transition hover:-translate-y-0.5 hover:bg-red-700 hover:shadow-lg disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2"
                        title={deleteDisabledReason ?? 'Permanently delete user'}
                        aria-label={deleteDisabledReason ? `Permanently delete ${u.name} (${deleteDisabledReason})` : `Permanently delete ${u.name}`}
                      >
                        <Trash2 size={16} />
                      </button>
                      {!lifecycle?.verificationAvailable && (
                        <span className="sr-only">Backup verification unavailable</span>
                      )}
                    </div>
                  )}
                </div>

                {archived && canManageArchived && lifecycle ? (
                  <>
                    {/* Cheap status only: the Delete modal runs the full, fresh preflight.
                        One full-width line in the divider's space, so the card keeps its height. */}
                    <div className="relative my-1.5 h-px flex-shrink-0" style={{ backgroundColor: 'var(--accent-border)' }} />
                    {(() => {
                      const parts: Array<{ text: string; tone: string }> = [
                        ...(lifecycle.operationInProgress ? [{ text: 'Operation running', tone: 'text-blue-700 dark:text-blue-300' }] : []),
                        ...(lifecycle.holdStatus === 'REQUESTED' ? [{ text: 'Legal hold awaiting review', tone: 'text-red-700 dark:text-red-300' }] : []),
                        ...(lifecycle.holdStatus === 'ACTIVE' || lifecycle.holdStatus === 'LEGACY_ACTIVE' ? [{ text: 'Legal hold active', tone: 'text-red-700 dark:text-red-300' }] : []),
                        lifecycle.verificationAvailable
                          ? { text: `Verified archive v${lifecycle.snapshotVersion ?? '?'}`, tone: 'text-emerald-700 dark:text-emerald-300' }
                          : { text: 'No verified archive: prepare one', tone: 'text-slate-600 dark:text-slate-300' },
                        ...(lifecycle.deletionKeysConfigured === false ? [{ text: 'Deletion keys not configured', tone: 'text-amber-800 dark:text-amber-300' }] : []),
                      ];
                      const all = parts.map((p) => p.text).join(' · ');
                      return (
                        <p className="relative mb-1.5 h-[15px] flex-shrink-0 truncate text-[11px] font-semibold leading-[15px]" data-testid="archive-readiness" title={all} aria-label={`Archive status: ${all}`}>
                          {parts.map((p, i) => (
                            <span key={p.text}>
                              {i > 0 && <span aria-hidden="true" style={{ color: 'var(--text-tertiary)' }}> · </span>}
                              <span className={p.tone}>{p.text}</span>
                            </span>
                          ))}
                        </p>
                      );
                    })()}
                  </>
                ) : (
                  <div className="relative my-2.5 h-px flex-shrink-0" style={{ backgroundColor: 'var(--accent-border)' }} />
                )}

                <div className="relative grid h-14 flex-shrink-0 grid-cols-3 gap-2">
                  {[
                    { label: 'Department', value: u.department?.name ?? 'Not assigned', Icon: Building2 },
                    { label: 'Reports To', value: reportsTo, Icon: Network },
                    { label: 'Employment', value: formatUserValue(u.employmentType, 'Not specified'), Icon: BriefcaseBusiness },
                  ].map(({ label, value, Icon }) => (
                    <div
                      key={label}
                      className="apex-section-border-subtle flex min-w-0 items-center gap-1 rounded-xl border px-1.5 py-1.5 shadow-sm"
                      style={{ backgroundColor: 'var(--surface-card)' }}
                    >
                      <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/80 dark:text-blue-300">
                        <Icon size={13} aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[8px] font-bold uppercase leading-none tracking-[0.03em]" style={{ color: 'var(--text-tertiary)' }} title={label}>
                          {label}
                        </span>
                        <span className="mt-1 line-clamp-2 text-[11px] font-bold leading-[1.1]" style={{ color: 'var(--text-primary)' }} title={value}>
                          {value}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => router.push(`/users/${u.id}/profile`)}
                  className="relative mt-2.5 flex w-full flex-shrink-0 items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-white shadow-[0_10px_24px_rgba(30,64,175,0.24)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(30,64,175,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                  style={{ background: 'linear-gradient(135deg, #2563eb, #1e3a8a)' }}
                >
                  <ExternalLink size={17} />
                  View Profile
                </button>
              </article>
            );
          })}
          {filteredUsers.length === 0 && !isLoading && (
            <div className="col-span-3 apex-empty">
              <p className="apex-empty-title">No users match the current filters</p>
              <p className="apex-empty-desc">Try adjusting your search or filters.</p>
            </div>
          )}
        </div>
      )}
      </>}

      {/* Edit User Modal */}
      {editUser && (
        <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="apex-modal w-full max-w-md p-6 modal-enter max-h-[calc(100vh-2rem)] overflow-y-auto">
            <h3 className="font-bold text-lg mb-5" style={{ color: 'var(--text-primary)' }}>Edit User</h3>
            <div className="space-y-3">
              <div>
                <label className="apex-label">Full Name</label>
                <input type="text" value={editForm.name} onChange={(e) => setEditForm(f => ({ ...f, name: e.target.value }))} className="apex-input" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="apex-label">Role</label>
                  <select value={editForm.roleId} onChange={(e) => setEditForm(f => ({ ...f, roleId: e.target.value }))} className="apex-select w-full">
                    <option value="">Select role</option>
                    {Array.isArray(roles) && roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="apex-label">Department</label>
                  <select value={editForm.departmentId} onChange={(e) => setEditForm(f => ({ ...f, departmentId: e.target.value }))} className="apex-select w-full">
                    <option value="">None</option>
                    {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              </div>
              {/*
                HR authority is a FLAG, not a role. There is no HR entry in the
                canonical ladder, and isHrOrAdmin() reads this field -- so this
                is the only thing that grants the HR permission set. Without a
                control here, appointing an HR user meant writing to the
                database by hand.

                Kept separate from Role because the two answer different
                questions: the role decides seniority, and therefore whose leave
                this person may approve; the flag decides HR reach.
              */}
              {/* ADMIN + HR is the HR ADMIN and is offered normally. Only
                  SUPER_ADMIN is blocked here, and the server refuses it too --
                  this is the explanation, not the enforcement. */}
              <label
                className="flex items-start gap-2.5 rounded-lg border p-3"
                style={{
                  borderColor: 'var(--border-secondary)',
                  cursor: editIsSuperAdminRole ? 'not-allowed' : 'pointer',
                  opacity: editIsSuperAdminRole ? 0.55 : 1,
                }}
              >
                <input
                  type="checkbox"
                  checked={editForm.isHR && !editIsSuperAdminRole}
                  disabled={editIsSuperAdminRole}
                  onChange={(e) => setEditForm(f => ({ ...f, isHR: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    HR authority
                  </span>
                  <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                    {editIsSuperAdminRole
                      ? 'Not available for Super Admin — that role administers the system, not the workforce.'
                      : 'Company-wide access to attendance, exceptions, corrections, payroll and the month close. Combine with ADMIN for an HR administrator.'}
                  </span>
                </span>
              </label>
            </div>
            <div className="mt-4 rounded-lg p-3" style={{ border: '1px solid var(--border-secondary)' }}>
              <SalesCrmAccessPanel userId={editUser.id} compact />
              <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>Sales CRM access saves on its own. History, invitation and requests are on the user&apos;s page.</p>
            </div>
            <div className="flex gap-3 mt-5">
              <button
                onClick={() => editForm.name && editMutation.mutate({ id: editUser.id, data: { name: editForm.name, roleId: editForm.roleId || null, departmentId: editForm.departmentId || null, isHR: editIsSuperAdminRole ? false : editForm.isHR } })}
                disabled={editMutation.isPending || !editForm.name}
                className="apex-btn apex-btn-primary flex-1 justify-center py-2.5 disabled:opacity-50"
              >
                {editMutation.isPending ? 'Saving...' : 'Save Changes'}
              </button>
              <button onClick={() => setEditUser(null)} className="apex-btn apex-btn-secondary flex-1 justify-center py-2.5">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Deactivate Confirmation Modal */}
      {deactivateTarget && (
        <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="apex-modal w-full max-w-md p-6 modal-enter max-h-[calc(100vh-2rem)] overflow-y-auto">
            <h3 className="font-bold text-lg mb-3" style={{ color: 'var(--text-primary)' }}>Deactivate user?</h3>
            <p className="text-sm mb-1" style={{ color: 'var(--text-secondary)' }}>
              <strong>{deactivateTarget.name}</strong> will lose login access and be hidden from active workflows.
            </p>
            <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)' }}>
              Historical tickets, comments, work sessions, leave records, and audit logs will be preserved.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => deactivateMutation.mutate(deactivateTarget.id)}
                disabled={deactivateMutation.isPending}
                className="apex-btn flex-1 justify-center py-2.5 font-medium disabled:opacity-50 text-white"
                style={{ backgroundColor: 'var(--color-danger)' }}
              >
                {deactivateMutation.isPending ? 'Deactivating...' : 'Deactivate'}
              </button>
              <button
                onClick={() => setDeactivateTarget(null)}
                className="apex-btn apex-btn-secondary flex-1 justify-center py-2.5"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {archiveTarget && (
        <ArchiveUserModal
          user={archiveTarget}
          onClose={() => setArchiveTarget(null)}
          onArchived={() => { setArchiveTarget(null); refreshAfterLifecycle(); }}
        />
      )}
      {rehireTarget && (
        <RehireUserModal
          user={rehireTarget}
          roles={Array.isArray(roles) ? roles : []}
          departments={Array.isArray(departments) ? departments : []}
          onClose={() => setRehireTarget(null)}
          onRehired={() => { setRehireTarget(null); refreshAfterLifecycle(); }}
        />
      )}
      {permanentDeleteTarget && (
        <PermanentDeleteModal
          user={permanentDeleteTarget}
          onClose={() => setPermanentDeleteTarget(null)}
          onDeleted={() => { setPermanentDeleteTarget(null); refreshAfterLifecycle(); }}
        />
      )}
      {verifiedArchiveTarget && (
        <VerifiedArchiveModal
          user={verifiedArchiveTarget}
          onClose={() => setVerifiedArchiveTarget(null)}
          onPrepared={() => { setVerifiedArchiveTarget(null); refreshAfterLifecycle(); }}
        />
      )}

      {/* New User Modal */}
      {showNew && (
        <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="apex-modal w-full max-w-md p-6 modal-enter max-h-[calc(100vh-2rem)] overflow-y-auto">
            <h3 className="font-bold text-lg mb-5" style={{ color: 'var(--text-primary)' }}>Add New User</h3>
            <div className="space-y-3">
              <div>
                <label className="apex-label">Full Name *</label>
                <input type="text" value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} className="apex-input" placeholder="Rajesh Kumar" />
              </div>
              <div>
                <label className="apex-label" htmlFor="new-user-email">Email *</label>
                <input id="new-user-email" type="email" value={form.email} onChange={(e) => { setEmailOutcome(null); setForm(f => ({ ...f, email: e.target.value })); }} className="apex-input" placeholder="rajesh@technoedge.com" />
              </div>
              {rehireCandidate ? (
                <div>
                  <label className="apex-label" htmlFor="new-user-password">Password for rehire *</label>
                  <input id="new-user-password" type="password" minLength={8} maxLength={128} value={form.password} onChange={(e) => setForm(f => ({ ...f, password: e.target.value }))} className="apex-input" placeholder="8–128 characters" />
                </div>
              ) : (
                <p className="text-xs rounded-lg p-2.5" style={{ border: '1px solid var(--border-secondary)', color: 'var(--text-secondary)' }}>
                  No password is set here. The person gets one welcome email with a single-use link to choose their own password.
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="apex-label" htmlFor="new-user-role">Role *</label>
                  <select id="new-user-role" value={form.roleId} onChange={(e) => setForm(f => ({ ...f, roleId: e.target.value }))} className="apex-select w-full">
                    <option value="">Select role</option>
                    {Array.isArray(roles) && roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="apex-label" htmlFor="new-user-department">Department</label>
                  <select id="new-user-department" value={form.departmentId} onChange={(e) => setForm(f => ({ ...f, departmentId: e.target.value }))} className="apex-select w-full">
                    <option value="">No department (assign later)</option>
                    {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="apex-label">Joining Date *</label>
                <input
                  type="date"
                  min="2020-12-01"
                  value={form.joiningDate}
                  onChange={(e) => setForm((f) => ({ ...f, joiningDate: e.target.value }))}
                  className="apex-input"
                />
              </div>
              <div>
                <label className="apex-label">Employee ID</label>
                <input
                  value={form.employeeId}
                  onChange={(e) => setForm((f) => ({ ...f, employeeId: e.target.value.toUpperCase() }))}
                  maxLength={7}
                  placeholder="OWN0069"
                  className="apex-input font-mono uppercase"
                />
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>The company ID, OWN + 4 digits. Leave empty and Apex gives a temporary TE number you can change later.</p>
              </div>
            </div>
            {!rehireCandidate && (
              <div className="mt-4 rounded-lg p-3 space-y-3" style={{ border: '1px solid var(--border-secondary)' }}>
                <label className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  <input type="checkbox" checked={crmOpen} onChange={(e) => setCrmOpen(e.target.checked)} />
                  Sales CRM access
                </label>
                {crmOpen && newRoleIsAdmin && (
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Admins and Super Admins always have full Sales CRM access through their role.</p>
                )}
                {crmOpen && !newRoleIsAdmin && (
                  <CrmAccessEditor idPrefix="new-user" value={crmForm} onChange={setCrmForm} isAdmin />
                )}
                <NewUserCrmPreview roleId={form.roleId} departmentId={form.departmentId || null} value={crmOpen && !newRoleIsAdmin ? crmForm : EMPTY_CRM_FORM} />
              </div>
            )}
            {rehireCandidate && (
              <div className="mt-4 rounded-lg p-3 text-sm" style={{ border: '1px solid var(--border-secondary)', color: 'var(--text-primary)' }}>
                <p className="font-semibold mb-1">This email belongs to {rehireCandidate.name}, who is no longer active.</p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  {rehireCandidate.archivedAt ? `Archived on ${rehireCandidate.archivedAt.slice(0, 10)}. ` : ''}
                  Rehire brings back the same account with the password, role, department and joining date above. Keep the original joining date to restore them as they were, or use the return date for a new period of employment. Their earlier history stays with them.
                </p>
                <div className="flex gap-3 mt-3">
                  <button
                    onClick={() => rehireMutation.mutate({ id: rehireCandidate.id, data: { name: form.name, password: form.password, roleId: form.roleId, departmentId: form.departmentId || null, joiningDate: form.joiningDate } })}
                    disabled={rehireMutation.isPending || form.password.length < 8 || form.password.length > 128}
                    className="apex-btn apex-btn-primary flex-1 justify-center py-2 disabled:opacity-50"
                  >
                    {rehireMutation.isPending ? 'Rehiring...' : `Rehire ${rehireCandidate.name}`}
                  </button>
                  <button onClick={() => setEmailOutcome(null)} className="apex-btn apex-btn-secondary flex-1 justify-center py-2">Not now</button>
                </div>
              </div>
            )}
            {emailOutcome?.kind === 'DEACTIVATED' && (
              <div className="mt-4 rounded-lg p-3 text-sm" data-testid="email-outcome-deactivated" role="status" style={{ border: '1px solid var(--border-secondary)', color: 'var(--text-primary)' }}>
                <p className="font-semibold mb-1">This email belongs to {emailOutcome.user.name}, whose account is deactivated.</p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Reactivate brings back the same account and employment, with their joining date, employee ID and history. A second account is never created for one person.
                </p>
                <div className="flex gap-3 mt-3">
                  <button
                    onClick={() => setReactivateTarget(userList.find((x: any) => x.id === emailOutcome.user.id) ?? { ...emailOutcome.user, roleId: form.roleId, departmentId: form.departmentId })}
                    className="apex-btn apex-btn-primary flex-1 justify-center py-2"
                  >
                    {`Reactivate ${emailOutcome.user.name}`}
                  </button>
                  <button onClick={() => setEmailOutcome(null)} className="apex-btn apex-btn-secondary flex-1 justify-center py-2">Not now</button>
                </div>
              </div>
            )}
            {(emailOutcome?.kind === 'ACTIVE' || emailOutcome?.kind === 'SYSTEM') && (
              <div className="mt-4 rounded-lg p-3 text-sm" data-testid="email-outcome-active" role="status" style={{ border: '1px solid var(--border-secondary)', color: 'var(--text-primary)' }}>
                <p className="font-semibold mb-1">{emailOutcome.message}</p>
                {emailOutcome.kind === 'ACTIVE' && emailOutcome.user?.scheduledActivationOn && (
                  <p style={{ color: 'var(--text-secondary)' }}>They are scheduled to join on {emailOutcome.user.scheduledActivationOn}.</p>
                )}
                <div className="flex gap-3 mt-3">
                  {emailOutcome.kind === 'ACTIVE' && emailOutcome.user?.id && (
                    <button onClick={() => { const id = emailOutcome.user!.id; closeNew(); router.push(`/users/${encodeURIComponent(id)}`); }} className="apex-btn apex-btn-primary flex-1 justify-center py-2">
                      {`View ${emailOutcome.user.name}`}
                    </button>
                  )}
                  <button onClick={() => { setEmailOutcome(null); setTimeout(() => document.getElementById('new-user-email')?.focus(), 30); }} className="apex-btn apex-btn-secondary flex-1 justify-center py-2">Use a different email</button>
                </div>
              </div>
            )}
            <div className="flex gap-3 mt-5">
              <button
                onClick={() => form.name && form.email && form.roleId && form.joiningDate && crmReady && createMutation.mutate({ name: form.name, email: form.email, roleId: form.roleId, joiningDate: form.joiningDate, departmentId: form.departmentId || null, ...(crmInput ? { salesCrm: crmInput } : {}) })}
                disabled={createMutation.isPending || !form.name || !form.email || !form.roleId || !form.joiningDate || !crmReady || !!rehireCandidate}
                className="apex-btn apex-btn-primary flex-1 justify-center py-2.5 disabled:opacity-50"
              >
                {createMutation.isPending ? 'Creating...' : 'Create User'}
              </button>
              <button onClick={closeNew} className="apex-btn apex-btn-secondary flex-1 justify-center py-2.5">Cancel</button>
            </div>
          </div>
        </div>
      )}
      {reactivateTarget && (
        <ReactivateUserModal
          user={reactivateTarget}
          roles={Array.isArray(roles) ? roles : []}
          departments={Array.isArray(departments) ? departments : []}
          onClose={() => setReactivateTarget(null)}
          onReactivated={(u: any) => {
            setReactivateTarget(null);
            updateCachedUserActiveStatus(u.id, !!u.isActive);
            void qc.invalidateQueries({ queryKey: ['users'] });
            if (emailOutcome?.kind === 'DEACTIVATED') closeNew();
          }}
        />
      )}
      <RemediationDialog {...remediation.dialogProps} runAction={createRunAction} />
    </div>
  );
}
