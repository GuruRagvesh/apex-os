'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api, unwrap as r } from '@apex/shared-auth';
import { Download, Eraser, FileUp } from 'lucide-react';
import type { FormDocument } from './asset-form-shared';
import { formatMoment } from './asset-form-shared';

/**
 * Signed copies of an asset form, HR's signature box (asset-form-print.tsx) and the
 * private-file helpers the form page and My assets share. Employees sign with a camera
 * photo (employee-photo.tsx). Files are fetched with the signed-in user's token and shown from a
 * short-lived object URL; there is no public link to any of them.
 */

export const SIGNED_COPY_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';
export const SIGNED_COPY_MAX_BYTES = 10 * 1024 * 1024;

/** A canvas to sign on with a mouse, finger or pen. Gives a PNG data URL, or null when cleared. */
export function SignaturePad({ label, onChange }: { label: string; onChange: (dataUrl: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  const context = () => {
    const ctx = canvasRef.current?.getContext?.('2d') ?? null;
    if (ctx) { ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111827'; }
    return ctx;
  };
  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) * canvas.width) / (rect.width || canvas.width), y: ((event.clientY - rect.top) * canvas.height) / (rect.height || canvas.height) };
  };
  const start = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const ctx = context();
    if (!ctx) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drawing.current = true;
    const { x, y } = point(event);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = context();
    if (!ctx) return;
    const { x, y } = point(event);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(canvasRef.current?.toDataURL('image/png') ?? null);
  };
  const clear = () => {
    const canvas = canvasRef.current;
    canvas?.getContext?.('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className="grid gap-2">
      <canvas
        ref={canvasRef} width={600} height={180} role="img" aria-label={label}
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end}
        className="h-[150px] w-full max-w-[600px] cursor-crosshair touch-none rounded-control border border-dashed border-[var(--border-primary)] bg-white"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[var(--text-secondary)]">{empty ? 'Sign in the box with a mouse, finger or pen.' : 'Signed. Clear it to sign again.'}</span>
        <button type="button" onClick={clear} disabled={empty} className="apex-btn apex-btn-ghost apex-btn-sm inline-flex items-center gap-1 rounded-control disabled:opacity-50">
          <Eraser size={14} /> Clear
        </button>
      </div>
    </div>
  );
}

/** A private file as an object URL, fetched with the signed-in user's token. Null while loading or when missing. */
export function useAuthedFile(url: string | null) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let cancelled = false;
    let made: string | null = null;
    api.get(url, { responseType: 'blob' })
      .then((response: any) => {
        const blob = response instanceof Blob ? response : response?.data;
        if (cancelled || !(blob instanceof Blob) || typeof URL.createObjectURL !== 'function') return;
        made = URL.createObjectURL(blob);
        setObjectUrl(made);
      })
      .catch(() => { if (!cancelled) setObjectUrl(null); });
    return () => {
      cancelled = true;
      if (made && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(made);
      setObjectUrl(null);
    };
  }, [url]);
  return objectUrl;
}

/** Downloads a private file through the API and saves it under its own name. */
export async function downloadAuthed(url: string, fileName: string) {
  const response: any = await api.get(url, { responseType: 'blob' });
  const blob = response instanceof Blob ? response : response?.data;
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(objectUrl);
}

/** Uploads a signed copy (PDF or image, 10 MB) to a form. Throws the server's message. */
export async function uploadSignedCopy(formId: string, file: File) {
  if (file.size > SIGNED_COPY_MAX_BYTES) throw new Error('Signed copies are limited to 10 MB.');
  const body = new FormData();
  body.append('file', file);
  return r<FormDocument>(api.post(`/asset-forms/${encodeURIComponent(formId)}/documents`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }));
}

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const errorText = (error: any, fallback: string) => error?.response?.data?.message ?? error?.message ?? fallback;

/** Signed copies on a form: list with download, and upload while the form is open. */
export function SignedCopies({ formId, documents, canUpload, onChanged }: { formId: string; documents: FormDocument[]; canUpload: boolean; onChanged: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choose = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await uploadSignedCopy(formId, file);
      await onChanged();
    } catch (failure) {
      setError(errorText(failure, 'The signed copy could not be uploaded. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {documents.length ? (
        <ul className="divide-y divide-[var(--border-subtle)] rounded-control border border-[var(--border-primary)]">
          {documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-[var(--text-primary)]">{doc.fileName}</span>
                <span className="block text-xs text-[var(--text-secondary)]">{size(doc.sizeBytes)} · {doc.uploadedBy ?? 'Not recorded'} · {formatMoment(doc.createdAt)}</span>
              </span>
              <button type="button" onClick={() => downloadAuthed(`/asset-forms/${formId}/documents/${doc.id}`, doc.fileName).catch(() => setError('The file could not be downloaded. Try again.'))}
                className="apex-btn apex-btn-ghost apex-btn-sm inline-flex items-center gap-1 rounded-control" aria-label={`Download ${doc.fileName}`}>
                <Download size={14} /> Download
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-[var(--text-secondary)]">No signed copy uploaded.</p>}
      {canUpload && (
        <label className={`apex-btn apex-btn-secondary inline-flex w-fit cursor-pointer items-center gap-2 rounded-control ${busy ? 'pointer-events-none opacity-50' : ''}`}>
          <FileUp size={14} /> {busy ? 'Uploading…' : 'Upload signed form'}
          <input type="file" accept={SIGNED_COPY_ACCEPT} className="sr-only" disabled={busy} onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
      )}
      {canUpload && <p className="text-xs text-[var(--text-tertiary)]">PDF or photo of the signed paper form, up to 10 MB.</p>}
      {error && <p role="alert" className="text-sm text-[var(--danger-text)]">{error}</p>}
    </div>
  );
}

/** A data URL as a file, for the multipart upload of HR's saved signature. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'image/png';
  const binary = atob(body ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}
