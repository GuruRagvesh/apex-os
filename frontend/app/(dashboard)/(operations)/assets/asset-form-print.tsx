'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { ImageUp, PenLine, X } from 'lucide-react';
import type { AssetForm } from './asset-form-shared';
import { formTitle, formatDay, formatMoment, itemLabel, liveItems, signatureMethodLabel, typeLabel } from './asset-form-shared';
import { SignaturePad, dataUrlToBlob, useAuthedFile } from './asset-form-signature';

/**
 * The printable asset form on letterhead (Block 7 item 4). Hidden on screen and
 * the only thing printed: "Download / print form" prints it, and the browser's
 * "Save as PDF" gives the file. The letterhead comes from the data: the entity on
 * each asset (the company itself for owned assets, otherwise the rental entity),
 * and the company's name, logo and address from Settings. No company name is
 * written into this code.
 */

export type CompanyInfo = { companyName?: string | null; logoUrl?: string | null; registeredOffice?: string | null };
export type PrintableForm = AssetForm & { acknowledgementPreview?: string };

/** The entity names on the letterhead, from the assets on the form ("Company" is the company itself). */
export function letterheadEntities(form: Pick<AssetForm, 'status' | 'items'>, companyName: string | null) {
  const names = liveItems(form).map((item) => item.entityName).filter((name): name is string => Boolean(name));
  const mapped = [...new Set(names.map((name) => (name === 'Company' ? companyName ?? 'Company' : name)))];
  return mapped.length ? mapped : companyName ? [companyName] : [];
}

const PRINT_CSS = `
.apex-print-only { display: none; }
@media print {
  @page { size: A4; margin: 14mm; }
  /* Take the screen page out of the flow (hidden but still laid out, it printed as blank pages). */
  body *:not(.apex-print-only):not(.apex-print-only *):not(:has(.apex-print-only)) { display: none !important; }
  body *:has(.apex-print-only) { visibility: hidden !important; min-height: 0 !important; height: auto !important; margin: 0 !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; overflow: visible !important; }
  .apex-print-only, .apex-print-only * { visibility: visible !important; }
  .apex-print-only { display: block !important; position: static; width: 100%; color: #111827; background: #fff; }
}`;

export function useCompanyInfo() {
  return useQuery({ queryKey: ['settings', 'company'], queryFn: () => r<CompanyInfo>(api.get('/settings/company')), staleTime: 10 * 60_000, retry: false });
}

function Line({ label, value }: { label: string; value?: string | null }) {
  return <div className="flex gap-2 text-[11pt]"><span className="w-44 shrink-0 text-gray-600">{label}:</span><b className="font-semibold">{value || '—'}</b></div>;
}

