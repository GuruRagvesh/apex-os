'use client';

/**
 * The four audible reminder tones, synthesized rather than shipped as media
 * files. REMINDER_SOUNDS on the server is a closed registry of five keys
 * (chime, bell, marimba, alert, silent) with no asset of its own -- "the
 * client owns the asset" is the server's own comment. Synthesizing them with
 * the Web Audio API means there is no binary file to source, license, or keep
 * in sync with that registry; the five keys below are simply kept identical
 * to it by hand.
 *
 * NOT BACKEND-TESTABLE, deliberately excluded from reminder-presentation.ts.
 * AudioContext does not exist under Jest, and a mocked one would prove nothing
 * about whether a browser actually produces sound.
 */

export type ReminderSoundKey = 'chime' | 'bell' | 'marimba' | 'alert' | 'silent';

let sharedContext: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext) {
    try {
      sharedContext = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedContext;
}

/** One note: a sine tone with a short attack/decay envelope, not a hard click. */
function tone(ctx: AudioContext, atOffsetSec: number, freq: number, durationSec: number, gain = 0.18) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  osc.connect(env);
  env.connect(ctx.destination);

  const start = ctx.currentTime + atOffsetSec;
  const end = start + durationSec;
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(gain, start + 0.015);
  env.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.start(start);
  osc.stop(end + 0.02);
}

const PATTERNS: Record<Exclude<ReminderSoundKey, 'silent'>, (ctx: AudioContext) => void> = {
  // Two soft ascending notes.
  chime: (ctx) => {
    tone(ctx, 0, 660, 0.28);
    tone(ctx, 0.22, 880, 0.32);
  },
  // A single clear ring, longer decay.
  bell: (ctx) => {
    tone(ctx, 0, 784, 0.9, 0.16);
  },
  // A short warm phrase, three quick notes.
  marimba: (ctx) => {
    tone(ctx, 0, 523, 0.16, 0.2);
    tone(ctx, 0.12, 659, 0.16, 0.2);
    tone(ctx, 0.24, 784, 0.22, 0.2);
  },
  // Insistent: four sharp, evenly spaced beeps.
  alert: (ctx) => {
    for (let i = 0; i < 4; i += 1) tone(ctx, i * 0.18, 990, 0.09, 0.22);
  },
};

/**
 * Plays one reminder sound. Never throws.
 *
 * SILENT PLAYS NOTHING -- not a quiet tone, no AudioContext touched at all.
 * That is the point of the key existing: an employee who chose it gets no
 * sound, not a sound this file decided was quiet enough to be silent.
 *
 * Autoplay policy is respected, not fought: a browser that has not yet seen a
 * user gesture on this page will refuse to start the context, and that
 * refusal is swallowed here rather than surfaced as an error. A missed alarm
 * sound is a real limitation of the platform, not a bug to paper over with a
 * fake success.
 */
export function playReminderSound(key: string): void {
  if (key === 'silent') return;
  const pattern = PATTERNS[key as Exclude<ReminderSoundKey, 'silent'>];
  if (!pattern) return; // An unrecognised key is silence, not a thrown error.

  const ctx = getContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    pattern(ctx);
  } catch {
    // Never let an audio failure take down the alarm UI around it.
  }
}
