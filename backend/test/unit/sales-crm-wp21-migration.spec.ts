import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { spawnSync } from 'child_process';
import { canonicalJson, mapsFingerprint, sha256, snapshotFingerprint } from '../../scripts/sales-crm-migration/canonical';
import { addDecimals, assertDecimal } from '../../scripts/sales-crm-migration/decimal';
import {
  MAP_FORMAT, MAP_VERSION, SNAPSHOT_FORMAT, SNAPSHOT_VERSION,
  type ApprovedMapsDocument, type JsonObject, type JsonValue, type SnapshotManifest,
} from '../../scripts/sales-crm-migration/contracts';
import { ApprovedMapIndex, loadApprovedMaps, validateApprovedMapTargets } from '../../scripts/sales-crm-migration/maps';
import { loadManifest, readTableRows } from '../../scripts/sales-crm-migration/snapshot-reader';
import { runDryRun } from '../../scripts/sales-crm-migration/dry-run';
import { transformRow } from '../../scripts/sales-crm-migration/transform';
import { buildCandidateMaps, loadTargetCatalogue, targetCatalogueFingerprint } from '../../scripts/sales-crm-migration/candidate-maps';

const roots: string[] = [];
afterEach(() => { while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true }); });

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'apex-wp21-'));
  roots.push(root);
  return root;
}

function writeSnapshot(tables: Record<string, JsonObject[]>): { root: string; manifest: SnapshotManifest } {
  const root = tempRoot();
  const entries = Object.entries(tables).sort(([a], [b]) => a.localeCompare(b)).map(([name, rows]) => {
    const file = `${name}.jsonl`;
    const body = rows.map((row) => canonicalJson(row)).join('\n') + (rows.length ? '\n' : '');
    writeFileSync(join(root, file), body, 'utf8');
    return { name, file, rowCount: rows.length, sha256: sha256(body) };
  });
  const base: Omit<SnapshotManifest, 'snapshotSha256'> = {
    format: SNAPSHOT_FORMAT, version: SNAPSHOT_VERSION, label: 'fixture-001', createdAt: '2026-11-19T10:00:00.123456Z',
    sourceSchema: '20261101000000_fixture', prismaMigrations: [{ migrationName: '20261101000000_fixture', finishedAt: '2026-11-01T00:00:00.000000Z', rolledBackAt: null }], tables: entries,
  };
  const manifest = { ...base, snapshotSha256: snapshotFingerprint(base) };
  writeFileSync(join(root, 'manifest.json'), `${canonicalJson(manifest as unknown as JsonValue)}\n`, 'utf8');
  return { root, manifest };
}

function writeMaps(root: string, snapshotSha256: string, overrides: Partial<ApprovedMapsDocument> = {}): { path: string; document: ApprovedMapsDocument } {
  const base: Omit<ApprovedMapsDocument, 'mapsSha256'> = {
    format: MAP_FORMAT, version: MAP_VERSION, snapshotSha256, approvedById: 'apex-approver', approvedAt: '2026-11-19T10:01:00.000000Z',
    targetCatalogueSha256: 'c'.repeat(64),
    users: [
      { legacyUserId: 'u1', apexUserId: 'apex-1', matchMethod: 'EMAIL' },
      { legacyUserId: 'u2', apexUserId: 'apex-1', matchMethod: 'MANUAL' },
      { legacyUserId: 'u3', apexUserId: null, matchMethod: 'UNMATCHED' },
    ], departments: [], teams: [], ...overrides,
  };
  const document = { ...base, mapsSha256: mapsFingerprint(base) };
  const path = join(root, 'approved-maps.json');
  writeFileSync(path, `${canonicalJson(document as unknown as JsonValue)}\n`, 'utf8');
  return { path, document };
}

