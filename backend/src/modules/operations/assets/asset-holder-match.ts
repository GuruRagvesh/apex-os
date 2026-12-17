/**
 * Finds the Apex account an asset-sheet name belongs to. The workbook only has
 * names, so the name is the bridge; once a row is linked, the account (and so
 * its employee ID) travels with it.
 *
 * Order of trust:
 *   1. a link already made in Apex for the same sheet name (HR confirmed it,
 *      or an earlier import found it): "Imran Nullname" stays with Imran;
 *   2. the same full name (display or legal; text in brackets ignored);
 *   3. the same first and last name ("Asha Rani Testname" = "Asha Testname").
 * Two accounts for one person: the ADMIN / SUPER_ADMIN login wins, a manager
 * login never does. Anything still ambiguous stays unlinked and is reported.
 */
export type Person = { id: string; name: string; legalName?: string | null; role?: { name: string } | null };

export const holderKey = (value: string | null | undefined) =>
  String(value ?? '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

const tokens = (value: string | null | undefined) => holderKey(value).split(' ').filter(Boolean);
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export function sureMatches<P extends Person>(sheetName: string, people: P[]): P[] {
  const key = holderKey(sheetName);
  if (!key) return [];
  const sheet = tokens(sheetName);
  const names = (p: P) => [p.name, p.legalName].filter(Boolean) as string[];
  const exact = people.filter((p) => names(p).some((n) => holderKey(n) === key));
  if (exact.length) return exact;
  if (sheet.length < 2) return [];
  return people.filter((p) => names(p).some((n) => {
    const t = tokens(n);
    return t.length >= 2 && t[0] === sheet[0] && t[t.length - 1] === sheet[sheet.length - 1];
  }));
}

/** One account, or null when the name stays ambiguous. */
export function pickAccount<P extends Person>(candidates: P[]): P | null {
  if (candidates.length === 1) return candidates[0];
  const admins = candidates.filter((p) => ADMIN_ROLES.includes(p.role?.name ?? ''));
  return admins.length === 1 ? admins[0] : null;
}

export type HolderResolver = (sheetName: string) => { userId: string | null; how: 'linked-before' | 'name' | 'ambiguous' | 'not-in-apex' };

/**
 * Builds the resolver. `learned` holds sheet name -> user id from rows already
 * linked in Apex; a name linked to two different people is not trusted.
 */
export function holderResolver(people: Person[], linkedRows: Array<{ employeeName: string; employeeId: string | null }>): HolderResolver {
  const ids = new Set(people.map((p) => p.id));
  const learned = new Map<string, string | null>();
  for (const row of linkedRows) {
    if (!row.employeeId || !ids.has(row.employeeId)) continue;
    const key = holderKey(row.employeeName);
    learned.set(key, learned.has(key) && learned.get(key) !== row.employeeId ? null : row.employeeId);
  }
  return (sheetName) => {
    const key = holderKey(sheetName);
    const known = learned.get(key);
    if (known) return { userId: known, how: 'linked-before' };
    const candidates = sureMatches(sheetName, people);
    const person = pickAccount(candidates);
    if (person) return { userId: person.id, how: 'name' };
    // A first name alone ("Tejas") that fits two or more people is reported as unclear, never linked.
    const sheet = tokens(sheetName);
    const sameFirst = sheet.length === 1 ? people.filter((p) => [p.name, p.legalName].some((n) => tokens(n)[0] === sheet[0])).length : 0;
    return { userId: null, how: candidates.length > 1 || sameFirst > 1 ? 'ambiguous' : 'not-in-apex' };
  };
}
