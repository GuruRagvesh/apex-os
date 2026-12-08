'use client';

import { useAuthStore } from '@apex/core-identity';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { rolesApi } from '@apex/core-organization-roles/api';
import { dashboardApi } from '@apex/intelligence-dashboard/api';
import { changeRequestsApi } from '@apex/core-users-change-requests/api';
import { usersApi } from '@apex/core-users/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import Link from 'next/link';
import { Settings, Network, Edit3, X, Plus, ArrowRight, Send, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import { ActivityItem } from '../components/activity-item';
import { Skeleton } from '@apex/shared-ui/components/skeleton';
import { Pill, PeoplePopup, RoleBadge, SearchableSelect, Select, peopleBtn, roleWords, useConfirmDialog, type PillTone } from '@apex/shared-ui';
import { useState } from 'react';

/*
 * My profile (/profile) — board 11, agreed 27 Nov 2026: hero header with the light
 * initials circle, roles in words, status pills in words, the standard pop-up for
 * "Request hierarchy change", toasts instead of browser alerts, theme colours only.
 */

function getInitials(name: string) {
  return name?.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) ?? 'U';
}

const REQUEST_TYPES = [
  { label: 'Designation', value: 'DESIGNATION_CHANGE', field: 'designation' },
  { label: 'Department', value: 'DEPARTMENT_CHANGE', field: 'departmentId' },
  { label: 'Team Lead', value: 'TEAM_LEAD_CHANGE', field: 'teamLeadName' },
  { label: 'Department Manager', value: 'REPORTING_MANAGER_CHANGE', field: 'reportingManager' },
  { label: 'Role', value: 'ROLE_CHANGE', field: 'roleId' },
  { label: 'Leadership Responsibility', value: 'LEADERSHIP_RESPONSIBILITY_CHANGE', field: 'leadershipResponsibility' },
  { label: 'Multiple Changes', value: 'MULTI_FIELD_CHANGE', field: 'multiple' },
];

const MULTI_FIELDS = [
  { label: 'Designation', value: 'designation' },
  { label: 'Department', value: 'departmentId' },
  { label: 'Team Lead', value: 'teamLeadName' },
  { label: 'Department Manager', value: 'reportingManager' },
  { label: 'Role', value: 'roleId' },
];

const LEADERSHIP_OPTIONS = [
  { label: 'None', value: 'None' },
  { label: 'Team Lead', value: 'Team Lead' },
  { label: 'Manager', value: 'Manager' },
  { label: 'Department Owner', value: 'Department Owner' },
];

const STATUS_LABELS: Record<string, string> = {
  PENDING_TL_APPROVAL: 'Pending Team Lead approval',
  PENDING_MANAGER_APPROVAL: 'Pending Manager approval',
  PENDING_ADMIN_APPROVAL: 'Pending Admin approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled'
};
/** Pending blue, Approved green, Rejected red, Cancelled grey. */
const statusTone = (status: string): PillTone =>
  status === 'APPROVED' ? 'green' : status === 'REJECTED' ? 'red' : status === 'CANCELLED' ? 'grey' : 'blue';

const box = 'rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-primary)]';
const control = 'apex-input w-full';
/** Fields whose new value is a person, picked with type-to-search. */
const PERSON_FIELDS = ['teamLeadName', 'reportingManager'];
// Fields drawn with the shared drop-down: not wrapped in a <label>, which would re-click the trigger when an item is picked.
const PICKER_FIELDS = [...PERSON_FIELDS, 'departmentId', 'roleId', 'leadershipResponsibility'];

