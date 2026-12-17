const ACTIVITY_FIELD_LABELS: Record<string, string> = {
  alternatePhone: "Alternate phone",
  groupOwner: "Group owner",
  initialNotes: "Initial notes",
  customFields: "Additional information",
  qualificationResult: "Qualification result",
  incomeRange: "Income range",
  addedFields: "Added fields",
  fields: "Updated fields",
  linkedin: "LinkedIn",
  leadOwner: "Lead owner",
  leadStage: "Lead stage",
  nextFollowUpDate: "Next follow-up date",
  serviceInterest: "Service interest",
};

/** User-facing activity labels never expose raw camelCase or snake_case identifiers. */
export function activityFieldLabel(key: string): string {
  const known = ACTIVITY_FIELD_LABELS[key];
  if (known) return known;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return "Additional information";
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

export function activityFieldList(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => activityFieldLabel(String(item))).join(", ");
  if (typeof value !== "string") return String(value);
  return value.split(",").map((item) => item.trim()).filter(Boolean).map(activityFieldLabel).join(", ");
}

/** The name shown for an activity. An owner change is stored as "Owner Changed" (the reports read that name) and shown as "Change Owner". */
export const activityTypeLabel = (type: string): string => (type === "Owner Changed" ? "Change Owner" : type);

/** Presentation-only cleanup for legacy update summaries; stored activity payloads stay unchanged. */
export function activityMessage(message: string | null | undefined): string {
  if (!message) return "";
  const match = message.match(/^Updated fields:\s*(.+)$/i);
  return match ? `Updated: ${activityFieldList(match[1])}` : message;
}

export function customTabNameError(name: string): string | null {
  const value = name.trim();
  if (value.length < 3) return "Use at least 3 characters.";
  if (value.length > 40) return "Use 40 characters or fewer.";
  if (!/[A-Za-z0-9]/.test(value)) return "Add a letter or number.";
  if (/^(?:test+s*|demo|sample|asdf|x{2,})$/i.test(value.replace(/\s+/g, ""))) return "Use a descriptive tab name.";
  return null;
}
