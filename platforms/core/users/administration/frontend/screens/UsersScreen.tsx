'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { rolesApi } from '@apex/core-organization-roles/api';
import { saveBlob, usersApi, zipFiles } from '@apex/core-users/api';
import { departmentsApi, lockedByTopBarHint, useTopBarDepartment } from '@apex/core-organization-departments/api';
import { useAuthStore } from '@apex/core-identity';
import { BackButton, IconAction, Pill, PeoplePopup, RoleBadge, SearchableSelect, Select, TicketsHero, peopleBtn, roleWords, type HeroTone } from '@apex/shared-ui';
import {
  Archive,
  ArrowRightLeft,
  Check,
  ChevronDown,
  ClipboardCheck,
  Download,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { ArchivedUsersPanel, ArchiveReadiness, Pager, UserAvatar, ViewSwitch, openOnClick, td, th, usePaged, type ActionVariant, type UsersView } from './ArchivedUsersPanel';
import { ArchiveUserModal, PermanentDeleteModal, ReactivateUserModal, RehireUserModal, VerifiedArchiveModal, announceSetupWarnings, lifecycleSuccessText } from './UserLifecycleModals';
import { RemediationDialog, useRemediation, withFormFixes } from '@apex/shared-remediation';
import { createRemediationActionRunner } from '@apex/shared-remediation/api';
import { CrmAccessEditor, EMPTY_CRM_FORM, NewUserCrmPreview, crmFormToInput, crmNeedsReason, type CrmFormValue } from './SalesCrmAccessPanel';

// Transfers & exit is hidden for now (owner, 7 Dec 2026); flip to show Transfer review again.
const SHOW_TRANSFER_REVIEW = false;

/** More › "Pick users to…" (canvas page 31). Transfer follows the Transfers & exit switch above. */
type PickAction = 'download' | 'transfer' | 'deactivate' | 'reactivate' | 'archive';
const PICK: Record<PickAction, { title: string; verb: string; Icon: typeof Download; danger?: boolean }> = {
  download: { title: 'Download backups', verb: 'Download', Icon: Download },
  transfer: { title: 'Transfer a user', verb: 'Transfer', Icon: ArrowRightLeft },
  deactivate: { title: 'Deactivate users', verb: 'Deactivate', Icon: UserX, danger: true },
  reactivate: { title: 'Reactivate users', verb: 'Reactivate', Icon: UserCheck },
  archive: { title: 'Archive users', verb: 'Archive', Icon: Archive },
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

function resolveManagerName(user: any, users: any[]): string {
  const reference = String(user?.reportingManager ?? '').trim();
  if (!reference) return 'Not assigned';

  const manager = users.find((candidate) =>
    String(candidate?.email ?? '').toLowerCase() === reference.toLowerCase()
    || String(candidate?.employeeId ?? '').toLowerCase() === reference.toLowerCase(),
  );

  return manager?.name ?? reference;
}

/** Hero tiles (board 1): the same colours as the status pills. A tile click sets the Status filter. */
const USER_TONES: Record<string, HeroTone> = {
  ALL: { label: 'All users', text: 'var(--apex-ink, #0A1B42)', fill: '#FFFFFF', border: 'var(--apex-line, #E3E7EE)', dot: 'var(--apex-ink, #0A1B42)', hint: 'Everyone here, archived included.' },
  ACTIVE: { label: 'Active', text: '#2E7D4F', fill: '#E9F7EF', border: '#CDEBD8', dot: '#2E7D4F', hint: 'Can sign in and work.' },
  JOINING: { label: 'Joining soon', text: '#18468B', fill: '#F0F7FF', border: '#C9D6EA', dot: '#18468B', hint: 'Added; sign-in opens on their joining date.' },
  INACTIVE: { label: 'Inactive', text: 'var(--text-secondary, #646C7C)', fill: '#F2F4F7', border: 'var(--apex-line, #E3E7EE)', dot: '#9AAAC0', hint: 'Deactivated or not joined yet; not archived.' },
  ARCHIVED: { label: 'Archived', text: '#977428', fill: '#FFFCEB', border: '#F3E6B3', dot: '#977428', hint: 'Left the company. Records and assets stay.' },
};

const VIEW_KEY = 'apex.users.view';
const ROLE_CODES = ['INTERN', 'EMPLOYEE', 'TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'];
const heroBtn = 'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--apex-line,#E3E7EE)] bg-[#FFFFFF] px-4 text-[14px] font-semibold text-[var(--apex-ink,#0A1B42)] transition-colors hover:bg-[var(--apex-wash,#F0F7FF)]';
const menuItem = 'flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50';
const filterSelect = 'apex-input !w-auto h-10 rounded-[12px] px-3 py-2 text-sm';
const infoBox = 'rounded-[12px] border border-[var(--accent-border)] bg-[var(--accent-subtle)] p-3 text-[13px] leading-[19px] text-[var(--text-primary)]';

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
  // Active people by default; inactive ones stay one choice away and archived ones have their own view.
  const [statusFilter, setStatusFilter] = useState('active');
  // List or cards (board 2): remembered per browser, List by default.
  const [view, setViewState] = useState<UsersView>('list');
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === 'list' || saved === 'cards') setViewState(saved);
    } catch { /* storage unavailable: keep List */ }
  }, []);
  const setView = (v: UsersView) => {
    setViewState(v);
    try { window.localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ }
  };
  const moreRef = useRef<HTMLDetailsElement>(null);
  const closeMore = () => moreRef.current?.removeAttribute('open');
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
  // Pick mode (canvas page 31): an action chosen in More, then cards or rows are ticked like photos.
  const [pickAction, setPickAction] = useState<PickAction | null>(null);
  const [pickedIds, setPickedIds] = useState<Set<string>>(() => new Set());
  const [deactivateTargets, setDeactivateTargets] = useState<any[] | null>(null);
  const [downloading, setDownloading] = useState(false);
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
    // One request per person, in turn; the ones that fail are reported by name.
    mutationFn: async (targets: any[]) => {
      const failed: string[] = [];
      for (const t of targets) {
        try { await usersApi.deactivate(t.id); updateCachedUserActiveStatus(t.id, false); }
        catch { failed.push(t.name); }
      }
      return { done: targets.length - failed.length, failed };
    },
    onSuccess: ({ done, failed }) => {
      if (done) toast.success(done === 1 ? 'User deactivated' : `${done} users deactivated`);
      if (failed.length) toast.error(`Could not deactivate ${failed.join(', ')}`);
      void qc.invalidateQueries({ queryKey: ['users'] });
      setDeactivateTargets(null);
      endPick();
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
    // Archived and inactive people together now live in the Archived users view.
    if (statusFilter === 'all') { matchStatus = true; }
    else if (statusFilter === 'active') { matchStatus = u.isActive !== false && !archived; }
    else if (statusFilter === 'inactive') { matchStatus = u.isActive === false && !archived; }
    // The Joining soon tile: people scheduled to join.
    else if (statusFilter === 'joining') { matchStatus = u.isActive === false && !archived && u.employmentState === 'SCHEDULED_TO_JOIN'; }
    else { matchStatus = !archived; }
    return matchSearch && matchDept && matchRole && matchStatus;
  });
  const paged = usePaged(filteredUsers);
  const people = userList.filter((u: any) => !u.isSystemAccount);
  const archivedCount = people.filter(isArchivedUser).length;
  const archivedAndInactive = people.filter((u: any) => isArchivedUser(u) || u.isActive === false).length;
  const tile = (key: string, count: number, status: string | null) => ({
    key,
    count: isLoading ? undefined : count,
    active: status === null ? showArchived : !showArchived && statusFilter === status,
    onClick: () => {
      if (status === null) { setShowArchived(true); return; }
      setShowArchived(false);
      setStatusFilter(status);
    },
  });
  const kpis = [
    tile('ALL', people.length, 'all'),
    tile('ACTIVE', people.filter((u: any) => u.isActive !== false && !isArchivedUser(u)).length, 'active'),
    tile('JOINING', people.filter((u: any) => u.isActive === false && !isArchivedUser(u) && u.employmentState === 'SCHEDULED_TO_JOIN').length, 'joining'),
    tile('INACTIVE', people.filter((u: any) => u.isActive === false && !isArchivedUser(u)).length, 'inactive'),
    tile('ARCHIVED', archivedCount, null),
  ];

  /** Who may do what on a person (unchanged rules: self, Super Admin rows, archived). */
  const rulesFor = (u: any) => {
    const roleName = u.role?.name ?? u.role ?? 'EMPLOYEE';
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
    return { roleName, archived, isActive, scheduled, canManageUser, canArchiveUser, canManageArchived, lifecycle, lifecycleBusy, deleteDisabledReason };
  };

  /**
   * Reactivate and Archive keep their own pop-up per person (role and department choice, archive checks), so several
   * picked people get those pop-ups one after another. Cancel stops the rest.
   */
  const [lifecycleQueue, setLifecycleQueue] = useState<{ action: 'reactivate' | 'archive'; users: any[]; index: number } | null>(null);
  const showQueued = (action: 'reactivate' | 'archive', u: any) => (action === 'reactivate' ? setReactivateTarget(u) : setArchiveTarget(u));
  const startQueue = (action: 'reactivate' | 'archive', users: any[]) => {
    setLifecycleQueue({ action, users, index: 0 });
    showQueued(action, users[0]);
  };
  /** After one person is done: open the next, or finish. */
  const advanceQueue = () => {
    if (!lifecycleQueue) return;
    const next = lifecycleQueue.index + 1;
    if (next < lifecycleQueue.users.length) {
      setLifecycleQueue({ ...lifecycleQueue, index: next });
      toast(`Next: ${lifecycleQueue.users[next].name} (${next + 1} of ${lifecycleQueue.users.length})`, { duration: 3000 });
      showQueued(lifecycleQueue.action, lifecycleQueue.users[next]);
    } else {
      setLifecycleQueue(null);
      endPick();
    }
  };
  const stopQueue = () => { setLifecycleQueue(null); };

  /** Who can be picked for each action: the same rules the old per-row menu used. */
  const canPick = (u: any, action: PickAction | null = pickAction): boolean => {
    if (!action) return false;
    const r = rulesFor(u);
    if (action === 'deactivate') return r.canManageUser && r.isActive;
    if (action === 'transfer') return r.canManageUser && r.isActive;
    // Someone scheduled to join is never offered Reactivate.
    if (action === 'reactivate') return r.canManageUser && !r.isActive && !r.scheduled;
    if (action === 'archive') return r.canArchiveUser;
    return r.canManageUser; // download: active or inactive, not archived
  };
  const startPick = (action: PickAction) => {
    closeMore(); setShowArchived(false); setPickedIds(new Set()); setPickAction(action);
    // Show the people the action is for: inactive ones to reactivate or archive, active ones to deactivate or transfer.
    if (action === 'reactivate' || action === 'archive') setStatusFilter('inactive');
    else if ((action === 'deactivate' || action === 'transfer') && (statusFilter === 'inactive' || statusFilter === 'joining')) setStatusFilter('active');
  };
  const endPick = () => { setPickAction(null); setPickedIds(new Set()); };
  const togglePick = (u: any) => {
    if (!canPick(u)) return;
    setPickedIds((prev) => { const next = new Set(prev); if (next.has(u.id)) next.delete(u.id); else next.add(u.id); return next; });
  };
  const pickedUsers = userList.filter((u: any) => pickedIds.has(u.id) && canPick(u));
  const runPick = () => {
    if (!pickedUsers.length) return;
    if (pickAction === 'download') void downloadBackups(pickedUsers);
    else if (pickAction === 'deactivate') setDeactivateTargets(pickedUsers);
    else if (pickAction === 'reactivate' || pickAction === 'archive') startQueue(pickAction, pickedUsers);
    else if (pickAction === 'transfer' && pickedUsers.length === 1) router.push(`/users/${pickedUsers[0].id}/profile?tab=transfers`);
  };
  // Esc leaves pick mode (pop-ups handle their own Esc first).
  useEffect(() => {
    if (!pickAction) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !deactivateTargets) endPick(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickAction, deactivateTargets]);

  const openProfile = (u: any) => router.push(`/users/${u.id}/profile`);
  /** One .xlsx per person, downloaded in turn (the same file the profile backup gives). */
  /** One person: their .xlsx. Several: one .zip holding one .xlsx each (owner, 7 Dec 2026). */
  const downloadBackups = async (targets: any[]) => {
    setDownloading(true);
    const toastId = 'backup-many';
    const files: { name: string; blob: Blob }[] = [];
    const failed: string[] = [];
    for (let i = 0; i < targets.length; i++) {
      toast.loading(targets.length === 1 ? 'Downloading backup...' : `Preparing backup ${i + 1} of ${targets.length}...`, { id: toastId });
      try { const f = await usersApi.fetchBackup(targets[i].id, targets[i].name); files.push({ name: f.filename, blob: f.blob }); }
      catch { failed.push(targets[i].name); }
    }
    try {
      if (files.length === 1 && targets.length === 1) saveBlob(files[0].blob, files[0].name);
      else if (files.length) saveBlob(await zipFiles(files), `apex-user-backups-${new Date().toISOString().slice(0, 10)}.zip`);
      if (failed.length) toast.error(`Backup failed for ${failed.join(', ')}${files.length ? ` (the other ${files.length} downloaded)` : ''}`, { id: toastId, duration: 8000 });
      else toast.success(files.length === 1 ? 'Backup downloaded' : `${files.length} backups downloaded as one .zip`, { id: toastId, duration: 4000 });
    } catch {
      toast.error('Backup download failed', { id: toastId });
    }
    setDownloading(false);
    endPick();
  };

  /**
   * Row / card actions (canvas page 31, owner 7 Dec 2026). A click on the row or card opens the profile, so there is no
   * View profile icon outside the archive. Active people have no icons: Edit is on the profile, and Download backup,
   * Transfer and Deactivate are in More with picking. Inactive: Reactivate, Archive. Archived: Open profile, Rehire,
   * Verify archive, Permanently delete. Returns null when there is nothing to show.
   */
  const renderActions = (u: any, variant: ActionVariant) => {
    const r = rulesFor(u);
    const inArchive = variant === 'archived-list' || variant === 'archived-card';
    // Outside the Archived users view every action is in More (Reactivate and Archive too, owner 7 Dec 2026).
    if (!inArchive) return null;
    // The archived list shows its main step in words (board 2); everywhere else icons.
    const words = variant === 'archived-list';
    const small = `${peopleBtn.primary} ${peopleBtn.small}`;
    return (
      <span className="inline-flex items-center gap-1.5">
        {inArchive && <IconAction label="Open profile and assets" onClick={() => openProfile(u)}><ExternalLink size={16} /></IconAction>}
        {r.canManageUser && !r.isActive && (
          <>
            {/* Someone scheduled to join is never offered Reactivate. */}
            {!r.scheduled && (words
              ? <button type="button" onClick={(e) => { e.stopPropagation(); setReactivateTarget(u); }} className={small} title="Reactivate user"><UserCheck size={14} /> Reactivate</button>
              : <IconAction label="Reactivate user" onClick={() => setReactivateTarget(u)}><UserCheck size={16} /></IconAction>)}
            {r.canArchiveUser && <IconAction label="Archive user" onClick={() => setArchiveTarget(u)}><Archive size={16} /></IconAction>}
          </>
        )}
        {r.canManageArchived && (
          <>
            {words
              ? <button type="button" onClick={(e) => { e.stopPropagation(); setRehireTarget(u); }} disabled={r.lifecycleBusy} className={small} title={r.lifecycleBusy ? 'Another archive, rehire or deletion is running' : 'Rehire user'}><UserPlus size={14} /> Rehire</button>
              : <IconAction label={r.lifecycleBusy ? 'Another archive, rehire or deletion is running' : 'Rehire user'} disabled={r.lifecycleBusy} onClick={() => setRehireTarget(u)}><UserPlus size={16} /></IconAction>}
            <IconAction
              label={r.lifecycleBusy ? 'Another archive, rehire or deletion is running' : r.lifecycle?.verificationAvailable ? 'Verify or rebuild archive' : 'Prepare verified archive'}
              disabled={r.lifecycleBusy}
              onClick={() => setVerifiedArchiveTarget(u)}
            >
              <ShieldCheck size={16} />
            </IconAction>
            <span title={r.deleteDisabledReason ?? undefined} className="inline-flex">
              <IconAction danger label={r.deleteDisabledReason ?? 'Permanently delete user'} disabled={!!r.deleteDisabledReason} onClick={() => setPermanentDeleteTarget(u)}><Trash2 size={16} /></IconAction>
            </span>
            {!r.lifecycle?.verificationAvailable && <span className="sr-only">Backup verification unavailable</span>}
          </>
        )}
      </span>
    );
  };

  /** Status in words: Active green · Joins YYYY-MM-DD blue · Inactive grey · Archived yellow. */
  const statusPill = (u: any) => {
    const r = rulesFor(u);
    if (r.archived) return <Pill tone="yellow">Archived</Pill>;
    if (r.isActive) return <Pill tone="green">Active</Pill>;
    if (r.scheduled) return <span data-testid="scheduled-chip" className="inline-flex"><Pill tone="blue">Joins {String(u.scheduledActivationOn ?? u.joiningDate ?? '').slice(0, 10)}</Pill></span>;
    return <Pill tone="grey">Inactive</Pill>;
  };
  const statusDot = (u: any) => {
    const r = rulesFor(u);
    if (r.isActive && !r.archived) return { color: '#2E7D4F', label: 'Active' };
    if (r.scheduled) return { color: '#18468B', label: 'Scheduled to join' };
    return { color: '#9AAAC0', label: r.archived ? 'Archived' : 'Inactive' };
  };
  const personCell = (u: any) => (
    <span className="flex min-w-0 items-center gap-2.5">
      <UserAvatar user={u} size={36} />
      <span className="grid min-w-0">
        <b className="truncate text-[13px]">{u.name}</b>
        <span className="truncate text-xs text-[var(--text-secondary)]">{u.employeeId || 'Employee ID pending'}</span>
      </span>
    </span>
  );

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
        <BackButton to="Home" href="/dashboard" />
      </div>
    );
  }

  return (
    <div className={`inventory-management apex-green-section min-w-0 space-y-4 text-[var(--text-primary)] sm:pb-6 ${pickAction ? "pb-24" : "pb-4"}`}>
      <TicketsHero
        title="Users & Roles"
        kpis={kpis}
        kpiLabel="Users by status"
        tones={USER_TONES}
        kpiColumns={5}
        actions={<>
          <button type="button" onClick={() => setShowNew(true)} className={`${heroBtn} apex-btn-new-ticket`}><UserPlus size={16} /> Add user</button>
          <details ref={moreRef} className="group relative">
            <summary className={`${heroBtn} cursor-pointer list-none marker:content-none`}><MoreHorizontal size={16} /> More <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></summary>
            <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-1.5 shadow-xl">
              {canSeeArchive && (
                <button type="button" aria-pressed={showArchived} onClick={() => { closeMore(); setShowArchived(true); }} className={menuItem}>
                  <Archive size={16} className="text-[var(--accent)]" /> Archived users ({archivedAndInactive})
                </button>
              )}
              {/* Transfer review is hidden while Transfers & exit is rebuilt (owner, 7 Dec 2026). */}
              {SHOW_TRANSFER_REVIEW && <Link href="/users/transfers" onClick={closeMore} className={menuItem}><ArrowRightLeft size={16} className="text-[var(--accent)]" /> Transfer review</Link>}
              <Link href="/admin/approvals" onClick={closeMore} className={menuItem}><ClipboardCheck size={16} className="text-[var(--accent)]" /> Pending approvals</Link>
              <span aria-hidden="true" className="my-1.5 block h-px bg-[var(--border-primary)]" />
              <span className="block px-3 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">Pick users to…</span>
              <button type="button" onClick={() => startPick('download')} disabled={downloading} className={menuItem}><Download size={16} className="text-[var(--accent)]" /> Download backup</button>
              {SHOW_TRANSFER_REVIEW && <button type="button" onClick={() => startPick('transfer')} className={menuItem}><ArrowRightLeft size={16} className="text-[var(--accent)]" /> Transfer</button>}
              <button type="button" onClick={() => startPick('reactivate')} className={menuItem}><UserCheck size={16} className="text-[var(--accent)]" /> Reactivate</button>
              <button type="button" onClick={() => startPick('archive')} className={menuItem}><Archive size={16} className="text-[var(--accent)]" /> Archive</button>
              <button type="button" onClick={() => startPick('deactivate')} className={`${menuItem} apex-menu-danger !text-[#B91C1C] dark:!text-[#FCA5A5]`}><UserX size={16} /> Deactivate</button>
            </div>
          </details>
        </>}
      />

      <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04)] sm:p-5">
        {showArchived ? (
          <ArchivedUsersPanel
            users={userList}
            isArchived={isArchivedUser}
            onBack={() => setShowArchived(false)}
            view={view}
            onViewChange={setView}
            lifecycleFor={(u) => { const r = rulesFor(u); return r.canManageArchived ? r.lifecycle : undefined; }}
            renderActions={renderActions}
            onOpen={openProfile}
          />
        ) : <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative block w-full sm:w-72">
              <span className="sr-only">Search users</span>
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
              <input
                type="text"
                placeholder="Search by name or email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="apex-input h-10 w-full rounded-[12px] py-2 pr-3 text-sm"
                style={{ paddingLeft: '2.25rem' }}
              />
            </label>
            <SearchableSelect
              aria-label="Department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              disabled={Boolean(topBarDepartment)}
              title={topBarDepartment ? lockedByTopBarHint(topBarDepartment.name) : undefined}
              className="min-w-[165px]"
              triggerClassName={`${filterSelect} min-w-[165px]`}
              searchPlaceholder="Type a department…"
            >
              <option value="">All departments</option>
              {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </SearchableSelect>
            <Select aria-label="Role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="min-w-[140px]" triggerClassName={`${filterSelect} min-w-[140px]`}>
              <option value="">All roles</option>
              {ROLE_CODES.map(r => <option key={r} value={r}>{roleWords(r)}</option>)}
            </Select>
            <Select aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="min-w-[160px]" triggerClassName={`${filterSelect} min-w-[160px]`}>
              <option value="active">Active only</option>
              <option value="">Active &amp; inactive</option>
              <option value="inactive">Inactive only</option>
              {statusFilter === 'joining' && <option value="joining">Joining soon</option>}
              <option value="all">All users</option>
            </Select>
            {(pickedDeptFilter || roleFilter || statusFilter !== 'active') && (
              <button
                type="button"
                onClick={() => { setDeptFilter(''); setRoleFilter(''); setStatusFilter('active'); }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-[var(--accent-text)] hover:bg-[var(--bg-tertiary)]"
              >
                <X size={14} /> Clear filters
              </button>
            )}
            <span className="ml-auto"><ViewSwitch view={view} onChange={setView} /></span>
          </div>

          {/* Pick bar (canvas page 31): shown after choosing Download backup, Transfer or Deactivate in More. */}
          {pickAction && (() => {
            const cfg = PICK[pickAction];
            const n = pickedUsers.length;
            const pageUsers = (view === 'list' ? paged.shown : filteredUsers).filter((u: any) => canPick(u));
            const allOnPage = pageUsers.length > 0 && pageUsers.every((u: any) => pickedIds.has(u.id));
            const ready = pickAction === 'transfer' ? n === 1 : n > 0;
            const busy = downloading || deactivateMutation.isPending;
            const actionBtn = (
              <button type="button" onClick={runPick} disabled={!ready || busy} className={cfg.danger ? peopleBtn.danger : peopleBtn.primary}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <cfg.Icon size={16} />} {cfg.verb}{n ? ` ${n}` : ''}
              </button>
            );
            const cancelBtn = <button type="button" onClick={endPick} className={peopleBtn.outline}>Cancel</button>;
            return (
              <>
                <div role="region" aria-label={cfg.title} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-4 py-2.5">
                  <cfg.Icon size={18} className={cfg.danger ? 'text-[#B91C1C]' : 'text-[var(--accent-text)]'} aria-hidden="true" />
                  <b className="text-[16px] text-[var(--text-primary)]">{cfg.title}</b>
                  <span className="hidden text-[14px] text-[var(--text-secondary)] md:inline">{pickAction === 'transfer' ? 'Pick one person' : `Click ${view === 'list' ? 'rows' : 'cards'} to pick them`}</span>
                  <span className="hidden h-7 items-center rounded-full bg-[var(--accent)] px-3 text-[12px] font-bold text-white sm:inline-flex" aria-live="polite">{n} selected</span>
                  {pickAction !== 'transfer' && pageUsers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPickedIds((prev) => {
                        const next = new Set(prev);
                        pageUsers.forEach((u: any) => (allOnPage ? next.delete(u.id) : next.add(u.id)));
                        return next;
                      })}
                      className="ml-auto inline-flex h-8 items-center rounded-[10px] px-2 text-[14px] font-semibold text-[var(--accent-text)] hover:underline sm:ml-0"
                    >
                      {allOnPage ? 'Clear all' : view === 'list' ? 'Select all on this page' : 'Select all'}
                    </button>
                  )}
                  <span className="ml-auto hidden items-center gap-2 sm:flex">{cancelBtn}{actionBtn}</span>
                </div>
                {/* Phone: count and buttons pinned to the bottom, under the thumb. */}
                <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t border-[var(--border-primary)] bg-[var(--surface-card)] px-3 pb-5 pt-3 shadow-[0_-8px_20px_rgba(0,11,43,.08)] sm:hidden">
                  <span className="inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3 text-[12px] font-bold text-white">{n} selected</span>
                  <span className="ml-auto flex items-center gap-2">{cancelBtn}{actionBtn}</span>
                </div>
              </>
            );
          })()}

          {isLoading ? (
            <div className="flex items-center justify-center h-40">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2" style={{ borderColor: 'var(--accent)' }} />
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="apex-empty">
              <p className="apex-empty-title">No users match the current filters</p>
              <p className="apex-empty-desc">Try adjusting your search or filters.</p>
            </div>
          ) : view === 'list' ? (() => {
            // The Actions column shows only while a row on this page has something to offer (inactive people: Reactivate, Archive).
            const showActions = !pickAction && paged.shown.some((u: any) => renderActions(u, 'list') !== null);
            const pageUsers = paged.shown.filter((u: any) => canPick(u));
            const allOnPage = pageUsers.length > 0 && pageUsers.every((u: any) => pickedIds.has(u.id));
            const tick = (on: boolean) => (
              <span className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded-[6px] border-[1.5px] ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
                {on && <Check size={12} strokeWidth={3} />}
              </span>
            );
            return (
              <div className="overflow-hidden rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)]">
                <div className="overflow-x-auto">
                  <table className="min-w-full border-separate border-spacing-0 text-sm">
                    <thead className="inv-thead">
                      <tr>
                        {pickAction && (
                          <th scope="col" className={`${th} w-11`}>
                            {pickAction !== 'transfer' && pageUsers.length > 0 && (
                              <button
                                type="button"
                                aria-label={allOnPage ? 'Clear all on this page' : 'Select all on this page'}
                                onClick={() => setPickedIds((prev) => { const next = new Set(prev); pageUsers.forEach((u: any) => (allOnPage ? next.delete(u.id) : next.add(u.id))); return next; })}
                                className="inline-flex"
                              >
                                {tick(allOnPage)}
                              </button>
                            )}
                          </th>
                        )}
                        {['Person', 'Role', 'Department', 'Reports to', 'Employment', 'Status', ...(showActions ? ['Actions'] : [])].map((c) => <th key={c} scope="col" className={th}>{c}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {paged.shown.map((u: any) => {
                        const pickable = canPick(u);
                        const on = pickable && pickedIds.has(u.id);
                        return (
                          <tr
                            key={u.id}
                            {...openOnClick(() => (pickAction ? togglePick(u) : openProfile(u)))}
                            title={pickAction ? (pickable ? (on ? 'Click to unpick' : 'Click to pick') : 'Cannot be picked for this') : 'Open profile'}
                            aria-selected={pickAction ? on : undefined}
                            className={`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${pickAction && !pickable ? 'cursor-not-allowed opacity-45' : 'cursor-pointer hover:bg-[var(--bg-tertiary)]'} ${on ? 'bg-[var(--accent-subtle)]' : ''}`}
                          >
                            {pickAction && <td className={`${td} w-11`}>{pickable && tick(on)}</td>}
                            <td className={`${td} max-w-[260px]`}>{personCell(u)}</td>
                            <td className={td}><RoleBadge role={rulesFor(u).roleName} isHR={!!u.isHR} /></td>
                            <td className={`${td} max-w-[200px] truncate`}>{u.department?.name ?? 'Not assigned'}</td>
                            <td className={`${td} max-w-[200px] truncate`}>{resolveManagerName(u, userList)}</td>
                            <td className={`${td} whitespace-nowrap`}>{formatUserValue(u.employmentType, 'Not specified')}</td>
                            <td className={`${td} whitespace-nowrap`}>{statusPill(u)}</td>
                            {showActions && <td className={`${td} whitespace-nowrap`}>{renderActions(u, 'list')}</td>}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pager first={paged.first} shown={paged.shown.length} total={paged.total} current={paged.current} pages={paged.pages} setPage={paged.setPage} />
              </div>
            );
          })() : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredUsers.map((u: any) => {
                const r = rulesFor(u);
                const pickable = canPick(u);
                const on = pickable && pickedIds.has(u.id);
                const actions = pickAction ? null : renderActions(u, 'card');
                // Option A (canvas page 31): role badge beside the name; Department, Reports to and Type in one row.
                const facts = [
                  { label: 'Department', value: u.department?.name ?? 'Not assigned' },
                  { label: 'Reports to', value: resolveManagerName(u, userList) },
                  { label: 'Type', value: formatUserValue(u.employmentType, 'Not specified') },
                ];
                return (
                  <article
                    key={u.id}
                    {...openOnClick(() => (pickAction ? togglePick(u) : openProfile(u)))}
                    title={pickAction ? (pickable ? (on ? 'Click to unpick' : 'Click to pick') : 'Cannot be picked for this') : 'Open profile'}
                    aria-selected={pickAction ? on : undefined}
                    className={`group relative grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-[20px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      on
                        ? 'border-2 border-[var(--accent)] bg-[var(--accent-subtle)] p-[15px]'
                        : 'border border-[var(--apex-line,#C9D6EA)] bg-[var(--surface-card)] p-4 shadow-[0_1px_2px_rgba(0,11,43,.05)] dark:border-[var(--border-primary)]'
                    } ${pickAction && !pickable ? 'cursor-not-allowed opacity-45' : 'cursor-pointer hover:border-[var(--accent)] hover:shadow-[0_8px_20px_rgba(0,11,43,.12)]'}`}
                  >
                    {pickAction && pickable && (
                      <span aria-hidden="true" className={`absolute right-2.5 top-2.5 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
                        {on && <Check size={14} strokeWidth={3} />}
                      </span>
                    )}
                    <div className={`flex items-center gap-3 ${pickAction ? 'pr-4' : ''}`}>
                      {/* 40 px on phones leaves room for the role badge beside the name. */}
                      <span className="inline-flex sm:hidden"><UserAvatar user={u} size={40} dot={statusDot(u)} /></span>
                      <span className="hidden sm:inline-flex"><UserAvatar user={u} size={48} dot={statusDot(u)} /></span>
                      <div className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                          <b className="min-w-0 max-w-full truncate text-[16px] text-[var(--text-primary)] group-hover:text-[var(--accent-text)]" title={u.name}>{u.name}</b>
                          <RoleBadge role={r.roleName} isHR={!!u.isHR} />
                          {(r.archived || !r.isActive) && statusPill(u)}
                        </span>
                        <span className="truncate text-xs text-[var(--text-secondary)]">{u.employeeId || 'Employee ID pending'}</span>
                      </div>
                      {actions && <div className="flex shrink-0 flex-wrap justify-end gap-1 self-start">{actions}</div>}
                    </div>
                    {r.archived && r.canManageArchived && r.lifecycle && <ArchiveReadiness lifecycle={r.lifecycle} />}
                    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.15fr)_minmax(0,.8fr)] rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-secondary)]">
                      {facts.map(({ label, value }, i) => (
                        <div key={label} className={`grid min-w-0 content-start gap-0.5 px-2.5 py-2 ${i > 0 ? 'border-l border-[var(--border-primary)]' : ''}`}>
                          <span className="whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--text-secondary)]">{label}</span>
                          <span className="break-words text-[14px] font-semibold leading-[18px] text-[var(--text-primary)]" title={value}>{value}</span>
                        </div>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>}
      </section>

      {/* Deactivate confirmation */}
      {deactivateTargets && deactivateTargets.length > 0 && (
        <PeoplePopup
          title={deactivateTargets.length === 1 ? `Deactivate ${deactivateTargets[0].name}?` : `Deactivate ${deactivateTargets.length} users?`}
          labelledBy="deactivate-user-title"
          dismissPolicy="confirmation"
          width={480}
          busy={deactivateMutation.isPending}
          onClose={() => setDeactivateTargets(null)}
          footer={<>
            <button type="button" onClick={() => setDeactivateTargets(null)} disabled={deactivateMutation.isPending} className={peopleBtn.outline}>Cancel</button>
            <button type="button" onClick={() => deactivateMutation.mutate(deactivateTargets)} disabled={deactivateMutation.isPending} className={peopleBtn.danger}>
              {deactivateMutation.isPending ? 'Deactivating...' : `Deactivate${deactivateTargets.length > 1 ? ` ${deactivateTargets.length}` : ''}`}
            </button>
          </>}
        >
          <ul className="grid max-h-[240px] gap-2 overflow-y-auto">
            {deactivateTargets.map((t: any) => (
              <li key={t.id} className="flex items-center gap-2.5 rounded-[12px] border border-[var(--border-primary)] px-2.5 py-2">
                <UserAvatar user={t} size={28} />
                <b className="min-w-0 truncate text-[14px] font-semibold text-[var(--text-primary)]">{t.name}</b>
                <span className="ml-auto shrink-0 text-xs text-[var(--text-secondary)]">{t.employeeId}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            They will lose login access and be hidden from active workflows. Tickets, comments, work sessions, leave records and audit logs are kept.
          </p>
        </PeoplePopup>
      )}

      {archiveTarget && (
        <ArchiveUserModal
          key={archiveTarget.id}
          user={archiveTarget}
          onClose={() => { setArchiveTarget(null); stopQueue(); }}
          onArchived={() => { setArchiveTarget(null); refreshAfterLifecycle(); advanceQueue(); }}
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

      {/* Add new user */}
      {showNew && (
        <PeoplePopup
          title="Add new user"
          labelledBy="new-user-title"
          width={640}
          busy={createMutation.isPending || rehireMutation.isPending}
          // A Reactivate pop-up opened from this one closes first; this form keeps its values.
          onClose={() => { if (!reactivateTarget) closeNew(); }}
          footer={<>
            <button type="button" onClick={closeNew} className={peopleBtn.outline}>Cancel</button>
            <button
              type="button"
              onClick={() => form.name && form.email && form.roleId && form.joiningDate && crmReady && createMutation.mutate({ name: form.name, email: form.email, roleId: form.roleId, joiningDate: form.joiningDate, departmentId: form.departmentId || null, ...(form.employeeId ? { employeeId: form.employeeId } : {}), ...(crmInput ? { salesCrm: crmInput } : {}) })}
              disabled={createMutation.isPending || !form.name || !form.email || !form.roleId || !form.joiningDate || !crmReady || !!rehireCandidate}
              className={peopleBtn.primary}
            >
              {createMutation.isPending ? 'Creating...' : 'Create user'}
            </button>
          </>}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="apex-label" htmlFor="new-user-name">Full name *</label>
              <input id="new-user-name" type="text" value={form.name} onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))} className="apex-input" placeholder="Rajesh Kumar" />
            </div>
            <div>
              <label className="apex-label" htmlFor="new-user-email">Email *</label>
              <input id="new-user-email" type="email" value={form.email} onChange={(e) => { setEmailOutcome(null); setForm(f => ({ ...f, email: e.target.value })); }} className="apex-input" placeholder="rajesh@technoedge.com" />
            </div>
            {/* No password for a new account: the welcome email has a single-use link to set it. Rehire still needs one. */}
            {rehireCandidate && (
              <div>
                <label className="apex-label" htmlFor="new-user-password">Password for rehire *</label>
                <input id="new-user-password" type="password" minLength={8} maxLength={128} value={form.password} onChange={(e) => setForm(f => ({ ...f, password: e.target.value }))} className="apex-input" placeholder="8–128 characters" />
              </div>
            )}
            <div>
              <label className="apex-label" htmlFor="new-user-joining">Joining date *</label>
              <input
                id="new-user-joining"
                type="date"
                min="2020-12-01"
                value={form.joiningDate}
                onChange={(e) => setForm((f) => ({ ...f, joiningDate: e.target.value }))}
                className="apex-input"
              />
            </div>
            <div>
              <label className="apex-label" htmlFor="new-user-role">Role *</label>
              <Select id="new-user-role" value={form.roleId} onChange={(e) => setForm(f => ({ ...f, roleId: e.target.value }))} className="w-full" triggerClassName="apex-select w-full">
                <option value="">Select role</option>
                {Array.isArray(roles) && roles.map((r: any) => <option key={r.id} value={r.id}>{roleWords(r.name)}</option>)}
              </Select>
            </div>
            <div>
              <label className="apex-label" htmlFor="new-user-department">Department</label>
              <SearchableSelect id="new-user-department" value={form.departmentId} onChange={(e) => setForm(f => ({ ...f, departmentId: e.target.value }))} className="w-full" triggerClassName="apex-select w-full" searchPlaceholder="Type a department…">
                <option value="">No department (assign later)</option>
                {Array.isArray(departments) && departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </SearchableSelect>
            </div>
            <div className="sm:col-span-2">
              <label className="apex-label" htmlFor="new-user-employee-id">Employee ID</label>
              <input
                id="new-user-employee-id"
                value={form.employeeId}
                onChange={(e) => setForm((f) => ({ ...f, employeeId: e.target.value.toUpperCase() }))}
                maxLength={7}
                placeholder="OWN0069"
                className="apex-input font-mono uppercase sm:max-w-[50%]"
              />
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>The company ID, OWN + 4 digits. Leave empty and Apex gives a temporary TE number you can change later.</p>
            </div>
          </div>
          {!rehireCandidate && (
            <div className="mt-3 space-y-3 rounded-[12px] border border-[var(--border-primary)] p-3">
              <label className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                <input type="checkbox" checked={crmOpen} onChange={(e) => setCrmOpen(e.target.checked)} />
                Sales CRM access
              </label>
              {crmOpen && newRoleIsAdmin && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Admins and Super Admins have full access through their role.</p>
              )}
              {crmOpen && !newRoleIsAdmin && (
                <CrmAccessEditor idPrefix="new-user" value={crmForm} onChange={setCrmForm} isAdmin />
              )}
              <NewUserCrmPreview roleId={form.roleId} departmentId={form.departmentId || null} value={crmOpen && !newRoleIsAdmin ? crmForm : EMPTY_CRM_FORM} />
            </div>
          )}
          {rehireCandidate && (
            <div className={infoBox}>
              <p className="mb-1 font-semibold">This email belongs to {rehireCandidate.name}, who is no longer active.</p>
              <p style={{ color: 'var(--text-secondary)' }}>
                {rehireCandidate.archivedAt ? `Archived on ${rehireCandidate.archivedAt.slice(0, 10)}. ` : ''}
                Rehire brings back the same account with the password, role, department and joining date above. Keep the original joining date to restore them as they were, or use the return date for a new period of employment. Their earlier history stays with them.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => rehireMutation.mutate({ id: rehireCandidate.id, data: { name: form.name, password: form.password, roleId: form.roleId, departmentId: form.departmentId || null, joiningDate: form.joiningDate } })}
                  disabled={rehireMutation.isPending || form.password.length < 8 || form.password.length > 128}
                  className={`${peopleBtn.primary} ${peopleBtn.small}`}
                >
                  {rehireMutation.isPending ? 'Rehiring...' : `Rehire ${rehireCandidate.name}`}
                </button>
                <button type="button" onClick={() => setEmailOutcome(null)} className={`${peopleBtn.outline} ${peopleBtn.small}`}>Not now</button>
              </div>
            </div>
          )}
          {emailOutcome?.kind === 'DEACTIVATED' && (
            <div className={infoBox} data-testid="email-outcome-deactivated" role="status">
              <p className="mb-1 font-semibold">This email belongs to {emailOutcome.user.name}, whose account is deactivated.</p>
              <p style={{ color: 'var(--text-secondary)' }}>
                Reactivate brings back the same account and employment, with their joining date, employee ID and history. A second account is never created for one person.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setReactivateTarget(userList.find((x: any) => x.id === emailOutcome.user.id) ?? { ...emailOutcome.user, roleId: form.roleId, departmentId: form.departmentId })}
                  className={`${peopleBtn.primary} ${peopleBtn.small}`}
                >
                  {`Reactivate ${emailOutcome.user.name}`}
                </button>
                <button type="button" onClick={() => setEmailOutcome(null)} className={`${peopleBtn.outline} ${peopleBtn.small}`}>Not now</button>
              </div>
            </div>
          )}
          {(emailOutcome?.kind === 'ACTIVE' || emailOutcome?.kind === 'SYSTEM') && (
            <div className={infoBox} data-testid="email-outcome-active" role="status">
              <p className="mb-1 font-semibold">{emailOutcome.message}</p>
              {emailOutcome.kind === 'ACTIVE' && emailOutcome.user?.scheduledActivationOn && (
                <p style={{ color: 'var(--text-secondary)' }}>They are scheduled to join on {emailOutcome.user.scheduledActivationOn}.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {emailOutcome.kind === 'ACTIVE' && emailOutcome.user?.id && (
                  <button type="button" onClick={() => { const id = emailOutcome.user!.id; closeNew(); router.push(`/users/${encodeURIComponent(id)}/profile`); }} className={`${peopleBtn.primary} ${peopleBtn.small}`}>
                    {`View ${emailOutcome.user.name}`}
                  </button>
                )}
                <button type="button" onClick={() => { setEmailOutcome(null); setTimeout(() => document.getElementById('new-user-email')?.focus(), 30); }} className={`${peopleBtn.outline} ${peopleBtn.small}`}>Use a different email</button>
              </div>
            </div>
          )}
        </PeoplePopup>
      )}
      {reactivateTarget && (
        <ReactivateUserModal
          key={reactivateTarget.id}
          user={reactivateTarget}
          roles={Array.isArray(roles) ? roles : []}
          departments={Array.isArray(departments) ? departments : []}
          onClose={() => { setReactivateTarget(null); stopQueue(); }}
          onReactivated={(u: any) => {
            setReactivateTarget(null);
            advanceQueue();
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
