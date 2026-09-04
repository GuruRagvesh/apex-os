/**
 * Vault health — READ ONLY.
 *
 *   npm run backup:vault-health
 *
 * Answers the three questions a vault listing CAN answer, and refuses to
 * answer the fourth:
 *
 *   ARTIFACT INTEGRITY   size and manifest agreement on the newest object
 *   FRESHNESS            how old the newest object is
 *   CRON HEALTH          inferred from arrival spacing, never claimed as proof
 *   RESTORE HEALTH       NOT_TESTED — only backup:restore-test can say
 *
 * Requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
 * Lists and heads objects; downloads only the small JSON manifests. It never
 * writes to the vault and never downloads a dump.
 */

import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  createR2Vault,
  readR2Config,
  type Vault,
} from '../../src/modules/platform/backup-vault/r2-vault';
import type { BackupManifest, BackupState } from './backup-manifest';
import {
  assessArtifact,
  assessCadence,
  assessFreshness,
  assessLastAttempt,
  integrityClaim,
  safeToRelyOn,
  type VaultHealth,
} from './vault-health';

/** How many recent dailies to consider when inferring cadence. */
const CADENCE_WINDOW = 21;

async function readJson<T>(vault: Vault, key: string): Promise<T | null> {
  const dir = mkdtempSync(join(tmpdir(), 'apex-vault-'));
  try {
    const local = join(dir, 'o.json');
    await vault.getToFile(key, local);
    return JSON.parse(readFileSync(local, 'utf8')) as T;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const vault = createR2Vault(readR2Config(process.env));
  const now = new Date();

  console.log('── Apex OS vault health (READ ONLY) ───────────────────────────');

  const daily = await vault.list('database/daily/');
  daily.sort((a, b) => b.lastModified.localeCompare(a.lastModified));

  if (daily.length === 0) {
    console.error('\nNO DAILY BACKUP OBJECTS FOUND. This is the strongest possible failure.');
    process.exit(1);
  }

  const newest = daily[0];
  const newestAt = new Date(newest.lastModified);

  // ── Manifest for the newest object ────────────────────────────────────────
  let manifest: BackupManifest | null = null;
  const manifests = await vault.list('manifests/');
  manifests.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  for (const m of manifests.slice(0, 40)) {
    const parsed = await readJson<BackupManifest>(vault, m.key);
    if (parsed?.objectKey === newest.key) {
      manifest = parsed;
      break;
    }
  }

  // ── Remote read-back of the newest object ─────────────────────────────────
  const head = await vault.head(newest.key).catch(() => null);

  const artifact = assessArtifact({
    remoteByteSize: head?.byteSize ?? null,
    manifestByteSize: manifest?.byteSize ?? null,
    manifestSha256: manifest?.sha256 ?? null,
  });

  const freshness = assessFreshness(newestAt, now, 24);
  const cadence = assessCadence(
    daily.slice(0, CADENCE_WINDOW).map((o) => new Date(o.lastModified)),
    24,
  );
  const state = await readJson<BackupState>(vault, 'state/backup-state.json');

  // ── Report ────────────────────────────────────────────────────────────────
  console.log('');
  console.log('── 1. ARTIFACT INTEGRITY ──────────────────────────────────────');
  console.log(`  newest object   : ${newest.key}`);
  console.log(`  taken at        : ${newest.lastModified}`);
  console.log(`  remote size     : ${head?.byteSize ?? '(head failed)'} bytes`);
  console.log(`  manifest size   : ${manifest?.byteSize ?? '(no manifest found)'}`);
  console.log(`  manifest sha256 : ${manifest?.sha256 ? manifest.sha256.slice(0, 16) + '…' : '(none)'}`);
  console.log(`  server version  : ${manifest?.serverVersion ?? '(unknown)'}`);
  console.log(`  VERDICT         : ${artifact}`);
  console.log(`  ${integrityClaim(artifact)}`);

  console.log('');
  console.log('── 2. LATEST BACKUP FRESHNESS ─────────────────────────────────');
  console.log(`  VERDICT         : ${freshness.verdict}`);
  console.log(`  ${freshness.detail}`);

  console.log('');
  console.log('── 3. CRON SCHEDULING HEALTH (INFERRED) ───────────────────────');
  console.log(`  VERDICT         : ${cadence.verdict}`);
  console.log(`  objects examined: ${cadence.observed}`);
  console.log(`  missed runs     : ${cadence.missedIntervals}`);
  console.log(
    `  largest gap     : ${cadence.largestGapHours === null ? 'n/a' : cadence.largestGapHours.toFixed(1) + 'h'}`,
  );
  console.log(`  ${cadence.claim}`);
  console.log('');
  console.log(`  last attempt    : ${assessLastAttempt(state)}`);

  console.log('');
  console.log('── 4. RESTORE HEALTH ──────────────────────────────────────────');
  console.log('  VERDICT         : NOT_TESTED');
  console.log('  A backup nobody has restored is a hypothesis. Run:');
  console.log('    npm run backup:restore-test');

  const health: VaultHealth = {
    artifact,
    freshness: freshness.verdict,
    cadence: cadence.verdict,
    restore: 'NOT_TESTED',
  };
  const gate = safeToRelyOn(health);

  console.log('');
  console.log('── MIGRATION GATE ─────────────────────────────────────────────');
  console.log(`  SAFE TO RELY ON : ${gate.safe ? 'YES' : 'NO'}`);
  console.log(`  ${gate.because}`);
  console.log('');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('\nVAULT HEALTH CHECK ABORTED:', err?.message ?? err);
    process.exit(1);
  });
}
