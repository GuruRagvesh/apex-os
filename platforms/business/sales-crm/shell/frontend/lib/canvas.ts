"use client";

// Sales CRM — the document canvas.
//
// The CRM theme (lib/theme.tsx) is scoped to the .sales-crm-root wrapper, so the page underneath it (<html>, <body>, the
// scrollbar track, the overscroll area) keeps Apex OS's own colours: in the CRM's light theme that was a black strip at the
// page edge. While a Sales CRM page is mounted, this hook puts ONE theme class (and a data attribute, for tools and tests) on
// <html> that paints the canvas and sets the native colour scheme and scrollbar colours from the CRM palette. It follows the
// active theme at once, and leaving the CRM removes exactly what it added, so every other Apex OS page keeps its own canvas.
//
// Nothing is written inline: the colours live in tokens.module.css (declarative), and only class and attribute names are toggled.

import { useEffect, useLayoutEffect } from "react";
import tokens from "../styles/tokens.module.css";

export type CanvasTheme = "light" | "dark";

/** The data attribute on <html> while a CRM page is mounted: "light" or "dark". */
export const CANVAS_ATTRIBUTE = "data-salescrm-canvas";

const THEME_CLASS: Record<CanvasTheme, string> = { light: tokens.crmCanvasLight, dark: tokens.crmCanvasDark };
const ALL_CLASSES = [THEME_CLASS.light, THEME_CLASS.dark].filter(Boolean) as string[];

/** Layout effects do not run on the server; this keeps one code path without a warning. */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Puts the CRM theme's canvas on <html> for as long as the calling component is mounted. */
export function useCrmCanvas(theme: CanvasTheme): void {
  // Mount and unmount: remember what was there, and put exactly that back when the CRM goes away.
  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    const hadAttribute = root.getAttribute(CANVAS_ATTRIBUTE);
    const hadClasses = ALL_CLASSES.filter((name) => root.classList.contains(name));
    return () => {
      ALL_CLASSES.forEach((name) => root.classList.remove(name));
      hadClasses.forEach((name) => root.classList.add(name));
      if (hadAttribute === null) root.removeAttribute(CANVAS_ATTRIBUTE);
      else root.setAttribute(CANVAS_ATTRIBUTE, hadAttribute);
    };
  }, []);

  // Every theme change (and the first paint): exactly one theme class, never a stale or duplicate one.
  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    (Object.keys(THEME_CLASS) as CanvasTheme[]).forEach((name) => { if (THEME_CLASS[name]) root.classList.toggle(THEME_CLASS[name], name === theme); });
    root.setAttribute(CANVAS_ATTRIBUTE, theme);
  }, [theme]);
}
