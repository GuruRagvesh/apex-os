"use client";

import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * The report viewers' Dashboard draws each section's KPI cards (and the Overview summary) inside the Night Blue hero, below the filter
 * row. The section components stay as they are: their KPI strip renders through <InHero>, which moves it into the hero's slot while
 * keeping it in the same React tree (links, drilldowns and context work unchanged). Without a provider (the Employee Dashboard) the
 * cards stay exactly where they were. With a provider but no slot element yet, nothing is drawn, so a card never appears twice.
 */
const HeroSlotContext = createContext<{ target: HTMLElement | null } | null>(null);

export function HeroSlotProvider({ target, children }: { target: HTMLElement | null; children: ReactNode }) {
  return <HeroSlotContext.Provider value={{ target }}>{children}</HeroSlotContext.Provider>;
}

export function InHero({ children }: { children: ReactNode }) {
  const slot = useContext(HeroSlotContext);
  if (!slot) return <>{children}</>;
  if (!slot.target) return null;
  // Content already in the hero renders in place: a KPI strip inside the Overview summary is not moved a second time.
  return createPortal(<HeroSlotContext.Provider value={null}>{children}</HeroSlotContext.Provider>, slot.target);
}