export function PrintableAssetForm({ form, company, employeeSignatureUrl, adminSignatureUrl, adminName }: {
  form: PrintableForm; company: CompanyInfo | null; employeeSignatureUrl?: string | null; adminSignatureUrl?: string | null; adminName?: string | null;
}) {
  const isAssign = form.purpose === 'ASSIGN';
  const items = liveItems(form);
  const companyName = company?.companyName?.trim() || null;
  const entities = letterheadEntities(form, companyName);
  const ownedOnly = !entities.length || entities.every((name) => name === companyName);
  const signer = form.enteredName ?? form.recipientName;
  const ack = form.acknowledgementText ?? form.acknowledgementPreview?.replace('___', '____________________') ?? '';

  return (
    <div className="apex-print-only" aria-hidden="true">
      <style>{PRINT_CSS}</style>
      <header className="flex items-start justify-between gap-6 border-b-2 border-gray-800 pb-3">
        <div>
          <p className="text-[16pt] font-bold">{entities.join(' · ') || '—'}</p>
          {ownedOnly && company?.registeredOffice && <p className="whitespace-pre-line text-[9pt] text-gray-600">{company.registeredOffice}</p>}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {ownedOnly && company?.logoUrl && <img src={company.logoUrl} alt="" className="max-h-[18mm] max-w-[45mm] object-contain" />}
      </header>

      <h1 className="mt-4 text-center text-[14pt] font-bold uppercase">{formTitle(form.purpose, form.scope)}</h1>
      <p className="text-center text-[10pt] text-gray-600">Form {form.formCode}{form.batchId ? ` · Batch ${form.batchId}` : ''} · Sent {formatDay(form.sentAt)} by {form.sentByName}</p>

      <section className="mt-4 space-y-1">
        <h2 className="text-[11pt] font-bold">1. Employee details</h2>
        <Line label="Employee name" value={form.enteredName ?? form.recipientName} />
        <Line label="Employee ID" value={form.enteredEmployeeCode ?? form.recipientEmployeeCode} />
        <Line label="Department" value={form.enteredDepartment ?? form.recipientDepartment} />
        <Line label="Designation" value={form.enteredDesignation ?? form.recipientDesignation} />
        <h2 className="pt-2 text-[11pt] font-bold">2. Manager details</h2>
        <Line label="Reporting manager" value={form.enteredManager ?? form.recipientManager} />
      </section>

      <section className="mt-4">
        <h2 className="text-[11pt] font-bold">3. {isAssign ? 'Asset details' : 'Assets handed over'}</h2>
        <table className="mt-1 w-full border-collapse text-[9.5pt]">
          <thead>
            <tr>{['Asset ID', 'Type', 'Brand / model', 'Serial number', 'Ownership', 'Condition', isAssign ? 'Issue date' : 'Return date'].map((head) => <th key={head} className="border border-gray-500 px-1.5 py-1 text-left">{head}</th>)}</tr>
          </thead>
          <tbody>
            {items.length ? items.map((item) => (
              <tr key={item.id}>
                <td className="border border-gray-500 px-1.5 py-1">{itemLabel(item)}</td>
                <td className="border border-gray-500 px-1.5 py-1">{typeLabel(item.assetTypeName)}</td>
                <td className="border border-gray-500 px-1.5 py-1">{item.brandModel}</td>
                <td className="border border-gray-500 px-1.5 py-1">{item.serialNumber ?? '—'}</td>
                <td className="border border-gray-500 px-1.5 py-1">{item.ownership === 'RENTED' ? `Rental · ${item.entityName ?? '—'}` : (companyName ?? 'Company')}</td>
                <td className="border border-gray-500 px-1.5 py-1">{item.employeeCondition ?? item.conditionAtIssue ?? '—'}</td>
                <td className="border border-gray-500 px-1.5 py-1">{formatDay(isAssign ? item.issueDate : item.returnDate)}</td>
              </tr>
            )) : [0, 1, 2].map((row) => <tr key={row}>{[0, 1, 2, 3, 4, 5, 6].map((cell) => <td key={cell} className="h-7 border border-gray-500" />)}</tr>)}
          </tbody>
        </table>
      </section>

      <section className="mt-4 space-y-1">
        <h2 className="text-[11pt] font-bold">4. {isAssign ? 'Issued by admin' : 'Handed over to admin'}</h2>
        <Line label="Admin name" value={form.issuedByName ?? adminName} />
        <Line label="Date" value={form.issuedDate ? formatDay(form.issuedDate) : null} />
      </section>

      <section className="mt-4">
        <h2 className="text-[11pt] font-bold">5. Employee acknowledgement</h2>
        <p className="mt-1 text-[10pt]">{ack}</p>
      </section>

      <section className="mt-8 grid grid-cols-2 gap-10 text-[10pt]">
        <div>
          <div className="flex h-[20mm] items-end border-b border-gray-800 pb-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {employeeSignatureUrl ? <img src={employeeSignatureUrl} alt="Employee signature" className="max-h-[18mm] max-w-[60mm] object-contain" />
              : form.signatureMethod === 'TYPED' ? <span className="font-serif text-[18pt] italic">{signer}</span>
                : form.signatureMethod === 'TICK_BOX' ? <span className="text-[9pt] text-gray-600">Confirmed with the tick box in Apex</span>
                  : form.signatureMethod === 'UPLOADED_COPY' ? <span className="text-[9pt] text-gray-600">Signed on paper (copy uploaded)</span> : null}
          </div>
          <p className="mt-1 font-semibold">{form.acknowledgedAt || form.signedAt ? signer : 'Employee signature'}</p>
          <p className="text-gray-600">Date: {form.signedAt ? formatMoment(form.signedAt) : '______________'}</p>
          {form.signatureMethod && <p className="text-[8.5pt] text-gray-500">Signed in Apex: {signatureMethodLabel(form.signatureMethod)}</p>}
        </div>
        <div>
          <div className="flex h-[20mm] items-end border-b border-gray-800 pb-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {adminSignatureUrl && <img src={adminSignatureUrl} alt="Admin signature" className="max-h-[18mm] max-w-[60mm] object-contain" />}
          </div>
          <p className="mt-1 font-semibold">{form.issuedByName ?? adminName ?? 'Admin signature'}</p>
          <p className="text-gray-600">Date: {form.verifiedAt ? formatDay(form.verifiedAt) : form.issuedDate ? formatDay(form.issuedDate) : '______________'}</p>
        </div>
      </section>
    </div>
  );
}