describe('WP-21 canonical formats and precision', () => {
  it('canonicalises object keys without changing array order or strings', () => {
    expect(canonicalJson({ z: 1, a: { y: '001.2300', x: ['b', 'a'] } })).toBe('{"a":{"x":["b","a"],"y":"001.2300"},"z":1}');
  });

  it('adds arbitrary precision decimals without float conversion', () => {
    expect(addDecimals('0.1', '0.2')).toBe('0.3');
    expect(addDecimals('999999999999999.99', '0.01')).toBe('1000000000000000');
    expect(addDecimals('-1.2500', '0.25')).toBe('-1');
    expect(() => assertDecimal(0.1, 'value')).toThrow('decimal string');
    expect(() => assertDecimal('1e3', 'value')).toThrow('decimal string');
  });

  it('binds the snapshot fingerprint to migration status, tables and checksums', () => {
    const a = writeSnapshot({ users: [{ id: 'u1', email: 'a@example.test' }] });
    const changed = { ...a.manifest, label: 'other' };
    expect(snapshotFingerprint(a.manifest)).toBe(a.manifest.snapshotSha256);
    expect(snapshotFingerprint(changed)).not.toBe(a.manifest.snapshotSha256);
  });
});
describe('WP-21 snapshot validation', () => {
  it('accepts a valid, ordered, checksummed snapshot with migration status', async () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1', email: 'a@example.test' }, { id: 'u2', email: 'b@example.test' }] });
    expect(loadManifest(fixture.root).snapshotSha256).toBe(fixture.manifest.snapshotSha256);
    const rows: JsonObject[] = [];
    for await (const row of readTableRows(fixture.root, fixture.manifest.tables[0])) rows.push(row);
    expect(rows.map((row) => row.id)).toEqual(['u1', 'u2']);
  });

  it('rejects forbidden auth tables even with a valid manifest fingerprint', () => {
    const fixture = writeSnapshot({ sessions: [{ id: 's1' }] });
    expect(() => loadManifest(fixture.root)).toThrow('Forbidden source table');
  });

  it('rejects password and token material anywhere in a row', async () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1', email: 'a@example.test', passwordHash: 'never' }] });
    const iterator = readTableRows(fixture.root, fixture.manifest.tables[0]);
    await expect(iterator.next()).rejects.toThrow('Forbidden secret field');
  });

  it('rejects rows that are not in bytewise id order', async () => {
    const fixture = writeSnapshot({ users: [{ id: 'z' }, { id: 'a' }] });
    const consume = async () => { for await (const row of readTableRows(fixture.root, fixture.manifest.tables[0])) void row; };
    await expect(consume()).rejects.toThrow('strictly ordered');
  });

  it('rejects a table checksum mismatch', async () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    writeFileSync(join(fixture.root, 'users.jsonl'), '{"id":"changed"}\n', 'utf8');
    const { verifyTableFile } = await import('../../scripts/sales-crm-migration/snapshot-reader');
    await expect(verifyTableFile(fixture.root, fixture.manifest.tables[0])).rejects.toThrow('Checksum mismatch');
  });

  it('rejects traversal and absolute table paths before reading them', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    const base = { ...fixture.manifest, tables: [{ ...fixture.manifest.tables[0], file: '../users.jsonl' }] };
    const manifest = { ...base, snapshotSha256: snapshotFingerprint(base) };
    writeFileSync(join(fixture.root, 'manifest.json'), canonicalJson(manifest as unknown as JsonValue), 'utf8');
    expect(() => loadManifest(fixture.root)).toThrow('Unsafe snapshot file name');
  });

  it('requires completed Prisma migration evidence', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    const base = { ...fixture.manifest, prismaMigrations: [{ migrationName: 'x', finishedAt: null, rolledBackAt: null }] };
    const manifest = { ...base, snapshotSha256: snapshotFingerprint(base) };
    writeFileSync(join(fixture.root, 'manifest.json'), canonicalJson(manifest as unknown as JsonValue), 'utf8');
    expect(() => loadManifest(fixture.root)).toThrow('no completed Prisma migration');
  });
});

