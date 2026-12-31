'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ListTodo, Star, Ticket } from 'lucide-react';
import { todosApi, type MyTodo } from '@apex/operations-tickets-lifecycle/api';
import { PeoplePopup, peopleBtn, TicketTag } from '@apex/shared-ui';
import { Failure, FIELD, LABEL } from './my-work-dialogs';

const SMALL = `${peopleBtn.outline} ${peopleBtn.small} max-sm:!h-11`;
type Change = Parameters<typeof todosApi.update>[1];
interface Notice { text: string; undo?: string; ticket?: { id: string; ticketId: string } }

/** What a person can do with their to-dos, and the line that says what just happened. */
export function useTodoActions() {
  const qc = useQueryClient();
  const [notice, setNotice] = useState<Notice | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['tickets'] }); };
  const change = useMutation({
    mutationFn: ({ todo, body }: { todo: Pick<MyTodo, 'id' | 'title'>; body: Change }) => todosApi.update(todo.id, body),
    onMutate: () => setNotice(null),
    onSuccess: (_, { todo, body }) => {
      if (body.status === 'DONE') setNotice({ text: `Done: ${todo.title}`, undo: todo.id });
      if (body.status === 'CANCELLED') setNotice({ text: `Removed: ${todo.title}`, undo: todo.id });
    },
    onSettled: refresh,
  });
  const toTicket = useMutation({
    mutationFn: (todo: MyTodo) => todosApi.toTicket(todo.id),
    onMutate: () => setNotice(null),
    onSuccess: (ticket, todo) => setNotice({ text: `${todo.title} is now a ticket.`, ticket }),
    onSettled: refresh,
  });
  const busy = change.isPending || toTicket.isPending;
  const start = (run: () => void) => { change.reset(); toTicket.reset(); run(); };
  return {
    busy, notice, error: change.error ?? toTicket.error,
    change: (todo: Pick<MyTodo, 'id' | 'title'>, body: Change) => start(() => change.mutate({ todo, body })),
    toTicket: (todo: MyTodo) => start(() => toTicket.mutate(todo)),
  };
}
export type TodoActions = ReturnType<typeof useTodoActions>;

export function TodoNotice({ actions }: { actions: TodoActions }) {
  const { notice, error, busy } = actions;
  return (
    <>
      <Failure error={error} fallback="The to-do could not be changed. Please try again." />
      <div role="status" className="text-[14px] text-[var(--text-primary)] [overflow-wrap:anywhere] empty:hidden">
        {notice && (
          <>
            {notice.text}{' '}
            {notice.undo && <button type="button" disabled={busy} className="font-semibold text-[var(--accent-text)] underline max-sm:min-h-[44px]" onClick={() => actions.change({ id: notice.undo as string, title: '' }, { status: 'OPEN' })}>Undo</button>}
            {notice.ticket && <Link href={`/tickets/${notice.ticket.id}`} className="font-semibold text-[var(--accent-text)] underline">Open {notice.ticket.ticketId}</Link>}
          </>
        )}
      </div>
    </>
  );
}

export function TodoRow({ todo, due, actions, onOpen }: { todo: MyTodo; due: ReactNode; actions: TodoActions; onOpen: () => void }) {
  return (
    <li className="flex items-start gap-3 border-t border-[var(--border-primary)] py-3 first:border-t-0 max-sm:flex-col">
      <div className="min-w-0 flex-1 max-sm:w-full">
        <button type="button" onClick={onOpen} className="block text-left text-[14px] font-semibold leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere] hover:text-[var(--accent-text)] hover:underline max-sm:min-h-[44px]">{todo.title}</button>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] leading-4 text-[var(--text-secondary)]">
          <TicketTag>To-do</TicketTag>
          {due}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <button type="button" aria-label={todo.important ? `Mark ${todo.title} not important` : `Mark ${todo.title} important`} title={todo.important ? 'Important. Select to unmark.' : 'Mark important'} disabled={actions.busy} className={`${SMALL} max-sm:!w-11`} onClick={() => actions.change(todo, { important: !todo.important })}>
          <Star size={14} aria-hidden="true" fill={todo.important ? 'currentColor' : 'none'} />
        </button>
        <button type="button" aria-label={`Make ${todo.title} a ticket`} disabled={actions.busy} className={SMALL} onClick={() => actions.toTicket(todo)}><Ticket size={14} aria-hidden="true" />Make ticket</button>
        <button type="button" aria-label={`Finish ${todo.title}`} disabled={actions.busy} className={SMALL} onClick={() => actions.change(todo, { status: 'DONE' })}><Check size={14} aria-hidden="true" />Done</button>
      </div>
    </li>
  );
}

/** Adds a to-do, or edits one. */
export function TodoDialog({ todo, today, actions, onDone, onClose }: { todo: MyTodo | null; today: string; actions: TodoActions; onDone: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(todo?.title ?? '');
  const [notes, setNotes] = useState(todo?.notes ?? '');
  const [date, setDate] = useState(todo?.due.dueDay ?? '');
  const [important, setImportant] = useState(todo?.important ?? false);
  const save = useMutation({
    mutationFn: () => {
      const body = { title: title.trim(), notes: notes.trim() || null, dueDate: date || null, important };
      return todo ? todosApi.update(todo.id, body) : todosApi.create(body);
    },
    onSuccess: onDone,
  });
  return (
    <PeoplePopup title={todo ? 'Edit to-do' : 'Add a to-do'} subtitle="Only you can see your to-dos" icon={<ListTodo size={18} />} onClose={onClose} busy={save.isPending} width={440}
      footer={<>
        {todo && <button type="button" className={`${peopleBtn.softDanger} mr-auto`} disabled={save.isPending} onClick={() => { actions.change(todo, { status: 'CANCELLED' }); onClose(); }}>Remove</button>}
        <button type="button" className={peopleBtn.outline} disabled={save.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={!title.trim() || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : todo ? 'Save' : 'Add to-do'}</button>
      </>}>
      <div>
        <label htmlFor="todo-title" className={LABEL}>What needs doing?</label>
        <input id="todo-title" type="text" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={`${FIELD} h-10 max-sm:h-11`} />
      </div>
      <div>
        <label htmlFor="todo-date" className={LABEL}>Due date (optional)</label>
        <input id="todo-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${FIELD} h-10 max-sm:h-11`} />
      </div>
      <label className="flex min-h-[44px] items-center gap-2 text-[14px] text-[var(--text-primary)]">
        <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Important to me
      </label>
      <div>
        <label htmlFor="todo-notes" className={LABEL}>Notes (optional)</label>
        <textarea id="todo-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${FIELD} py-2`} />
      </div>
      <Failure error={save.error} fallback="The to-do could not be saved. Please try again." />
    </PeoplePopup>
  );
}
