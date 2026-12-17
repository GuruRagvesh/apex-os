'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CalendarPlus, ClipboardList, ExternalLink, FolderPlus, Pencil, Plus, StickyNote, Ticket } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '@apex/core-identity';
import { useConfirmDialog } from '@apex/shared-ui';
import { useTicketCreationGate } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import { dashboardApi } from '../api';
import type { HomeWorkspace } from './home-types';
import { SectionFrame } from './home-ui';
import { NoteTicketList, relinkNoteTickets, removedTicketCodes } from '@/components/workday/NoteTickets';

type MeetingNote = { id: string; agenda: string; kind: string; notes: string; startedAt: string | null; ticketId: string | null; organizerName: string | null };

function noteDateTime(value: string | null) {
  if (!value) return { date: 'Not written yet', time: '' };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: 'Saved note', time: '' };
  return {
    date: date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    time: date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
  };
}

/** Quick access shows the newest few notes; all of them are in Settings › Profile (owner, 10 Dec 2026). */
const RECENT_NOTES = 5;

/** A tile the app layer adds to Get Things Done, before Create Ticket. */
export type WorkspaceQuickAction = { id: string; label: string; icon: ReactNode; onSelect: () => void };

/**
 * `notesOnly`: just the notes, every one of them (Profile › Notes).
 */
