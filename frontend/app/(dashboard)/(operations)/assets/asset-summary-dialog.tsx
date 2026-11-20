'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

export type StockLine = { key: string; label: string; total: number; available: number; inUse: number; inRepair: number };

/**
 * Inventory → Asset summary: how many of each kind of asset the company has.
 * Assets returned to the vendor or scrapped are not counted.
 */
export function AssetSummaryDialog({ stock, loading, onClose }: { stock: StockLine[]; loading: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sum = (pick: (line: StockLine) => number) => stock.reduce((total, line) => total + pick(line), 0);
  const cell = 'px-4 py-2.5 text-right tabular-nums';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="asset-summary-title" className="apex-modal flex max-h-[100dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-panel sm:max-h-[calc(100dvh-3rem)]">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <h2 id="asset-summary-title" className="text-base font-semibold text-[var(--text-primary)]">Asset summary</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {loading ? <div className="h-48 animate-pulse rounded-xl bg-[var(--bg-secondary)]" />
            : !stock.length ? <p className="py-8 text-center text-sm text-[var(--text-secondary)]">No assets in the registry yet.</p>
              : <div className="overflow-hidden rounded-xl border border-[var(--border-primary)]">
                <table className="w-full text-sm">
                  <thead className="bg-[#0b2f64] text-xs uppercase tracking-wide text-white">
                    <tr>
                      <th scope="col" className="px-4 py-3 text-left font-semibold">Type</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Free</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">In use</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">In repair</th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                    {stock.map((line) => (
                      <tr key={line.key} className="hover:bg-[var(--bg-tertiary)]">
                        <th scope="row" className="px-4 py-2.5 text-left font-medium">{line.label}</th>
                        <td className={`${cell} font-semibold ${line.available === 0 ? 'text-[var(--danger-text)]' : 'text-[var(--accent-text)]'}`}>{line.available}</td>
                        <td className={cell}>{line.inUse}</td>
                        <td className={`${cell} ${line.inRepair ? '' : 'text-[var(--text-tertiary)]'}`}>{line.inRepair}</td>
                        <td className={`${cell} font-semibold`}>{line.total}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-[var(--border-primary)] bg-[var(--bg-secondary)] font-semibold text-[var(--text-primary)]">
                    <tr>
                      <th scope="row" className="px-4 py-2.5 text-left">All assets</th>
                      <td className={cell}>{sum((line) => line.available)}</td>
                      <td className={cell}>{sum((line) => line.inUse)}</td>
                      <td className={cell}>{sum((line) => line.inRepair)}</td>
                      <td className={cell}>{sum((line) => line.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>}
        </div>
        <div className="flex justify-end border-t border-[var(--border-subtle)] px-6 py-4">
          <button type="button" onClick={onClose} className="apex-btn apex-btn-primary rounded-control">Close</button>
        </div>
      </div>
    </div>
  );
}
