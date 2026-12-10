'use client';

/**
 * Note-to-ticket (owner, 9 Dec 2026). Tick points in a note and make one ticket
 * from them, or a ticket each, without leaving the note. Tickets go through the
 * same POST /tickets/bulk as the Create ticket page, so every rule (department,
 * task type, who can assign whom, started workday) is the same. Afterwards the
 * note shows the ticket number next to each line it used.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Pencil, Ticket, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '@apex/core-identity';
import { api, unwrap } from '@apex/shared-auth';
import { PeoplePopup, Select, useConfirmDialog } from '@apex/shared-ui';
import { MultiSelect } from '@apex/shared-ui/components/multi-select';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { useTicketCreationGate } from '@apex/operations-tickets-lifecycle/components/ticket-creation-gate';
import { isActiveWorkdayRequiredError, WORKDAY_TODAY_QUERY_KEY } from '@apex/operations-tickets-lifecycle/shared/ticket-creation-gate';
import { companyPlanningNow, companyWallClockToIso } from '@apex/operations-tickets-lifecycle/shared/ticket-planning-date';
import { formatRole } from '@apex/operations-tickets-lifecycle/shared/ticket-vocabulary';
import { taskTypesApi } from '@/lib/api';

// DESIGN.md: 12px corners on fields and buttons, 40px fields, 12px bold caps labels.
const BTN = 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border text-[14px] font-semibold leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const OUTLINE = 'border-[var(--accent)] bg-[var(--surface-card)] text-[var(--accent)] enabled:hover:bg-[var(--accent-subtle)]';
const PRIMARY = 'border-[var(--accent)] bg-[var(--accent)] text-white enabled:hover:bg-[var(--accent-hover)]';
const FIELD = 'apex-input w-full !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--surface-card)] text-[14px] focus:!border-[var(--accent)]';
const INPUT = `${FIELD} h-10`;
const LOCKED = 'apex-input flex h-10 w-full items-center !rounded-[12px] !border-[var(--border-primary)] !bg-[var(--bg-primary)] px-3 text-[14px]';
const LABEL = 'mb-1 block text-[12px] font-bold uppercase leading-4 tracking-[0.06em] text-[var(--text-secondary)]';
const CHIP = 'inline-flex shrink-0 items-center rounded-full border border-[var(--accent)] bg-[var(--accent-subtle)] px-2 text-[12px] font-semibold leading-5 text-[var(--accent)] hover:underline';
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const TITLE_MAX = 120;

export type NoteTicketLink = { source: string; line: string; ticketId: string; code: string };

/** The points of a note: one per non-empty line, without the bullet or number in front. */
export function noteLines(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim()).filter(Boolean);
}

/**
 * Lines edited in place between two versions of a note (owner, 10 Dec 2026): old wording → new.
 * The two versions are lined up (longest common run of unchanged lines); where a run of old
 * lines was replaced by new ones, they are paired in order. A line simply removed has no pair.
 */
export function editedLines(oldText: string, newText: string): { from: string; to: string }[] {
  const a = noteLines(oldText);
  const b = noteLines(newText);
  const inA = new Set(a);
  const inB = new Set(b);
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const out: { from: string; to: string }[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    for (let k = 0; k < Math.min(removed.length, added.length); k++) {
      if (!inB.has(removed[k]) && !inA.has(added[k])) out.push({ from: removed[k], to: added[k] });
    }
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); i++; j++; }
    else if (j < b.length && (i === a.length || dp[i][j + 1] >= dp[i + 1][j])) { added.push(b[j]); j++; }
    else { removed.push(a[i]); i++; }
  }
  flush();
  return out;
}

function linksOf(qc: QueryClient, userId: string | undefined, source: string): NoteTicketLink[] {
  const data = qc.getQueryData<any>(['home-workspace', userId]);
  return ((data?.ticketLinks ?? []) as NoteTicketLink[]).filter((link) => link.source === source);
}

