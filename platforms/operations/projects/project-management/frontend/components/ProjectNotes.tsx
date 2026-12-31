'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useConfirmDialog } from '@apex/shared-ui';
import { cn, formatDate } from '@apex/shared-utilities';
import { Pin } from 'lucide-react';
import toast from 'react-hot-toast';
import { projectsApi } from '../api';
import type { ProjectNote } from '../api/projects-api';
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SM, BTN_TEXT, Box, BoxHead, TEXTAREA } from '../screens/project-ui';
import { Empty, TabState } from './tab-state';

const KINDS = [['NOTE', 'Note'], ['DECISION', 'Decision']] as const;

export function ProjectNotes({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const qc = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<ProjectNote['kind']>('NOTE');
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const query = useQuery({ queryKey: ['project-notes', projectId], queryFn: () => projectsApi.notes(projectId) });
  const onError = (err: any) => { toast.error(err?.message ?? 'Could not save'); };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['project-notes', projectId] });
    qc.invalidateQueries({ queryKey: ['project-timeline', projectId] });
  };
  const add = useMutation({ mutationFn: () => projectsApi.addNote(projectId, { body, kind }), onSuccess: () => { setBody(''); setKind('NOTE'); refresh(); }, onError });
  const change = useMutation({
    mutationFn: ({ id, ...data }: { id: string; body?: string; pinned?: boolean }) => projectsApi.updateNote(projectId, id, data),
    onSuccess: () => { setEditing(null); refresh(); }, onError,
  });
  const remove = useMutation({ mutationFn: (id: string) => projectsApi.deleteNote(projectId, id), onSuccess: refresh, onError });
  const askRemove = async (n: ProjectNote) => {
    const what = n.kind === 'DECISION' ? 'decision' : 'note';
    if (await confirm({ title: `Delete this ${what}?`, message: 'This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' })) remove.mutate(n.id);
  };

  return (
    <Box>
      {dialog}
      <BoxHead title="Notes and decisions" />
      {!readOnly && (
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); if (body.trim()) add.mutate(); }}>
          <textarea className={TEXTAREA} rows={3} maxLength={5000} aria-label="New note or decision" placeholder="Write a note, or record a decision" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="radiogroup" aria-label="Kind" className="flex gap-4">
              {KINDS.map(([value, label]) => (
                <label key={value} className="inline-flex min-h-8 items-center gap-1.5 text-[14px] text-[var(--text-primary)]">
                  <input type="radio" name="note-kind" checked={kind === value} onChange={() => setKind(value)} /> {label}
                </label>
              ))}
            </div>
            <button type="submit" disabled={!body.trim() || add.isPending} className={cn(BTN_PRIMARY, BTN_SM)}>{add.isPending ? 'Saving…' : 'Add'}</button>
          </div>
        </form>
      )}
      <TabState query={query} what="notes">{() => (query.data!.length === 0 ? <Empty>No notes or decisions yet</Empty> : (
        <ul className="m-0 mt-4 list-none space-y-3 p-0">
          {query.data!.map((n) => (
            <li key={n.id} className="rounded-[14px] border border-[var(--border-primary)] p-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">{n.kind === 'DECISION' ? 'Decision' : 'Note'}</strong>
                <span>{n.author.name} · {formatDate(n.createdAt)}</span>
                {n.pinned && <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]"><Pin size={12} aria-hidden="true" />Pinned</span>}
              </div>
              {editing?.id === n.id ? (
                <div className="mt-2 space-y-2">
                  <textarea className={TEXTAREA} rows={3} maxLength={5000} aria-label="Edit the text" value={editing.body} onChange={(e) => setEditing({ id: n.id, body: e.target.value })} />
                  <div className="flex gap-2">
                    <button type="button" className={cn(BTN_PRIMARY, BTN_SM)} disabled={!editing.body.trim() || change.isPending} onClick={() => change.mutate(editing)}>Save</button>
                    <button type="button" className={cn(BTN_OUTLINE, BTN_SM)} onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </div>
              ) : <p className="m-0 mt-1.5 whitespace-pre-line text-[14px] leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">{n.body}</p>}
              {!readOnly && editing?.id !== n.id && (n.canPin || n.canDelete) && (
                <div className="mt-1.5 flex gap-3">
                  {n.canPin && <button type="button" className={cn(BTN_TEXT, 'h-8')} disabled={change.isPending} onClick={() => change.mutate({ id: n.id, pinned: !n.pinned })}>{n.pinned ? 'Unpin' : 'Pin'}</button>}
                  {n.canEdit && <button type="button" className={cn(BTN_TEXT, 'h-8')} onClick={() => setEditing({ id: n.id, body: n.body })}>Edit</button>}
                  {n.canDelete && <button type="button" className={cn(BTN_TEXT, 'h-8')} disabled={remove.isPending} onClick={() => askRemove(n)}>Delete</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}</TabState>
    </Box>
  );
}
