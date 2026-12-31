'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FolderInput, Search } from 'lucide-react';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { PeoplePopup, peopleBtn } from '@apex/shared-ui';

export interface MoveTicketsResult {
  project: { id: string; projectId: string; name: string };
  moved: number;
  alreadyThere: number;
  notMoved: Array<{ id: string; ticketId: string | null; title: string | null; reason: string }>;
}

interface MoveProject {
  id: string;
  projectId: string;
  name: string;
  status: string;
  department?: { id: string; name: string } | null;
}

export const ticketCount = (n: number) => `${n} ticket${n === 1 ? '' : 's'}`;
export const inParts = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const statusWords = (s: string) => ({ ON_HOLD: 'On hold', COMPLETED: 'Completed' }[s] ?? '');

/** The tickets that did not (or will not) move, each with its reason. */
export function StayedTickets({ tickets }: { tickets: MoveTicketsResult['notMoved'] }) {
  return (
    <ul className="m-0 max-h-[240px] list-none space-y-2 overflow-y-auto p-0">
      {tickets.map((t) => (
        <li key={t.id} className="rounded-[12px] border border-[var(--border-primary)] px-3 py-2 text-[14px] leading-5">
          {t.ticketId && <span className="block font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{t.ticketId} · {t.title}</span>}
          <span className="text-[var(--text-secondary)]">{t.reason}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * "Move to": pick one project for the selected tickets, then Confirm.
 * The list is the caller's own (GET /tickets/move-projects). When some tickets
 * could not move, the pop-up stays open and says which ones and why.
 */
export function MoveTicketsDialog({ tickets, onMoved, onClose }: {
  tickets: Array<{ id: string; projectId?: string | null; project?: { id?: string } | null }>;
  onMoved: (result: MoveTicketsResult) => void;
  onClose: () => void;
}) {
  const [projectId, setProjectId] = useState('');
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<MoveTicketsResult | null>(null);
  // Fixed when the pop-up opens: the page clears its selection after the move.
  const [chosen] = useState(tickets);

  const { data: projects, isLoading, isError, refetch } = useQuery({
    queryKey: ['ticket-move-projects'],
    queryFn: () => ticketsApi.getMoveProjects() as unknown as Promise<MoveProject[]>,
  });
  const move = useMutation({
    // The server takes 200 tickets a request; a larger selection goes in parts.
    mutationFn: async () => {
      const parts: MoveTicketsResult[] = [];
      for (const ids of inParts(chosen.map((t) => t.id), 200)) {
        parts.push(await (ticketsApi.moveToProject(ids, projectId) as unknown as Promise<MoveTicketsResult>));
      }
      return {
        project: parts[0].project,
        moved: parts.reduce((n, p) => n + p.moved, 0),
        alreadyThere: parts.reduce((n, p) => n + p.alreadyThere, 0),
        notMoved: parts.flatMap((p) => p.notMoved),
      };
    },
    onSuccess: (res) => {
      onMoved(res);
      if (res.notMoved.length > 0) setResult(res);
      else onClose();
    },
  });

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects ?? [];
    return q ? list.filter((p) => `${p.projectId} ${p.name} ${p.department?.name ?? ''}`.toLowerCase().includes(q)) : list;
  }, [projects, search]);

  const elsewhere = projectId
    ? chosen.filter((t) => { const now = t.project?.id ?? t.projectId; return now && now !== projectId; }).length
    : 0;

  if (result) {
    return (
      <PeoplePopup title="Some tickets were not moved" icon={<FolderInput size={18} />} onClose={onClose} closeOnOutside
        footer={<button type="button" className={peopleBtn.primary} onClick={onClose}>Close</button>}>
        <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]">
          {ticketCount(result.moved)} moved to {result.project.name}. {ticketCount(result.notMoved.length)} stayed where {result.notMoved.length === 1 ? 'it was' : 'they were'}:
        </p>
        <StayedTickets tickets={result.notMoved} />
      </PeoplePopup>
    );
  }

  return (
    <PeoplePopup title="Move to a project" subtitle={`${ticketCount(chosen.length)} selected`} icon={<FolderInput size={18} />} onClose={onClose} busy={move.isPending}
      footer={<>
        <button type="button" className={peopleBtn.outline} disabled={move.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={!projectId || move.isPending} onClick={() => move.mutate()}>
          {move.isPending ? 'Moving…' : 'Confirm'}
        </button>
      </>}>
      <div className="relative">
        <Search size={16} strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects…" aria-label="Search projects"
          className="h-10 w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] pl-9 pr-3 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]" />
      </div>

      {isLoading && <p className="m-0 text-[14px] text-[var(--text-secondary)]" role="status">Loading projects…</p>}
      {isError && (
        <p className="m-0 text-[14px] text-[var(--text-primary)]" role="alert">
          The projects could not be loaded. <button type="button" className="font-semibold text-[var(--accent-text)] underline" onClick={() => refetch()}>Try again</button>
        </p>
      )}
      {projects && shown.length === 0 && (
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">{projects.length === 0 ? 'There is no project for you to choose yet. A project is listed here when it belongs to your department or you are a member of it.' : 'No project matches your search.'}</p>
      )}
      {shown.length > 0 && (
        <div role="radiogroup" aria-label="Projects" className="max-h-[320px] space-y-2 overflow-y-auto">
          {shown.map((p) => (
            <label key={p.id} className={`flex cursor-pointer items-start gap-3 rounded-[12px] border px-3 py-2.5 transition-colors hover:bg-[var(--bg-tertiary)] ${projectId === p.id ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)]'}`}>
              <input type="radio" name="move-project" value={p.id} checked={projectId === p.id} disabled={move.isPending} onChange={() => setProjectId(p.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">{p.name}</span>
                <span className="block text-[12px] leading-4 text-[var(--text-secondary)]">{[p.projectId, p.department?.name, statusWords(p.status)].filter(Boolean).join(' · ')}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      {elsewhere > 0 && (
        <p className="m-0 text-[14px] leading-5 text-[var(--text-secondary)]">
          {elsewhere === 1 ? '1 of these tickets is in another project and will leave it.' : `${elsewhere} of these tickets are in another project and will leave it.`}
        </p>
      )}
      {move.isError && <p className="m-0 text-[14px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]" role="alert">{(move.error as any)?.message || 'The tickets could not be moved. Please try again.'}</p>}
    </PeoplePopup>
  );
}
