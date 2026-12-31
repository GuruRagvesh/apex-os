'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, CircleCheck, Eye, FolderInput, Play, TriangleAlert } from 'lucide-react';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { PeoplePopup, peopleBtn } from '@apex/shared-ui';
import { MoveTicketsDialog, StayedTickets, inParts, ticketCount, type MoveTicketsResult } from './move-tickets-dialog';

export type MoveStatus = 'IN_PROGRESS' | 'REVIEW' | 'DONE';
const LABEL: Record<string, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', REVIEW: 'Under review', DONE: 'Done' };
const STAGES = ['OPEN', 'IN_PROGRESS', 'REVIEW'];
const NOTE_MAX = 2000;
const CHECK_PART = 100;
const MOVE_PART = 50;

interface CheckedTicket {
  id: string;
  ticketId: string | null;
  title: string | null;
  status: string | null;
  person: { id: string; name: string } | null;
  overdue: boolean;
  openFirst: boolean;
  reason: string | null;
}
type Stayed = MoveTicketsResult['notMoved'];
interface Selected { id: string; projectId?: string | null; project?: { id?: string } | null }

/** The people these tickets belong to (primary assignee), most tickets first. */
export function peopleOf(tickets: Array<Pick<CheckedTicket, 'person'>>): Array<{ id: string; name: string; count: number }> {
  const people = new Map<string, { id: string; name: string; count: number }>();
  for (const t of tickets) {
    const id = t.person?.id ?? '';
    const row = people.get(id) ?? { id, name: t.person?.name ?? 'Unassigned', count: 0 };
    row.count += 1;
    people.set(id, row);
  }
  return [...people.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Move to: everyone moves to a project; a Team Lead, Manager or Admin first
 * chooses between a project and the three statuses.
 */
export function MoveToDialog({ tickets, canMoveStatus, onProjectMoved, onStatusMoved, onDeselect, onDone, onClose }: {
  tickets: Selected[];
  canMoveStatus: boolean;
  onProjectMoved: (result: MoveTicketsResult) => void;
  onStatusMoved: (moved: number, label: string) => void;
  /** Untick these tickets on the page. */
  onDeselect: (ids: string[]) => void;
  /** The move is over (done or cancelled): the page ends its selection. */
  onDone: () => void;
  /** Close the pop-up and keep the ticks. */
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<'PROJECT' | MoveStatus | null>(canMoveStatus ? null : 'PROJECT');
  if (choice === 'PROJECT') return <MoveTicketsDialog tickets={tickets} onMoved={onProjectMoved} onClose={onClose} />;
  if (choice) {
    return <MoveStatusDialog tickets={tickets} status={choice} onMoved={onStatusMoved} onDeselect={onDeselect} onDone={onDone} onClose={onClose} />;
  }
  const options: Array<{ key: 'PROJECT' | MoveStatus; icon: ReactNode; title: string; text: string }> = [
    { key: 'PROJECT', icon: <FolderInput size={18} />, title: 'To a project', text: 'Choose one of your projects.' },
    { key: 'IN_PROGRESS', icon: <Play size={18} />, title: 'In progress', text: 'For Open tickets. A note is optional.' },
    { key: 'REVIEW', icon: <Eye size={18} />, title: 'Under review', text: 'For In progress tickets. A note is optional.' },
    { key: 'DONE', icon: <CircleCheck size={18} />, title: 'Done', text: 'A note is required.' },
  ];
  return (
    <PeoplePopup title="Where do you want to move them?" subtitle={`${ticketCount(tickets.length)} selected`} icon={<ArrowRightLeft size={18} />} onClose={onClose}>
      <div className="space-y-2">
        {options.map((o) => (
          <button key={o.key} type="button" onClick={() => setChoice(o.key)}
            className="flex w-full items-center gap-3 rounded-[12px] border border-[var(--border-primary)] px-4 py-3 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-subtle)]">
            <span className="text-[var(--accent-text)]" aria-hidden="true">{o.icon}</span>
            <span>
              <span className="block text-[14px] font-semibold leading-5 text-[var(--text-primary)]">{o.title}</span>
              <span className="block text-[12px] leading-4 text-[var(--text-secondary)]">{o.text}</span>
            </span>
          </button>
        ))}
      </div>
    </PeoplePopup>
  );
}

/** One status with its count and people: the first name, then "Show more" for the whole list. */
function StageRow({ label, tickets }: { label: string; tickets: CheckedTicket[] }) {
  const [open, setOpen] = useState(false);
  const people = peopleOf(tickets);
  return (
    <li className="rounded-[12px] bg-[var(--bg-tertiary)] px-3 py-2 text-[14px] leading-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <span className="font-semibold text-[var(--text-primary)]">{label}</span>
        <span className="text-[var(--text-primary)]">{ticketCount(tickets.length)} · {people.length === 1 ? '1 person' : `${people.length} people`}</span>
      </div>
      {open ? <PeopleList people={people} /> : <span className="text-[var(--text-secondary)]">{people[0].name}</span>}
      {people.length > 1 && (
        <button type="button" aria-expanded={open} aria-label={`${open ? 'Show less' : 'Show more'}: ${label}`} onClick={() => setOpen(!open)}
          className="ml-2 font-semibold text-[var(--accent-text)] hover:underline">
          {open ? 'Show less' : `Show more (${people.length - 1})`}
        </button>
      )}
    </li>
  );
}

function PeopleList({ people }: { people: ReturnType<typeof peopleOf> }) {
  return (
    <ul className="m-0 max-h-[180px] list-none overflow-y-auto p-0">
      {people.map((p) => (
        <li key={p.id} className="flex items-center justify-between gap-3 py-1 text-[14px] leading-5">
          <span className="min-w-0 text-[var(--text-primary)] [overflow-wrap:anywhere]">{p.name}</span>
          <span className="shrink-0 pr-1 text-[var(--text-secondary)]">{ticketCount(p.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/** One thing to confirm. Each kind has its own heading and edge colour. */
function ConfirmPart({ title, text, edge, children }: { title: string; text: string; edge: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-[12px] border border-l-4 border-[var(--border-primary)] p-4" style={{ borderLeftColor: edge }}>
      <h3 className="m-0 text-[14px] font-bold leading-5 text-[var(--text-primary)]">{title}</h3>
      <p className="m-0 mb-2 text-[12px] leading-4 text-[var(--text-secondary)]">{text}</p>
      {children}
    </section>
  );
}

function MoveStatusDialog({ tickets, status, onMoved, onDeselect, onDone, onClose }: {
  tickets: Selected[];
  status: MoveStatus;
  onMoved: (moved: number, label: string) => void;
  onDeselect: (ids: string[]) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const label = LABEL[status];
  const [ids, setIds] = useState(() => tickets.map((t) => t.id));
  /** Left out on the way (an Open ticket that could not go to In progress first). */
  const [leftOut, setLeftOut] = useState<Stayed>([]);
  const [note, setNote] = useState('');
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ moved: number; stayed: Stayed } | null>(null);
  const busy = progress !== null;

  const { data: rows, isFetching, isError, refetch } = useQuery({
    queryKey: ['ticket-status-check', status, ids],
    queryFn: async () => {
      const all: CheckedTicket[] = [];
      for (const part of inParts(ids, CHECK_PART)) {
        const res = await (ticketsApi.checkStatusMove(part, status) as unknown as Promise<{ tickets: CheckedTicket[] }>);
        all.push(...res.tickets);
      }
      return all;
    },
    enabled: ids.length > 0 && !busy && !result,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const checked = useMemo(() => rows ?? [], [rows]);
  const openFirst = checked.filter((t) => t.openFirst);
  const movable = checked.filter((t) => !t.openFirst && !t.reason);
  const staying: Stayed = [...leftOut, ...checked.filter((t) => t.reason).map((t) => ({ id: t.id, ticketId: t.ticketId, title: t.title, reason: t.reason as string }))];

  /** Sends the ids in parts; a lost connection keeps only what is left, so Confirm can go on. */
  const send = async (list: string[], to: MoveStatus, text?: string) => {
    let moved = 0;
    const stayed: Stayed = [];
    let handled = 0;
    setError('');
    setProgress({ done: 0, of: list.length });
    try {
      for (const part of inParts(list, MOVE_PART)) {
        const res = await (ticketsApi.moveToStatus(part, to, text) as unknown as Promise<{ moved: string[]; notMoved: Stayed }>);
        moved += res.moved.length;
        stayed.push(...res.notMoved);
        handled += part.length;
        setProgress({ done: handled, of: list.length });
      }
      return { moved, stayed, failed: false };
    } catch (e: any) {
      setError(`${e?.message || 'The connection was lost.'} ${moved > 0 ? `${ticketCount(moved)} moved before that. ` : ''}Please try again for the rest.`);
      return { moved, stayed, failed: true, rest: list.slice(handled) };
    } finally {
      setProgress(null);
    }
  };

  const confirm = async () => {
    const res = await send(movable.map((t) => t.id), status, note.trim() || undefined);
    onMoved(res.moved, label);
    if (res.failed) {
      setLeftOut([...staying, ...res.stayed]);
      setIds(res.rest ?? []);
      return;
    }
    const stayed = [...staying, ...res.stayed];
    if (stayed.length > 0) setResult({ moved: res.moved, stayed });
    else { onDone(); onClose(); }
  };

  const deselectOpen = () => {
    const open = new Set(openFirst.map((t) => t.id));
    onDeselect([...open]);
    const rest = ids.filter((id) => !open.has(id));
    if (rest.length === 0) onClose();
    else setIds(rest);
  };

  const openToInProgress = async () => {
    const res = await send(openFirst.map((t) => t.id), 'IN_PROGRESS');
    onMoved(res.moved, LABEL.IN_PROGRESS);
    const out = new Set(res.stayed.map((t) => t.id));
    setLeftOut((current) => [...current, ...res.stayed]);
    // The same tickets again (now In progress), checked afresh, without the ones that could not go.
    const next = ids.filter((id) => !out.has(id));
    setIds(next);
    if (out.size === 0) await refetch();
  };

  const cancel = () => { onDone(); onClose(); };
  const moving = progress && <p className="m-0 text-[14px] text-[var(--text-secondary)]" role="status">Moving {progress.done} of {progress.of}…</p>;
  const problem = error && <p className="m-0 text-[14px] font-semibold text-[#B91C1C] dark:text-[#FCA5A5]" role="alert">{error}</p>;

  if (result) {
    return (
      <PeoplePopup title="Some tickets were not moved" icon={<ArrowRightLeft size={18} />} onClose={cancel}
        footer={<button type="button" className={peopleBtn.primary} onClick={cancel}>Close</button>}>
        <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]">
          {ticketCount(result.moved)} moved to {label}. {ticketCount(result.stayed.length)} stayed where {result.stayed.length === 1 ? 'it was' : 'they were'}:
        </p>
        <StayedTickets tickets={result.stayed} />
      </PeoplePopup>
    );
  }

  if (ids.length > 0 && (isFetching || !rows) && !busy) {
    return (
      <PeoplePopup title={`Move to ${label}`} subtitle={`${ticketCount(ids.length)} selected`} icon={<ArrowRightLeft size={18} />} onClose={cancel}
        footer={<button type="button" className={peopleBtn.outline} onClick={onClose}>Edit</button>}>
        {isError && !isFetching
          ? <p className="m-0 text-[14px] text-[var(--text-primary)]" role="alert">The tickets could not be checked. <button type="button" className="font-semibold text-[var(--accent-text)] underline" onClick={() => refetch()}>Try again</button></p>
          : <p className="m-0 text-[14px] text-[var(--text-secondary)]" role="status">Checking the selected tickets…</p>}
        {problem}
      </PeoplePopup>
    );
  }

  if (openFirst.length > 0) {
    return (
      <PeoplePopup title="Open tickets cannot move to Under review" icon={<TriangleAlert size={18} />} onClose={cancel} busy={busy}
        footer={<>
          <button type="button" className={peopleBtn.outline} disabled={busy} onClick={deselectOpen}>Deselect</button>
          <button type="button" className={peopleBtn.primary} disabled={busy} onClick={openToInProgress}>Move to In progress</button>
        </>}>
        <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]">
          {openFirst.length === 1 ? '1 of the selected tickets is Open.' : `${openFirst.length} of the selected tickets are Open.`} Deselect {openFirst.length === 1 ? 'it' : 'them'}, or move {openFirst.length === 1 ? 'it' : 'them'} to In progress first and then continue to Under review.
        </p>
        <ul className="m-0 max-h-[240px] list-none space-y-2 overflow-y-auto p-0">
          {openFirst.map((t) => (
            <li key={t.id} className="rounded-[12px] border border-[var(--border-primary)] px-3 py-2 text-[14px] leading-5">
              <span className="block font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{t.ticketId} · {t.title}</span>
              <span className="text-[var(--text-secondary)]">{t.person?.name ?? 'Unassigned'}</span>
            </li>
          ))}
        </ul>
        {moving}{problem}
      </PeoplePopup>
    );
  }

  const byStage = STAGES.map((s) => ({ key: s, tickets: movable.filter((t) => t.status === s) })).filter((s) => s.tickets.length > 0);
  const overdue = STAGES.map((s) => ({ key: s, tickets: movable.filter((t) => t.status === s && t.overdue) })).filter((s) => s.tickets.length > 0);
  const people = peopleOf(movable);
  const mixed = byStage.length > 1;
  const overdueCount = overdue.reduce((n, s) => n + s.tickets.length, 0);
  const noteNeeded = status === 'DONE';

  return (
    <PeoplePopup title={`Move to ${label}`} subtitle={`${ticketCount(movable.length)} to move`} icon={<ArrowRightLeft size={18} />} width={600} onClose={cancel} busy={busy}
      footer={<>
        {noteNeeded && movable.length > 0 && !note.trim() && (
          <span className="self-center text-[12px] leading-4 text-[var(--text-secondary)] sm:mr-auto">Write the note below the list to confirm.</span>
        )}
        <button type="button" className={peopleBtn.outline} disabled={busy} onClick={onClose}>Edit</button>
        <button type="button" className={peopleBtn.primary} disabled={busy || movable.length === 0 || (noteNeeded && !note.trim())} onClick={confirm}>
          {busy ? 'Moving…' : 'Confirm'}
        </button>
      </>}>
      {movable.length === 0 && <p className="m-0 text-[14px] font-semibold text-[var(--text-primary)]">None of the selected tickets can move to {label}.</p>}
      {movable.length > 0 && !mixed && people.length === 1 && (
        <p className="m-0 text-[14px] leading-5 text-[var(--text-primary)]">
          {ticketCount(movable.length)} of {people[0].name} will move from {LABEL[byStage[0].key]} to {label}.
        </p>
      )}
      {mixed && (
        <ConfirmPart title="Mixed statuses" text={`These tickets go to ${label} from different statuses.`} edge="var(--accent)">
          <ul className="m-0 list-none space-y-2 p-0">{byStage.map((s) => <StageRow key={s.key} label={LABEL[s.key]} tickets={s.tickets} />)}</ul>
        </ConfirmPart>
      )}
      {people.length > 1 && (
        <ConfirmPart title="Tickets of different people" text={`The selection belongs to ${people.length} people.`} edge="#D9A441">
          <PeopleList people={people} />
        </ConfirmPart>
      )}
      {overdueCount > 0 && (
        <ConfirmPart title="Overdue tickets" text={overdueCount === 1 ? '1 of these tickets is overdue.' : `${overdueCount} of these tickets are overdue.`} edge="#C25555">
          <ul className="m-0 list-none space-y-2 p-0">{overdue.map((s) => <StageRow key={s.key} label={`${LABEL[s.key]} overdue`} tickets={s.tickets} />)}</ul>
        </ConfirmPart>
      )}
      {staying.length > 0 && (
        <section aria-label="Tickets that will stay">
          <h3 className="m-0 mb-2 text-[14px] font-bold leading-5 text-[var(--text-primary)]">{ticketCount(staying.length)} cannot move and will stay</h3>
          <StayedTickets tickets={staying} />
        </section>
      )}
      {movable.length > 0 && (
        <label className="block text-[14px] font-semibold text-[var(--text-primary)]">
          Note {noteNeeded ? '(required)' : '(optional)'}
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} rows={3} required={noteNeeded} disabled={busy}
            className="mt-1 block w-full rounded-[12px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 py-2 text-[14px] font-normal text-[var(--text-primary)] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]" />
          <span className="block text-[12px] font-normal leading-4 text-[var(--text-secondary)]">It is added as a comment on each ticket.</span>
        </label>
      )}
      {moving}{problem}
    </PeoplePopup>
  );
}