/** Ticket numbers of lines that were taken out of a note (not edited): the tickets themselves stay. */
export function removedTicketCodes(qc: QueryClient, userId: string | undefined, source: string, oldText: string, newText: string): string[] {
  const now = new Set(noteLines(newText));
  const edited = new Set(editedLines(oldText, newText).map((c) => c.from));
  const before = new Set(noteLines(oldText));
  return linksOf(qc, userId, source).filter((l) => before.has(l.line) && !now.has(l.line) && !edited.has(l.line)).map((l) => l.code);
}

/** After a note is saved: a line with a ticket that was edited keeps its ticket (owner, 10 Dec 2026). */
export async function relinkNoteTickets(qc: QueryClient, userId: string | undefined, source: string, oldText: string, newText: string) {
  const linked = new Set(linksOf(qc, userId, source).map((l) => l.line));
  const changes = editedLines(oldText, newText).filter((c) => linked.has(c.from));
  if (!changes.length) return;
  try {
    const workspace = await unwrap<any>(api.post('/home/workspace/ticket-links/relink', { source, changes }));
    qc.setQueryData(['home-workspace', userId], workspace);
  } catch { /* The note is saved; only the ticket number stays on the old wording. */ }
}

/** For notes that save as they are typed (meeting notes): call after each save with the text before and after. */
export function useNoteRelink(source: string) {
  const qc = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);
  return (oldText: string, newText: string) => relinkNoteTickets(qc, userId, source, oldText, newText);
}

