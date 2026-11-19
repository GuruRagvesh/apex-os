import { lstatSync, readFileSync } from 'fs';
import { MAP_FORMAT, MAP_VERSION, type ApprovedMapsDocument, type TargetCatalogue } from './contracts';
import { mapsFingerprint } from './canonical';
import { targetCatalogueFingerprint } from './candidate-maps';

const SHA256 = /^[a-f0-9]{64}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

function unique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`Duplicate ${label} mapping`);
}
function exactKeys(value: object, expected: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) throw new Error(`${label} has unknown or missing fields`);
}

export function loadApprovedMaps(path: string, snapshotSha256: string): ApprovedMapsDocument {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8 * 1024 * 1024) throw new Error('Invalid approved-map file');
  const document = JSON.parse(readFileSync(path, 'utf8')) as ApprovedMapsDocument;
  exactKeys(document, ['format', 'version', 'snapshotSha256', 'targetCatalogueSha256', 'approvedById', 'approvedAt', 'users', 'departments', 'teams', 'mapsSha256'], 'Approved-map document');
  if (document.format !== MAP_FORMAT || document.version !== MAP_VERSION) throw new Error('Unsupported approved-map format or version');
  if (document.snapshotSha256 !== snapshotSha256) throw new Error('Approved maps belong to a different snapshot');
  if (!document.approvedById?.trim() || !RFC3339.test(document.approvedAt)) throw new Error('Approved maps require approver identity and UTC timestamp');
  if (!SHA256.test(document.mapsSha256) || mapsFingerprint(document) !== document.mapsSha256) throw new Error('Approved-map fingerprint mismatch');
  if (!Array.isArray(document.users) || !Array.isArray(document.departments) || !Array.isArray(document.teams)) throw new Error('Approved maps are incomplete');
  unique(document.users.map((row) => row.legacyUserId), 'legacy user');
  unique(document.departments.map((row) => row.legacyDepartmentId), 'legacy department');
  unique(document.teams.map((row) => row.legacyTeamId), 'legacy team');
  for (const row of document.users) {
    exactKeys(row, ['legacyUserId', 'apexUserId', 'matchMethod'], 'User mapping');
    if (!row.legacyUserId || (row.matchMethod === 'UNMATCHED') !== (row.apexUserId === null)) throw new Error(`Invalid user mapping for ${row.legacyUserId || '<blank>'}`);
  }
  for (const row of document.departments) {
    exactKeys(row, ['legacyDepartmentId', 'apexDepartmentId', 'matchMethod'], 'Department mapping');
    if (!row.legacyDepartmentId || (row.matchMethod === 'UNMATCHED') !== (row.apexDepartmentId === null)) throw new Error(`Invalid department mapping for ${row.legacyDepartmentId || '<blank>'}`);
  }
  for (const row of document.teams) {
    exactKeys(row, ['legacyTeamId', 'legacyDepartmentId', 'apexTeamId', 'matchMethod'], 'Team mapping');
    if (!row.legacyTeamId || (row.matchMethod === 'UNMATCHED') !== (row.apexTeamId === null)) throw new Error(`Invalid team mapping for ${row.legacyTeamId || '<blank>'}`);
  }
  return document;
}

export function validateApprovedMapTargets(document: ApprovedMapsDocument, catalogue: TargetCatalogue): void {
  if (document.targetCatalogueSha256 !== targetCatalogueFingerprint(catalogue)) throw new Error('Approved maps belong to a different target catalogue');
  const users = new Set(catalogue.users.map((row) => row.id));
  const departments = new Set(catalogue.departments.map((row) => row.id));
  const teams = new Map(catalogue.teams.map((row) => [row.id, row.departmentId]));
  const departmentTargets = new Map(document.departments.map((row) => [row.legacyDepartmentId, row.apexDepartmentId]));
  for (const row of document.users) if (row.apexUserId && !users.has(row.apexUserId)) throw new Error(`Approved user target does not exist for ${row.legacyUserId}`);
  for (const row of document.departments) if (row.apexDepartmentId && !departments.has(row.apexDepartmentId)) throw new Error(`Approved department target does not exist for ${row.legacyDepartmentId}`);
  for (const row of document.teams) {
    if (!row.apexTeamId) continue;
    const targetDepartment = teams.get(row.apexTeamId);
    if (!targetDepartment) throw new Error(`Approved team target does not exist for ${row.legacyTeamId}`);
    if (departmentTargets.get(row.legacyDepartmentId) !== targetDepartment) throw new Error(`Approved team target belongs to the wrong department for ${row.legacyTeamId}`);
  }
}

export class ApprovedMapIndex {
  readonly users: Map<string, string | null>;
  readonly departments: Map<string, string | null>;
  readonly teams: Map<string, string | null>;

  constructor(readonly document: ApprovedMapsDocument) {
    this.users = new Map(document.users.map((row) => [row.legacyUserId, row.apexUserId]));
    this.departments = new Map(document.departments.map((row) => [row.legacyDepartmentId, row.apexDepartmentId]));
    this.teams = new Map(document.teams.map((row) => [row.legacyTeamId, row.apexTeamId]));
  }
}
