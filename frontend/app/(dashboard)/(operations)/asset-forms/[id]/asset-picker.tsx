'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { Search } from 'lucide-react';
import { AssetFormPurpose, typeLabel } from '../../assets/asset-form-shared';

export type RegistryAsset = {
  id: string; assetCode: string; brandModel: string; specification: string | null; serialNumber: string | null;
  ownership: string; entityName: string | null; chargerIncluded: boolean; availability: string; heldBy: string | null;
};

/** What the employee is told about an asset they pick. Only HR sees who else holds it. */
export function availabilityNote(asset: Pick<RegistryAsset, 'availability' | 'heldBy'>, purpose: AssetFormPurpose) {
  switch (asset.availability) {
    case 'AVAILABLE': return purpose === 'ASSIGN' ? { tone: 'ok', text: 'In stock' } : { tone: 'warn', text: 'Apex shows this in stock. HR will check it.' };
    case 'HELD_BY_EMPLOYEE': return purpose === 'ASSIGN' ? { tone: 'ok', text: 'Already assigned to you in Apex' } : { tone: 'ok', text: 'Assigned to you in Apex' };
    case 'HELD_BY_OTHER': return { tone: 'warn', text: asset.heldBy ? `Apex shows ${asset.heldBy} has it. HR will check it.` : 'Apex shows someone else has it. HR will check it.' };
    case 'ON_OTHER_FORM': return { tone: 'block', text: 'On another open asset form. Ask HR.' };
    default: return { tone: 'warn', text: `Apex shows it as ${asset.availability.replaceAll('_', ' ').toLowerCase()}. HR will check it.` };
  }
}

/** Search the registry by Asset ID (or serial) within one asset type, and pick one. */
export function AssetPicker({ formId, type, purpose, value, onPick, invalid, onUnlisted, placeholder }: {
  formId: string; type: string; purpose: AssetFormPurpose; value: { id: string; assetCode: string } | null;
  onPick: (asset: RegistryAsset) => void; invalid?: boolean;
  /** Shows "My asset isn't in this list" at the end of the results; gets what was typed. */
  onUnlisted?: (typed: string) => void; placeholder?: string;
}) {
  const [query, setQuery] = useState(value?.assetCode ?? '');
  const [debounced, setDebounced] = useState(query);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => { const timer = setTimeout(() => setDebounced(query.trim()), 200); return () => clearTimeout(timer); }, [query]);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const results = useQuery({
    queryKey: ['asset-form-search', formId, type, debounced],
    queryFn: () => r<RegistryAsset[]>(api.get(`/asset-forms/${formId}/assets`, { params: { type, q: debounced || undefined } })),
    enabled: open,
    staleTime: 15_000,
  });

  return (
    <div ref={boxRef} className="relative">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
      <input
        role="combobox" aria-expanded={open} aria-controls={listId} aria-invalid={invalid || undefined}
        value={query} placeholder={placeholder ?? (type.startsWith('LAPTOP') ? 'Type the Asset ID, e.g. L-36' : 'Type the Asset ID')}
        onFocus={() => setOpen(true)}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
        className={`apex-input h-9 w-full rounded-control pl-8 pr-3 text-sm ${invalid ? 'border-[var(--danger-text)]' : ''}`}
      />
      {open && (
        <ul id={listId} role="listbox" className="apex-modal absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-control p-1">
          {results.isLoading ? <li className="px-3 py-2 text-sm text-[var(--text-secondary)]">Searching…</li>
            : results.isError ? <li className="px-3 py-2 text-sm text-[var(--danger-text)]">Search failed. Type again to retry.</li>
              : !results.data?.length ? <li className="px-3 py-2 text-sm text-[var(--text-secondary)]">No {typeLabel(type).toLowerCase()} matches “{debounced}”. Check the Asset ID on the sticker.</li>
                : results.data.map((asset) => {
                  const note = availabilityNote(asset, purpose);
                  const blocked = note.tone === 'block';
                  return (
                    <li key={asset.id} role="option" aria-selected={value?.id === asset.id} aria-disabled={blocked}>
                      <button type="button" disabled={blocked}
                        onClick={() => { onPick(asset); setQuery(asset.assetCode); setOpen(false); }}
                        className="flex w-full flex-col items-start rounded-control px-3 py-2 text-left hover:bg-[var(--bg-tertiary)] disabled:opacity-50">
                        <span className="text-sm font-medium text-[var(--text-primary)]">{asset.assetCode} <span className="font-normal text-[var(--text-secondary)]">· {asset.brandModel}{asset.specification ? ` · ${asset.specification}` : ''}</span></span>
                        <span className={`text-xs ${note.tone === 'ok' ? 'text-[var(--success-text)]' : note.tone === 'warn' ? 'text-[var(--warning-text)]' : 'text-[var(--text-tertiary)]'}`}>{note.text}</span>
                      </button>
                    </li>
                  );
                })}
          {onUnlisted && !results.isLoading && (
            <li className="mt-1 border-t border-[var(--border-subtle)] pt-1">
              <button type="button" onClick={() => { onUnlisted(query.trim()); setOpen(false); }}
                className="flex w-full flex-col items-start rounded-control px-3 py-2 text-left hover:bg-[var(--bg-tertiary)]">
                <span className="text-sm font-medium text-[var(--accent-text)]">My asset isn&apos;t in this list</span>
                <span className="text-xs text-[var(--text-secondary)]">Type its details instead. HR will check it and add it to Apex.</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
