/**
 * What the vault can and cannot prove about backup health.
 *
 * FOUR DIFFERENT QUESTIONS, ROUTINELY COLLAPSED INTO ONE
 *
 *   ARTIFACT INTEGRITY   is this object the bytes that were taken?
 *   FRESHNESS            is the newest object recent enough?
 *   CRON HEALTH          is the job still running on schedule?
 *   RESTORE HEALTH       does the dump actually come back?
 *
 * Collapsing them is how "we have backups" survives a year of a broken cron.
 * A valid object proves the FIRST and, by its timestamp, the SECOND. It says
 * nothing about the third — one perfect backup from March is perfectly valid
 * and perfectly useless — and nothing at all about the fourth.
 *
 * The strongest thing a vault listing CAN say about cron health is that objects
 * have kept arriving at the expected spacing. That is inference from evidence,
 * not proof of configuration, and it is labelled as such below so nobody later
 * reads it as a green light from Render.
 *
 * Pure: no S3 client, no clock of its own. The runner fetches, this decides.
 */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

// ─────────────────────────────────────────────────────────────────────────────
// Artifact integrity
// ─────────────────────────────────────────────────────────────────────────────

export type IntegrityVerdict =
  | 'VERIFIED'
  | 'SIZE_MISMATCH'
  | 'CHECKSUM_UNKNOWN'
  | 'IMPLAUSIBLY_SMALL'
  | 'REMOTE_MISSING';

export interface ArtifactFacts {
  /** From the vault listing / head. */
  remoteByteSize: number | null;
  /** From the manifest recorded at backup time, if one was found. */
  manifestByteSize: number | null;
  manifestSha256: string | null;
}

/** Same floor the backup orchestrator refuses below. */
export const MINIMUM_PLAUSIBLE_BYTES = 4096;

/**
 * What the vault alone can say about one object.
 *
 * CHECKSUM_UNKNOWN is deliberately NOT a failure: a dump with no manifest is
 * still restorable, and calling it corrupt would push an operator towards
 * deleting the only copy they have. It is a weaker claim, reported as one.
 */
export function assessArtifact(facts: ArtifactFacts): IntegrityVerdict {
  if (facts.remoteByteSize === null) return 'REMOTE_MISSING';
  if (facts.remoteByteSize < MINIMUM_PLAUSIBLE_BYTES) return 'IMPLAUSIBLY_SMALL';
  if (facts.manifestByteSize === null || !facts.manifestSha256) return 'CHECKSUM_UNKNOWN';
  if (facts.manifestByteSize !== facts.remoteByteSize) return 'SIZE_MISMATCH';
  return 'VERIFIED';
}

/**
 * A size match is NOT a checksum match.
 *
 * The digest recorded at backup time can only be confirmed by hashing the
 * bytes after downloading them, which is the restore test's job. Naming this
 * separately stops a listing-level check being read as a content-level one.
 */