describe('WP-21 approved maps', () => {
  it('allows many legacy users to map to one Apex identity', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    const maps = writeMaps(fixture.root, fixture.manifest.snapshotSha256);
    const loaded = loadApprovedMaps(maps.path, fixture.manifest.snapshotSha256);
    expect(loaded.users.filter((row) => row.apexUserId === 'apex-1')).toHaveLength(2);
  });

  it('refuses maps approved for a different snapshot', () => {
    const root = tempRoot();
    const maps = writeMaps(root, 'a'.repeat(64));
    expect(() => loadApprovedMaps(maps.path, 'b'.repeat(64))).toThrow('different snapshot');
  });

  it('refuses duplicate legacy ids and unknown fields', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    const duplicate = writeMaps(fixture.root, fixture.manifest.snapshotSha256, {
      users: [{ legacyUserId: 'u1', apexUserId: 'a', matchMethod: 'EMAIL' }, { legacyUserId: 'u1', apexUserId: 'b', matchMethod: 'MANUAL' }],
    });
    expect(() => loadApprovedMaps(duplicate.path, fixture.manifest.snapshotSha256)).toThrow('Duplicate legacy user');
    const withExtra = { ...duplicate.document, unexpected: 'email@example.test' } as unknown as ApprovedMapsDocument;
    const path = join(fixture.root, 'extra.json');
    const unsigned = { ...withExtra } as ApprovedMapsDocument & { mapsSha256?: string };
    delete unsigned.mapsSha256;
    const signed = { ...unsigned, mapsSha256: mapsFingerprint(unsigned as ApprovedMapsDocument) };
    writeFileSync(path, canonicalJson(signed as unknown as JsonValue), 'utf8');
    expect(() => loadApprovedMaps(path, fixture.manifest.snapshotSha256)).toThrow('unknown or missing fields');
  });

  it('refuses nonexistent targets and teams outside the approved department', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    const validCatalogue = {
      format: 'apex-sales-crm-target-catalogue' as const, version: 1 as const,
      users: [{ id: 'apex-1', email: 'one@example.test' }], departments: [{ id: 'ad1', code: 'A', name: 'A' }, { id: 'ad2', code: 'B', name: 'B' }],
      teams: [{ id: 'at1', departmentId: 'ad2', name: 'Wrong department' }],
    };
    const missingUser = writeMaps(fixture.root, fixture.manifest.snapshotSha256, {
      targetCatalogueSha256: targetCatalogueFingerprint(validCatalogue),
      users: [{ legacyUserId: 'u1', apexUserId: 'missing', matchMethod: 'MANUAL' }],
    }).document;
    expect(() => validateApprovedMapTargets(missingUser, validCatalogue)).toThrow('user target does not exist');
    const wrongTeam = writeMaps(fixture.root, fixture.manifest.snapshotSha256, {
      targetCatalogueSha256: targetCatalogueFingerprint(validCatalogue),
      departments: [{ legacyDepartmentId: 'd1', apexDepartmentId: 'ad1', matchMethod: 'MANUAL' }],
      teams: [{ legacyTeamId: 't1', legacyDepartmentId: 'd1', apexTeamId: 'at1', matchMethod: 'MANUAL' }],
    }).document;
    expect(() => validateApprovedMapTargets(wrongTeam, validCatalogue)).toThrow('wrong department');
  });

  it('refuses approved maps when the target catalogue changed after approval', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1' }] });
    const approvedCatalogue = {
      format: 'apex-sales-crm-target-catalogue' as const, version: 1 as const,
      users: [{ id: 'apex-1', email: 'one@example.test' }], departments: [], teams: [],
    };
    const changedCatalogue = {
      ...approvedCatalogue, users: [{ id: 'apex-1', email: 'changed@example.test' }],
    };
    const maps = writeMaps(fixture.root, fixture.manifest.snapshotSha256, {
      targetCatalogueSha256: targetCatalogueFingerprint(approvedCatalogue),
    }).document;
    expect(() => validateApprovedMapTargets(maps, changedCatalogue)).toThrow('different target catalogue');
  });
});

