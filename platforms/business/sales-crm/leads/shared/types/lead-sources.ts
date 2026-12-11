/**
 * The Lead Source list (owner 2026-12-11). The Leads page Source filter offers exactly LEAD_SOURCE_FILTER_CHOICES; Add Lead offers
 * ADD_LEAD_SOURCE_CHOICES. "LinkedIn Lead" is the source of every lead added through Add LinkedIn Lead, so Add Lead does not offer it,
 * and "Not specified" is a filter choice only: it catches every lead whose source is none of the listed ones (the server decides,
 * backend `leadSourcesCondition`). Keep this list equal to the backend's LEAD_SOURCE_CHOICES.
 */
export const LINKEDIN_LEAD_SOURCE = "LinkedIn Lead";
export const NOT_SPECIFIED_SOURCE = "Not specified";
export const LEAD_SOURCE_CHOICES = ["Self Source - LinkedIn", LINKEDIN_LEAD_SOURCE, "Reference", "Incoming", "Event", "Meta Ad's", "Google Ad's", "LinkedIn Paid Ad's"] as const;
export const ADD_LEAD_SOURCE_CHOICES: readonly string[] = LEAD_SOURCE_CHOICES.filter((choice) => choice !== LINKEDIN_LEAD_SOURCE);
export const LEAD_SOURCE_FILTER_CHOICES: readonly string[] = [...LEAD_SOURCE_CHOICES, NOT_SPECIFIED_SOURCE];

const normal = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
const LISTED = new Set(LEAD_SOURCE_CHOICES.map(normal));

/** The listed choices a stored source holds (it may be a comma separated list such as "Reference, Event"). */
export function listedSourcesOf(value: string | null | undefined, entryType?: string | null): string[] {
  const parts = new Set((value ?? "").split(",").map(normal).filter((part) => LISTED.has(part)));
  if (String(entryType ?? "").toUpperCase() === "LINKEDIN") parts.add(normal(LINKEDIN_LEAD_SOURCE));
  return LEAD_SOURCE_CHOICES.filter((choice) => parts.has(normal(choice)));
}

/** Whether a lead matches the selected Source filter choices, the same rule the server applies. Nothing selected: every lead. */
export function matchesSourceFilter(selected: readonly string[], value: string | null | undefined, entryType?: string | null): boolean {
  if (!selected.length) return true;
  const listed = listedSourcesOf(value, entryType).map(normal);
  return selected.some((choice) => {
    const key = normal(choice);
    if (key === normal(NOT_SPECIFIED_SOURCE)) return listed.length === 0;
    if (LISTED.has(key)) return listed.includes(key);
    return (value ?? "").trim() === choice.trim();
  });
}
