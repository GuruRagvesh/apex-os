'use client';

// A drop-in for a native <select> that lists people (or anything long): same `value`, same `<option>` children,
// same `onChange(e)` with `e.target.value`, plus a search box so a name can be typed instead of scrolled to
// (owner, 6 Dec 2026: every name filter gets type-to-search).
//
//   <SearchableSelect value={assignee} onChange={(e) => setAssignee(e.target.value)} triggerClassName="apex-select" aria-label="Assignee">
//     <option value="">All assignees</option>
//     {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
//   </SearchableSelect>
//
// The list opens below the trigger (above it when there is no room) and is not portalled, so it stays inside
// pop-ups and their focus handling. `className` sizes the wrapper; `triggerClassName` styles the button.
import { Children, Fragment, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn, pageRect, pageViewport } from '@apex/shared-utilities';

type Opt = { value: string; label: string; disabled: boolean };
export type SearchableSelectChange = { target: { value: string; name?: string }; currentTarget: { value: string; name?: string } };

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
}
function collect(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: unknown; children?: ReactNode; disabled?: boolean }>(child)) return;
    if (child.type === Fragment || child.type === 'optgroup') { collect(child.props.children, out); return; }
    if (child.type === 'option') {
      const label = textOf(child.props.children).replace(/\s+/g, ' ').trim();
      out.push({ value: child.props.value == null ? label : String(child.props.value), label, disabled: !!child.props.disabled });
    }
  });
  return out;
}

export interface SearchableSelectProps {
  value: string | number | null | undefined;
  onChange?: (e: SearchableSelectChange) => void;
  children: ReactNode;
  /** Wrapper (layout: width, margins, flex). */
  className?: string;
  /** The button that looks like the old <select>. */
  triggerClassName?: string;
  style?: CSSProperties;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  title?: string;
  searchPlaceholder?: string;
  /** false = a plain rounded drop-down with no search box (short lists). Default true. */
  searchable?: boolean;
  /** Which edge the open list lines up with; 'right' for controls near the right side of the screen. */
  align?: 'left' | 'right';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  /** Put data-autofocus on the button, for dialogs that focus [data-autofocus] when they open. */
  'data-autofocus'?: boolean;
}

