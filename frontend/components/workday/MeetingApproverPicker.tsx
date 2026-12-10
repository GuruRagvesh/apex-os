'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { SearchableSelect } from '@apex/shared-ui/components/searchable-select';
import { workdayApi } from '@/lib/api';

type Candidate = { id: string; name: string; role: string; onLeave?: boolean };
type Options = { approvalCandidates?: Candidate[]; approverChoiceIds?: string[] };

/**
 * Who the meeting goes to for approval (owner, 9 Dec 2026). Pre-filled from the rule for the
 * people in the meeting; the person may remove some or add another Team Lead, Manager or
 * Admin above them, keeping at least one. The first decision counts.
 *
 * `value` null = follow the rule (changes as people are added); an array = picked by hand.
 */
export function MeetingApproverPicker({ participantIds, value, onChange }: {
  participantIds: string[];
  value: string[] | null;
  onChange: (ids: string[] | null) => void;
}) {
  const key = [...participantIds].sort().join(',');
  const { data: options } = useQuery<Options>({
    queryKey: ['meeting-v2-options'],
    queryFn: () => workdayApi.getMeetingV2Options() as Promise<Options>,
    staleTime: 60_000,
  });
  const { data: suggested, isLoading } = useQuery<{ approverIds: string[]; approvers: { id: string; name: string }[] }>({
    queryKey: ['meeting-v2-approvers', key],
    queryFn: () => workdayApi.getMeetingApprovers(participantIds) as Promise<any>,
    staleTime: 30_000,
  });

  const names = useMemo(() => {
    const map = new Map<string, string>();
    (options?.approvalCandidates ?? []).forEach((c) => map.set(c.id, c.name));
    (suggested?.approvers ?? []).forEach((a) => map.set(a.id, a.name));
    return map;
  }, [options, suggested]);

  const ids = value ?? suggested?.approverIds ?? [];
  const choices = (options?.approvalCandidates ?? [])
    .filter((c) => (options?.approverChoiceIds ?? []).includes(c.id) && !ids.includes(c.id));

  return (
    <div>
      <span className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Approval goes to</span>
      <div className="mb-2 flex min-h-[1.75rem] flex-wrap gap-1.5">
        {isLoading && value === null && <span className="text-xs text-[var(--text-tertiary)]">Finding approvers…</span>}
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] py-1 pl-2.5 pr-1 text-xs font-semibold text-[var(--text-primary)]">
            {names.get(id) ?? '…'}
            {ids.length > 1 && (
              <button type="button" onClick={() => onChange(ids.filter((x) => x !== id))} aria-label={`Remove ${names.get(id) ?? 'approver'}`} className="rounded-full p-0.5 hover:bg-[var(--bg-tertiary)]">
                <X size={12} />
              </button>
            )}
          </span>
        ))}
      </div>
      {choices.length > 0 && (
        <SearchableSelect
          aria-label="Add an approver"
          value=""
          onChange={(event: any) => { if (event.target.value) onChange([...ids, event.target.value]); }}
          triggerClassName="apex-input h-9 w-full rounded-control px-3 text-sm"
        >
          <option value="">Add an approver</option>
          {choices.map((c) => <option key={c.id} value={c.id}>{c.name}{c.onLeave ? ' · on leave' : ''}</option>)}
        </SearchableSelect>
      )}
    </div>
  );
}
