// Analytics view helpers (WP-17): the three views, the timeline presets and money formatting.

/** The manager analysis row that holds new leads with no known creator in the view (it is not a person: no drill-down). */
export const UNASSIGNED_PERSON_ID = "__unassigned__";

export type AnalyticsView = "overview" | "managers" | "lifecycle";

/** The 17 lead stages in the order the lifecycle grid and the stage chart use (the server uses the same list). */
export const ANALYTICS_STAGES = ["Created", "Cold", "Level 0", "Level 0(A)", "Level 1", "Level 1(A)", "Level 2", "Level 3", "Level 3(A)", "Level 4", "Level 4(A)", "Level 4(B)", "Level 5", "Level 6", "Closed", "Invalid", "Hold"] as const;
export type Timeline = "today" | "week" | "month" | "quarter" | "custom";
export type AnalyticsMode = "numbers" | "graphs";

function localDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** The preset's dates as local calendar days; the server reads a plain date as that day in the person's time zone. */
export function timelineDates(timeline: Exclude<Timeline, "custom">, now = new Date()) {
  const to = localDate(now);
  const fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (timeline === "week") {
    const weekday = fromDate.getDay();
    fromDate.setDate(fromDate.getDate() - (weekday === 0 ? 6 : weekday - 1));
  }
  if (timeline === "month") fromDate.setDate(1);
  if (timeline === "quarter") fromDate.setMonth(Math.floor(fromDate.getMonth() / 3) * 3, 1);
  return { from: localDate(fromDate), to };
}

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** Money for display. `null` is an amount the person may not see: it reads "Hidden", never ₹0. */
export function compactCurrency(value: number | null) {
  if (value === null) return "Hidden";
  const absolute = Math.abs(value);
  if (absolute >= 10_000_000) return `${value < 0 ? "-" : ""}₹${(absolute / 10_000_000).toFixed(1)} Cr`;
  if (absolute >= 100_000) return `${value < 0 ? "-" : ""}₹${(absolute / 100_000).toFixed(1)} L`;
  return currency.format(value);
}

/** The number for geometry (bar heights, sort keys) of an amount that may be hidden. Never shown; hidden amounts count as zero there. */
export function moneyValue(value: number | null) {
  return value ?? 0;
}
