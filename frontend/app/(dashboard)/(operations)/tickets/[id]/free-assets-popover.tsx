'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pageRect, pageViewport } from '@apex/shared-utilities';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { CAPS } from './asset-ui';
import type { NeedWithAssets } from './issue-picker';

const WIDTH = 340;
const GAP = 8;
const EDGE = 16;

type Place = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };

/** The pill look of "3 free": blue outline, red tint when there aren't enough. */
export const freePillClass = (short: boolean) => `inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-[12px] font-semibold tabular-nums ${short
  ? 'border-[color-mix(in_srgb,var(--danger-text)_25%,transparent)] bg-[var(--danger-bg)] text-[var(--danger-text)]'
  : 'border-[var(--accent)] bg-[var(--surface-card)] text-[var(--accent-text)]'}`;

/**
 * "3 free" as a button: opens a small pop-up listing the free assets of that type.
 * Uses the same list the issue picker loads (GET /asset-tickets/:id/free-assets).
 */
export function FreeAssetsButton({ requestId, typeKey, label, free, short, title }: {
  requestId: string; typeKey: string; label: string; free: number; short: boolean; title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const list = useQuery({
    queryKey: ['asset-ticket-free', requestId],
    queryFn: () => r<NeedWithAssets[]>(api.get(`/asset-tickets/${requestId}/free-assets`)),
    staleTime: 0,
    enabled: open,
  });

  const measure = useCallback(() => {
    if (!button.current) return;
    const rect = pageRect(button.current);
    const { width: vw, height: vh } = pageViewport();
    const width = Math.min(WIDTH, vw - EDGE * 2);
    const left = Math.min(Math.max(EDGE, rect.left), vw - width - EDGE);
    const below = vh - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    if (below >= 200 || below >= above) setPlace({ left, width, top: rect.bottom + GAP, maxHeight: Math.max(120, below) });
    else setPlace({ left, width, bottom: vh - rect.top + GAP, maxHeight: Math.max(120, above) });
  }, []);

  useLayoutEffect(() => { if (open) measure(); }, [open, measure]);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || button.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  const need = list.data?.find((entry) => entry.key === typeKey);
  const assets = need?.assets ?? [];

  return (
    <>
      <button ref={button} type="button" title={title} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`${freePillClass(short)} hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]`}>
        {free} free
      </button>
      {open && place && typeof document !== 'undefined' && createPortal(
        <div ref={panel} role="dialog" aria-label={`Free ${label}`}
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
          className="fixed z-[60] flex flex-col overflow-hidden rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] shadow-[0_16px_40px_rgba(0,11,43,0.16)]">
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto p-4">
            <span className={CAPS}>{label} · {list.isSuccess ? assets.length : free} free</span>
            {list.isLoading ? (
              <div className="h-20 animate-pulse rounded-[12px] bg-[var(--bg-tertiary)]" />
            ) : list.isError ? (
              <p className="text-[14px] text-[var(--danger-text)]">Free assets could not load. <button type="button" onClick={() => list.refetch()} className="font-semibold underline">Try again</button></p>
            ) : assets.length === 0 ? (
              <p className="text-[14px] text-[var(--text-secondary)]">None free right now.</p>
            ) : assets.map((asset) => (
              <div key={asset.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-[12px] border border-[var(--border-primary)] px-2.5 py-2">
                <span className="min-w-0 text-[14px] text-[var(--text-primary)] [overflow-wrap:anywhere]">{asset.brandModel}</span>
                <span className="text-[12px] tabular-nums text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                  {asset.assetCode} · {asset.ownership === 'RENTED' ? `Rental${asset.entityName ? ` · ${asset.entityName}` : ''}` : 'Company'}
                </span>
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
