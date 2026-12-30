'use client';

import { useEffect, useRef } from 'react';

/**
 * The bar above the tickets table while Select is on, like the one above a mail
 * list: tick the page, see the count, then select every ticket the filters list.
 */
export function SelectAllBar({ count, total, pageCount, pageTicked, busy, onTickPage, onTickEverything, onClear }: {
  count: number;
  total: number;
  pageCount: number;
  pageTicked: boolean;
  busy: boolean;
  onTickPage: () => void;
  onTickEverything: () => void;
  onClear: () => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const partly = count > 0 && !pageTicked;
  useEffect(() => { if (box.current) box.current.indeterminate = partly; }, [partly]);
  const everything = count > 0 && count >= total;
  const link = 'rounded-[8px] px-2 py-1 text-[14px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div role="group" aria-label="Selection" className="flex min-h-[48px] flex-wrap items-center gap-x-3 gap-y-1 rounded-[16px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-4 py-2 sm:px-5">
      <label className="flex cursor-pointer items-center gap-3 text-[14px] font-semibold text-[var(--text-primary)]">
        <input
          ref={box}
          type="checkbox"
          checked={pageTicked}
          disabled={pageCount === 0}
          onChange={() => (pageTicked ? onClear() : onTickPage())}
          aria-label="Select all tickets on this page"
          className="h-[18px] w-[18px] cursor-pointer accent-[var(--accent)]"
        />
        Select all
      </label>
      <span role="status" className="text-[14px] text-[var(--text-secondary)]">
        {everything && total > pageCount ? `All ${total} tickets selected` : `${count} selected`}
      </span>
      {pageTicked && !everything && (
        <button type="button" className={link} disabled={busy} onClick={onTickEverything}>
          {busy ? 'Selecting…' : `Select all ${total} tickets`}
        </button>
      )}
      {count > 0 && <button type="button" className={link} onClick={onClear}>Clear selection</button>}
    </div>
  );
}
