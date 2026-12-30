'use client';

import { Check } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';

export type AssetFormPurpose = 'ASSIGN' | 'HANDOVER';
export type AssetFormScope = 'SINGLE' | 'MULTIPLE';
/**
 * SENT -> SUBMITTED -> COMPLETED online; on paper SENT -> PRINTED (HR printed it) ->
 * SIGNED_COPY_RECEIVED (signed copy uploaded, HR checks it) -> COMPLETED. CANCELLED from any open status.
 */
export type AssetFormStatus = 'SENT' | 'PRINTED' | 'SIGNED_COPY_RECEIVED' | 'SUBMITTED' | 'COMPLETED' | 'CANCELLED';
/** Not filled in online yet: the employee can still submit it online and HR can cancel it (same rule as the server). */
export const isOpenFormStatus = (status: string) => status === 'SENT' || status === 'PRINTED' || status === 'SIGNED_COPY_RECEIVED';
/** Waiting for the employee to fill it in or sign it; HR can send it again. */
export const isAwaitingEmployee = (status: string) => status === 'SENT' || status === 'PRINTED';

export type AssetFormItem = {
  id: string; assetId: string | null; position: number; assetTypeName: string | null; assetCode: string | null; brandModel: string;
  /** The employee couldn't find it in the Apex list and typed its details; HR links or registers it. */
  unregistered: boolean; enteredAssetCode: string | null; suggestedAssetId: string | null; suggestedAssetCode: string | null;
  specification: string | null; serialNumber: string | null; ownership: string; entityName: string | null; issueDate: string | null;
  conditionAtIssue: string | null; chargerIncluded: boolean | null; response: string | null; employeeCondition: string | null;
  employeeRemark: string | null; returnDate: string | null; verifiedCondition: string | null; outcome: string | null;
  heldByName: string | null; conflictAllocationId: string | null; priorAssetStatus: string;
  /** Still open on the form (an asset HR picked and holds for it, or one waiting for HR). */
  active?: boolean;
};

export type AssetForm = {
  id: string; formCode: string; purpose: AssetFormPurpose; scope: AssetFormScope; status: AssetFormStatus;
  recipientId: string; recipientName: string; recipientEmployeeCode: string | null; recipientEmail: string;
  recipientDepartment: string | null; recipientDesignation: string | null; recipientManager: string | null;
  enteredName: string | null; enteredEmployeeCode: string | null; enteredDepartment: string | null; enteredDesignation: string | null; enteredManager: string | null;
  issuedById: string | null; issuedByName: string | null; issuedDate: string | null;
  sentById: string; sentByName: string; sentAt: string; emailSentAt: string | null; reminderCount?: number; lastReminderAt?: string | null; submittedAt: string | null;
  acknowledgementText: string | null; acknowledgedAt: string | null; verifiedByName: string | null; verifiedAt: string | null;
  adminRemark: string | null; cancelledByName: string | null; cancelledAt: string | null; cancelReason: string | null;
  /** The asset ticket this form was sent from, if any. */
  assetRequestId?: string | null;
  /** Forms sent to several people at once share one batch code. */
  batchId?: string | null;
  /** How the employee signed (null on forms from before signatures). */
  signatureMethod?: SignatureMethod | null;
  signedAt?: string | null;
  items: AssetFormItem[];
};

/** PHOTO since 28 Dec 2026; the others are on older forms and signed paper copies. */
export type SignatureMethod = 'PHOTO' | 'DRAWN' | 'TYPED' | 'UPLOADED_COPY' | 'TICK_BOX';
/** A stored signature or signed copy as the server lists it (never a storage key). */
export type FormSignatureFile = { id: string; kind: string; mimeType: string; sizeBytes: number; createdAt: string };
export type FormDocument = { id: string; fileName: string; mimeType: string; sizeBytes: number; uploadedBy: string | null; createdAt: string };

const SIGNATURE_LABEL: Record<SignatureMethod, string> = {
  PHOTO: 'Photo', DRAWN: 'Drawn signature', TYPED: 'Typed name', UPLOADED_COPY: 'Signed copy uploaded', TICK_BOX: 'Tick box',
};
/** "Not recorded" for forms from before signatures, never a blank. */
export const signatureMethodLabel = (method?: SignatureMethod | null) => (method ? SIGNATURE_LABEL[method] ?? method : 'Not recorded');

export const CONDITIONS = ['Good', 'Fair', 'Damaged'] as const;

/** Items that count on the form: a released leftover (outcome CANCELLED) is hidden unless the whole form was cancelled. */
/**
 * Assets HR picked and still holds for a form. While there are any, a signed paper copy
 * cannot complete the form: the employee confirms them online, or HR cancels it.
 */