function shortTitle(line: string) {
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

/** Ticket links for one note, read from the same Home workspace query Quick access uses. */
export function useNoteTicketLinks(userId: string | undefined, source: string) {
  const { data } = useQuery({
    queryKey: ['home-workspace', userId],
    queryFn: () => unwrap<any>(api.get('/home/workspace')),
    enabled: !!userId,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  return useMemo(() => {
    const byLine = new Map<string, NoteTicketLink[]>();
    for (const link of (data?.ticketLinks ?? []) as NoteTicketLink[]) {
      if (link.source !== source) continue;
      byLine.set(link.line, [...(byLine.get(link.line) ?? []), link]);
    }
    return byLine;
  }, [data, source]);
}

/** Tickets whose line is no longer in the note: the ticket stays, and stays reachable here. */
function RemovedLineTickets({ links, lines }: { links: Map<string, NoteTicketLink[]>; lines: string[] }) {
  const present = new Set(lines);
  // One ticket made from several removed lines is shown once.
  const orphans = [...new Map([...links.entries()].filter(([line]) => !present.has(line)).flatMap(([, l]) => l).map((l) => [l.ticketId, l] as const)).values()];
  if (!orphans.length) return null;
  return <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-primary)] py-2">
    <span className="mr-1 text-[12px] text-[var(--text-secondary)]">Removed lines</span>
    {orphans.map((link) => <a key={link.ticketId} href={`/tickets/${link.ticketId}`} title={link.line} className={CHIP}>{link.code}</a>)}
  </div>;
}

function TicketChips({ links }: { links?: NoteTicketLink[] }) {
  if (!links?.length) return null;
  return <span className="ml-auto flex shrink-0 flex-wrap justify-end gap-1">
    {links.map((link) => <a key={link.ticketId} href={`/tickets/${link.ticketId}`} className={CHIP}>{link.code}</a>)}
  </span>;
}

/**
 * A note's points. View: each line with its ticket numbers. Pick: tick boxes and
 * the "One ticket / N tickets" bar. Edit: the parent's own editor.
 */
export function NoteTicketList({ text, source, noteTitle, editor, startEditing = false, beforeMake, meta, placement = 'modal', boxed = false }: {
  text: string;
  /** "side": the ticket form opens as a panel on the right of the screen this list sits in (the meeting screen). */
  placement?: 'modal' | 'side';
  /** Draw the points in their own white box (the meeting screen has no box of its own). */
  boxed?: boolean;
  source: string;
  noteTitle: string;
  editor?: ReactNode;
  startEditing?: boolean;
  /** Runs before ticking starts, e.g. to save unsaved note text. `false` stops it. */
  beforeMake?: () => Promise<unknown> | unknown;
  meta?: ReactNode;
}) {
  const user = useAuthStore((state) => state.user);
  const links = useNoteTicketLinks(user?.id, source);
  const gate = useTicketCreationGate();
  const lines = useMemo(() => noteLines(text), [text]);
  const [mode, setMode] = useState<'view' | 'edit' | 'pick'>(() => (editor && (startEditing || !links.size) ? 'edit' : 'view'));
  const [picked, setPicked] = useState<number[]>([]);
  const [popup, setPopup] = useState<'one' | 'each' | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  // Lines that already have tickets: say so before making them again (owner, 10 Dec 2026).
  const openPopup = async (kind: 'one' | 'each') => {
    const already = picked.map((i) => lines[i]).filter((line) => links.has(line));
    if (already.length) {
      const ok = await confirm({
        title: already.length === 1 ? 'This line already has a ticket' : 'These lines already have tickets',
        message: <ul className="grid gap-1">{already.map((line) => <li key={line} className="flex items-start justify-between gap-3"><span className="min-w-0 break-words">{line}</span><span className="shrink-0 font-semibold text-[var(--accent)]">{links.get(line)!.map((l) => l.code).join(', ')}</span></li>)}</ul>,
        confirmLabel: 'Make anyway',
        tone: 'primary',
      });
      if (!ok) return;
    }
    setPopup(kind);
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const BOX = boxed ? 'rounded-[14px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-4 py-2 text-left text-[var(--text-primary)] shadow-[0_8px_24px_rgba(0,11,43,.16)]' : '';

  const startPicking = async () => {
    if (!gate.allowed) return;
    if ((await beforeMake?.()) === false) return;
    setPicked([]);
    setMode('pick');
  };
  const stopPicking = () => { setPicked([]); setMode(editor && startEditing ? 'edit' : 'view'); };
  const toggle = (index: number) => setPicked((current) => current.includes(index) ? current.filter((i) => i !== index) : [...current, index].sort((a, b) => a - b));
  const pickedLines = picked.map((i) => lines[i]).filter(Boolean);

  const makeButton = <button
    type="button"
    onClick={startPicking}
    disabled={!lines.length || !gate.allowed}
    title={!gate.allowed ? gate.reason ?? 'Ticket creation is unavailable' : undefined}
    className={`${BTN} ${PRIMARY} h-8 px-3`}
  >Make tickets</button>;

  if (mode === 'edit') {
    return <div>
      {editor}
      <RemovedLineTickets links={links} lines={lines} />
      <div className="mt-2 flex items-center justify-end gap-2">{makeButton}</div>
    </div>;
  }

  if (mode === 'view') {
    return <div className={BOX}>
      <ul className="divide-y divide-[var(--border-primary)]">
        {lines.map((line, index) => {
          const lineLinks = links.get(line);
          return <li key={`${index}-${line}`} className={`flex items-start gap-2 py-2 text-[14px] leading-5 ${lineLinks ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
            <span className="min-w-0 break-words">{line}</span><TicketChips links={lineLinks} />
          </li>;
        })}
      </ul>
      <RemovedLineTickets links={links} lines={lines} />
      {meta}
      <div className="mt-2 flex items-center justify-end gap-2">
        {editor && <button type="button" onClick={() => setMode('edit')} className={`${BTN} ${OUTLINE} h-8 px-3`}>Edit</button>}
        {makeButton}
      </div>
    </div>;
  }

  return <div ref={rootRef} className={BOX}>
    <ul className="divide-y divide-[var(--border-primary)]">
      {lines.map((line, index) => <li key={`${index}-${line}`}>
        <label className="flex cursor-pointer items-start gap-2.5 py-2 text-[14px] leading-5 text-[var(--text-primary)]">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" checked={picked.includes(index)} onChange={() => toggle(index)} aria-label={`Select ${line}`} />
          <span className="min-w-0 break-words">{line}</span><TicketChips links={links.get(line)} />
        </label>
      </li>)}
    </ul>
    <RemovedLineTickets links={links} lines={lines} />
    {dialog}
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-primary)] pt-2">
      <span className="text-[14px] font-semibold text-[var(--text-primary)]">{picked.length} selected</span>
      <span className="flex flex-wrap gap-2">
        <button type="button" onClick={stopPicking} className={`${BTN} ${OUTLINE} h-8 px-3`}>Cancel</button>
        <button type="button" disabled={!picked.length} onClick={() => void openPopup('one')} className={`${BTN} ${OUTLINE} h-8 px-3`}>One ticket</button>
        <button type="button" disabled={picked.length < 2} onClick={() => void openPopup('each')} className={`${BTN} ${PRIMARY} h-8 px-3`}>{picked.length > 1 ? `${picked.length} tickets` : 'Separate tickets'}</button>
      </span>
    </div>
    {popup && (placement === 'side'
      ? <NoteTicketsSide anchor={rootRef.current}>
        <NoteTicketsPopup shell="side" mode={popup} lines={pickedLines} source={source} noteTitle={noteTitle} onClose={() => setPopup(null)} onCreated={() => { setPopup(null); stopPicking(); }} />
      </NoteTicketsSide>
      : <NoteTicketsLayer>
        <NoteTicketsPopup mode={popup} lines={pickedLines} source={source} noteTitle={noteTitle} onClose={() => setPopup(null)} onCreated={() => { setPopup(null); stopPicking(); }} />
      </NoteTicketsLayer>)}
  </div>;
}

/**
 * The ticket pop-up stands on its own (owner, 10 Dec 2026): it is drawn above
 * everything, and while it is open the Quick access panel steps aside (hidden,
 * not closed), so a click beside the pop-up cannot close the panel under it.
 * Cancel, × or Create bring the panel back with the ticks as they were.
 */
function NoteTicketsLayer({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.body.setAttribute('data-note-tickets-open', '');
    return () => document.body.removeAttribute('data-note-tickets-open');
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(<div className="relative z-[10001]">{children}</div>, document.body);
}

/**
 * During a meeting the ticket form sits inside the frozen meeting screen, as a
 * panel on its right (owner, 10 Dec 2026); the meeting moves left to make room.
 */
function NoteTicketsSide({ anchor, children }: { anchor: HTMLElement | null; children: ReactNode }) {
  const host = anchor?.closest<HTMLElement>('[data-note-side-host]') ?? null;
  useEffect(() => {
    if (!host) return;
    host.setAttribute('data-note-side-open', '');
    return () => host.removeAttribute('data-note-side-open');
  }, [host]);
  if (!host) return <NoteTicketsLayer>{children}</NoteTicketsLayer>;
  return createPortal(children, host);
}

type Override = { taskTypeId?: string; priority?: string; dueDate?: string };

/** The Create ticket pop-up for ticked points: one ticket, or one per point. */
export function NoteTicketsPopup({ mode, lines, source, noteTitle, onClose, onCreated, shell = 'modal' }: {
  shell?: 'modal' | 'side';
  mode: 'one' | 'each';
  lines: string[];
  source: string;
  noteTitle: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const user = useAuthStore((state) => state.user);
  const qc = useQueryClient();
  const roleName = String((user?.role as any)?.name ?? user?.role ?? '').toUpperCase();
  const isEmployee = roleName === 'EMPLOYEE' || roleName === 'INTERN';
  const lockDept = isEmployee || roleName === 'TEAM_LEAD';
  const myDeptId = (user as any)?.department?.id ?? '';
  const today = companyPlanningNow();

  const [title, setTitle] = useState(shortTitle(lines[0] ?? noteTitle));
  const [description, setDescription] = useState(lines.length > 1 ? lines.map((l) => `• ${l}`).join('\n') : (lines[0]?.length ?? 0) > TITLE_MAX ? lines[0] : '');
  const [departmentId, setDepartmentId] = useState(myDeptId);
  const [taskTypeId, setTaskTypeId] = useState('');
  const [taskSubtypeId, setTaskSubtypeId] = useState('');
  const [assigneeIds, setAssigneeIds] = useState<string[]>(user?.id ? [user.id] : []);
  const [priority, setPriority] = useState('MEDIUM');
  const [startDate, setStartDate] = useState(today.date);
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [overrides, setOverrides] = useState<Record<number, Override>>({});
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => departmentsApi.getAll() as Promise<any[]> });
  const { data: assignees = [] } = useQuery({
    queryKey: ['ticket-creation-assignees'],
    queryFn: () => ticketsApi.getCreationAssignees() as Promise<any[]>,
    enabled: !isEmployee,
  });
  const { data: taskTypes = [] } = useQuery({
    queryKey: ['task-types', departmentId],
    queryFn: () => taskTypesApi.getByDepartment(departmentId) as Promise<any[]>,
    enabled: !!departmentId,
  });
  const typeList: any[] = Array.isArray(taskTypes) ? taskTypes : [];
  const subtypes: any[] = typeList.find((t) => t.id === taskTypeId)?.subtypes ?? [];
  const deptName = (Array.isArray(departments) ? departments : []).find((d: any) => d.id === departmentId)?.name ?? (user as any)?.department?.name ?? '';
  const typeName = (id: string) => typeList.find((t) => t.id === id)?.name ?? '';

  const startIso = () => companyWallClockToIso(startDate, startDate === today.date ? today.time : '09:00');
  const payloadFor = (rowTitle: string, rowDescription: string, o: Override = {}) => ({
    type: 'TASK',
    title: rowTitle,
    description: rowDescription || undefined,
    category: 'OPERATIONS',
    departmentId: departmentId || undefined,
    taskTypeId: o.taskTypeId || taskTypeId || undefined,
    taskSubtypeId: (!o.taskTypeId || o.taskTypeId === taskTypeId) && taskSubtypeId ? taskSubtypeId : undefined,
    assignedToId: assigneeIds[0] || undefined,
    assigneeIds: assigneeIds.length ? assigneeIds : undefined,
    priority: o.priority || priority,
    dueDate: companyWallClockToIso(o.dueDate || dueDate, o.dueDate ? '' : dueTime),
    scheduledStartAt: startDate ? startIso() : undefined,
  });

  const create = async () => {
    const problems: string[] = [];
    if (mode === 'one' && !title.trim()) problems.push('Title is required');
    if (!departmentId) problems.push('Department is required');
    if (!taskTypeId) problems.push('Task type is required');
    if (!assigneeIds.length) problems.push('Assigned to is required');
    if (!dueDate) problems.push('Due date is required');
    if (startDate && dueDate && startDate > dueDate) problems.push('Start date is after the due date');
    setErrors(problems);
    if (problems.length || busy) return;

    const rows = mode === 'one'
      ? [payloadFor(title.trim(), description.trim())]
      : lines.map((line, i) => payloadFor(shortTitle(line), line.length > TITLE_MAX ? line : '', overrides[i]));
    setBusy(true);
    try {
      const created = await ticketsApi.createBulk(rows) as any[];
      const links = mode === 'one'
        ? lines.map((line) => ({ line, ticketId: created[0]?.id }))
        : lines.map((line, i) => ({ line, ticketId: created[i]?.id }));
      try {
        const workspace = await unwrap<any>(api.post('/home/workspace/ticket-links', { source, links: links.filter((l) => l.ticketId) }));
        qc.setQueryData(['home-workspace', user?.id], workspace);
      } catch { /* The tickets exist; only the note's ticket numbers are missing. */ }
      qc.invalidateQueries({ queryKey: ['tickets'] });
      const codes = created.map((t: any) => t.ticketId).filter(Boolean);
      toast.success(codes.length === 1 ? `Created ${codes[0]}` : `Created ${codes.length} tickets: ${codes.join(', ')}`, { duration: 6000 });
      onCreated();
    } catch (err: any) {
      if (isActiveWorkdayRequiredError(err)) qc.invalidateQueries({ queryKey: WORKDAY_TODAY_QUERY_KEY });
      const rowErrors = Array.isArray(err?.errors) ? err.errors.map((e: any) => e.error) : [];
      setErrors(rowErrors.length ? rowErrors : [err?.message || 'Could not create the tickets']);
    } finally {
      setBusy(false);
    }
  };

  const count = mode === 'one' ? 1 : lines.length;
  const label = mode === 'one' ? 'Create ticket' : `Create ${count} tickets`;
  const typeOptions = <><option value="">Choose</option>{typeList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</>;

  const footer = <div className="flex justify-end gap-2">
    <button type="button" onClick={onClose} className={`${BTN} ${OUTLINE} h-10 px-4`}>Cancel</button>
    <button type="button" onClick={create} disabled={busy} className={`${BTN} ${PRIMARY} h-10 px-4`}>{busy ? 'Creating…' : label}</button>
  </div>;

  const fields = (
    <div className="grid gap-3.5">
      {errors.length > 0 && <div role="alert" className="rounded-[14px] border border-[#F8DCDC] bg-[#FEF6F6] px-3.5 py-3 text-[14px] leading-5 text-[#8F2F2F]">{errors.join(' · ')}</div>}
      {mode === 'one' && <>
        <div><label className={LABEL} htmlFor="nt-title">Title *</label><input id="nt-title" className={INPUT} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label className={LABEL} htmlFor="nt-desc">Description</label><textarea id="nt-desc" className={`${FIELD} min-h-[88px] py-2`} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      </>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <span className={LABEL}>Department *</span>
          {lockDept ? <div className={LOCKED}>{deptName || '—'}</div> : <Select className="w-full" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setTaskTypeId(''); setTaskSubtypeId(''); }} triggerClassName={INPUT} aria-label="Department">
            <option value="">Choose</option>
            {(Array.isArray(departments) ? departments : []).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>}
        </div>
        <div>
          <span className={LABEL}>Assigned to *</span>
          {isEmployee ? <div className={LOCKED}>Assigned to you</div> : <MultiSelect
            label="Assigned to"
            options={(Array.isArray(assignees) ? assignees : []).map((u: any) => ({ value: u.id, label: u.name, sublabel: [formatRole(u.role), u.departmentName].filter(Boolean).join(' • '), avatar: u.avatar }))}
            value={assigneeIds}
            onChange={setAssigneeIds}
            placeholder="Choose"
          />}
        </div>
        <div>
          <span className={LABEL}>Task type *</span>
          <Select className="w-full" value={taskTypeId} onChange={(e) => { setTaskTypeId(e.target.value); setTaskSubtypeId(''); }} triggerClassName={INPUT} aria-label="Task type">{typeOptions}</Select>
        </div>
        <div>
          <span className={LABEL}>Subtype</span>
          <Select className="w-full" value={taskSubtypeId} onChange={(e) => setTaskSubtypeId(e.target.value)} triggerClassName={INPUT} aria-label="Subtype">
            <option value="">None</option>
            {subtypes.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>
        <div>
          <span className={LABEL}>Priority *</span>
          <Select className="w-full" value={priority} onChange={(e) => setPriority(e.target.value)} triggerClassName={INPUT} aria-label="Priority">
            {PRIORITIES.map((p) => <option key={p} value={p}>{p[0] + p.slice(1).toLowerCase()}</option>)}
          </Select>
        </div>
        <div><label className={LABEL} htmlFor="nt-start">Start date</label><input id="nt-start" type="date" className={INPUT} value={startDate} min={today.date} onChange={(e) => setStartDate(e.target.value)} /></div>
        <div><label className={LABEL} htmlFor="nt-due">Due date *</label><input id="nt-due" type="date" className={INPUT} value={dueDate} min={startDate || today.date} onChange={(e) => setDueDate(e.target.value)} /></div>
        <div><label className={LABEL} htmlFor="nt-time">Due time</label><input id="nt-time" type="time" className={INPUT} value={dueTime} onChange={(e) => setDueTime(e.target.value)} /></div>
      </div>

      {mode === 'each' && <ul className="divide-y divide-[var(--border-primary)] rounded-[14px] border border-[var(--border-primary)]">
        {lines.map((line, i) => {
          const o = overrides[i] ?? {};
          const changed = !!(o.taskTypeId || o.priority || o.dueDate);
          const setO = (patch: Override) => setOverrides((current) => ({ ...current, [i]: { ...current[i], ...patch } }));
          return <li key={i} className="px-3 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="w-4 shrink-0 text-[12px] text-[var(--text-secondary)]">{i + 1}</span>
              <span className={`min-w-0 flex-1 truncate text-[14px] ${changed ? 'font-semibold' : ''}`} title={line}>{shortTitle(line)}</span>
              {changed
                ? <span className="shrink-0 rounded-full border border-[var(--accent)] bg-[var(--accent-subtle)] px-2 text-[12px] font-semibold leading-5 text-[var(--accent)]">Changed</span>
                : <span className="shrink-0 text-[12px] text-[var(--text-secondary)]">{dueDate ? new Date(`${dueDate}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : ''}</span>}
              <button type="button" onClick={() => setOpenRow(openRow === i ? null : i)} aria-label={`Change ticket ${i + 1}`} aria-expanded={openRow === i} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] text-[var(--accent)] hover:bg-[var(--accent-subtle)]"><Pencil size={16} /></button>
            </div>
            {openRow === i && <div className="mt-2 grid grid-cols-1 gap-2 pl-6 sm:grid-cols-3">
              <Select className="w-full" value={o.taskTypeId ?? ''} onChange={(e) => setO({ taskTypeId: e.target.value || undefined })} triggerClassName={`${FIELD} h-8 text-[12px]`} aria-label={`Task type for ticket ${i + 1}`}>
                <option value="">{typeName(taskTypeId) || 'Same task type'}</option>
                {typeList.filter((t) => t.id !== taskTypeId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
              <Select className="w-full" value={o.priority ?? ''} onChange={(e) => setO({ priority: e.target.value || undefined })} triggerClassName={`${FIELD} h-8 text-[12px]`} aria-label={`Priority for ticket ${i + 1}`}>
                <option value="">{priority[0] + priority.slice(1).toLowerCase()}</option>
                {PRIORITIES.filter((p) => p !== priority).map((p) => <option key={p} value={p}>{p[0] + p.slice(1).toLowerCase()}</option>)}
              </Select>
              <input type="date" className={`${FIELD} h-8 text-[12px]`} value={o.dueDate ?? dueDate} min={startDate || today.date} onChange={(e) => setO({ dueDate: e.target.value && e.target.value !== dueDate ? e.target.value : undefined })} aria-label={`Due date for ticket ${i + 1}`} />
            </div>}
          </li>;
        })}
      </ul>}
    </div>
  );

  if (shell === 'side') {
    // Inside the meeting screen: a floating card on the right; the meeting stays in the middle (owner, 10 Dec 2026).
    return <aside
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-tickets-title"
      className="absolute right-6 top-1/2 z-10 flex max-h-[calc(100%-3rem)] w-[min(25rem,calc(100%-2rem))] -translate-y-1/2 flex-col overflow-hidden rounded-[20px] bg-[var(--surface-card)] text-left text-[14px] text-[var(--text-primary)] shadow-[0_16px_40px_rgba(0,11,43,0.32)]"
    >
      <header className="flex items-center justify-between gap-3 border-b border-[var(--border-primary)] px-5 py-4">
        <span className="flex items-center gap-2.5">
          <Ticket size={20} className="text-[var(--accent)]" />
          <h2 id="note-tickets-title" className="m-0 text-[16px] font-bold leading-6 tracking-normal">{label}</h2>
        </span>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="inline-flex h-8 w-8 items-center justify-center rounded-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"><X size={18} /></button>
      </header>
      <div className="min-h-0 overflow-y-auto px-5 py-4">{fields}</div>
      <footer className="border-t border-[var(--border-primary)] px-5 py-3.5">{footer}</footer>
    </aside>;
  }

  return <PeoplePopup
    title={label}
    icon={<Ticket size={20} className="text-[var(--accent)]" />}
    labelledBy="note-tickets-title"
    width={560}
    dismissPolicy="data-entry"
    busy={busy}
    onClose={onClose}
    footer={footer}
  >
    {fields}
  </PeoplePopup>;
}
