'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { rolesApi } from '@apex/core-organization-roles/api';
import { changeRequestsApi } from '../api';
import { usersApi } from '@apex/core-users/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, CheckCircle, X, XCircle } from 'lucide-react';
import { toast } from 'react-hot-toast';

/*
 * Board 11 look. This screen keeps its exact original import list (architecture
 * contract), so the shared people-UI looks are repeated here as class strings:
 * the same .ui-pill / .ui-tone-* classes from globals.css and the same button looks.
 */
const btn = {
  primary: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] bg-[var(--accent)] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50',
  outline: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border border-[var(--accent)] bg-[var(--surface-card)] px-4 text-[14px] font-semibold text-[var(--accent-text)] transition-colors hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50',
  danger: 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] bg-[#B91C1C] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#991818] disabled:cursor-not-allowed disabled:opacity-50',
};

function Pill({ tone, children }: { tone: 'blue' | 'green' | 'red'; children: ReactNode }) {
  return <span className={`ui-pill ui-dot ui-tone-${tone}`}>{children}</span>;
}

/** The standard pop-up: ×, Esc and a click outside close it (not while saving). */
function Popup({ title, icon, onClose, busy, footer, children }: { title: string; icon?: ReactNode; onClose: () => void; busy?: boolean; footer: ReactNode; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[rgba(0,11,43,0.4)] backdrop-blur-[2px] sm:items-center sm:p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="reject-change-request-title" className="flex max-h-[100dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-[20px] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)] sm:rounded-[20px]">
        <div className="flex items-start gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
          {icon && <span className="mt-0.5 text-[var(--accent-text)]">{icon}</span>}
          <h2 id="reject-change-request-title" className="min-w-0 flex-1 text-[16px] font-bold leading-6 text-[var(--text-primary)]">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] disabled:opacity-40"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex flex-col-reverse gap-2 border-t border-[var(--border-subtle)] px-6 py-4 sm:flex-row sm:items-center sm:justify-end">{footer}</div>
      </div>
    </div>
  );
}

const REQUEST_TYPES = [
  { label: 'Personal Information', value: 'PERSONAL_INFORMATION' },
  { label: 'Designation', value: 'DESIGNATION_CHANGE' },
  { label: 'Department', value: 'DEPARTMENT_CHANGE' },
  { label: 'Team Lead', value: 'TEAM_LEAD_CHANGE' },
  { label: 'Department Manager', value: 'REPORTING_MANAGER_CHANGE' },
  { label: 'Role', value: 'ROLE_CHANGE' },
  { label: 'Leadership Responsibility', value: 'LEADERSHIP_RESPONSIBILITY_CHANGE' },
  { label: 'Multiple Changes', value: 'MULTI_FIELD_CHANGE' },
  { label: 'Team lead', value: 'TEAM_LEAD_ASSIGNMENT' },
  { label: 'Department move', value: 'DEPARTMENT_MOVE' },
];

const MULTI_FIELDS = [
  { label: 'Legal name', value: 'legalName' },
  { label: 'Date of birth', value: 'dateOfBirth' },
  { label: 'Gender', value: 'gender' },
  { label: 'Blood group', value: 'bloodGroup' },
  { label: 'Mobile number', value: 'phone' },
  { label: 'Personal email', value: 'personalEmail' },
  { label: 'Current address', value: 'currentAddress' },
  { label: 'Permanent address', value: 'permanentAddress' },
  { label: 'Emergency contact name', value: 'emergencyName' },
  { label: 'Emergency contact relationship', value: 'emergencyRelation' },
  { label: 'Emergency contact phone', value: 'emergencyPhone' },
  { label: 'Designation', value: 'designation' },
  { label: 'Department', value: 'departmentId' },
  { label: 'Team Lead', value: 'teamLeadName' },
  { label: 'Department Manager', value: 'reportingManager' },
  { label: 'Role', value: 'roleId' },
  { label: 'Department Manager', value: 'primaryManager' },
];

