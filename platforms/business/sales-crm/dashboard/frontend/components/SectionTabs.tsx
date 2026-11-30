"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type WheelEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { DashboardSectionId } from "@apex/sales-crm-shared";
import { SECTION_LABELS } from "../lib/dashboard-url";
import styles from "../styles/sales-analytics.module.css";

/**
 * The role-allowed section tabs. When they do not fit, the row scrolls inside itself (never the page): faded edges and the
 * ‹ › buttons show there is more, a vertical wheel or trackpad scrolls it sideways, touch swipes it, Left / Right / Home / End move
 * between tabs, and the selected tab is always scrolled into view. Only sections the person may open are ever rendered.
 */
export default function SectionTabs({ sections, active, onSelect }: { sections: DashboardSectionId[]; active: DashboardSectionId; onSelect: (section: DashboardSectionId) => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef(new Map<DashboardSectionId, HTMLButtonElement>());
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    setEdges({ start: row.scrollLeft > 2, end: row.scrollLeft + row.clientWidth < row.scrollWidth - 2 });
  }, []);

  useEffect(() => {
    measure();
    const row = rowRef.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [measure, sections.length]);

  // The selected tab is always brought into view (deep link, back / forward, or a click on a half-hidden tab).
  useEffect(() => {
    tabRefs.current.get(active)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active]);

  const scrollBy = (direction: 1 | -1) => {
    const row = rowRef.current;
    if (row) row.scrollBy({ left: direction * Math.max(160, row.clientWidth * 0.6), behavior: "smooth" });
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    const row = rowRef.current;
    if (!row || row.scrollWidth <= row.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    row.scrollLeft += event.deltaY;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = sections.findIndex((id) => tabRefs.current.get(id) === document.activeElement);
    if (at < 0) return;
    const next = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const target = tabRefs.current.get(sections[Math.max(0, Math.min(sections.length - 1, next))]);
    target?.focus();
    target?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  return (
    <nav className={styles.tabsNav} aria-label="Report sections">
      {edges.start && (
        <button type="button" className={`${styles.tabScroll} ${styles.tabScrollStart}`} onClick={() => scrollBy(-1)} aria-label="Show earlier sections" tabIndex={-1}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}
      <div
        ref={rowRef}
        className={`${styles.tabs} ${edges.start ? styles.tabsFadeStart : ""} ${edges.end ? styles.tabsFadeEnd : ""}`}
        onScroll={measure}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
      >
        {sections.map((id) => (
          <button
            key={id}
            ref={(node) => { if (node) tabRefs.current.set(id, node); else tabRefs.current.delete(id); }}
            type="button"
            className={`${styles.tab} ${id === active ? styles.tabActive : ""}`}
            aria-current={id === active ? "page" : undefined}
            onClick={() => onSelect(id)}
          >
            {SECTION_LABELS[id]}
          </button>
        ))}
      </div>
      {edges.end && (
        <button type="button" className={`${styles.tabScroll} ${styles.tabScrollEnd}`} onClick={() => scrollBy(1)} aria-label="Show more sections" tabIndex={-1}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </nav>
  );
}
