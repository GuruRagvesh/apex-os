import { createHash } from 'crypto';
import { createReadStream, lstatSync, readFileSync, realpathSync } from 'fs';
import { createInterface } from 'readline';
import { isAbsolute, relative, resolve } from 'path';
import {
  FORBIDDEN_SOURCE_TABLES,
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
  SOURCE_TABLES,
  type JsonObject,
  type SnapshotManifest,
  type SnapshotTableManifest,
  type SourceTable,
} from './contracts';
import { snapshotFingerprint } from './canonical';

const SHA256 = /^[a-f0-9]{64}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const SAFE_FILE = /^[a-z0-9][a-z0-9_.-]*\.jsonl$/;
const FORBIDDEN_KEYS = new Set([
  'passwordhash', 'password', 'sessiontoken', 'resettoken', 'tokenhash', 'accesstoken', 'refreshtoken',
  'apisecret', 'clientsecret', 'privatekey',
]);

function assertObject(value: unknown, label: string): asserts value is JsonObject {
  if (value === null || Array.isArray(value) || typeof value !== 'object') throw new Error(`${label} must be an object`);
}
function assertExactKeys(value: object, expected: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) throw new Error(`${label} has unknown or missing fields`);
}

function assertNoSecretFields(value: unknown, path = '$'): void {
  if (Array.isArray(value)) return value.forEach((item, index) => assertNoSecretFields(item, `${path}[${index}]`));
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key.replace(/[^a-z]/gi, '').toLowerCase())) throw new Error(`Forbidden secret field at ${path}.${key}`);
    assertNoSecretFields(child, `${path}.${key}`);
  }
}

export function resolveSnapshotFile(root: string, file: string): string {
  if (isAbsolute(file) || file.includes('\\') || !SAFE_FILE.test(file)) throw new Error(`Unsafe snapshot file name: ${file}`);
  const rootReal = realpathSync(root);
  const candidate = resolve(rootReal, file);
  const rel = relative(rootReal, candidate);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Snapshot file escapes its directory: ${file}`);
  const stat = lstatSync(candidate);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Snapshot entry is not a regular file: ${file}`);
  if (stat.size > 512 * 1024 * 1024) throw new Error(`Snapshot table exceeds 512 MiB: ${file}`);
  return candidate;
}

export function loadManifest(root: string): SnapshotManifest {
  const manifestPath = resolve(root, 'manifest.json');
  const stat = lstatSync(manifestPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('Invalid manifest file');
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assertObject(parsed, 'manifest');
  assertExactKeys(parsed, ['format', 'version', 'label', 'createdAt', 'sourceSchema', 'prismaMigrations', 'tables', 'snapshotSha256'], 'manifest');
  const manifest = parsed as unknown as SnapshotManifest;
  if (manifest.format !== SNAPSHOT_FORMAT || manifest.version !== SNAPSHOT_VERSION) throw new Error('Unsupported snapshot format or version');
  if (!manifest.label?.trim() || manifest.label.length > 255) throw new Error('Snapshot label is required and must be at most 255 characters');
  if (!RFC3339.test(manifest.createdAt)) throw new Error('Snapshot createdAt must be UTC RFC3339 with at most microseconds');
  if (!Array.isArray(manifest.prismaMigrations) || manifest.prismaMigrations.length === 0) throw new Error('Snapshot must include Prisma migration status');
  for (const migration of manifest.prismaMigrations) assertExactKeys(migration, ['migrationName', 'finishedAt', 'rolledBackAt'], 'migration entry');
  if (!manifest.prismaMigrations.some((row) => row.finishedAt && !row.rolledBackAt)) throw new Error('Snapshot has no completed Prisma migration');
  if (!Array.isArray(manifest.tables) || manifest.tables.length === 0) throw new Error('Snapshot has no tables');
  if (!SHA256.test(manifest.snapshotSha256) || snapshotFingerprint(manifest) !== manifest.snapshotSha256) throw new Error('Snapshot manifest fingerprint mismatch');
  const names = new Set<string>();
  const files = new Set<string>();
  for (const table of manifest.tables) {
    assertExactKeys(table, ['name', 'file', 'rowCount', 'sha256'], 'table entry');
    if (FORBIDDEN_SOURCE_TABLES.has(table.name)) throw new Error(`Forbidden source table in snapshot: ${table.name}`);
    if (!(SOURCE_TABLES as readonly string[]).includes(table.name)) throw new Error(`Unknown source table: ${table.name}`);
    if (names.has(table.name) || files.has(table.file)) throw new Error('Duplicate snapshot table name or file');
    if (!Number.isSafeInteger(table.rowCount) || table.rowCount < 0) throw new Error(`Invalid row count for ${table.name}`);
    if (!SHA256.test(table.sha256)) throw new Error(`Invalid SHA-256 for ${table.name}`);
    resolveSnapshotFile(root, table.file);
    names.add(table.name);
    files.add(table.file);
  }
  return manifest;
}

export async function fileSha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export async function verifyTableFile(root: string, table: SnapshotTableManifest): Promise<void> {
  const path = resolveSnapshotFile(root, table.file);
  if ((await fileSha256(path)) !== table.sha256) throw new Error(`Checksum mismatch for ${table.name}`);
}

export async function* readTableRows(root: string, table: SnapshotTableManifest): AsyncGenerator<JsonObject> {
  const path = resolveSnapshotFile(root, table.file);
  const input = createReadStream(path, { encoding: 'utf8' });
  const lines = createInterface({ input, crlfDelay: Infinity });
  let count = 0;
  let previousId: string | null = null;
  for await (const line of lines) {
    if (!line.trim()) throw new Error(`Blank JSONL row in ${table.name}`);
    if (Buffer.byteLength(line, 'utf8') > 2 * 1024 * 1024) throw new Error(`Oversized JSONL row in ${table.name}`);
    const parsed: unknown = JSON.parse(line);
    assertObject(parsed, `${table.name} row ${count + 1}`);
    assertNoSecretFields(parsed);
    const id = parsed.id;
    if (typeof id !== 'string' || !id) throw new Error(`${table.name} row ${count + 1} has no string id`);
    if (previousId !== null && Buffer.compare(Buffer.from(id, 'utf8'), Buffer.from(previousId, 'utf8')) <= 0) {
      throw new Error(`${table.name} rows must be strictly ordered by id`);
    }
    previousId = id;
    count += 1;
    yield parsed;
  }
  if (count !== table.rowCount) throw new Error(`Row count mismatch for ${table.name}: expected ${table.rowCount}, read ${count}`);
}

export function sourceTable(name: string): SourceTable {
  if (!(SOURCE_TABLES as readonly string[]).includes(name)) throw new Error(`Unknown source table: ${name}`);
  return name as SourceTable;
}
