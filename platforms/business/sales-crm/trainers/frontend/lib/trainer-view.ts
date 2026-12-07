// Sales CRM Trainers — view helpers (WP-13). Formatting and form helpers shared with Clients live in
// @apex/sales-crm-shared/lib/crm-format; this file only adds what is specific to trainers.

import type { TrainerAvailabilityValue } from "@apex/sales-crm-shared";

export const AVAILABILITY_OPTIONS: ReadonlyArray<{ value: TrainerAvailabilityValue; label: string }> = [
  { value: "AVAILABLE", label: "Available" },
  { value: "ASSIGNED_BUSY", label: "Assigned / busy" },
  { value: "ON_LEAVE", label: "On leave" },
];

export function availabilityLabel(value: string): string {
  return AVAILABILITY_OPTIONS.find((option) => option.value === value)?.label ?? value.replace(/_/g, " ").toLowerCase();
}

/** The chip class for an availability (always paired with the label text). */
export function availabilityTone(value: string): "success" | "warning" | "danger" {
  return value === "AVAILABLE" ? "success" : value === "ASSIGNED_BUSY" ? "warning" : "danger";
}

export function trainerName(trainer: { firstName: string; lastName: string }): string {
  return `${trainer.firstName} ${trainer.lastName}`.trim();
}

export function trainerInitials(trainer: { firstName: string; lastName: string }): string {
  return `${trainer.firstName[0] ?? ""}${trainer.lastName[0] ?? ""}`.toUpperCase() || "?";
}

/** "4.3 / 5" or "No ratings yet" (an average of nothing is never shown as 0). */
export function ratingText(average: number | null | undefined, count?: number): string {
  if (average === null || average === undefined || !Number.isFinite(average)) return "No ratings yet";
  const base = `${average.toFixed(1)} / 5`;
  return count === undefined ? base : `${base} (${count} ${count === 1 ? "review" : "reviews"})`;
}

/** What a profile row shows when nothing is recorded: a plain muted value, never a dash, a warning or a blank. */
export const NOT_RECORDED = "Not recorded";

export function experienceText(years: number | null | undefined): string {
  return years === null || years === undefined ? "Experience not recorded" : `${years}+ years`;
}

/** A document size for the list: 0 means "not recorded" for a link. */
export function sizeText(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The human label of a document category. */
export function documentCategoryLabel(category: string): string {
  return category.charAt(0) + category.slice(1).toLowerCase();
}
