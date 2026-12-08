#!/usr/bin/env node
/**
 * Decides whether a change touches only documentation, so the required CI jobs
 * can be skipped (a job skipped by its `if:` reports success to a ruleset).
 *
 * Reads changed paths, one per line, on stdin. Prints `code=false` when every
 * path is documentation, otherwise `code=true`. Any doubt means `code=true`:
 * no paths, an unreadable list, or a list at the API's 3000-file cap.
 *
 * Documentation: docs/** and *.md, except the two documents unit tests read.
 * Node built-ins only, like scripts/architecture.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Read by unit tests, so a change to them still runs the full suite. */
export const TESTED_DOCS = ['docs/sales-crm-migration/', 'backend/scripts/sales-crm-migration/README.md'];
export const API_FILE_CAP = 3000;

export function isDoc(path) {
  if (TESTED_DOCS.some((t) => (t.endsWith('/') ? path.startsWith(t) : path === t))) return false;
  return path.startsWith('docs/') || path.toLowerCase().endsWith('.md');
}

export function needsFullRun(paths) {
  const list = paths.map((p) => p.trim()).filter(Boolean);
  if (list.length === 0 || list.length >= API_FILE_CAP) return true;
  return !list.every(isDoc);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let input = '';
  try {
    input = readFileSync(0, 'utf8');
  } catch {
    input = '';
  }
  process.stdout.write(`code=${needsFullRun(input.split('\n'))}\n`);
}
