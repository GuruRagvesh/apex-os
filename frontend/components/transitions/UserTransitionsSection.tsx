'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { api, unwrap as r } from '@apex/shared-auth';
import { Pill } from '@apex/shared-ui';
import { ExitTab } from './ExitPanel';
import { TransfersTab } from './TransferHistory';
import { TransferImpactModal } from './TransferImpactModal';
import { transitionsApi } from './transitions-api';

/**
 * The "Transfers & exit" tab of a person's profile, composed at the ROUTE
 * because platforms/** may not import frontend/**. It sits inside the
 * profile's white tab box, so it draws only a small title row and the inner
 * Transfers / Exit switch (`?tab=transfers` or `?tab=exit` picks one).
 * HR and Admin see it; the server still decides what each caller may read or do.
 */
export function UserTransitionsSection({ userId }: { userId?: string } = {}) {
  const params = useParams<{ id: string }>();
  const id = userId ?? params?.id;
  const { user: me } = useAuthStore();
  const roleName = (me?.role as any)?.name ?? me?.role ?? '';
  const isAdmin = roleName === 'ADMIN' || roleName === 'SUPER_ADMIN';
  const isHR = Boolean((me as any)?.isHR);
  const [tab, setTab] = useState<'transfers' | 'exit'>(() => {
    if (typeof window === 'undefined') return 'exit';
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'transfers' ? 'transfers' : 'exit';
  });
  const [transferring, setTransferring] = useState(false);
  const target = useQuery({ queryKey: ['user', id, 'transfer-target'], queryFn: () => r<any>(api.get(`/users/${id}`)), enabled: !!id && (isAdmin || isHR), retry: false });
  const restriction = useQuery({ queryKey: ['restriction', id], queryFn: () => transitionsApi.restriction(id!), enabled: !!id && (isAdmin || isHR), retry: false });
  const caps = useQuery({ queryKey: ['transition-capabilities'], queryFn: transitionsApi.capabilities, enabled: isAdmin || isHR, retry: false, staleTime: 60_000 });

  if (!me || !(isAdmin || isHR) || !id) return null;
  const viewer = { id: me.id, isHR, isAdmin };
  const exitOn = caps.data?.exit.enabled === true;
  return (
    <section aria-label="Transfers and exit" className="w-full space-y-4 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[20px] font-bold leading-7">Transfers &amp; exit</h2>
        {restriction.data?.deletionRestricted && <Pill tone="yellow">Deletion is legally restricted</Pill>}
      </div>
      <div role="tablist" aria-label="Transfers and exit" className="inline-flex rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-1">
        {([['transfers', 'Transfers'], ['exit', 'Exit']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} id={`tx-tab-${k}`} aria-controls={`tx-panel-${k}`} onClick={() => setTab(k)}
            className={`h-8 rounded-[10px] px-4 text-[14px] font-semibold transition-colors ${tab === k ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`tx-panel-${tab}`} aria-labelledby={`tx-tab-${tab}`}>
        {tab === 'transfers' && <TransfersTab userId={id} isAdmin={isAdmin} onTransfer={target.data ? () => setTransferring(true) : undefined} />}
        {tab === 'exit' && (exitOn || caps.isLoading
          ? <ExitTab userId={id} viewer={viewer} />
          : <p className="text-[14px] text-[var(--text-secondary)]">Resignation and exit are not enabled on this server yet.</p>)}
      </div>
      {transferring && target.data && (
        <TransferImpactModal user={{ id, name: target.data.name, departmentId: target.data.departmentId, roleId: target.data.roleId }} onClose={() => setTransferring(false)} />
      )}
    </section>
  );
}
