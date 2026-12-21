'use client';

// The wheel's own pop-ups: Daily priorities (saved with your workspace on the
// server, up to 30 tasks) and Reminders (kept in this browser).
// Forms: they close with × only, never on an outside click.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, Bell, Check, ListTodo, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { PeoplePopup } from '@apex/shared-ui';
import { dashboardApi } from '../../api';
import type { HomeWorkspace } from '../home-types';
import { addReminder, askReminderPermission, REMINDER_LIMIT, removeReminder, useReminders } from './reminders-store';

const field = 'min-w-0 rounded-[10px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-3 py-2 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--apex-brand,#18468B)]';
const filled = 'inline-flex items-center gap-1.5 rounded-[10px] bg-[var(--apex-brand,#18468B)] px-3.5 py-2 text-[14px] font-semibold text-white hover:bg-[var(--accent-hover,#0f3266)] disabled:opacity-50';
const outline = 'rounded-full border border-[var(--apex-brand-border,rgba(24,70,139,.35))] px-3 py-1.5 text-[12px] font-semibold text-[var(--apex-brand,#18468B)] hover:bg-[var(--apex-brand-soft,rgba(24,70,139,.1))]';
const sectionTitle = 'mb-1.5 text-[12px] font-bold uppercase tracking-wider text-[var(--text-secondary)]';
const row = 'flex items-center gap-3 rounded-[12px] border border-[var(--border-primary)] px-3 py-2';

// ── Daily priorities ────────────────────────────────────────────────────────
type Task = HomeWorkspace['checklist'][number];
type Priority = Task['priority'];
const TASK_LIMIT = 30;
const ORDER: Priority[] = ['HIGH', 'MEDIUM', 'LOW'];
const PRIORITY: Record<Priority, { label: string; chip: string }> = {
  HIGH: { label: 'High', chip: 'bg-rose-100 text-rose-700' },
  MEDIUM: { label: 'Medium', chip: 'bg-amber-100 text-amber-800' },
  LOW: { label: 'Low', chip: 'bg-teal-100 text-teal-700' },
};
const nextPriority = (p: Priority): Priority => ORDER[(ORDER.indexOf(p) + 1) % ORDER.length];