export default function ProfileScreen() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const ask = useConfirmDialog();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({ requestType: '', newValue: '', reason: '' });
  const [multiChanges, setMultiChanges] = useState<{field: string, newValue: string}[]>([]);

  const { data: activity, isLoading: activityLoading } = useQuery({
    queryKey: ['my-activity'],
    queryFn: () => dashboardApi.getActivityFeed(10) as Promise<any[]>,
  });

  const { data: hierarchy, isLoading: hierarchyLoading } = useQuery({
    queryKey: ['my-hierarchy'],
    queryFn: () => changeRequestsApi.getHierarchySummary(user!.id) as Promise<any>,
    enabled: !!user?.id,
  });

  const { data: changeRequests, isLoading: requestsLoading } = useQuery({
    queryKey: ['my-change-requests'],
    queryFn: () => changeRequestsApi.listMyRequests() as Promise<any[]>,
    enabled: !!user?.id,
  });

  const { data: departments } = useQuery({
    // A department-change request needs every department.
    queryKey: ['departments', 'all'],
    queryFn: () => departmentsApi.getAllCompany() as Promise<any>,
    enabled: isModalOpen && (formData.requestType === 'DEPARTMENT_CHANGE' || formData.requestType === 'MULTI_FIELD_CHANGE')
  });

  const { data: allUsers } = useQuery({
    queryKey: ['users-list'],
    queryFn: () => usersApi.getAll() as Promise<any>,
    enabled: isModalOpen && (formData.requestType === 'REPORTING_MANAGER_CHANGE' || formData.requestType === 'PRIMARY_MANAGER_CHANGE' || formData.requestType === 'MULTI_FIELD_CHANGE')
  });

  const { data: roles } = useQuery({
    queryKey: ['roles'],
    queryFn: () => rolesApi.getAll() as Promise<any>,
    enabled: isModalOpen && (formData.requestType === 'ROLE_CHANGE' || formData.requestType === 'MULTI_FIELD_CHANGE')
  });

  const submitRequest = useMutation({
    mutationFn: async (data: any) => {
      let changes = [];
      if (data.requestType === 'MULTI_FIELD_CHANGE') {
        changes = multiChanges;
      } else {
        const typeInfo = REQUEST_TYPES.find(r => r.value === data.requestType);
        changes = [{ field: typeInfo?.field, newValue: data.newValue }];
      }
      return changeRequestsApi.create(user!.id, data.requestType, changes, data.reason);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-change-requests'] });
      setIsModalOpen(false);
      setFormData({ requestType: '', newValue: '', reason: '' });
      setMultiChanges([]);
      toast.success('Change request submitted for approval.');
    },
    onError: (err: any) => {
      toast.error(err.message || 'Failed to submit request');
    }
  });

  const cancelRequest = useMutation({
    mutationFn: (id: string) => changeRequestsApi.cancel(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-change-requests'] });
      toast.success('Change request cancelled.');
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to cancel request'),
  });

  const askCancel = async (id: string) => {
    if (await ask.confirm({ title: 'Cancel this change request?', message: 'Your approver will no longer see it.', confirmLabel: 'Cancel request', cancelLabel: 'Keep request', tone: 'danger' })) {
      cancelRequest.mutate(id);
    }
  };

  const roleName = (user?.role as any)?.name ?? user?.role ?? '';
  const deptName = (user?.department as any)?.name ?? '';
  const currentTypeInfo = REQUEST_TYPES.find(r => r.value === formData.requestType);
  const isMulti = formData.requestType === 'MULTI_FIELD_CHANGE';

  const getCurrentValueLabel = (field: string) => {
    if (!hierarchy) return 'Not assigned yet';
    if (field === 'designation') return hierarchy.designation || 'Not assigned yet';
    if (field === 'departmentId') return hierarchy.departmentsTiedTo?.[0]?.name || 'Not assigned yet';
    if (field === 'teamLeadName') return hierarchy.reportsTo?.name || 'Not assigned yet';
    if (field === 'reportingManager') return hierarchy.primaryManager?.name || 'Not assigned yet';
    if (field === 'roleId') return hierarchy.role || 'Not assigned yet';
    if (field === 'leadershipResponsibility') return hierarchy.reportsTo ? 'Has Reports' : 'None';
    return 'Not assigned yet';
  };

  const getNewValueLabel = (field: string, val: string) => {
    if (!val) return '...';
    if (field === 'departmentId') return departments?.find((d:any) => d.id === val)?.name || val;
    if (field === 'reportingManager' || field === 'teamLeadName') {
      const u = (allUsers?.users || []).find((u:any) => u.employeeId === val);
      return u ? `${u.name} (${u.employeeId})` : val;
    }
    if (field === 'roleId') return roles?.find((r:any) => r.id === val)?.name || val;
    return val;
  };

  const isFormValid = () => {
    if (!formData.requestType || !formData.reason.trim()) return false;
    if (isMulti) {
      if (multiChanges.length === 0) return false;
      return multiChanges.every(m => m.field && m.newValue);
    }
    if (!formData.newValue.trim()) return false;
    if (getCurrentValueLabel(currentTypeInfo!.field) === getNewValueLabel(currentTypeInfo!.field, formData.newValue)) return false;
    return true;
  };

  const renderFieldInput = (field: string, val: string, onChange: (v: string) => void) => {
    if (field === 'departmentId') {
      return (
        <SearchableSelect className="w-full" triggerClassName={control} aria-label="New Department" searchPlaceholder="Type a department…" value={val} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select Department</option>
          {departments?.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </SearchableSelect>
      );
    }
    if (field === 'teamLeadName') {
      const tls = (allUsers?.users || []).filter((u: any) => u.role?.name === 'TEAM_LEAD');
      return (
        <SearchableSelect className="w-full" triggerClassName="apex-input" aria-label="New Team Lead" value={val} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select Team Lead</option>
          {tls.map((u: any) => <option key={u.id} value={u.employeeId}>{u.name} ({u.employeeId})</option>)}
        </SearchableSelect>
      );
    }
    if (field === 'reportingManager') {
      const mgrs = (allUsers?.users || []).filter((u: any) => ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(u.role?.name));
      return (
        <SearchableSelect className="w-full" triggerClassName="apex-input" aria-label="New Department Manager" value={val} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select Department Manager</option>
          {mgrs.map((u: any) => <option key={u.id} value={u.employeeId}>{u.name} ({u.employeeId})</option>)}
        </SearchableSelect>
      );
    }
    if (field === 'roleId') {
      const filteredRoles = roles?.filter((r: any) =>
        ['EMPLOYEE', 'INTERN'].includes(roleName) ? !['ADMIN', 'SUPER_ADMIN'].includes(r.name) : true
      );
      return (
        <Select className="w-full" triggerClassName={control} aria-label="New Role" value={val} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select Role</option>
          {filteredRoles?.map((r: any) => <option key={r.id} value={r.id}>{roleWords(r.name)}</option>)}
        </Select>
      );
    }
    if (field === 'leadershipResponsibility') {
      return (
        <Select className="w-full" triggerClassName={control} aria-label="New Leadership Responsibility" value={val} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select Responsibility</option>
          {LEADERSHIP_OPTIONS.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      );
    }
    return (
      <input className={control} value={val} onChange={(e) => onChange(e.target.value)} placeholder="Enter new value" />
    );
  };

  const getApprovalPath = () => {
    if (formData.requestType === 'ROLE_CHANGE') return 'Role changes require Admin approval.';
    if (!hierarchy) return 'Approval route will be assigned automatically.';
    const path = ['Employee'];
    if (hierarchy.reportsTo) path.push('Team Lead');
    if (hierarchy.primaryManager || (!hierarchy.reportsTo && hierarchy.primaryManager)) path.push('Manager');
    if (path.length === 1 || (path.length === 2 && hierarchy.reportsTo)) path.push('Admin');
    return path.join(' → ');
  };

  const closeModal = () => setIsModalOpen(false);
  /** Roles in words on screen (the "same value" check above still compares the stored values). */
  const shown = (field: string, label: string) => (field === 'roleId' && /^[A-Z_]+$/.test(label) ? roleWords(label) : label);

  const previewRow = (key: string | number, label: string | undefined, from: string, to: string) => (
    <div key={key} className="flex flex-wrap items-center gap-2 text-[14px]">
      <span className="w-40 font-semibold text-[var(--text-primary)]">{label}:</span>
      <span className="rounded-[8px] bg-[var(--bg-tertiary)] px-2 py-0.5 text-[12px] text-[var(--text-secondary)] line-through">{from}</span>
      <ArrowRight size={14} className="text-[var(--text-secondary)]" aria-hidden="true" />
      <span className="rounded-[8px] bg-[var(--accent-subtle)] px-2 py-0.5 text-[12px] font-semibold text-[var(--accent-text)]">{to}</span>
    </div>
  );

  const details: Array<[string, string]> = hierarchy ? [
    ['Role', roleWords(hierarchy.role)],
    ['Designation', hierarchy.designation || 'N/A'],
    ['Reports to', hierarchy.reportsTo?.name || 'None'],
    ['Primary manager', hierarchy.primaryManager?.name || 'None'],
    ['Departments', hierarchy.departmentsTiedTo?.map((d: any) => d.name).join(', ') || 'None'],
    ['Reporting to me', `${hierarchy.peopleReportingToMe?.length || 0} person(s)`],
  ] : [];

  return (
    <div className="apex-green-section max-w-5xl space-y-4">
      {/* Hero header */}
      <section className="apex-page-hero rounded-[20px] p-4 text-white shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-6"
        style={{ background: 'var(--apex-hero, linear-gradient(100deg, #142A73 0%, #2A4DB0 38%, #2E7FC4 70%, #A9E5E3 100%))' }}>
        <div className="flex flex-wrap items-center gap-4">
          <div className="ui-initials-light flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-full text-[20px] font-bold" aria-hidden="true">
            {getInitials(user?.name ?? 'U')}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="m-0 text-[28px] font-bold leading-9 text-white max-sm:text-[24px]">{user?.name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <RoleBadge role={roleName} isHR={Boolean((user as any)?.isHR)} />
              {deptName && <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-bold" style={{ background: '#FFFFFF', color: 'var(--apex-ink, #0A1B42)' }}>{deptName}</span>}
              <span className="break-all text-[14px] text-[var(--apex-hero-sub,#DCE7F7)]">{user?.email}</span>
            </div>
          </div>
          <Link
            href="/settings"
            className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--apex-line,#E3E7EE)] px-4 text-[14px] font-semibold transition-colors hover:opacity-90"
            style={{ background: '#FFFFFF', color: 'var(--apex-hero-action, #0A1B42)' }}
          >
            <Settings size={16} aria-hidden="true" />
            Edit profile
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Current approved details */}
        <section className={`${box} p-4 sm:p-5`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[20px] font-bold">
              <Network size={18} className="text-[var(--accent-text)]" aria-hidden="true" />
              Current approved details
            </h2>
            <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} onClick={() => setIsModalOpen(true)}>
              <Edit3 size={14} aria-hidden="true" /> Request change
            </button>
          </div>
          {hierarchyLoading ? (
             <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-6 w-full rounded" />)}</div>
          ) : hierarchy ? (
            <dl className="text-[14px]">
              {details.map(([label, value], i) => (
                <div key={label} className={`flex justify-between gap-3 py-2 ${i < details.length - 1 ? 'border-b border-[var(--border-subtle)]' : ''}`}>
                  <dt className="text-[var(--text-secondary)]">{label}:</dt>
                  <dd className="text-right font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="text-[14px] text-[var(--text-secondary)]">Unavailable</div>
          )}
        </section>

        {/* My change requests */}
        <section className={`${box} p-4 sm:p-5`}>
          <h2 className="mb-3 text-[20px] font-bold">My change requests</h2>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {requestsLoading ? (
              <div className="space-y-2">{[1, 2].map((i) => <Skeleton key={i} className="h-10 w-full rounded" />)}</div>
            ) : changeRequests && changeRequests.length > 0 ? (
              changeRequests.map((req: any) => (
                <div key={req.id} className="space-y-1 rounded-[12px] border border-[var(--border-subtle)] p-3 text-[14px]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="font-semibold">{REQUEST_TYPES.find(r => r.value === req.requestType)?.label || req.requestType}</span>
                    <Pill tone={statusTone(req.status)}>{STATUS_LABELS[req.status] || req.status}</Pill>
                  </div>
                  <div className="text-[12px] text-[var(--text-secondary)]">
                    {req.changes.map((ch: any, idx: number) => (
                      <div key={idx}>
                        <span className="font-semibold text-[var(--text-primary)]">{MULTI_FIELDS.find(f => f.value === ch.field)?.label || ch.field}:</span> {String(ch.oldValue || 'N/A')} &rarr; {String(ch.newValue)}
                      </div>
                    ))}
                  </div>
                  {req.status.startsWith('PENDING') && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[12px] text-[var(--text-secondary)]">Approver: {req.currentApprover?.name || 'Admin'}</span>
                      <button type="button" disabled={cancelRequest.isPending && cancelRequest.variables === req.id} onClick={() => askCancel(req.id)} className={`${peopleBtn.danger} ${peopleBtn.small}`}>Cancel</button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="py-4 text-center text-[14px] text-[var(--text-secondary)]">No requests found</div>
            )}
          </div>
        </section>
      </div>

      {/* Recent activity */}
      <section className={box}>
        <div className="border-b border-[var(--border-subtle)] px-4 py-3 sm:px-5">
          <h2 className="text-[20px] font-bold">Recent activity</h2>
        </div>
        <div className="max-h-64 divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {activityLoading ? (
            <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}</div>
          ) : Array.isArray(activity) && activity.length > 0 ? (
            activity.map((item) => <ActivityItem key={item.id} item={item} />)
          ) : (
            <div className="p-6 text-center text-[14px] text-[var(--text-secondary)]">No recent activity</div>
          )}
        </div>
      </section>

      {isModalOpen && (
        <PeoplePopup
          title="Request hierarchy change"
          subtitle="Changes apply only after approval from your Team Lead, Manager, or Admin."
          icon={<Network size={18} aria-hidden="true" />}
          width={640}
          labelledBy="request-change-title"
          busy={submitRequest.isPending}
          onClose={closeModal}
          footer={<>
            <button type="button" className={peopleBtn.outline} onClick={closeModal}>Cancel</button>
            <button
              type="button"
              className={peopleBtn.primary}
              onClick={() => submitRequest.mutate(formData)}
              disabled={submitRequest.isPending || !isFormValid()}
            >
              <Send size={16} aria-hidden="true" />{submitRequest.isPending ? 'Submitting...' : 'Submit request'}
            </button>
          </>}
        >
          {/* Type selector */}
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[var(--text-primary)]">What would you like to change?</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="What would you like to change?">
              {REQUEST_TYPES.map(rt => {
                const on = formData.requestType === rt.value;
                return (
                  <button
                    key={rt.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setFormData({ requestType: rt.value, newValue: '', reason: '' });
                      setMultiChanges([]);
                    }}
                    className={`h-8 rounded-[10px] border px-3 text-[14px] font-semibold transition-colors ${on ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
                  >
                    {rt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {formData.requestType === 'ROLE_CHANGE' && (
            <div className="ui-tone-yellow flex items-start gap-2 rounded-[12px] border p-3 text-[14px]">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div><span className="font-semibold">Warning:</span> Role changes directly affect your system permissions and require Admin approval.</div>
            </div>
          )}

          {formData.requestType && !isMulti && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1 block text-[14px] font-semibold text-[var(--text-secondary)]">Current {currentTypeInfo?.label}</span>
                <div className="flex min-h-10 items-center rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-3 text-[14px] text-[var(--text-secondary)]">
                  {shown(currentTypeInfo!.field, getCurrentValueLabel(currentTypeInfo!.field))}
                </div>
              </div>
              {/* Person pickers sit in a <div>: a wrapping <label> would re-click the trigger when a name in the open list is picked. */}
              {(() => { const Wrap = PICKER_FIELDS.includes(currentTypeInfo!.field) ? 'div' : 'label'; return (
              <Wrap className="block">
                <span className="mb-1 block text-[14px] font-semibold text-[var(--text-primary)]">New {currentTypeInfo?.label}</span>
                {renderFieldInput(currentTypeInfo!.field, formData.newValue, (val) => setFormData({ ...formData, newValue: val }))}
              </Wrap>
              ); })()}
            </div>
          )}

          {isMulti && (
            <div className="space-y-2 rounded-[14px] border border-[var(--border-subtle)] p-3">
              <p className="text-[14px] font-semibold text-[var(--text-primary)]">Multiple Changes</p>
              {multiChanges.map((mc, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <Select aria-label="Field" className="w-1/3" triggerClassName="apex-input" value={mc.field} onChange={(e) => {
                    const newArr = [...multiChanges];
                    newArr[idx].field = e.target.value;
                    newArr[idx].newValue = '';
                    setMultiChanges(newArr);
                  }}>
                    <option value="" disabled>Select Field</option>
                    {MULTI_FIELDS.map(mf => <option key={mf.value} value={mf.value}>{mf.label}</option>)}
                  </Select>
                  <div className="min-w-0 flex-1">
                    {mc.field ? renderFieldInput(mc.field, mc.newValue, (val) => {
                      const newArr = [...multiChanges];
                      newArr[idx].newValue = val;
                      setMultiChanges(newArr);
                    }) : <input disabled className="apex-input w-full opacity-60" placeholder="..." />}
                  </div>
                  <button type="button" aria-label="Remove change row" title="Remove change row" onClick={() => setMultiChanges(multiChanges.filter((_, i) => i !== idx))}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-[#B91C1C] hover:bg-[rgba(185,28,28,0.08)] dark:text-[#FCA5A5]">
                    <X size={16} />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => setMultiChanges([...multiChanges, {field: '', newValue: ''}])} className="inline-flex items-center text-[14px] font-semibold text-[var(--accent-text)] hover:underline">
                <Plus size={14} className="mr-1" aria-hidden="true" /> Add Change Row
              </button>
            </div>
          )}

          {formData.requestType && (
            <label className="block">
              <span className="mb-1 block text-[14px] font-semibold text-[var(--text-primary)]">Reason for request *</span>
              <textarea
                className="apex-input min-h-[80px] w-full"
                value={formData.reason}
                onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                placeholder="Provide a clear reason for the approvers..."
              />
            </label>
          )}

          {formData.requestType && (isMulti ? multiChanges.length > 0 && multiChanges[0].newValue : formData.newValue) && (
            <div className="rounded-[14px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-3 sm:p-4">
              <h4 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-[var(--accent-text)]">Preview &amp; routing</h4>
              <div className="mb-3 space-y-2">
                {!isMulti && previewRow('single', currentTypeInfo?.label, shown(currentTypeInfo!.field, getCurrentValueLabel(currentTypeInfo!.field)), shown(currentTypeInfo!.field, getNewValueLabel(currentTypeInfo!.field, formData.newValue)))}
                {isMulti && multiChanges.map((mc, idx) => mc.field && mc.newValue && previewRow(idx, MULTI_FIELDS.find(f => f.value === mc.field)?.label, shown(mc.field, getCurrentValueLabel(mc.field)), shown(mc.field, getNewValueLabel(mc.field, mc.newValue))))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                <span className="text-[12px] text-[var(--text-secondary)]">Approval Route:</span>
                <span className="rounded-[8px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-2 py-1 text-[12px] font-semibold text-[var(--accent-text)]">
                  {getApprovalPath()}
                </span>
              </div>
            </div>
          )}
        </PeoplePopup>
      )}
      {ask.dialog}
    </div>
  );
}
