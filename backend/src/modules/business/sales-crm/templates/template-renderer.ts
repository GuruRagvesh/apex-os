import { PLACEHOLDER_BY_KEY } from './template-catalog';

/**
 * Pure placeholder scanning and rendering (WP-18 R14), ported from the source `renderTemplateWithVariables` with three
 * deliberate changes:
 *  - an unknown `{{key}}` is an error (the source passed it through silently);
 *  - `{{ key }}` with inner spaces is accepted, and unbalanced braces are an error;
 *  - substitution is a single pass: a substituted value is never scanned again, so a value that itself contains
 *    `{{...}}` cannot expand into anything (no recursive expansion).
 * Output is plain text. Known keys without a value render as `[Label]`, as in the source.
 */

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;
const KEY = /^[a-z_]+$/;

export interface PlaceholderScan {
  /** Known keys used, in first-use order, without repeats. */
  keys: string[];
  /** Keys that are well-formed but not in the catalogue, or not well-formed at all. */
  unknown: string[];
  /** Every complete placeholder, repeats included. */
  occurrences: number;
  /** True when a `{{` or `}}` remains that is not part of a complete placeholder. */
  unbalanced: boolean;
}

export function scanPlaceholders(...texts: string[]): PlaceholderScan {
  const keys: string[] = [];
  const unknown: string[] = [];
  let unbalanced = false;
  let occurrences = 0;
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(PLACEHOLDER)) {
      const key = match[1];
      occurrences += 1;
      const target = KEY.test(key) && PLACEHOLDER_BY_KEY.has(key) ? keys : unknown;
      if (!target.includes(key)) target.push(key);
    }
    const rest = text.replace(PLACEHOLDER, '');
    if (rest.includes('{{') || rest.includes('}}')) unbalanced = true;
  }
  return { keys, unknown, unbalanced, occurrences };
}

/** Renders already-validated text. Unknown keys must have been rejected by the caller; any left render unchanged. */
export function renderTemplate(text: string, values: Readonly<Record<string, string | undefined>>): string {
  if (!text) return '';
  return text.replace(PLACEHOLDER, (whole, key: string) => {
    const placeholder = PLACEHOLDER_BY_KEY.get(key);
    if (!placeholder) return whole;
    const value = values[key];
    return value !== undefined && value !== '' ? value : `[${placeholder.label}]`;
  });
}
