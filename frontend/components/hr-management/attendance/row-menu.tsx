'use client';

// The three dots at the end of a register row, and a number that opens its pop-up.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, MoreVertical } from 'lucide-react';
import { cx } from './attendance-ui';

export interface RowAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  danger?: boolean;
  /** Why it is off. */
  disabled?: string;
}

const WIDTH = 190;
/** How long a click waits to see if it becomes a double click. */
const DOUBLE_MS = 350;

/** `text`: a drop-down that shows a value instead of the three dots. */
export function RowMenu({ label, actions, text }: { label: string; actions: RowAction[]; text?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const close = (focus = true) => {
    setAt(null);
    if (focus) button.current?.focus();
  };
  useEffect(() => {
    if (!at) return;
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (e: Event) => !menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node) && setAt(null);
    const away = () => setAt(null);
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  }, [at]);
  const open = () => {
    // The page can be zoomed (--apex-zoom), and a fixed box is placed in zoomed pixels.
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--apex-zoom')) || 1;
    const b = button.current!.getBoundingClientRect();
    const height = actions.length * 38 + 12;
    const below = b.bottom + 4 + height * zoom <= window.innerHeight;
    setAt({ top: (below ? b.bottom + 4 : b.top - 4 - height * zoom) / zoom, left: Math.max(8, b.right / zoom - WIDTH) });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { setAt(null); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };
  return (
    <>
      <button ref={button} type="button" className={cx(text === undefined ? 'dots' : 'cellSel')} aria-label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={() => (at ? close() : open())}>{text === undefined ? <MoreVertical size={17} aria-hidden="true" /> : <>{text}<ChevronDown size={14} aria-hidden="true" /></>}</button>
      {at && createPortal(
        <div ref={menu} role="menu" aria-label={label} className={cx('rowMenu')} style={{ top: at.top, left: at.left, width: WIDTH }} onKeyDown={onKey}>
          {actions.map((a) => (
            <button key={a.label} type="button" role="menuitem" className={cx(a.danger && 'danger')} disabled={!!a.disabled} title={a.disabled} onClick={() => { close(); a.onClick(); }}>{a.icon}{a.label}</button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * A number of a register: a click opens the days behind it. Plain text when it
 * cannot be opened. With `double`, the cell around it is changed by a double
 * click, so a single click waits a moment to be sure it is not the first of two.
 */
export function NumberButton({ label, onClick, double, children }: { label: string; onClick?: () => void; double?: boolean; children: ReactNode }) {
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  if (!onClick) return <>{children}</>;
  const click = (e: React.MouseEvent) => {
    clearTimeout(waiting.current);
    // 0 is the keyboard: it opens at once.
    if (!double || e.detail === 0) onClick();
    else if (e.detail === 1) waiting.current = setTimeout(onClick, DOUBLE_MS);
  };
  return <button type="button" className={cx('numB', double && 'dblN')} aria-label={label} title={double ? 'Click to open, double-click to change' : 'Open, edit or delete'} onClick={click}>{children}</button>;
}