export function PrioritiesPopup({ userId, onClose }: { userId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const queryKey = ['home-workspace', userId];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => dashboardApi.getHomeWorkspace() as Promise<HomeWorkspace>,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: (checklist: Task[]) => dashboardApi.updateHomeWorkspace({ checklist }) as Promise<HomeWorkspace>,
    onMutate: async (checklist) => {
      // show the change at once; put it back if the server says no
      await qc.cancelQueries({ queryKey });
      const before = qc.getQueryData<HomeWorkspace>(queryKey);
      if (before) qc.setQueryData(queryKey, { ...before, checklist });
      return { before };
    },
    onError: (e: any, _v, ctx) => { if (ctx?.before) qc.setQueryData(queryKey, ctx.before); toast.error(e?.message ?? 'Your priorities could not be saved'); },
    onSuccess: (next) => qc.setQueryData(queryKey, next),
  });
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<Priority>('MEDIUM');
  const input = useRef<HTMLInputElement>(null);

  const tasks = useMemo(() => data?.checklist ?? [], [data]);
  const done = tasks.filter((t) => t.done).length;
  const sorted = useMemo(() => [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority)), [tasks]);
  const full = tasks.length >= TASK_LIMIT;

  const add = () => {
    const value = text.trim();
    if (!value || full) return;
    save.mutate([...tasks, { id: crypto.randomUUID(), text: value.slice(0, 160), done: false, priority }]);
    setText('');
    input.current?.focus();
  };
  const update = (id: string, patch: Partial<Task>) => save.mutate(tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  return (
    <PeoplePopup title="Daily priorities" subtitle={tasks.length ? `${done} of ${tasks.length} done` : undefined} icon={<ListTodo size={20} />} onClose={onClose} dismissPolicy="data-entry" width={560}>
      {isPending ? <p className="py-6 text-center text-[14px] text-[var(--text-secondary)]">Loading…</p>
        : isError ? <p className="py-6 text-center text-[14px] text-rose-600">Your priorities could not be loaded. <button type="button" onClick={() => refetch()} className="underline">Retry</button></p>
        : <>
          <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex flex-wrap items-center gap-2">
            <input ref={input} autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={160} disabled={full} placeholder={full ? '30 tasks: clear some first' : 'Add a task for today…'} aria-label="New task" className={`${field} flex-1`} />
            <div role="radiogroup" aria-label="Priority" className="flex rounded-[10px] bg-[var(--bg-tertiary)] p-0.5">
              {ORDER.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={priority === p} onClick={() => setPriority(p)} className={`rounded-[8px] px-2.5 py-1.5 text-[12px] font-semibold ${priority === p ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'}`}>{PRIORITY[p].label}</button>
              ))}
            </div>
            <button type="submit" disabled={!text.trim() || full} className={filled}><Plus size={15} aria-hidden="true" /> Add</button>
          </form>
          {tasks.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {sorted.map((t) => (
                <li key={t.id} className={row}>
                  <button type="button" onClick={() => update(t.id, { done: !t.done })} aria-label={`${t.done ? 'Mark not done' : 'Mark done'}: ${t.text}`} className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${t.done ? 'border-[var(--apex-brand,#18468B)] bg-[var(--apex-brand,#18468B)] text-white' : 'border-[var(--border-primary)] hover:border-[var(--apex-brand,#18468B)]'}`}>
                    {t.done && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                  </button>
                  <span className={`min-w-0 flex-1 text-[14px] ${t.done ? 'text-[var(--text-secondary)] line-through' : 'text-[var(--text-primary)]'}`}>{t.text}</span>
                  <button type="button" onClick={() => update(t.id, { priority: nextPriority(t.priority) })} title="Change the priority" className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-bold ${PRIORITY[t.priority].chip}`}>{PRIORITY[t.priority].label}</button>
                  <button type="button" onClick={() => save.mutate(tasks.filter((x) => x.id !== t.id))} aria-label={`Delete ${t.text}`} className="shrink-0 rounded-md p-1 text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600"><Trash2 size={14} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
          {done > 0 && (
            <div className="flex justify-end">
              <button type="button" onClick={() => save.mutate(tasks.filter((t) => !t.done))} className="rounded-md px-2 py-1 text-[12px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]">Clear {done} done</button>
            </div>
          )}
        </>}
    </PeoplePopup>
  );
}

// ── Reminders ───────────────────────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const reminderClock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function until(at: number, now: number) {
  const m = Math.round((at - now) / 60_000);
  if (m <= 0) return 'now';
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return `in ${h}h${m % 60 ? ` ${m % 60}m` : ''}`;
}
function dayOf(at: number) {
  const d = new Date(at), t = new Date();
  if (d.toDateString() === t.toDateString()) return '';
  t.setDate(t.getDate() + 1);
  return d.toDateString() === t.toDateString() ? 'Tomorrow, ' : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, `;
}

export function RemindersPopup({ userId, onClose }: { userId: string; onClose: () => void }) {
  const items = useReminders(userId);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(t); }, []);
  const [text, setText] = useState('');
  const [time, setTime] = useState(() => { const d = new Date(Date.now() + 30 * 60_000); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0); return hhmm(d); });

  const upcoming = items.filter((r) => !r.shownAt);
  const due = items.filter((r) => r.shownAt);

  const add = (at: number) => {
    void askReminderPermission();
    if (!addReminder(userId, text.trim() || 'Reminder', at)) { toast.error(`You can have up to ${REMINDER_LIMIT} reminders.`); return; }
    toast.success(`Reminder set for ${reminderClock(at)}`);
    setText('');
  };
  const addAtTime = () => {
    const [h, m] = time.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;
    const d = new Date(); d.setHours(h, m, 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); // that time has passed today: tomorrow
    add(d.getTime());
  };

  return (
    <PeoplePopup title="Reminders" icon={<Bell size={20} />} onClose={onClose} dismissPolicy="data-entry" width={560}>
      <div className="rounded-[12px] border border-[var(--border-primary)] p-3">
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAtTime(); } }} maxLength={120} placeholder="Remind me to…" aria-label="What to remind you about" className={`${field} mb-2 w-full`} />
        <div className="flex flex-wrap items-center gap-2">
          {[15, 30, 60].map((m) => (
            <button key={m} type="button" onClick={() => add(Date.now() + m * 60_000)} className={outline}>In {m === 60 ? '1 hour' : `${m} min`}</button>
          ))}
          <span className="mx-1 text-[12px] text-[var(--text-secondary)]">or at</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" className={field} style={{ width: 'auto' }} />
          <button type="button" onClick={addAtTime} className={filled}><Plus size={14} aria-hidden="true" /> Add</button>
        </div>
      </div>

      {due.length > 0 && (
        <div>
          <p className={`${sectionTitle} !text-rose-600`}>Due</p>
          <ul className="flex flex-col gap-1.5">
            {due.map((r) => (
              <li key={r.id} className={`${row} border-rose-200 bg-rose-50/60`}>
                <Bell size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-[var(--text-primary)]">{r.text}</span>
                  <span className="block text-[12px] text-[var(--text-secondary)]">{dayOf(r.at)}{reminderClock(r.at)}</span>
                </span>
                <button type="button" onClick={() => removeReminder(userId, r.id)} className="rounded-md px-2 py-1 text-[12px] font-semibold text-[var(--text-secondary)] hover:bg-white">Dismiss</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className={sectionTitle}>Coming up</p>
        {upcoming.length === 0 ? (
          <p className="rounded-[12px] border border-dashed border-[var(--border-primary)] py-4 text-center text-[14px] text-[var(--text-secondary)]">No reminders set</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {upcoming.map((r) => (
              <li key={r.id} className={row}>
                <AlarmClock size={16} className="shrink-0 text-rose-500" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-[var(--text-primary)]">{r.text}</span>
                  <span className="block text-[12px] text-[var(--text-secondary)]">{dayOf(r.at)}{reminderClock(r.at)} · {until(r.at, now)}</span>
                </span>
                <button type="button" onClick={() => removeReminder(userId, r.id)} aria-label={`Delete reminder: ${r.text}`} className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600"><Trash2 size={14} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PeoplePopup>
  );
}