export const heldItems = (form: Pick<AssetForm, 'items'>) => form.items.filter((item) => item.active);
export const liveItems = (form: Pick<AssetForm, 'status' | 'items'>) => form.status === 'CANCELLED' ? form.items : form.items.filter((item) => item.outcome !== 'CANCELLED');
/** How an item is named: its Asset ID, else what the employee typed for an asset not in Apex. */
export const itemLabel = (item: Pick<AssetFormItem, 'assetCode' | 'enteredAssetCode' | 'assetTypeName'>) =>
  item.assetCode ?? (item.enteredAssetCode ? `${item.enteredAssetCode} (not in Apex)` : `${typeLabel(item.assetTypeName ?? 'Asset')} (not in Apex)`);
/** Section 7 of the paper form: who owns the asset. */
export const ENTITIES = ['Company', 'VRN', 'Dot & Dash'] as const;

export const purposeLabel = (purpose: AssetFormPurpose) => (purpose === 'ASSIGN' ? 'Assign' : 'Handover');
export const formTitle = (purpose: AssetFormPurpose, scope: AssetFormScope) =>
  `${purpose === 'ASSIGN' ? 'Asset issuance form' : 'Asset handover form'} (${scope === 'SINGLE' ? 'single asset' : 'multiple assets'})`;

/** "LAPTOP" → "Laptop", "HARD DRIVE" → "Hard drive". */
export const typeLabel = (name?: string | null) => {
  const value = (name ?? 'Other').toLowerCase();
  return value.charAt(0).toUpperCase() + value.slice(1);
};
export const isLaptopType = (name?: string | null) => /laptop/i.test(name ?? '');

export const formatDay = (value?: string | null) => (value ? formatCompanyDate(new Date(value), 'd MMM yyyy') : '—');
export const formatMoment = (value?: string | null) => (value ? formatCompanyDate(new Date(value), 'd MMM yyyy, HH:mm') : '—');

const STATUS: Record<AssetFormStatus, { label: string; tone: string }> = {
  SENT: { label: 'Waiting for employee', tone: 'apex-badge-info' },
  PRINTED: { label: 'Printed · waiting for signatures', tone: 'apex-badge-warning' },
  SIGNED_COPY_RECEIVED: { label: 'Signed copy uploaded', tone: 'apex-badge-warning' },
  SUBMITTED: { label: 'Waiting for HR', tone: 'apex-badge-warning' },
  COMPLETED: { label: 'Completed', tone: 'apex-badge-success' },
  CANCELLED: { label: 'Cancelled', tone: 'apex-badge-neutral' },
};

/** The label for a status; an unknown one reads as itself, never blank. */
export const assetFormStatusLabel = (status: string) => STATUS[status as AssetFormStatus]?.label ?? (status || 'Not recorded');

export function AssetFormStatusBadge({ status }: { status: AssetFormStatus }) {
  const meta = STATUS[status] ?? { label: status, tone: 'apex-badge-neutral' };
  return <span className={`${meta.tone} inline-flex whitespace-nowrap px-2 py-0.5 text-caption font-semibold`}>{meta.label}</span>;
}

const OUTCOME: Record<string, string> = {
  ASSIGNED: 'Assigned', PENDING_REVIEW: 'Waiting for HR', REJECTED: 'Rejected by HR', RELEASED: 'Not received', RETURNED: 'Returned', SENT_TO_REPAIR: 'Sent to repair', CANCELLED: 'Cancelled',
};
export const outcomeLabel = (outcome?: string | null) => (outcome ? OUTCOME[outcome] ?? outcome : null);

/**
 * One asset type as a small tickable circle, as on the paper form's "Asset details
 * (Laptop, Mouse, PC, Headphones, Other)". Read-only when `onToggle` is omitted.
 */
export function TypeCircle({ label, checked, count, disabled, single, onToggle }: {
  label: string; checked: boolean; count?: number; disabled?: boolean; single?: boolean; onToggle?: () => void;
}) {
  const interactive = Boolean(onToggle) && !disabled;
  return (
    <button
      type="button"
      role={single ? 'radio' : 'checkbox'}
      aria-checked={checked}
      aria-disabled={!interactive}
      disabled={!interactive}
      onClick={onToggle}
      className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
        checked
          ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-text)]'
          : 'border-[var(--border-primary)] bg-[var(--surface-card)] text-[var(--text-primary)]'
      } ${interactive ? 'hover:border-[var(--accent)]' : ''} ${disabled ? 'opacity-50' : ''} ${!onToggle ? 'cursor-default' : ''}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
          checked ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-primary)]'
        }`}
      >
        {checked && <Check size={12} strokeWidth={3} />}
      </span>
      {label}
      {count !== undefined && <span className="text-caption text-[var(--text-tertiary)] tabular-nums">{count}</span>}
    </button>
  );
}

/** Label + value pair used in the read-only parts of the form. */
export function ReadField({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-[var(--text-secondary)]">{label}</dt>
      <dd className="mt-0.5 truncate text-sm text-[var(--text-primary)]" title={typeof value === 'string' ? value : undefined}>{value || '—'}</dd>
    </div>
  );
}