describe('WP-21 candidate maps', () => {
  it('matches users by email, departments by code/name, and teams inside the mapped department without emitting PII', async () => {
    const fixture = writeSnapshot({
      departments: [{ id: 'd1', code: 'SALES', name: 'Old Sales' }, { id: 'd2', code: null, name: 'Corporate Training' }],
      teams: [{ id: 't1', departmentId: 'd1', name: 'North' }, { id: 't2', departmentId: 'missing', name: 'North' }],
      users: [{ id: 'u1', email: 'Person@Example.Test' }, { id: 'u2', email: 'none@example.test' }],
    });
    const catalogue = {
      format: 'apex-sales-crm-target-catalogue' as const, version: 1 as const,
      users: [{ id: 'a1', email: 'person@example.test' }],
      departments: [{ id: 'ad1', code: 'SALES', name: 'Sales & Delivery' }, { id: 'ad2', code: null, name: 'Corporate Training' }],
      teams: [{ id: 'at1', departmentId: 'ad1', name: 'North' }],
    };
    const result = await buildCandidateMaps(fixture.root, fixture.manifest, catalogue, new Date('2026-11-19T12:00:00Z'));
    expect(result.targetCatalogueSha256).toBe(targetCatalogueFingerprint(catalogue));
    expect(result.users).toEqual([
      { legacyUserId: 'u1', candidateApexUserId: 'a1', matchMethod: 'EMAIL', ambiguousCandidateIds: [] },
      { legacyUserId: 'u2', candidateApexUserId: null, matchMethod: 'UNMATCHED', ambiguousCandidateIds: [] },
    ]);
    expect(result.departments.map((row) => row.candidateApexDepartmentId)).toEqual(['ad1', 'ad2']);
    expect(result.teams.map((row) => row.candidateApexTeamId)).toEqual(['at1', null]);
    expect(result.teams.map((row) => row.legacyDepartmentId)).toEqual(['d1', 'missing']);
    const serialized = canonicalJson(result as unknown as JsonValue);
    expect(serialized).not.toContain('Person@Example.Test');
    expect(serialized).not.toContain('Corporate Training');
    expect(serialized).not.toContain('North');
  });

  it('does not silently choose between ambiguous targets', async () => {
    const fixture = writeSnapshot({ departments: [{ id: 'd1', code: null, name: 'Sales' }], teams: [], users: [{ id: 'u1', email: 'same@example.test' }] });
    const catalogue = {
      format: 'apex-sales-crm-target-catalogue' as const, version: 1 as const,
      users: [{ id: 'a1', email: 'same@example.test' }, { id: 'a2', email: 'SAME@example.test' }],
      departments: [{ id: 'ad1', code: null, name: 'Sales' }, { id: 'ad2', code: null, name: 'sales' }], teams: [],
    };
    const result = await buildCandidateMaps(fixture.root, fixture.manifest, catalogue);
    expect(result.users[0]).toMatchObject({ candidateApexUserId: null, matchMethod: 'AMBIGUOUS', ambiguousCandidateIds: ['a1', 'a2'] });
    expect(result.departments[0]).toMatchObject({ candidateApexDepartmentId: null, matchMethod: 'AMBIGUOUS', ambiguousCandidateIds: ['ad1', 'ad2'] });
  });

  it('rejects unknown catalogue fields and duplicate target ids', () => {
    const root = tempRoot();
    const path = join(root, 'catalogue.json');
    writeFileSync(path, JSON.stringify({ format: 'apex-sales-crm-target-catalogue', version: 1, users: [{ id: 'x', email: 'a@b.test', password: 'x' }], departments: [], teams: [] }));
    expect(() => loadTargetCatalogue(path)).toThrow('unknown or missing fields');
    writeFileSync(path, JSON.stringify({ format: 'apex-sales-crm-target-catalogue', version: 1, users: [{ id: 'x', email: 'a@b.test' }], departments: [{ id: 'x', code: null, name: 'A' }], teams: [] }));
    expect(() => loadTargetCatalogue(path)).toThrow('ids must be unique');
  });
});

