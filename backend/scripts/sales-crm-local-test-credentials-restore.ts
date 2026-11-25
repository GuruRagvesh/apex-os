/**
 * Restores the ORIGINAL local authentication fields captured by sales-crm-local-test-credentials.ts. LOCAL CLONE ONLY.
 *
 *   npx ts-node --transpile-only scripts/sales-crm-local-test-credentials-restore.ts                                   # dry run (default)
 *   npx ts-node --transpile-only scripts/sales-crm-local-test-credentials-restore.ts --restore                        # write
 *   npx ts-node --transpile-only scripts/sales-crm-local-test-credentials-restore.ts --restore --delete-credentials   # also shred the CSV
 *
 * Restores only: password hash, passwordSetupRequired, mustChangePassword, sessionsRevokedAt, and the ACTIVE state of invitations that
 * the reset revoked. Verifies every user id + email first and refuses on any mismatch. Prints counts only: never a hash or password.
 */
import * as fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { CREDENTIALS_PATH, ROLLBACK_PATH, applyEnvForClone, assertLiveIdentity, dpapiUnprotect, loadTarget, secureDelete } from './lib/local-clone-credentials';

async function main() {
  const args = process.argv.slice(2);
  const known = ['--restore', '--apply', '--delete-credentials', '--dry-run'];
  if (args.some((a) => !known.includes(a))) throw new Error('Unknown option refused.');
  const write = args.includes('--restore') || args.includes('--apply');
  const shred = args.includes('--delete-credentials');
  if (shred && !write) throw new Error('--delete-credentials requires --restore.');

  const target = loadTarget();
  applyEnvForClone(target);
  if (!fs.existsSync(ROLLBACK_PATH)) throw new Error('Rollback artifact not found.');
  const snap = JSON.parse(dpapiUnprotect(fs.readFileSync(ROLLBACK_PATH, 'utf8').trim()));
  if (snap.database !== target.database || !Array.isArray(snap.users)) throw new Error('Rollback artifact does not match this database.');

  const prisma = new PrismaClient();
  try {
    await assertLiveIdentity(prisma as any);
    const rows = await prisma.user.findMany({ where: { id: { in: snap.users.map((u: any) => u.id) } }, select: { id: true, email: true } });
    const live = new Map(rows.map((r) => [r.id, r.email]));
    const bad = snap.users.filter((u: any) => live.get(u.id) !== u.email);
    if (bad.length || rows.length !== snap.users.length) throw new Error(`Identity check failed for ${bad.length || snap.users.length - rows.length} user(s); nothing was written.`);
    console.log(`Verified ${snap.users.length} user ids and emails against the rollback artifact.`);
    if (!write) { console.log(`DRY RUN: would restore authentication fields for ${snap.users.length} users. Re-run with --restore to apply.`); return; }

    let restored = 0; let invitations = 0;
    await prisma.$transaction(async (tx) => {
      for (const u of snap.users) {
        await tx.user.update({
          where: { id: u.id },
          data: { password: u.password, passwordSetupRequired: u.passwordSetupRequired, mustChangePassword: u.mustChangePassword, sessionsRevokedAt: u.sessionsRevokedAt ? new Date(u.sessionsRevokedAt) : null },
        });
        restored++;
        if (u.activeInvitationIds.length) {
          const r = await tx.userInvitation.updateMany({ where: { id: { in: u.activeInvitationIds }, userId: u.id, revokedReason: 'PASSWORD_SET_BY_ADMIN' }, data: { status: 'ACTIVE', revokedAt: null, revokedReason: null } });
          invitations += r.count;
        }
      }
    });
    console.log(`Restored authentication fields for ${restored} users; reinstated ${invitations} invitation(s).`);
    if (shred) console.log(`Temporary credential file securely deleted: ${secureDelete(CREDENTIALS_PATH)}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(`ERROR: ${e?.message ?? 'failed'}`); process.exit(1); });
