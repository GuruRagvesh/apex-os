// Follow-up date helpers. The legacy FollowUp columns store a calendar date and
// an optional time as strings in Asia/Kolkata (no daylight saving, +05:30);
// dueAt is the authoritative instant. Both are written until WP-23.

const IST_OFFSET = '+05:30';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function istParts(instant: Date) {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** YYYY-MM-DD in Asia/Kolkata. */
export function istDate(instant: Date): string {
  const p = istParts(instant);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** HH:mm in Asia/Kolkata. */
export function istTime(instant: Date): string {
  const p = istParts(instant);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Legacy date (+ optional time) to an instant, or null when the strings do not
 * describe a real Asia/Kolkata moment (same rule as the WP-05 backfill).
 */
export function parseIstDateTime(date: string | null | undefined, time?: string | null): Date | null {
  const d = (date ?? '').trim();
  const t = (time ?? '').trim() || '00:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(t)) return null;
  const instant = new Date(`${d}T${t}:00${IST_OFFSET}`);
  if (Number.isNaN(instant.getTime())) return null;
  return istDate(instant) === d && istTime(instant) === t ? instant : null;
}
