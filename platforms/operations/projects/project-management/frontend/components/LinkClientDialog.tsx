'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Select } from '@apex/shared-ui';
import { cn, formatDate } from '@apex/shared-utilities';
import { useDebounce } from '@apex/shared-utilities/use-debounce';
import toast from 'react-hot-toast';
import { projectsApi } from '../api';
import type { ProjectSpace } from '../api/projects-api';
import { BTN_MD, BTN_OUTLINE, BTN_PRIMARY, FIELD_LABEL, INPUT, Popup, SELECT } from '../screens/project-ui';

/** Links a client, or a won deal with its client. The server decides which ones this person may choose. */
export function LinkClientDialog({ projectId, space, onClose, onSaved }: { projectId: string; space: ProjectSpace; onClose: () => void; onSaved: () => void }) {
  const [search, setSearch] = useState('');
  const [dealId, setDealId] = useState(space.deal?.id ?? '');
  const [clientId, setClientId] = useState(space.client?.id ?? '');
  const term = useDebounce(search.trim(), 300);
  const { data, isError } = useQuery({ queryKey: ['project-link-options', projectId, term], queryFn: () => projectsApi.linkOptions(projectId, term) });
  const save = useMutation({
    mutationFn: () => projectsApi.setLinks(projectId, { dealId: dealId || null, clientId: dealId ? null : clientId || null }),
    onSuccess: () => { toast.success('Client and deal saved'); onSaved(); },
    onError: (err: any) => toast.error(err?.message ?? 'Could not save'),
  });

  // The current choice stays in the list while a search hides it.
  const deals = (data?.deals ?? []).map((d) => ({ id: d.id, label: [d.company, d.requirement, d.wonAt && `won ${formatDate(d.wonAt)}`].filter(Boolean).join(' · ') }));
  if (space.deal && !deals.some((d) => d.id === space.deal?.id)) deals.unshift({ id: space.deal.id, label: `${space.client?.name ?? 'Current deal'} (current)` });
  const clients = [...(data?.clients ?? [])];
  if (space.client?.id && !clients.some((c) => c.id === space.client?.id)) clients.unshift({ id: space.client.id, name: space.client.name });

  return (
    <Popup title="Link to client and deal" titleId="link-client-title" onClose={onClose} maxWidth={480} footer={<>
      <button type="button" onClick={onClose} className={cn(BTN_OUTLINE, BTN_MD)}>Cancel</button>
      <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className={cn(BTN_PRIMARY, BTN_MD)}>{save.isPending ? 'Saving…' : 'Save'}</button>
    </>}>
      <div>
        <label className={FIELD_LABEL} htmlFor="lc-search">Search by company</label>
        <input id="lc-search" type="search" className={INPUT} value={search} onChange={(e) => setSearch(e.target.value)} />
        {isError && <p role="alert" className="m-0 mt-1.5 text-[12px] text-[var(--text-secondary)]">Clients and deals could not be loaded.</p>}
      </div>
      <div>
        <label className={FIELD_LABEL} htmlFor="lc-deal">Won deal</label>
        <Select id="lc-deal" className="w-full" triggerClassName={SELECT} value={dealId} onChange={(e) => setDealId(e.target.value)}>
          <option value="">No deal</option>
          {deals.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </Select>
      </div>
      {dealId
        ? <p className="m-0 text-[14px] text-[var(--text-secondary)]">The deal's own client is linked with it.</p>
        : (
          <div>
            <label className={FIELD_LABEL} htmlFor="lc-client">Client</label>
            <Select id="lc-client" className="w-full" triggerClassName={SELECT} value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">No client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        )}
    </Popup>
  );
}
