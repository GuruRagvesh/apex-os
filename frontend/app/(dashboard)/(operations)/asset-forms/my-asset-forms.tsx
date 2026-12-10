'use client';

import Link from 'next/link';
import { PageHeader } from '@apex/shared-ui';
import { ChevronRight, ClipboardList } from 'lucide-react';
import type { HrAccess } from '@/components/hr-management/hr-api';
import { HR_BASE, retiringInventory } from '@/components/hr-management/hr-nav';
import { AssetForm, AssetFormStatusBadge, formTitle, formatMoment, isAwaitingEmployee, itemLabel, liveItems } from '../assets/asset-form-shared';

/** The signed-in person's own forms: waiting for them, signed and with HR, and finished or cancelled. */
export function groupMyForms(forms: AssetForm[]) {
  const done = (status: string) => status === 'COMPLETED' || status === 'CANCELLED';
  return {
    waiting: forms.filter((form) => isAwaitingEmployee(form.status)),
    signed: forms.filter((form) => !isAwaitingEmployee(form.status) && !done(form.status)),
    history: forms.filter((form) => done(form.status)),
  };
}

/**
 * HR (the isHR flag), Admin and Super Admin keep every form. They get a link to that record:
 * HR Management › Assets (Requests and movements) once Inventory has retired into it, else
 * Inventory Management's Asset forms tab. Everyone else: null (no link).
 */
export function assetFormsRecordHref(role: string, isHR: boolean, access: HrAccess | null | undefined): string | null {
  const keepsRecords = isHR || role === 'ADMIN' || role === 'SUPER_ADMIN';
  if (!keepsRecords) return null;
  return retiringInventory(access) && access?.tabs?.assets === true ? `${HR_BASE}/assets#requests` : '/assets?tab=forms';
}

function FormRow({ form }: { form: AssetForm }) {
  const items = liveItems(form);
  return (
    <li>
      <Link href={`/asset-forms/${form.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-[var(--bg-tertiary)]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[var(--text-primary)]">{formTitle(form.purpose, form.scope)}</p>
          <p className="truncate text-xs text-[var(--text-secondary)]">
            {form.formCode}{items.length ? ` · ${items.map(itemLabel).join(', ')}` : ''} · Sent {formatMoment(form.sentAt)} by {form.sentByName || 'Not recorded'}
          </p>
        </div>
        <AssetFormStatusBadge status={form.status} />
        <ChevronRight size={16} className="shrink-0 text-[var(--text-tertiary)]" />
      </Link>
    </li>
  );
}

function Group({ id, title, empty, forms }: { id: string; title: string; empty: string; forms: AssetForm[] }) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="text-sm font-semibold text-[var(--text-primary)]">{title} <span className="text-[var(--text-secondary)]">({forms.length})</span></h2>
      {forms.length ? (
        <ul className="apex-card divide-y divide-[var(--border-subtle)] overflow-hidden rounded-card">
          {forms.map((form) => <FormRow key={form.id} form={form} />)}
        </ul>
      ) : (
        <p className="apex-card rounded-card px-4 py-3 text-sm text-[var(--text-secondary)]">{empty}</p>
      )}
    </section>
  );
}

/** Asset forms HR has sent to the signed-in person, in three groups. */
export function MyAssetFormsView({ forms, recordHref, loading = false, error = false, onRetry }: {
  forms: AssetForm[];
  recordHref: string | null;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const groups = groupMyForms(forms);
  const waiting = groups.waiting.length;
  const recordLink = recordHref ? (
    <Link href={recordHref} className="text-sm font-medium text-[var(--text-secondary)] underline">All asset forms (HR record)</Link>
  ) : null;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Asset forms" description={waiting ? `${waiting} waiting for you to sign` : 'Forms HR sent you when assets were issued or handed back.'} />
      {recordLink}
      {loading ? (
        <div className="space-y-2" aria-label="Loading your asset forms">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-card bg-[var(--bg-secondary)]" />)}</div>
      ) : error ? (
        <div className="apex-card rounded-card p-6 text-sm text-[var(--text-secondary)]">
          Your asset forms could not load. <button type="button" onClick={onRetry} className="font-medium text-[var(--accent-text)] underline">Try again</button>
        </div>
      ) : !forms.length ? (
        <div className="apex-card flex flex-col items-center rounded-card px-4 py-12 text-center">
          <ClipboardList size={24} className="text-[var(--text-tertiary)]" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">No asset forms yet</h2>
          <p className="mt-1 max-w-sm text-sm text-[var(--text-secondary)]">When HR issues you an asset or asks for one back, the form appears here and in your email.</p>
        </div>
      ) : (
        <div className="space-y-5">
          <Group id="asset-forms-waiting" title="Waiting for you to sign" empty="Nothing waiting for you." forms={groups.waiting} />
          <Group id="asset-forms-signed" title="Signed, with HR" empty="No signed forms waiting for HR." forms={groups.signed} />
          <Group id="asset-forms-history" title="History" empty="No completed or cancelled forms yet." forms={groups.history} />
        </div>
      )}
    </div>
  );
}