describe('WP-21 transformations and dry run', () => {
  it('preserves timestamp precision, derives India date/time, and uses nullable historical identity', () => {
    const root = tempRoot();
    const baseMaps = writeMaps(root, 'a'.repeat(64)).document;
    const maps = new ApprovedMapIndex(baseMaps);
    const result = transformRow('followups', {
      id: 'f1', leadId: 'l1', dueAt: '2026-11-19T10:20:30.123456Z', status: 'Pending', createdById: 'u3',
    }, maps);
    expect(result.target).toMatchObject({ dueAt: '2026-11-19T10:20:30.123456Z', followupDate: '2026-11-19', followupTime: '15:50', createdById: null, legacyCreatedById: 'u3' });
    expect(result.exceptions[0]).toMatchObject({ type: 'UNMATCHED_USER', field: 'createdById' });
  });

  it('plans historical notifications only for the CRM-local notification table', () => {
    const root = tempRoot();
    const maps = new ApprovedMapIndex(writeMaps(root, 'a'.repeat(64)).document);
    const result = transformRow('notifications', {
      id: 'n1', targetUserId: 'u1', eventType: 'lead.assigned', entityType: 'lead', entityId: 'l1', title: 'private', message: 'private body', createdAt: '2026-11-19T10:00:00.000001Z',
    }, maps);
    expect(result.targetTable).toBe('sales_crm_notifications');
    expect(result.target).toMatchObject({ legacyId: 'n1', targetUserId: 'apex-1' });
  });

  it('skips a notification whose required target user is unmatched', () => {
    const root = tempRoot();
    const maps = new ApprovedMapIndex(writeMaps(root, 'a'.repeat(64)).document);
    const result = transformRow('notifications', {
      id: 'n1', targetUserId: 'u3', eventType: 'x', entityType: 'lead', entityId: 'l1', title: 'x', message: 'x', createdAt: '2026-11-19T10:00:00Z',
    }, maps);
    expect(result.target).toBeNull();
    expect(result.exceptions).toContainEqual(expect.objectContaining({ type: 'UNMATCHED_USER', field: 'targetUserId' }));
  });

  it('adapts raw database snake_case fields to target camelCase and approved identities', () => {
    const root = tempRoot();
    const maps = new ApprovedMapIndex(writeMaps(root, 'a'.repeat(64), {
      departments: [{ legacyDepartmentId: 'd1', apexDepartmentId: 'ad1', matchMethod: 'MANUAL' }],
      teams: [{ legacyTeamId: 't1', legacyDepartmentId: 'd1', apexTeamId: 'at1', matchMethod: 'MANUAL' }],
    }).document);
    const result = transformRow('lead_activities', {
      id: 'a1', lead_id: 'l1', created_by_id: 'u1', actor_department_id: 'd1', actor_team_id: 't1',
      activity_type: 'Created', occurred_at: '2026-11-19T10:00:00.123456Z',
    }, maps);
    expect(result.targetTable).toBe('sales_lead_activities');
    expect(result.target).toMatchObject({
      legacyId: 'a1', createdById: 'apex-1', actorDepartmentId: 'ad1', actorTeamId: 'at1', activityType: 'Created',
      occurredAt: '2026-11-19T10:00:00.123456Z', legacyReferences: { leadId: 'l1' },
    });
    expect(result.target).not.toHaveProperty('created_by_id');
    expect(result.target).not.toHaveProperty('leadId');
  });

  it('reports opaque orphan references from the verified source index without dropping legacy identity', () => {
    const root = tempRoot();
    const maps = new ApprovedMapIndex(writeMaps(root, 'a'.repeat(64)).document);
    const referenceIndex = new Map<string, Set<string>>([['leads', new Set(['present-lead'])]]);
    const result = transformRow('lead_activities', {
      id: 'a1', lead_id: 'missing-lead', created_by_id: 'u1', activity_type: 'Created',
    }, maps, referenceIndex);
    expect(result.target).toMatchObject({ legacyReferences: { leadId: 'missing-lead' } });
    expect(result.exceptions).toContainEqual(expect.objectContaining({
      type: 'ORPHAN_REFERENCE', field: 'leadId', referenceHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    }));
    expect(JSON.stringify(result.exceptions)).not.toContain('missing-lead');
  });

  it('produces deterministic counts, hashes, exact aggregates and opaque duplicate keys without data writes', async () => {
    const fixture = writeSnapshot({
      deals: [
        { id: 'd1', leadId: 'l1', stage: 'Won', value: '0.1', paymentStatus: 'Pending', status: 'Active' },
        { id: 'd2', leadId: 'l2', stage: 'Open', value: '0.2', paymentStatus: 'Pending', status: 'Active' },
      ],
      leads: [
        { id: 'l1', ownerId: 'u1', createdById: 'u1', company: 'Private Company', poc: 'A', email: 'one@example.test', phone: '+91 98765 43210', stage: 'Created', source: 'Referral', tags: [], createdAt: '2026-11-19T10:00:00.123456Z', updatedAt: '2026-11-19T10:00:00.123456Z' },
        { id: 'l2', ownerId: 'u2', createdById: 'u2', company: 'Private Company', poc: 'B', email: 'two@example.test', phone: '+91 98765 43210', stage: 'Cold', source: 'Referral', tags: [], createdAt: '2026-11-19T10:00:01.123456Z', updatedAt: '2026-11-19T10:00:01.123456Z' },
      ],
      notifications: [{ id: 'n1', targetUserId: 'u1', eventType: 'lead.assigned', entityType: 'lead', entityId: 'l1', title: 'Sensitive title', message: 'Sensitive body', createdAt: '2026-11-19T10:00:00.123456Z' }],
      users: [{ id: 'u1', email: 'one@example.test' }, { id: 'u2', email: 'two@example.test' }, { id: 'u3', email: 'three@example.test' }],
    });
    const mapsDocument = writeMaps(fixture.root, fixture.manifest.snapshotSha256).document;
    const first = await runDryRun(fixture.root, new ApprovedMapIndex(mapsDocument), new Date('2026-11-19T12:00:00Z'));
    const second = await runDryRun(fixture.root, new ApprovedMapIndex(mapsDocument), new Date('2026-11-19T12:00:00Z'));
    expect(first).toEqual(second);
    expect(first.aggregates).toMatchObject({ dealValue: '0.3', leadStages: { Created: 1, Cold: 1 }, dealStages: { Won: 1, Open: 1 } });
    expect(first.plannedCounts).toMatchObject({ sales_leads: 2, sales_deals: 2, sales_crm_notifications: 1, 'reference:users': 3 });
    expect(first.duplicateCandidates).toHaveLength(2);
    expect(first.duplicateCandidatesTruncated).toBe(false);
    expect(first.exceptionsTruncated).toBe(false);
    expect(first.duplicateCandidates.every((item) => /^[a-f0-9]{64}$/.test(item.matchKeyHash))).toBe(true);
    expect(first.guarantees).toEqual({ databaseWrites: 0, outboundAttempts: 0, apexNotificationsCreated: 0, realtimeEventsEmitted: 0 });
    expect(first.exceptionCounts.ORPHAN_REFERENCE).toBeUndefined();
    const serialized = canonicalJson(first as unknown as JsonValue);
    expect(serialized).not.toContain('Private Company');
    expect(serialized).not.toContain('Sensitive title');
    expect(serialized).not.toContain('Sensitive body');
    expect(serialized).not.toContain('9876543210');
    expect(serialized).not.toContain('one@example.test');
  });
});

