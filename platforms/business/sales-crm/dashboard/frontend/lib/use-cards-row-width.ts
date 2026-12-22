"use client";

import { useEffect, useState } from "react";

/**
 * The width from the start of a hero's KPI area to the right edge of its last card, in pixels (owner, 19 Dec 2026). The greeting row
 * uses it as its max width, so buttons placed after the name end exactly where the cards end. The KPI grid auto-fills, so the
 * last card usually stops short of the hero's edge. Null until there are cards, so the row falls back to its natural width.
 *
 * It re-measures whenever the area or any card changes size, cards are added or replaced (portals, loading), the window resizes,
 * fonts finish loading, and once a second as a cheap safety net (six rectangles), so the buttons never stay out of line.
 */
export function useCardsRowWidth(area: HTMLElement | null): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    if (!area) return;
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure()) : null;
    let watched: HTMLElement[] = [];
    function measure() {
      const cards = Array.from(area!.querySelectorAll<HTMLElement>("[data-kpi]"));
      if (resize && (cards.length !== watched.length || cards.some((card, i) => card !== watched[i]))) {
        watched.forEach((card) => resize.unobserve(card));
        cards.forEach((card) => resize.observe(card));
        watched = cards;
      }
      if (!cards.length) { setWidth(null); return; }
      const box = area!.getBoundingClientRect();
      const right = Math.max(...cards.map((card) => card.getBoundingClientRect().right));
      // The app shell zooms the page to 90% (globals.css, `zoom: 0.9`). Rectangles come back zoomed, but a style width is applied in
      // unzoomed pixels, so convert back with the area's own ratio (1 when nothing is zoomed). Without this the buttons stopped 10% short.
      const unzoom = box.width > 0 && area!.offsetWidth > 0 ? area!.offsetWidth / box.width : 1;
      const next = Math.round((right - box.left) * unzoom);
      if (next > 0) setWidth((current) => (current === next ? current : next));
    }
    measure();
    resize?.observe(area);
    const mutation = typeof MutationObserver !== "undefined" ? new MutationObserver(measure) : null;
    mutation?.observe(area, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    void (document as any).fonts?.ready?.then(measure);
    const timer = window.setInterval(measure, 1000);
    return () => {
      resize?.disconnect();
      mutation?.disconnect();
      window.removeEventListener("resize", measure);
      window.clearInterval(timer);
    };
  }, [area]);
  return width;
}

/**
 * True when the greeting (the row's h1) runs onto more than one line (owner, 22 Dec 2026). A long name then takes the buttons into its
 * own line of text, right after the last word, instead of leaving them out at the far edge or pushing them below. Checked again on
 * every resize and once fonts load. Inline mode counts the h1's line boxes; the side-by-side mode compares its height to one line.
 */
export function useGreetingWraps(row: HTMLElement | null, inline: boolean): boolean {
  const [wraps, setWraps] = useState(false);
  useEffect(() => {
    if (!row) return;
    function check() {
      const title = row!.querySelector("h1");
      if (!title) return;
      const lineHeight = parseFloat(getComputedStyle(title).lineHeight) || title.getBoundingClientRect().height;
      const next = inline
        ? title.getClientRects().length > 1
        : title.offsetHeight > lineHeight * 1.5;
      setWraps((current) => (current === next ? current : next));
    }
    check();
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    resize?.observe(row);
    if (row.parentElement) resize?.observe(row.parentElement);
    window.addEventListener("resize", check);
    void (document as any).fonts?.ready?.then(check);
    return () => { resize?.disconnect(); window.removeEventListener("resize", check); };
  }, [row, inline]);
  return wraps;
}
