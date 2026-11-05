/**
 * Identity normalisation shared by Clients, Trainers, the Database page (WP-08) and, later, Requirements and
 * Sourcing (WP-12). WP-13 owns this file; nobody keeps a private copy, because `normalizedCompanyName` and
 * `normalizedPhone` are database-unique keys and two slightly different normalisers would let duplicates in.
 *
 * Ported unchanged from the standalone CRM (`training-pipeline/pipeline-normalization.ts`), which is what the
 * migrated rows were keyed with.
 */

/** One deterministic key for a company: NFKC, trimmed, lower-cased, every run of non-alphanumerics becomes one space. */
export function normalizeCompanyName(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** First word is the first name, everything else the last name; a single word keeps an empty last name. */
export function splitFullName(value: string): { firstName: string; lastName: string } {
  const parts = value.trim().split(/\s+/);
  return { firstName: parts.shift() || value.trim(), lastName: parts.join(' ') };
}

/** Digits only, or `undefined` for blank or digit-free input. */
export function normalizeOptionalPhone(value?: string | null): string | undefined {
  if (!value?.trim()) return undefined;
  const digits = value.replace(/\D/g, '');
  return digits.length ? digits : undefined;
}

/** Trimmed and lower-cased, matching the `lower(email)` unique indexes. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Trims, drops blanks and removes duplicates while keeping the first spelling and the order. */
export function cleanStringList(values?: readonly string[] | null): string[] {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
}