type SavedSignature = { id: string; mimeType: string; sizeBytes: number; createdAt: string } | null;

/** HR's uploaded signature picture: the same limits the server applies (it also checks the bytes). */
export const SAVED_SIGNATURE_ACCEPT = 'image/png,image/jpeg';
export const SAVED_SIGNATURE_MAX_BYTES = 200 * 1024;

/** Why a chosen picture cannot be used, or null. Checked before anything is sent. */
export function savedSignatureFileProblem(file: File): string | null {
  if (!SAVED_SIGNATURE_ACCEPT.split(',').includes(file.type)) return 'Choose a PNG or JPG picture.';
  if (file.size === 0) return 'That file is empty. Choose another picture.';
  if (file.size > SAVED_SIGNATURE_MAX_BYTES) return 'The picture is larger than 200 KB. Crop or shrink it and try again.';
  return null;
}

type SignatureSource = 'DRAW' | 'UPLOAD';
const SOURCES: Array<[SignatureSource, string, string]> = [
  ['DRAW', 'Draw', 'Sign with a mouse, finger or pen.'],
  ['UPLOAD', 'Upload an image (PNG or JPG, up to 200 KB)', 'A scan or photo of your signature.'],
];

/**
 * HR / admin: their own saved signature, drawn or uploaded once and reused on printed forms.
 * Replacing it keeps the old one on record (the server revokes it, never deletes it).
 * `use` / `onUse`: put it in the admin box of the printed form.
 */