function EvidenceLinks({ request }: { request: any }) {
  const ids = request.supportingDocumentIds ?? [];
  const documents = useQuery({
    queryKey: ['change-request-evidence', request.id],
    queryFn: () => usersApi.getDocuments(request.targetUserId) as Promise<any[]>,
    enabled: request.requestType === 'PERSONAL_INFORMATION' && ids.length > 0,
  });
  if (!ids.length) return null;
  if (documents.isLoading) return <p className="mt-2 text-[12px] text-[var(--text-secondary)]">Loading supporting documents…</p>;
  if (documents.isError) return <p className="mt-2 text-[12px] text-[#B91C1C] dark:text-[#FCA5A5]">Supporting documents could not be loaded.</p>;
  const evidence = (documents.data ?? []).filter((document: any) => ids.includes(document.id));
  return <div className="mt-3"><p className="text-[12px] font-semibold text-[var(--text-secondary)]">Supporting documents</p><div className="mt-1 flex flex-wrap gap-2">{evidence.map((document: any) => <a key={document.id} href={document.fileUrl} target="_blank" rel="noreferrer" className="rounded-[8px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-2 py-1 text-[12px] font-semibold text-[var(--accent-text)] hover:underline">{document.fileName}</a>)}</div></div>;
}


export default function ApprovalsScreen() {
  const queryClient = useQueryClient();
  const [selectedReq, setSelectedReq] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);

  const { data: requests, isLoading } = useQuery({
    queryKey: ['pending-approvals'],
    queryFn: () => changeRequestsApi.listPendingApprovals() as Promise<any[]>,
  });

  const { data: departments } = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.getAll() as Promise<any> });
  // Every department, so a request naming one outside the top-bar filter still shows its name.
  const { data: allDepartments } = useQuery({ queryKey: ['departments', 'all-company'], queryFn: () => departmentsApi.getAllCompany() as Promise<any> });
  const { data: allUsers } = useQuery({ queryKey: ['users-list'], queryFn: () => usersApi.getAll() as Promise<any> });
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => rolesApi.getAll() as Promise<any> });

  const getLabel = (field: string, val: string) => {
    if (!val || val === 'None') return val || 'None';
    if (field === 'departmentId') return (allDepartments ?? departments)?.find((d:any) => d.id === val)?.name || val;
    if (field === 'reportingManager' || field === 'primaryManager') {
      const u = (allUsers?.users || []).find((u:any) => u.employeeId === val);
      return u ? `${u.name} (${u.employeeId})` : val;
    }
    if (field === 'roleId') return roles?.find((r:any) => r.id === val)?.name || val;
    return val;
  };

  const approveMutation = useMutation({
    mutationFn: (id: string) => changeRequestsApi.approve(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
      toast.success('Request approved');
    },
    onError: (err: any) => {
      if (err.message?.includes('APPROVED') || err.message?.includes('already been processed')) {
        toast.error('This request has already been processed.');
        queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
      } else {
        toast.error(err.message || 'Failed to approve');
      }
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (data: { id: string; reason: string }) => changeRequestsApi.reject(data.id, data.reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });
      setIsRejectModalOpen(false);
      setReason('');
      toast.success('Request rejected');
    },
    onError: (err: any) => toast.error(err.message || 'Failed to reject'),
  });

  const closeReject = () => { if (rejectMutation.isPending) return; setIsRejectModalOpen(false); };

  return (
    <div className="apex-green-section max-w-5xl space-y-4">
      <section className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 text-[var(--text-primary)] sm:p-6">
        <h1 className="mb-4 text-[20px] font-bold leading-7">Pending approvals</h1>

        <div className="space-y-3">
          {isLoading ? (
            <div className="space-y-3">
              <div className="h-16 w-full animate-pulse rounded-[12px] bg-[var(--bg-tertiary)]" />
              <div className="h-16 w-full animate-pulse rounded-[12px] bg-[var(--bg-tertiary)]" />
            </div>
          ) : requests && requests.length > 0 ? (
            requests.map((req) => (
              <article key={req.id} className="space-y-3 rounded-[16px] border border-[var(--border-primary)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-bold">{req.requestTypeLabel || REQUEST_TYPES.find(r => r.value === req.requestType)?.label || req.requestType}</h3>
                    <p className="mt-0.5 text-[14px] text-[var(--text-secondary)]">
                      Requested by <span className="font-semibold text-[var(--text-primary)]">{req.requestedBy?.name}</span> for <span className="font-semibold text-[var(--accent-text)]">{req.targetUser?.name} ({req.targetUser?.employeeId})</span>
                    </p>
                  </div>
                  <Pill tone="blue">Pending your approval</Pill>
                </div>

                <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 sm:p-4">
                  <div className="mb-2 text-[14px] font-semibold">Requested changes:</div>
                  <div className="space-y-2">
                    {req.changes.map((ch: any, idx: number) => (
                      <div key={idx} className="flex flex-wrap items-center gap-2 text-[14px]">
                        <span className="w-40 font-semibold text-[var(--text-secondary)]">{ch.fieldLabel || MULTI_FIELDS.find(f => f.value === ch.field)?.label || ch.field}:</span>
                        <span className="rounded-[8px] bg-[var(--bg-tertiary)] px-2 py-0.5 text-[12px] text-[var(--text-secondary)] line-through">{getLabel(ch.field, ch.oldValue) || 'None'}</span>
                        <ArrowRight size={14} className="text-[var(--text-secondary)]" aria-hidden="true" />
                        <span className="rounded-[8px] bg-[var(--accent-subtle)] px-2 py-0.5 text-[12px] font-semibold text-[var(--accent-text)]">{getLabel(ch.field, ch.newValue)}</span>
                      </div>
                    ))}
                  </div>
                  {req.reason && (
                    <div className="mt-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-[14px]">
                      <span className="font-semibold">Reason: </span>{req.reason}
                    </div>
                  )}
                  <EvidenceLinks request={req} />
                </div>

                <div className="flex flex-wrap gap-2">
                  {!['APPROVED', 'REJECTED', 'CANCELLED'].includes(req.status) ? (
                    <>
                      <button
                        type="button"
                        className={btn.danger}
                        onClick={() => {
                          setSelectedReq(req);
                          setIsRejectModalOpen(true);
                        }}
                        disabled={approveMutation.isPending}
                      >
                        <XCircle size={16} aria-hidden="true" /> Reject
                      </button>
                      <button
                        type="button"
                        className={btn.primary}
                        onClick={() => approveMutation.mutate(req.id)}
                        disabled={approveMutation.isPending && approveMutation.variables === req.id}
                      >
                        <CheckCircle size={16} aria-hidden="true" /> {(approveMutation.isPending && approveMutation.variables === req.id) ? 'Processing...' : 'Approve request'}
                      </button>
                    </>
                  ) : (
                    <Pill tone={req.status === 'APPROVED' ? 'green' : 'red'}>{req.status === 'APPROVED' ? 'Approved' : 'Rejected'}</Pill>
                  )}
                </div>
              </article>
            ))
          ) : (
            <div className="py-10 text-center text-[14px] text-[var(--text-secondary)]">
              No pending approvals in your queue.
            </div>
          )}
        </div>
      </section>

      {isRejectModalOpen && (
        <Popup
          title="Reject change request"
          icon={<XCircle size={18} aria-hidden="true" />}
          busy={rejectMutation.isPending}
          onClose={closeReject}
          footer={<>
            <button type="button" className={btn.outline} onClick={closeReject}>Cancel</button>
            <button
              type="button"
              className={btn.danger}
              onClick={() => rejectMutation.mutate({ id: selectedReq.id, reason })}
              disabled={rejectMutation.isPending || (selectedReq?.requestType === 'PERSONAL_INFORMATION' && !reason.trim())}
            >
              Confirm rejection
            </button>
          </>}
        >
          <label className="block">
            <span className="mb-1 block text-[14px] font-semibold text-[var(--text-primary)]">Reason for rejection {selectedReq?.requestType === 'PERSONAL_INFORMATION' ? '(required)' : '(optional)'}</span>
            <textarea
              className="apex-input w-full"
              rows={3}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Provide a reason..."
            />
          </label>
        </Popup>
      )}
    </div>
  );
}
