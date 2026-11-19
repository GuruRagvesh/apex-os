'use client';

import { useDeferredValue, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';

export interface ListColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => ReactNode;
}

export interface PersonListProps<T> {
  rows: T[];
  columns: ListColumn<T>[];
  rowKey: (row: T) => string;
  /** Text the search box matches against (name, department). Omit for no search box. */
  searchText?: (row: T) => string;
  searchLabel?: string;
  emptyText?: string;
  /** Scroll inside the card past this height. */
  maxHeight?: number;
}

/**
 * A table of rows in the order the server sent them (people A to Z), with an
 * optional search box. Searching only hides rows; it never reorders or counts.
 */
export function PersonList<T>({ rows, columns, rowKey, searchText, searchLabel = 'Find a person', emptyText = 'Nobody to show', maxHeight = 420 }: PersonListProps<T>) {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim().toLowerCase());
  const shown = searchText && deferred ? rows.filter((row) => searchText(row).toLowerCase().includes(deferred)) : rows;

  return (
    <div className="flex flex-col gap-3">
      {searchText && (
        <label className="relative block">
          <span className="sr-only">{searchLabel}</span>
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchLabel}
            className="h-9 w-full rounded-control border border-[var(--border-secondary)] bg-[var(--surface-sunken)] pl-8 pr-3 text-sm text-apex-text placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
          />
        </label>
      )}
      <div className="overflow-auto rounded-[12px] border border-[var(--border-primary)]" style={{ maxHeight }}>
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-[1] bg-[var(--bg-tertiary)]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`h-10 whitespace-nowrap border-b border-[var(--border-primary)] px-3 text-xs font-semibold text-apex-muted ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="h-16 px-3 text-center text-sm text-apex-muted">{emptyText}</td>
              </tr>
            ) : (
              shown.map((row) => (
                <tr key={rowKey(row)} className="hover:bg-[var(--bg-tertiary)]">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`h-11 border-t border-[var(--border-subtle)] px-3 tabular-nums text-apex-text ${col.align === 'right' ? 'whitespace-nowrap text-right' : 'text-left'}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
