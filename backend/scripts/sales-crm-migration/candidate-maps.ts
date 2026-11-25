import { lstatSync, readFileSync } from 'fs';
import { normalizeCompanyName, normalizeEmail } from '../../src/modules/business/sales-crm/common/sales-crm-normalization';
import { CANDIDATE_FORMAT, CANDIDATE_VERSION, type CandidateMapDocument, type JsonObject, type JsonValue, type SnapshotManifest, type TargetCatalogue } from './contracts';
import { canonicalJson, sha256 } from './canonical';
import { readTableRows } from './snapshot-reader';

function exactKeys(value: object, expected: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) throw new Error(`${label} has unknown or missing fields`);
}
export function loadTargetCatalogue(path: string): TargetCatalogue {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('Invalid target catalogue file');
  const value = JSON.parse(readFileSync(path, 'utf8')) as TargetCatalogue;
  exactKeys(value, ['format', 'version', 'users', 'departments', 'teams'], 'Target catalogue');
  if (value.format !== 'apex-sales-crm-target-catalogue' || value.version !== 1) throw new Error('Unsupported target catalogue format or version');
  for (const row of value.users) exactKeys(row, ['id', 'email'], 'Target user');
  for (const row of value.departments) exactKeys(row, ['id', 'code', 'name'], 'Target department');
  for (const row of value.teams) exactKeys(row, ['id', 'departmentId', 'name'], 'Target team');
  const allIds = [...value.users, ...value.departments, ...value.teams].map((row) => row.id);
  if (new Set(allIds).size !== allIds.length) throw new Error('Target catalogue ids must be unique');
  return value;
}

export function targetCatalogueFingerprint(catalogue: TargetCatalogue): string {
  return sha256(canonicalJson(catalogue as unknown as JsonValue));
}

function lookup(index: Map<string, string[]>, key: string): { id: string | null; ambiguous: string[] } {
  const matches = [...(index.get(key) ?? [])].sort();
  return { id: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 ? matches : [] };
}

function text(row: JsonObject, ...keys: string[]): string {
  for (const key of keys) if (typeof row[key] === 'string') return row[key] as string;
  return '';
}

export async function buildCandidateMaps(
  snapshotRoot: string, manifest: SnapshotManifest, catalogue: TargetCatalogue, now = new Date(),
): Promise<CandidateMapDocument> {
  const byEmail = new Map<string, string[]>();
  const byDepartmentCode = new Map<string, string[]>();
  const byDepartmentName = new Map<string, string[]>();
  for (const row of catalogue.users) byEmail.set(normalizeEmail(row.email), [...(byEmail.get(normalizeEmail(row.email)) ?? []), row.id]);
  for (const row of catalogue.departments) {
    if (row.code?.trim()) byDepartmentCode.set(row.code.trim().toLowerCase(), [...(byDepartmentCode.get(row.code.trim().toLowerCase()) ?? []), row.id]);
    const key = normalizeCompanyName(row.name);
    byDepartmentName.set(key, [...(byDepartmentName.get(key) ?? []), row.id]);
  }
  const users: CandidateMapDocument['users'] = [];
  const departments: CandidateMapDocument['departments'] = [];
  const teams: CandidateMapDocument['teams'] = [];
  const departmentCandidateByLegacy = new Map<string, string | null>();
  const table = (name: string) => manifest.tables.find((entry) => entry.name === name);
  const usersTable = table('users');
  const departmentsTable = table('departments');
  const teamsTable = table('teams');
  if (!usersTable || !departmentsTable || !teamsTable) throw new Error('Snapshot must include users, departments and teams for candidate mapping');
  for await (const row of readTableRows(snapshotRoot, usersTable)) {
    const found = lookup(byEmail, normalizeEmail(text(row, 'email')));
    users.push({ legacyUserId: String(row.id), candidateApexUserId: found.id, matchMethod: found.id ? 'EMAIL' : found.ambiguous.length ? 'AMBIGUOUS' : 'UNMATCHED', ambiguousCandidateIds: found.ambiguous });
  }
  for await (const row of readTableRows(snapshotRoot, departmentsTable)) {
    const code = text(row, 'code').trim().toLowerCase();
    const codeMatch = code ? lookup(byDepartmentCode, code) : { id: null, ambiguous: [] };
    const nameMatch = lookup(byDepartmentName, normalizeCompanyName(text(row, 'name')));
    const found = codeMatch.id || codeMatch.ambiguous.length ? codeMatch : nameMatch;
    const method = found.id ? (codeMatch.id ? 'CODE' : 'NAME') : found.ambiguous.length ? 'AMBIGUOUS' : 'UNMATCHED';
    departments.push({ legacyDepartmentId: String(row.id), candidateApexDepartmentId: found.id, matchMethod: method, ambiguousCandidateIds: found.ambiguous });
    departmentCandidateByLegacy.set(String(row.id), found.id);
  }
  const teamIndex = new Map<string, string[]>();
  for (const row of catalogue.teams) {
    const key = `${row.departmentId}:${normalizeCompanyName(row.name)}`;
    teamIndex.set(key, [...(teamIndex.get(key) ?? []), row.id]);
  }
  for await (const row of readTableRows(snapshotRoot, teamsTable)) {
    const targetDepartmentId = departmentCandidateByLegacy.get(text(row, 'departmentId', 'department_id')) ?? null;
    const found = targetDepartmentId ? lookup(teamIndex, `${targetDepartmentId}:${normalizeCompanyName(text(row, 'name'))}`) : { id: null, ambiguous: [] };
    teams.push({ legacyTeamId: String(row.id), legacyDepartmentId: text(row, 'departmentId', 'department_id'), candidateApexTeamId: found.id, matchMethod: found.id ? 'NAME' : found.ambiguous.length ? 'AMBIGUOUS' : 'UNMATCHED', ambiguousCandidateIds: found.ambiguous });
  }
  const base: Omit<CandidateMapDocument, 'candidateSha256'> = {
    format: CANDIDATE_FORMAT, version: CANDIDATE_VERSION, snapshotSha256: manifest.snapshotSha256,
    targetCatalogueSha256: targetCatalogueFingerprint(catalogue),
    generatedAt: now.toISOString(), users, departments, teams,
  };
  return { ...base, candidateSha256: sha256(canonicalJson(base as unknown as JsonValue)) };
}
