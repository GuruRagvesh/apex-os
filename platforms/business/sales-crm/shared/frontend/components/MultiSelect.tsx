"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import styles from "./MultiSelect.module.css";

/** `group`: options kept together, closed, under one expandable line after the others ("Other" in the reports' Activity Type). */
export interface MultiOption { value: string; label: string; group?: string }

/** The closed control: All, the one choice, or N selected. */
export function selectionSummary(selected: readonly string[], labelOf: (value: string) => string, total: number, allLabel = "All"): string {
  if (!selected.length || selected.length === total) return allLabel;
  if (selected.length === 1) return labelOf(selected[0]);
  return `${selected.length} selected`;
}

/**
 * A labelled, searchable checkbox list (Excel-style). `selected` undefined means All (the report applies no condition); an empty
 * list means nothing is chosen, which the page reports as a validation message. Select All toggles every choice (or every choice the
 * search shows). The closed control shows "All", the single choice or "N selected". Escape or a press outside closes the list and
 * Escape returns focus to the control. Shared by the Analytics reports and the Leads page (2026-12-09: every filter is a multi-select).
 */
export default function MultiSelect({ label, options, selected, onChange, disabled, error, allLabel = "All", hideLabel = false, classes = {}, allowNone = false, single = false, untickedWhenAll = false, placeholder, hideSearch = false }: {
  label: string;
  options: MultiOption[];
  selected: string[] | undefined;
  onChange: (next: string[] | undefined) => void;
  disabled?: boolean;
  error?: string;
  /** The closed control when everything is chosen ("All", "All Owners"). */
  allLabel?: string;
  /** Keeps the label for screen readers only (the Leads page toolbar). */
  hideLabel?: boolean;
  /** Extra classes, so a page can style the field and its label like its other fields. */
  classes?: { root?: string; label?: string; trigger?: string };
  /**
   * true: clearing every box reports an empty list (the report pages show a message). false (filters where nothing means All): clearing
   * every box is held here until a box is ticked again, so "Select All off, then tick one" works; closing with nothing ticked keeps All.
   */
  allowNone?: boolean;
  /**
   * One choice at a time (2026-12-11, the Leads page Owner and Stage filters for Employees): the list keeps its search, offers the
   * "All" entry first instead of Select All, and picking an entry closes it. onChange receives undefined (All) or a one-item list.
   */
  single?: boolean;
  /**
   * All (selected undefined) shows every box unticked (2026-12-11, the Leads page Source filter): people tick only what they want instead
   * of clearing every box first. Clearing the last box returns to All; ticking every box is kept as that explicit list.
   */
  untickedWhenAll?: boolean;
  /** The closed control when nothing is chosen, where it should name the filter instead of saying `allLabel` (single only). */
  placeholder?: string;
  /** Leaves out the search box, for a list of only a few choices. */
  hideSearch?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pendingEmpty, setPendingEmpty] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery("");
    setPendingEmpty(false);
    setOpenGroups(new Set());
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    (searchRef.current ?? rootRef.current?.querySelector<HTMLInputElement>("input[data-multiselect]"))?.focus();
    const onPointer = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) { setOpen(false); setQuery(""); setPendingEmpty(false); setOpenGroups(new Set()); } };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const all = useMemo(() => options.map((option) => option.value), [options]);
  const chosen = useMemo(() => (pendingEmpty ? new Set<string>() : new Set(selected ?? (untickedWhenAll ? [] : all))), [pendingEmpty, selected, all, untickedWhenAll]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((option) => option.label.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const visibleAll = visible.length > 0 && visible.every((option) => chosen.has(option.value));
  const labelOf = (value: string) => options.find((option) => option.value === value)?.label ?? value;
  const summary = single ? (!selected?.length ? placeholder ?? allLabel : selected.length === 1 ? labelOf(selected[0]) : `${selected.length} selected`) : pendingEmpty ? "None" : selected === undefined ? allLabel : selected.length === 0 ? "None" : selectionSummary(selected, labelOf, options.length, allLabel);

  /** A full selection is stored as undefined (All), so a request never lists every value. */
  const commit = (next: Set<string>) => {
    const ordered = all.filter((value) => next.has(value));
    if (!ordered.length && untickedWhenAll) { setPendingEmpty(false); onChange(undefined); return; }
    if (!ordered.length && !allowNone) { setPendingEmpty(true); return; }
    setPendingEmpty(false);
    onChange(ordered.length === all.length && !untickedWhenAll ? undefined : ordered);
  };
  const toggle = (value: string) => {
    const next = new Set(chosen);
    if (next.has(value)) next.delete(value); else next.add(value);
    commit(next);
  };
  const pickOne = (value: string | undefined) => {
    onChange(value === undefined ? undefined : [value]);
    close(true);
  };
  const toggleVisible = () => {
    const next = new Set(chosen);
    for (const option of visible) { if (visibleAll) next.delete(option.value); else next.add(option.value); }
    commit(next);
  };

  const groups = [...new Set(visible.flatMap((option) => (option.group ? [option.group] : [])))];
  const toggleGroup = (members: readonly MultiOption[]) => {
    const next = new Set(chosen);
    const every = members.every((option) => next.has(option.value));
    for (const option of members) { if (every) next.delete(option.value); else next.add(option.value); }
    commit(next);
  };
  const optionRow = (option: MultiOption) => (
    <label key={option.value} className={`${styles.multiOption} ${option.group ? styles.multiGrouped : ""}`}>
      {single
        ? <input data-multiselect type="radio" name={`${id}-single`} value={option.value} checked={selected?.length === 1 && selected[0] === option.value} onChange={() => pickOne(option.value)} />
        : <input data-multiselect type="checkbox" value={option.value} checked={chosen.has(option.value)} onChange={() => toggle(option.value)} />}
      <span>{option.label}</span>
    </label>
  );

  return (
    <div className={`${styles.field} ${classes.root ?? ""}`} ref={rootRef}>
      <span className={hideLabel ? styles.srOnly : `${styles.fieldLabel} ${classes.label ?? ""}`} id={`${id}-label`}>{label}</span>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.multiTrigger} ${classes.trigger ?? ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-describedby={error ? `${id}-error` : undefined}
        data-invalid={error ? "true" : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <span id={`${id}-value`} className={styles.multiValue}>{summary}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {error && <span id={`${id}-error`} className={styles.fieldError} role="alert">{error}</span>}
      {open && (
        <div
          id={`${id}-panel`}
          className={styles.multiPanel}
          data-dropdown-panel=""
          role="group"
          aria-label={label}
          onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); } }}
        >
          {!hideSearch && <label className={styles.multiSearch}>
            <Search size={14} aria-hidden="true" />
            <input data-multiselect ref={searchRef} type="search" value={query} placeholder="Search" aria-label={`Search ${label}`} onChange={(event) => setQuery(event.target.value)} />
          </label>}
          {single ? (
            <label className={`${styles.multiOption} ${styles.multiAll}`}>
              <input data-multiselect type="radio" name={`${id}-single`} checked={selected === undefined || selected.length === 0} onChange={() => pickOne(undefined)} />
              <span>{allLabel}</span>
            </label>
          ) : (
            <label className={`${styles.multiOption} ${styles.multiAll}`}>
              <input data-multiselect type="checkbox" checked={visibleAll} onChange={toggleVisible} disabled={visible.length === 0} />
              <span>Select All</span>
            </label>
          )}
          <div className={styles.multiList}>
            {visible.length === 0 && <p className={styles.multiEmpty}>No matches</p>}
            {visible.filter((option) => !option.group).map(optionRow)}
            {groups.map((group) => {
              const members = visible.filter((option) => option.group === group);
              const ticked = members.filter((option) => chosen.has(option.value)).length;
              const expanded = openGroups.has(group) || query.trim() !== "";
              return (
                <div key={group} role="group" aria-label={group}>
                  <div className={styles.multiOption}>
                    {!single && <input data-multiselect type="checkbox" aria-label={`All of ${group}`} checked={ticked === members.length} ref={(box) => { if (box) box.indeterminate = ticked > 0 && ticked < members.length; }} onChange={() => toggleGroup(members)} />}
                    <button type="button" className={styles.multiGroupToggle} aria-expanded={expanded} onClick={() => setOpenGroups((current) => { const next = new Set(current); if (!next.delete(group)) next.add(group); return next; })}>
                      <span>{group}</span>
                      {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                    </button>
                  </div>
                  {expanded && members.map(optionRow)}
                </div>
              );
            })}
          </div>
          <div className={styles.multiFoot}>
            <span>{single ? `${options.length} options` : `${chosen.size} of ${options.length}`}</span>
            <button type="button" className={styles.textButton} onClick={() => close(true)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