export function SearchableSelect({
  value, onChange, children, className, triggerClassName, style, disabled, required, id, name, title,
  searchPlaceholder = 'Type a name…', searchable = true, align = 'left', ...aria
}: SearchableSelectProps) {
  const options = useMemo(() => collect(children), [children]);
  const current = value == null ? '' : String(value);
  const selected = options.find((o) => o.value === current);
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const gen = useId().replace(/:/g, '');
  const baseId = id ?? `ss-${gen}`;
  const listId = `${baseId}-list`;
  const optId = (i: number) => `${baseId}-opt-${i}`;

  const needle = q.trim().toLowerCase();
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => { if (open) document.getElementById(optId(active))?.scrollIntoView?.({ block: 'nearest' }); }); // eslint-disable-line react-hooks/exhaustive-deps

  const openList = () => {
    if (disabled) return;
    const r = trigger.current ? pageRect(trigger.current) : null;
    const { height } = pageViewport();
    setUp(!!r && height - r.bottom < 300 && r.top > height - r.bottom);
    const i = options.findIndex((o) => o.value === current);
    setActive(i < 0 ? 0 : i); setQ(''); setOpen(true);
  };
  const close = (refocus = true) => { setOpen(false); setQ(''); if (refocus) trigger.current?.focus(); };
  const pick = (o: Opt | undefined) => {
    if (!o || o.disabled) return;
    if (o.value !== current) onChange?.({ target: { value: o.value, name }, currentTarget: { value: o.value, name } });
    close();
  };
  const move = (step: number) => {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n += 1) { i = Math.min(shown.length - 1, Math.max(0, i + step)); if (!shown[i].disabled) break; }
    setActive(i);
  };
  const onTriggerKey = (e: KeyboardEvent) => {
    // Without a search box the trigger keeps focus, so it also steers the open list.
    if (open && !searchable) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(shown[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'Tab') close(false);
      return;
    }
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); openList(); }
  };
  const onSearchKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close(false);
  };

  return (
    <div ref={wrap} className={cn('relative', className)} style={style}>
      <button
        ref={trigger}
        id={baseId}
        type="button"
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && !searchable && shown[active] ? optId(active) : undefined}
        aria-label={aria['aria-label']}
        aria-labelledby={aria['aria-labelledby']}
        aria-describedby={aria['aria-describedby']}
        aria-invalid={aria['aria-invalid']}
        aria-required={required || undefined}
        data-autofocus={aria['data-autofocus'] || undefined}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={onTriggerKey}
        className={cn('w-full', triggerClassName)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, textAlign: 'left', backgroundImage: 'none', cursor: disabled ? 'not-allowed' : 'pointer' }}
      >
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected?.label ?? options[0]?.label ?? ''}</span>
        <ChevronDown size={14} aria-hidden="true" style={{ flex: 'none', opacity: 0.7, transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {name && <input type="hidden" name={name} value={current} />}
      {open && (
        <div
          // A click inside the list must not reach a wrapping <label>, which would click the trigger and reopen it.
          onClick={(e) => e.preventDefault()}
          className={cn('apex-dropdown-panel absolute z-[80] overflow-hidden rounded-[12px] border', align === 'right' ? 'right-0' : 'left-0')}
          style={{
            [up ? 'bottom' : 'top']: 'calc(100% + 4px)', minWidth: '100%', width: 'max-content', maxWidth: 'min(360px, calc(92vw / var(--apex-zoom, 1)))',
            background: 'var(--surface-card, #FFFFFF)', borderColor: 'var(--border-primary, #E3E7EE)', color: 'var(--text-primary, #0A1B42)',
            boxShadow: '0 16px 40px rgba(0, 11, 43, .16)',
          }}
        >
          {searchable && <div className="flex items-center gap-2 border-b px-3" style={{ height: 40, borderColor: 'var(--border-primary, #E3E7EE)' }}>
            <Search size={14} aria-hidden="true" style={{ flex: 'none', color: 'var(--text-secondary, #646C7C)' }} />
            <input
              autoFocus
              type="text"
              role="combobox"
              aria-label={aria['aria-label'] ? `Search ${aria['aria-label']}` : 'Search the list'}
              aria-controls={listId}
              aria-expanded
              aria-autocomplete="list"
              aria-activedescendant={shown[active] ? optId(active) : undefined}
              autoComplete="off"
              value={q}
              onChange={(e) => { setQ(e.target.value); setActive(0); }}
              onKeyDown={onSearchKey}
              placeholder={searchPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-[14px] outline-none"
              style={{ color: 'inherit' }}
            />
          </div>}
          <ul id={listId} role="listbox" aria-label={aria['aria-label'] ?? 'Options'} className="max-h-64 overflow-y-auto py-1">
            {shown.length === 0 && <li role="presentation" className="px-3 py-2 text-[12px]" style={{ color: 'var(--text-secondary, #646C7C)' }}>No one matches.</li>}
            {shown.map((o, i) => {
              const isSel = o.value === current;
              return (
                <li
                  key={`${o.value}-${i}`}
                  id={optId(i)}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  className="mx-1 flex items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[14px]"
                  style={{
                    cursor: o.disabled ? 'not-allowed' : 'pointer', opacity: o.disabled ? 0.5 : 1,
                    background: i === active ? 'var(--bg-tertiary, #F0F7FF)' : undefined,
                    fontWeight: isSel ? 600 : 400, color: isSel ? 'var(--accent-text, #18468B)' : undefined,
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {isSel && <Check size={14} aria-hidden="true" style={{ flex: 'none' }} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The app's standard rounded drop-down (no search box): a drop-in for a native <select>, whose open list
 *  the browser draws with square corners (owner, 8 Dec 2026: every drop-down and pop-up is rounded). */
export function Select(props: Omit<SearchableSelectProps, 'searchable'>) {
  return <SearchableSelect {...props} searchable={false} />;
}
