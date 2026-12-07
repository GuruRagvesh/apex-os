"use client";

// Sales CRM — the document canvas.
//
// The CRM theme (lib/theme.tsx) is scoped to the .sales-crm-root wrapper, so the page underneath it (<html>, <body>, the
// scrollbar track, the overscroll area) keeps Apex OS's own colours: in the CRM's light theme that was a black strip at the
// page edge. While a Sales CRM page is mounted, this hook puts ONE theme class (and a data attribute, for tools and tests) on
// <html> that paints the canvas and sets the native colour scheme and scrollbar colours from the CRM palette. It follows the
// active theme at once, and leaving the CRM removes exactly what it added, so every other Apex OS page keeps its own canvas.
//
// TechnoEdge Green (html[data-palette="green"], light only) takes the place of the light canvas: exactly one of light, dark or
// green is on <html> at a time, and the attribute reads "green".
//
// Nothing is written inline: the colours live in tokens.module.css (declarative), and only class and attribute names are toggled.

import { useEffect, useLayoutEffect } from "react";
import tokens from "../styles/tokens.module.css";

export type CanvasTheme = "light" | "dark";
export type CanvasPalette = "default" | "green";
type CanvasName = CanvasTheme | "green";

/** The data attribute on <html> while a CRM page is mounted: "light", "dark" or "green". */
export const CANVAS_ATTRIBUTE = "data-salescrm-canvas";

const CANVAS_CLASS: Record<CanvasName, string> = { light: tokens.crmCanvasLight, dark: tokens.crmCanvasDark, green: tokens.crmCanvasGreen };
const ALL_CLASSES = Object.values(CANVAS_CLASS).filter(Boolean) as string[];

/** Layout effects do not run on the server; this keeps one code path without a warning. */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Puts the CRM theme's canvas on <html> for as long as the calling component is mounted. */
export function useCrmCanvas(theme: CanvasTheme, palette: CanvasPalette = "default"): void {
  // Green is light-only, so it replaces the light canvas whatever theme is passed.
  const canvas: CanvasName = palette === "green" ? "green" : theme;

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

  // Every theme change (and the first paint): exactly one canvas class, never a stale or duplicate one.
  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    (Object.keys(CANVAS_CLASS) as CanvasName[]).forEach((name) => { if (CANVAS_CLASS[name]) root.classList.toggle(CANVAS_CLASS[name], name === canvas); });
    root.setAttribute(CANVAS_ATTRIBUTE, canvas);
  }, [canvas]);
}