export function integrityClaim(verdict: IntegrityVerdict): string {
  switch (verdict) {
    case 'VERIFIED':
      return 'Remote object exists and its size matches the manifest. The recorded ' +
        'SHA-256 is confirmed only by downloading and hashing — see restore health.';
    case 'CHECKSUM_UNKNOWN':
      return 'Object exists and is plausibly sized, but no manifest was found, so ' +
        'nothing proves it is unchanged since it was taken.';
    case 'SIZE_MISMATCH':
      return 'Remote size disagrees with the manifest. Treat this object as suspect.';
    case 'IMPLAUSIBLY_SMALL':
      return 'Object is below the minimum plausible dump size. Almost certainly a ' +
        'truncated or failed upload.';
    case 'REMOTE_MISSING':
      return 'No object found at the expected key.';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Freshness
// ─────────────────────────────────────────────────────────────────────────────

export type Freshness = 'FRESH' | 'LATE' | 'STALE' | 'NONE';

export interface FreshnessAssessment {
  verdict: Freshness;
  ageHours: number | null;
  detail: string;
}

/**
 * How old the newest backup is, against the cadence it is supposed to keep.
 *
 * LATE and STALE are separated because they mean different things to whoever
 * is reading: LATE is "tonight's run has not happened yet or has just been
 * missed", STALE is "this has been broken long enough that the newest copy
 * would lose real work".
 */
export function assessFreshness(
  newestAt: Date | null,
  now: Date,
  cadenceHours = 24,
): FreshnessAssessment {
  if (!newestAt) {
    return { verdict: 'NONE', ageHours: null, detail: 'No backup object found at all.' };
  }
  const ageHours = (now.getTime() - newestAt.getTime()) / HOUR_MS;
  if (ageHours <= cadenceHours * 1.25) {
    return {
      verdict: 'FRESH',
      ageHours,
      detail: `Newest backup is ${ageHours.toFixed(1)}h old, within the ${cadenceHours}h cadence.`,
    };
  }
  if (ageHours <= cadenceHours * 2.5) {
    return {
      verdict: 'LATE',
      ageHours,
      detail: `Newest backup is ${ageHours.toFixed(1)}h old. At least one run appears to have been missed.`,
    };
  }
  return {
    verdict: 'STALE',
    ageHours,
    detail: `Newest backup is ${(ageHours / 24).toFixed(1)} days old. Recovery would lose everything since.`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cadence — the only cron evidence a vault can offer
// ─────────────────────────────────────────────────────────────────────────────

export type CadenceVerdict =
  | 'CONSISTENT'
  | 'GAPS_DETECTED'
  | 'INSUFFICIENT_HISTORY';

export interface CadenceAssessment {
  verdict: CadenceVerdict;
  observed: number;
  expectedIntervals: number;
  missedIntervals: number;
  largestGapHours: number | null;
  /** Always inference. Never phrased as proof of a Render setting. */
  claim: string;
}

/**
 * Whether objects kept arriving at roughly the expected spacing.
 *
 * A gap is counted per MISSED RUN, not per irregular interval: a three-day
 * hole is two missed backups, and reporting it as one "gap" would understate
 * how much work a restore would lose.
 *
 * Fewer than three objects is INSUFFICIENT_HISTORY rather than a pass. Two
 * objects one day apart is consistent with a cron that ran twice and stopped,
 * and calling that healthy is exactly the false comfort this file exists to
 * prevent.
 */
export function assessCadence(
  timestamps: Date[],
  cadenceHours = 24,
  tolerance = 0.5,
): CadenceAssessment {
  const sorted = [...timestamps].sort((a, b) => a.getTime() - b.getTime());

  if (sorted.length < 3) {
    return {
      verdict: 'INSUFFICIENT_HISTORY',
      observed: sorted.length,
      expectedIntervals: 0,
      missedIntervals: 0,
      largestGapHours: null,
      claim:
        `Only ${sorted.length} object(s) present. Too few to say anything about ` +
        'whether the schedule is being kept.',
    };
  }

  let missed = 0;
  let largest = 0;
  for (let i = 1; i < sorted.length; i++) {
    const gapHours = (sorted[i].getTime() - sorted[i - 1].getTime()) / HOUR_MS;
    if (gapHours > largest) largest = gapHours;
    // Each whole extra cadence inside the gap is one run that did not happen.
    const runs = Math.round(gapHours / cadenceHours) - 1;
    if (runs > 0 && gapHours > cadenceHours * (1 + tolerance)) missed += runs;
  }

  const expectedIntervals = sorted.length - 1;
  const verdict: CadenceVerdict = missed === 0 ? 'CONSISTENT' : 'GAPS_DETECTED';

  return {
    verdict,
    observed: sorted.length,
    expectedIntervals,
    missedIntervals: missed,
    largestGapHours: largest,
    claim:
      verdict === 'CONSISTENT'
        ? `${sorted.length} objects arrived at the expected ${cadenceHours}h spacing with no ` +
          'gaps. This INFERS a healthy schedule from evidence; it is not proof that the ' +
          'cron is currently enabled. Only the provider dashboard shows that.'
        : `${missed} expected run(s) produced no object; largest gap ${largest.toFixed(1)}h. ` +
          'The schedule has not been kept.',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The state marker
// ─────────────────────────────────────────────────────────────────────────────

export interface StateFacts {
  lastSuccessfulAt: string | null;
  lastAttemptAt: string | null;
  lastAttemptStatus: string | null;
}

/**
 * The one case a listing cannot see: the job ran, failed, and wrote nothing.
 *
 * An operator looking only at object timestamps sees yesterday's backup and
 * relaxes. The state marker is what records that tonight's attempt happened
 * and failed, which is the moment worth acting on.
 */
export function assessLastAttempt(state: StateFacts | null): string {
  if (!state) return 'No state marker found. Attempt history is unknown.';
  if (state.lastAttemptStatus !== 'SUCCESS') {
    return (
      `LAST ATTEMPT FAILED (${state.lastAttemptAt ?? 'unknown time'}). ` +
      `The newest object is from the last SUCCESSFUL run at ${state.lastSuccessfulAt ?? 'never'}.`
    );
  }
  return `Last attempt succeeded at ${state.lastSuccessfulAt ?? 'unknown time'}.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Overall
// ─────────────────────────────────────────────────────────────────────────────

export interface VaultHealth {
  artifact: IntegrityVerdict;
  freshness: Freshness;
  cadence: CadenceVerdict;
  /** Never decided here. The restore test is the only thing that can say. */
  restore: 'NOT_TESTED';
}

/**
 * Is it safe to run a dangerous migration on the strength of this?
 *
 * Requires all three vault-provable things AND explicitly refuses on restore,
 * which this module can never assess. A backup nobody has restored is a
 * hypothesis, and a migration gate that accepted a hypothesis would be the
 * whole point of the gate, missed.
 */
export function safeToRelyOn(health: VaultHealth): { safe: boolean; because: string } {
  if (health.restore !== 'NOT_TESTED') {
    return { safe: false, because: 'Unexpected restore state.' };
  }
  const problems: string[] = [];
  if (health.artifact !== 'VERIFIED') problems.push(`artifact ${health.artifact}`);
  if (health.freshness !== 'FRESH') problems.push(`freshness ${health.freshness}`);
  if (health.cadence !== 'CONSISTENT') problems.push(`cadence ${health.cadence}`);

  return {
    safe: false,
    because:
      problems.length > 0
        ? `Vault checks not clean: ${problems.join(', ')}. Restore also untested.`
        : 'Vault checks are clean, but the backup has not been restored. ' +
          'Run the restore test before relying on it.',
  };
}