export function WorkspaceSection({ userId, drawer = false, notesOnly = false, quickActions = [] }: { userId: string; drawer?: boolean; notesOnly?: boolean; quickActions?: WorkspaceQuickAction[] }) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const ticketGate = useTicketCreationGate({ enabled: drawer });
  const roleName = String((user?.role as any)?.name ?? user?.role ?? '').toUpperCase();
  const canCreateProject = ['MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const queryClient = useQueryClient();
  const queryKey = ['home-workspace', userId];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => dashboardApi.getHomeWorkspace() as Promise<HomeWorkspace>,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const mutation = useMutation({
    mutationFn: (patch: Partial<HomeWorkspace>) => dashboardApi.updateHomeWorkspace(patch) as Promise<HomeWorkspace>,
    onSuccess: (next) => queryClient.setQueryData(queryKey, next),
    onError: (error: any) => toast.error(error?.message ?? 'Could not save your workspace'),
  });
  const [notes, setNotes] = useState<HomeWorkspace['notes']>([]);
  // Notes written in meetings sit in the same list (owner, 9 Dec 2026). They are read
  // from the meeting, so they always match the meeting and its ticket; edit them there.
  const { data: meetingNotes = [] } = useQuery<MeetingNote[]>({
    queryKey: ['meeting-v2-my-notes', userId],
    queryFn: () => dashboardApi.getMyMeetingNotes() as Promise<MeetingNote[]>,
    staleTime: 60_000,
  });
  const [activeKey, setActiveKey] = useState<string | null>(null);
  // An empty note space opened with "New note" stays in the list while it is written.
  const [openedEmpty, setOpenedEmpty] = useState<number | null>(null);
  const [editingEssentials, setEditingEssentials] = useState(false);
  const [activeEssential, setActiveEssential] = useState(0);
  const [essentials, setEssentials] = useState<HomeWorkspace['essentials']>([]);

  useEffect(() => {
    if (!data) return;
    setNotes(data.notes);
    setEssentials(data.essentials);
  }, [data]);

  const notesChanged = !!data && JSON.stringify(notes) !== JSON.stringify(data.notes);

  // Written notes and meeting notes in one list, newest first.
  type NoteEntry = { key: string; at: number; kind: 'personal'; index: number } | { key: string; at: number; kind: 'meeting'; meeting: MeetingNote };
  const time = (value: string | null | undefined) => (value ? Date.parse(value) || 0 : 0);
  const entries: NoteEntry[] = [
    ...notes.flatMap((note, index): NoteEntry[] => (note.content.trim() || index === openedEmpty
      ? [{ key: note.id, at: index === openedEmpty && !note.content.trim() ? Number.MAX_SAFE_INTEGER : time(note.updatedAt ?? note.createdAt), kind: 'personal', index }]
      : [])),
    ...meetingNotes.map((meeting): NoteEntry => ({ key: `meeting-${meeting.id}`, at: time(meeting.startedAt), kind: 'meeting', meeting })),
  ].sort((x, y) => y.at - x.at);
  const shown = notesOnly ? entries : entries.slice(0, RECENT_NOTES);
  const hiddenCount = entries.length - shown.length;
  const firstEmpty = notes.findIndex((note, index) => !note.content.trim() && index !== openedEmpty);
  // Every note starts closed; a click opens it, a second click closes it (owner, 10 Dec 2026).
  const effectiveActive = activeKey;
  const toggleNote = (key: string) => setActiveKey((current) => (current === key ? null : key));

  const { confirm, dialog } = useConfirmDialog();
  // A line with a ticket: edited, it keeps its ticket; taken out, the ticket stays and the note
  // says so first (owner, 10 Dec 2026). Saving a note never deletes a ticket.
  const saveNotes = async (): Promise<boolean> => {
    const before = data?.notes ?? [];
    const contentBefore = (id: string) => before.find((n) => n.id === id)?.content ?? '';
    const removed = notes.flatMap((n) => removedTicketCodes(queryClient, userId, `note:${n.id}`, contentBefore(n.id), n.content));
    if (removed.length && !(await confirm({
      title: removed.length === 1 ? 'This line has a ticket' : 'These lines have tickets',
      message: `${removed.join(', ')} ${removed.length === 1 ? 'stays' : 'stay'}; only the ${removed.length === 1 ? 'line is' : 'lines are'} removed from your note.`,
      confirmLabel: removed.length === 1 ? 'Remove line' : 'Remove lines',
    }))) return false;
    try {
      await mutation.mutateAsync({ notes });
      for (const n of notes) {
        const old = contentBefore(n.id);
        if (old !== n.content) await relinkNoteTickets(queryClient, userId, `note:${n.id}`, old, n.content);
      }
      toast.success('Personal notes saved');
      return true;
    } catch { return false; }
  };
  const updateNote = (index: number, key: 'title' | 'content', value: string) => setNotes((current) => current.map((note, itemIndex) => {
    if (itemIndex !== index) return note;
    const now = new Date().toISOString();
    return { ...note, [key]: value, createdAt: note.createdAt ?? now, updatedAt: now };
  }));
  const saveEssentials = async () => { try { await mutation.mutateAsync({ essentials }); setEditingEssentials(false); toast.success('Daily essentials saved'); } catch {} };
  const updateEssential = (index: number, key: 'label' | 'url', value: string) => setEssentials((current) => current.map((essential, itemIndex) => itemIndex === index ? { ...essential, [key]: value } : essential));
  const editEssential = (index: number) => { setActiveEssential(index); setEditingEssentials(true); };

  const content = <>
    {dialog}
    {isPending && <p className="text-sm text-slate-500">Loading your workspace…</p>}
    {isError && <p className="text-sm text-rose-600">Your workspace could not be loaded. <button onClick={() => refetch()} className="underline">Retry</button></p>}
    {data && <div className={drawer || notesOnly ? 'flex flex-1 flex-col gap-4' : 'grid gap-3 lg:grid-cols-3'}>
      {!notesOnly && <section className="rounded-2xl border border-[var(--apex-line,#E3E7EE)] bg-[var(--apex-wash,#F0F7FF)] p-4 dark:border-slate-700 dark:bg-slate-800/70">
        <div className="mb-1 flex items-center justify-between gap-3"><div><h3 className="text-sm font-semibold text-[var(--apex-ink,#0f172a)] dark:text-slate-100">Daily essentials</h3></div><button type="button" onClick={() => editingEssentials ? setEditingEssentials(false) : editEssential(activeEssential)} aria-expanded={editingEssentials} className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-[var(--apex-brand,#1d4ed8)] dark:hover:bg-slate-900" title="Edit selected essential"><Pencil size={15} /></button></div>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {data.essentials.map((essential, index) => essential.url && !editingEssentials ? <a key={essential.id} href={essential.url} target="_blank" rel="noopener noreferrer" className="group flex min-h-16 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-center text-xs font-semibold text-slate-700 transition hover:border-[var(--apex-brand-border,#93c5fd)] hover:text-[var(--apex-brand,#1d4ed8)] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"><span className="mb-1 flex size-6 items-center justify-center rounded-md bg-[var(--apex-brand-soft,#eff6ff)] text-[var(--apex-brand,#2563eb)] dark:bg-blue-950/50"><ExternalLink size={13} /></span>{essential.label}</a> : <button key={essential.id} type="button" onClick={() => editEssential(index)} className={`flex min-h-16 flex-col items-center justify-center rounded-xl border px-2 text-center text-xs font-medium transition hover:border-[var(--apex-brand-border,#93c5fd)] hover:text-[var(--apex-brand,#1d4ed8)] dark:border-slate-600 ${essential.url ? '' : 'border-dashed'} ${editingEssentials && activeEssential === index ? 'border-[var(--apex-brand,#3b82f6)] bg-[var(--apex-brand-soft,#eff6ff)] text-[var(--apex-brand,#1d4ed8)] dark:bg-blue-950/30' : 'border-slate-300 bg-white text-slate-500 dark:bg-slate-900'}`} aria-pressed={editingEssentials && activeEssential === index}>{essential.url ? <ExternalLink size={14} className="mb-1" /> : <Plus size={14} className="mb-1" />}{essential.label}</button>)}
        </div>
        {editingEssentials && essentials[activeEssential] && <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-700">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Editing {essentials[activeEssential].label || `Essential ${activeEssential + 1}`}</p>
          <div key={essentials[activeEssential].id} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]"><input value={essentials[activeEssential].label} maxLength={40} onChange={(event) => updateEssential(activeEssential, 'label', event.target.value)} aria-label={`Essential ${activeEssential + 1} link label`} className="min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[var(--apex-brand,#3b82f6)] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" /><input type="url" value={essentials[activeEssential].url} maxLength={500} onChange={(event) => updateEssential(activeEssential, 'url', event.target.value)} placeholder="https://…" aria-label={`Essential ${activeEssential + 1} link URL`} className="min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none focus:border-[var(--apex-brand,#3b82f6)] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" /></div>
          <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => { setEssentials(data.essentials); setEditingEssentials(false); }} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700">Cancel</button><button type="button" disabled={mutation.isPending} onClick={saveEssentials} className="rounded-lg bg-[var(--apex-brand,#18468B)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Save essentials</button></div>
        </div>}
      </section>}

      {drawer && <section className="apex-workspace-actions-box" aria-labelledby="get-things-done-title">
        <h3 id="get-things-done-title" className="apex-workspace-actions-title">Get Things Done</h3>
        <nav className="apex-workspace-action-strip" aria-label="Get Things Done quick actions">
        {quickActions.map((action) => <button key={action.id} type="button" className="apex-workspace-action" onClick={action.onSelect} title={action.label}>
          <span className="apex-workspace-action-icon">{action.icon}</span>
          <span className="apex-workspace-action-label">{action.label}</span>
        </button>)}
        <button
          type="button"
          className="apex-workspace-action apex-workspace-action-ticket"
          aria-disabled={!ticketGate.allowed || undefined}
          title={!ticketGate.allowed ? ticketGate.reason ?? 'Ticket creation is unavailable' : 'Create ticket'}
          onClick={() => { if (ticketGate.allowed) router.push('/tickets/new'); }}
        >
          <span className="apex-workspace-action-icon"><Ticket size={17} /></span>
          <span className="apex-workspace-action-label">Create Ticket</span>
        </button>
        {canCreateProject && <button type="button" className="apex-workspace-action apex-workspace-action-project" onClick={() => router.push('/projects?create=1')} title="Create project">
          <span className="apex-workspace-action-icon"><FolderPlus size={17} /></span>
          <span className="apex-workspace-action-label">Create Project</span>
        </button>}
        <button type="button" className="apex-workspace-action apex-workspace-action-leave" onClick={() => router.push('/leave')} title="Apply leave">
          <span className="apex-workspace-action-icon"><CalendarPlus size={17} /></span>
          <span className="apex-workspace-action-label">Apply Leave</span>
        </button>
        <button type="button" className="apex-workspace-action apex-workspace-action-edit" onClick={() => router.push('/settings?tab=appearance')} title="Edit hero bar appearance">
          <span className="apex-workspace-action-icon"><Pencil size={17} /></span>
          <span className="apex-workspace-action-label">Edit Hero Bar</span>
        </button>
        </nav>
      </section>}

      <section id={notesOnly ? 'notes' : undefined} className={`${notesOnly ? 'w-full ' : ''}rounded-2xl border border-[var(--apex-line,#E3E7EE)] bg-[var(--apex-wash,#F0F7FF)] p-4 dark:border-slate-700 dark:bg-slate-800/70 ${drawer ? 'flex flex-1 flex-col' : ''}`}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--apex-ink,#0f172a)] dark:text-slate-100"><StickyNote size={15} className="text-[var(--apex-brand,#18468B)]" /> {notesOnly ? 'Notes' : 'Personal notes'}</h3>
          {hiddenCount > 0 && <Link href="/settings?tab=profile#notes" className="text-[14px] font-semibold text-[var(--accent)] hover:underline">Show more</Link>}
        </div>
        <div className={`apex-sticky-note-stack ${drawer ? 'flex-1' : ''}`}>
          {firstEmpty >= 0 && !shown.some((entry) => entry.kind === 'personal' && entry.index === firstEmpty) && <button
            type="button"
            onClick={() => { setOpenedEmpty(firstEmpty); setActiveKey(notes[firstEmpty].id); }}
            className="flex min-h-12 items-center justify-center gap-2 rounded-[12px] border border-dashed border-[var(--accent)] bg-[var(--surface-card)] text-[14px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-subtle)]"
          ><Plus size={16} /> New note</button>}
          {shown.map((entry, position) => {
            const active = effectiveActive === entry.key;
            if (entry.kind === 'personal') {
              const index = entry.index;
              const note = notes[index];
              const stamp = noteDateTime(note.updatedAt ?? note.createdAt);
              return <article key={entry.key} className={`apex-sticky-note ${active ? 'is-active' : 'is-collapsed'}`} data-tone={position % 6}>
                <button type="button" className="apex-sticky-note-heading" onClick={() => toggleNote(entry.key)} aria-expanded={active}>
                  <span className="min-w-0 text-left"><span className="block truncate text-sm font-bold text-[var(--apex-ink,#0f172a)]">{note.title || `Note ${index + 1}`}</span><span className="mt-1 block truncate text-xs text-slate-600">{note.content || 'Tap to write this note'}</span></span>
                  <span className="shrink-0 text-right text-[10px] font-semibold uppercase tracking-wide text-slate-500"><span className="block">{stamp.date}</span>{stamp.time && <span className="mt-0.5 block">{stamp.time}</span>}</span>
                </button>
                {active && <div className="apex-sticky-note-body">
                  <input value={note.title} maxLength={80} onChange={(event) => updateNote(index, 'title', event.target.value)} aria-label={`Note ${index + 1} topic`} placeholder="Note topic" className="w-full border-0 border-b border-slate-900/15 bg-transparent px-0 pb-2 text-sm font-bold text-[var(--apex-ink,#0f172a)] outline-none focus:border-[var(--apex-brand,#2563eb)]" />
                  <div className="mt-2"><NoteTicketList
                    text={note.content}
                    source={`note:${note.id}`}
                    noteTitle={note.title || `Note ${index + 1}`}
                    beforeMake={async () => (notesChanged ? saveNotes() : true)}
                    editor={<textarea value={note.content} maxLength={1600} onChange={(event) => updateNote(index, 'content', event.target.value)} aria-label={`Note ${index + 1} content`} placeholder="Write your note…" className="min-h-32 w-full resize-y border-0 bg-transparent p-0 text-sm leading-6 text-slate-800 outline-none" />}
                  /></div>
                </div>}
              </article>;
            }
            const note = entry.meeting;
            const stamp = noteDateTime(note.startedAt);
            const firstLine = note.notes.split('\n').find((line) => line.trim()) ?? '';
            return <article key={entry.key} className={`apex-sticky-note ${active ? 'is-active' : 'is-collapsed'}`} data-tone={position % 6}>
              <button type="button" className="apex-sticky-note-heading" onClick={() => toggleNote(entry.key)} aria-expanded={active}>
                <span className="min-w-0 text-left"><span className="block truncate text-sm font-bold text-[var(--apex-ink,#0f172a)]">{note.agenda}</span><span className="mt-1 block truncate text-xs text-slate-600">{firstLine}</span></span>
                <span className="shrink-0 text-right text-[10px] font-semibold uppercase tracking-wide text-slate-500"><span className="block">{stamp.date}</span>{stamp.time && <span className="mt-0.5 block">{stamp.time}</span>}</span>
              </button>
              {active && <div className="apex-sticky-note-body">
                <NoteTicketList
                  text={note.notes}
                  source={note.id.startsWith('break:') ? note.id : `meeting:${note.id}`}
                  noteTitle={note.agenda}
                  meta={<p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span>{[note.kind === 'QUICK' ? 'Quick meeting' : 'Planned meeting', note.organizerName].filter(Boolean).join(' · ')}</span>
                    {note.ticketId && <a href={`/tickets/${note.ticketId}`} className="font-semibold text-[var(--apex-brand,#18468B)] hover:underline">Open ticket</a>}
                  </p>}
                />
              </div>}
            </article>;
          })}
          {!shown.length && firstEmpty < 0 && <p className="text-sm text-slate-500">No notes yet</p>}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2"><span /><button type="button" disabled={mutation.isPending || !notesChanged} onClick={() => void saveNotes()} className="rounded-lg bg-[var(--apex-brand,#18468B)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Save notes</button></div>
      </section>


    </div>}
  </>;

  return drawer || notesOnly ? content : <SectionFrame icon={ClipboardList} title="My workspace">{content}</SectionFrame>;
}
