import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  HOUR_MS,
  MINIMUM_PLAUSIBLE_BYTES,
  assessArtifact,
  assessCadence,
  assessFreshness,
  assessLastAttempt,
  integrityClaim,
  safeToRelyOn,
  type VaultHealth,
} from '../../scripts/backup/vault-health';

/**
 * What a vault listing may and may not claim.
 *
 * The failure this guards against is not a wrong number. It is the sentence
 * "we have backups" surviving a year of a broken cron because one valid object
 * from March kept answering the question nobody asked precisely.
 */

const RUNNER = readFileSync(
  resolve(__dirname, '../../scripts/backup/run-vault-health.ts'),
  'utf8',
);
const CODE = RUNNER.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const NOW = new Date('2026-09-04T06:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * HOUR_MS);

// ════════════════════════════════════════════════════════════════════════════
describe('artifact integrity', () => {
  const facts = (over: any = {}) => ({
    remoteByteSize: 50_000_000,
    manifestByteSize: 50_000_000,
    manifestSha256: 'a'.repeat(64),
    ...over,
  });

  it('1. size agreement with a manifest is VERIFIED', () => {
    expect(assessArtifact(facts())).toBe('VERIFIED');
  });

  it('2. a size disagreement is never VERIFIED', () => {
    expect(assessArtifact(facts({ manifestByteSize: 49_999_999 }))).toBe('SIZE_MISMATCH');
  });

  it('3. NO MANIFEST IS A WEAKER CLAIM, NOT A FAILURE', () => {
    // A dump with no manifest is still restorable. Calling it corrupt would
    // push an operator towards deleting the only copy they have.
    expect(assessArtifact(facts({ manifestSha256: null }))).toBe('CHECKSUM_UNKNOWN');
    expect(assessArtifact(facts({ manifestByteSize: null }))).toBe('CHECKSUM_UNKNOWN');
  });

  it('4. a truncated upload is caught before anything else', () => {
    expect(assessArtifact(facts({ remoteByteSize: MINIMUM_PLAUSIBLE_BYTES - 1 }))).toBe(
      'IMPLAUSIBLY_SMALL',
    );
  });

  it('5. a missing remote object is its own verdict', () => {
    expect(assessArtifact(facts({ remoteByteSize: null }))).toBe('REMOTE_MISSING');
  });

  it('6. VERIFIED DOES NOT CLAIM THE CHECKSUM WAS CONFIRMED', () => {
    // The digest can only be confirmed by hashing downloaded bytes. Wording
    // that implied otherwise would let a listing-level check be read as a
    // content-level one, which is the whole hazard here.
    const claim = integrityClaim('VERIFIED');
    expect(claim).toMatch(/size matches/i);
    expect(claim).toMatch(/confirmed only by downloading/i);
    expect(claim).not.toMatch(/checksum verified|contents verified/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('freshness', () => {
  it('7. within the cadence is FRESH', () => {
    expect(assessFreshness(hoursAgo(6), NOW, 24).verdict).toBe('FRESH');
    expect(assessFreshness(hoursAgo(24), NOW, 24).verdict).toBe('FRESH');
  });

  it('8. one missed run is LATE, not yet STALE', () => {
    // Different actions. LATE is "look at tonight"; STALE is "we would lose
    // real work if we restored now".
    expect(assessFreshness(hoursAgo(40), NOW, 24).verdict).toBe('LATE');
  });

  it('9. long enough to lose real work is STALE', () => {
    const a = assessFreshness(hoursAgo(24 * 9), NOW, 24);
    expect(a.verdict).toBe('STALE');
    expect(a.detail).toMatch(/would lose everything since/i);
  });

  it('10. no object at all is NONE, never FRESH', () => {
    const a = assessFreshness(null, NOW, 24);
    expect(a.verdict).toBe('NONE');
    expect(a.ageHours).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('cadence — the only cron evidence a vault has', () => {
  const daily = (n: number, skip: number[] = []) =>
    Array.from({ length: n }, (_, i) => i)
      .filter((i) => !skip.includes(i))
      .map((i) => hoursAgo(i * 24));

  it('11. steady daily arrivals read as CONSISTENT', () => {
    const a = assessCadence(daily(14), 24);
    expect(a.verdict).toBe('CONSISTENT');
    expect(a.missedIntervals).toBe(0);
  });

  it('12. IT IS STILL ONLY AN INFERENCE, AND SAYS SO', () => {
    // The sentence that stops this being read as a green light from Render.
    const a = assessCadence(daily(14), 24);
    expect(a.claim).toMatch(/INFERS/);
    expect(a.claim).toMatch(/not proof that the\s+cron is currently enabled/i);
    expect(a.claim).toMatch(/dashboard/i);
  });

  it('13. a hole is counted per MISSED RUN, not per gap', () => {
    // A three-day hole is two missed backups. Calling it "one gap" would
    // understate how much work a restore loses.
    const a = assessCadence(daily(10, [3, 4]), 24);
    expect(a.verdict).toBe('GAPS_DETECTED');
    expect(a.missedIntervals).toBe(2);
    expect(a.largestGapHours).toBeCloseTo(72, 0);
  });

  it('14. TWO OBJECTS ARE NOT A SCHEDULE', () => {
    // Two objects a day apart is equally consistent with a cron that ran twice
    // and stopped. Calling that healthy is the false comfort this prevents.
    const a = assessCadence(daily(2), 24);
    expect(a.verdict).toBe('INSUFFICIENT_HISTORY');
    expect(a.claim).toMatch(/too few/i);
  });

  it('15. an empty vault is insufficient, never consistent', () => {
    expect(assessCadence([], 24).verdict).toBe('INSUFFICIENT_HISTORY');
  });

  it('16. small jitter around the schedule is tolerated', () => {
    // Cron start times drift by minutes; treating that as a miss would cry
    // wolf every night and get the check ignored.
    const jittered = [hoursAgo(0), hoursAgo(24.3), hoursAgo(47.6), hoursAgo(72.2)];
    expect(assessCadence(jittered, 24).verdict).toBe('CONSISTENT');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the state marker sees what a listing cannot', () => {
  it('17. a failed attempt after a good object is surfaced', () => {
    // The case a timestamp scan misses entirely: the job ran, failed, and
    // wrote no object, so the listing still shows yesterday and looks fine.
    const msg = assessLastAttempt({
      lastSuccessfulAt: '2026-09-03T21:00:00Z',
      lastAttemptAt: '2026-09-04T21:00:00Z',
      lastAttemptStatus: 'FAILED',
    });
    expect(msg).toMatch(/LAST ATTEMPT FAILED/);
    expect(msg).toContain('2026-09-03T21:00:00Z');
  });

  it('18. a clean marker reads as success', () => {
    expect(
      assessLastAttempt({
        lastSuccessfulAt: '2026-09-04T21:00:00Z',
        lastAttemptAt: '2026-09-04T21:00:00Z',
        lastAttemptStatus: 'SUCCESS',
      }),
    ).toMatch(/succeeded/i);
  });

  it('19. an absent marker is unknown, not healthy', () => {
    expect(assessLastAttempt(null)).toMatch(/unknown/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the migration gate', () => {
  const health = (over: Partial<VaultHealth> = {}): VaultHealth => ({
    artifact: 'VERIFIED',
    freshness: 'FRESH',
    cadence: 'CONSISTENT',
    restore: 'NOT_TESTED',
    ...over,
  });

  it('20. PERFECT VAULT CHECKS STILL DO NOT AUTHORISE A MIGRATION', () => {
    // The whole point. A backup nobody has restored is a hypothesis, and a
    // gate that accepted a hypothesis would be the gate, missed.
    const gate = safeToRelyOn(health());
    expect(gate.safe).toBe(false);
    expect(gate.because).toMatch(/has not been restored/i);
  });

  it('21. a dirty check names every problem, not just the first', () => {
    const gate = safeToRelyOn(health({ artifact: 'SIZE_MISMATCH', freshness: 'STALE' }));
    expect(gate.because).toMatch(/artifact SIZE_MISMATCH/);
    expect(gate.because).toMatch(/freshness STALE/);
  });

  it('22. it never returns safe under any combination', () => {
    for (const artifact of ['VERIFIED', 'SIZE_MISMATCH', 'REMOTE_MISSING'] as const) {
      for (const freshness of ['FRESH', 'LATE', 'STALE', 'NONE'] as const) {
        for (const cadence of ['CONSISTENT', 'GAPS_DETECTED', 'INSUFFICIENT_HISTORY'] as const) {
          expect(safeToRelyOn(health({ artifact, freshness, cadence })).safe).toBe(false);
        }
      }
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the runner touches nothing', () => {
  const WRITES = ['.put(', '.putBuffer(', '.delete(', 'PutObjectCommand', 'DeleteObject'];

  it.each(WRITES)('23. never calls %s', (verb) => {
    expect(CODE).not.toContain(verb);
  });

  it('24. downloads only JSON, never a dump', () => {
    // getToFile is used for manifests and the state marker. Pulling a
    // multi-gigabyte dump would turn a health check into a bandwidth event.
    expect(CODE).toMatch(/readJson<BackupManifest>/);
    expect(CODE).toMatch(/readJson<BackupState>/);
    expect(CODE).not.toMatch(/getToFile\([^)]*\.dump/);
  });

  it('25. reports restore as NOT_TESTED and never infers it', () => {
    expect(CODE).toContain("restore: 'NOT_TESTED'");
    expect(CODE).toMatch(/backup:restore-test/);
  });

  it('26. no credential is ever printed', () => {
    expect(CODE).not.toMatch(/console\.log\([^)]*(SECRET|ACCESS_KEY|accessKeyId|secretAccessKey)/i);
  });
});
