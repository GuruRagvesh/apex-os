'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { useConfirmDialog } from '@apex/shared-ui';
import { cn, formatDate } from '@apex/shared-utilities';
import { Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { projectsApi } from '../api';
import type { ProjectFile } from '../api/projects-api';
import { BTN_PRIMARY, BTN_SM, BTN_TEXT, Box, BoxHead, CountPill } from '../screens/project-ui';
import { Empty, TabState } from './tab-state';

const MAX_BYTES = 5 * 1024 * 1024;
const sizeOf = (bytes: number | null) => (bytes === null ? '—' : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ProjectFiles({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const qc = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const query = useQuery({ queryKey: ['project-files', projectId], queryFn: () => projectsApi.files(projectId) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['project-files', projectId] });
    qc.invalidateQueries({ queryKey: ['project-timeline', projectId] });
  };
  const upload = useMutation({
    mutationFn: (file: File) => projectsApi.addFile(projectId, file),
    onSuccess: () => { toast.success('File added'); refresh(); },
    onError: (err: any) => toast.error(err?.message ?? 'The file could not be added'),
  });
  const remove = useMutation({
    mutationFn: (fileId: string) => projectsApi.deleteFile(projectId, fileId),
    onSuccess: refresh,
    onError: (err: any) => toast.error(err?.message ?? 'The file could not be deleted'),
  });
  const download = async (f: ProjectFile) => {
    try {
      save(f.ticket ? await ticketsApi.fetchAttachmentBlob(f.ticket.id, f.id, 'download') : await projectsApi.downloadFile(projectId, f.id), f.filename);
    } catch (err: any) {
      toast.error(err?.message ?? 'The file could not be downloaded');
    }
  };
  const choose = (file?: File) => {
    if (!file) return;
    if (file.size > MAX_BYTES) toast.error('Choose a file up to 5 MB.');
    else upload.mutate(file);
  };
  const askRemove = async (f: ProjectFile) => {
    if (await confirm({ title: 'Delete this file?', message: `${f.filename} will be deleted. This cannot be undone.`, confirmLabel: 'Delete', tone: 'danger' })) remove.mutate(f.id);
  };

  return (
    <Box>
      {dialog}
      <BoxHead title={<>Files {query.data && <CountPill n={query.data.files.length} />}</>}>
        {!readOnly && (
          <label className={cn(BTN_PRIMARY, BTN_SM, 'cursor-pointer focus-within:ring-2', upload.isPending && 'pointer-events-none opacity-60')}>
            <Upload size={16} strokeWidth={1.8} aria-hidden="true" /> {upload.isPending ? 'Adding…' : 'Add file'}
            <input type="file" className="sr-only" disabled={upload.isPending} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        )}
      </BoxHead>
      <TabState query={query} what="files">{() => (<>
        {query.data!.files.length === 0 ? <Empty>No files yet</Empty> : (
          <ul className="m-0 mt-3 list-none divide-y divide-[var(--border-primary)] p-0">
            {query.data!.files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="m-0 text-[14px] font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{f.filename}</p>
                  <p className="m-0 text-[12px] text-[var(--text-secondary)]">
                    {sizeOf(f.size)} · {f.uploadedBy?.name ?? 'Not recorded'} · {formatDate(f.createdAt)}
                    {f.ticket && <> · <Link href={`/tickets/${f.ticket.id}`} className="font-semibold text-[var(--accent)] hover:underline" title={f.ticket.title}>{f.ticket.ticketId}</Link></>}
                  </p>
                </div>
                <div className="flex gap-3">
                  <button type="button" className={cn(BTN_TEXT, 'h-8')} onClick={() => download(f)} aria-label={`Download ${f.filename}`}>Download</button>
                  {f.canDelete && !readOnly && <button type="button" className={cn(BTN_TEXT, 'h-8')} disabled={remove.isPending} onClick={() => askRemove(f)} aria-label={`Delete ${f.filename}`}>Delete</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {query.data!.hidden > 0 && <p className="m-0 mt-3 text-[12px] text-[var(--text-secondary)]">{query.data!.hidden} more on tickets you cannot open.</p>}
      </>)}</TabState>
    </Box>
  );
}
