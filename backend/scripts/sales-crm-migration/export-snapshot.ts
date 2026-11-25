import { createHash } from 'crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { once } from 'events';
import { Prisma, PrismaClient } from '@prisma/client';
import { canonicalJson, snapshotFingerprint } from './canonical';
import {
  SNAPSHOT_FORMAT, SNAPSHOT_VERSION, SOURCE_TABLES,
  type JsonValue, type SnapshotManifest, type SnapshotMigrationManifest, type SnapshotTableManifest,
} from './contracts';

const IDENTIFIER = /^[a-z][a-z0-9_]*$/;
const SECRET_KEYS = /(password|token|secret|credential|authorization|private.?key)/i;

function scrubSecrets(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(scrubSecrets);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !SECRET_KEYS.test(key)).map(([key, child]) => [key, scrubSecrets(child)])) as JsonValue;
  }
  return value;
}
function quoteIdentifier(value: string): string {
  if (!IDENTIFIER.test(value)) throw new Error(`Unsafe SQL identifier: ${value}`);
  return `"${value}"`;
}

interface ColumnRow { column_name: string; data_type: string; udt_name: string }
interface ExportRow { id: string; row_json: string }

function jsonExpression(columns: ColumnRow[]): string {
  let expression = `to_jsonb(t) - 'password_hash'`;
  for (const column of columns) {
    const key = column.column_name;
    if (!IDENTIFIER.test(key)) throw new Error(`Unsafe source column: ${key}`);
    const reference = `t.${quoteIdentifier(key)}`;
    if (column.data_type.includes('timestamp')) {
      expression = `jsonb_set(${expression}, '{${key}}', CASE WHEN ${reference} IS NULL THEN 'null'::jsonb ELSE to_jsonb(to_char(${reference} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) END, true)`;
    } else if (column.data_type === 'numeric' || column.data_type === 'bigint' || column.udt_name === 'int8') {
      expression = `jsonb_set(${expression}, '{${key}}', CASE WHEN ${reference} IS NULL THEN 'null'::jsonb ELSE to_jsonb(${reference}::text) END, true)`;
    }
  }
  return expression;
}

async function writeChunk(stream: ReturnType<typeof createWriteStream>, value: string): Promise<void> {
  if (!stream.write(value)) await once(stream, 'drain');
}

async function exportTable(tx: Prisma.TransactionClient, outputDir: string, table: string): Promise<SnapshotTableManifest> {
  const columns = await tx.$queryRaw<ColumnRow[]>`
    SELECT column_name, data_type, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
    ORDER BY ordinal_position
  `;
  if (!columns.some((column) => column.column_name === 'id')) throw new Error(`Source table ${table} is missing id`);
  const expression = jsonExpression(columns);
  const file = `${table}.jsonl`;
  const path = resolve(outputDir, file);
  const stream = createWriteStream(path, { encoding: 'utf8', flags: 'wx' });
  const hash = createHash('sha256');
  let cursor = '';
  let rowCount = 0;
  try {
    while (true) {
      const rows = await tx.$queryRawUnsafe<ExportRow[]>(
        `SELECT id::text AS id, (${expression})::text AS row_json FROM ${quoteIdentifier(table)} t WHERE id::text COLLATE "C" > $1 ORDER BY id::text COLLATE "C" LIMIT 1000`,
        cursor,
      );
      if (rows.length === 0) break;
      for (const row of rows) {
        const parsed = JSON.parse(row.row_json) as JsonValue;
        const line = `${canonicalJson(scrubSecrets(parsed))}\n`;
        hash.update(line);
        await writeChunk(stream, line);
        cursor = row.id;
        rowCount += 1;
      }
    }
  } finally {
    stream.end();
    await once(stream, 'close');
  }
  return { name: table, file, rowCount, sha256: hash.digest('hex') };
}

export async function exportSnapshot(destination: string, label: string, datasourceUrl: string): Promise<SnapshotManifest> {
  if (!label.trim() || label.length > 255) throw new Error('Snapshot label is required and must be at most 255 characters');
  if (!datasourceUrl) throw new Error('SOURCE_CRM_DATABASE_URL is required');
  const finalDir = resolve(destination);
  if (existsSync(finalDir)) throw new Error('Refusing to overwrite an existing snapshot directory');
  const tempDir = `${finalDir}.partial-${process.pid}`;
  if (existsSync(tempDir)) throw new Error('Temporary snapshot directory already exists');
  mkdirSync(dirname(finalDir), { recursive: true });
  mkdirSync(tempDir, { recursive: false });
  const prisma = new PrismaClient({ datasources: { db: { url: datasourceUrl } } });
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const migrations = await tx.$queryRawUnsafe<Array<{ migration_name: string; finished_at: string | null; rolled_back_at: string | null }>>(
        `SELECT migration_name,
          CASE WHEN finished_at IS NULL THEN NULL ELSE to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS finished_at,
          CASE WHEN rolled_back_at IS NULL THEN NULL ELSE to_char(rolled_back_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS rolled_back_at
        FROM "_prisma_migrations" ORDER BY migration_name COLLATE "C"`,
      );
      const prismaMigrations: SnapshotMigrationManifest[] = migrations.map((row) => ({
        migrationName: row.migration_name,
        finishedAt: row.finished_at,
        rolledBackAt: row.rolled_back_at,
      }));
      const tables: SnapshotTableManifest[] = [];
      for (const table of SOURCE_TABLES) tables.push(await exportTable(tx, tempDir, table));
      return { prismaMigrations, tables };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30 * 60 * 1000, maxWait: 10_000 });
    const latest = [...result.prismaMigrations].filter((row) => row.finishedAt && !row.rolledBackAt).at(-1);
    const withoutFingerprint: Omit<SnapshotManifest, 'snapshotSha256'> = {
      format: SNAPSHOT_FORMAT, version: SNAPSHOT_VERSION, label: label.trim(), createdAt: new Date().toISOString(),
      sourceSchema: latest?.migrationName ?? 'unknown', prismaMigrations: result.prismaMigrations, tables: result.tables,
    };
    const manifest: SnapshotManifest = { ...withoutFingerprint, snapshotSha256: snapshotFingerprint(withoutFingerprint) };
    writeFileSync(resolve(tempDir, 'manifest.json'), `${canonicalJson(manifest as unknown as JsonValue)}\n`, { encoding: 'utf8', flag: 'wx' });
    renameSync(tempDir, finalDir);
    return manifest;
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true });
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}