describe('WP-21 static safety and architecture contract', () => {
  const script = (name: string) => readFileSync(join(process.cwd(), 'scripts', 'sales-crm-migration', name), 'utf8');

  it('keeps the migration engine out of HTTP controllers and runtime Sales CRM modules', () => {
    const all = ['cli.ts', 'dry-run.ts', 'transform.ts', 'snapshot-reader.ts', 'export-snapshot.ts'].map(script).join('\n');
    expect(all).not.toMatch(/@Controller|@Get\(|@Post\(|sales-crm\.module/);
  });

  it('has no outbound provider, socket, push, mail or HTTP client', () => {
    const all = ['cli.ts', 'dry-run.ts', 'transform.ts', 'snapshot-reader.ts', 'export-snapshot.ts'].map(script).join('\n');
    expect(all).not.toMatch(/axios|fetch\(|https?\.request|resend|web-push|socket\.io|cloudinary|sendMail|sendNotification/);
  });

  it('exports from a repeatable-read, read-only transaction in bounded batches', () => {
    const source = script('export-snapshot.ts');
    expect(source).toContain('SET TRANSACTION READ ONLY');
    expect(source).toContain('RepeatableRead');
    expect(source).toContain('LIMIT 1000');
    expect(source).not.toMatch(/console\.log|process\.env\.DATABASE_URL/);
  });

  it('documents no database or network action for dry-run', () => {
    const readme = script('README.md');
    expect(readme).toContain('does not import data');
    expect(readme).toContain('never prints the connection string');
  });
});

describe('WP-21 CLI', () => {
  function runCli(args: string[]) {
    return spawnSync(process.execPath, ['-r', 'ts-node/register', 'scripts/sales-crm-migration/cli.ts', ...args], {
      cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, SOURCE_CRM_DATABASE_URL: '' },
    });
  }

  function writeCatalogue(root: string): string {
    const path = join(root, 'catalogue.json');
    writeFileSync(path, JSON.stringify({
      format: 'apex-sales-crm-target-catalogue', version: 1,
      users: [{ id: 'apex-1', email: 'mapped@example.test' }], departments: [], teams: [],
    }));
    return path;
  }

  it('validates a fixture snapshot without a database or network', () => {
    const fixture = writeSnapshot({ users: [{ id: 'u1', email: 'one@example.test' }] });
    const result = runCli(['validate', '--snapshot', fixture.root]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ valid: true, snapshotSha256: fixture.manifest.snapshotSha256, tableCount: 1 });
    expect(result.stderr).toBe('');
  });

  it('writes a sanitized dry-run report once and refuses to overwrite it', () => {
    const fixture = writeSnapshot({
      leads: [{ id: 'l1', ownerId: 'u1', createdById: 'u1', company: 'Private', poc: 'Person', email: 'private@example.test', stage: 'Created', source: 'Referral', tags: [], createdAt: '2026-11-19T10:00:00Z', updatedAt: '2026-11-19T10:00:00Z' }],
      users: [{ id: 'u1', email: 'private@example.test' }],
    });
    const catalogue = writeCatalogue(fixture.root);
    const loadedCatalogue = loadTargetCatalogue(catalogue);
    const maps = writeMaps(fixture.root, fixture.manifest.snapshotSha256, { targetCatalogueSha256: targetCatalogueFingerprint(loadedCatalogue) });
    const report = join(fixture.root, 'report.json');
    const first = runCli(['dry-run', '--snapshot', fixture.root, '--maps', maps.path, '--catalogue', catalogue, '--out', report]);
    expect(first.status).toBe(0);
    const output = readFileSync(report, 'utf8');
    expect(output).toContain('"databaseWrites":0');
    expect(output).not.toContain('private@example.test');
    expect(output).not.toContain('Private');
    const second = runCli(['dry-run', '--snapshot', fixture.root, '--maps', maps.path, '--catalogue', catalogue, '--out', report]);
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('Refusing to overwrite');
  });
});
