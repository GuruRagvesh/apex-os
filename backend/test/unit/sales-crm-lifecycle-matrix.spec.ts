import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { HANDLERS, NOT_USER_REFERENCES } from '../../src/modules/core/users/lifecycle/dependency-matrix';

// Sales CRM user links: the lifecycle action must agree with what the database
// does when the user row goes away, and with the identity CHECKs the
// migrations leave in place.
//   ON DELETE RESTRICT -> REASSIGN (the row stays; the actor moves to the
//                         Deleted account principal, which every identity
//                         CHECK accepts)
//   ON DELETE SET NULL -> NULL     (and no identity CHECK may require the column)
//   ON DELETE CASCADE  -> DEL
// Source-system identifiers (legacy*) hold a Pre-Sales CRM UUID, never an Apex
// account, so they are excluded rather than handled.

const ROOT = join(__dirname, '../../prisma');
const SCHEMA = readFileSync(join(ROOT, 'schema.prisma'), 'utf8').replace(/\r\n/g, '\n');

interface Link { key: string; model: string; field: string; table: string; onDelete: string }

function userLinks(): Link[] {
  const out: Link[] = [];
  for (const [, model, body] of SCHEMA.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const table = body.match(/@@map\("([^"]+)"\)/)?.[1] ?? model;
    for (const line of body.split('\n')) {
      const rel = line.match(/^\s+\w+\s+User\??\s+@relation\(([^)]*)\)/);
      if (!rel) continue;
      const fields = rel[1].match(/fields:\s*\[([^\]]*)\]/)?.[1].split(',').map((f) => f.trim()) ?? [];
      const onDelete = rel[1].match(/onDelete:\s*(\w+)/)?.[1] ?? 'default';
      for (const field of fields) out.push({ key: `${model}.${field}`, model, field, table, onDelete });
    }
  }
  return out;
}

/** Identity CHECKs ("<col>" IS NOT NULL OR "<legacy>" IS NOT NULL) still in force after every migration. */
function identityChecks(): Map<string, { table: string; column: string }> {
  const dir = join(ROOT, 'migrations');
  const live = new Map<string, { table: string; column: string }>();
  for (const m of readdirSync(dir).filter((d) => statSync(join(dir, d)).isDirectory()).sort()) {
    const sql = readFileSync(join(dir, m, 'migration.sql'), 'utf8');
    for (const stmt of sql.split(/;\s*$/m)) {
      const table = stmt.match(/ALTER TABLE\s+"([^"]+)"/)?.[1];
      if (!table) continue;
      for (const [, name, column] of stmt.matchAll(/ADD CONSTRAINT\s+"([^"]+)"\s+CHECK\s*\(\s*"(\w+)"\s+IS NOT NULL\s+OR\s+"legacy\w*"\s+IS NOT NULL\s*\)/g)) {
        live.set(name, { table, column });
      }
      for (const [, name] of stmt.matchAll(/DROP CONSTRAINT\s+(?:IF EXISTS\s+)?"([^"]+)"/g)) live.delete(name);
    }
  }
  return live;
}

const EXPECTED: Record<string, string> = { Restrict: 'REASSIGN', SetNull: 'NULL', Cascade: 'DEL' };
// Sales CRM models plus the Apex lead and pipeline models that Schemas C and D extend.
const isCrm = (l: Link) => /^SalesCrm/.test(l.model) || ['Lead', 'LeadActivity', 'FollowUp', 'Requirement', 'Deal'].includes(l.model);

describe('Sales CRM user links in the lifecycle matrix', () => {
  const links = userLinks();
  const crm = links.filter(isCrm);
  const checks = identityChecks();

  it('finds the schema A/B user links (guards the parser)', () => {
    for (const k of ['Requirement.ownerId', 'Requirement.sourcingLeadId', 'Deal.wonById', 'SalesCrmNotification.targetUserId', 'SalesCrmImportBatch.importedById', 'Lead.ownerId', 'Lead.createdById', 'SalesCrmLeadColumnPreference.userId', 'SalesCrmMigrationBatch.operatorId', 'SalesCrmClient.ownerId', 'SalesCrmLegacyAuditLog.userId', 'SalesCrmTrainerFeedback.createdById']) {
      expect(crm.map((l) => l.key)).toContain(k);
    }
    expect([...checks.values()].some((c) => c.table === 'sales_crm_files' && c.column === 'uploadedById')).toBe(true);
  });

  it('gives every Sales CRM user link the action its ON DELETE rule implies', () => {
    const wrong = crm
      .map((l) => {
        const own = HANDLERS.filter((h) => h.model === l.model && h.field === l.field);
        return { key: l.key, onDelete: l.onDelete, actions: own.map((h) => h.action).join(',') || 'none' };
      })
      .filter((r) => r.actions !== EXPECTED[r.onDelete]);
    expect(wrong).toEqual([]);
  });

  it('keeps no identity CHECK on a SET NULL user link (clearing it would violate the CHECK)', () => {
    const setNull = new Set(links.filter((l) => l.onDelete === 'SetNull').map((l) => `${l.table}.${l.field}`));
    const conflicts = [...checks.entries()].filter(([, c]) => setNull.has(`${c.table}.${c.column}`)).map(([name]) => name);
    expect(conflicts).toEqual([]);
  });

  it('never clears a column an identity CHECK requires (it is reassigned, or the row is the person\'s own and deleted)', () => {
    const byColumn = new Map(links.map((l) => [`${l.table}.${l.field}`, l]));
    const cleared = [...checks.values()]
      .map((c) => byColumn.get(`${c.table}.${c.column}`))
      .filter((l): l is Link => !!l)
      .filter((l) => HANDLERS.some((h) => h.model === l.model && h.field === l.field && h.action !== 'REASSIGN' && h.action !== 'DEL'))
      .map((l) => l.key);
    expect(cleared).toEqual([]);
  });

  it('excludes every Sales CRM source-system user identifier and never handles one', () => {
    const legacy = [...SCHEMA.matchAll(/^model (SalesCrm\w+|Lead|LeadActivity|FollowUp|Requirement|Deal) \{([\s\S]*?)^\}/gm)].flatMap(([, model, body]) =>
      [...body.matchAll(/^\s+(legacy\w*(?:User|Owner|Creator|Approver|By)\w*)\s+String/gm)].map(([, field]) => `${model}.${field}`),
    );
    expect(legacy.length).toBeGreaterThanOrEqual(42);
    expect(legacy.filter((k) => !NOT_USER_REFERENCES[k])).toEqual([]);
    expect(HANDLERS.filter((h) => legacy.includes(`${h.model}.${h.field}`)).map((h) => h.key)).toEqual([]);
  });

  it('leaves no User link unclassified (final count)', () => {
    const handled = new Set(HANDLERS.map((h) => `${h.model}.${h.field}`));
    const unknown = links.filter((l) => !handled.has(l.key) && !NOT_USER_REFERENCES[l.key]).map((l) => l.key);
    expect({ total: links.length, unknown }).toEqual({ total: links.length, unknown: [] });
  });
});
