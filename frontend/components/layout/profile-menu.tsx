'use client';

// The pop-up behind the profile button at the bottom of the sidebar (owner, sidebar v3, 14 Dec 2026):
// Profile · General settings · Team settings (team lead and up) · Organization settings (admins) · Sign out.
// Which settings sit in each group comes from profile-menu-groups.ts; a group with no links is not shown.
//
// - The button carries aria-haspopup / aria-expanded; the pop-up is a labelled region of links.
// - Escape or a click outside closes it and returns focus to the button.
// - It opens upwards from the sidebar footer and never wider than the viewport.
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { LogOut } from 'lucide-react';
import { cn } from '@apex/shared-utilities';
import type { ProfileMenuGroup } from './profile-menu-groups';

export function ProfileMenu({ groups, onSignOut, buttonLabel, buttonClassName, children, placement = 'above' }: {
  groups: ProfileMenuGroup[];
  onSignOut: () => void;
  /** Accessible name of the trigger button. */
  buttonLabel: string;
  buttonClassName?: string;
  /** The trigger's visible content (avatar, name, role). */
  children: ReactNode;
  /** 'above' for the open sidebar; 'right' for the tucked icon rail. */
  placement?: 'above' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) buttonRef.current?.focus();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(true); };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [open]);

  const shown = groups.filter((group) => group.items.length > 0);

  return (
    <div className="relative min-w-0 flex-1">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={buttonLabel}
        title={buttonLabel}
        onClick={() => setOpen((value) => !value)}
        className={buttonClassName}
      >
        {children}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label="Profile and settings"
          className={cn(
            'absolute z-50 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-[#0B1220] p-1.5 text-white shadow-2xl',
            placement === 'above' ? 'bottom-full left-0 mb-2' : 'bottom-0 left-full ml-3',
          )}
        >
          {shown.map((group, index) => (
            <div key={group.id} className={cn(index > 0 && 'mt-1 border-t border-white/10 pt-1')}>
              {group.items.length === 1 && group.items[0].label === group.label ? (
                <MenuLink href={group.items[0].href} label={group.label} hint={group.hint} onPick={() => setOpen(false)} />
              ) : (
                <>
                  <p className="px-3 pb-0.5 pt-1.5 text-[12px] font-bold uppercase tracking-[0.06em] text-white/60">{group.label}</p>
                  {group.items.map((item) => <MenuLink key={item.href} href={item.href} label={item.label} onPick={() => setOpen(false)} nested />)}
                </>
              )}
            </div>
          ))}
          <div className={cn(shown.length > 0 && 'mt-1 border-t border-white/10 pt-1')}>
            <button
              type="button"
              onClick={() => { setOpen(false); onSignOut(); }}
              className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[14px] font-medium text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <LogOut size={16} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuLink({ href, label, hint, onPick, nested = false }: { href: string; label: string; hint?: string; onPick: () => void; nested?: boolean }) {
  return (
    <Link
      href={href}
      onClick={onPick}
      className={cn(
        'block rounded-[10px] py-2 text-[14px] text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
        nested ? 'pl-5 pr-3' : 'px-3 font-medium',
      )}
    >
      {label}
      {hint && <span className="block text-[12px] text-white/55">{hint}</span>}
    </Link>
  );
}
