"use client";

import { useCallback, useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import styles from "../../styles/report-directory.module.css";

export interface MenuAction {
  key: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean | "true" }>;
  onSelect: () => void;
}

interface ActionMenuProps {
  /** The trigger's accessible name, e.g. "Settings" or "More actions for Activity Report". */
  label: string;
  /** What the trigger shows (an icon, or an icon and a word). */
  trigger: ReactNode;
  triggerClassName?: string;
  actions: MenuAction[];
  align?: "start" | "end";
}

/**
 * A small menu button (WAI-ARIA menu button pattern): Enter, Space or Arrow Down opens it on the first item, Arrow Up on the last;
 * arrows, Home and End move; Escape closes it and returns focus to the trigger; Tab or a press outside closes it.
 */
export default function ActionMenu({ label, trigger, triggerClassName, actions, align = "end" }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const root = useRef<HTMLDivElement>(null);
  const [focusIndex, setFocusIndex] = useState(0);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (open) items.current[focusIndex]?.focus();
  }, [open, focusIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, close]);

  const openAt = (index: number) => {
    setFocusIndex(index);
    setOpen(true);
  };

  const onTriggerKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") { event.preventDefault(); openAt(0); }
    if (event.key === "ArrowUp") { event.preventDefault(); openAt(actions.length - 1); }
  };

  const onMenuKey = (event: React.KeyboardEvent) => {
    const last = actions.length - 1;
    if (event.key === "ArrowDown") { event.preventDefault(); setFocusIndex((i) => (i >= last ? 0 : i + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setFocusIndex((i) => (i <= 0 ? last : i - 1)); }
    else if (event.key === "Home") { event.preventDefault(); setFocusIndex(0); }
    else if (event.key === "End") { event.preventDefault(); setFocusIndex(last); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.key === "Tab") close(false);
  };

  return (
    <div className={styles.menuRoot} ref={root}>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openAt(0))}
        onKeyDown={onTriggerKey}
      >
        {trigger}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={label} className={`${styles.menu} ${align === "start" ? styles.menuStart : ""}`} onKeyDown={onMenuKey}>
          {actions.map((action, index) => {
            const Icon = action.icon;
            return (
              <button
                key={action.key}
                ref={(node) => { items.current[index] = node; }}
                type="button"
                role="menuitem"
                tabIndex={index === focusIndex ? 0 : -1}
                className={styles.menuItem}
                onClick={() => { close(true); action.onSelect(); }}
              >
                <Icon size={16} strokeWidth={2} aria-hidden="true" />
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
