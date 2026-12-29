'use client';

import { BackButton, usePageCrumbs, useConfirmDialog, RoleBadge, Pill, peopleBtn, IconAction, PeoplePopup, SearchableSelect, Select, type PillTone } from '@apex/shared-ui';
import { useState, useMemo, createContext, useContext, useCallback, type ReactNode } from 'react';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { usersApi } from '@apex/core-users/api';
import { changeRequestsApi } from '@apex/core-users-change-requests/api';
import { rolesApi } from '@apex/core-organization-roles/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { api, unwrap as r } from '@apex/shared-auth';
import toast from 'react-hot-toast';
import Link from 'next/link';
import {
  AlertCircle, Building2, Camera, Check, CreditCard, Edit2, Eye, FileText, GraduationCap, House, IdCard, Info,
  KeyRound, Landmark, Package, Paperclip, Send, Trash2, Upload, X,
} from 'lucide-react';
import { ChangeEmployeeIdDialog } from './ChangeEmployeeIdDialog';
import { endDateProblem } from './employment-end-dates';

const fmtAssetDate = (value?: string | null) => value
  ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value))
  : '—';
const fmtAssetMoney = (value?: string | number | null) => value === null || value === undefined || value === ''
  ? '—'
  : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value));
const fmtAssetValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(item => typeof item === 'object' ? JSON.stringify(item) : String(item)).join(', ') || '—';
  if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([key, item]) => `${key}: ${String(item)}`).join(', ') || '—';
  return String(value);
};
/** A stored date (often a full ISO timestamp) as the yyyy-mm-dd a date input needs. */
const dateInput = (value: unknown) => (typeof value === 'string' && value ? value.slice(0, 10) : '');
const fmtFieldDate = (value: unknown) => {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date);
};
const fmtSize = (bytes?: number | null) => {
  if (typeof bytes !== 'number' || bytes <= 0) return '';
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(0)} KB` : `${(kb / 1024).toFixed(1)} MB`;
};

export const ProfileFormContext = createContext<any>(null);

/** One id per tab; ?tab= in the URL picks it. Old links (?tab=leaves, ?tab=exit, ?tab=access) still land on the right tab. */
type TabId = 'personal' | 'employment' | 'account' | 'payroll' | 'documents' | 'assets' | 'transfers';
const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'personal', label: 'Personal details' },
  { id: 'employment', label: 'Employment' },
  { id: 'account', label: 'Account & access' },
  { id: 'payroll', label: 'Payroll & statutory' },
  { id: 'documents', label: 'Documents' },
  { id: 'assets', label: 'Assets' },
  { id: 'transfers', label: 'Transfers & exit' },
];
const TAB_ALIASES: Record<string, TabId> = {
  personal: 'personal', employment: 'employment', account: 'account', access: 'account', payroll: 'payroll',
  documents: 'documents', assets: 'assets', // Attendance & leave was removed (owner, 2026-11-29: it lives in the Attendance Console); old links open Personal details.
  attendance: 'personal', leaves: 'personal', transfers: 'transfers', exit: 'transfers',
};

const DOCUMENT_TYPES = [
  { type: 'PROFILE_PHOTO', label: 'Profile photo', Icon: Camera },
  { type: 'AADHAAR', label: 'Aadhaar card', Icon: IdCard },
  { type: 'PAN', label: 'PAN card', Icon: CreditCard },
  { type: 'ADDRESS_PROOF', label: 'Address proof', Icon: House },
  { type: 'BANK_PROOF', label: 'Bank proof', Icon: Landmark },
  { type: 'OFFER_LETTER', label: 'Offer letter', Icon: FileText },
  { type: 'EDUCATION_CERT', label: 'Education certificate', Icon: GraduationCap },
  { type: 'OTHER', label: 'Other document', Icon: Paperclip },
];

/** Fields an employee asks HR to change (own) or HR asks the employee to confirm (others). */
const PERSONAL_FIELDS = ['legalName', 'dateOfBirth', 'gender', 'bloodGroup', 'phone', 'personalEmail',
  'currentAddress', 'permanentAddress', 'emergencyName', 'emergencyPhone', 'emergencyRelation'];
const GENDERS = ['Male', 'Female', 'Non-binary', 'Prefer not to say'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

const inputCls = 'h-10 w-full rounded-[12px] border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]';
const textareaCls = 'min-h-[80px] w-full resize-none rounded-[12px] border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 py-2 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]';
const labelCls = 'mb-1.5 block text-[14px] font-semibold text-[var(--text-primary)]';
const readCls = 'flex min-h-10 w-full items-center rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-sunken)] px-3 py-2 text-[14px] text-[var(--text-primary)] break-words';
const boxCls = 'space-y-4 rounded-[16px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4';
const titleCls = 'text-[20px] font-bold text-[var(--text-primary)]';
const NOT_SET = <span className="text-[var(--text-tertiary)]">Not set</span>;
const NOT_RECORDED = <span className="text-[var(--text-tertiary)]">Not recorded</span>;

/** One asset ticket on the profile's Assets tab. */
type RequestedAsset = {
  id: string; ticketId: string | null; code: string; kindLabel: string; createdAt: string;
  items: Array<{ text: string; given: boolean | null; extra: boolean }>;
  status: { state: 'OPEN' | 'COMPLETED' | 'REJECTED'; label: string };
};
const REQUEST_TONE: Record<RequestedAsset['status']['state'], PillTone> = { OPEN: 'blue', COMPLETED: 'green', REJECTED: 'red' };

function Tip({ text }: { text: string }) {
  return <span title={text} aria-label={text} className="ml-1 inline-flex align-middle text-[var(--text-tertiary)]"><Info size={14} /></span>;
}

export const Field = ({ label, field, type = 'text', readOnly = false, empty = NOT_SET }: { label: ReactNode; field: string; type?: string; readOnly?: boolean; empty?: ReactNode }) => {
  const ctx = useContext(ProfileFormContext);
  if (!ctx) return null;
  const { editMode, formData, setFormData, profile } = ctx;
  const shown = type === 'date' ? fmtFieldDate(profile?.[field]) : profile?.[field];
  return (
    <div>
      <label className={labelCls}>{label}</label>
      {editMode && !readOnly ? (
        <input
          type={type}
          value={type === 'date' ? dateInput(formData[field]) : (formData[field] ?? '')}
          onChange={(e) => setFormData((f: any) => ({ ...f, [field]: e.target.value }))}
          className={inputCls}
        />
      ) : (
        <div className={readCls}>{shown || empty}</div>
      )}
    </div>
  );
};

const SelectField = ({ label, field, options, readOnly = false }: { label: string; field: string; options: string[]; readOnly?: boolean }) => {
  const ctx = useContext(ProfileFormContext);
  if (!ctx) return null;
  const { editMode, formData, setFormData, profile } = ctx;
  return (
    <div>
      <label className={labelCls}>{label}</label>
      {editMode && !readOnly ? (
        <Select
          value={formData[field] ?? ''}
          onChange={(e) => setFormData((f: any) => ({ ...f, [field]: e.target.value }))}
          className="w-full"
          triggerClassName={inputCls}
        >
          <option value="">Select...</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
      ) : (
        <div className={readCls}>{profile?.[field] || NOT_SET}</div>
      )}
    </div>
  );
};

const ReadOnly = ({ label, value, full = false }: { label: ReactNode; value: ReactNode; full?: boolean }) => (
  <div className={full ? 'md:col-span-2' : undefined}>
    <label className={labelCls}>{label}</label>
    <div className={readCls}>{value || NOT_SET}</div>
  </div>
);

/**
 * The employee profile (/users/{id}/profile). One page per person: the old
 * /users/{id} page redirects here and its Transfers &
 * exit now live as tabs. Transfers & exit is composed at the route and passed
 * in, because platforms/** may not import frontend/**.
 */
export default function UserProfileScreen({ transitionsSlot, crmSlot }: { transitionsSlot?: ReactNode; crmSlot?: (userId: string) => ReactNode } = {}) {
  const params = useParams();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user: currentUser } = useAuthStore();
  const qc = useQueryClient();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  const userId = params.id as string;
  const fromContext = searchParams.get('from');
  const deptId = searchParams.get('deptId');
  const deptName = searchParams.get('deptName') ? decodeURIComponent(searchParams.get('deptName')!) : null;

  /** Edit is per tab: only the tab that turned Edit on shows inputs. */
  const [editingTab, setEditingTab] = useState<TabId | null>(null);
  const [formData, setFormData] = useState<any>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<any | null>(null);
  const [changingId, setChangingId] = useState(false);

  const currentRoleName = (currentUser?.role as any)?.name ?? (currentUser as any)?.role ?? '';
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(currentRoleName);
  const isHR = Boolean((currentUser as any)?.isHR);
  /** Admin, Super Admin and HR edit the profile, payroll and documents. */
  const canEditAll = isAdmin || isHR;

  /**
   * Account & Access EDITING is a NARROWER permission than the rest of the profile.
   *
   * canEditAll includes HR, who may edit somebody's phone number and payroll
   * details. Deciding who is an administrator is not the same job, so authority
   * is administrators only. The server enforces this independently -- the route
   * is @Roles(ADMIN, SUPER_ADMIN) -- and this only decides whether the control
   * is worth showing. HR reads the tab (decision 9, 27 Nov).
   */
  const canEditAccess = ['SUPER_ADMIN', 'ADMIN'].includes(currentRoleName);
  const isOwnProfile = currentUser?.id === userId;
  const canSeePayroll = canEditAll || isOwnProfile;
  const canSeeAccess = isAdmin || isHR || isOwnProfile;
  const canSeeAssets = isAdmin || isHR || isOwnProfile;
  // UserTransitionsSection shows itself to Admin, Super Admin and HR only.
  const canSeeTransfers = Boolean(transitionsSlot) && (isAdmin || isHR);

  const [accessForm, setAccessForm] = useState<any>({});

  const { data: roleOptions } = useQuery({
    queryKey: ['roles'],
    queryFn: () => (rolesApi as any).getAll() as Promise<any[]>,
    enabled: canEditAccess,
    staleTime: 5 * 60_000,
  });
  const { data: departmentOptions } = useQuery({
    // Moving a person needs every department, whatever the top-bar department is.
    queryKey: ['departments', 'all'],
    queryFn: () => (departmentsApi as any).getAllCompany() as Promise<any[]>,
    enabled: canEditAccess,
    staleTime: 5 * 60_000,
  });

  const { data: profile, isLoading, isError } = useQuery({
    queryKey: ['user-profile', userId],
    queryFn: () => (usersApi as any).getProfile(userId) as Promise<any>,
  });

  /**
   * Authority goes through PUT /users/:id, NOT the profile endpoint.
   *
   * They are deliberately different routes: the profile save cannot change a
   * role or the HR flag, so a form that looks like it edits a phone number can
   * never quietly grant HR authority. This one is whitelisted server-side to
   * exactly the account-access fields.
   */
  const accessMutation = useMutation({
    mutationFn: (data: any) => (usersApi as any).update(userId, data),
    onSuccess: () => {
      toast.success('Account access updated');
      setEditingTab((tab) => (tab === 'account' ? null : tab));
      // Refetched everywhere it is shown, so nobody has to wonder whether the
      // save worked: this page, the header badge and the Users list.
      qc.invalidateQueries({ queryKey: ['user-profile', userId] });
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.message ?? err?.message;
      toast.error(
        typeof detail === 'string' && detail.length < 200
          ? detail
          : 'The account could not be updated.',
      );
    },
  });

  const startAccessEdit = () => {
    setAccessForm({
      roleId: (profile as any)?.role?.id ?? '',
      departmentId: (profile as any)?.departmentId ?? '',
      isHR: !!(profile as any)?.isHR,
      isActive: (profile as any)?.isActive !== false,
    });
    setEditingTab('account');
  };

  const selectedRoleName =
    (Array.isArray(roleOptions) ? roleOptions : []).find((r: any) => r.id === accessForm.roleId)
      ?.name ?? '';
  // ADMIN + HR is the HR ADMIN and is offered normally. Only SUPER_ADMIN is
  // refused, and the server refuses it independently.
  const accessIsSuperAdmin = selectedRoleName === 'SUPER_ADMIN';

  const saveAccess = () =>
    accessMutation.mutate({
      roleId: accessForm.roleId || undefined,
      departmentId: accessForm.departmentId || null,
      isHR: accessIsSuperAdmin ? false : !!accessForm.isHR,
      isActive: !!accessForm.isActive,
    });

  const { data: documents, refetch: refetchDocs } = useQuery({
    queryKey: ['user-documents', userId],
    queryFn: () => (usersApi as any).getDocuments(userId) as Promise<any[]>,
  });

  const { data: assignedAssets = [], isLoading: assetsLoading } = useQuery({
    queryKey: ['user-assets', userId],
    queryFn: () => r<any[]>(api.get(`/assets/users/${userId}/allocations`)),
    enabled: canSeeAssets && !!userId,
    // Assets are one company-wide record: always the server's latest, never an earlier copy.
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
  // Asset tickets the person raised, with where each one is (Requested assets).
  const { data: requestedAssets = [] } = useQuery({
    queryKey: ['user-asset-requests', userId],
    queryFn: () => r<RequestedAsset[]>(api.get(`/asset-tickets/users/${userId}`)),
    enabled: canSeeAssets && !!userId,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
  const { data: pastAssets = [] } = useQuery({
    queryKey: ['user-asset-history', userId],
    queryFn: () => r<any[]>(api.get(`/assets/users/${userId}/asset-history`)),
    enabled: canSeeAssets && !!userId,
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (data: any) => (usersApi as any).updateProfile(userId, data),
    onSuccess: () => {
      toast.success('Profile updated!');
      qc.invalidateQueries({ queryKey: ['user-profile', userId] });
      qc.invalidateQueries({ queryKey: ['users'] });
      setEditingTab(null);
    },
    onError: (e: any) => toast.error(e?.message || 'Update failed'),
  });

  // ── Personal details: Request changes / Initiate correction pop-up ──
  const [personalOpen, setPersonalOpen] = useState(false);
  const [personalForm, setPersonalForm] = useState<any>({});
  const [personalChangeReason, setPersonalChangeReason] = useState('');
  const [personalChangeFiles, setPersonalChangeFiles] = useState<File[]>([]);
  const openPersonal = () => {
    const seed: Record<string, any> = {};
    for (const field of PERSONAL_FIELDS) seed[field] = field === 'dateOfBirth' ? dateInput(profile?.[field]) : (profile?.[field] ?? '');
    setPersonalForm(seed);
    setPersonalChangeReason('');
    setPersonalChangeFiles([]);
    setPersonalOpen(true);
  };
  const personalRequestMutation = useMutation({
    mutationFn: async () => {
      const comparable = (field: string, value: any) => {
        if (value === null || value === undefined || value === '') return null;
        return field === 'dateOfBirth' ? new Date(value).toISOString().slice(0, 10) : String(value).trim();
      };
      const changes = PERSONAL_FIELDS.filter((field) => comparable(field, personalForm[field]) !== comparable(field, profile?.[field]))
        .map((field) => ({ field, newValue: comparable(field, personalForm[field]) }));
      if (!changes.length) throw new Error('No official personal details changed');
      if (!personalChangeReason.trim()) throw new Error('A reason is required');
      const needsEvidence = changes.some((change) => ['legalName', 'dateOfBirth'].includes(change.field));
      if (needsEvidence && personalChangeFiles.length === 0) throw new Error('Attach evidence for legal-name or date-of-birth corrections');
      const supportingDocumentIds: string[] = [];
      for (const file of personalChangeFiles) {
        if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
          throw new Error('Evidence must be PDF, JPG or PNG and no larger than 5 MB');
        }
        const uploaded = await usersApi.uploadDocument(userId, file, 'Personal Information Change Evidence') as any;
        if (uploaded?.document?.id) supportingDocumentIds.push(uploaded.document.id);
      }
      return changeRequestsApi.createPersonalInformation(userId, { changes, reason: personalChangeReason.trim(), supportingDocumentIds });
    },
    onSuccess: () => {
      toast.success(isOwnProfile ? 'Request submitted for HR review' : 'Correction sent for employee confirmation');
      setPersonalOpen(false); setPersonalChangeReason(''); setPersonalChangeFiles([]);
    },
    onError: (error: any) => toast.error(error?.message ?? 'Correction request failed'),
  });

  // Admin Correction — separate from the Personal details request. Email there is
  // read-only; this is the deliberate, audited path for fixing a login email/user id.
  const [correctionEmail, setCorrectionEmail] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');

  const adminCorrectionMutation = useMutation({
    mutationFn: () => (usersApi as any).adminCorrectEmail(userId, correctionEmail.trim(), correctionReason.trim()),
    onSuccess: () => {
      toast.success('Login email corrected');
      qc.invalidateQueries({ queryKey: ['user-profile', userId] });
      qc.invalidateQueries({ queryKey: ['users'] });
      setCorrectionEmail('');
      setCorrectionReason('');
    },
    onError: (e: any) => toast.error(e?.message || 'Could not correct email'),
  });

  const handleSaveCorrection = async () => {
    const ok = await confirm({
      title: 'Change login email?',
      message: 'This will change the user’s login email. Internal user ID will not change.',
      confirmLabel: 'Change email',
      tone: 'primary',
    });
    if (ok) adminCorrectionMutation.mutate();
  };

  // ── Reset password (decision 7): PUT /users/:id/reset-password, Admin / Super Admin ──
  const [resetOpen, setResetOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const resetMutation = useMutation({
    mutationFn: () => (usersApi as any).resetPassword(userId, newPassword) as Promise<{ message?: string }>,
    onSuccess: (out) => {
      toast.success(out?.message ?? 'Password reset successfully');
      setResetOpen(false);
      setNewPassword('');
    },
    onError: (e: any) => {
      const detail = e?.response?.data?.message ?? e?.message;
      toast.error(typeof detail === 'string' && detail.length < 200 ? detail : 'The password could not be reset.');
    },
  });
  const submitReset = () => {
    if (newPassword.length < 8 || newPassword.length > 128 || newPassword.trim().length === 0) {
      toast.error('Password must be between 8 and 128 characters and cannot be blank.');
      return;
    }
    resetMutation.mutate();
  };

  const startEdit = (tab: TabId) => {
    setFormData({ ...profile });
    setEditingTab(tab);
  };

  const handleDocumentUpload = async (docType: string, file: File) => {
    if (file.size > 5 * 1024 * 1024) { toast.error('Max 5MB'); return; }
    setUploading(docType);
    try {
      await (usersApi as any).uploadDocument(userId, file, docType);
      toast.success('Document uploaded!');
      refetchDocs();
    } catch { toast.error('Upload failed'); }
    finally { setUploading(null); }
  };

  const handleVerifyDoc = async (docId: string, status: 'VERIFIED' | 'REJECTED', reason?: string) => {
    try {
      await (usersApi as any).verifyDocument(userId, docId, status, reason);
      toast.success(status === 'VERIFIED' ? 'Document verified!' : 'Document rejected');
      refetchDocs();
      return true;
    } catch { toast.error('Failed'); return false; }
  };

  const [rejecting, setRejecting] = useState<{ id: string; label: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('Document unclear');
  const [rejectBusy, setRejectBusy] = useState(false);
  const submitReject = async () => {
    if (!rejecting || !rejectReason.trim()) return;
    setRejectBusy(true);
    const ok = await handleVerifyDoc(rejecting.id, 'REJECTED', rejectReason.trim());
    setRejectBusy(false);
    if (ok) setRejecting(null);
  };

  const handleDeleteDoc = async (docId: string, label: string, fileName?: string) => {
    const ok = await confirm({
      title: 'Delete this document?',
      message: `${label}${fileName ? ` · ${fileName}` : ''} will be removed from this profile.`,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      await (usersApi as any).deleteDocument(userId, docId);
      toast.success('Document deleted');
      refetchDocs();
    } catch { toast.error('Failed to delete document'); }
  };

  // HR notes and Verification: their own fields, editable without Edit in another tab.
  const [hrNotes, setHrNotes] = useState<string | null>(null);
  const [verification, setVerification] = useState<{ verificationStatus?: string; verifiedBy?: string; verificationDate?: string }>({});

  const breadcrumbs = useMemo(() => {
    if (fromContext === 'department' && deptId && deptName) {
      return [
        { label: 'Departments', href: '/departments' },
        { label: deptName, href: `/departments/${deptId}` },
        { label: profile?.name || 'Profile', href: null },
      ];
    }
    return [
      { label: 'Users & Roles', href: '/users' },
      { label: profile?.name || 'Profile', href: null },
    ];
  }, [fromContext, deptId, deptName, profile]);
  // Where Back goes: the department it was opened from, else Users & Roles.
  const backTo = breadcrumbs[breadcrumbs.length - 2];
  // The error card below carries its own Back, so the shared row stays empty then.
  usePageCrumbs(isError || (!isLoading && !profile) ? null : breadcrumbs.map((crumb) => ({ label: crumb.label, href: crumb.href ?? undefined })));

  const visible = (id: TabId) => {
    if (id === 'payroll') return canSeePayroll;
    if (id === 'assets') return canSeeAssets;
    if (id === 'account') return canSeeAccess;
    if (id === 'transfers') return canSeeTransfers;
    return true;
  };
  const requested = TAB_ALIASES[searchParams.get('tab') ?? ''] ?? 'personal';
  const activeTab: TabId = visible(requested) ? requested : 'personal';

  /** The tab lives in the URL (?tab=), replaced in place so Back leaves the page. */
  const selectTab = useCallback((id: TabId) => {
    const next = new URLSearchParams(window.location.search);
    next.set('tab', id);
    window.history.replaceState(null, '', `${pathname}?${next.toString()}`);
  }, [pathname]);

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="text-[var(--text-secondary)]">Loading profile...</div>
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <div className="flex h-80 flex-col items-center justify-center gap-3 text-center">
        <AlertCircle size={40} className="text-[var(--danger-text)]" />
        <h3 className="text-[16px] font-bold text-[var(--text-primary)]">Profile Access Restricted</h3>
        <p className="max-w-sm text-[14px] text-[var(--text-secondary)]">
          You might not have permission to view this user&apos;s profile, or the user does not exist.
        </p>
        <BackButton to={backTo.label} href={backTo.href ?? '/users'} />
      </div>
    );
  }

  const roleName = profile?.role?.name ?? '';
  const isProfileActive = profile?.isActive !== false;
  const initials = profile?.name?.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2) || '?';
  const editMode = editingTab !== null && editingTab === activeTab;

  const toggleActive = async () => {
    const name = profile?.name ?? 'this user';
    const ok = isProfileActive
      ? await confirm({
        title: `Deactivate ${name}?`,
        message: <div className="space-y-2"><p>{name} will lose login access and be hidden from active workflows.</p><p>Historical tickets, comments, work sessions, leave records, and audit logs will be preserved.</p></div>,
        confirmLabel: 'Deactivate',
      })
      : await confirm({ title: `Activate ${name}?`, confirmLabel: 'Activate', tone: 'primary' });
    // Through the ACCOUNT route, not the profile one. The profile save is
    // whitelisted to profile columns and drops isActive silently. Activating
    // here also records the lifecycle transition, so a previously archived
    // account genuinely comes back.
    if (ok) accessMutation.mutate({ isActive: !isProfileActive });
  };

  /** Title row with the tab's own Edit → Save + Cancel. */
  const editBar = (tab: TabId, title: string, onSave: () => void, saving: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className={titleCls}>{title}</h2>
      <div className="flex flex-wrap items-center gap-2">
        {editMode ? (
          <>
            <button type="button" onClick={() => setEditingTab(null)} className={peopleBtn.outline}>Cancel</button>
            <button type="button" onClick={onSave} disabled={saving} className={peopleBtn.primary}><Check size={14} /> {saving ? 'Saving…' : 'Save'}</button>
          </>
        ) : (
          <button type="button" onClick={() => (tab === 'account' ? startAccessEdit() : startEdit(tab))} className={peopleBtn.outline}><Edit2 size={14} /> Edit</button>
        )}
      </div>
    </div>
  );

  return (
    <ProfileFormContext.Provider value={{ editMode, formData, setFormData, profile }}>
      <div className="apex-green-section max-w-5xl space-y-3 text-[var(--text-primary)]">

        {/* Header */}
        <div className="apex-profile-hero relative overflow-hidden rounded-[20px] border p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="relative flex-shrink-0">
                {profile?.photoUrl ? (
                  <img src={profile.photoUrl} alt={`${profile?.name} profile photo`} className="h-[72px] w-[72px] rounded-full border-2 border-white object-cover" />
                ) : (
                  <span className="ui-initials-light flex h-[72px] w-[72px] items-center justify-center rounded-full text-[24px] font-bold" aria-label={`${profile?.name} initials`}>
                    {initials}
                  </span>
                )}
                <span
                  className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white"
                  style={{ backgroundColor: isProfileActive ? 'var(--color-success)' : 'var(--color-danger)' }}
                  title={isProfileActive ? 'Active' : 'Inactive'}
                  aria-label={isProfileActive ? 'Active user' : 'Inactive user'}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h1 className="text-[28px] font-bold leading-9 text-white">{profile?.name}</h1>
                {(profile?.employeeId || canEditAll) && (
                  <p className="flex items-center gap-2 text-[14px] text-white/90">EMP ID: {profile?.employeeId || 'not set'}
                    {canEditAll && <button type="button" onClick={() => setChangingId(true)} className="inline-flex h-6 items-center rounded-[8px] border border-white/50 px-2 text-[12px] font-semibold text-white hover:bg-white/10">Change</button>}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  {roleName && <RoleBadge role={roleName} isHR={!!(profile as any)?.isHR} />}
                  {profile?.department?.name && (
                    <span className="inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-bold" style={{ background: '#FFFFFF', color: 'var(--apex-ink, #0A1B42)' }}>
                      <Building2 size={12} aria-hidden="true" />
                      {profile.department.name}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {canEditAccess && !isOwnProfile && (
              <button
                type="button"
                onClick={toggleActive}
                disabled={accessMutation.isPending}
                className={isProfileActive ? peopleBtn.softDanger : `${peopleBtn.primary} ring-1 ring-white/60`}
              >
                {isProfileActive ? 'Deactivate' : 'Activate'}
              </button>
            )}
          </div>
        </div>

        {/* Tabs and content in one box */}
        <section className="space-y-5 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 sm:p-6">
          <div role="tablist" aria-label="Profile sections" className="inv-chips flex-wrap">
            {TABS.filter((t) => visible(t.id)).map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => selectTab(tab.id)} className="inv-chip">
                {tab.label}
              </button>
            ))}
          </div>

          {/* Personal details */}
          {activeTab === 'personal' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className={titleCls}>Personal details</h2>
                {(canEditAll || isOwnProfile) && (
                  <button type="button" onClick={openPersonal} className={peopleBtn.outline}>
                    <Edit2 size={14} /> {isOwnProfile ? 'Request changes' : 'Initiate correction'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <ReadOnly label="Legal name" value={profile?.legalName} />
                <ReadOnly label="Official login email" value={profile?.email} />
                <ReadOnly label="Phone" value={profile?.phone} />
                <ReadOnly label="Personal email" value={profile?.personalEmail} />
                <ReadOnly label="Date of birth" value={fmtFieldDate(profile?.dateOfBirth)} />
                <ReadOnly label="Gender" value={profile?.gender} />
                <ReadOnly label="Blood group" value={profile?.bloodGroup} />
                <ReadOnly label="Location" value={profile?.userLocation} />
                <ReadOnly label="Current address" value={profile?.currentAddress} full />
                <ReadOnly label="Permanent address" value={profile?.permanentAddress} full />
                <ReadOnly label="Emergency contact name" value={profile?.emergencyName} />
                <ReadOnly label="Emergency contact number" value={profile?.emergencyPhone} />
                <ReadOnly label="Relationship" value={profile?.emergencyRelation} />
              </div>

              {/* Admin correction — ADMIN/SUPER_ADMIN only (HR must not get this).
                  The deliberate, audited path for fixing a login email.
                  Internal user ID never changes. */}
              {isAdmin && (
                <div className={boxCls}>
                  <div>
                    <p className="text-[16px] font-bold text-[var(--text-primary)]">Admin correction<Tip text="Correct login email/user id. Internal user ID will not change." /></p>
                    <p className="text-[12px] text-[var(--text-secondary)]">Correct login email/user id. Internal user ID will not change.</p>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <ReadOnly label="Current login email" value={profile?.email} />
                    <div>
                      <label className={labelCls} htmlFor="admin-correction-email">New login email</label>
                      <input id="admin-correction-email" type="email" value={correctionEmail} onChange={(e) => setCorrectionEmail(e.target.value)} placeholder="new.email@company.com" className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="admin-correction-reason">Reason for correction *</label>
                      <input id="admin-correction-reason" value={correctionReason} onChange={(e) => setCorrectionReason(e.target.value)} placeholder="e.g. Typo in original email — should be mahendra@technoedgels.com" className={inputCls} />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveCorrection}
                      disabled={adminCorrectionMutation.isPending || !correctionEmail.trim() || !correctionReason.trim()}
                      className={peopleBtn.primary}
                    >
                      <Check size={14} /> {adminCorrectionMutation.isPending ? 'Saving…' : 'Save correction'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Employment */}
          {activeTab === 'employment' && (
            <div className="space-y-5">
              {canEditAll
                ? editBar('employment', 'Employment', () => { const problem = endDateProblem(formData); if (problem) { toast.error(problem); return; } updateMutation.mutate(formData); }, updateMutation.isPending)
                : <h2 className={titleCls}>Employment</h2>}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Field label="Employee ID *" field="employeeId" readOnly />
                <ReadOnly label="Company" value="TechnoEdge Learning Solutions" />
                <ReadOnly label={<>Department *<Tip text="Changed through Account & access or a transfer." /></>} value={profile?.department?.name} />
                <Field label="Designation *" field="designation" readOnly={!canEditAll} />
                <SelectField label="Employment type *" field="employmentType" options={['Full-time', 'Part-time', 'Contract', 'Intern', 'Unpaid intern', 'Consultant']} readOnly={!canEditAll} />
                <SelectField label="Work mode *" field="workMode" options={['Office', 'Remote', 'Hybrid']} readOnly={!canEditAll} />
                <Field label="Joining date *" field="joiningDate" type="date" readOnly={!canEditAll} />
                <Field label={<>Internship joining date<Tip text="Only for someone who started as an intern. Enter the day they became an employee in Joining date. Before that day they have an intern's leave, and after it an employee's." /></>} field="internshipStartedOn" type="date" readOnly={!canEditAll} empty={NOT_RECORDED} />
                <Field label="Probation period" field="probationPeriod" readOnly={!canEditAll} />
                <Field label={<>Probation ends<Tip text="Entered by HR. There is no automatic default; until entered it is Not recorded." /></>} field="probationEndsOn" type="date" readOnly={!canEditAll} empty={NOT_RECORDED} />
                <Field label={<>Contract or internship ends<Tip text="Entered by HR for interns and contract staff. Until entered it is Not recorded." /></>} field="contractEndsOn" type="date" readOnly={!canEditAll} empty={NOT_RECORDED} />
                <Field label={<>Last working day<Tip text="For someone who has left. Save this before you deactivate them, so attendance stops on this day." /></>} field="lastWorkingDate" type="date" readOnly={!canEditAll} empty={NOT_RECORDED} />
                <Field label="Reporting manager *" field="reportingManager" readOnly={!canEditAll} />
                <Field label="Team lead" field="teamLeadName" readOnly={!canEditAll} />
                <Field label="Work location" field="workLocation" readOnly={!canEditAll} />
                <Field label="Shift timing" field="shiftTiming" readOnly={!canEditAll} />
              </div>
            </div>
          )}

          {/* Account & access */}
          {activeTab === 'account' && (
            <div className="space-y-5">
              {/* Authority editing is administrators only -- narrower than the
                  rest of the profile. HR and the person read it. */}
              {canEditAccess && !isOwnProfile
                ? editBar('account', 'Account & access', saveAccess, accessMutation.isPending)
                : <h2 className={titleCls}>Account &amp; access</h2>}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <ReadOnly label="Login email *" value={profile?.email} />
                <div>
                  <label className={labelCls}>Password</label>
                  {/* The server allows Admin and Super Admin to reset a password. */}
                  {canEditAccess ? (
                    <button type="button" onClick={() => { setNewPassword(''); setResetOpen(true); }} className={`${peopleBtn.outline} w-full`}>
                      <KeyRound size={14} /> Reset password
                    </button>
                  ) : (
                    <div className={readCls}>••••••••</div>
                  )}
                </div>

                {/* Base role and HR authority are two separate facts. There is no
                    HR role in the canonical ladder; the flag is what grants the HR
                    permission set, and ADMIN + HR is the HR ADMIN. */}
                <div>
                  <label className={labelCls}>Base role *</label>
                  {editMode ? (
                    <Select value={accessForm.roleId ?? ''} onChange={(e) => setAccessForm((f: any) => ({ ...f, roleId: e.target.value }))} className="w-full" triggerClassName={inputCls}>
                      {(Array.isArray(roleOptions) ? roleOptions : []).map((role: any) => (
                        <option key={role.id} value={role.id}>{role.name}</option>
                      ))}
                    </Select>
                  ) : (
                    <div className={readCls}>{roleName ? <RoleBadge role={roleName} /> : NOT_SET}</div>
                  )}
                </div>

                <div>
                  <label className={labelCls}>HR authority<Tip text="Company-wide attendance, corrections, payroll and month close" /></label>
                  {editMode ? (
                    <label
                      className="flex min-h-10 w-full items-start gap-2.5 rounded-[12px] border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 py-2"
                      style={{ cursor: accessIsSuperAdmin ? 'not-allowed' : 'pointer', opacity: accessIsSuperAdmin ? 0.55 : 1 }}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-[var(--accent)]"
                        checked={!!accessForm.isHR && !accessIsSuperAdmin}
                        disabled={accessIsSuperAdmin}
                        onChange={(e) => setAccessForm((f: any) => ({ ...f, isHR: e.target.checked }))}
                      />
                      <span className="text-[14px] text-[var(--text-primary)]">
                        {accessIsSuperAdmin ? 'Not available for Super Admin' : 'Company-wide attendance, corrections, payroll and month close'}
                      </span>
                    </label>
                  ) : (
                    <div className={readCls}>{(profile as any)?.isHR ? <Pill tone="blue">Enabled</Pill> : <Pill tone="grey">Not enabled</Pill>}</div>
                  )}
                </div>

                <div>
                  <label className={labelCls}>Account status *</label>
                  {editMode ? (
                    <Select value={accessForm.isActive ? 'active' : 'inactive'} onChange={(e) => setAccessForm((f: any) => ({ ...f, isActive: e.target.value === 'active' }))} className="w-full" triggerClassName={inputCls}>
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </Select>
                  ) : (
                    <div className={readCls}>{profile?.isActive === false ? <Pill tone="red">Inactive</Pill> : <Pill tone="green">Active</Pill>}</div>
                  )}
                </div>

                <div>
                  <label className={labelCls}>Department</label>
                  {editMode ? (
                    <SearchableSelect value={accessForm.departmentId ?? ''} onChange={(e) => setAccessForm((f: any) => ({ ...f, departmentId: e.target.value }))} className="w-full" triggerClassName={inputCls} searchPlaceholder="Type a department…">
                      <option value="">None</option>
                      {(Array.isArray(departmentOptions) ? departmentOptions : []).map((d: any) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </SearchableSelect>
                  ) : (
                    <div className={readCls}>{profile?.department?.name || 'Not assigned'}</div>
                  )}
                </div>

                <ReadOnly label="Last active" value={profile?.lastActiveAt ? new Date(profile.lastActiveAt).toLocaleString() : 'Never'} />
              </div>
              {/* Sales CRM access (was in the list's Edit pop-up): saves on its own. Admins only, never on your own profile. */}
              {crmSlot && isAdmin && !isOwnProfile && (
                <div className="rounded-[14px] border border-[var(--border-primary)] p-3">{crmSlot(userId)}</div>
              )}
            </div>
          )}

          {/* Payroll & statutory */}
          {activeTab === 'payroll' && canSeePayroll && (
            <div className="space-y-5">
              {isOwnProfile && (
                <div className="ui-tone-yellow flex items-center gap-2 rounded-[12px] border px-3 py-2 text-[12px] font-semibold">
                  <Info size={14} aria-hidden="true" /> Sensitive data is partially hidden for security
                </div>
              )}
              {canEditAll
                ? editBar('payroll', 'Payroll & statutory', () => updateMutation.mutate(formData), updateMutation.isPending)
                : <h2 className={titleCls}>Payroll &amp; statutory</h2>}

              <div className={boxCls}>
                <p className="text-[16px] font-bold">Salary</p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <Field label="CTC annual *" field="ctcAnnual" readOnly={isOwnProfile} />
                  <Field label="Basic salary annual *" field="basicSalary" readOnly={isOwnProfile} />
                  <Field label="Salary structure *" field="salaryStructure" readOnly={isOwnProfile} />
                </div>
              </div>

              <div className={boxCls}>
                <p className="text-[16px] font-bold">Bank</p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <Field label="Bank name *" field="bankName" readOnly={isOwnProfile} />
                  <ReadOnly label="Account number *" value={profile?.accountNumber} />
                  <Field label="IFSC code *" field="ifscCode" readOnly={isOwnProfile} />
                  <Field label="Account holder name *" field="accountHolderName" readOnly={isOwnProfile} />
                  <SelectField label="Payment mode *" field="paymentMode" options={['NEFT', 'IMPS', 'RTGS', 'Cheque']} readOnly={isOwnProfile} />
                </div>
              </div>

              <div className={boxCls}>
                <p className="text-[16px] font-bold">Statutory</p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <ReadOnly label="PAN number *" value={profile?.panNumber} />
                  <ReadOnly label="Aadhaar number *" value={profile?.aadhaarNumber} />
                  <Field label="UAN number" field="uanNumber" readOnly={isOwnProfile} />
                  <div>
                    <span className={labelCls}>Applies</span>
                    <div className="flex min-h-10 flex-wrap items-center gap-4">
                      {[
                        { field: 'pfApplicable', label: 'PF applicable' },
                        { field: 'esicApplicable', label: 'ESIC applicable' },
                        { field: 'professionalTax', label: 'Professional tax' },
                      ].map(({ field, label }) => (
                        <label key={field} className="flex cursor-pointer items-center gap-2 text-[14px]">
                          <input
                            type="checkbox"
                            checked={editMode ? (formData[field] ?? false) : (profile?.[field] ?? false)}
                            onChange={editMode ? (e) => setFormData((f: any) => ({ ...f, [field]: e.target.checked })) : undefined}
                            disabled={!editMode || isOwnProfile}
                            className="h-4 w-4 accent-[var(--accent)]"
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <SelectField label="Tax regime" field="taxRegime" options={['Old Regime', 'New Regime']} readOnly={isOwnProfile} />
                </div>
              </div>
            </div>
          )}

          {/* Documents */}
          {activeTab === 'documents' && (
            <div className="space-y-5">
              <h2 className={titleCls}>Documents</h2>
              <div className="grid gap-2">
                {DOCUMENT_TYPES.map(({ type, label, Icon }) => {
                  const uploaded = Array.isArray(documents) ? documents.find((d: any) => d.documentType === type) : null;
                  const status: { tone: PillTone; text: string } = !uploaded ? { tone: 'grey', text: 'Missing' }
                    : uploaded.verificationStatus === 'VERIFIED' ? { tone: 'green', text: 'Verified' }
                      : uploaded.verificationStatus === 'REJECTED' ? { tone: 'red', text: 'Rejected' }
                        : { tone: 'yellow', text: 'Pending review' };
                  const fileLine = uploaded ? [uploaded.fileName, fmtSize(uploaded.fileSize)].filter(Boolean).join(' · ') : 'Not uploaded';
                  return (
                    <div key={type} className="flex flex-wrap items-center gap-3 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3.5 py-2.5">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[var(--accent-subtle)] text-[var(--accent-text)]"><Icon size={18} aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-bold">{label}</span>
                        <span className="block truncate text-[12px] text-[var(--text-secondary)]">{fileLine}</span>
                      </span>
                      <span className="w-[130px] shrink-0"><Pill tone={status.tone}>{status.text}</Pill></span>
                      <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:min-w-[300px]">
                        {uploaded ? (
                          <>
                            <a href={uploaded.fileUrl} target="_blank" rel="noreferrer" className={`${peopleBtn.outline} ${peopleBtn.small}`}><Eye size={14} /> View</a>
                            {canEditAll && uploaded.verificationStatus !== 'VERIFIED' && (
                              <button type="button" onClick={() => handleVerifyDoc(uploaded.id, 'VERIFIED')} className={`${peopleBtn.outline} ${peopleBtn.small}`}><Check size={14} /> Verify</button>
                            )}
                            {canEditAll && uploaded.verificationStatus !== 'REJECTED' && (
                              <button type="button" onClick={() => { setRejectReason('Document unclear'); setRejecting({ id: uploaded.id, label }); }} className={`${peopleBtn.softDanger} ${peopleBtn.small}`}>Reject</button>
                            )}
                            {canEditAll && (
                              <IconAction danger label={`Delete ${label}`} onClick={() => handleDeleteDoc(uploaded.id, label, uploaded.fileName)}><Trash2 size={14} /></IconAction>
                            )}
                          </>
                        ) : (isOwnProfile || canEditAll) ? (
                          <label className={`${peopleBtn.primary} ${peopleBtn.small} cursor-pointer`}>
                            <Upload size={14} />
                            {uploading === type ? 'Uploading…' : 'Upload'}
                            <input
                              type="file"
                              className="hidden"
                              accept="image/*,.pdf"
                              disabled={uploading === type}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) handleDocumentUpload(type, file);
                              }}
                            />
                          </label>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* HR notes — visible to HR/ADMIN/SUPER_ADMIN only */}
              {canEditAll && (
                <div className={boxCls}>
                  <p className="text-[16px] font-bold">HR notes (internal)</p>
                  <textarea
                    value={hrNotes ?? profile?.hrNotes ?? ''}
                    onChange={(e) => setHrNotes(e.target.value)}
                    placeholder="Internal notes about this employee..."
                    className={`${textareaCls} min-h-[100px]`}
                  />
                  <div className="flex justify-end">
                    <button type="button" onClick={() => updateMutation.mutate({ hrNotes: hrNotes ?? profile?.hrNotes ?? '' })} disabled={updateMutation.isPending} className={peopleBtn.primary}>
                      <Check size={14} /> Save notes
                    </button>
                  </div>
                </div>
              )}

              {/* Verification — editable here without turning on Edit in another tab */}
              {canEditAll && (
                <div className={boxCls}>
                  <p className="text-[16px] font-bold">Verification</p>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div>
                      <label className={labelCls} htmlFor="verification-status">Verification status</label>
                      <Select id="verification-status" value={verification.verificationStatus ?? profile?.verificationStatus ?? ''} onChange={(e) => setVerification((v) => ({ ...v, verificationStatus: e.target.value }))} className="w-full" triggerClassName={inputCls}>
                        <option value="">Select...</option>
                        {['Pending', 'In Progress', 'Verified', 'Rejected'].map((o) => <option key={o} value={o}>{o}</option>)}
                      </Select>
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="verified-by">Verified by</label>
                      <input id="verified-by" value={verification.verifiedBy ?? profile?.verifiedBy ?? ''} onChange={(e) => setVerification((v) => ({ ...v, verifiedBy: e.target.value }))} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="verification-date">Verification date</label>
                      <input id="verification-date" type="date" value={dateInput(verification.verificationDate ?? profile?.verificationDate)} onChange={(e) => setVerification((v) => ({ ...v, verificationDate: e.target.value }))} className={inputCls} />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => updateMutation.mutate({
                        verificationStatus: verification.verificationStatus ?? profile?.verificationStatus,
                        verifiedBy: verification.verifiedBy ?? profile?.verifiedBy,
                        verificationDate: verification.verificationDate ?? profile?.verificationDate,
                      })}
                      disabled={updateMutation.isPending}
                      className={peopleBtn.primary}
                    >
                      <Check size={14} /> Save verification
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Assets */}
          {activeTab === 'assets' && canSeeAssets && (
            <div className="space-y-6">
              <h2 className={titleCls}>Assets</h2>
              {requestedAssets.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[16px] font-bold">Requested assets</h3>
                    <span className="ui-pill ui-tone-blue">{requestedAssets.filter((request) => request.status.state === 'OPEN').length} open</span>
                  </div>
                  <div className="overflow-x-auto rounded-[14px] border border-[var(--border-primary)]">
                    <table className="w-full min-w-[640px] text-[14px]">
                      <thead className="bg-[var(--surface-sunken)] text-left text-[12px] text-[var(--text-secondary)]">
                        <tr>
                          <th scope="col" className="px-4 py-2.5 font-semibold">Ticket</th>
                          <th scope="col" className="px-4 py-2.5 font-semibold">Request</th>
                          <th scope="col" className="px-4 py-2.5 font-semibold">Assets</th>
                          <th scope="col" className="px-4 py-2.5 font-semibold">Raised</th>
                          <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {requestedAssets.map((request) => (
                          <tr key={request.id} className="hover:bg-[var(--surface-sunken)]">
                            <td className="px-4 py-2.5 font-semibold tabular-nums">
                              {request.ticketId ? <Link href={`/tickets/${request.ticketId}`} className="text-[var(--accent-text)] hover:underline">{request.code}</Link> : request.code}
                            </td>
                            <td className="px-4 py-2.5">{request.kindLabel}</td>
                            <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                              {request.items.map((item, index) => (
                                <span key={index} className={`block ${item.given === false ? 'line-through opacity-60' : ''}`}>{item.text}{item.extra ? ' · added later' : ''}</span>
                              ))}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-[var(--text-secondary)]">{fmtAssetDate(request.createdAt)}</td>
                            <td className="px-4 py-2.5"><Pill tone={REQUEST_TONE[request.status.state] ?? 'blue'}>{request.status.label}</Pill></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[16px] font-bold">Assigned assets</h3>
                    {!assetsLoading && <span className="ui-pill border-[var(--accent-border)] bg-[var(--accent-subtle)] text-[var(--accent-text)]">{assignedAssets.length} active</span>}
                  </div>
                  <p className="mt-1 text-[14px] text-[var(--text-secondary)]">Assets currently allocated to {isOwnProfile ? 'you' : profile?.name}.</p>
                </div>
                {assetsLoading ? (
                  <div className="h-40 animate-pulse rounded-[14px] bg-[var(--surface-sunken)]" />
                ) : assignedAssets.length === 0 ? (
                  <div className="rounded-[14px] border border-[var(--border-primary)] py-12 text-center">
                    <Package className="mx-auto mb-3 h-9 w-9 text-[var(--text-tertiary)]" />
                    <p className="font-semibold">No assets currently assigned</p>
                    <p className="mt-1 text-[14px] text-[var(--text-secondary)]">New allocations will appear here automatically.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {assignedAssets.map((allocation: any) => (
                      <button
                        key={allocation.id}
                        type="button"
                        onClick={() => setSelectedAsset(allocation)}
                        className="grid gap-1.5 rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3 text-left transition hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <span className="flex items-center gap-2">
                          <Package size={18} className="text-[var(--accent-text)]" aria-hidden="true" />
                          <span className="rounded-[6px] border border-[var(--border-primary)] bg-[var(--surface-sunken)] px-1.5 font-mono text-[12px] font-bold">{allocation.asset?.assetCode ?? 'NO ID'}</span>
                          <b className="text-[14px]">{allocation.asset?.assetType?.name ?? 'Asset'}</b>
                        </span>
                        <span className="text-[14px] text-[var(--text-secondary)]">{allocation.asset?.brandModel || 'Brand / model not recorded'}</span>
                        <span className="flex items-center justify-between text-[12px]">
                          <span className="text-[var(--text-secondary)]">Issued {fmtAssetDate(allocation.fromDate)}</span>
                          <b className="text-[var(--accent-text)]">View details</b>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Returned assets stay on the profile, including for inactive and archived people. */}
              {pastAssets.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[16px] font-bold">Past assets</h3>
                  <p className="text-[14px] text-[var(--text-secondary)]">Assets {isOwnProfile ? 'you' : profile?.name} returned.</p>
                  <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-[12px] border border-[var(--border-primary)]">
                    {pastAssets.map((allocation: any) => (
                      <li key={allocation.id}>
                        <button type="button" onClick={() => setSelectedAsset(allocation)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-[14px] hover:bg-[var(--surface-sunken)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
                          <span className="font-mono text-[12px] font-bold">{allocation.asset?.assetCode ?? 'NO ID'}</span>
                          <span>{allocation.asset?.assetType?.name ?? 'Asset'}</span>
                          <span className="text-[var(--text-secondary)]">{allocation.asset?.brandModel || ''}</span>
                          <span className="ml-auto text-[12px] tabular-nums text-[var(--text-secondary)]">{fmtAssetDate(allocation.fromDate)} – {allocation.toDate ? fmtAssetDate(allocation.toDate) : 'date not recorded'}{allocation.conditionAtReturn ? ` · ${allocation.conditionAtReturn}` : ''}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}


          {/* Transfers & exit — composed at the route (platforms may not import frontend). */}
          {activeTab === 'transfers' && canSeeTransfers && transitionsSlot}
        </section>

        {changingId && <ChangeEmployeeIdDialog userId={userId} name={profile?.name ?? ''} current={profile?.employeeId ?? null}
          onClose={() => setChangingId(false)}
          onDone={() => { setChangingId(false); qc.invalidateQueries({ queryKey: ['user-profile', userId] }); qc.invalidateQueries({ queryKey: ['users'] }); }} />}

        {personalOpen && (
          <PeoplePopup
            title={isOwnProfile ? 'Request changes' : 'Initiate correction'}
            subtitle={isOwnProfile ? undefined : `${profile?.name} confirms the change before it is saved.`}
            icon={<Edit2 size={18} />}
            width={640}
            busy={personalRequestMutation.isPending}
            onClose={() => setPersonalOpen(false)}
            labelledBy="personal-change-title"
            footer={<>
              <button type="button" onClick={() => setPersonalOpen(false)} disabled={personalRequestMutation.isPending} className={peopleBtn.outline}>Cancel</button>
              <button type="button" onClick={() => personalRequestMutation.mutate()} disabled={personalRequestMutation.isPending} className={peopleBtn.primary}>
                <Send size={14} /> {personalRequestMutation.isPending ? 'Submitting…' : (isOwnProfile ? 'Submit for HR review' : 'Send for employee confirmation')}
              </button>
            </>}
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {([
                ['legalName', 'Legal name', 'text'], ['phone', 'Phone', 'tel'], ['personalEmail', 'Personal email', 'email'], ['dateOfBirth', 'Date of birth', 'date'],
              ] as const).map(([field, label, type]) => (
                <div key={field}>
                  <label className={labelCls} htmlFor={`pc-${field}`}>{label}</label>
                  <input id={`pc-${field}`} type={type} value={personalForm[field] ?? ''} onChange={(e) => setPersonalForm((f: any) => ({ ...f, [field]: e.target.value }))} className={inputCls} />
                </div>
              ))}
              {([['gender', 'Gender', GENDERS], ['bloodGroup', 'Blood group', BLOOD_GROUPS]] as const).map(([field, label, options]) => (
                <div key={field}>
                  <label className={labelCls} htmlFor={`pc-${field}`}>{label}</label>
                  <Select id={`pc-${field}`} value={personalForm[field] ?? ''} onChange={(e) => setPersonalForm((f: any) => ({ ...f, [field]: e.target.value }))} className="w-full" triggerClassName={inputCls}>
                    <option value="">Select...</option>
                    {options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </Select>
                </div>
              ))}
              {([['currentAddress', 'Current address'], ['permanentAddress', 'Permanent address']] as const).map(([field, label]) => (
                <div key={field} className="md:col-span-2">
                  <label className={labelCls} htmlFor={`pc-${field}`}>{label}</label>
                  <textarea id={`pc-${field}`} value={personalForm[field] ?? ''} onChange={(e) => setPersonalForm((f: any) => ({ ...f, [field]: e.target.value }))} className={textareaCls} />
                </div>
              ))}
              {([['emergencyName', 'Emergency contact name', 'text'], ['emergencyPhone', 'Emergency contact number', 'tel'], ['emergencyRelation', 'Relationship', 'text']] as const).map(([field, label, type]) => (
                <div key={field}>
                  <label className={labelCls} htmlFor={`pc-${field}`}>{label}</label>
                  <input id={`pc-${field}`} type={type} value={personalForm[field] ?? ''} onChange={(e) => setPersonalForm((f: any) => ({ ...f, [field]: e.target.value }))} className={inputCls} />
                </div>
              ))}
            </div>
            <div>
              <label className={labelCls} htmlFor="pc-reason">Reason for correction *</label>
              <textarea id="pc-reason" value={personalChangeReason} onChange={(event) => setPersonalChangeReason(event.target.value)} maxLength={1000}
                className={textareaCls} placeholder="Explain why the official information needs correction" />
            </div>
            <div>
              <label className={labelCls} htmlFor="pc-files">Supporting documents</label>
              <input id="pc-files" type="file" multiple accept="application/pdf,image/jpeg,image/png" onChange={(event) => setPersonalChangeFiles(Array.from(event.target.files ?? []))}
                className="block w-full text-[14px] text-[var(--text-secondary)] file:mr-3 file:h-8 file:cursor-pointer file:rounded-[10px] file:border file:border-[var(--accent)] file:bg-[var(--surface-card)] file:px-3 file:text-[12px] file:font-semibold file:text-[var(--accent-text)]" />
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">Required for legal-name or date-of-birth corrections · PDF, JPG or PNG · 5 MB each</p>
            </div>
          </PeoplePopup>
        )}

        {resetOpen && (
          <PeoplePopup
            title="Reset password"
            subtitle={`${profile?.name} · ${profile?.email}`}
            icon={<KeyRound size={18} />}
            width={460}
            busy={resetMutation.isPending}
            onClose={() => setResetOpen(false)}
            labelledBy="reset-password-title"
            footer={<>
              <button type="button" onClick={() => setResetOpen(false)} disabled={resetMutation.isPending} className={peopleBtn.outline}>Cancel</button>
              <button type="submit" form="reset-password-form" disabled={resetMutation.isPending} className={peopleBtn.primary}>
                <KeyRound size={14} /> {resetMutation.isPending ? 'Saving…' : 'Reset password'}
              </button>
            </>}
          >
            <form id="reset-password-form" onSubmit={(e) => { e.preventDefault(); submitReset(); }}>
              <label className={labelCls} htmlFor="reset-new-password">New password *</label>
              <input id="reset-new-password" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="8–128 characters" className={inputCls} />
              <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{profile?.name} signs in with this next time. Sessions issued before now stop working.</p>
            </form>
          </PeoplePopup>
        )}

        {rejecting && (
          <PeoplePopup
            title={`Reject ${rejecting.label}`}
            icon={<X size={18} />}
            width={440}
            busy={rejectBusy}
            onClose={() => setRejecting(null)}
            labelledBy="reject-document-title"
            footer={<>
              <button type="button" onClick={() => setRejecting(null)} disabled={rejectBusy} className={peopleBtn.outline}>Cancel</button>
              <button type="button" onClick={submitReject} disabled={rejectBusy || !rejectReason.trim()} className={peopleBtn.danger}>{rejectBusy ? 'Saving…' : 'Reject'}</button>
            </>}
          >
            <label className={labelCls} htmlFor="reject-reason">Reason *</label>
            <textarea id="reject-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} maxLength={500} className={textareaCls} />
          </PeoplePopup>
        )}

        {selectedAsset && (
          <PeoplePopup
            title={selectedAsset.asset?.assetType?.name ?? 'Asset details'}
            subtitle={`${selectedAsset.asset?.brandModel || 'Brand / model not recorded'} · ${selectedAsset.asset?.assetCode ?? ''}`}
            icon={<Package size={18} />}
            dismissPolicy="informational"
            width={672}
            onClose={() => setSelectedAsset(null)}
            labelledBy="assigned-asset-title"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                ['Asset ID', selectedAsset.asset?.assetCode],
                ['Asset Type', selectedAsset.asset?.assetType?.name],
                ['Brand / Model', selectedAsset.asset?.brandModel],
                ['Model Number', selectedAsset.asset?.modelNumber],
                ['Specification', selectedAsset.asset?.specification],
                ['Owned / Rented', selectedAsset.asset?.ownership],
                ['Asset Status', selectedAsset.asset?.status],
                ['Vendor', selectedAsset.asset?.vendorName],
                ['Purchase / Intake Date', fmtAssetDate(selectedAsset.asset?.acquisitionDate)],
                ['Vendor Return Date', fmtAssetDate(selectedAsset.asset?.vendorReturnDate)],
                ['Purchase Cost', fmtAssetMoney(selectedAsset.asset?.purchaseCost)],
                ['Monthly Rent', fmtAssetMoney(selectedAsset.asset?.monthlyRent)],
                ['Charger Included', fmtAssetValue(selectedAsset.asset?.chargerIncluded)],
                ['Asset Notes', selectedAsset.asset?.notes],
                ['Allocated To', selectedAsset.employeeName],
                ['Issue Date', fmtAssetDate(selectedAsset.fromDate)],
                ['Expected Return Date', fmtAssetDate(selectedAsset.toDate)],
                ['Condition at Issue', selectedAsset.conditionAtIssue],
                ['Branch', selectedAsset.branch],
                ['HOD / Manager', selectedAsset.hodManagerName],
                ['Accessories', fmtAssetValue(selectedAsset.accessories)],
                ['Allocation Status', selectedAsset.workflowStatus],
                ['Acknowledged On', fmtAssetDate(selectedAsset.acknowledgedAt)],
                ['Return Requested On', fmtAssetDate(selectedAsset.returnRequestedAt)],
                ['Allocation Remarks', selectedAsset.remarks],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[10px] border border-[var(--border-primary)] px-3 py-2">
                  <p className="text-[12px] text-[var(--text-secondary)]">{label}</p>
                  <p className="mt-0.5 break-words text-[14px] font-semibold">{fmtAssetValue(value)}</p>
                </div>
              ))}
            </div>
          </PeoplePopup>
        )}

        {confirmDialog}
      </div>
    </ProfileFormContext.Provider>
  );
}
