'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { PageHeader } from '@apex/shared-ui';
import { ChevronRight, ClipboardList } from 'lucide-react';
import { AssetForm, AssetFormStatusBadge, formTitle, formatMoment, isAwaitingEmployee, itemLabel, liveItems } from '../assets/asset-form-shared';

/** Asset forms HR has sent to the signed-in employee. */
export default function MyAssetFormsPage() {
  const { hasHydrated } = useAuthStore();
  const query = useQuery({ queryKey: ['asset-forms', 'mine'], queryFn: () => r<AssetForm[]>(api.get('/asset-forms/mine')), enabled: hasHydrated });
  const forms = query.data ?? [];
  const waiting = forms.filter((form) => isAwaitingEmployee(form.status)).length;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Asset forms" description={waiting ? `${waiting} waiting for you to fill in` : 'Forms HR sent you when assets were issued or handed back.'} />
      {query.isLoading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-card bg-[var(--bg-secondary)]" />)}</div>
      ) : query.isError ? (
        <div className="apex-card rounded-card p-6 text-sm text-[var(--text-secondary)]">
          Your asset forms could not load. <button type="button" onClick={() => query.refetch()} className="font-medium text-[var(--accent-text)] underline">Try again</button>
        </div>
      ) : !forms.length ? (
        <div className="apex-card flex flex-col items-center rounded-card px-4 py-12 text-center">
          <ClipboardList size={24} className="text-[var(--text-tertiary)]" />
          <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">No asset forms yet</h2>
          <p className="mt-1 max-w-sm text-sm text-[var(--text-secondary)]">When HR issues you an asset or asks for one back, the form appears here and in your email.</p>
        </div>
      ) : (
        <ul className="apex-card divide-y divide-[var(--border-subtle)] overflow-hidden rounded-card">
          {forms.map((form) => (
            <li key={form.id}>
              <Link href={`/asset-forms/${form.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-[var(--bg-tertiary)]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--text-primary)]">{formTitle(form.purpose, form.scope)}</p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    {form.formCode}{liveItems(form).length ? ` · ${liveItems(form).map(itemLabel).join(', ')}` : ''} · Sent {formatMoment(form.sentAt)} by {form.sentByName}
                  </p>
                </div>
                <AssetFormStatusBadge status={form.status} />
                <ChevronRight size={16} className="shrink-0 text-[var(--text-tertiary)]" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
