// Small pieces the self-playing pictures are timed with.

/** How far t is from one moment to another, 0 to 1. */
export const part = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
/** Eases in and out. */
export const glide = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Starts fast and settles softly. */
export const land = (t: number) => 1 - (1 - t) ** 4;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const num = (n: number) => Math.round(n * 1000) / 1000;