export function SavedSignatureControl({ use, onUse, canUse }: { use: boolean; onUse: (use: boolean) => void; canUse: boolean }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['asset-form-saved-signature'], queryFn: () => r<SavedSignature>(api.get('/asset-forms/signatures/me')), retry: false, staleTime: 60_000 });
  const saved = query.data ?? null;
  const imageUrl = useAuthedFile(saved ? `/asset-forms/signatures/me/image?v=${saved.id}` : null);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<SignatureSource>('DRAW');
  const [drawnUrl, setDrawnUrl] = useState<string | null>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The preview's object URL lives as long as the chosen file.
  useEffect(() => {
    if (!picked) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(picked);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [picked]);

  const close = () => {
    setOpen(false);
    setDrawnUrl(null);
    setPicked(null);
    setSource('DRAW');
    setError('');
  };

  const choose = (file?: File) => {
    if (!file) return;
    const problem = savedSignatureFileProblem(file);
    setError(problem ?? '');
    setPicked(problem ? null : file);
  };

  const ready = source === 'DRAW' ? Boolean(drawnUrl) : Boolean(picked);

  const save = async () => {
    if (!ready) return setError(source === 'DRAW' ? 'Draw your signature first.' : 'Choose a picture first.');
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      if (source === 'DRAW') body.append('file', dataUrlToBlob(drawnUrl!), 'signature.png');
      else body.append('file', picked!); // the File keeps its own name
      await r(api.put('/asset-forms/signatures/me', body, { headers: { 'Content-Type': 'multipart/form-data' } }));
      await qc.invalidateQueries({ queryKey: ['asset-form-saved-signature'] });
      close();
    } catch (failure: any) {
      setError(failure?.response?.data?.message ?? 'Your signature could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {saved ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {imageUrl ? <img src={imageUrl} alt="Your saved signature" className="h-10 max-w-[160px] rounded-control border border-[var(--border-subtle)] bg-white object-contain" /> : <span className="text-xs text-[var(--text-secondary)]">Saved signature</span>}
          {canUse && (
            <label className="inline-flex items-center gap-2 text-sm text-[var(--text-primary)]">
              <input type="checkbox" checked={use} onChange={(event) => onUse(event.target.checked)} className="h-4 w-4 accent-[var(--accent)]" /> Use on the printed form
            </label>
          )}
          <button type="button" onClick={() => setOpen(true)} className="apex-btn apex-btn-ghost apex-btn-sm inline-flex items-center gap-1 rounded-control"><PenLine size={14} /> Replace</button>
        </>
      ) : (
        <>
          <span className="text-xs text-[var(--text-secondary)]">{query.isLoading ? 'Loading your signature…' : 'No saved signature. Print and sign by hand, or save one.'}</span>
          {!query.isLoading && <button type="button" onClick={() => setOpen(true)} className="apex-btn apex-btn-ghost apex-btn-sm inline-flex items-center gap-1 rounded-control"><PenLine size={14} /> Save my signature</button>}
        </>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
          onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="saved-signature-title" className="apex-modal max-h-[100dvh] w-full max-w-[640px] overflow-y-auto rounded-panel">
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
              <h2 id="saved-signature-title" className="text-base font-semibold text-[var(--text-primary)]">{saved ? 'Replace your saved signature' : 'Save your signature'}</h2>
              <button type="button" aria-label="Close" onClick={close} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
            </div>
            <div className="space-y-3 px-4 py-5 sm:px-6">
              <fieldset className="grid gap-2">
                <legend className="apex-label mb-1">How do you add it?</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SOURCES.map(([value, title, hint]) => (
                    <label key={value} className={`flex cursor-pointer gap-3 rounded-control border p-3 ${source === value ? 'border-[var(--accent)] bg-[var(--accent-subtle)]' : 'border-[var(--border-primary)]'}`}>
                      <input type="radio" name="saved-signature-source" value={value} checked={source === value} onChange={() => { setSource(value); setError(''); }} className="mt-0.5 h-4 w-4 shrink-0 self-start accent-[var(--accent)]" />
                      <span><span className="block text-sm font-medium text-[var(--text-primary)]">{title}</span><span className="block text-xs text-[var(--text-secondary)]">{hint}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {source === 'DRAW' ? <SignaturePad label="Your signature" onChange={setDrawnUrl} /> : (
                <div className="space-y-3">
                  <label className={`apex-btn apex-btn-secondary inline-flex w-fit cursor-pointer items-center gap-2 rounded-control focus-within:ring-2 focus-within:ring-[var(--accent)] ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                    <ImageUp size={14} aria-hidden="true" /> {picked ? 'Choose another image' : 'Choose an image'}
                    <input type="file" accept={SAVED_SIGNATURE_ACCEPT} className="sr-only" disabled={busy} onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ''; }} />
                  </label>
                  {previewUrl && picked ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt={`Preview of ${picked.name}`} className="h-24 w-full max-w-[320px] rounded-control border border-[var(--border-subtle)] bg-white object-contain" />
                  ) : <p className="text-xs text-[var(--text-secondary)]">No image chosen. A PNG with a white or clear background prints best.</p>}
                </div>
              )}
              {saved && <p className="text-xs text-[var(--text-secondary)]">Your current signature stays on record; forms printed from now on use the new one.</p>}
              {error && <p role="alert" className="text-sm text-[var(--danger-text)]">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-4 py-4 sm:px-6">
              <button type="button" onClick={close} className="apex-btn apex-btn-secondary rounded-control">Cancel</button>
              <button type="button" disabled={busy || !ready} onClick={() => void save()} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{busy ? 'Saving…' : 'Save signature'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Its object URL for the printed form, only when the admin chose to use it. */
export function useSavedSignatureUrl(enabled: boolean) {
  const query = useQuery({ queryKey: ['asset-form-saved-signature'], queryFn: () => r<SavedSignature>(api.get('/asset-forms/signatures/me')), retry: false, staleTime: 60_000, enabled });
  return useAuthedFile(enabled && query.data ? `/asset-forms/signatures/me/image?v=${query.data.id}` : null);
}
